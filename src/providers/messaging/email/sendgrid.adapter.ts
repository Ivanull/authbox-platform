/**
 * sendgrid.adapter.ts — SendGrid v3 email adapter for AuthBox Platform.
 *
 * Calls the SendGrid Mail Send API directly over HTTPS using Node's native
 * fetch (Node 18+). No @sendgrid/mail SDK is imported, reducing supply-chain
 * attack surface and keeping the bundle lean.
 *
 * API reference:
 *   POST https://api.sendgrid.com/v3/mail/send
 *   Auth: Bearer <API_KEY>
 *
 * Content strategy:
 *   When options.html is provided the email is sent as multipart/alternative
 *   so mail clients that cannot render HTML fall back to the plain-text version.
 *   When only a plain-text message is given it is sent as text/plain.
 *
 * Error handling:
 *   SendGrid returns HTTP 202 on accepted delivery. 4xx responses include a
 *   JSON error body; 5xx responses may not. We categorise errors as permanent
 *   (unsubscribed, invalid address) or transient (rate limit, server error) so
 *   the job worker can skip retries on permanent failures.
 *
 * Security:
 *   The API key is never logged. Email body is logged at debug level only,
 *   which should be disabled in production via LOG_LEVEL=info.
 */

import { logger } from '../../../config/logger.js';
import { config } from '../../../config/index.js';
import type { SendMessageResult } from '../messaging.interface.js';
import type { EmailOptions, EmailProvider } from './email.provider.js';

// ---------------------------------------------------------------------------
// SendGrid API types (minimal)
// ---------------------------------------------------------------------------

interface SendGridPersonalization {
  to: Array<{ email: string }>;
}

interface SendGridContent {
  type: 'text/plain' | 'text/html';
  value: string;
}

interface SendGridFrom {
  email: string;
  name?: string;
}

interface SendGridPayload {
  personalizations: SendGridPersonalization[];
  from: SendGridFrom;
  reply_to?: SendGridFrom;
  subject: string;
  content: SendGridContent[];
}

interface SendGridErrorResponse {
  errors?: Array<{ message: string; field?: string; help?: string }>;
}

// ---------------------------------------------------------------------------
// SendGrid error codes / categories that indicate permanent failures
// ---------------------------------------------------------------------------

/**
 * HTTP status codes from SendGrid that represent permanent failures which
 * should NOT be retried (bad recipient, unsubscribed, API key revoked, etc.).
 */
const PERMANENT_HTTP_STATUSES = new Set([400, 401, 403, 413]);

const SENDGRID_API_URL = 'https://api.sendgrid.com/v3/mail/send';
const SENDGRID_VALIDATE_URL = 'https://api.sendgrid.com/v3/scopes';

// ---------------------------------------------------------------------------
// SendGridEmailAdapter
// ---------------------------------------------------------------------------

export class SendGridEmailAdapter implements EmailProvider {
  readonly channel = 'email' as const;

  private readonly apiKey: string;
  private readonly defaultFrom: string;

  constructor() {
    const { sendgridApiKey, sendgridFromEmail } = config.email;

    if (!sendgridApiKey) {
      throw new Error(
        'SendGridEmailAdapter: SENDGRID_API_KEY must be set before instantiating ' +
          'the SendGrid adapter.',
      );
    }

    this.apiKey = sendgridApiKey;
    this.defaultFrom = sendgridFromEmail;
  }

  // -------------------------------------------------------------------------
  // send
  // -------------------------------------------------------------------------

  async send(
    to: string,
    message: string,
    options?: EmailOptions,
  ): Promise<SendMessageResult> {
    const subject = options?.subject ?? 'Your verification code';
    const fromEmail = options?.from ?? this.defaultFrom;
    const fromName = options?.fromName;

    logger.debug('SendGridEmailAdapter: sending email', {
      to,
      subject,
      from: fromEmail,
      hasHtml: Boolean(options?.html),
    });

    const content: SendGridContent[] = [
      { type: 'text/plain', value: message },
    ];

    if (options?.html) {
      content.push({ type: 'text/html', value: options.html });
    }

    const payload: SendGridPayload = {
      personalizations: [{ to: [{ email: to }] }],
      from: fromName ? { email: fromEmail, name: fromName } : { email: fromEmail },
      subject,
      content,
    };

    if (options?.replyTo) {
      payload.reply_to = { email: options.replyTo };
    }

    let response: Response;
    try {
      response = await fetch(SENDGRID_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'User-Agent': 'AuthBox-Platform/1.0 (no-sdk)',
        },
        body: JSON.stringify(payload),
      });
    } catch (networkErr) {
      const errMsg =
        networkErr instanceof Error ? networkErr.message : String(networkErr);
      logger.error('SendGridEmailAdapter: network error', {
        to,
        error: errMsg,
      });
      throw new Error(`SendGrid network error: ${errMsg}`);
    }

    // SendGrid returns 202 Accepted on success (delivery is async).
    if (response.status === 202) {
      // SendGrid does not return a message ID in the body for v3 mail/send;
      // the X-Message-Id header carries it.
      const messageId = response.headers.get('X-Message-Id') ?? undefined;
      logger.info('SendGridEmailAdapter: email accepted for delivery', {
        to,
        messageId,
      });
      return { success: true, providerId: messageId };
    }

    // Parse error body (best-effort — 5xx may not return JSON).
    let sgError: SendGridErrorResponse = {};
    try {
      sgError = (await response.json()) as SendGridErrorResponse;
    } catch {
      // Non-JSON body on 5xx; proceed with generic error message.
    }

    const errorMessages =
      sgError.errors?.map((e) => e.message).join('; ') ??
      `HTTP ${response.status}`;

    const isPermanent = PERMANENT_HTTP_STATUSES.has(response.status);

    logger.warn('SendGridEmailAdapter: delivery failure', {
      to,
      httpStatus: response.status,
      isPermanent,
      errorMessages,
    });

    const wrappedError = isPermanent
      ? `PERMANENT:${response.status}:${errorMessages}`
      : `TRANSIENT:${response.status}:${errorMessages}`;

    return { success: false, error: wrappedError };
  }

  // -------------------------------------------------------------------------
  // checkHealth
  // -------------------------------------------------------------------------

  /**
   * Verifies that the API key is valid by querying the /v3/scopes endpoint.
   * This is a cheap read-only call that requires no special scopes.
   */
  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch(SENDGRID_VALIDATE_URL, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'User-Agent': 'AuthBox-Platform/1.0 (no-sdk)',
        },
        signal: AbortSignal.timeout(5_000),
      });

      if (response.status === 200) {
        logger.debug('SendGridEmailAdapter: health check passed');
        return true;
      }

      logger.warn('SendGridEmailAdapter: health check failed', {
        httpStatus: response.status,
      });
      return false;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error('SendGridEmailAdapter: health check error', { error: errMsg });
      return false;
    }
  }
}
