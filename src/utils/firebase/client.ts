import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

// Firebase is now used for ONE thing only: Authentication (Option A).
//   * The browser signs in with Firebase and gets a short-lived ID token.
//   * Every /api request sends that token; the Worker verifies it.
//   * All data lives in Cloudflare D1 — Firestore is gone.
// getFirestore() was removed: nothing imports it any more, and dropping it
// keeps the Firestore SDK out of your bundle.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/**
 * True only when the VITE_FIREBASE_* env vars are present. With no backend and no
 * Firebase project, `npm run dev` should still open the app instead of dead-ending
 * on a login screen — ProtectedRoute uses this to allow local-only browsing.
 */
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

// initializeApp/getAuth throw on a completely empty config, which would crash the
// whole bundle before any page renders. Fall back to inert placeholders so the SDK
// loads, reports "no user", and the app runs offline.
const app = initializeApp(
  isFirebaseConfigured
    ? firebaseConfig
    : { apiKey: 'local-only', projectId: 'local-only', appId: 'local-only' },
);
export const auth = getAuth(app);
