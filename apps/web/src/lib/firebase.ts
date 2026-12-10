import { initializeApp, getApps } from "firebase/app";
import { getAuth, GoogleAuthProvider, type User } from "firebase/auth";
import { getFirestore, doc, setDoc } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getAnalytics, isSupported, logEvent, type Analytics } from "firebase/analytics";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? "placeholder-api-key",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? "placeholder.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "placeholder-project",
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? "placeholder-project.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? "000000000000",
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? "1:000000000000:web:placeholder",
  ...(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
    ? { measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID }
    : {}),
};

export const isFirebaseConfigured = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY &&
    !import.meta.env.VITE_FIREBASE_API_KEY.includes("your-firebase") &&
    import.meta.env.VITE_FIREBASE_PROJECT_ID &&
    !import.meta.env.VITE_FIREBASE_PROJECT_ID.includes("your-firebase"),
);

const app = getApps()[0] ?? initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);
export const storage = getStorage(app);

let analyticsPromise: Promise<Analytics | null> | null = null;

function getFirebaseAnalytics(): Promise<Analytics | null> {
  if (!isFirebaseConfigured || !import.meta.env.VITE_FIREBASE_MEASUREMENT_ID) {
    return Promise.resolve(null);
  }
  if (!analyticsPromise) {
    analyticsPromise = isSupported()
      .then((supported) => (supported ? getAnalytics(app) : null))
      .catch(() => null);
  }
  return analyticsPromise;
}

/**
 * Tracks non-PII product events in Firebase Analytics when configured.
 */
export function trackEvent(
  name: string,
  params?: Record<string, string | number | boolean>,
): void {
  void getFirebaseAnalytics().then((analytics) => {
    if (analytics) {
      logEvent(analytics, name, params);
    }
  });
}

/**
 * Ensures the signed-in user has an up-to-date profile document in Firestore.
 */
export async function syncUserProfile(user: User): Promise<void> {
  if (!isFirebaseConfigured) return;
  try {
    const nowIso = new Date().toISOString();
    await setDoc(
      doc(db, "profiles", user.uid),
      {
        id: user.uid,
        email: user.email ?? null,
        display_name: user.displayName ?? null,
        avatar_url: user.photoURL ?? null,
        updated_at: nowIso,
      },
      { merge: true },
    );
  } catch {
    // Non-blocking: Firestore rules may not be deployed yet during local setup
  }
}
