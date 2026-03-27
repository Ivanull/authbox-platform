/**
 * health.controller.ts — Liveness and readiness probes.
 *
 * /health  — Lightweight liveness check. Returns 200 immediately.
 *            Used by load balancers and process supervisors to confirm the
 *            process is running and can accept connections. Does NOT check
 *            downstream dependencies (database, Redis) so it never flips
 *            unhealthy due to dependency failures.
 *
 * /ready   — Readiness check. Verifies database and Redis connectivity before
 *            returning 200. Returns 503 with a "degraded" status if either
 *            dependency is unavailable. Kubernetes uses this to stop sending
 *            traffic to a pod that cannot serve requests.
 *
 * Security: these endpoints are intentionally unauthenticated and must not
 * expose sensitive system internals in the response body.
 */

import type { Request, Response } from "express";
import { db } from "../../shared/utils/db.js";
import { redis } from "../../shared/utils/redis.js";
import { logger } from "../../shared/utils/logger.js";

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/health
 * Liveness probe — always returns 200 while the process is running.
 */
export function health(_req: Request, res: Response): void {
  res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
}

/**
 * GET /api/v1/ready
 * Readiness probe — checks database and Redis before responding.
 * Returns 200 when all checks pass, 503 when any check fails.
 */
export async function ready(_req: Request, res: Response): Promise<void> {
  const checks = {
    database: false,
    redis: false,
  };

  // Run checks concurrently; individual failures must not throw.
  await Promise.allSettled([
    (async () => {
      try {
        // A lightweight no-op query that validates the connection is alive.
        await db.$queryRaw`SELECT 1`;
        checks.database = true;
      } catch (err) {
        logger.warn("Readiness check: database unavailable", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })(),
    (async () => {
      try {
        const pong = await redis.ping();
        checks.redis = pong === "PONG";
        if (!checks.redis) {
          logger.warn("Readiness check: Redis PING returned unexpected value", { pong });
        }
      } catch (err) {
        logger.warn("Readiness check: Redis unavailable", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })(),
  ]);

  const allHealthy = checks.database && checks.redis;
  const status = allHealthy ? "ready" : "degraded";
  const httpStatus = allHealthy ? 200 : 503;

  res.status(httpStatus).json({
    status,
    timestamp: new Date().toISOString(),
    checks,
  });
}
