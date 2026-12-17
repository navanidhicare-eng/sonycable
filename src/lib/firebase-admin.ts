import fs from "node:fs";
import path from "node:path";
import { App, applicationDefault, cert, getApps, initializeApp, ServiceAccount } from "firebase-admin/app";
import { getAuth, Auth } from "firebase-admin/auth";
import {
  FieldValue as AdminFieldValue,
  Firestore,
  getFirestore,
  Timestamp as AdminTimestamp,
} from "firebase-admin/firestore";

let cachedApp: App | null = null;

function normalizeServiceAccount(parsed: Record<string, any>): ServiceAccount {
  if (typeof parsed.private_key === "string") {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }
  return {
    ...parsed,
    projectId: parsed.projectId || parsed.project_id,
    clientEmail: parsed.clientEmail || parsed.client_email,
    privateKey: parsed.privateKey || parsed.private_key,
  } as ServiceAccount;
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw =
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim() ||
    "";
  if (!raw) return null;
  try {
    return normalizeServiceAccount(JSON.parse(raw));
  } catch {
    throw new Error("Invalid FIREBASE_SERVICE_ACCOUNT_JSON format.");
  }
}

function tryLoadLocalServiceAccountFile(filePath: string, expectedProjectId: string): ServiceAccount | null {
  try {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(process.cwd(), filePath);
    if (!fs.existsSync(resolved)) return null;
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf8")) as Record<string, any>;
    const sa = normalizeServiceAccount(parsed);
    if (expectedProjectId && sa.projectId && sa.projectId !== expectedProjectId) {
      return null;
    }
    return sa;
  } catch {
    return null;
  }
}

function findMatchingLocalServiceAccount(expectedProjectId: string): ServiceAccount | null {
  const candidates: string[] = [];
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    candidates.push(process.env.GOOGLE_APPLICATION_CREDENTIALS.trim());
  }
  // Known gitignored local service account files in workspace root
  if (!process.env.K_SERVICE && !process.env.FUNCTION_TARGET) {
    candidates.push("sony-service-account.json", "cablekhata-staging-firebase.json");
  }

  for (const candidate of candidates) {
    const matched = tryLoadLocalServiceAccountFile(candidate, expectedProjectId);
    if (matched) return matched;
  }
  return null;
}

export function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedApp = existing[0];
    return cachedApp;
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "sony-cable-network";
  const envSa = parseServiceAccountFromEnv();
  if (envSa) {
    if (envSa.projectId && projectId && envSa.projectId !== projectId) {
      throw new Error(
        `Firebase Admin Service Account project ("${envSa.projectId}") does not match NEXT_PUBLIC_FIREBASE_PROJECT_ID ("${projectId}"). Use matching credentials for "${projectId}".`
      );
    }
    cachedApp = initializeApp({
      credential: cert(envSa),
      projectId: envSa.projectId || projectId,
    });
    return cachedApp;
  }

  const localSa = findMatchingLocalServiceAccount(projectId);
  if (localSa) {
    cachedApp = initializeApp({
      credential: cert(localSa),
      projectId: localSa.projectId || projectId,
    });
    return cachedApp;
  }

  // Uses Google Cloud ADC automatically on Firebase App Hosting / Cloud Run
  // or FIRESTORE_EMULATOR_HOST locally.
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
