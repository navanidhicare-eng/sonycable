import { db } from "@/lib/firebase";

function getProjectId(): string {
  return (
    db.app.options.projectId ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "sony-cable-network"
  );
}

/**
 * Reads a document from Firestore using the caller's Firebase ID token
 * so `request.auth` is populated in Firestore Security Rules.
 */
export async function getDocWithIdToken(params: {
  collection: string;
  docId: string;
  idToken: string;
}): Promise<Record<string, any> | null> {
  const projectId = getProjectId();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${encodeURIComponent(params.collection)}/${encodeURIComponent(
    params.docId
  )}`;

  const res = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${params.idToken}` },
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(errText || `Firestore read failed (${res.status})`);
  }
  const data = await res.json();
  const rawFields = (data?.fields || {}) as Record<string, any>;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(rawFields)) {
    if ("stringValue" in v) out[k] = v.stringValue;
    else if ("booleanValue" in v) out[k] = v.booleanValue;
    else if ("integerValue" in v) out[k] = Number(v.integerValue);
    else if ("doubleValue" in v) out[k] = Number(v.doubleValue);
    else if ("timestampValue" in v) out[k] = v.timestampValue;
  }
  return out;
}

/**
 * Writes simple string/boolean/timestamp fields to Firestore using the caller's
 * Firebase ID token so `request.auth` is populated in Firestore Security Rules.
 */
export async function upsertDocWithIdToken(params: {
  collection: string;
  docId: string;
  idToken: string;
  fields: Record<string, string | boolean | Date>;
}): Promise<void> {
  const projectId = getProjectId();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${encodeURIComponent(params.collection)}/${encodeURIComponent(
    params.docId
  )}`;

  const firestoreFields: Record<string, any> = {};
  for (const [k, v] of Object.entries(params.fields)) {
    if (typeof v === "boolean") {
      firestoreFields[k] = { booleanValue: v };
    } else if (v instanceof Date) {
      firestoreFields[k] = { timestampValue: v.toISOString() };
    } else {
      firestoreFields[k] = { stringValue: String(v) };
    }
  }

  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.idToken}`,
    },
    body: JSON.stringify({ fields: firestoreFields }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(errText || `Firestore write failed (${res.status})`);
  }
}
