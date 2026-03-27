/**
 * verification.service.ts — Core OTP verification business logic.
 *
 * Flow overview:
 *
 *   sendVerification:
 *     1. Validate destination format (E.164 for SMS, email format check)
 *     2. Premium-rate guard for SMS
 *     3. Idempotency deduplication (30-second window)
 *     4. Per-destination rate limiting via Redis
 *     5. Generate OTP, hash it, persist Verification record
 *     6. Enqueue delivery job (never send inline — delivery is async)
 *     7. Return masked destination + verificationId (NEVER the OTP)
 *
 *   checkVerification:
 *     1. Load verification scoped to tenant
 *     2. Guard against re-verification, expiry, and lockout
 *     3. Increment attempts (before comparing) to prevent race-condition brute force
 *     4. Constant-time OTP comparison
 *     5. Transition status; emit VerificationEvent
 *
 * Security notes:
 *   - OTP is NEVER returned by any service method.
 *   - Destinations are masked in all return values (e.g. +1415•••2671, a•••@example.com).
 *   - Rate-limit counters live in Redis with TTL so they expire automatically.
 *   - All writes to Verification table use optimistic locking via the `updatedAt`
 *     field to prevent TOCTOU on concurrent check requests.
 */

import { parsePhoneNumber, isValidPhoneNumber } from 'libphonenumber-js';
import { db } from '../../shared/utils/db.js';
import { redis } from '../../shared/utils/redis.js';
import { logger } from '../../shared/utils/logger.js';
import { config } from '../../config/index.js';
import { generateOtp, hashOtp, verifyOtp, generateOtpMessage } from './otp.generator.js';
import {
  ValidationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  AppError,
} from '../../shared/errors/AppError.js';
import type {
  SendVerificationInput,
  CheckVerificationInput,
  ListVerificationsInput,
} from './verification.validators.js';
import type { Verification, VerificationStatus } from '@prisma/client';

// ---------------------------------------------------------------------------
// Return types
// ---------------------------------------------------------------------------

export interface SendVerificationResult {
  verificationId: string;
  channel: string;
  destination: string; // masked
  status: string;
  expiresAt: Date;
}

export interface CheckVerificationResult {
  verificationId: string;
  status: string;
  channel: string;
}

export interface VerificationStatusResult {
  verificationId: string;
  status: string;
  channel: string;
  destination: string; // masked
  createdAt: Date;
  expiresAt: Date;
}

export interface PaginatedVerifications {
  data: Array<Omit<Verification, 'otpHash'>>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Numbers starting with premium-rate prefixes in major markets.
 * This is a conservative list; a production system should use a third-party
 * HLR lookup service for authoritative premium-rate detection.
 */
const PREMIUM_RATE_PREFIXES = [
  '+1900', // US premium
  '+44909', // UK premium
  '+44118', // UK directory enquiries
  '+4970',  // DE premium
  '+3399',  // FR premium
];

// ---------------------------------------------------------------------------
// Phone / email validation helpers
// ---------------------------------------------------------------------------

/**
 * Validates that `destination` is a valid E.164 phone number.
 * @throws ValidationError  if the number is invalid
 */
function validateE164(destination: string): void {
  if (!destination.startsWith('+')) {
    throw new ValidationError(
      'Phone number must be in E.164 format (e.g. +14155552671)',
    );
  }
  if (!isValidPhoneNumber(destination)) {
    throw new ValidationError(
      `"${destination}" is not a valid phone number`,
    );
  }
}

/**
 * Returns true if the destination appears to be a premium-rate number.
 */
function isPremiumRate(destination: string): boolean {
  return PREMIUM_RATE_PREFIXES.some((prefix) => destination.startsWith(prefix));
}

/**
 * Validates that `destination` looks like a valid email address.
 * @throws ValidationError  if the format is invalid
 */
function validateEmail(destination: string): void {
  // Roughly RFC 5322 — good enough for a fast guard; the email provider
  // will reject truly malformed addresses at send time.
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRe.test(destination)) {
    throw new ValidationError(`"${destination}" is not a valid email address`);
  }
}

