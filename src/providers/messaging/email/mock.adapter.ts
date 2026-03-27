/**
 * mock.adapter.ts — In-memory email adapter for development and testing.
 *
 * Never sends to a real mail server. Captures every outbound email in an
 * in-memory store so tests can assert on what was dispatched without
 * configuring SendGrid or any SMTP infrastructure.
 *
 * Usage in tests:
 *   import { getSentEmails, clearSentEmails } from './mock.adapter.js';
 *
 *   beforeEach(() => clearSentEmails());
 *
 *   it('sends an OTP via email', async () => {
 *     await verificationService.send(...);
 *     const emails = getSentEmails();
 *     expect(emails).toHaveLength(1);
 *     expect(emails[0].to).toBe('user@example.com');
 *     expect(emails[0].options?.subject).toContain('verification');
 *   });
 *
 * Thread-safety: Node.js runs in a single thread — no synchronisation needed.
 */

import { logger } from '../../../config/logger.js';
import type { SendMessageResult } from '../messaging.interface.js';
import type { EmailOptions, EmailProvider } from './email.provider.js';

// ---------------------------------------------------------------------------
// In-memory store
// ---------------------------------------------------------------------------

export interface SentEmailRecord {
  to: string;
  message: string;
  options?: EmailOptions;
  sentAt: Date;
  /** Synthetic provider ID assigned by the mock for correlation in tests. */
  providerId: string;
}

/** Module-level store. Survives across multiple adapter instances within a process. */
const sentEmails: SentEmailRecord[] = [];

let mockEmailCounter = 0;

/**
 * Returns a shallow copy of all emails dispatched since the last
 * {@link clearSentEmails} call (or process start).
 */
export function getSentEmails(): ReadonlyArray<SentEmailRecord> {
  return [...sentEmails];
}

/**
 * Wipes the in-memory store. Call this in beforeEach() to isolate test cases.
 */
export function clearSentEmails(): void {
  sentEmails.length = 0;
  mockEmailCounter = 0;
}

// ---------------------------------------------------------------------------
// MockEmailAdapter
// ---------------------------------------------------------------------------

export class MockEmailAdapter implements EmailProvider {
  readonly channel = 'email' as const;

  async send(
    to: string,
    message: string,
    options?: EmailOptions,
  ): Promise<SendMessageResult> {
    mockEmailCounter += 1;
    const providerId = `MOCK_EMAIL_${String(mockEmailCounter).padStart(6, '0')}`;

    const record: SentEmailRecord = {
      to,
      message,
      options,
      sentAt: new Date(),
      providerId,
    };

    sentEmails.push(record);

    logger.debug('MockEmailAdapter: email logged (not delivered)', {
      to,
      subject: options?.subject ?? '(no subject)',
      providerId,
      hasHtml: Boolean(options?.html),
      bodyLength: message.length,
    });

    return { success: true, providerId };
  }

  async checkHealth(): Promise<boolean> {
    logger.debug('MockEmailAdapter: health check — always healthy');
    return true;
  }
}
