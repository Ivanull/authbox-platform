/**
 * sendEmail.job.ts — BullMQ worker for email delivery.
 *
 * Consumes jobs from the 'email-delivery' queue. For each job it:
 *   1. Retrieves the verification record to confirm it is still in a
 *      deliverable state (guards against stale retries after manual intervention).
 *   2. Renders a minimal but well-structured HTML OTP email template.
 *   3. Calls the email provider (SendGrid in production, mock in dev/test).
 *   4. On success: transitions Verification.status to SENT and writes a
 *      VerificationEvent for the audit trail.
 *   5. On provider failure: writes a VerificationEvent with the error detail,
 *      transitions status to FAILED if all retry attempts are exhausted,
 *      and re-throws so BullMQ retries the job according to its backoff policy.
 *   6. On permanent provider error (prefixed "PERMANENT:"): marks the
 *      verification FAILED immediately and does NOT re-throw.
 *
 * Concurrency: 10 — email has higher throughput headroom than SMS. SendGrid's
 * free tier handles 100 emails/day; paid tiers are significantly higher.
 *
 * Security:
 *   - OTP values are NOT logged at info level.
 *   - verificationId is used as the job ID so idempotent re-queues cannot
 *     result in double delivery.
 */

import { Worker, type Job } from 'bullmq';
import { VerificationStatus } from '@prisma/client';
import { prisma } from '../config/database.js';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';
import { createEmailProvider } from '../providers/messaging/provider.factory.js';
import type { EmailOptions } from '../providers/messaging/email/email.provider.js';
import {
  QUEUE_EMAIL_DELIVERY,
  type EmailJobPayload,
} from '../providers/queue/bull.provider.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const WORKER_CONCURRENCY = 10;

// ---------------------------------------------------------------------------
// OTP Email template
// ---------------------------------------------------------------------------

/**
 * Renders a minimal, accessible HTML email containing the OTP.
 *
 * Design principles:
 *   - Inline styles only — email clients strip <style> blocks.
 *   - Table-based layout for Outlook compatibility.
 *   - High-contrast, large font for the OTP digit display.
 *   - Expiry notice and security disclaimer included to reduce support tickets.
 *
 * @param otp     The OTP string (e.g. "847263").
 * @param subject The email subject line, reused in the preview text.
 */