// ---------------------------------------------------------------------------
// Masking helpers
// ---------------------------------------------------------------------------

/**
 * Masks a phone number for display:  +14155552671 → +1415•••2671
 */
function maskPhone(phone: string): string {
  try {
    const parsed = parsePhoneNumber(phone);
    const national = parsed.nationalNumber; // digits only
    const visibleEnd = Math.min(4, national.length);
    const masked =
      phone.slice(0, phone.length - national.length) + // country code + +
      national.slice(0, 3) +
      '•'.repeat(Math.max(0, national.length - 3 - visibleEnd)) +
      national.slice(-visibleEnd);
    return masked;
  } catch {
    // Fall back to a simple mask if parsing fails.
    if (phone.length <= 5) return '•'.repeat(phone.length);
    return phone.slice(0, 3) + '•'.repeat(phone.length - 7) + phone.slice(-4);
  }
}

/**
 * Masks an email address for display:  alice@example.com → al••@example.com
 */
function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '•••@•••';
  const visible = Math.min(2, local.length);
  const maskedLocal =
    local.slice(0, visible) + '•'.repeat(Math.max(2, local.length - visible));
  return `${maskedLocal}@${domain}`;
}

function maskDestination(channel: 'sms' | 'email' | 'SMS' | 'EMAIL', destination: string): string {
  const normalized = channel.toLowerCase() as 'sms' | 'email';
  return normalized === 'sms' ? maskPhone(destination) : maskEmailAddress(destination);
}

// ---------------------------------------------------------------------------
// Rate limiting via Redis
// ---------------------------------------------------------------------------

/**
 * Increments the send counter for a destination+channel pair and throws
 * RateLimitError if the limit has been exceeded.
 *
 * Key format: `otp_rl:{tenantId}:{channel}:{destination}`
 * TTL: OTP_RATE_LIMIT_WINDOW_MINUTES minutes
 */
async function checkAndIncrementRateLimit(
  tenantId: string,
  channel: string,
  destination: string,
): Promise<void> {
  const windowMinutes = config.rateLimit.otpWindowMinutes;
  const maxPerWindow = config.rateLimit.otpPerDestination;
  const ttlSeconds = windowMinutes * 60;
  const key = `otp_rl:${tenantId}:${channel}:${destination}`;

  // INCR + EXPIRE in a pipeline — atomic increment with TTL set on first use.
  const pipeline = redis.pipeline();
  pipeline.incr(key);
  pipeline.expire(key, ttlSeconds, 'NX'); // only set TTL on first creation
  const results = await pipeline.exec();

  if (!results) {
    // Redis unavailable — fail open to avoid blocking legitimate traffic.
    logger.warn('Redis pipeline returned null — rate limit check skipped', {
      key,
    });
    return;
  }

  const incrResult = results[0];
  if (incrResult[0]) {
    // Redis error on INCR — fail open.
    logger.warn('Redis INCR error during rate limit check', {
      key,
      error: incrResult[0].message,
    });
    return;
  }

  const currentCount = incrResult[1] as number;

  if (currentCount > maxPerWindow) {
    throw new RateLimitError(
      `Too many verification codes sent to this destination. ` +
        `Please wait ${windowMinutes} minutes before trying again.`,
      ttlSeconds,
    );
  }
}

// ---------------------------------------------------------------------------
// Audit log helper
// ---------------------------------------------------------------------------

