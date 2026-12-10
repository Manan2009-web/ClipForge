import { existsSync } from "fs";
import { Router } from "express";
import type { Request, Response } from "express";
import { verifyMediaAccess } from "../lib/crypto.js";
import { resolveLocalClipAbsolutePath } from "../services/uploader.js";

export const mediaRouter = Router();

mediaRouter.get("/media", (req: Request, res: Response): void => {
  const relPath = typeof req.query["path"] === "string" ? req.query["path"] : "";
  const expRaw = typeof req.query["exp"] === "string" ? Number(req.query["exp"]) : 0;
  const sig = typeof req.query["sig"] === "string" ? req.query["sig"] : "";
  const download = typeof req.query["download"] === "string" ? req.query["download"] : undefined;

  if (!relPath || !sig || !verifyMediaAccess(relPath, expRaw, sig, download)) {
    res.status(403).json({ error: "Invalid or expired media signature" });
    return;
  }

  const absPath = resolveLocalClipAbsolutePath(`local:${relPath}`);
  if (!absPath || !existsSync(absPath)) {
    res.status(404).json({ error: "Media file not found" });
    return;
  }

  if (download) {
    const safeDownload = download.replace(/[^a-zA-Z0-9._-]/g, "_");
    res.setHeader("Content-Disposition", `attachment; filename="${safeDownload}"`);
  }

  res.sendFile(absPath);
});
