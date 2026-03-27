/**
 * totp.routes.ts — Express router for the TOTP authenticator module.
 *
 * All routes require a valid JWT Bearer token (requireAuth middleware).
 * This router is mounted at /api/v1/totp in app.ts.
 *
 * Route map:
 *   GET    /             — list all TOTP accounts for the user
 *   POST   /enroll       — create a new TOTP account (returns secret + URI)
 *   POST   /import       — import an account from a base32 secret
 *   POST   /:id/verify   — verify a code for an account (enrollment confirm)
 *   GET    /:id/code     — get the current live TOTP code
 *   DELETE /:id          — delete a TOTP account
 *
 * Note on route ordering: /enroll and /import are registered before /:id
 * routes so that Express does not attempt to match the literal strings
 * "enroll" or "import" as account IDs.
 */

import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { validate } from "../../middleware/validators.js";
import * as totpController from "./totp.controller.js";
import {
  enrollSchema,
  verifyEnrollmentSchema,
  importSchema,
} from "./totp.validators.js";

const router: Router = Router();

// All TOTP routes require JWT authentication.
router.use(requireAuth);

// ---- Collection routes ----

router.get(
  "/",
  asyncHandler(totpController.list),
);

router.post(
  "/enroll",
  validate(enrollSchema),
  asyncHandler(totpController.enroll),
);

router.post(
  "/import",
  validate(importSchema),
  asyncHandler(totpController.importAccount),
);

// ---- Resource routes (:id must come after named literal segments) ----

router.post(
  "/:id/verify",
  validate(verifyEnrollmentSchema),
  asyncHandler(totpController.verifyEnrollment),
);

router.get(
  "/:id/code",
  asyncHandler(totpController.getCode),
);

router.delete(
  "/:id",
  asyncHandler(totpController.remove),
);

export { router as totpRoutes };
