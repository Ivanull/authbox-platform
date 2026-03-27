/**
 * tenant.controller.ts — HTTP handlers for tenant management endpoints.
 *
 * All handlers validate inputs via Zod, delegate business logic to the
 * tenant service, and return consistent response shapes. Error propagation
 * uses next(err) so the global error handler can normalise responses.
 */

import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { TenantStatus } from "@prisma/client";
import {
  getTenant,
  updateTenant,
  listTenants,
} from "./tenant.service.js";
import { ValidationError, ForbiddenError } from "../../shared/errors/AppError.js";

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const updateTenantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name must not be empty")
    .max(255, "Name must be 255 characters or fewer")
    .optional(),
  settings: z
    .record(z.unknown())
    .optional(),
});

const listTenantsQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(TenantStatus).optional(),
  search: z.string().trim().max(255).optional(),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseZod<T>(schema: z.ZodSchema<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.flatten().fieldErrors as Record<string, string[]>;
    throw new ValidationError("Validation failed", details);
  }
  return result.data;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/admin/tenants/:id  (or current tenant via req.tenantId)
 * Returns the tenant record for the authenticated caller's tenant.
 */
export async function get(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const tenantId = (req.params["id"] as string | undefined) ?? req.tenantId;

    if (!tenantId) {
      throw new ValidationError("Tenant ID is required");
    }

    const tenant = await getTenant(tenantId);
    res.json({ data: tenant });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/v1/admin/tenants/:id
 * Update mutable tenant fields (name, settings). Only OWNER/ADMIN may do this,
 * and only for their own tenant — unless the caller is a platform admin.
 */
export async function update(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const tenantId = req.params["id"] as string | undefined;

    if (!tenantId) {
      throw new ValidationError("Tenant ID is required");
    }

    // Non-platform-admins can only update their own tenant.
    if (req.tenantId && req.tenantId !== tenantId && req.userRole !== "PLATFORM_ADMIN") {
      throw new ForbiddenError("You can only update your own tenant");
    }

    if (!req.userId) {
      throw new ForbiddenError("Authentication required");
    }

    const body = parseZod(updateTenantSchema, req.body);

    const tenant = await updateTenant(
      tenantId,
      body,
      req.userId,
      req.ip ?? undefined,
      req.requestId,
    );

    res.json({ data: tenant });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/tenants
 * Platform-admin only: list all tenants with optional filtering.
 * The route-level middleware enforces PLATFORM_ADMIN; this handler
 * guards again defensively (defense in depth).
 */
export async function list(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (req.userRole !== "PLATFORM_ADMIN") {
      throw new ForbiddenError("This endpoint is restricted to platform administrators");
    }

    const query = parseZod(listTenantsQuerySchema, req.query);

    const result = await listTenants(
      { cursor: query.cursor, limit: query.limit },
      { status: query.status, search: query.search },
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
