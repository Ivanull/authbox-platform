/**
 * messaging.interface.ts — Core contracts for all messaging providers.
 *
 * Every concrete adapter (Twilio, SendGrid, mock, etc.) must satisfy one of
 * the provider interfaces defined here. The rest of the application depends
 * only on these interfaces — never on a concrete adapter — so that providers
 * can be swapped without touching business logic.
 */

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export interface SendMessageResult {
  /** Whether the provider accepted the message for delivery. */
  success: boolean;
  /**
   * Provider's own message identifier (e.g. Twilio SID, SendGrid message ID).
   * Present on success; useful for correlation in provider dashboards and for
   * webhook delivery status callbacks.
   */
  providerId?: string;
  /**
   * Human-readable error description when success is false.
   * Must NOT contain the message body or any OTP value.
   */
  error?: string;
}

// ---------------------------------------------------------------------------
// Base provider interface
// ---------------------------------------------------------------------------

/**
 * MessagingProvider — the single abstraction all messaging adapters implement.
 *
 * Design notes:
 *  - `channel` is a readonly discriminator so the factory and callers can
 *    route to the right provider at runtime without instanceof checks.
 *  - `send()` must never throw on provider-level failures (rate limits,
 *    invalid numbers, delivery rejections). It should return
 *    `{ success: false, error: '...' }` so the caller can decide how to
 *    handle or re-queue the failure without try/catch boilerplate.
 *  - Infrastructure failures (network unreachable, Redis down) are the
 *    exception and MAY throw — the job worker's retry mechanism handles them.
 *  - `options` is intentionally open so channel-specific metadata (subject,
 *    template IDs, priority flags) can flow through without breaking the
 *    interface. Sub-interfaces pin the shape further.
 */
export interface MessagingProvider {
  readonly channel: 'sms' | 'email' | 'whatsapp';

  /**
   * Dispatch a message to a single recipient.
   *
   * @param to       Destination address. E164 phone number for SMS/WhatsApp;
   *                 email address for email.
   * @param message  Plain-text message body or OTP string.
   * @param options  Channel-specific options (subject, html, from override…).
   */
  send(
    to: string,
    message: string,
    options?: Record<string, unknown>,
  ): Promise<SendMessageResult>;

  /**
   * Probe the provider's API to verify credentials and reachability.
   * Returns true if the provider is healthy and ready to send.
   * Used by the /health endpoint and pre-flight checks in job workers.
   */
  checkHealth(): Promise<boolean>;
}
