import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import {
  deleteClipHandler,
  downloadClipHandler,
  regenerateClipHandler,
  updateClipHandler,
} from "../controllers/clipsController.js";

export const clipsRouter = Router();

clipsRouter.patch("/clips/:id", requireAuth, asyncHandler(updateClipHandler));
clipsRouter.post("/clips/:id/regenerate", requireAuth, asyncHandler(regenerateClipHandler));
clipsRouter.get("/clips/:id/download", requireAuth, asyncHandler(downloadClipHandler));
clipsRouter.delete("/clips/:id", requireAuth, asyncHandler(deleteClipHandler));