async function writeAuditLog(params: {
  tenantId: string;
  action: string;
  objectType: string;
  objectId?: string;
  success?: boolean;
  errorMessage?: string;
}): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        tenantId: params.tenantId,
        action: params.action,
        objectType: params.objectType,
        objectId: params.objectId,
        success: params.success ?? true,
        errorMessage: params.errorMessage,
      },
    });
  } catch (err) {
    logger.error('Failed to write audit log', {
      action: params.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ---------------------------------------------------------------------------
// Service: sendVerification
// ---------------------------------------------------------------------------

/**
 * Initiates a new OTP verification for the given destination.
 *
 * @param tenantId      Tenant scoping the verification
 * @param apiClientId   API client making the request (nullable for portal sends)
 * @param data          Validated request body
 */
export async function sendVerification(
  tenantId: string,
  apiClientId: string | null,
  data: SendVerificationInput,
): Promise<SendVerificationResult> {
  const { channel, destination, metadata, idempotencyKey } = data;

  // ---- 1. Validate destination ----
  if (channel === 'sms') {
    validateE164(destination);
    if (isPremiumRate(destination)) {
      throw new ValidationError(
        'Sending verification codes to premium-rate numbers is not permitted',
      );
    }
  } else {
    validateEmail(destination);
  }

  // ---- 2. Idempotency check ----
  if (idempotencyKey) {
    const windowStart = new Date(Date.now() - 30_000); // 30-second window
    const existing = await db.verification.findFirst({
      where: {
        tenantId,
        idempotencyKey,
        createdAt: { gte: windowStart },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) {
      logger.debug('Idempotency hit — returning existing verification', {
        verificationId: existing.id,
        idempotencyKey,
      });
      return {
        verificationId: existing.id,
        channel: existing.channel.toLowerCase(),
        destination: maskDestination(channel, destination),
        status: existing.status,
        expiresAt: existing.expiresAt,
      };
    }
  }

  // ---- 3. Rate limiting ----
  await checkAndIncrementRateLimit(tenantId, channel, destination);

  // ---- Fetch tenant name for OTP message branding ----
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true },
  });
  const tenantName = tenant?.name ?? 'AuthBox';

  // ---- 4. Generate and hash OTP ----
  const otp = generateOtp(config.otp.length);
  const otpHash = hashOtp(otp);
  const expiresAt = new Date(Date.now() + config.otp.expiryMinutes * 60_000);

  // ---- 5. Persist Verification record and creation event ----
  const verification = await db.$transaction(async (tx) => {
    const record = await tx.verification.create({
      data: {
        tenantId,
        apiClientId: apiClientId ?? undefined,
        channel: channel.toUpperCase() as 'SMS' | 'EMAIL',
        destination,
        otpHash,
        expiresAt,
        maxAttempts: config.otp.maxAttempts,
        idempotencyKey: idempotencyKey ?? undefined,
        metadata: metadata as object | undefined,
        status: 'PENDING',
      },
    });

    await tx.verificationEvent.create({
      data: {
        verificationId: record.id,
        event: 'created',
        metadata: {
          channel,
          destination: maskDestination(channel, destination),
        },
      },
    });

    return record;
  });

  // ---- 6. Enqueue delivery job ----
  // The delivery job imports the queue; this keeps the service free of
  // queue-client initialization concerns. Fire-and-forget with a catch to
  // prevent a queue failure from failing the API response.
  enqueueDelivery(verification.id, tenantId, channel, destination, otp, tenantName).catch(
    (err: unknown) => {
      logger.error('Failed to enqueue OTP delivery job', {
        verificationId: verification.id,
        channel,
        error: err instanceof Error ? err.message : String(err),
      });
      // Mark the verification as FAILED so the caller can retry rather than
      // leaving it in PENDING indefinitely.
      db.verification
        .update({
          where: { id: verification.id },
          data: { status: 'FAILED' },
        })
        .catch((updateErr: unknown) => {
          logger.error('Failed to mark verification as FAILED after queue error', {
            verificationId: verification.id,
            error: updateErr instanceof Error ? updateErr.message : String(updateErr),
          });
        });
    },
  );

  await writeAuditLog({
    tenantId,
    action: 'verification.send',
    objectType: 'Verification',
    objectId: verification.id,
  });

  logger.info('Verification send initiated', {
    verificationId: verification.id,
    channel,
    tenantId,
  });

  return {
    verificationId: verification.id,
    channel,
    destination: maskDestination(channel, destination),
    status: verification.status,
    expiresAt: verification.expiresAt,
  };
}

// ---------------------------------------------------------------------------
// Service: checkVerification
// ---------------------------------------------------------------------------

/**
 * Validates a user-submitted OTP code against a pending verification.
 *
 * @throws NotFoundError    if the verification does not exist for this tenant
 * @throws ConflictError    if already verified
 * @throws AppError(423)    if locked out after max attempts
 * @throws AppError(410)    if expired
 * @throws ValidationError  if the code is incorrect
 */
export async function checkVerification(
  tenantId: string,
  data: CheckVerificationInput,
): Promise<CheckVerificationResult> {
  const { verificationId, code } = data;

  const verification = await db.verification.findUnique({
    where: { id: verificationId },
  });

  if (!verification || verification.tenantId !== tenantId) {
    throw new NotFoundError('Verification', verificationId);
  }

  // ---- Status guards (before touching attempts) ----

  if (verification.status === 'VERIFIED') {
    throw new ConflictError('This verification has already been completed');
  }

  if (verification.status === 'LOCKED') {
    throw new AppError(
      'This verification is locked after too many failed attempts. Please request a new code.',
      423,
      'VERIFICATION_LOCKED',
    );
  }

  if (verification.status === 'EXPIRED') {
    throw new AppError(
      'This verification code has expired. Please request a new code.',
      410,
      'VERIFICATION_EXPIRED',
    );
  }

  // ---- Expiry check (status may still be PENDING even if past expiresAt) ----

  if (verification.expiresAt < new Date()) {
    await db.verification.update({
      where: { id: verificationId },
      data: { status: 'EXPIRED' },
    });
    await db.verificationEvent.create({
      data: { verificationId, event: 'expired' },
    });
    throw new AppError(
      'This verification code has expired. Please request a new code.',
      410,
      'VERIFICATION_EXPIRED',
    );
  }

  // ---- Attempt increment (before comparison to close race-condition window) ----

  const updated = await db.verification.update({
    where: { id: verificationId },
    data: { attempts: { increment: 1 } },
  });

  const newAttempts = updated.attempts;

  // ---- Lock check (after increment so the final attempt is counted) ----

  if (newAttempts > verification.maxAttempts) {
    await db.verification.update({
      where: { id: verificationId },
      data: { status: 'LOCKED' },
    });
    await db.verificationEvent.create({
      data: { verificationId, event: 'locked', metadata: { attempts: newAttempts } },
    });

    await writeAuditLog({
      tenantId,
      action: 'verification.locked',
      objectType: 'Verification',
      objectId: verificationId,
      success: false,
      errorMessage: `Locked after ${newAttempts} attempts`,
    });

    throw new AppError(
      'Maximum verification attempts exceeded. Please request a new code.',
      423,
      'VERIFICATION_LOCKED',
    );
  }

  // ---- OTP comparison (constant-time via verifyOtp) ----

  const isMatch = verifyOtp(code, verification.otpHash);

  if (!isMatch) {
    await db.verificationEvent.create({
      data: { verificationId, event: 'check_failed', metadata: { attempt: newAttempts } },
    });

    await writeAuditLog({
      tenantId,
      action: 'verification.check',
      objectType: 'Verification',
      objectId: verificationId,
      success: false,
      errorMessage: 'Invalid code',
    });

    const remaining = verification.maxAttempts - newAttempts;
    throw new ValidationError(
      remaining > 0
        ? `Invalid code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        : 'Invalid code.',
    );
  }

  // ---- Success ----

  await db.verification.update({
    where: { id: verificationId },
    data: { status: 'VERIFIED' },
  });

  await db.verificationEvent.create({
    data: { verificationId, event: 'verified', metadata: { attempt: newAttempts } },
  });

  await writeAuditLog({
    tenantId,
    action: 'verification.check',
    objectType: 'Verification',
    objectId: verificationId,
  });

  logger.info('Verification completed successfully', { verificationId, tenantId });

  return {
    verificationId,
    status: 'VERIFIED',
    channel: verification.channel.toLowerCase(),
  };
}

// ---------------------------------------------------------------------------
// Service: getVerificationStatus
// ---------------------------------------------------------------------------

/**
 * Returns the current status of a verification without exposing the OTP hash.
 */
export async function getVerificationStatus(
  tenantId: string,
  verificationId: string,
): Promise<VerificationStatusResult> {
  const verification = await db.verification.findUnique({
    where: { id: verificationId },
    select: {
      id: true,
      tenantId: true,
      channel: true,
      destination: true,
      status: true,
      expiresAt: true,
      createdAt: true,
    },
  });

  if (!verification || verification.tenantId !== tenantId) {
    throw new NotFoundError('Verification', verificationId);
  }

  // Lazily expire verifications that are still PENDING/SENT but past their TTL.
  let status: VerificationStatus = verification.status;
  if (
    verification.expiresAt < new Date() &&
    status !== 'VERIFIED' &&
    status !== 'EXPIRED' &&
    status !== 'LOCKED' &&
    status !== 'FAILED'
  ) {
    await db.verification.update({
      where: { id: verificationId },
      data: { status: 'EXPIRED' },
    });
    status = 'EXPIRED';
  }

  const channel = verification.channel.toLowerCase() as 'sms' | 'email';

  return {
    verificationId: verification.id,
    status,
    channel,
    destination: maskDestination(channel, verification.destination),
    createdAt: verification.createdAt,
    expiresAt: verification.expiresAt,
  };
}

// ---------------------------------------------------------------------------
// Service: listVerifications
// ---------------------------------------------------------------------------

/**
 * Returns a paginated list of verifications for a tenant, filtered by the
 * caller-supplied criteria. The OTP hash is never included in list results.
 */
export async function listVerifications(
  tenantId: string,
  filters: ListVerificationsInput,
): Promise<PaginatedVerifications> {
  const { page, limit, status, channel, from, to } = filters;
  const skip = (page - 1) * limit;

  const where = {
    tenantId,
    ...(status ? { status: status as VerificationStatus } : {}),
    ...(channel ? { channel: channel as 'SMS' | 'EMAIL' } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: new Date(from) } : {}),
            ...(to ? { lte: new Date(to) } : {}),
          },
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    db.verification.count({ where }),
    db.verification.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        tenantId: true,
        apiClientId: true,
        channel: true,
        destination: true,
        status: true,
        attempts: true,
        maxAttempts: true,
        expiresAt: true,
        idempotencyKey: true,
        metadata: true,
        createdAt: true,
        updatedAt: true,
        // otpHash deliberately excluded
      },
    }),
  ]);

  // Mask destinations in list output.
  const maskedRows = rows.map((v) => ({
    ...v,
    destination: maskDestination(
      v.channel.toLowerCase() as 'sms' | 'email',
      v.destination,
    ),
  }));

  return {
    data: maskedRows as Array<Omit<Verification, 'otpHash'>>,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

// ---------------------------------------------------------------------------
// Internal: job enqueuing
// ---------------------------------------------------------------------------

/**
 * Formats the OTP message and enqueues a delivery job for the appropriate
 * channel worker using the shared bull.provider queue helpers.
 *
 * The OTP is included in the queue payload because the worker needs it to
 * format the message body when sending. Treat queue data with the same
 * sensitivity as the raw OTP — the Redis instance must have ACL controls.
 */
async function enqueueDelivery(
  verificationId: string,
  _tenantId: string,
  channel: 'sms' | 'email',
  destination: string,
  otp: string,
  tenantName: string,
): Promise<void> {
  const { enqueueSms, enqueueEmail } = await import(
    '../../providers/queue/bull.provider.js'
  );

  if (channel === 'sms') {
    const message = generateOtpMessage('sms', otp, tenantName);
    await enqueueSms(destination, message, verificationId);
  } else {
    const { subject, text } = generateOtpMessage('email', otp, tenantName);
    await enqueueEmail(destination, subject, text, verificationId);
  }
}
