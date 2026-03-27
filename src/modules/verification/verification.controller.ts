/**
 * verification.controller.ts — Express request handlers for the verification module.
 *
 * Controllers extract data from req, delegate to the service, and shape the
 * HTTP response. All business logic lives in verification.service.ts.
 *
 * tenantId and apiClientId are injected by upstream middleware (apiKeyAuth or
 * requireAuth) and are always present by the time these handlers run.
 * TypeScript's strict mode means we must assert their presence; if middleware
 * is misconfigured and they are missing, the service will throw appropriately.
 */

import type { Request, Response } from 'express';
import * as verificationService from './verification.service.js';
import type {
  SendVerificationInput,
  CheckVerificationInput,
  ListVerificationsInput,
} from './verification.validators.js';

// ---------------------------------------------------------------------------
// POST /api/v1/verifications/send
// ---------------------------------------------------------------------------

/**
 * Initiates an OTP send for the specified channel and destination.
 *
 * 200 OK — returns verificationId, masked destination, status, expiresAt.
 * The OTP code is NEVER included in the response.
 */
export async function sendVerification(req: Request, res: Response): Promise<void> {
  // Both tenantId and apiClientId are set by the apiKeyAuth middleware.
  const tenantId = req.tenantId as string;
  const apiClientId = req.apiClientId ?? null;
  const body = req.body as SendVerificationInput;

  const result = await verificationService.sendVerification(tenantId, apiClientId, body);

  res.status(200).json({
    success: true,
    data: result,
  });
}

// ---------------------------------------------------------------------------
// POST /api/v1/verifications/check
// ---------------------------------------------------------------------------

/**
 * Checks a user-submitted OTP code against an existing verification.
 *
 * 200 OK — returns { verificationId, status: 'VERIFIED', channel } on match.
 * 400 Bad Request — on invalid code, with remaining-attempts count in message.
 * 404 Not Found — if verificationId does not exist for this tenant.
 * 409 Conflict — if already verified.
 * 410 Gone — if expired.
 * 423 Locked — if max attempts exceeded.
 */
export async function checkVerification(req: Request, res: Response): Promise<void> {
  const tenantId = req.tenantId as string;
  const body = req.body as CheckVerificationInput;

  const result = await verificationService.checkVerification(tenantId, body);

  res.status(200).json({
    success: true,
    data: result,
  });
}

// ---------------------------------------------------------------------------
// GET /api/v1/verifications/:id/status
// ---------------------------------------------------------------------------

/**
 * Returns the current status of a single verification without consuming it.
 *
 * 200 OK — status, masked destination, channel, timestamps.
 * 404 Not Found — if not found for this tenant.
 */
export async function getStatus(req: Request, res: Response): Promise<void> {
  const tenantId = req.tenantId as string;
  const id = req.params["id"] as string;

  const result = await verificationService.getVerificationStatus(tenantId, id);

  res.status(200).json({
    success: true,
    data: result,
  });
}

// ---------------------------------------------------------------------------
// GET /api/v1/verifications  (admin only)
// ---------------------------------------------------------------------------

/**
 * Lists verifications for the authenticated tenant with optional filtering
 * and pagination. Requires admin/owner JWT auth (not API key auth).
 *
 * 200 OK — paginated array of verification records (OTP hash excluded).
 */
export async function list(req: Request, res: Response): Promise<void> {
  const tenantId = req.tenantId as string;
  // Query params have already been validated and coerced by the validate
  // middleware via listVerificationsSchema, so we can cast directly.
  const filters = req.query as unknown as ListVerificationsInput;

  const result = await verificationService.listVerifications(tenantId, filters);

  res.status(200).json({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
}