function renderOtpEmailHtml(otp: string, subject: string): string {
  const expiryMinutes = config.otp.expiryMinutes;
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <!-- Preview text (hidden, shown in mail client preview pane) -->
  <span style="display:none;max-height:0;overflow:hidden;mso-hide:all;">
    Your verification code is ${escapeHtml(otp)}. Valid for ${expiryMinutes} minutes.
  </span>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
         style="background-color:#f4f4f5;min-width:100%;">
    <tr>
      <td align="center" style="padding:40px 16px;">

        <!-- Card -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="max-width:480px;background-color:#ffffff;border-radius:8px;
                      box-shadow:0 1px 3px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="padding:32px 40px 24px;border-bottom:1px solid #e4e4e7;">
              <p style="margin:0;font-size:20px;font-weight:700;color:#18181b;line-height:1.4;">
                AuthBox
              </p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:32px 40px;">
              <h1 style="margin:0 0 8px;font-size:18px;font-weight:600;color:#18181b;line-height:1.4;">
                Your verification code
              </h1>
              <p style="margin:0 0 24px;font-size:14px;color:#71717a;line-height:1.6;">
                Use the code below to complete your verification. It expires in
                <strong>${expiryMinutes} minutes</strong>.
              </p>

              <!-- OTP block -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center"
                      style="padding:20px;background-color:#f4f4f5;border-radius:6px;
                             letter-spacing:0.25em;">
                    <span style="font-size:36px;font-weight:700;color:#18181b;
                                 font-variant-numeric:tabular-nums;font-family:
                                 'SF Mono','Fira Code','Fira Mono','Roboto Mono',monospace;">
                      ${escapeHtml(otp)}
                    </span>
                  </td>
                </tr>
              </table>

              <p style="margin:24px 0 0;font-size:13px;color:#a1a1aa;line-height:1.6;">
                If you did not request this code, you can safely ignore this email.
                Never share this code with anyone.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:16px 40px 24px;border-top:1px solid #e4e4e7;">
              <p style="margin:0;font-size:12px;color:#a1a1aa;line-height:1.6;">
                &copy; ${year} AuthBox. All rights reserved.
              </p>
            </td>
          </tr>

        </table>
        <!-- /Card -->

      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Minimal HTML entity escaping for user-controlled strings injected into HTML. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Helper: parse the error prefix written by the SendGrid adapter
// ---------------------------------------------------------------------------

function isPermanentFailure(error: string): boolean {
  return error.startsWith('PERMANENT:');
}

// ---------------------------------------------------------------------------
// Job processor
// ---------------------------------------------------------------------------

async function processEmailJob(job: Job<EmailJobPayload>): Promise<void> {
  const { verificationId, to, subject, body } = job.data;

  logger.info('sendEmail.job: processing', {
    jobId: job.id,
    verificationId,
    to,
    attempt: job.attemptsMade + 1,
  });

  // ------------------------------------------------------------------
  // 1. Guard: confirm the verification is still in a deliverable state.
  // ------------------------------------------------------------------
  const verification = await prisma.verification.findUnique({
    where: { id: verificationId },
    select: { id: true, status: true, tenantId: true },
  });

  if (!verification) {
    logger.warn('sendEmail.job: verification not found — skipping', {
      verificationId,
    });
    return;
  }

  if (
    verification.status === VerificationStatus.FAILED ||
    verification.status === VerificationStatus.VERIFIED ||
    verification.status === VerificationStatus.EXPIRED
  ) {
    logger.warn('sendEmail.job: verification in terminal state — skipping', {
      verificationId,
      status: verification.status,
    });
    return;
  }

  // ------------------------------------------------------------------
  // 2. Render the HTML template.
  //    The body payload contains the OTP text (e.g. "Your code is 123456").
  //    We pass the raw OTP for the large display; the full body becomes
  //    the plain-text fallback.
  // ------------------------------------------------------------------
  const html = renderOtpEmailHtml(body, subject);

  const emailOptions: EmailOptions = {
    subject,
    html,
    fromName: 'AuthBox',
  };

  // ------------------------------------------------------------------
  // 3. Call the email provider.
  // ------------------------------------------------------------------
  const emailProvider = createEmailProvider();
  const result = await emailProvider.send(to, body, emailOptions as Record<string, unknown>);

  // ------------------------------------------------------------------
  // 4a. Success path.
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
          event: 'email.sent',
          metadata: {
            providerId: result.providerId ?? null,
            jobId: job.id ?? null,
            attempt: job.attemptsMade + 1,
          },
        },
      }),
    ]);

    logger.info('sendEmail.job: email sent successfully', {
      verificationId,
      providerId: result.providerId,
    });
    return;
  }

  // ------------------------------------------------------------------
  // 4b. Failure path.
  // ------------------------------------------------------------------
  const error = result.error ?? 'Unknown provider error';
  const permanent = isPermanentFailure(error);
  const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 3);
  const shouldFail = permanent || isLastAttempt;

  logger.warn('sendEmail.job: email delivery failed', {
    verificationId,
    to,
    error,
    permanent,
    attempt: job.attemptsMade + 1,
    shouldFail,
  });

  await prisma.verificationEvent.create({
    data: {
      verificationId,
      event: permanent ? 'email.permanent_failure' : 'email.delivery_failed',
      metadata: {
        error,
        jobId: job.id ?? null,
        attempt: job.attemptsMade + 1,
      },
    },
  });

  if (shouldFail) {
    await prisma.verification.update({
      where: { id: verificationId },
      data: { status: VerificationStatus.FAILED },
    });

    logger.error('sendEmail.job: verification marked FAILED', {
      verificationId,
      reason: permanent ? 'permanent provider error' : 'max retries exhausted',
    });

    if (permanent) return;
  }

  throw new Error(`Email delivery failed: ${error}`);
}

// ---------------------------------------------------------------------------
// Worker instantiation
// ---------------------------------------------------------------------------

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

export const emailWorker = new Worker<EmailJobPayload>(
  QUEUE_EMAIL_DELIVERY,
  processEmailJob,
  {
    connection: parseRedisConnection(),
    concurrency: WORKER_CONCURRENCY,
    autorun: true,
  },
);

emailWorker.on('completed', (job) => {
  logger.info('sendEmail.job: job completed', {
    jobId: job.id,
    verificationId: job.data.verificationId,
  });
});

emailWorker.on('failed', (job, err) => {
  logger.error('sendEmail.job: job failed', {
    jobId: job?.id,
    verificationId: job?.data.verificationId,
    error: err.message,
    attemptsMade: job?.attemptsMade,
  });
});

emailWorker.on('error', (err) => {
  logger.error('sendEmail.job: worker error', { error: err.message });
});

logger.info('sendEmail.job: worker started', {
  queue: QUEUE_EMAIL_DELIVERY,
  concurrency: WORKER_CONCURRENCY,
});

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

/**
 * Closes the worker gracefully. Call this in SIGTERM / SIGINT handlers to
 * finish processing any in-flight job before the process exits.
 */
export async function closeEmailWorker(): Promise<void> {
  await emailWorker.close();
  logger.info('sendEmail.job: worker closed');
}
