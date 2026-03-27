/**
 * sendSms.job.ts — BullMQ worker for SMS delivery.
 *
 * Consumes jobs from the 'sms-delivery' queue. For each job it:
 *   1. Retrieves the verification record to confirm it is still in a
 *      deliverable state (guards against stale retries after manual intervention).
 *   2. Calls the SMS provider (Twilio in production, mock in dev/test).
 *   3. On success: transitions Verification.status to SENT and writes a
 *      VerificationEvent for the audit trail.
 *   4. On provider failure: writes a VerificationEvent with the error detail,
 *      transitions status to FAILED if all retry attempts are exhausted,
 *      and re-throws so BullMQ retries the job according to its backoff policy.
 *   5. On permanent provider error (prefixed "PERMANENT:"): marks the
 *      verification FAILED immediately and does NOT re-throw, preventing
 *      pointless retries for invalid numbers or blacklisted recipients.
 *
 * Concurrency: 5 — conservative for SMS because Twilio rate limits are per
 * account (not per number). Increase with care.
 *
 * Security:
 *   - OTP bodies are NOT logged at info level.
 *   - verificationId is used as the job ID so idempotent re-queues cannot
 *     result in double delivery (BullMQ deduplicates by job ID).
 */

import { Worker, type Job } from 'bullmq';
import { VerificationStatus } from '@prisma/client';
import { prisma } from '../config/database.js';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';
import { createSmsProvider } from '../providers/messaging/provider.factory.js';
import {
  QUEUE_SMS_DELIVERY,
  type SmsJobPayload,
} from '../providers/queue/bull.provider.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const WORKER_CONCURRENCY = 5;

// ---------------------------------------------------------------------------
// Helper: parse the error prefix written by the Twilio adapter
// ---------------------------------------------------------------------------

function isPermanentFailure(error: string): boolean {
  return error.startsWith('PERMANENT:');
}

// ---------------------------------------------------------------------------
// Job processor
// ---------------------------------------------------------------------------

async function processSmsJob(job: Job<SmsJobPayload>): Promise<void> {
  const { verificationId, to, message } = job.data;

  logger.info('sendSms.job: processing', {
    jobId: job.id,
    verificationId,
    to,
    attempt: job.attemptsMade + 1,
  });

  // ------------------------------------------------------------------
  // 1. Guard: confirm the verification is still in a sendable state.
  //    A FAILED or VERIFIED record should not receive another SMS.
  // ------------------------------------------------------------------
  const verification = await prisma.verification.findUnique({
    where: { id: verificationId },
    select: { id: true, status: true, tenantId: true },
  });

  if (!verification) {
    logger.warn('sendSms.job: verification not found — skipping', {
      verificationId,
    });
    // Do not retry — the record was deleted or never existed.
    return;
  }

  if (
    verification.status === VerificationStatus.FAILED ||
    verification.status === VerificationStatus.VERIFIED ||
    verification.status === VerificationStatus.EXPIRED
  ) {
    logger.warn('sendSms.job: verification in terminal state — skipping', {
      verificationId,
      status: verification.status,
    });
    return;
  }

  // ------------------------------------------------------------------
  // 2. Call the SMS provider.
  // ------------------------------------------------------------------
  const smsProvider = createSmsProvider();
  const result = await smsProvider.send(to, message);

  // ------------------------------------------------------------------
  // 3a. Success path — update status and create audit event.
  // ------------------------------------------------------------------
  if (result.success) {
    await prisma.$transaction([
      prisma.verification.update({
        where: { id: verificationId },
        data: { status: VerificationStatus.SENT },
      }),
      prisma.verificationEvent.create({
        data: {
          verificationId,
          event: 'sms.sent',
          metadata: {
            providerId: result.providerId ?? null,
            jobId: job.id ?? null,
            attempt: job.attemptsMade + 1,
          },
        },
      }),
    ]);

    logger.info('sendSms.job: SMS sent successfully', {
      verificationId,
      providerId: result.providerId,
    });
    return;
  }

  // ------------------------------------------------------------------
  // 3b. Failure path — log, create event, decide whether to retry.
  // ------------------------------------------------------------------
  const error = result.error ?? 'Unknown provider error';
  const permanent = isPermanentFailure(error);
  const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 3);
  const shouldFail = permanent || isLastAttempt;

  logger.warn('sendSms.job: SMS delivery failed', {
    verificationId,
    to,
    error,
    permanent,
    attempt: job.attemptsMade + 1,
    shouldFail,
  });

  // Write the event regardless of whether we will retry.
  await prisma.verificationEvent.create({
    data: {
      verificationId,
      event: permanent ? 'sms.permanent_failure' : 'sms.delivery_failed',
      metadata: {
        error,
        jobId: job.id ?? null,
        attempt: job.attemptsMade + 1,
      },
    },
  });

  if (shouldFail) {
    // Mark the verification as FAILED so no further sends are attempted.
    await prisma.verification.update({
      where: { id: verificationId },
      data: { status: VerificationStatus.FAILED },
    });

    logger.error('sendSms.job: verification marked FAILED', {
      verificationId,
      reason: permanent ? 'permanent provider error' : 'max retries exhausted',
    });

    // Do not re-throw for permanent failures — BullMQ should not retry.
    if (permanent) return;
  }

  // Re-throw to signal BullMQ to schedule the next retry attempt.
  throw new Error(`SMS delivery failed: ${error}`);
}

// ---------------------------------------------------------------------------
// Worker instantiation
// ---------------------------------------------------------------------------

/**
 * Parse the Redis connection from the REDIS_URL for the worker.
 * Workers use their own ioredis connection, separate from the app's shared
 * client, as BullMQ recommends.
 */
function parseRedisConnection() {
  try {
    const url = new URL(config.redis.url);
    return {
      host: url.hostname || 'localhost',
      port: url.port ? parseInt(url.port, 10) : 6379,
      password: url.password || undefined,
      username:
        url.username && url.username !== 'default'
          ? url.username
          : undefined,
      tls: url.protocol === 'rediss:' ? {} : undefined,
    };
  } catch {
    return { host: 'localhost', port: 6379 };
  }
}

export const smsWorker = new Worker<SmsJobPayload>(
  QUEUE_SMS_DELIVERY,
  processSmsJob,
  {
    connection: parseRedisConnection(),
    concurrency: WORKER_CONCURRENCY,
    // Stagger worker startup to avoid thundering-herd on Redis reconnect.
    autorun: true,
  },
);

smsWorker.on('completed', (job) => {
  logger.info('sendSms.job: job completed', {
    jobId: job.id,
    verificationId: job.data.verificationId,
  });
});

smsWorker.on('failed', (job, err) => {
  logger.error('sendSms.job: job failed', {
    jobId: job?.id,
    verificationId: job?.data.verificationId,
    error: err.message,
    attemptsMade: job?.attemptsMade,
  });
});

smsWorker.on('error', (err) => {
  logger.error('sendSms.job: worker error', { error: err.message });
});

logger.info('sendSms.job: worker started', {
  queue: QUEUE_SMS_DELIVERY,
  concurrency: WORKER_CONCURRENCY,
});

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

/**
 * Closes the worker gracefully. Call this in SIGTERM / SIGINT handlers to
 * finish processing any in-flight job before the process exits.
 */
export async function closeSmsWorker(): Promise<void> {
  await smsWorker.close();
  logger.info('sendSms.job: worker closed');
}
