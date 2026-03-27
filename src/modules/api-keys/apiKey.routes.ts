import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { create, list, revoke } from "./apiKey.controller.js";

const router = Router();

router.post("/", requireAuth, asyncHandler(create));
router.get("/", requireAuth, asyncHandler(list));
router.delete("/:id", requireAuth, asyncHandler(revoke));

export { router as apiKeyRoutes };
