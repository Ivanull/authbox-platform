/**
 * tokens.ts — JWT access tokens, refresh tokens, and API credential generation.
 *
 * Access tokens:
 *   Short-lived JWTs signed with HS256. They carry the minimum necessary
 *   claims (userId, tenantId, role) so that services can authorize requests
 *   without a database round-trip on every call.
 *
 * Refresh tokens:
 *   Long random hex strings. Only the SHA-256 hash is stored in the database
 *   (same pattern as API secrets) so that a database breach does not yield
 *   valid refresh tokens.
 *
 * API credentials:
 *   - Client ID:  "abx_" prefix + 24 random hex chars. Human-readable,
 *                 searchable in logs without leaking the secret.
 *   - API Secret: 48 bytes of random data as a hex string (96 chars).
 *                 Only the SHA-256 hash is stored. The raw secret is shown
 *                 to the operator exactly once at creation time.
 *
 * Config expectations (from environment variables):
 *   JWT_SECRET                  — HS256 signing secret (min 32 chars)
 *   JWT_ACCESS_TOKEN_EXPIRY     — e.g. "15m" (default)
 *   JWT_ISSUER                  — e.g. "authbox" (default)
 */

import crypto from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { hashApiSecret } from "./crypto.js";

// ---------------------------------------------------------------------------
// Config helpers
// ---------------------------------------------------------------------------

function getJwtSecret(): string {
  const secret = process.env["JWT_SECRET"];
  if (!secret || secret.length < 32) {
    throw new Error(
      "JWT_SECRET must be set and at least 32 characters long.",
    );
  }
  return secret;
}

function getAccessTokenExpiry(): string {
  return process.env["JWT_ACCESS_TOKEN_EXPIRY"] ?? "15m";
}

function getJwtIssuer(): string {
  return process.env["JWT_ISSUER"] ?? "authbox";
}

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface AccessTokenPayload {
  userId: string;
  tenantId: string;
  role: string;
}

export interface DecodedAccessToken extends AccessTokenPayload, JwtPayload {
  iss: string;
  iat: number;
  exp: number;
}

// ---------------------------------------------------------------------------
// Access token
// ---------------------------------------------------------------------------

/**
 * Signs and returns a JWT access token for the given payload.
 *
 * The token is short-lived (default 15 minutes). Services validate it
 * locally with {@link verifyAccessToken} — no database lookup required.
 */
export function generateAccessToken(payload: AccessTokenPayload): string {
  const options: SignOptions = {
    expiresIn: getAccessTokenExpiry() as SignOptions["expiresIn"],
    issuer: getJwtIssuer(),
    algorithm: "HS256",
  };

  return jwt.sign(
    {
      userId: payload.userId,
      tenantId: payload.tenantId,
      role: payload.role,
    },
    getJwtSecret(),
    options,
  );
}

/**
 * Verifies a JWT access token and returns the decoded payload.
 *
 * @throws {jwt.JsonWebTokenError}  Token is malformed or signature is invalid.
 * @throws {jwt.TokenExpiredError}  Token has expired.
 * @throws {jwt.NotBeforeError}     Token is not yet valid.
 * @throws {Error}                  Required claims are missing.
 */
export function verifyAccessToken(token: string): DecodedAccessToken {
  const decoded = jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"],
    issuer: getJwtIssuer(),
  });

  if (typeof decoded === "string") {
    throw new Error("Unexpected string JWT payload.");
  }

  const payload = decoded as DecodedAccessToken;

  if (!payload.userId || !payload.tenantId || !payload.role) {
    throw new Error("JWT payload is missing required claims (userId, tenantId, role).");
  }

  return payload;
}

// ---------------------------------------------------------------------------
// Refresh token
// ---------------------------------------------------------------------------

/**
 * Generates a cryptographically random refresh token (64 bytes → 128 hex chars).
 *
 * Store only the hash (see {@link hashRefreshToken}). The raw token is placed
 * in an HttpOnly, Secure, SameSite=Strict cookie and is never logged or stored
 * in plaintext.
 */
export function generateRefreshToken(): string {
  return crypto.randomBytes(64).toString("hex");
}

/**
 * Returns the SHA-256 hex digest of a refresh token for database storage.
 * Uses the same underlying function as API secret hashing for consistency.
 */
export function hashRefreshToken(token: string): string {
  return hashApiSecret(token);
}

// ---------------------------------------------------------------------------
// API credentials
// ---------------------------------------------------------------------------

/**
 * Generates a client ID with the "abx_" prefix followed by 24 random hex
 * characters. The prefix makes AuthBox credentials identifiable in logs and
 * error messages without exposing the associated secret.
 *
 * Example: "abx_3f9a2c1b4e7d0f8a6b5c9e2d"
 */
export function generateApiClientId(): string {
  const randomPart = crypto.randomBytes(12).toString("hex"); // 12 bytes = 24 hex chars
  return `abx_${randomPart}`;
}

/**
 * Generates a high-entropy API secret (48 random bytes → 96 hex characters).
 *
 * This is the raw secret shown to the operator exactly once at creation time.
 * Persist only the hash via {@link hashApiSecret} from crypto.ts.
 */
export function generateApiSecret(): string {
  return crypto.randomBytes(48).toString("hex");
}
