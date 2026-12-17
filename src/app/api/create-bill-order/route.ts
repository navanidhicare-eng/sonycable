import { NextRequest } from "next/server";
import { handleCreateOrderRequest } from "@/lib/payments/order-service";

export async function POST(req: NextRequest) {
  return handleCreateOrderRequest(req, undefined, "/api/create-bill-order", {
    requireEasySplit: true,
  });
}
