/**
 * requestId middleware
 *
 * Assigns a unique UUID v4 to every incoming request and echoes it
 * back in the X-Request-ID response header. If the client already
 * sends an X-Request-ID header, that value is used — after validating
 * it against the UUID v4 format to prevent header injection attacks.
 *
 * The ID is attached to `req.requestId` for use by logging and audit
 * middleware further down the chain.
 *
 * Security notes:
 *   - Client-supplied IDs are validated against a strict UUID v4 regex.
 *     Any non-conforming value is silently replaced with a server-
 *     generated one (no error returned — prevents enumeration of the
 *     validation logic).
 *   - The header value is never reflected verbatim without validation,
 *     which blocks header-injection / log-injection vectors.
 */

import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

/** UUID v4 format: 8-4-4-4-12 hex groups with version=4 and variant bits. */
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuidV4(value: string): boolean {
  return UUID_V4_REGEX.test(value);
}

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];

  // Accept a single string value only — reject arrays (multiple headers).
  const clientId = typeof incoming === 'string' ? incoming : undefined;

  const id =
    clientId !== undefined && isValidUuidV4(clientId)
      ? clientId
      : crypto.randomUUID();

  req.requestId = id;

  // Set the header early so it is present even on error responses.
  res.setHeader('X-Request-ID', id);

  next();
}
