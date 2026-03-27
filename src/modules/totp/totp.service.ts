/**
 * totp.service.ts — Business logic for TOTP account management.
 *
 * This service turns AuthBox into a TOTP vault: users can enroll new
 * authenticator accounts (getting back a scannable URI), import existing
 * accounts by pasting a base32 secret, list their stored accounts, fetch a
 * live code, or delete an account.
 *
 * Security model:
 *   - The TOTP secret is NEVER stored in plaintext. It is encrypted with
 *     AES-256-GCM via encryptSecret/decryptSecret before hitting the DB.
 *   - Secrets are NEVER returned to the client after enrollment. The
 *     enrollment endpoint is the single exception: it returns the raw base32
 *     secret once so the user can enter it into their authenticator app or
 *     display a QR code. After that the secret is opaque.
 *   - Row-level security: every query filters on BOTH userId AND tenantId so
 *     that a token belonging to one tenant cannot be accessed via another
 *     tenant's user even if IDs collide (unlikely with cuid but enforced
 *     defensively).
 *   - Audit log entries are written for every destructive or sensitive action.
 *
 * TOTP validation window:
 *   window: 1 means we accept the current period plus one period before and
 *   one period after (±30 s with a 30 s period). This tolerates reasonable
 *   clock skew without opening a large replay window.
 */

import crypto from "node:crypto";
import { TOTP, Secret } from "otpauth";
import { db } from "../../shared/utils/db.js";
import { logger } from "../../shared/utils/logger.js";
import {
  encryptSecret,
  decryptSecret,
} from "../../shared/utils/crypto.js";
import {
  NotFoundError,
  ValidationError,
} from "../../shared/errors/AppError.js";
import type { EnrollInput, ImportInput } from "./totp.validators.js";

// ---------------------------------------------------------------------------
// Internal constants
// ---------------------------------------------------------------------------

/** Number of random bytes used to generate a new TOTP secret (160 bits). */
const SECRET_BYTES = 20;

/** TOTP validation window (number of periods either side of current). */
const VALIDATION_WINDOW = 1;

// ---------------------------------------------------------------------------
// Return-type interfaces
// ---------------------------------------------------------------------------

export interface TotpAccountPublic {
  id: string;
  issuer: string;
  label: string;
  algorithm: string;
  digits: number;
  period: number;
  createdAt: Date;
}

export interface TotpEnrollmentResult extends TotpAccountPublic {
  /** Raw base32 secret — returned ONLY during enrollment. Never again. */
  secret: string;
  /** otpauth:// URI suitable for QR code generation. */
  otpauthUri: string;
}

export interface TotpCodeResult {
  /** Current TOTP code as a zero-padded string. */
  code: string;
  /** Seconds until the current code expires. */
  expiresIn: number;
  /** The configured period (step duration) for this account. */
  period: number;
}

