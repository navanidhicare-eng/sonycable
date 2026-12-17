import { NextRequest } from "next/server";
import { handleMasterCashfreeWebhookHttp } from "@/lib/payments/webhook-processor";

export async function POST(req: NextRequest) {
  return handleMasterCashfreeWebhookHttp(req);
}
