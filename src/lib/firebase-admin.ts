import { App, applicationDefault, cert, getApps, initializeApp, ServiceAccount } from "firebase-admin/app";
import { getAuth, Auth } from "firebase-admin/auth";
import {
  FieldValue as AdminFieldValue,
  Firestore,
  getFirestore,
  Timestamp as AdminTimestamp,
} from "firebase-admin/firestore";

let cachedApp: App | null = null;

function parseServiceAccount(): ServiceAccount | null {
  const raw =
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim() ||
    "";
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.private_key === "string") {
      parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
    }
    return parsed as ServiceAccount;
  } catch {
    throw new Error("Invalid FIREBASE_SERVICE_ACCOUNT_JSON format.");
  }
}

export function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedApp = existing[0];
    return cachedApp;
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "sony-cable-network";
  const sa = parseServiceAccount();
  if (sa) {
    if (sa.projectId && projectId && sa.projectId !== projectId) {
      throw new Error(
        `Firebase Admin Service Account project ("${sa.projectId}") does not match NEXT_PUBLIC_FIREBASE_PROJECT_ID ("${projectId}"). Use matching credentials for "${projectId}".`
      );
    }
    cachedApp = initializeApp({
      credential: cert(sa),
      projectId: sa.projectId || projectId,
    });
    return cachedApp;
  }

  // Uses Google Cloud ADC automatically on Firebase App Hosting / Cloud Run
  // or GOOGLE_APPLICATION_CREDENTIALS / FIRESTORE_EMULATOR_HOST locally.
  cachedApp = initializeApp(
    process.env.FIRESTORE_EMULATOR_HOST
      ? { projectId }
      : { credential: applicationDefault(), projectId }
  );
  return cachedApp;
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export { AdminFieldValue, AdminTimestamp };