export interface TotpVerifyResult {
  valid: boolean;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Builds a TOTP instance from stored account fields and a decrypted secret.
 */
function buildTotp(params: {
  issuer: string;
  label: string;
  secretBase32: string;
  algorithm: string;
  digits: number;
  period: number;
}): TOTP {
  return new TOTP({
    issuer: params.issuer,
    label: params.label,
    secret: Secret.fromBase32(params.secretBase32),
    algorithm: params.algorithm,
    digits: params.digits,
    period: params.period,
    // issuerInLabel=true produces "Issuer:Label" in the URI, matching
    // Google Authenticator's key URI format spec.
    issuerInLabel: true,
  });
}

/**
 * Write an audit log entry for a TOTP action. Fire-and-forget — a failure
 * here must never abort the primary request.
 */
async function writeAuditLog(params: {
  tenantId: string;
  userId: string;
  action: string;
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
        objectType: "TotpAccount",
        objectId: params.objectId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        requestId: params.requestId,
        success: params.success ?? true,
        errorMessage: params.errorMessage,
      },
    });
  } catch (err) {
    logger.error("totp.service: failed to write audit log", {
      action: params.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ---------------------------------------------------------------------------
// Service methods
// ---------------------------------------------------------------------------

/**
 * Creates a new TOTP account for a user.
 *
 * Generates a cryptographically random 20-byte secret, encrypts it, stores
 * the account, and returns the plaintext base32 secret + otpauth URI so the
 * caller can render a QR code or display the manual entry key. After this
 * call the secret is never returned again.
 */
export async function enrollTotp(
  userId: string,
  tenantId: string,
  data: EnrollInput,
  requestContext?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<TotpEnrollmentResult> {
  // Generate a fresh random secret.
  const rawSecretBuf = crypto.randomBytes(SECRET_BYTES);

  // Build a Secret object from the raw bytes so we can get the base32 form
  // for both storage and URI generation.
  const otpSecret = new Secret({ buffer: rawSecretBuf.buffer });
  const secretBase32 = otpSecret.base32;

  // Encrypt before persisting. The plaintext secret is held in memory only
  // for the duration of this function.
  const secretEnc = encryptSecret(secretBase32);

  const account = await db.totpAccount.create({
    data: {
      userId,
      tenantId,
      issuer: data.issuer,
      label: data.label,
      secretEnc,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
    },
  });

  // Build the TOTP instance purely to get the canonical otpauth:// URI.
  const totp = buildTotp({
    issuer: account.issuer,
    label: account.label,
    secretBase32,
    algorithm: account.algorithm,
    digits: account.digits,
    period: account.period,
  });

  const otpauthUri = totp.toString();

  await writeAuditLog({
    tenantId,
    userId,
    action: "totp.account.enrolled",
    objectId: account.id,
    ipAddress: requestContext?.ip,
    userAgent: requestContext?.userAgent,
    requestId: requestContext?.requestId,
  });

  logger.info("TOTP account enrolled", {
    accountId: account.id,
    userId,
    tenantId,
    issuer: account.issuer,
  });

  return {
    id: account.id,
    issuer: account.issuer,
    label: account.label,
    algorithm: account.algorithm,
    digits: account.digits,
    period: account.period,
    createdAt: account.createdAt,
    secret: secretBase32,
    otpauthUri,
  };
}

/**
 * Verifies a TOTP code against an enrolled account.
 *
 * Used to confirm the user has successfully imported the account into their
 * authenticator app before marking it as trusted. Returns { valid: true } on
 * a match within the tolerance window.
 */
export async function verifyTotpEnrollment(
  userId: string,
  tenantId: string,
  accountId: string,
  code: string,
): Promise<TotpVerifyResult> {
  const account = await db.totpAccount.findFirst({
    where: { id: accountId, userId, tenantId },
  });

  if (!account) {
    throw new NotFoundError("TotpAccount", accountId);
  }

  const secretBase32 = decryptSecret(account.secretEnc);

  const totp = buildTotp({
    issuer: account.issuer,
    label: account.label,
    secretBase32,
    algorithm: account.algorithm,
    digits: account.digits,
    period: account.period,
  });

  // validate() returns the integer delta on success, null on failure.
  const delta = totp.validate({ token: code, window: VALIDATION_WINDOW });
  const valid = delta !== null;

  logger.debug("TOTP verification attempt", {
    accountId,
    userId,
    tenantId,
    valid,
  });

  return { valid };
}

/**
 * Lists all TOTP accounts for a user in the given tenant.
 *
 * The secret (encrypted or otherwise) is never included in list results.
 */
export async function listTotpAccounts(
  userId: string,
  tenantId: string,
): Promise<TotpAccountPublic[]> {
  const accounts = await db.totpAccount.findMany({
    where: { userId, tenantId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      issuer: true,
      label: true,
      algorithm: true,
      digits: true,
      period: true,
      createdAt: true,
    },
  });

  return accounts;
}

/**
 * Generates and returns the current TOTP code for the specified account.
 *
 * Also returns `expiresIn` (seconds until the code rotates) so the client
 * can display a countdown or refresh proactively.
 */
export async function generateCurrentCode(
  userId: string,
  tenantId: string,
  accountId: string,
): Promise<TotpCodeResult> {
  const account = await db.totpAccount.findFirst({
    where: { id: accountId, userId, tenantId },
  });

  if (!account) {
    throw new NotFoundError("TotpAccount", accountId);
  }

  const secretBase32 = decryptSecret(account.secretEnc);

  const totp = buildTotp({
    issuer: account.issuer,
    label: account.label,
    secretBase32,
    algorithm: account.algorithm,
    digits: account.digits,
    period: account.period,
  });

  const code = totp.generate();

  // remaining() returns milliseconds until the next code; convert to seconds
  // and floor to avoid returning a partial second that could confuse clients.
  const remainingMs = totp.remaining();
  const expiresIn = Math.floor(remainingMs / 1000);

  return {
    code,
    expiresIn,
    period: account.period,
  };
}

/**
 * Deletes a TOTP account.
 *
 * Row-level check ensures users can only delete their own accounts within
 * their tenant. Throws 404 if the account does not exist or does not belong
 * to the caller.
 */
export async function deleteTotpAccount(
  userId: string,
  tenantId: string,
  accountId: string,
  requestContext?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<void> {
  const account = await db.totpAccount.findFirst({
    where: { id: accountId, userId, tenantId },
    select: { id: true, issuer: true, label: true },
  });

  if (!account) {
    throw new NotFoundError("TotpAccount", accountId);
  }

  await db.totpAccount.delete({ where: { id: accountId } });

  await writeAuditLog({
    tenantId,
    userId,
    action: "totp.account.deleted",
    objectId: account.id,
    ipAddress: requestContext?.ip,
    userAgent: requestContext?.userAgent,
    requestId: requestContext?.requestId,
  });

  logger.info("TOTP account deleted", {
    accountId: account.id,
    userId,
    tenantId,
    issuer: account.issuer,
    label: account.label,
  });
}

/**
 * Imports an existing TOTP account from a user-supplied base32 secret.
 *
 * This covers the "manual entry" flow where the user copies a secret from
 * another service and pastes it in rather than scanning a QR code. We
 * validate the base32 string, instantiate a TOTP object to confirm it is
 * structurally valid, then encrypt and store it.
 */
export async function importTotpAccount(
  userId: string,
  tenantId: string,
  data: ImportInput,
  requestContext?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<TotpAccountPublic> {
  // Attempt to parse the secret; otpauth will throw if the base32 is malformed.
  let otpSecret: Secret;
  try {
    otpSecret = Secret.fromBase32(data.secret);
  } catch {
    throw new ValidationError("Validation failed", {
      secret: ["Secret is not valid base32"],
    });
  }

  // Verify the secret produces a non-empty byte array (catches all-padding edge case).
  if (otpSecret.bytes.length === 0) {
    throw new ValidationError("Validation failed", {
      secret: ["Secret decoded to an empty byte sequence"],
    });
  }

  const secretEnc = encryptSecret(data.secret);

  const account = await db.totpAccount.create({
    data: {
      userId,
      tenantId,
      issuer: data.issuer,
      label: data.label,
      secretEnc,
      algorithm: data.algorithm,
      digits: data.digits,
      period: data.period,
    },
  });

  await writeAuditLog({
    tenantId,
    userId,
    action: "totp.account.imported",
    objectId: account.id,
    ipAddress: requestContext?.ip,
    userAgent: requestContext?.userAgent,
    requestId: requestContext?.requestId,
  });

  logger.info("TOTP account imported", {
    accountId: account.id,
    userId,
    tenantId,
    issuer: account.issuer,
  });

  return {
    id: account.id,
    issuer: account.issuer,
    label: account.label,
    algorithm: account.algorithm,
    digits: account.digits,
    period: account.period,
    createdAt: account.createdAt,
  };
}
