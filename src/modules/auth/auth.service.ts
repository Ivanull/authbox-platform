/**
 * auth.service.ts — Core authentication business logic for AuthBox Platform.
 *
 * Security model:
 *   - Passwords are hashed with argon2id, the memory-hard variant recommended
 *     by the Password Hashing Competition and OWASP. Parameters exceed OWASP
 *     minimums: timeCost 3, memoryCost 64 MiB, parallelism 4.
 *   - Refresh tokens use token-family rotation with theft detection: if a
 *     revoked token is presented, ALL tokens in the family are immediately
 *     revoked (RFC-style detect-and-respond pattern).
 *   - Login failures always return the same generic message to prevent
 *     username/tenant enumeration.
 *   - All significant events are written to the AuditLog table.
 */

import argon2 from 'argon2';
import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../shared/utils/db.js';
import { logger } from '../../shared/utils/logger.js';
import { config } from '../../config/index.js';
import { generateAccessToken } from '../../shared/utils/tokens.js';
import {
  AuthenticationError,
  ConflictError,
} from '../../shared/errors/AppError.js';
import type { RegisterInput, LoginInput } from './auth.validators.js';
import type { User, Tenant } from '@prisma/client';

// ---------------------------------------------------------------------------
// Argon2id parameters
// ---------------------------------------------------------------------------

const ARGON2_OPTIONS: argon2.Options & { raw: false } = {
  type: argon2.argon2id,
  timeCost: 3,
  memoryCost: 65_536, // 64 MiB
  parallelism: 4,
  raw: false,
};

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Produces a SHA-256 hex digest of a refresh token for database storage.
 * The raw token is returned to the client exactly once; only the hash lives
 * in the database so a DB dump does not immediately yield valid sessions.
 */
function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Calculates the absolute expiry Date for a new refresh token.
 * Parses the JWT_REFRESH_EXPIRY config value (e.g. "7d", "30d").
 */
function refreshTokenExpiresAt(): Date {
  const expiry = config.jwt.refreshExpiry; // e.g. "7d"
  const match = /^(\d+)([smhd])$/.exec(expiry);
  if (!match) {
    throw new Error(`Invalid JWT_REFRESH_EXPIRY format: "${expiry}". Expected e.g. "7d".`);
  }
  const amount = parseInt(match[1], 10);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return new Date(Date.now() + amount * multipliers[unit]);
}

// ---------------------------------------------------------------------------
// Audit log helper
// ---------------------------------------------------------------------------

