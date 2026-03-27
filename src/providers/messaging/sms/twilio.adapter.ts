/**
 * twilio.adapter.ts — Twilio SMS adapter for AuthBox Platform.
 *
 * Calls the Twilio Messaging REST API directly over HTTPS using Node's native
 * fetch (Node 18+). No Twilio SDK is imported, eliminating a large transitive
 * dependency and reducing supply-chain attack surface.
 *
 * API reference:
 *   POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json
 *   Auth: HTTP Basic — username = AccountSid, password = AuthToken
 *
 * Error handling:
 *   Twilio returns HTTP 201 on success and 4xx/5xx on failure, with a JSON
 *   body containing `code` (Twilio error code) and `message`. We surface these
 *   as SendMessageResult.error rather than throwing so the job worker can
 *   decide how to retry.
 *
 * Security:
 *   Credentials are never logged. The message body is never logged at info
 *   level — only a redacted indicator at debug level.
 */

import { logger } from '../../../config/logger.js';
import { config } from '../../../config/index.js';
import type { SendMessageResult } from '../messaging.interface.js';
import type { SmsOptions, SmsProvider } from './sms.provider.js';

// ---------------------------------------------------------------------------
// Twilio API types (minimal — only the fields we care about)
// ---------------------------------------------------------------------------

interface TwilioSuccessResponse {
  sid: string;
  status: string;
  to: string;
}

interface TwilioErrorResponse {
  code: number;
  message: string;
  more_info: string;
  status: number;
}

// ---------------------------------------------------------------------------
// Twilio error codes that indicate a permanent failure (not worth retrying)
// ---------------------------------------------------------------------------

const PERMANENT_FAILURE_CODES = new Set([
  21211, // Invalid 'To' phone number
  21214, // 'To' phone number cannot receive SMS
  21408, // Permission to send SMS to the given region has not been enabled
  21610, // The message From/To pair violates a blacklist rule
  21614, // 'To' number is not a valid mobile number
  21615, // The destination phone number is blacklisted
  21617, // The concatenated message body exceeds the 1600 character limit
  30003, // Unreachable destination handset
  30004, // Message blocked
  30005, // Unknown destination handset
  30006, // Landline or unreachable carrier
  30007, // Carrier violation
  30008, // Unknown error
]);

// ---------------------------------------------------------------------------
// TwilioSmsAdapter
// ---------------------------------------------------------------------------

export class TwilioSmsAdapter implements SmsProvider {
  readonly channel = 'sms' as const;

  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromNumber: string;
  private readonly baseUrl: string;

  constructor() {
    const { twilioAccountSid, twilioAuthToken, twilioFromNumber } = config.sms;

    if (!twilioAccountSid || !twilioAuthToken || !twilioFromNumber) {
      throw new Error(
        'TwilioSmsAdapter: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and ' +
          'TWILIO_FROM_NUMBER must all be set before instantiating the Twilio adapter.',
      );
    }

    this.accountSid = twilioAccountSid;
    this.authToken = twilioAuthToken;
    this.fromNumber = twilioFromNumber;
    this.baseUrl =
      `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}`;
  }

  // -------------------------------------------------------------------------
  // send
  // -------------------------------------------------------------------------

  async send(
    to: string,
    message: string,
    options?: SmsOptions,
  ): Promise<SendMessageResult> {
    const from = options?.fromNumber ?? this.fromNumber;

    logger.debug('TwilioSmsAdapter: sending SMS', {
      to,
      from,
      bodyLength: message.length,
    });

    const body = new URLSearchParams({
      To: to,
      From: from,
      Body: message,
    });

    if (options?.statusCallbackUrl) {
      body.append('StatusCallback', options.statusCallbackUrl);
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: this.buildBasicAuth(),
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'AuthBox-Platform/1.0 (no-sdk)',
        },
        body: body.toString(),
      });
    } catch (networkErr) {
      // Network-level failure (DNS, timeout, TLS). Let the job worker retry.
      const message_ =
        networkErr instanceof Error ? networkErr.message : String(networkErr);
      logger.error('TwilioSmsAdapter: network error', { to, error: message_ });
      throw new Error(`Twilio network error: ${message_}`);
    }

    const rawBody = await response.text();

    if (response.status === 201) {
      const data = JSON.parse(rawBody) as TwilioSuccessResponse;
      logger.info('TwilioSmsAdapter: SMS accepted', {
        to,
        sid: data.sid,
        status: data.status,
      });
      return { success: true, providerId: data.sid };
    }

    // Twilio returned a 4xx or 5xx — parse the error body.
    let twilioError: TwilioErrorResponse | null = null;
    try {
      twilioError = JSON.parse(rawBody) as TwilioErrorResponse;
    } catch {
      // Body was not valid JSON; use a generic error.
    }

    const errorCode = twilioError?.code ?? 0;
    const errorMessage = twilioError?.message ?? `HTTP ${response.status}`;
    const isPermanent = PERMANENT_FAILURE_CODES.has(errorCode);

    logger.warn('TwilioSmsAdapter: delivery failure', {
      to,
      httpStatus: response.status,
      twilioCode: errorCode,
      errorMessage,
      isPermanent,
    });

    // For permanent failures we still return success:false rather than
    // throwing — the job worker reads isPermanent from a well-known error
    // prefix to skip retries.
    const wrappedError = isPermanent
      ? `PERMANENT:${errorCode}:${errorMessage}`
      : `TRANSIENT:${errorCode}:${errorMessage}`;

    return { success: false, error: wrappedError };
  }

  // -------------------------------------------------------------------------
  // checkHealth
  // -------------------------------------------------------------------------

  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}.json`,
        {
          method: 'GET',
          headers: {
            Authorization: this.buildBasicAuth(),
            'User-Agent': 'AuthBox-Platform/1.0 (no-sdk)',
          },
          // Short timeout — we want a fast health verdict.
          signal: AbortSignal.timeout(5_000),
        },
      );

      if (response.status === 200) {
        logger.debug('TwilioSmsAdapter: health check passed');
        return true;
      }

      logger.warn('TwilioSmsAdapter: health check failed', {
        httpStatus: response.status,
      });
      return false;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('TwilioSmsAdapter: health check error', { error: message });
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private buildBasicAuth(): string {
    const credentials = Buffer.from(
      `${this.accountSid}:${this.authToken}`,
      'utf8',
    ).toString('base64');
    return `Basic ${credentials}`;
  }
}
