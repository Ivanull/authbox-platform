/**
 * auth.controller.ts — Express request handlers for the authentication module.
 *
 * Controllers are intentionally thin: they extract data from the request,
 * delegate all business logic to the service, and format the response.
 * No database access, no token generation, no argon2 calls here.
 *
 * Error handling: operational errors (AuthenticationError, ConflictError, etc.)
 * are thrown and caught by the global error-handler middleware. Only
 * non-exceptional control flow lives in these handlers.
 */

import type { Request, Response } from 'express';
import * as authService from './auth.service.js';
import type { RegisterInput, LoginInput, RefreshInput } from './auth.validators.js';

// ---------------------------------------------------------------------------
// POST /api/v1/auth/register
// ---------------------------------------------------------------------------

/**
 * Creates a new tenant and its first OWNER user.
 *
 * 201 Created on success.
 * 409 Conflict if the tenantSlug is already taken.
 * 400 Bad Request if validation fails (handled by validate middleware).
 */
export async function register(req: Request, res: Response): Promise<void> {
  const body = req.body as RegisterInput;

  const { user, tenant } = await authService.register(body);

  res.status(201).json({
    success: true,
    data: {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        tenantId: user.tenantId,
        createdAt: user.createdAt,
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        plan: tenant.plan,
        status: tenant.status,
        createdAt: tenant.createdAt,
      },
    },
  });
}

// ---------------------------------------------------------------------------
// POST /api/v1/auth/login
// ---------------------------------------------------------------------------

/**
 * Authenticates a user and returns a JWT access token + opaque refresh token.
 *
 * 200 OK on success.
 * 401 Unauthorized on bad credentials.
 */
export async function login(req: Request, res: Response): Promise<void> {
  const body = req.body as LoginInput;

  const ip =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
    req.socket.remoteAddress;
  const userAgent = req.headers['user-agent'];

  const tokens = await authService.login(body, ip, userAgent);

  res.status(200).json({
    success: true,
    data: {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      tokenType: 'Bearer',
    },
  });
}

// ---------------------------------------------------------------------------
// POST /api/v1/auth/refresh
// ---------------------------------------------------------------------------

/**
 * Exchanges a valid refresh token for a new access + refresh token pair.
 * The old refresh token is revoked immediately (token rotation).
 *
 * 200 OK on success.
 * 401 Unauthorized if the token is invalid, expired, or already revoked.
 */
export async function refresh(req: Request, res: Response): Promise<void> {
  const { refreshToken } = req.body as RefreshInput;

  const tokens = await authService.refreshAccessToken(refreshToken);

  res.status(200).json({
    success: true,
    data: {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      tokenType: 'Bearer',
    },
  });
}

// ---------------------------------------------------------------------------
// POST /api/v1/auth/logout
// ---------------------------------------------------------------------------

/**
 * Revokes the supplied refresh token. Idempotent — safe to call multiple
 * times with the same token.
 *
 * 204 No Content on success (including when the token was already revoked).
 */
export async function logout(req: Request, res: Response): Promise<void> {
  // refreshToken may be missing if the client sends an empty body — the
  // service handles the no-op case gracefully.
  const rawToken: string | undefined = req.body?.refreshToken;

  if (rawToken) {
    await authService.logout(rawToken);
  }

  res.status(204).end();
}
