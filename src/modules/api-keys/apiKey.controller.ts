/**
 * apiKey.controller.ts — HTTP handlers for API key management.
 *
 * The create handler returns the plaintext secret with a 201 response.
 * The secret is shown exactly once — clients must store it securely
 * immediately. This is documented in the response shape.
 */

import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
} from "./apiKey.service.js";
import { ValidationError, ForbiddenError } from "../../shared/errors/AppError.js";

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const createApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(255, "Name must be 255 characters or fewer"),
  scopes: z
    .array(z.string().trim().min(1))
    .min(1, "At least one scope is required")
    .max(20, "Too many scopes")
    .optional(),
  rateLimitTier: z.coerce
    .number()
    .int()
    .min(1, "Rate limit tier must be at least 1")
    .max(10_000, "Rate limit tier must be 10,000 or fewer")
    .optional(),
});

const listApiKeysQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function parseZod<T>(schema: z.ZodSchema<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.flatten().fieldErrors as Record<string, string[]>;
    throw new ValidationError("Validation failed", details);
  }
  return result.data;
}

function requireTenantAndUser(req: Request): { tenantId: string; userId: string } {
  if (!req.tenantId || !req.userId) {
    throw new ForbiddenError("Authentication required");
  }
  return { tenantId: req.tenantId, userId: req.userId };
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * POST /api/v1/admin/api-keys
 * Create a new API key. Returns 201 with clientId and the plaintext secret.
 * The secret is returned ONLY in this response and is never retrievable again.
 */
export async function create(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { tenantId, userId } = requireTenantAndUser(req);
    const body = parseZod(createApiKeySchema, req.body);

    const result = await createApiKey(tenantId, userId, {
      name: body.name,
      scopes: body.scopes,
      rateLimitTier: body.rateLimitTier,
    });

    res.status(201).json({
      data: {
        id: result.id,
        clientId: result.clientId,
        secret: result.secret,
        name: result.name,
        createdAt: result.createdAt,
      },
      meta: {
        secretWarning:
          "This secret will not be shown again. Store it securely immediately.",
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/admin/api-keys
 * List all API keys for the tenant. Secret is never included.
 */
export async function list(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { tenantId } = requireTenantAndUser(req);
    const query = parseZod(listApiKeysQuerySchema, req.query);

    const result = await listApiKeys(tenantId, {
      cursor: query.cursor,
      limit: query.limit,
    });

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
 * DELETE /api/v1/admin/api-keys/:id
 * Revoke an API key. Returns 204 No Content on success.
 */
export async function revoke(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { tenantId, userId } = requireTenantAndUser(req);
    const apiKeyId = req.params["id"] as string | undefined;

    if (!apiKeyId) {
      throw new ValidationError("API key ID is required");
    }

    await revokeApiKey(tenantId, apiKeyId, userId);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}
