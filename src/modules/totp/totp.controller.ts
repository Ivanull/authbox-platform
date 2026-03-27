/**
 * totp.controller.ts — Express request handlers for the TOTP module.
 *
 * Controllers are intentionally thin. They:
 *   1. Extract and type-assert validated data from the request.
 *   2. Pull userId / tenantId from the JWT claims attached by requireAuth.
 *   3. Delegate all business logic to totp.service.
 *   4. Format and send the response.
 *
 * No database access, no cryptography, no TOTP generation happens here.
 * All operational errors are thrown (as AppError subclasses) and caught by
 * the global error-handler middleware.
 *
 * Request context (IP, User-Agent, requestId) is forwarded to the service so
 * that audit log entries capture accurate client information.
 */

import type { Request, Response } from "express";
import * as totpService from "./totp.service.js";
import type {
  EnrollInput,
  VerifyEnrollmentInput,
  ImportInput,
} from "./totp.validators.js";
import { AuthenticationError } from "../../shared/errors/AppError.js";

// ---------------------------------------------------------------------------
// Internal helper — extract and assert authenticated user context
// ---------------------------------------------------------------------------

/**
 * Pulls userId and tenantId off the request (set by requireAuth middleware).
 * Throws AuthenticationError if either is missing so the controller bodies
 * stay clean.
 */
function requireUserContext(req: Request): {
  userId: string;
  tenantId: string;
} {
  const userId = req.userId;
  const tenantId = req.tenantId;

  if (!userId || !tenantId) {
    // This should never happen in practice because requireAuth runs first,
    // but we guard defensively so TypeScript is satisfied without non-null
    // assertions scattered through every handler.
    throw new AuthenticationError("Authentication required");
  }

  return { userId, tenantId };
}

/**
 * Builds the request context object forwarded to service audit logging.
 */
function buildRequestContext(req: Request) {
  const forwarded = req.headers["x-forwarded-for"];
  const ip =
    (typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : undefined) ??
    req.socket.remoteAddress ??
    "unknown";

  return {
    ip,
    userAgent: req.headers["user-agent"],
    requestId: req.requestId,
  };
}

// ---------------------------------------------------------------------------
// POST /api/v1/totp/enroll
// ---------------------------------------------------------------------------

/**
 * Creates a new TOTP account and returns the base32 secret + otpauth URI.
 *
 * The secret is returned exactly once here so the client can display a QR
 * code or present the manual entry key. It will not appear in any subsequent
 * response.
 *
 * 201 Created on success.
 */
export async function enroll(req: Request, res: Response): Promise<void> {
  const { userId, tenantId } = requireUserContext(req);
  const body = req.body as EnrollInput;
  const ctx = buildRequestContext(req);

  const result = await totpService.enrollTotp(userId, tenantId, body, ctx);

  res.status(201).json({
    success: true,
    data: result,
  });
}

// ---------------------------------------------------------------------------
// POST /api/v1/totp/:id/verify
// ---------------------------------------------------------------------------

/**
 * Verifies a TOTP code for the specified account.
 *
 * Intended for enrollment confirmation (user proves their authenticator app
 * accepted the secret) and can also be used for login step-up challenges.
 *
 * 200 OK always — the `valid` boolean indicates success or failure.
 * Invalid account ID returns 404 via the service layer.
 */
export async function verifyEnrollment(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId, tenantId } = requireUserContext(req);
  const accountId = req.params["id"] as string;
  const { code } = req.body as VerifyEnrollmentInput;

  const result = await totpService.verifyTotpEnrollment(
    userId,
    tenantId,
    accountId,
    code,
  );

  res.status(200).json({
    success: true,
    data: result,
  });
}

// ---------------------------------------------------------------------------
// GET /api/v1/totp
// ---------------------------------------------------------------------------

/**
 * Lists all TOTP accounts for the authenticated user.
 *
 * Secrets are never included in list responses.
 *
 * 200 OK with an array (possibly empty).
 */
export async function list(req: Request, res: Response): Promise<void> {
  const { userId, tenantId } = requireUserContext(req);

  const accounts = await totpService.listTotpAccounts(userId, tenantId);

  res.status(200).json({
    success: true,
    data: accounts,
  });
}

// ---------------------------------------------------------------------------
// GET /api/v1/totp/:id/code
// ---------------------------------------------------------------------------

/**
 * Returns the current live TOTP code for the specified account.
 *
 * Also returns `expiresIn` (seconds) and `period` so clients can display
 * a countdown timer and know when to refresh.
 *
 * 200 OK on success. 404 if account not found or not owned by caller.
 */
export async function getCode(req: Request, res: Response): Promise<void> {
  const { userId, tenantId } = requireUserContext(req);
  const accountId = req.params["id"] as string;

  const result = await totpService.generateCurrentCode(
    userId,
    tenantId,
    accountId,
  );

  res.status(200).json({
    success: true,
    data: result,
  });
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/totp/:id
// ---------------------------------------------------------------------------

/**
 * Permanently deletes a TOTP account.
 *
 * 204 No Content on success. 404 if account not found or not owned by caller.
 */
export async function remove(req: Request, res: Response): Promise<void> {
  const { userId, tenantId } = requireUserContext(req);
  const accountId = req.params["id"] as string;
  const ctx = buildRequestContext(req);

  await totpService.deleteTotpAccount(userId, tenantId, accountId, ctx);

  res.status(204).end();
}

// ---------------------------------------------------------------------------
// POST /api/v1/totp/import
// ---------------------------------------------------------------------------

/**
 * Imports a TOTP account from a user-supplied base32 secret.
 *
 * Used when the user has a secret from another service (e.g., from scanning
 * a QR code externally and reading the secret, or from a CSV export) and
 * wants to store it in AuthBox.
 *
 * 201 Created on success.
 */
export async function importAccount(
  req: Request,
  res: Response,
): Promise<void> {
  const { userId, tenantId } = requireUserContext(req);
  const body = req.body as ImportInput;
  const ctx = buildRequestContext(req);

  const account = await totpService.importTotpAccount(
    userId,
    tenantId,
    body,
    ctx,
  );

  res.status(201).json({
    success: true,
    data: account,
  });
}
