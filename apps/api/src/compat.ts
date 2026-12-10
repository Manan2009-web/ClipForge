import { resolve } from "path";
import { existsSync } from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);

export { resolve, existsSync };

export function getYtdlpPath(): string | undefined {
  try {
    const constants = require("yt-dlp-exec/src/constants") as { YOUTUBE_DL_PATH?: string };
    return constants.YOUTUBE_DL_PATH;
  } catch {
    return undefined;
  }
}