async function writeAuditLog(params: {
  tenantId: string;
  userId?: string;
  action: string;
  objectType: string;
  objectId?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  success?: boolean;
  errorMessage?: string;
}): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        action: params.action,
        objectType: params.objectType,
        objectId: params.objectId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        requestId: params.requestId,
        success: params.success ?? true,
        errorMessage: params.errorMessage,
      },
    });
  } catch (err) {
    // Audit log failures must never take down the request — log and continue.
    logger.error('Failed to write audit log', {
      action: params.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ---------------------------------------------------------------------------
// Return types
// ---------------------------------------------------------------------------

export interface RegisterResult {
  user: Omit<User, 'passwordHash'>;
  tenant: Tenant;
}

export interface TokenResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // seconds until access token expires
}

// ---------------------------------------------------------------------------
// Service methods
// ---------------------------------------------------------------------------

/**
 * Creates a new tenant and its first OWNER user in a single database
 * transaction. The caller should already have validated the input with
 * registerSchema.
 *
 * @throws ConflictError   if the tenantSlug is already taken
 */
export async function register(data: RegisterInput): Promise<RegisterResult> {
  // Check slug uniqueness before opening a transaction to give a clear error.
  const existingTenant = await db.tenant.findUnique({
    where: { slug: data.tenantSlug },
    select: { id: true },
  });

  if (existingTenant) {
    throw new ConflictError(`Tenant slug "${data.tenantSlug}" is already taken`);
  }

  const passwordHash = await argon2.hash(data.password, ARGON2_OPTIONS);

  const { user, tenant } = await db.$transaction(async (tx) => {
    const newTenant = await tx.tenant.create({
      data: {
        name: data.tenantName,
        slug: data.tenantSlug,
      },
    });

    const newUser = await tx.user.create({
      data: {
        tenantId: newTenant.id,
        email: data.email,
        passwordHash,
        // First user on a new tenant is automatically the owner.
        role: 'OWNER',
      },
    });

    return { user: newUser, tenant: newTenant };
  });

  await writeAuditLog({
    tenantId: tenant.id,
    userId: user.id,
    action: 'user.register',
    objectType: 'User',
    objectId: user.id,
  });

  logger.info('User registered', { userId: user.id, tenantId: tenant.id });

  // Strip the password hash before returning — it must never leave the service.
  const { passwordHash: _omitted, ...safeUser } = user;
  return { user: safeUser, tenant };
}

/**
 * Authenticates a user by email + password within a specific tenant, issues
 * an access/refresh token pair on success, and increments lastLoginAt.
 *
 * Always returns the same error message on failure (enumeration resistance).
 *
 * @throws AuthenticationError  on any credential failure
 */
export async function login(
  data: LoginInput,
  ip?: string,
  userAgent?: string,
): Promise<TokenResult> {
  const INVALID_CREDENTIALS = 'Invalid credentials';

  // Resolve the tenant first to scope the user lookup.
  const tenant = await db.tenant.findUnique({
    where: { slug: data.tenantSlug },
    select: { id: true, status: true },
  });

  if (!tenant || tenant.status !== 'ACTIVE') {
    // Do a dummy password hash to normalize timing regardless of whether the
    // tenant exists, preventing tenant enumeration via response-time analysis.
    await argon2.hash('dummy-timing-normalization', ARGON2_OPTIONS);
    throw new AuthenticationError(INVALID_CREDENTIALS);
  }

  const user = await db.user.findUnique({
    where: { tenantId_email: { tenantId: tenant.id, email: data.email } },
  });

  if (!user || user.status !== 'ACTIVE') {
    // Dummy hash for timing normalization even when user is not found.
    await argon2.hash('dummy-timing-normalization', ARGON2_OPTIONS);

    await writeAuditLog({
      tenantId: tenant.id,
      action: 'auth.login_failed',
      objectType: 'User',
      ipAddress: ip,
      userAgent,
      success: false,
      errorMessage: user ? 'Account suspended' : 'User not found',
    });

    throw new AuthenticationError(INVALID_CREDENTIALS);
  }

  const passwordValid = await argon2.verify(user.passwordHash, data.password);

  if (!passwordValid) {
    await writeAuditLog({
      tenantId: tenant.id,
      userId: user.id,
      action: 'auth.login_failed',
      objectType: 'User',
      objectId: user.id,
      ipAddress: ip,
      userAgent,
      success: false,
      errorMessage: 'Invalid password',
    });

    throw new AuthenticationError(INVALID_CREDENTIALS);
  }

  const tokens = await issueTokenPair(user.id, tenant.id, user.role);

  // Update lastLoginAt in the background — a failure here must not abort the
  // successful login response.
  db.user
    .update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
    .catch((err: unknown) => {
      logger.warn('Failed to update lastLoginAt', {
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

  await writeAuditLog({
    tenantId: tenant.id,
    userId: user.id,
    action: 'auth.login',
    objectType: 'User',
    objectId: user.id,
    ipAddress: ip,
    userAgent,
  });

  logger.info('User logged in', { userId: user.id, tenantId: tenant.id });

  return tokens;
}

/**
 * Rotates a refresh token. Issues a new access/refresh pair and revokes the
 * presented token. Detects token reuse (e.g. from token theft) by checking
 * whether the presented token has already been revoked — if so, the entire
 * token family is revoked and an alert is logged.
 *
 * @throws AuthenticationError  for any invalid/expired/reused token
 */
export async function refreshAccessToken(rawToken: string): Promise<TokenResult> {
  const tokenHash = hashRefreshToken(rawToken);

  const storedToken = await db.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, tenantId: true, role: true, status: true } } },
  });

  if (!storedToken) {
    throw new AuthenticationError('Invalid refresh token');
  }

  // Token reuse detection: a revoked token was presented again.
  if (storedToken.revokedAt !== null) {
    logger.warn('Refresh token reuse detected — revoking family', {
      family: storedToken.family,
      userId: storedToken.userId,
    });

    // Revoke ALL tokens in this family to invalidate any stolen session.
    await db.refreshToken.updateMany({
      where: { family: storedToken.family, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await writeAuditLog({
      tenantId: storedToken.user.tenantId,
      userId: storedToken.userId,
      action: 'auth.refresh_token_reuse',
      objectType: 'RefreshToken',
      objectId: storedToken.id,
      success: false,
      errorMessage: 'Token reuse detected; entire family revoked',
    });

    throw new AuthenticationError('Invalid refresh token');
  }

  if (storedToken.expiresAt < new Date()) {
    // Mark it revoked on expiry to keep the database tidy.
    await db.refreshToken.update({
      where: { id: storedToken.id },
      data: { revokedAt: new Date() },
    });
    throw new AuthenticationError('Refresh token has expired');
  }

  if (storedToken.user.status !== 'ACTIVE') {
    throw new AuthenticationError('Account is not active');
  }

  // Revoke the old token and issue a new pair atomically.
  const newTokens = await db.$transaction(async (tx) => {
    await tx.refreshToken.update({
      where: { id: storedToken.id },
      data: { revokedAt: new Date() },
    });

    return issueTokenPairInTransaction(
      tx,
      storedToken.user.id,
      storedToken.user.tenantId,
      storedToken.user.role,
      storedToken.family, // keep same family for continued theft-detection
    );
  });

  logger.debug('Access token refreshed', {
    userId: storedToken.userId,
    tenantId: storedToken.user.tenantId,
  });

  return newTokens;
}

/**
 * Revokes a single refresh token. Idempotent — does nothing if the token is
 * not found or is already revoked.
 */
export async function logout(rawToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(rawToken);

  const storedToken = await db.refreshToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, revokedAt: true, user: { select: { tenantId: true } } },
  });

  if (!storedToken || storedToken.revokedAt !== null) {
    // Already revoked or unknown — treat as success (idempotent logout).
    return;
  }

  await db.refreshToken.update({
    where: { id: storedToken.id },
    data: { revokedAt: new Date() },
  });

  await writeAuditLog({
    tenantId: storedToken.user.tenantId,
    userId: storedToken.userId,
    action: 'auth.logout',
    objectType: 'RefreshToken',
    objectId: storedToken.id,
  });

  logger.info('User logged out', {
    userId: storedToken.userId,
    tenantId: storedToken.user.tenantId,
  });
}

// ---------------------------------------------------------------------------
// Private token-issuance helpers
// ---------------------------------------------------------------------------

/**
 * Generates a signed access token + raw refresh token, persists the refresh
 * token hash, and returns the pair. Used outside a transaction context.
 */
async function issueTokenPair(
  userId: string,
  tenantId: string,
  role: string,
): Promise<TokenResult> {
  const family = uuidv4();
  const rawRefreshToken = crypto.randomBytes(64).toString('base64url');
  const refreshHash = hashRefreshToken(rawRefreshToken);

  const accessToken = generateAccessToken({ userId, tenantId, role });

  await db.refreshToken.create({
    data: {
      tokenHash: refreshHash,
      userId,
      family,
      expiresAt: refreshTokenExpiresAt(),
    },
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    // JWT_ACCESS_TOKEN_EXPIRY is what generateAccessToken reads; default "15m".
    expiresIn: parseExpiryToSeconds(
      process.env['JWT_ACCESS_TOKEN_EXPIRY'] ?? config.jwt.accessExpiry,
    ),
  };
}

/**
 * Transaction-aware variant of issueTokenPair. Accepts the Prisma transaction
 * client and an existing family UUID (for rotation continuity).
 */
async function issueTokenPairInTransaction(
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
  userId: string,
  tenantId: string,
  role: string,
  family: string,
): Promise<TokenResult> {
  const rawRefreshToken = crypto.randomBytes(64).toString('base64url');
  const refreshHash = hashRefreshToken(rawRefreshToken);

  const accessToken = generateAccessToken({ userId, tenantId, role });

  await tx.refreshToken.create({
    data: {
      tokenHash: refreshHash,
      userId,
      family,
      expiresAt: refreshTokenExpiresAt(),
    },
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    expiresIn: parseExpiryToSeconds(
      process.env['JWT_ACCESS_TOKEN_EXPIRY'] ?? config.jwt.accessExpiry,
    ),
  };
}

/**
 * Converts a JWT expiry string (e.g. "15m", "1h") to seconds for the
 * expiresIn field returned to clients so they know when to refresh.
 */
function parseExpiryToSeconds(expiry: string): number {
  const match = /^(\d+)([smhd])$/.exec(expiry);
  if (!match) return 900; // fall back to 15 minutes
  const amount = parseInt(match[1], 10);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return amount * multipliers[unit];
}
