import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { dashboard, auditLogs, verificationStats } from "./admin.controller.js";

const router = Router();

router.get("/dashboard", requireAuth, asyncHandler(dashboard));
router.get("/audit-logs", requireAuth, asyncHandler(auditLogs));
router.get("/verification-stats", requireAuth, asyncHandler(verificationStats));

export { router as adminRoutes };
