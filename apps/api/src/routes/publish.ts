import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import {
  approveQueueItemHandler,
  cancelQueueItemHandler,
  createQueueItemHandler,
  disconnectAccountHandler,
  getInstagramAuthUrlHandler,
  getYoutubeAuthUrlHandler,
  googleOAuthCallbackHandler,
  listAccountsHandler,
  listQueueHandler,
  metaOAuthCallbackHandler,
} from "../controllers/publishController.js";

export const publishRouter = Router();

// Public OAuth callbacks (validated via HMAC-signed state)
publishRouter.get("/auth/google/callback", asyncHandler(googleOAuthCallbackHandler));
publishRouter.get("/auth/meta/callback", asyncHandler(metaOAuthCallbackHandler));

// Protected publish endpoints
publishRouter.get("/publish/accounts", requireAuth, asyncHandler(listAccountsHandler));
publishRouter.get("/publish/youtube/auth-url", requireAuth, asyncHandler(getYoutubeAuthUrlHandler));
publishRouter.get("/publish/instagram/auth-url", requireAuth, asyncHandler(getInstagramAuthUrlHandler));
publishRouter.delete("/publish/accounts/:provider", requireAuth, asyncHandler(disconnectAccountHandler));

publishRouter.get("/publish/queue", requireAuth, asyncHandler(listQueueHandler));
publishRouter.post("/publish/queue", requireAuth, asyncHandler(createQueueItemHandler));
publishRouter.post("/publish/queue/:id/approve", requireAuth, asyncHandler(approveQueueItemHandler));
publishRouter.delete("/publish/queue/:id", requireAuth, asyncHandler(cancelQueueItemHandler));
