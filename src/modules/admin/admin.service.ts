/**
 * admin.service.ts — Admin dashboard and reporting service.
 *
 * Aggregates data across verifications, API keys, and audit logs for the
 * admin dashboard. All queries are scoped to a tenantId to enforce row-level
 * isolation. No cross-tenant data leakage is possible from this layer.
 */

import { Prisma, VerificationStatus } from "@prisma/client";
import { db } from "../../shared/utils/db.js";

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface DashboardStats {
  totalVerifications: number;
  successRate: number;           // 0–100 percentage
  activeApiKeys: number;
  recentVerifications: Array<{
    id: string;
    channel: string;
    status: string;
    destination: string;
    createdAt: Date;
  }>;
}

export interface AuditLogFilters {
  action?: string;
  userId?: string;
  objectType?: string;
  dateFrom?: Date;
  dateTo?: Date;
  success?: boolean;
}

export interface AuditLogPagination {
  cursor?: string;
  limit?: number;
}

export interface PaginatedAuditLogs {
  data: Array<{
    id: string;
    tenantId: string;
    userId: string | null;
    action: string;
    objectType: string;
    objectId: string | null;
    diff: Prisma.JsonValue;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
    success: boolean;
    errorMessage: string | null;
    createdAt: Date;
  }>;
  nextCursor: string | null;
  total: number;
}

export type VerificationPeriod = "24h" | "7d" | "30d" | "90d";

export interface VerificationStats {
  period: VerificationPeriod;
  totalSent: number;
  totalVerified: number;
  totalFailed: number;
  totalExpired: number;
  successRate: number;
  byChannel: Array<{
    channel: string;
    sent: number;
    verified: number;
    failed: number;
  }>;
  byStatus: Array<{
    status: string;
    count: number;
  }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function periodToDate(period: VerificationPeriod): Date {
  const now = new Date();
  const map: Record<VerificationPeriod, number> = {
    "24h": 24 * 60 * 60 * 1000,
    "7d": 7 * 24 * 60 * 60 * 1000,
    "30d": 30 * 24 * 60 * 60 * 1000,
    "90d": 90 * 24 * 60 * 60 * 1000,
  };
  return new Date(now.getTime() - map[period]);
}

// ---------------------------------------------------------------------------
// Service functions
// ---------------------------------------------------------------------------

/**
 * Return high-level dashboard statistics for a tenant.
 * Designed for fast dashboard-level display; not intended for deep analytics.
 */
export async function getDashboardStats(tenantId: string): Promise<DashboardStats> {
  const [
    totalVerifications,
    verifiedCount,
    activeApiKeys,
    recentVerifications,
  ] = await Promise.all([
    db.verification.count({
      where: { tenantId },
    }),
    db.verification.count({
      where: { tenantId, status: VerificationStatus.VERIFIED },
    }),
    db.apiClient.count({
      where: { tenantId, status: "ACTIVE" },
    }),
    db.verification.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        channel: true,
        status: true,
        destination: true,
        createdAt: true,
      },
    }),
  ]);

  const successRate =
    totalVerifications > 0
      ? Math.round((verifiedCount / totalVerifications) * 100)
      : 0;

  return {
    totalVerifications,
    successRate,
    activeApiKeys,
    recentVerifications: recentVerifications.map((v) => ({
      ...v,
      channel: v.channel as string,
      status: v.status as string,
    })),
  };
}

/**
 * Return a cursor-paginated, optionally filtered list of audit log entries
 * for a tenant. Results are sorted by createdAt descending (newest first).
 */
export async function getAuditLogs(
  tenantId: string,
  filters: AuditLogFilters,
  pagination: AuditLogPagination,
): Promise<PaginatedAuditLogs> {
  const limit = Math.min(pagination.limit ?? 25, 100);

  const where: Prisma.AuditLogWhereInput = { tenantId };

  if (filters.action) {
    where.action = { contains: filters.action, mode: "insensitive" };
  }
  if (filters.userId) {
    where.userId = filters.userId;
  }
  if (filters.objectType) {
    where.objectType = { equals: filters.objectType, mode: "insensitive" };
  }
  if (filters.success !== undefined) {
    where.success = filters.success;
  }
  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {};
    if (filters.dateFrom) {
      (where.createdAt as Prisma.DateTimeFilter).gte = filters.dateFrom;
    }
    if (filters.dateTo) {
      (where.createdAt as Prisma.DateTimeFilter).lte = filters.dateTo;
    }
  }

  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      take: limit + 1,
      ...(pagination.cursor ? { cursor: { id: pagination.cursor }, skip: 1 } : {}),
      orderBy: { createdAt: "desc" },
    }),
    db.auditLog.count({ where }),
  ]);

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (data[data.length - 1]?.id ?? null) : null;

  return { data, nextCursor, total };
}

/**
 * Aggregate verification statistics for a tenant over the given time period.
 * Groups results by channel and status for charting and monitoring use cases.
 */
export async function getVerificationStats(
  tenantId: string,
  period: VerificationPeriod,
): Promise<VerificationStats> {
  const since = periodToDate(period);

  const timeFilter: Prisma.VerificationWhereInput = {
    tenantId,
    createdAt: { gte: since },
  };

  // Run channel/status aggregations concurrently.
  const [byChannel, byStatus] = await Promise.all([
    db.verification.groupBy({
      by: ["channel"],
      where: timeFilter,
      _count: { id: true },
    }),
    db.verification.groupBy({
      by: ["status"],
      where: timeFilter,
      _count: { id: true },
    }),
  ]);

  // For each channel, fetch verified and failed sub-counts.
  const channelStats = await Promise.all(
    byChannel.map(async (row) => {
      const [verified, failed] = await Promise.all([
        db.verification.count({
          where: { tenantId, channel: row.channel, status: VerificationStatus.VERIFIED, createdAt: { gte: since } },
        }),
        db.verification.count({
          where: { tenantId, channel: row.channel, status: VerificationStatus.FAILED, createdAt: { gte: since } },
        }),
      ]);
      return {
        channel: row.channel as string,
        sent: row._count.id,
        verified,
        failed,
      };
    }),
  );

  const totalSent = byStatus.reduce((acc, r) => acc + r._count.id, 0);
  const totalVerified =
    byStatus.find((r) => r.status === VerificationStatus.VERIFIED)?._count.id ?? 0;
  const totalFailed =
    byStatus.find((r) => r.status === VerificationStatus.FAILED)?._count.id ?? 0;
  const totalExpired =
    byStatus.find((r) => r.status === VerificationStatus.EXPIRED)?._count.id ?? 0;

  const successRate =
    totalSent > 0 ? Math.round((totalVerified / totalSent) * 100) : 0;

  return {
    period,
    totalSent,
    totalVerified,
    totalFailed,
    totalExpired,
    successRate,
    byChannel: channelStats,
    byStatus: byStatus.map((r) => ({
      status: r.status as string,
      count: r._count.id,
    })),
  };
}
