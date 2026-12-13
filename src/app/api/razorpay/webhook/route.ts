import { NextRequest } from "next/server";
import { POST as unifiedWebhookPost } from "@/app/api/payments/webhook/[provider]/route";

export async function POST(req: NextRequest) {
  return unifiedWebhookPost(req, { params: Promise.resolve({ provider: "razorpay" }) });
}
