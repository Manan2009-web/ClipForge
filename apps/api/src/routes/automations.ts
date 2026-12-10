import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { jobCreationLimiter } from "../middleware/rateLimit.js";
import {
  createAutomationHandler,
  deleteAutomationHandler,
  listAutomationsHandler,
  runAutomationHandler,
  updateAutomationHandler,
} from "../controllers/automationsController.js";

export const automationsRouter = Router();

automationsRouter.get("/automations", requireAuth, asyncHandler(listAutomationsHandler));
automationsRouter.post("/automations", requireAuth, asyncHandler(createAutomationHandler));
automationsRouter.patch("/automations/:id", requireAuth, asyncHandler(updateAutomationHandler));
automationsRouter.post("/automations/:id/run", requireAuth, jobCreationLimiter, asyncHandler(runAutomationHandler));
automationsRouter.delete("/automations/:id", requireAuth, asyncHandler(deleteAutomationHandler));
