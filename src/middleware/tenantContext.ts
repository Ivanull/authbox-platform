/**
 * Tenant context middleware
 *
 * Resolves and validates the tenant for the current request. It does NOT
 * perform authentication — that is handled by requireAuth or apiKeyAuth,
 * which set req.tenantId before this middleware runs.
 *
 * What this middleware does:
 *   1. Reads req.tenantId (already set by auth/apiKeyAuth middleware).
 *   2. Fetches the full tenant record from the database.
 *   3. Validates that the tenant exists and is ACTIVE.
 *   4. Derives a rate-limit tier from the tenant's plan and attaches the
 *      full tenant object to req.tenant for downstream middleware (e.g.
 *      tenantRateLimiter reads req.tenant.rateLimitTier).
 *
 * The separation of concerns is intentional:
 *   - requireAuth / apiKeyAuth validate credentials and establish identity.
 *   - tenantContext validates the tenant's standing and enriches req.
 *
 * Exports:
 *   - resolveTenantContext  Fetch and attach tenant; 403 if missing/inactive.
 *   - requireTenant         Light guard: 403 if req.tenantId is not set.
 *                           Use after resolveTenantContext when you need to
 *                           protect a sub-route without re-fetching.
 *
 * Security notes:
 *   - A tenant in SUSPENDED or DELETED status is treated identically to a
 *     missing tenant — both return 403 with no distinguishing detail.
 *   - This middleware intentionally returns 403 (not 404) to avoid leaking
 *     whether a tenant ID exists at all.
 */

import type { Request, Response, NextFunction } from 'express';
import { db } from '../shared/utils/db.js';
import { logger } from '../config/logger.js';

const FORBIDDEN_MESSAGE = 'Access denied';

/**
 * Map TenantPlan enum values to the rate limit tier strings used by
 * tenantRateLimiter in rateLimiter.ts.
 */
const PLAN_TO_RATE_LIMIT_TIER: Record<string, string> = {
  FREE: 'FREE',
  STARTER: 'STARTER',
  BUSINESS: 'GROWTH',      // Business plan maps to GROWTH tier limits
  ENTERPRISE: 'ENTERPRISE',
};

function rateLimitTierForPlan(plan: string): string {
  return PLAN_TO_RATE_LIMIT_TIER[plan] ?? 'FREE';
}

/**
 * Fetch the tenant record, validate status, and attach to req.tenant.
 * Must run after requireAuth or apiKeyAuth (which set req.tenantId).
 */
export async function resolveTenantContext(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tenantId = req.tenantId;

  if (tenantId === undefined || tenantId.length === 0) {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: FORBIDDEN_MESSAGE },
    });
    return;
  }

  let tenant: {
    id: string;
    name: string;
    status: string;
    plan: string;
  } | null;

  try {
    tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        status: true,
        plan: true,
      },
    });
  } catch (err) {
    logger.error('tenantContext: database lookup failed', {
      requestId: req.requestId,
      tenantId,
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

  // Treat missing, suspended, or deleted tenants identically.
  if (tenant === null || tenant.status !== 'ACTIVE') {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: FORBIDDEN_MESSAGE },
    });
    return;
  }

  req.tenant = {
    id: tenant.id,
    name: tenant.name,
    status: tenant.status,
    // Translate plan to a rate limit tier for the tenantRateLimiter middleware.
    rateLimitTier: rateLimitTierForPlan(tenant.plan),
  };

  next();
}

/**
 * Lightweight guard that returns 403 if req.tenantId is not set.
 * Does NOT re-fetch the tenant from the database — use after
 * resolveTenantContext has already run on the route chain.
 */
export function requireTenant(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.tenantId === undefined || req.tenantId.length === 0) {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: FORBIDDEN_MESSAGE },
    });
    return;
  }
  next();
}
