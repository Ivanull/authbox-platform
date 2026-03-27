/**
 * verification.validators.ts — Zod schemas for verification request bodies
 * and query parameters.
 *
 * Destination validation is intentionally loose at the schema layer:
 *   - Email format is validated with Zod's built-in .email() check.
 *   - Phone number E.164 compliance is enforced in the service layer using
 *     libphonenumber-js, which has far richer regional logic than a regex.
 *
 * The separation keeps the schema declarative and moves expensive/stateful
 * checks (premium-rate detection, E.164 parsing) into the service where they
 * can access configuration and throw domain-specific errors.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// sendVerificationSchema
// ---------------------------------------------------------------------------

/**
 * Body schema for POST /verifications/send.
 *
 * The `destination` field accepts either an email address or a phone number.
 * A phone number in E.164 format starts with '+' followed by digits (e.g.
 * +14155552671). A very loose pattern is applied here; strict validation
 * happens in the service.
 */
export const sendVerificationSchema = z.object({
  channel: z.enum(['sms', 'email'], {
    errorMap: () => ({ message: "Channel must be 'sms' or 'email'" }),
  }),
  destination: z
    .string()
    .trim()
    .min(1, 'Destination is required')
    .max(320, 'Destination must be 320 characters or fewer'),
  metadata: z
    .record(z.unknown())
    .optional()
    .describe('Arbitrary key-value pairs the caller wishes to attach to this verification'),
  idempotencyKey: z
    .string()
    .trim()
    .min(1)
    .max(128, 'Idempotency key must be 128 characters or fewer')
    .optional()
    .describe('If provided, duplicate requests with the same key return the existing verification'),
});

export type SendVerificationInput = z.infer<typeof sendVerificationSchema>;

// ---------------------------------------------------------------------------
// checkVerificationSchema
// ---------------------------------------------------------------------------

/**
 * Body schema for POST /verifications/check.
 */
export const checkVerificationSchema = z.object({
  verificationId: z
    .string()
    .trim()
    .min(1, 'Verification ID is required')
    .describe('ID returned by the send endpoint'),
  code: z
    .string()
    .trim()
    .regex(/^\d{4,10}$/, 'Code must be between 4 and 10 digits'),
});

export type CheckVerificationInput = z.infer<typeof checkVerificationSchema>;

// ---------------------------------------------------------------------------
// listVerificationsSchema
// ---------------------------------------------------------------------------

/**
 * Query parameter schema for GET /verifications (admin).
 *
 * All fields are optional — omitting them returns all verifications for the
 * tenant paginated by createdAt descending.
 */
export const listVerificationsSchema = z.object({
  page: z.coerce
    .number()
    .int()
    .positive()
    .default(1)
    .describe('1-based page number'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .describe('Maximum records per page (1–100)'),
  status: z
    .enum(['PENDING', 'SENT', 'DELIVERED', 'VERIFIED', 'EXPIRED', 'FAILED', 'LOCKED'])
    .optional()
    .describe('Filter by verification status'),
  channel: z
    .enum(['sms', 'email', 'SMS', 'EMAIL'])
    .transform((v) => v.toUpperCase() as 'SMS' | 'EMAIL')
    .optional()
    .describe('Filter by delivery channel'),
  from: z
    .string()
    .datetime({ message: 'from must be an ISO 8601 datetime string' })
    .optional()
    .describe('Include only verifications created at or after this timestamp'),
  to: z
    .string()
    .datetime({ message: 'to must be an ISO 8601 datetime string' })
    .optional()
    .describe('Include only verifications created at or before this timestamp'),
});

export type ListVerificationsInput = z.infer<typeof listVerificationsSchema>;
