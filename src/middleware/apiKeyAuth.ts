/**
 * API key authentication middleware
 *
 * Authenticates public API requests using the X-API-Key header.
 * The raw secret is never stored in the database; only its SHA-256 hash is.
 *
 * Header format:
 *   X-API-Key: <clientId>:<secret>
 *   e.g. X-API-Key: ak_3f9a2c1b4e7d:sk_live_abcdef1234567890
 *
 * Lookup and verification flow:
 *   1. Parse clientId and secret from X-API-Key header.
 *   2. Look up ApiClient record by clientId (unique indexed — O(1) lookup).
 *   3. Hash the incoming secret and compare against stored secretHash using
 *      constant-time comparison (prevents timing-based oracle attacks).
 *   4. Validate: client must be ACTIVE, tenant must be ACTIVE.
 *   5. Fire-and-forget update of lastUsedAt (never blocks the response).
 *   6. Set req.tenantId + req.apiClientId and call next().
 *
 * Security notes:
 *   - The raw secret is NEVER logged, stored, or reflected in any response.
 *   - constantTimeCompare from crypto.ts hashes both inputs to equal-length
 *     Buffers before calling crypto.timingSafeEqual — prevents length-leak
 *     timing attacks.
 *   - All 401 responses use a single generic message to prevent enumeration
 *     (does not distinguish missing key, wrong secret, revoked key, or
 *     suspended tenant).
 *   - The clientId lookup is by a unique index; no table scan is performed,
 *     so lookup time does not depend on the number of keys in the system.
 */

import type { Request, Response, NextFunction } from 'express';
import { getApiKeyByClientId, touchApiKeyLastUsed } from '../modules/api-keys/apiKey.service.js';
import { hashApiSecret, constantTimeCompare } from '../shared/utils/crypto.js';
import { logger } from '../config/logger.js';

const GENERIC_AUTH_MESSAGE = 'Authentication required';

/** Minimum/maximum character bounds for each credential component. */
const CLIENT_ID_MIN = 5;
const CLIENT_ID_MAX = 64;
const SECRET_MIN = 10;
const SECRET_MAX = 256;

/**
 * Parse "clientId:secret" from the raw header value.
 * Returns undefined if the format is missing or malformed.
 * Uses the FIRST colon as the delimiter so secrets may themselves
 * contain colons (though the current generator does not produce them).
 */
function parseApiKeyHeader(
  raw: string,
): { clientId: string; secret: string } | undefined {
  const colonIndex = raw.indexOf(':');
  if (colonIndex === -1) return undefined;

  const clientId = raw.slice(0, colonIndex);
  const secret = raw.slice(colonIndex + 1);

  if (
    clientId.length < CLIENT_ID_MIN ||
    clientId.length > CLIENT_ID_MAX ||
    secret.length < SECRET_MIN ||
    secret.length > SECRET_MAX
  ) {
    return undefined;
  }

  // Allow only printable ASCII in both parts — blocks null bytes and
  // non-ASCII that could interfere with downstream processing.
  const printableAscii = /^[\x20-\x7E]+$/;
  if (!printableAscii.test(clientId) || !printableAscii.test(secret)) {
    return undefined;
  }

  return { clientId, secret };
}

export async function apiKeyAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const rawHeader = req.headers['x-api-key'];

  // Reject missing or multi-value headers.
  if (typeof rawHeader !== 'string' || rawHeader.length === 0) {
    res.status(401).json({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
    });
    return;
  }

  const parsed = parseApiKeyHeader(rawHeader);
  if (parsed === undefined) {
    res.status(401).json({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
    });
    return;
  }

  const { clientId, secret } = parsed;

  let apiKey: Awaited<ReturnType<typeof getApiKeyByClientId>>;

  try {
    apiKey = await getApiKeyByClientId(clientId);
  } catch (err) {
    logger.error('apiKeyAuth: database lookup failed', {
      requestId: req.requestId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An internal server error occurred. Please try again later.',
      },
    });
    return;
  }

  // Unified rejection path — do not expose whether clientId was found
  // vs secret mismatch vs revoked vs tenant suspended.
  if (apiKey === null) {
    res.status(401).json({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
    });
    return;
  }

  // Constant-time hash comparison — prevents timing oracle attacks.
  const incomingHash = hashApiSecret(secret);
  const secretValid = constantTimeCompare(incomingHash, apiKey.secretHash);

  if (
    !secretValid ||
    apiKey.status !== 'ACTIVE' ||
    apiKey.tenant.status !== 'ACTIVE'
  ) {
    res.status(401).json({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
    });
    return;
  }

  // Attach context for downstream middleware and route handlers.
  req.tenantId = apiKey.tenantId;
  req.apiClientId = apiKey.id;

  // Fire-and-forget lastUsedAt update — failure must never block the response.
  touchApiKeyLastUsed(apiKey.id);

  next();
}
