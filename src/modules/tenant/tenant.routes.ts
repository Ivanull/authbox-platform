import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { get, update, list } from "./tenant.controller.js";

const router = Router();

router.get("/", requireAuth, asyncHandler(list));
router.get("/:id", requireAuth, asyncHandler(get));
router.patch("/:id", requireAuth, asyncHandler(update));

export { router as tenantRoutes };
