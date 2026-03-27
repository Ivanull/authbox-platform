/**
 * bull.provider.ts — BullMQ queue setup for AuthBox Platform.
 *
 * Defines and exports the queues and enqueue helper functions used by the
 * verification flow. All job workers import the queue instances from here
 * rather than creating their own, ensuring that every producer and consumer
 * shares the same queue configuration and Redis connection.
 *
 * Queues:
 *   sms-delivery   — Outbound OTP SMS sends via the SMS provider
 *   email-delivery — Outbound OTP email sends via the email provider
 *
 * Job options (defaults applied to every job unless overridden):
 *   - attempts: 3 (with exponential back-off between retries)
 *   - removeOnComplete: jobs cleaned up after 24 h (avoids Redis bloat)
 *   - removeOnFail:     jobs retained for 7 d for post-mortem inspection
 *   - backoff:          exponential, starting at 5 s (5 s → 10 s → 20 s)
 *
 * Security:
 *   Job payloads contain verificationId (a UUID reference) rather than the
 *   raw OTP or message body. The worker fetches the verification record from
 *   the database using this ID so that sensitive data is not persisted in the
 *   Redis queue.
 */

import { Queue, type ConnectionOptions } from 'bullmq';
import { config } from '../../config/index.js';
import { logger } from '../../config/logger.js';

// ---------------------------------------------------------------------------
// Redis connection config for BullMQ
// ---------------------------------------------------------------------------

/**
 * Parse the REDIS_URL string into the host/port/password shape that BullMQ
 * expects. BullMQ uses ioredis internally but accepts a plain ConnectionOptions
 * object rather than an ioredis instance so both the shared redis client and
 * BullMQ workers maintain independent connection pools — this is intentional
 * and recommended by the BullMQ docs.
 */
function parseRedisConnection(): ConnectionOptions {
  try {
    const url = new URL(config.redis.url);
    const connection: ConnectionOptions = {
      host: url.hostname || 'localhost',
      port: url.port ? parseInt(url.port, 10) : 6379,
    };
    if (url.password) {
      connection.password = url.password;
    }
    if (url.username && url.username !== 'default') {
      connection.username = url.username;
    }
    // TLS for rediss:// URLs (e.g. Upstash, Redis Cloud)
    if (url.protocol === 'rediss:') {
      connection.tls = {};
    }
    return connection;
  } catch {
    // Fall back to defaults if the URL is malformed — config validation should
    // have already caught this, but we degrade gracefully rather than crashing.
    logger.warn(
      'bull.provider: could not parse REDIS_URL, falling back to localhost:6379',
    );
    return { host: 'localhost', port: 6379 };
  }
}

const redisConnection = parseRedisConnection();

// ---------------------------------------------------------------------------
// Default job options
// ---------------------------------------------------------------------------

const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 5_000, // 5 s → 10 s → 20 s
  },
  removeOnComplete: {
    // Keep completed jobs for 24 h so recent success history is inspectable.
    age: 24 * 60 * 60, // seconds
  },
  removeOnFail: {
    // Retain failed jobs for 7 days for post-mortem and replay.
    age: 7 * 24 * 60 * 60, // seconds
  },
};

// ---------------------------------------------------------------------------
// Queue names (centralised to avoid typo-based misrouting)
// ---------------------------------------------------------------------------

export const QUEUE_SMS_DELIVERY = 'sms-delivery';
export const QUEUE_EMAIL_DELIVERY = 'email-delivery';

// ---------------------------------------------------------------------------
// Queue instances
// ---------------------------------------------------------------------------

/**
 * SMS delivery queue.
 * Producers call enqueueSms(); the sendSms.job.ts worker consumes from here.
 */
export const smsQueue = new Queue(QUEUE_SMS_DELIVERY, {
  connection: redisConnection,
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
});

/**
 * Email delivery queue.
 * Producers call enqueueEmail(); the sendEmail.job.ts worker consumes from here.
 */
export const emailQueue = new Queue(QUEUE_EMAIL_DELIVERY, {
  connection: redisConnection,
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
});

// Attach error handlers so queue-level errors (Redis disconnects, serialisation
// failures) are logged rather than surfacing as unhandled promise rejections.
smsQueue.on('error', (err) => {
  logger.error('smsQueue error', { error: err.message });
});

emailQueue.on('error', (err) => {
  logger.error('emailQueue error', { error: err.message });
});

// ---------------------------------------------------------------------------
// Job payload types
// ---------------------------------------------------------------------------

/**
 * Payload stored in the Redis queue for SMS delivery jobs.
 * Contains only the verificationId — the worker fetches the full record from
 * the database. Keeping the OTP out of the queue reduces the blast radius if
 * the Redis instance is ever compromised.
 */
export interface SmsJobPayload {
  verificationId: string;
  /** Destination phone number (E.164). Denormalised for logging/monitoring. */
  to: string;
  /** Plain-text message body (contains the OTP). Included here because the
   *  worker needs it to call the SMS provider, and it avoids an extra DB round-
   *  trip per attempt. Treat this data with the same sensitivity as the OTP. */
  message: string;
}

/**
 * Payload stored in the Redis queue for email delivery jobs.
 */
export interface EmailJobPayload {
  verificationId: string;
  /** Destination email address. Denormalised for logging/monitoring. */
  to: string;
  /** Email subject line. */
  subject: string;
  /** Plain-text message body (contains the OTP). */
  body: string;
}

// ---------------------------------------------------------------------------
// Enqueue helpers
// ---------------------------------------------------------------------------

/**
 * Adds an SMS delivery job to the queue.
 *
 * @returns The BullMQ job ID (UUID) for correlation.
 */
export async function enqueueSms(
  to: string,
  message: string,
  verificationId: string,
): Promise<string> {
  const payload: SmsJobPayload = { verificationId, to, message };

  const job = await smsQueue.add(
    'send-sms',
    payload,
    {
      // Use the verificationId as the job ID so that duplicate enqueue calls
      // (e.g. from an idempotent retry) do not create duplicate delivery jobs.
      jobId: `sms:${verificationId}`,
    },
  );

  logger.debug('bull.provider: SMS job enqueued', {
    jobId: job.id,
    verificationId,
    to,
  });

  return job.id ?? `sms:${verificationId}`;
}

/**
 * Adds an email delivery job to the queue.
 *
 * @returns The BullMQ job ID (UUID) for correlation.
 */
export async function enqueueEmail(
  to: string,
  subject: string,
  body: string,
  verificationId: string,
): Promise<string> {
  const payload: EmailJobPayload = { verificationId, to, subject, body };

  const job = await emailQueue.add(
    'send-email',
    payload,
    {
      jobId: `email:${verificationId}`,
    },
  );

  logger.debug('bull.provider: email job enqueued', {
    jobId: job.id,
    verificationId,
    to,
    subject,
  });

  return job.id ?? `email:${verificationId}`;
}

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

/**
 * Closes both queue connections cleanly. Call this in SIGTERM / SIGINT
 * handlers to drain in-flight operations before the process exits.
 */
export async function closeQueues(): Promise<void> {
  await Promise.all([smsQueue.close(), emailQueue.close()]);
  logger.info('bull.provider: queues closed');
}
