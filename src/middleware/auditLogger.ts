/**
 * Audit logging middleware
 *
 * Automatically records all mutating HTTP requests (POST, PUT, PATCH,
 * DELETE) to the audit log after the response has been sent. Logging
 * after the response (using res.on('finish')) ensures that:
 *   - The response status code is available (so we can record the outcome).
 *   - Logging never delays the response.
 *
 * What IS captured:
 *   - HTTP method, path, status code
 *   - Client IP address
 *   - User-Agent header (truncated to 512 chars to prevent log bloat)
 *   - Request ID (from requestId middleware)
 *   - Tenant ID (from auth/apiKeyAuth middleware)
 *   - User ID (from auth middleware, if present)
 *   - Timestamp (ISO 8601)
 *   - Response time in milliseconds
 *
 * What is NEVER captured:
 *   - Request body (may contain OTPs, passwords, API keys)
 *   - Response body (may contain tokens)
 *   - Authorization or X-API-Key headers
 *   - Any header value that could contain credentials
 *
 * Skipped routes:
 *   - GET, HEAD, OPTIONS (read-only)
 *   - /health, /healthz, /ready (infrastructure probes)
 *   - /favicon.ico, /static/* (static assets)
 *
 * Security notes:
 *   - Log entries are written to the structured logger (stdout in
 *     production, captured by your log aggregator). For compliance use
 *     cases, route the 'audit' logger to a separate, append-only
 *     destination in your log aggregator config.
 *   - Path is logged verbatim; it contains no sensitive data by API
 *     convention (IDs in path are acceptable; secrets must not appear
 *     in paths).
 *   - User-Agent is truncated to prevent log injection via an oversized
 *     header. Control characters are stripped for the same reason.
 */

import type { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const MUTABLE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Path prefixes that are always skipped. */
const SKIP_PREFIXES = ['/health', '/healthz', '/ready', '/static', '/favicon.ico'];

const MAX_USER_AGENT_LENGTH = 512;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function shouldSkip(req: Request): boolean {
  if (!MUTABLE_METHODS.has(req.method)) return true;
  const path = req.path.toLowerCase();
  return SKIP_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Sanitize the User-Agent header:
 *   - Truncate to a safe length.
 *   - Remove ASCII control characters (0x00–0x1F, 0x7F) to prevent
 *     log injection / log forging.
 */
function sanitizeUserAgent(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .slice(0, MAX_USER_AGENT_LENGTH)
    .replace(/[\x00-\x1F\x7F]/g, '');
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

export function auditLogger(req: Request, res: Response, next: NextFunction): void {
  if (shouldSkip(req)) {
    next();
    return;
  }

  const startTime = Date.now();

  res.on('finish', () => {
    const durationMs = Date.now() - startTime;

    logger.info('audit', {
      type: 'audit',
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs,
      ip: req.ip ?? req.socket.remoteAddress ?? 'unknown',
      userAgent: sanitizeUserAgent(req.headers['user-agent']),
      requestId: req.requestId ?? null,
      tenantId: req.tenantId ?? null,
      userId: req.userId ?? null,
      apiClientId: req.apiClientId ?? null,
    });
  });

  next();
}
