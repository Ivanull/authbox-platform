/**
 * JWT authentication middleware
 *
 * Extracts and verifies Bearer tokens from the Authorization header.
 * On success, sets req.userId, req.tenantId, and req.userRole from
 * the decoded token payload.
 *
 * Two variants are exported:
 *   - requireAuth  — hard requirement; returns 401 if no valid token.
 *   - optionalAuth — sets user fields if a valid token is present;
 *                    continues silently if no token is provided.
 *                    Still returns 401 if a token IS provided but invalid
 *                    (malformed, expired, wrong algorithm) to avoid
 *                    silent privilege de-escalation.
 *
 * Security notes:
 *   - All 401 responses use a single, generic message to resist
 *     enumeration (do not distinguish "no token" vs "bad token" vs
 *     "expired token" in the response body).
 *   - verifyAccessToken enforces HS256 algorithm pinning and validates
 *     all required claims (sub, tid, role).
 *   - Tokens are never logged.
 */

import type { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../shared/utils/tokens.js';
import { logger } from '../config/logger.js';

const GENERIC_AUTH_MESSAGE = 'Authentication required';

/**
 * Extract the raw token string from "Bearer <token>".
 * Returns undefined if the header is absent or malformed.
 */
function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return undefined;

  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer') return undefined;

  const token = parts[1];
  // Sanity-check the token is a non-empty string before handing to jwt.
  return token && token.length > 0 ? token : undefined;
}

/**
 * Verify the token and attach claims to req.
 * Returns true on success, false on missing token.
 * Throws on a token that is present but invalid (lets callers decide
 * whether to 401 or continue depending on the variant).
 */
function attachClaims(req: Request): boolean {
  const token = extractBearerToken(req);
  if (token === undefined) return false;

  // verifyAccessToken throws TokenVerificationError on any failure.
  const decoded = verifyAccessToken(token);

  req.userId = decoded.userId;
  req.tenantId = decoded.tenantId;
  req.userRole = decoded.role;

  return true;
}

/**
 * Hard-requirement JWT middleware.
 * Responds 401 if no valid Bearer token is present.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  try {
    const found = attachClaims(req);
    if (!found) {
      res.status(401).json({
        success: false,
        error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
      });
      return;
    }
    next();
  } catch (err) {
    logger.debug('requireAuth: token verification failed', {
      requestId: req.requestId,
      // Log only the error name/message — never the token itself.
      error: err instanceof Error ? err.message : 'unknown',
    });
    res.status(401).json({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
    });
  }
}

/**
 * Optional JWT middleware.
 * Sets user fields if a valid token is present; continues without them
 * if no Authorization header is sent. Returns 401 if a token IS sent
 * but fails verification — an invalid token is not the same as absent.
 */
export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  try {
    attachClaims(req);
    // Whether or not a token was found, continue to next middleware.
    next();
  } catch (err) {
    // A token was provided but is invalid — still 401.
    logger.debug('optionalAuth: token verification failed', {
      requestId: req.requestId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    res.status(401).json({
      success: false,
      error: { code: 'AUTHENTICATION_REQUIRED', message: GENERIC_AUTH_MESSAGE },
    });
  }
}
