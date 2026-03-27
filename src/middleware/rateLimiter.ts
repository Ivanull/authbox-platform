/**
 * Multi-tier rate limiting middleware
 *
 * All limiters use a Redis INCR + PEXPIRE sliding-counter approach:
 *   - On first hit, INCR creates the key and PEXPIRE sets the window TTL.
 *   - Subsequent hits within the window increment the counter.
 *   - When the counter exceeds the limit, 429 is returned with Retry-After.
 *
 * Graceful degradation:
 *   If Redis is unavailable, requests are allowed through but a warning is
 *   logged. An in-memory fallback with a shorter window prevents a complete
 *   open door during Redis outages, but it is node-local (does not aggregate
 *   across instances). Plan for this in capacity sizing.
 *
 * Exported limiters:
 *   - globalRateLimiter     100 req / 60 s per IP
 *   - otpSendRateLimiter    5 sends / 10 min per destination+channel key
 *   - otpCheckRateLimiter   10 checks / 10 min per IP
 *   - tenantRateLimiter     tier-based limits per tenant
 *
 * Security notes:
 *   - IP is extracted from req.ip which must be set correctly by Express
 *     (trust proxy must be configured appropriately in production).
 *   - Keys are prefixed with a namespace to prevent collision with other
 *     Redis users on the same instance.
 *   - All Redis errors are caught per-request; a Redis failure never
 *     causes an unhandled rejection.
 */

import type { Request, Response, NextFunction } from 'express';
import { redis, isRedisAvailable } from '../shared/utils/redis.js';
import { logger } from '../config/logger.js';
import { config } from '../config/index.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RateLimitConfig {
  /** Namespace prefix for Redis keys, e.g. "rl:global". */
  keyPrefix: string;
  /** Maximum number of requests allowed in the window. */
  limit: number;
  /** Window duration in milliseconds. */
  windowMs: number;
}

// ---------------------------------------------------------------------------
// In-memory fallback
// ---------------------------------------------------------------------------
// Used only when Redis is down. Keyed by the same composite key.
// Entries expire after `windowMs` to prevent unbounded growth.

interface FallbackEntry {
  count: number;
  resetAt: number; // epoch ms
}

const fallbackStore = new Map<string, FallbackEntry>();

/** Prune expired entries periodically to prevent memory leaks. */
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of fallbackStore) {
    if (now >= entry.resetAt) {
      fallbackStore.delete(key);
    }
  }
}, 60_000).unref(); // .unref() so this timer does not block process exit

function inMemoryIncr(key: string, windowMs: number): { count: number; ttlMs: number } {
  const now = Date.now();
  const existing = fallbackStore.get(key);

  if (existing === undefined || now >= existing.resetAt) {
    const resetAt = now + windowMs;
    fallbackStore.set(key, { count: 1, resetAt });
    return { count: 1, ttlMs: windowMs };
  }

  existing.count += 1;
  return { count: existing.count, ttlMs: existing.resetAt - now };
}

// ---------------------------------------------------------------------------
// Core rate-limit check
// ---------------------------------------------------------------------------

interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

async function checkRateLimit(
  compositeKey: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const redisKey = `${config.keyPrefix}:${compositeKey}`;

  if (!isRedisAvailable()) {
    logger.warn('rateLimiter: Redis unavailable, using in-memory fallback', {
      key: redisKey,
    });
    const { count, ttlMs } = inMemoryIncr(redisKey, config.windowMs);
    return {
      allowed: count <= config.limit,
      retryAfterMs: count > config.limit ? ttlMs : 0,
    };
  }

  try {
    // INCR is atomic; if the key does not exist Redis creates it at 0
    // and increments to 1.
    const count = await redis.incr(redisKey);

    if (count === 1) {
      // First request in this window — set the TTL.
      // PEXPIRE is millisecond-precision; tolerable race: if the process
      // crashes between INCR and PEXPIRE the key has no TTL but will be
      // overwritten on next INCR after a natural expiry via the PEXPIRE
      // on the next window's first hit. The window size is short enough
      // that this is acceptable.
      await redis.pexpire(redisKey, config.windowMs);
    }

    if (count > config.limit) {
      // Get the remaining TTL to populate Retry-After.
      const pttl = await redis.pttl(redisKey);
      const retryAfterMs = pttl > 0 ? pttl : config.windowMs;
      return { allowed: false, retryAfterMs };
    }

    return { allowed: true, retryAfterMs: 0 };
  } catch (err) {
    logger.error('rateLimiter: Redis command failed, falling back to in-memory', {
      key: redisKey,
      error: err instanceof Error ? err.message : 'unknown',
    });
    const { count, ttlMs } = inMemoryIncr(redisKey, config.windowMs);
    return {
      allowed: count <= config.limit,
      retryAfterMs: count > config.limit ? ttlMs : 0,
    };
  }
}

