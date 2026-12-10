import { z } from "zod";

const emptyToUndefined = (val: unknown): unknown =>
  typeof val === "string" && val.trim() === "" ? undefined : val;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  PUBLIC_API_URL: optionalUrl,
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  STORAGE_MODE: z.enum(["auto", "firebase", "local"]).default("auto"),
  FIREBASE_PROJECT_ID: optionalString,
  FIREBASE_CLIENT_EMAIL: optionalString,
  FIREBASE_PRIVATE_KEY: optionalString,
  FIREBASE_STORAGE_BUCKET: optionalString,
  FIREBASE_SERVICE_ACCOUNT_JSON: optionalString,
  GEMINI_API_KEY: optionalString,
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: optionalUrl,
  META_APP_ID: optionalString,
  META_APP_SECRET: optionalString,
  META_REDIRECT_URI: optionalUrl,
  TOKEN_ENCRYPTION_KEY: optionalString,
  MAX_SOURCE_MINUTES: z.coerce.number().positive().default(120),
  MAX_JOBS_PER_DAY: z.coerce.number().int().positive().default(10),
  YTDLP_COOKIES: optionalString,
  RUN_EMBEDDED_WORKER: z.enum(["true", "false"]).default("true"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

function parseEnv() {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.warn("\n[env] Warning: environment parse warnings:\n", result.error.format());
    return envSchema.parse({});
  }
  return result.data;
}

export const env = parseEnv();
export type Env = typeof env;

export function isFirebaseConfigured(): boolean {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    return true;
  }
  return Boolean(
    env.FIREBASE_PROJECT_ID &&
      !env.FIREBASE_PROJECT_ID.includes("your-firebase") &&
      env.FIREBASE_CLIENT_EMAIL &&
      env.FIREBASE_PRIVATE_KEY &&
      !env.FIREBASE_PRIVATE_KEY.includes("YOUR_PRIVATE_KEY"),
  );
}
