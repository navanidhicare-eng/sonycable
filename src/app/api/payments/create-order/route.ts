import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { PaymentValidationError } from "@/lib/payments/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = (body?.customerDocId || "").toString().trim();

    if (!customerDocId || customerDocId.length > 128) {
      return NextResponse.json({ error: "Valid Customer ID is required." }, { status: 400 });
    }

    const gateway = PaymentGatewayFactory.getActiveGateway();
    // Validate amount before hitting Firestore or Gateway API
    const amountInRupees =
      "validateAmount" in gateway && typeof (gateway as any).validateAmount === "function"
        ? (gateway as any).validateAmount(body?.amount)
        : Number(body?.amount);

    const custSnap = await getDoc(doc(db, "customers", customerDocId));
    if (!custSnap.exists()) {
      return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
    }

    const custData = custSnap.data();
    const origin =
      req.headers.get("origin") ||
      (req.headers.get("host") ? `https://${req.headers.get("host")}` : "https://sony.navanidhi.org");

    const order = await gateway.createOrder({
      customerDocId,
      customerCode: (custData.customerId || customerDocId).toString(),
      customerName: (custData.name || "Customer").toString(),
      customerMobile: (custData.mobile || "").toString(),
      amountInRupees,
      returnBaseUrl: origin,
    });

    return NextResponse.json(order);
  } catch (err: any) {
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("payments/create-order error:", err);
    return NextResponse.json(
      { error: err?.message || "Internal server error." },
      { status: 500 }
    );
  }
}
