import type { Request, Response, NextFunction } from "express";
import { getFirebaseAuth } from "../lib/firebase.js";
import { isFirebaseConfigured } from "../lib/env.js";

export interface AuthenticatedRequest extends Request {
  userId: string;
  userEmail: string | undefined;
}

export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or malformed Authorization header" });
    return;
  }

  if (!isFirebaseConfigured()) {
    res.status(503).json({
      error: "Firebase Admin is not configured yet. Add your service account credentials to apps/api/.env.",
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: "Missing Bearer token" });
    return;
  }

  getFirebaseAuth()
    .verifyIdToken(token)
    .then((decoded) => {
      (req as AuthenticatedRequest).userId = decoded.uid;
      (req as AuthenticatedRequest).userEmail = decoded.email;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: "Invalid or expired Firebase token" });
    });
}
