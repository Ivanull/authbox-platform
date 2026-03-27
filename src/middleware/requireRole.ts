/**
 * requireRole — Role-based authorization middleware factory.
 *
 * Must be used AFTER requireAuth so that req.userRole is guaranteed to be set.
 * Returns 403 Forbidden if the authenticated user's role is not in the
 * allowed set.
 *
 * Usage:
 *   router.get('/', requireAuth, requireRole(['OWNER', 'ADMIN']), handler);
 *
 * Security notes:
 *   - This enforces coarse-grained RBAC. Fine-grained resource-level checks
 *     (e.g. does this user own this record?) belong in the service layer.
 *   - Role comparison is case-sensitive; roles in JWTs must match exactly.
 */

import type { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger.js';

/**
 * Returns middleware that allows only users whose role is in `allowedRoles`.
 *
 * @param allowedRoles  Array of role strings that may access the route.
 */
export function requireRole(allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const role = req.userRole;

    if (!role) {
      // requireAuth was not applied upstream — this is a programmer error.
      logger.warn('requireRole called without a prior requireAuth middleware', {
        requestId: req.requestId,
        path: req.path,
      });
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action' },
      });
      return;
    }

    if (!allowedRoles.includes(role)) {
      logger.debug('requireRole: access denied', {
        requestId: req.requestId,
        userRole: role,
        allowedRoles,
        path: req.path,
      });
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action' },
      });
      return;
    }

    next();
  };
}
