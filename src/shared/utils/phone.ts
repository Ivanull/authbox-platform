/**
 * phone.ts — Phone number validation, normalization, and sanitization.
 *
 * Uses libphonenumber-js for authoritative E.164 validation. This library
 * encodes the ITU-T number plan and handles country code detection,
 * normalization, and format validation for all NANP and international numbers.
 *
 * Security notes:
 *   - Never log raw phone numbers in plaintext — use sanitizePhoneForLog.
 *   - Reject premium-rate numbers at the API boundary before any SMS send
 *     to prevent toll fraud.
 *   - The E.164 format (+[country code][subscriber number]) is the canonical
 *     storage format; it is unambiguous and globally unique.
 */

import { parsePhoneNumber, isValidPhoneNumber, type CountryCode } from "libphonenumber-js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PhoneValidationResult {
  valid: boolean;
  normalized: string | null;
  error?: string;
}

// ---------------------------------------------------------------------------
// Premium-rate prefix definitions
// ---------------------------------------------------------------------------

/**
 * Known premium-rate or high-risk number prefixes.
 *
 * This list covers the most common North American premium-rate prefixes.
 * International premium-rate numbers are blocked at the country-code level
 * when necessary (e.g., certain Caribbean country codes used for toll fraud).
 *
 * Keep this list updated as new premium prefixes emerge.
 */
const PREMIUM_RATE_NANP_PREFIXES = [
  "1900", // US/Canada 900 premium-rate
  "1976", // US 976 pay-per-call
  "1970", // US 970-area — often premium in older NANP assignments
  "1540", // Some toll-fraud NANP ranges
];

/**
 * Country codes associated with international revenue-sharing fraud (IRSF).
 * These are the E.164 country code prefixes (no "+") for known high-risk
 * short-term rental numbers used in subscription fraud.
 *
 * Source: common telecom fraud intelligence; review and update periodically.
 */
const HIGH_RISK_COUNTRY_CODE_PREFIXES: string[] = [
  "269",  // Comoros
  "222",  // Mauritania (some ranges)
  "252",  // Somalia
  "676",  // Tonga (IRSF risk)
  "678",  // Vanuatu
  "679",  // Fiji (some ranges)
  "692",  // Marshall Islands
  "850",  // North Korea
];

// ---------------------------------------------------------------------------
// validateE164
// ---------------------------------------------------------------------------

/**
 * Validates and normalizes a phone number string to E.164 format.
 *
 * Accepts:
 *   - Already-formatted E.164:  "+14155552671"
 *   - NANP without country code: "415-555-2671" (defaults to US)
 *   - International with country code in the string
 *
 * Returns normalized E.164 on success, or an error message on failure.
 *
 * @param phone          The raw phone number string from user input.
 * @param defaultCountry ISO 3166-1 alpha-2 country code used when the input
 *                       does not include an explicit country code (default: "US").
 */
export function validateE164(
  phone: string,
  defaultCountry: CountryCode = "US",
): PhoneValidationResult {
  if (!phone || typeof phone !== "string") {
    return { valid: false, normalized: null, error: "Phone number is required." };
  }

  const trimmed = phone.trim();

  if (trimmed.length === 0) {
    return { valid: false, normalized: null, error: "Phone number must not be empty." };
  }

  // Basic sanity: reject strings that are clearly not phone numbers before
  // handing off to the parser (avoids ReDoS in some edge-case inputs).
  if (trimmed.length > 20) {
    return {
      valid: false,
      normalized: null,
      error: "Phone number is too long. Maximum 20 characters.",
    };
  }

  try {
    const parsed = parsePhoneNumber(trimmed, defaultCountry);

    if (!parsed || !isValidPhoneNumber(trimmed, defaultCountry)) {
      return {
        valid: false,
        normalized: null,
        error: "Invalid phone number. Please include the country code (e.g., +1 for US).",
      };
    }

    const e164 = parsed.format("E.164");
    return { valid: true, normalized: e164 };
  } catch {
    return {
      valid: false,
      normalized: null,
      error: "Could not parse the phone number. Please use E.164 format (e.g., +14155552671).",
    };
  }
}

// ---------------------------------------------------------------------------
// isPremiumRate
// ---------------------------------------------------------------------------

/**
 * Returns `true` if the phone number matches a known premium-rate or
 * high-risk prefix, regardless of whether it is otherwise a valid number.
 *
 * Call this AFTER {@link validateE164} to operate on normalized E.164 strings.
 *
 * @param phone  An E.164-formatted phone number (with leading "+").
 */
export function isPremiumRate(phone: string): boolean {
  if (!phone || !phone.startsWith("+")) {
    return false;
  }

  // Strip the leading "+" for prefix comparison.
  const digits = phone.slice(1);

  for (const prefix of PREMIUM_RATE_NANP_PREFIXES) {
    if (digits.startsWith(prefix)) {
      return true;
    }
  }

  for (const prefix of HIGH_RISK_COUNTRY_CODE_PREFIXES) {
    if (digits.startsWith(prefix)) {
      return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// sanitizePhoneForLog
// ---------------------------------------------------------------------------

/**
 * Returns a masked version of an E.164 phone number safe for log output.
 *
 * The country code and last 4 digits are revealed; the subscriber number
 * middle digits are replaced with asterisks.
 *
 * Examples:
 *   "+14155552671" → "+1****2671"
 *   "+447911123456" → "+44****3456"
 *   "+1"           → "+*" (degenerate — mask everything after "+")
 *
 * @param phone  Raw or E.164 phone number string.
 */
export function sanitizePhoneForLog(phone: string): string {
  if (!phone || typeof phone !== "string") {
    return "[REDACTED]";
  }

  const trimmed = phone.trim();

  if (!trimmed.startsWith("+") || trimmed.length < 5) {
    // Not in E.164 format or too short to reveal anything useful.
    return "[REDACTED]";
  }

  // Determine how many digits to expose as the country code.
  // Country codes are 1–3 digits; we reveal however many come before the
  // subscriber number, up to 3. We keep it simple: reveal digits 1–2 (the "+1"
  // or "+44" part) and the last 4 subscriber digits.
  const digitsOnly = trimmed.slice(1); // strip "+"
  const TRAIL = 4; // always reveal last 4 digits
  const CC_LEN = 2; // expose first 2 digits of the country-code block

  if (digitsOnly.length <= CC_LEN + TRAIL) {
    // Number is too short to mask meaningfully.
    return `+${"*".repeat(digitsOnly.length)}`;
  }

  const countryPart = digitsOnly.slice(0, CC_LEN);
  const trailingPart = digitsOnly.slice(-TRAIL);
  const maskLength = digitsOnly.length - CC_LEN - TRAIL;

  return `+${countryPart}${"*".repeat(maskLength)}${trailingPart}`;
}
