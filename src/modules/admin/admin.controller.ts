/**
 * admin.controller.ts — HTTP handlers for the admin dashboard endpoints.
 *
 * All handlers require the caller to be authenticated (enforced in routes).
 * Tenant isolation is enforced by passing req.tenantId directly to every
 * service call — handlers never accept a tenantId from the request body.
 */

import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  getDashboardStats,
  getAuditLogs,
  getVerificationStats,
  type VerificationPeriod,
} from "./admin.service.js";
import { ValidationError, ForbiddenError } from "../../shared/errors/AppError.js";

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const auditLogQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(100).optional(),
  userId: z.string().trim().optional(),
  objectType: z.string().trim().max(100).optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  success: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

const verificationStatsQuerySchema = z.object({
  period: z.enum(["24h", "7d", "30d", "90d"]).default("7d"),
});

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function parseZod<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.flatten().fieldErrors as Record<string, string[]>;
    throw new ValidationError("Validation failed", details);
  }
  return result.data;
}

function requireTenantId(req: Request): string {
  if (!req.tenantId) {
    throw new ForbiddenError("Authentication required");
  }
  return req.tenantId;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/admin/dashboard
 * Returns aggregate statistics for the caller's tenant.
 */
export async function dashboard(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const tenantId = requireTenantId(req);
    const stats = await getDashboardStats(tenantId);
    res.json({ data: stats });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/audit-logs
 * Returns a paginated, filtered list of audit log entries for the tenant.
 */
export async function auditLogs(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const tenantId = requireTenantId(req);
    const query = parseZod(auditLogQuerySchema, req.query);

    const result = await getAuditLogs(
      tenantId,
      {
        action: query.action,
        userId: query.userId,
        objectType: query.objectType,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        success: query.success,
      },
      { cursor: query.cursor, limit: query.limit },
    );

    res.json({
      data: result.data,
      pagination: {
        nextCursor: result.nextCursor,
        total: result.total,
        limit: query.limit,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/verification-stats
 * Returns aggregated verification stats grouped by channel and status
 * for the requested time period.
 */
export async function verificationStats(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const tenantId = requireTenantId(req);
    const query = parseZod(verificationStatsQuerySchema, req.query);

    const stats = await getVerificationStats(
      tenantId,
      query.period as VerificationPeriod,
    );

    res.json({ data: stats });
  } catch (err) {
    next(err);
  }
}
