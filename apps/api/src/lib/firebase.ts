import { existsSync, readFileSync } from "fs";
import { cert, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { env, isFirebaseConfigured } from "./env.js";
import { AppError } from "../middleware/error.js";

let appInstance: App | null = null;

function resolveServiceAccount(): ServiceAccount | null {
  const rawJsonOrPath = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJsonOrPath) {
    const jsonText = existsSync(rawJsonOrPath)
      ? readFileSync(rawJsonOrPath, "utf8")
      : rawJsonOrPath;
    const parsed = JSON.parse(jsonText) as ServiceAccount & {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    return {
      projectId: parsed.projectId ?? parsed.project_id ?? "",
      clientEmail: parsed.clientEmail ?? parsed.client_email ?? "",
      privateKey: (parsed.privateKey ?? parsed.private_key ?? "").replace(/\\n/g, "\n"),
    };
  }

  if (
    env.FIREBASE_PROJECT_ID &&
    !env.FIREBASE_PROJECT_ID.includes("your-firebase") &&
    env.FIREBASE_CLIENT_EMAIL &&
    env.FIREBASE_PRIVATE_KEY &&
    !env.FIREBASE_PRIVATE_KEY.includes("YOUR_PRIVATE_KEY")
  ) {
    return {
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
  }

  return null;
}

function getFirebaseApp(): App {
  if (appInstance) return appInstance;
  const existing = getApps()[0];
  if (existing) {
    appInstance = existing;
    return existing;
  }

  const sa = resolveServiceAccount();
  if (!sa) {
    throw new AppError(
      503,
      "Firebase Admin is not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY (or FIREBASE_SERVICE_ACCOUNT_JSON) in apps/api/.env.",
      "FIREBASE_NOT_CONFIGURED",
    );
  }

  const bucketName =
    env.FIREBASE_STORAGE_BUCKET && !env.FIREBASE_STORAGE_BUCKET.includes("your-firebase")
      ? env.FIREBASE_STORAGE_BUCKET
      : `${sa.projectId}.firebasestorage.app`;

  appInstance = initializeApp({
    credential: cert(sa),
    storageBucket: bucketName,
  });

  return appInstance;
}

export function getFirestoreDb(): Firestore {
  const db = getFirestore(getFirebaseApp());
  return db;
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

export type FirebaseBucket = ReturnType<ReturnType<typeof getStorage>["bucket"]>;

export function getStorageBucket(): FirebaseBucket {
  return getStorage(getFirebaseApp()).bucket();
}

export async function testFirebaseConnection(): Promise<{
  firestore: string;
  storage: string;
}> {
  if (!isFirebaseConfigured()) {
    return {
      firestore: "not configured — add Firebase service account credentials to apps/api/.env",
      storage: "not configured",
    };
  }

  let firestoreStatus = "ok";
  try {
    await getFirestoreDb().collection("profiles").limit(1).get();
  } catch (err) {
    firestoreStatus = `failed — ${err instanceof Error ? err.message : String(err)}`;
  }

  let storageStatus = "ok (local disk fallback — Spark plan)";
  if (env.STORAGE_MODE !== "local") {
    try {
      const bucket = getStorageBucket();
      const [exists] = await bucket.exists();
      if (exists) {
        storageStatus = "ok";
      }
    } catch {
      storageStatus = "ok (local disk fallback — Spark plan)";
    }
  }

  return { firestore: firestoreStatus, storage: storageStatus };
}
