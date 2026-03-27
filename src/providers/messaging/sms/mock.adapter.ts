/**
 * mock.adapter.ts — In-memory SMS adapter for development and testing.
 *
 * Never delivers to a real carrier. Captures every outbound send in an
 * in-memory store so tests can assert on what was dispatched without
 * standing up a real Twilio account or any network infrastructure.
 *
 * Usage in tests:
 *   import { getSentMessages, clearSentMessages } from './mock.adapter.js';
 *
 *   beforeEach(() => clearSentMessages());
 *
 *   it('sends an OTP via SMS', async () => {
 *     await verificationService.send(...);
 *     const msgs = getSentMessages();
 *     expect(msgs).toHaveLength(1);
 *     expect(msgs[0].to).toBe('+15550001234');
 *   });
 *
 * Thread-safety: Node.js runs in a single thread — no synchronisation needed.
 */

import { logger } from '../../../config/logger.js';
import type { SendMessageResult } from '../messaging.interface.js';
import type { SmsOptions, SmsProvider } from './sms.provider.js';

// ---------------------------------------------------------------------------
// In-memory store
// ---------------------------------------------------------------------------

export interface SentSmsRecord {
  to: string;
  message: string;
  options?: SmsOptions;
  sentAt: Date;
  /** Synthetic provider ID assigned by the mock for correlation in tests. */
  providerId: string;
}

/** Module-level store. Survives across multiple adapter instances within a process. */
const sentMessages: SentSmsRecord[] = [];

let mockMessageCounter = 0;

/**
 * Returns a shallow copy of all SMS messages dispatched since the last
 * {@link clearSentMessages} call (or process start).
 */
export function getSentMessages(): ReadonlyArray<SentSmsRecord> {
  return [...sentMessages];
}

/**
 * Wipes the in-memory store. Call this in beforeEach() to isolate test cases.
 */
export function clearSentMessages(): void {
  sentMessages.length = 0;
  mockMessageCounter = 0;
}

// ---------------------------------------------------------------------------
// MockSmsAdapter
// ---------------------------------------------------------------------------

export class MockSmsAdapter implements SmsProvider {
  readonly channel = 'sms' as const;

  async send(
    to: string,
    message: string,
    options?: SmsOptions,
  ): Promise<SendMessageResult> {
    mockMessageCounter += 1;
    const providerId = `MOCK_SMS_${String(mockMessageCounter).padStart(6, '0')}`;

    const record: SentSmsRecord = {
      to,
      message,
      options,
      sentAt: new Date(),
      providerId,
    };

    sentMessages.push(record);

    logger.debug('MockSmsAdapter: SMS logged (not delivered)', {
      to,
      providerId,
      bodyLength: message.length,
      body: message, // safe to log in dev/test — never do this in a real adapter
    });

    return { success: true, providerId };
  }

  async checkHealth(): Promise<boolean> {
    logger.debug('MockSmsAdapter: health check — always healthy');
    return true;
  }
}
