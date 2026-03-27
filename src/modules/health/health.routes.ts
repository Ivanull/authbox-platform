import { Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { health, ready } from "./health.controller.js";

const router = Router();

router.get("/health", health);
router.get("/ready", asyncHandler(ready));

export { router as healthRoutes };
