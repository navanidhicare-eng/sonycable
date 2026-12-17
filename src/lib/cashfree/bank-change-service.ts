import { z } from "zod";

export type BankChangeStatus =
  | "PENDING_OTP"
  | "PENDING_ADMIN_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "EXPIRED";

export const bankChangeRequestSchema = z.object({
  accountNumber: z
    .string()
    .transform((v) => v.replace(/\s+/g, ""))
    .refine((v) => /^\d{9,18}$/.test(v), "New bank account number must be 9 to 18 digits."),
  accountHolder: z
    .string()
    .trim()
    .min(2, "Account holder name is required.")
    .max(100),
  ifsc: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "Enter a valid 11-character IFSC code."),
  reason: z.string().trim().max(200).optional(),
});

/**
 * Security Rule #10: Never allow changing registered phone or email in the same
 * session/payload as a bank account change request.
 */
export function hasForbiddenContactMutationFields(body: Record<string, any> | null | undefined): boolean {
  if (!body || typeof body !== "object") return false;
  const forbiddenKeys = ["phone", "payoutPhone", "newPhone", "email", "payoutEmail", "newEmail"];
  return forbiddenKeys.some((k) => body[k] !== undefined && body[k] !== null && String(body[k]).trim() !== "");
}

/**
 * Enforces the 2-step state machine:
 * - PENDING_OTP -> PENDING_ADMIN_APPROVAL | EXPIRED
 * - PENDING_ADMIN_APPROVAL -> APPROVED | REJECTED
 * Never allows direct approval from PENDING_OTP without OTP verification.
 */
export function canTransitionBankChangeStatus(
  current: BankChangeStatus,
  next: BankChangeStatus
): boolean {
  if (current === "PENDING_OTP") {
    return next === "PENDING_ADMIN_APPROVAL" || next === "EXPIRED";
  }
  if (current === "PENDING_ADMIN_APPROVAL") {
    return next === "APPROVED" || next === "REJECTED";
  }
  return false;
}

export function maskEmailAddress(email: string): string {
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}
