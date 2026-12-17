import { NextRequest, NextResponse } from "next/server";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }
    return jsonCors(req, {
      configured: false,
      easySplitOnly: true,
    });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to read config." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }
    return jsonCors(
      req,
      {
        error:
          "Individual gateway keys are retired. Please complete Direct Bank Payouts (Easy Split) verification instead.",
      },
      403
    );
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to save payment gateway settings." }, 400);
  }
}
