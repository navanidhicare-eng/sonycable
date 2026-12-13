import { NextRequest } from "next/server";
import { POST as unifiedVerifyPost } from "@/app/api/payments/verify/route";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  let parsed: Record<string, any> = {};
  try {
    parsed = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    parsed = {};
  }
  const forwarded = new NextRequest(req.url, {
    method: "POST",
    headers: req.headers,
    body: JSON.stringify({ ...parsed, provider: "razorpay" }),
  });
  return unifiedVerifyPost(forwarded);
}
