import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { getRazorpayClient, getRazorpayCredentials } from "@/lib/razorpay-server";
import { computeSelfRechargeQuote } from "@/lib/payments/self-recharge";

const MIN_AMOUNT = 1;
const MAX_AMOUNT = 50000;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = (body?.customerDocId || "").toString().trim();
    const mode = body?.mode === "recharge" ? "recharge" : "due_only";
    const packageId = (body?.packageId || "").toString().trim();

    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const adminDb = getAdminDb();
    const custSnap = await adminDb.collection("customers").doc(customerDocId).get();
    if (!custSnap.exists) {
      return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
    }

    const custData = custSnap.data() || {};
    const adminId = String(custData.adminId || custData.userId || "");
    let finalAmountRupees: number;

    if (mode === "recharge") {
      if (!packageId) {
        return NextResponse.json({ error: "Package selection is required." }, { status: 400 });
      }
      const pkgSnap = await adminDb.collection("packages").doc(packageId).get();
      if (!pkgSnap.exists) {
        return NextResponse.json({ error: "Selected package not found." }, { status: 404 });
      }
      const pkgData = pkgSnap.data() || {};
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
      if (quote.payableAmount < MIN_AMOUNT) {
        return NextResponse.json(
          { error: "Your advance balance already covers this recharge." },
          { status: 400 }
        );
      }
      finalAmountRupees = quote.payableAmount;
    } else {
      const rawAmount = Number(body?.amount);
      if (!Number.isFinite(rawAmount) || rawAmount < MIN_AMOUNT || rawAmount > MAX_AMOUNT) {
        return NextResponse.json(
          { error: `Amount must be between ₹${MIN_AMOUNT} and ₹${MAX_AMOUNT} (min 100 paise).` },
          { status: 400 }
        );
      }
      finalAmountRupees = rawAmount;
    }

    const amountInPaise = Math.round(finalAmountRupees * 100);
    const { keyId } = getRazorpayCredentials();
    const razorpay = getRazorpayClient();

    const order = await razorpay.orders.create({
      amount: amountInPaise,
      currency: "INR",
      receipt: `sony_${customerDocId.slice(0, 12)}_${Date.now()}`.slice(0, 40),
      notes: {
        customerDocId,
        customerId: (custData.customerId || customerDocId).toString(),
        customerName: (custData.name || "Customer").toString(),
      },
    });

    if (order?.id) {
      await adminDb.collection("payment_intents").doc(order.id).set({
        customerDocId,
        packageId: mode === "recharge" ? packageId : "",
        mode,
        expectedAmount: finalAmountRupees,
        adminId,
        createdAt: AdminTimestamp.now(),
      });
    }

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (err: any) {
    console.error("create-order exception:", err);
    const statusCode = err?.statusCode === 401 ? 401 : 500;
    return NextResponse.json(
      { error: err?.error?.description || err?.message || "Failed to initialize payment order." },
      { status: statusCode }
    );
  }
}
