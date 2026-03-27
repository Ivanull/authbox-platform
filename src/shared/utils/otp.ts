/**
 * otp.ts — One-time password generation, hashing, and verification.
 *
 * Security design:
 *   - OTPs are generated using crypto.randomInt() which is cryptographically
 *     secure. Math.random() is explicitly NOT used — it is not a CSPRNG.
 *   - OTPs are NEVER stored in plaintext. Only the SHA-256 hash is persisted.
 *   - Verification uses a constant-time comparison to prevent timing attacks.
 *   - Leading zeros are preserved so that a 6-digit OTP is always 6 characters
 *     (e.g., "042917"), regardless of the numeric value.
 *
 * Typical usage:
 *   1. Generate:   const otp = generateOtp(6);
 *   2. Send:       await sendSms(phone, `Your code is ${otp}`);
 *   3. Store hash: await db.otpTokens.create({ hash: hashOtp(otp), ... });
 *   4. Verify:     const ok = verifyOtp(submittedCode, storedHash);
 */

import crypto from "node:crypto";
import { constantTimeCompare } from "./crypto.js";

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

/**
 * Generates a cryptographically secure numeric OTP of exactly `length` digits,
 * left-padded with zeros so the returned string is always `length` characters.
 *
 * @param length  Number of digits (1–10). Values outside this range throw.
 * @returns       A zero-padded numeric string, e.g. "042917" for length 6.
 */
export function generateOtp(length: number): string {
  if (!Number.isInteger(length) || length < 1 || length > 10) {
    throw new RangeError("OTP length must be an integer between 1 and 10.");
  }

  // The maximum value for an N-digit OTP is 10^N - 1.
  // crypto.randomInt(min, max) returns a value in [min, max).
  const max = Math.pow(10, length); // exclusive upper bound
  const otp = crypto.randomInt(0, max);

  // Zero-pad to ensure the string is exactly `length` characters.
  return String(otp).padStart(length, "0");
}

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------

/**
 * Returns the SHA-256 hex digest of the OTP string.
 * This is the value that should be stored in the database.
 *
 * @param otp  The plaintext OTP (as produced by {@link generateOtp}).
 */
export function hashOtp(otp: string): string {
  if (!otp) {
    throw new Error("OTP must not be empty.");
  }
  return crypto.createHash("sha256").update(otp, "utf8").digest("hex");
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

/**
 * Verifies a user-submitted OTP against a stored SHA-256 hash.
 *
 * The comparison is performed in constant time to prevent timing-based
 * side-channel attacks (an attacker must not be able to determine how many
 * characters of their guess were correct by measuring response time).
 *
 * @param submitted   The raw OTP entered by the user.
 * @param storedHash  The SHA-256 hex digest previously returned by
 *                    {@link hashOtp} and persisted in the database.
 * @returns           `true` if the submitted OTP matches the stored hash.
 */
export function verifyOtp(submitted: string, storedHash: string): boolean {
  if (!submitted || !storedHash) {
    return false;
  }

  // Normalise: strip whitespace that users sometimes introduce.
  const normalised = submitted.trim();

  // Reject obviously invalid input before hashing to avoid unnecessary work,
  // but do it without short-circuiting on content to preserve constant-time
  // properties for the final comparison step.
  if (!/^\d+$/.test(normalised)) {
    // Non-numeric input can never match — still do a dummy compare so that
    // the function always takes a similar code path.
    const dummyHash = hashOtp("000000");
    constantTimeCompare(dummyHash, storedHash);
    return false;
  }

  const submittedHash = hashOtp(normalised);
  return constantTimeCompare(submittedHash, storedHash);
}
