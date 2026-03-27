/**
 * verification.routes.ts — Express router for the verification module.
 *
 * Public API routes (API key auth): POST /send, POST /check, GET /:id/status
 * Admin routes (JWT auth): GET /
 */

import { Router } from 'express';
import * as verificationController from './verification.controller.js';
import { validate } from '../../middleware/validators.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { apiKeyAuth } from '../../middleware/apiKeyAuth.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import {
  sendVerificationSchema,
  checkVerificationSchema,
  listVerificationsSchema,
} from './verification.validators.js';

const router: Router = Router();

// Public API routes — API key auth
router.post('/send', apiKeyAuth, validate(sendVerificationSchema), asyncHandler(verificationController.sendVerification));
router.post('/check', apiKeyAuth, validate(checkVerificationSchema), asyncHandler(verificationController.checkVerification));
router.get('/:id/status', apiKeyAuth, asyncHandler(verificationController.getStatus));

// Admin routes — JWT auth
router.get('/', requireAuth, requireRole(['OWNER', 'ADMIN']), validate(listVerificationsSchema, 'query'), asyncHandler(verificationController.list));

export { router as verificationRouter };
