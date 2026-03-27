/**
 * provider.factory.ts — Messaging provider factory for AuthBox Platform.
 *
 * Centralises adapter selection logic so the rest of the application never
 * needs to know which concrete adapter is in use. Selection rules:
 *
 *   SMS:
 *     - Production environment OR all three Twilio credentials present
 *       → TwilioSmsAdapter (throws at construction if creds are missing)
 *     - Otherwise → MockSmsAdapter (safe for dev/test)
 *
 *   Email:
 *     - Production environment OR SENDGRID_API_KEY present
 *       → SendGridEmailAdapter (throws at construction if key is missing)
 *     - Otherwise → MockEmailAdapter (safe for dev/test)
 *
 * Factory functions are intentionally not singletons here — callers that need
 * a singleton should cache the result themselves (e.g. the queue setup module).
 * This keeps the factory pure and easier to test.
 */

import { config } from '../../config/index.js';
import { logger } from '../../config/logger.js';
import type { MessagingProvider } from './messaging.interface.js';

// Concrete adapters — imported lazily via explicit construction so that the
// Twilio/SendGrid adapters only validate their credentials when they are
// actually instantiated, not when this module is loaded.
import { TwilioSmsAdapter } from './sms/twilio.adapter.js';
import { MockSmsAdapter } from './sms/mock.adapter.js';
import { SendGridEmailAdapter } from './email/sendgrid.adapter.js';
import { MockEmailAdapter } from './email/mock.adapter.js';

// ---------------------------------------------------------------------------
// SMS provider factory
// ---------------------------------------------------------------------------

/**
 * Returns the appropriate SMS provider based on runtime configuration.
 *
 * Twilio is selected when:
 *   - NODE_ENV is 'production', OR
 *   - TWILIO_ACCOUNT_SID is present (allows Twilio in dev for manual testing)
 *
 * The mock adapter is returned in all other cases (development, test).
 */
export function createSmsProvider(): MessagingProvider {
  const useTwilio =
    config.server.nodeEnv === 'production' ||
    Boolean(config.sms.twilioAccountSid);

  if (useTwilio) {
    logger.info('provider.factory: using TwilioSmsAdapter');
    return new TwilioSmsAdapter();
  }

  logger.info('provider.factory: using MockSmsAdapter (dev/test)');
  return new MockSmsAdapter();
}

// ---------------------------------------------------------------------------
// Email provider factory
// ---------------------------------------------------------------------------

/**
 * Returns the appropriate email provider based on runtime configuration.
 *
 * SendGrid is selected when:
 *   - NODE_ENV is 'production', OR
 *   - SENDGRID_API_KEY is present (allows SendGrid in dev for manual testing)
 *
 * The mock adapter is returned in all other cases (development, test).
 */
export function createEmailProvider(): MessagingProvider {
  const useSendGrid =
    config.server.nodeEnv === 'production' ||
    Boolean(config.email.sendgridApiKey);

  if (useSendGrid) {
    logger.info('provider.factory: using SendGridEmailAdapter');
    return new SendGridEmailAdapter();
  }

  logger.info('provider.factory: using MockEmailAdapter (dev/test)');
  return new MockEmailAdapter();
}
