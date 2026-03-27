/**
 * tenant.service.ts — Business logic for tenant management.
 *
 * All mutations write an audit log entry. The service layer never exposes
 * deleted tenants to callers — status DELETED is treated as non-existent for
 * all reads except the platform-admin list (which can filter by status).
 */

import { Prisma, TenantStatus } from "@prisma/client";
import { db } from "../../shared/utils/db.js";
import { logger } from "../../shared/utils/logger.js";
import { NotFoundError } from "../../shared/errors/AppError.js";

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface TenantUpdateInput {
  name?: string;
  settings?: Record<string, unknown>;
}

export interface TenantListFilters {
  status?: TenantStatus;
  search?: string;
}

export interface PaginationInput {
  cursor?: string;
  limit?: number;
}

export interface PaginatedTenants {
  data: Array<{
    id: string;
    name: string;
    slug: string;
    plan: string;
    status: string;
    settings: Prisma.JsonValue;
    createdAt: Date;
    updatedAt: Date;
  }>;
  nextCursor: string | null;
  total: number;
}

// ---------------------------------------------------------------------------
// Service implementation
// ---------------------------------------------------------------------------

/**
 * Find a single tenant by primary key.
 * Returns null for DELETED tenants — treat them as non-existent.
 */
export async function getTenant(tenantId: string) {
  const tenant = await db.tenant.findFirst({
    where: {
      id: tenantId,
      status: { not: TenantStatus.DELETED },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      plan: true,
      status: true,
      settings: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!tenant) {
    throw new NotFoundError("Tenant", tenantId);
  }

  return tenant;
}

/**
 * Find a tenant by its URL-safe slug.
 * Used by the tenant-context middleware and auth flows.
 */
export async function getTenantBySlug(slug: string) {
  const tenant = await db.tenant.findFirst({
    where: {
      slug,
      status: { not: TenantStatus.DELETED },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      plan: true,
      status: true,
      settings: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!tenant) {
    throw new NotFoundError("Tenant");
  }

  return tenant;
}

/**
 * Apply a partial update to a tenant's mutable fields.
 * Writes an audit log entry on success.
 *
 * @param tenantId  The tenant to update.
 * @param data      Fields to change (only name and settings are user-mutable).
 * @param actorId   The userId performing the action (for audit log).
 * @param ipAddress Request IP for the audit record.
 * @param requestId Correlation ID for tracing.
 */
export async function updateTenant(
  tenantId: string,
  data: TenantUpdateInput,
  actorId: string,
  ipAddress?: string,
  requestId?: string,
) {
  // Verify tenant exists before attempting update (gives a clean 404).
  const existing = await getTenant(tenantId);

  const updatePayload: Prisma.TenantUpdateInput = {};
  const diff: Record<string, { before: unknown; after: unknown }> = {};

  if (data.name !== undefined && data.name !== existing.name) {
    updatePayload.name = data.name;
    diff.name = { before: existing.name, after: data.name };
  }

  if (data.settings !== undefined) {
    updatePayload.settings = data.settings as Prisma.InputJsonValue;
    diff.settings = { before: existing.settings, after: data.settings };
  }

  const updated = await db.$transaction(async (tx) => {
    const tenant = await tx.tenant.update({
      where: { id: tenantId },
      data: updatePayload,
      select: {
        id: true,
        name: true,
        slug: true,
        plan: true,
        status: true,
        settings: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorId,
        action: "tenant.update",
        objectType: "Tenant",
        objectId: tenantId,
        diff: diff as unknown as Prisma.InputJsonValue,
        ipAddress: ipAddress ?? null,
        requestId: requestId ?? null,
        success: true,
      },
    });

    return tenant;
  });

  logger.info("Tenant updated", { tenantId, actorId, changes: Object.keys(diff) });

  return updated;
}

/**
 * Return a cursor-paginated list of tenants.
 * Intended for platform-admin use only — the controller enforces that
 * permission boundary; this service does not duplicate it.
 *
 * @param pagination  Cursor and page size.
 * @param filters     Optional status filter and name search.
 */
export async function listTenants(
  pagination: PaginationInput,
  filters: TenantListFilters,
): Promise<PaginatedTenants> {
  const limit = Math.min(pagination.limit ?? 25, 100);

  const where: Prisma.TenantWhereInput = {};

  if (filters.status) {
    where.status = filters.status;
  }

  if (filters.search) {
    where.OR = [
      { name: { contains: filters.search, mode: "insensitive" } },
      { slug: { contains: filters.search, mode: "insensitive" } },
    ];
  }

  // Fetch limit + 1 to determine whether a next page exists.
  const rows = await db.tenant.findMany({
    where,
    take: limit + 1,
    ...(pagination.cursor ? { cursor: { id: pagination.cursor }, skip: 1 } : {}),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      plan: true,
      status: true,
      settings: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  const total = await db.tenant.count({ where });

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (data[data.length - 1]?.id ?? null) : null;

  return { data, nextCursor, total };
}
