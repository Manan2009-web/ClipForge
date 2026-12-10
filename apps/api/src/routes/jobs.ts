import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { jobCreationLimiter } from "../middleware/rateLimit.js";
import {
  createJobHandler,
  deleteJobHandler,
  getJobHandler,
  getMetadataHandler,
  getUsageHandler,
  listJobsHandler,
  rerunJobHandler,
} from "../controllers/jobsController.js";

export const jobsRouter = Router();

jobsRouter.post("/metadata", requireAuth, asyncHandler(getMetadataHandler));
jobsRouter.get("/usage", requireAuth, asyncHandler(getUsageHandler));
jobsRouter.get("/jobs", requireAuth, asyncHandler(listJobsHandler));
jobsRouter.post("/jobs", requireAuth, jobCreationLimiter, asyncHandler(createJobHandler));
jobsRouter.get("/jobs/:id", requireAuth, asyncHandler(getJobHandler));
jobsRouter.post("/jobs/:id/rerun", requireAuth, jobCreationLimiter, asyncHandler(rerunJobHandler));
jobsRouter.delete("/jobs/:id", requireAuth, asyncHandler(deleteJobHandler));
