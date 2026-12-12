import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc, setDoc, Timestamp } from "firebase/firestore";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { computeSelfRechargeQuote } from "@/lib/payments/self-recharge";
import { PaymentValidationError } from "@/lib/payments/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = (body?.customerDocId || "").toString().trim();
    const mode = body?.mode === "recharge" ? "recharge" : "due_only";
    const packageId = (body?.packageId || "").toString().trim();

    if (!customerDocId || customerDocId.length > 128) {
      return NextResponse.json({ error: "Valid Customer ID is required." }, { status: 400 });
    }

    const custSnap = await getDoc(doc(db, "customers", customerDocId));
    if (!custSnap.exists()) {
      return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
    }

    const custData = custSnap.data();
    const adminId = String(custData.adminId || custData.userId || "");
    const gateway = await PaymentGatewayFactory.getGatewayForTenant(adminId);

    let amountInRupees: number;
    let returnPath: string | undefined;

    if (mode === "recharge") {
      if (!packageId) {
        return NextResponse.json({ error: "Package selection is required for recharge." }, { status: 400 });
      }
      const pkgSnap = await getDoc(doc(db, "packages", packageId));
      if (!pkgSnap.exists()) {
        return NextResponse.json({ error: "Selected package not found." }, { status: 404 });
      }
      const pkgData = pkgSnap.data();
      const pkgOperator = String(pkgData.operatorUid || pkgData.adminId || "");
      if (!adminId || pkgOperator !== adminId) {
        return NextResponse.json({ error: "Package does not belong to this operator." }, { status: 403 });
      }
      const nxtPlans = Array.isArray(pkgData.nxtPlans) ? pkgData.nxtPlans : [];
      if (nxtPlans.length === 0 || !String(custData.stbId || "").trim()) {
        return NextResponse.json(
          { error: "Self-recharge is not available for this box/package." },
          { status: 400 }
        );
      }

      const pkgPrice = Number(pkgData.packageAmount ?? pkgData.price ?? 0);
      const quote = computeSelfRechargeQuote(Number(custData.balanceAmount ?? 0), pkgPrice);
      if (quote.payableAmount < 1) {
        return NextResponse.json(
          { error: "Your advance balance already covers this recharge. Please contact helpline." },
          { status: 400 }
        );
      }
      amountInRupees = quote.payableAmount;
      returnPath = `/pay?id=${encodeURIComponent(customerDocId)}&mode=recharge&pkg=${encodeURIComponent(packageId)}`;
    } else {
      amountInRupees =
        "validateAmount" in gateway && typeof (gateway as any).validateAmount === "function"
          ? (gateway as any).validateAmount(body?.amount)
          : Number(body?.amount);
    }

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
      returnPath,
    });

    if (mode === "recharge" && order.orderId) {
      await setDoc(doc(db, "payment_intents", order.orderId), {
        customerDocId,
        packageId,
        mode: "recharge",
        expectedAmount: amountInRupees,
        adminId,
        createdAt: Timestamp.now(),
      }).catch(() => {});
    }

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
