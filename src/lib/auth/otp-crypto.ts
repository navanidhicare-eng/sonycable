import crypto from "crypto";

export const OTP_EXPIRY_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SEC = 60;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function hashEmailKey(email: string): string {
  return crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex");
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function getOtpSecret(): string {
  const secret = (process.env.OTP_SECRET || "").trim();
  if (!secret) {
    throw new Error("OTP_SECRET is not configured on the server.");
  }
  return secret;
}

export function getBankChangeOtpSecret(): string {
  const secret =
    process.env.OTP_SECRET?.trim() ||
    process.env.NXT_CONFIG_SECRET?.trim() ||
    process.env.CASHFREE_SECRET_KEY?.trim() ||
    "";
  if (!secret) {
    throw new Error("Server OTP secret is not configured.");
  }
  return secret;
}

export function hashOtp(email: string, otp: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${normalizeEmail(email)}:${otp.trim()}`)
    .digest("hex");
}

export function verifyOtpHash(expectedHex: string, actualHex: string): boolean {
  if (!expectedHex || !actualHex || expectedHex.length !== actualHex.length) {
    return false;
  }
  const a = Buffer.from(expectedHex, "hex");
  const b = Buffer.from(actualHex, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
