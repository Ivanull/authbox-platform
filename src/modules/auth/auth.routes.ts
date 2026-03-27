/**
 * auth.routes.ts — Express router for the authentication module.
 *
 * All routes are public (no auth middleware required) because this module
 * IS the authentication layer. Rate limiting is applied at the app level.
 */

import { Router } from 'express';
import * as authController from './auth.controller.js';
import { validate } from '../../middleware/validators.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import {
  registerSchema,
  loginSchema,
  refreshSchema,
} from './auth.validators.js';

const router: Router = Router();

router.post('/register', validate(registerSchema), asyncHandler(authController.register));
router.post('/login', validate(loginSchema), asyncHandler(authController.login));
router.post('/refresh', validate(refreshSchema), asyncHandler(authController.refresh));
router.post('/logout', asyncHandler(authController.logout));

export { router as authRouter };
