/**
 * totp.validators.ts — Zod request schemas for the TOTP module.
 *
 * All string inputs are trimmed. The base32 secret used in import is
 * validated for character set only — length validation is intentionally
 * permissive because RFC 4648 base32 secrets vary in length depending
 * on the source service (16 chars minimum is enforced as a sanity floor).
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Reusable field definitions
// ---------------------------------------------------------------------------

/**
 * Base32 alphabet: A-Z and 2-7, optionally followed by padding '=' chars.
 * The regex is applied after uppercasing so that lowercase input is accepted.
 */
const base32Field = z
  .string()
  .trim()
  .toUpperCase()
  .min(16, "Secret must be at least 16 base32 characters")
  .max(256, "Secret must be 256 base32 characters or fewer")
  .regex(
    /^[A-Z2-7]+=*$/,
    "Secret must be a valid base32 string (characters A-Z and 2-7)",
  );

const issuerField = z
  .string()
  .trim()
  .min(1, "Issuer is required")
  .max(128, "Issuer must be 128 characters or fewer");

const labelField = z
  .string()
  .trim()
  .min(1, "Label is required")
  .max(256, "Label must be 256 characters or fewer");

// ---------------------------------------------------------------------------
// POST /enroll
// ---------------------------------------------------------------------------

export const enrollSchema = z.object({
  issuer: issuerField,
  label: labelField,
});

export type EnrollInput = z.infer<typeof enrollSchema>;

// ---------------------------------------------------------------------------
// POST /:id/verify
// ---------------------------------------------------------------------------

export const verifyEnrollmentSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, "Code must be at least 6 digits")
    .max(8, "Code must be at most 8 digits")
    .regex(/^\d+$/, "Code must contain only digits"),
});

export type VerifyEnrollmentInput = z.infer<typeof verifyEnrollmentSchema>;

// ---------------------------------------------------------------------------
// POST /import
// ---------------------------------------------------------------------------

export const importSchema = z.object({
  issuer: issuerField,
  label: labelField,
  secret: base32Field,
  algorithm: z
    .enum(["SHA1", "SHA256", "SHA512"])
    .optional()
    .default("SHA1"),
  digits: z
    .number()
    .int()
    .refine((v) => v === 6 || v === 8, {
      message: "Digits must be 6 or 8",
    })
    .optional()
    .default(6),
  period: z
    .number()
    .int()
    .min(15, "Period must be at least 15 seconds")
    .max(300, "Period must be at most 300 seconds")
    .optional()
    .default(30),
});

export type ImportInput = z.infer<typeof importSchema>;
