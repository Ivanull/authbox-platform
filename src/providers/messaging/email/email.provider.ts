/**
 * email.provider.ts — Email-specific provider interface.
 *
 * Narrows MessagingProvider's channel discriminator to 'email' and documents
 * the email-specific options that all email adapters must understand.
 * Additional adapter-specific keys (template IDs, categories, tracking flags)
 * may be passed through the same options bag but are not guaranteed to be
 * honoured by all adapters.
 */

import type { MessagingProvider, SendMessageResult } from '../messaging.interface.js';

// ---------------------------------------------------------------------------
// Email-specific option shape
// ---------------------------------------------------------------------------

/**
 * Well-known option keys for email sends.
 * All fields are optional because the adapters have sensible defaults
 * (subject falls back to a generic OTP subject, html falls back to plain text,
 * from falls back to the configured default sender).
 */
export interface EmailOptions {
  /**
   * Email subject line. If omitted the adapter uses a generic subject such as
   * "Your verification code".
   */
  subject?: string;
  /**
   * HTML version of the email body. If provided, both plain-text (message arg)
   * and HTML are sent as a multipart/alternative message so clients that
   * cannot render HTML fall back to the plain-text version.
   */
  html?: string;
  /**
   * Override the default sender address for this message.
   * Must be a verified sender in the provider's account.
   */
  from?: string;
  /**
   * Human-readable display name that accompanies the from address.
   * E.g. "AuthBox" so recipients see "AuthBox <noreply@authbox.dev>".
   */
  fromName?: string;
  /**
   * Reply-to address. If omitted no Reply-To header is set.
   */
  replyTo?: string;
}

// ---------------------------------------------------------------------------
// EmailProvider interface
// ---------------------------------------------------------------------------

/**
 * EmailProvider — MessagingProvider constrained to the 'email' channel.
 *
 * All email adapters (SendGrid, SMTP, mock) implement this interface so they
 * are interchangeable via the provider factory.
 */
export interface EmailProvider extends MessagingProvider {
  readonly channel: 'email';

  send(
    to: string,
    message: string,
    options?: EmailOptions,
  ): Promise<SendMessageResult>;
}
