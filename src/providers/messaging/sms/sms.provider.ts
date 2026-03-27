/**
 * sms.provider.ts — SMS-specific provider interface.
 *
 * Narrows MessagingProvider's channel discriminator to 'sms' and documents
 * the SMS-specific options that adapters may accept through the `options` bag.
 * Keeping this as a sub-interface (rather than a type alias) lets future
 * SMS-only methods be added here without breaking the base interface.
 */

import type { MessagingProvider, SendMessageResult } from '../messaging.interface.js';

// ---------------------------------------------------------------------------
// SMS-specific option shape
// ---------------------------------------------------------------------------

/**
 * Well-known option keys for SMS sends.
 * Adapters MAY honour additional adapter-specific keys, but callers should
 * only rely on the fields documented here for portability.
 */
export interface SmsOptions {
  /**
   * Override the configured sender / from number for this message.
   * Useful for multi-tenant setups where different tenants have dedicated
   * sender numbers. The adapter validates the number format.
   */
  fromNumber?: string;
  /**
   * Optional external reference ID to attach to the provider send request
   * (e.g. Twilio's StatusCallback or messaging-service-sid).
   */
  statusCallbackUrl?: string;
}

// ---------------------------------------------------------------------------
// SmsProvider interface
// ---------------------------------------------------------------------------

/**
 * SmsProvider — MessagingProvider constrained to the 'sms' channel.
 *
 * All SMS adapters (Twilio, Vonage, mock) implement this interface so they
 * are interchangeable via the provider factory.
 */
export interface SmsProvider extends MessagingProvider {
  readonly channel: 'sms';

  send(
    to: string,
    message: string,
    options?: SmsOptions,
  ): Promise<SendMessageResult>;
}
