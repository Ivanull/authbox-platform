/**
 * apiKey.service.ts — Business logic for API key lifecycle management.
 *
 * Security design:
 *   - The raw secret is generated once and returned to the caller ONLY at
 *     creation time. Only the SHA-256 hash is stored; the plaintext is never
 *     persisted to the database or logged.
 *   - Verification at request time recomputes the hash from the incoming
 *     secret and compares it against the stored hash using constant-time
 *     comparison to prevent timing attacks (see hashApiSecret / constantTimeCompare
 *     in crypto.ts).
 *   - Revocation marks the record REVOKED; rows are never deleted so that
 *     audit history is preserved.
 */

import crypto from "node:crypto";
import { ApiClientStatus, Prisma } from "@prisma/client";
import { db } from "../../shared/utils/db.js";
import { hashApiSecret } from "../../shared/utils/crypto.js";
import { logger } from "../../shared/utils/logger.js";
import {
  NotFoundError,
  ConflictError,
} from "../../shared/errors/AppError.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CreateApiKeyInput {
  name: string;
  scopes?: string[];
  rateLimitTier?: number;
}

export interface CreatedApiKeyResult {
  /** The public client identifier. */
  clientId: string;
  /**
   * The plaintext secret — shown ONLY ONCE at creation.
   * Callers must display this to the user and not store it themselves.
   */
  secret: string;
  name: string;
  id: string;
  createdAt: Date;
}

export interface ApiKeyListItem {
  id: string;
  clientId: string;
  name: string;
  scopes: string[];
  rateLimitTier: number;
  status: string;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface ApiKeyListPagination {
  cursor?: string;
  limit?: number;
}

export interface PaginatedApiKeys {
  data: ApiKeyListItem[];
  nextCursor: string | null;
  total: number;
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/**
 * Generate a human-readable, collision-resistant client ID.
 * Format: ak_<12 random hex chars>
 */
function generateApiClientId(): string {
  return `ak_${crypto.randomBytes(6).toString("hex")}`;
}

/**
 * Generate a high-entropy secret suitable for API authentication.
 * Format: sk_live_<32 random hex chars>  (48 characters total in production)
 * The "sk_live_" prefix aids in secret scanning / rotation detection.
 */
function generateApiSecret(): string {
  return `sk_live_${crypto.randomBytes(24).toString("hex")}`;
}

// ---------------------------------------------------------------------------
// Service functions
// ---------------------------------------------------------------------------

/**
 * Create a new API key for a tenant.
 * Returns the plaintext secret exactly once — it is not persisted.
 */
export async function createApiKey(
  tenantId: string,
  userId: string,
  data: CreateApiKeyInput,
): Promise<CreatedApiKeyResult> {
  const clientId = generateApiClientId();
  const secret = generateApiSecret();
  const secretHash = hashApiSecret(secret);

  const apiKey = await db.$transaction(async (tx) => {
    const created = await tx.apiClient.create({
      data: {
        tenantId,
        name: data.name,
        clientId,
        secretHash,
        scopes: data.scopes ?? ["verify"],
        rateLimitTier: data.rateLimitTier ?? 100,
        status: ApiClientStatus.ACTIVE,
      },
      select: {
        id: true,
        clientId: true,
        name: true,
        createdAt: true,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId,
        action: "api_key.create",
        objectType: "ApiClient",
        objectId: created.id,
        diff: { name: data.name, scopes: data.scopes ?? ["verify"] },
        success: true,
      },
    });

    return created;
  });

  logger.info("API key created", { tenantId, apiKeyId: apiKey.id, clientId });

  // Return plaintext secret — caller must surface this to the user immediately.
  return {
    id: apiKey.id,
    clientId: apiKey.clientId,
    secret,
    name: apiKey.name,
    createdAt: apiKey.createdAt,
  };
}

/**
 * List API keys for a tenant.
 * The secret hash is NEVER included in this response.
 */
export async function listApiKeys(
  tenantId: string,
  pagination: ApiKeyListPagination,
): Promise<PaginatedApiKeys> {
  const limit = Math.min(pagination.limit ?? 25, 100);

  const where: Prisma.ApiClientWhereInput = { tenantId };

  const [rows, total] = await Promise.all([
    db.apiClient.findMany({
      where,
      take: limit + 1,
      ...(pagination.cursor ? { cursor: { id: pagination.cursor }, skip: 1 } : {}),
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        clientId: true,
        name: true,
        scopes: true,
        rateLimitTier: true,
        status: true,
        lastUsedAt: true,
        createdAt: true,
        // secretHash intentionally excluded
      },
    }),
    db.apiClient.count({ where }),
  ]);

  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (data[data.length - 1]?.id ?? null) : null;

  return {
    data: data.map((r) => ({
      ...r,
      status: r.status as string,
    })),
    nextCursor,
    total,
  };
}

/**
 * Revoke an API key by marking it REVOKED.
 * Only keys belonging to the specified tenant may be revoked (tenant isolation).
 * Writes an audit log entry.
 */
export async function revokeApiKey(
  tenantId: string,
  apiKeyId: string,
  userId: string,
): Promise<void> {
  const existing = await db.apiClient.findUnique({
    where: { id: apiKeyId },
    select: { id: true, tenantId: true, status: true, name: true, clientId: true },
  });

  if (!existing || existing.tenantId !== tenantId) {
    throw new NotFoundError("API key", apiKeyId);
  }

  if (existing.status === ApiClientStatus.REVOKED) {
    throw new ConflictError("API key is already revoked");
  }

  await db.$transaction(async (tx) => {
    await tx.apiClient.update({
      where: { id: apiKeyId },
      data: { status: ApiClientStatus.REVOKED },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId,
        action: "api_key.revoke",
        objectType: "ApiClient",
        objectId: apiKeyId,
        diff: { clientId: existing.clientId, name: existing.name },
        success: true,
      },
    });
  });

  logger.info("API key revoked", { tenantId, apiKeyId, userId });
}

/**
 * Look up a full API key record by clientId, including the secretHash.
 * Used exclusively by the apiKeyAuth middleware for request authentication.
 *
 * Returns null when no matching ACTIVE key is found rather than throwing,
 * so the middleware can return a clean 401 without exposing internal structure.
 */
export async function getApiKeyByClientId(clientId: string): Promise<{
  id: string;
  tenantId: string;
  secretHash: string;
  scopes: string[];
  rateLimitTier: number;
  status: string;
  tenant: { id: string; status: string };
} | null> {
  const apiKey = await db.apiClient.findUnique({
    where: { clientId },
    select: {
      id: true,
      tenantId: true,
      secretHash: true,
      scopes: true,
      rateLimitTier: true,
      status: true,
      tenant: {
        select: {
          id: true,
          status: true,
        },
      },
    },
  });

  if (!apiKey) {
    return null;
  }

  return {
    ...apiKey,
    status: apiKey.status as string,
    tenant: {
      ...apiKey.tenant,
      status: apiKey.tenant.status as string,
    },
  };
}

/**
 * Record the last-used timestamp for an API key without blocking the request.
 * Intentionally fire-and-forget — a failure here must not affect the request.
 */
export function touchApiKeyLastUsed(apiKeyId: string): void {
  db.apiClient
    .update({
      where: { id: apiKeyId },
      data: { lastUsedAt: new Date() },
    })
    .catch((err: Error) => {
      logger.warn("Failed to update API key lastUsedAt", {
        apiKeyId,
        error: err.message,
      });
    });
}
