/**
 * crypto.ts — Symmetric encryption, key derivation, and comparison utilities.
 *
 * Encryption algorithm: AES-256-GCM (authenticated encryption).
 *   - Provides both confidentiality and integrity.
 *   - A fresh random IV is generated per encryption — never reuse IV + key.
 *   - A random 16-byte salt is mixed into each ciphertext for additional
 *     domain separation between records.
 *
 * Key versioning:
 *   Keys are identified by a version integer so that the active encryption key
 *   can be rotated without invalidating existing ciphertext. Decryption always
 *   looks up the key version embedded in the ciphertext header.
 *
 * Ciphertext wire format (all fields base64url-encoded, joined with "."):
 *   <version>.<iv>.<salt>.<authTag>.<ciphertext>
 *
 * Security notes:
 *   - Keys must be sourced from environment variables or a secrets manager —
 *     never hard-coded.
 *   - Use constantTimeCompare for any secret comparison to prevent timing
 *     side-channel attacks.
 */

import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface EncryptedPayload {
  version: number;
  iv: string;
  salt: string;
  authTag: string;
  ciphertext: string;
}

// ---------------------------------------------------------------------------
// Key registry
// ---------------------------------------------------------------------------

const ALGORITHM = "aes-256-gcm" as const;
const IV_BYTES = 12;    // 96-bit IV recommended for GCM
const SALT_BYTES = 16;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;   // 256 bits

/**
 * Resolve the encryption key for a given version.
 *
 * Keys are expected in the environment as:
 *   ENCRYPTION_KEY_V1=<64 hex chars>
 *   ENCRYPTION_KEY_V2=<64 hex chars>   (after rotation)
 *
 * The current (highest) version is read from ENCRYPTION_KEY_CURRENT_VERSION
 * (defaults to 1).
 */
function getKeyForVersion(version: number): Buffer {
  const envKey = process.env[`ENCRYPTION_KEY_V${version}`];
  if (!envKey) {
    throw new Error(
      `Encryption key for version ${version} is not configured. ` +
      `Set ENCRYPTION_KEY_V${version} in the environment.`,
    );
  }
  const keyBuf = Buffer.from(envKey, "hex");
  if (keyBuf.length !== KEY_BYTES) {
    throw new Error(
      `ENCRYPTION_KEY_V${version} must be exactly ${KEY_BYTES * 2} hex characters (${KEY_BYTES} bytes).`,
    );
  }
  return keyBuf;
}

function getCurrentKeyVersion(): number {
  const v = parseInt(process.env["ENCRYPTION_KEY_CURRENT_VERSION"] ?? "1", 10);
  if (isNaN(v) || v < 1) {
    throw new Error("ENCRYPTION_KEY_CURRENT_VERSION must be a positive integer.");
  }
  return v;
}

// ---------------------------------------------------------------------------
// Core encrypt / decrypt
// ---------------------------------------------------------------------------

/**
 * Encrypts a plaintext string using AES-256-GCM with the current key version.
 *
 * @returns An opaque token suitable for database storage.
 */
export function encryptSecret(plaintext: string): string {
  const version = getCurrentKeyVersion();
  const key = getKeyForVersion(version);

  const iv = crypto.randomBytes(IV_BYTES);
  const salt = crypto.randomBytes(SALT_BYTES);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });

  // Mix salt into AAD so it is integrity-protected without being encrypted.
  cipher.setAAD(salt);

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  const payload: EncryptedPayload = {
    version,
    iv: iv.toString("base64url"),
    salt: salt.toString("base64url"),
    authTag: authTag.toString("base64url"),
    ciphertext: encrypted.toString("base64url"),
  };

  return serializePayload(payload);
}

/**
 * Decrypts a token produced by {@link encryptSecret}.
 *
 * @throws {Error} If the ciphertext is malformed, the key is unavailable, or
 *                 GCM authentication fails (tampered data).
 */
export function decryptSecret(token: string): string {
  const payload = deserializePayload(token);
  const key = getKeyForVersion(payload.version);

  const iv = Buffer.from(payload.iv, "base64url");
  const salt = Buffer.from(payload.salt, "base64url");
  const authTag = Buffer.from(payload.authTag, "base64url");
  const ciphertext = Buffer.from(payload.ciphertext, "base64url");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });

  decipher.setAAD(salt);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    // Do not leak internal crypto details in the error message.
    throw new Error("Decryption failed: ciphertext is invalid or has been tampered with.");
  }
}

// ---------------------------------------------------------------------------
// Serialization helpers
// ---------------------------------------------------------------------------

function serializePayload(p: EncryptedPayload): string {
  return [p.version, p.iv, p.salt, p.authTag, p.ciphertext].join(".");
}

function deserializePayload(token: string): EncryptedPayload {
  const parts = token.split(".");
  if (parts.length !== 5) {
    throw new Error("Invalid encrypted token format.");
  }
  const [versionStr, iv, salt, authTag, ciphertext] = parts;
  const version = parseInt(versionStr, 10);
  if (isNaN(version) || version < 1) {
    throw new Error("Invalid key version in encrypted token.");
  }
  return { version, iv, salt, authTag, ciphertext };
}

// ---------------------------------------------------------------------------
// UI masking
// ---------------------------------------------------------------------------

/**
 * Returns a display-safe masked version of a secret for use in UI or logs.
 *
 * Example: "sk_live_abcdef1234567890" → "sk_live_ab••••••••••7890"
 *
 * @param secret        The plaintext secret.
 * @param visibleStart  Number of leading characters to reveal (default 8).
 * @param visibleEnd    Number of trailing characters to reveal (default 4).
 */
export function maskSecret(
  secret: string,
  visibleStart = 8,
  visibleEnd = 4,
): string {
  if (secret.length <= visibleStart + visibleEnd) {
    // Secret is too short to mask meaningfully — return fully masked.
    return "•".repeat(secret.length);
  }
  const start = secret.slice(0, visibleStart);
  const end = secret.slice(-visibleEnd);
  const maskLength = Math.max(4, secret.length - visibleStart - visibleEnd);
  return `${start}${"•".repeat(maskLength)}${end}`;
}

// ---------------------------------------------------------------------------
// Key generation helper
// ---------------------------------------------------------------------------

/**
 * Generates a new random 256-bit encryption key encoded as hex.
 * Use this to rotate keys; store the output in your secrets manager.
 */
export function generateEncryptionKey(): string {
  return crypto.randomBytes(KEY_BYTES).toString("hex");
}

// ---------------------------------------------------------------------------
// API key secret hashing
// ---------------------------------------------------------------------------

/**
 * Produces a SHA-256 hex digest of an API secret for database storage.
 *
 * The raw secret is shown to the user exactly once at creation time.
 * Only the hash is persisted. Verification compares a freshly computed hash
 * against the stored hash using {@link constantTimeCompare}.
 */
export function hashApiSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret, "utf8").digest("hex");
}

// ---------------------------------------------------------------------------
// Constant-time comparison
// ---------------------------------------------------------------------------

/**
 * Compares two strings in constant time to prevent timing-based side-channel
 * attacks. Use this whenever comparing any secret value (tokens, hashes, OTPs).
 *
 * Returns true only if both strings are identical in content AND length.
 */
export function constantTimeCompare(a: string, b: string): boolean {
  // crypto.timingSafeEqual requires equal-length Buffers.
  // We hash both inputs to normalize length while preserving constant-time
  // semantics for the underlying comparison.
  const bufA = crypto.createHash("sha256").update(a).digest();
  const bufB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}
