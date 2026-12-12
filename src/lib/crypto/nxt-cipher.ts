import crypto from "crypto";

export interface NxtCredentialsPayload {
  username: string;
  password: string;
}

function deriveKey(): Buffer {
  const secret =
    process.env.NXT_CONFIG_SECRET ||
    process.env.CASHFREE_SECRET_KEY ||
    process.env.RAZORPAY_KEY_SECRET ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    "";
  if (!secret) {
    throw new Error("Server encryption secret is not configured.");
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecretJson<T extends object>(payload: T): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecretJson<T>(token: string): T {
  const parts = (token || "").split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted credentials format.");
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = deriveKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(decrypted) as T;
}

export function encryptNxtCredentials(creds: NxtCredentialsPayload): string {
  const username = creds.username.trim();
  const password = creds.password.trim();
  if (!username || !password) {
    throw new Error("NXT username and password are required.");
  }
  return encryptSecretJson({ username, password });
}

export function decryptNxtCredentials(token: string): NxtCredentialsPayload {
  const parsed = decryptSecretJson<Partial<NxtCredentialsPayload>>(token);
  if (!parsed.username || !parsed.password) {
    throw new Error("Decrypted NXT credentials are incomplete.");
  }
  return { username: parsed.username, password: parsed.password };
}