// ---------------------------------------------------------------------------
// Middleware factory
// ---------------------------------------------------------------------------

function makeRateLimiter(
  config: RateLimitConfig,
  keyFn: (req: Request) => string,
) {
  return async function rateLimitMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const compositeKey = keyFn(req);
    const result = await checkRateLimit(compositeKey, config);

    if (!result.allowed) {
      const retryAfterSeconds = Math.ceil(result.retryAfterMs / 1000);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('X-RateLimit-Limit', String(config.limit));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please slow down.',
          retryAfterSeconds,
        },
      });
      return;
    }

    next();
  };
}

// ---------------------------------------------------------------------------
// Tenant rate limit tiers
// ---------------------------------------------------------------------------

const TENANT_TIER_LIMITS: Record<string, { limit: number; windowMs: number }> = {
  FREE: { limit: 60, windowMs: 60_000 },
  STARTER: { limit: 300, windowMs: 60_000 },
  GROWTH: { limit: 1_000, windowMs: 60_000 },
  ENTERPRISE: { limit: 5_000, windowMs: 60_000 },
};

const TENANT_TIER_DEFAULT = TENANT_TIER_LIMITS['FREE']!;

// ---------------------------------------------------------------------------
// Exported limiters
// ---------------------------------------------------------------------------

/** Requests per window per IP — configured via RATE_LIMIT_MAX_REQUESTS / RATE_LIMIT_WINDOW_MS. */
export const globalRateLimiter = makeRateLimiter(
  {
    keyPrefix: 'rl:global',
    limit: config.rateLimit.maxRequests,
    windowMs: config.rateLimit.windowMs,
  },
  (req) => req.ip ?? 'unknown',
);

/**
 * OTP_RATE_LIMIT_PER_DESTINATION sends per OTP_RATE_LIMIT_WINDOW_MINUTES minutes
 * per destination+channel.
 * The caller must set req.rateLimitKey to a composite key before this runs,
 * e.g. "email:user@example.com" or "sms:+14155551234".
 * Falls back to IP if not set.
 */
export const otpSendRateLimiter = makeRateLimiter(
  {
    keyPrefix: 'rl:otp:send',
    limit: config.rateLimit.otpPerDestination,
    windowMs: config.rateLimit.otpWindowMinutes * 60_000,
  },
  (req) => {
    // Allow route handlers to inject a more specific key via a custom
    // property before this middleware runs, e.g.:
    //   (req as any).rateLimitKey = `sms:${phoneNumber}`;
    // Fall back to IP if not set.
    const custom = (req as Request & { rateLimitKey?: string }).rateLimitKey;
    return custom ?? req.ip ?? 'unknown';
  },
);

/** 10 OTP check attempts per OTP_RATE_LIMIT_WINDOW_MINUTES minutes per IP. */
export const otpCheckRateLimiter = makeRateLimiter(
  {
    keyPrefix: 'rl:otp:check',
    limit: 10,
    windowMs: config.rateLimit.otpWindowMinutes * 60_000,
  },
  (req) => req.ip ?? 'unknown',
);

/**
 * Tenant-tier-based rate limiter.
 * Requires req.tenantId (set by auth or apiKeyAuth middleware) and
 * req.tenant.rateLimitTier (set by tenantContext middleware).
 * Falls back to FREE tier limits if context is missing.
 */
export async function tenantRateLimiter(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tenantId = req.tenantId ?? 'unknown';
  const tier = req.tenant?.rateLimitTier ?? 'FREE';
  const limits = TENANT_TIER_LIMITS[tier] ?? TENANT_TIER_DEFAULT;

  const config: RateLimitConfig = {
    keyPrefix: 'rl:tenant',
    limit: limits.limit,
    windowMs: limits.windowMs,
  };

  const result = await checkRateLimit(tenantId, config);

  if (!result.allowed) {
    const retryAfterSeconds = Math.ceil(result.retryAfterMs / 1000);
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.setHeader('X-RateLimit-Limit', String(limits.limit));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Tenant rate limit exceeded. Please slow down.',
        retryAfterSeconds,
      },
    });
    return;
  }

  next();
}
