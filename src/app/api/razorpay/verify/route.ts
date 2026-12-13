import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import {
  getRazorpayClient,
  getRazorpayCredentials,
  recordVerifiedRazorpayPayment,
  verifyHmacSignature,
} from "@/lib/razorpay-server";
import { resolveAuthoritativeRechargePackage } from "@/lib/payments/intent-validator";
import { executeSelfRechargeFulfillment } from "@/lib/payments/self-recharge";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const razorpay_order_id = (body?.razorpay_order_id || "").toString().trim();
    const razorpay_payment_id = (body?.razorpay_payment_id || "").toString().trim();
    const razorpay_signature = (body?.razorpay_signature || "").toString().trim();
    const customerDocId = (body?.customerDocId || "").toString().trim();

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !customerDocId) {
      return NextResponse.json({ error: "Missing verification parameters." }, { status: 400 });
    }

    const { keySecret } = getRazorpayCredentials();
    const isValid = verifyHmacSignature(
      `${razorpay_order_id}|${razorpay_payment_id}`,
      razorpay_signature,
      keySecret
    );

    if (!isValid) {
      return NextResponse.json({ error: "Invalid payment signature." }, { status: 400 });
    }

    // Fetch authoritative payment details from Razorpay SDK so amount cannot be spoofed
    const razorpay = getRazorpayClient();
    const payData: any = await razorpay.payments.fetch(razorpay_payment_id);

    if (!payData?.id) {
      return NextResponse.json({ error: "Could not verify payment with Razorpay." }, { status: 502 });
    }

    if (payData.status !== "captured" && payData.status !== "authorized") {
      return NextResponse.json(
        { error: `Payment is in "${payData.status}" state.` },
        { status: 400 }
      );
    }

    const authoritativeDocId = payData.notes?.customerDocId || customerDocId;
    const amountInRupees = Number(payData.amount) / 100;

    const result = await recordVerifiedRazorpayPayment({
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      customerDocId: authoritativeDocId,
      amountInRupees,
      method: (payData.method || "UPI").toString().toUpperCase(),
      source: "checkout_verify",
    });

    const intentSnap = await getAdminDb()
      .collection("payment_intents")
      .doc(razorpay_order_id)
      .get()
      .catch(() => null);
    const intentPkg = resolveAuthoritativeRechargePackage(
      intentSnap?.exists ? intentSnap.data() : null,
      authoritativeDocId
    );

    if (intentPkg) {
      const safeRzpId = razorpay_payment_id.replace(/[^a-zA-Z0-9_-]/g, "");
      const nxtOutcome = await executeSelfRechargeFulfillment({
        paymentDocId: `rzp_${safeRzpId}`,
        customerDocId: authoritativeDocId,
        packageId: intentPkg,
        amountPaid: result.amountPaid,
      });
      return NextResponse.json({
        success: true,
        ...result,
        paymentId: razorpay_payment_id,
        newBalance: nxtOutcome.finalBalance,
        nxtActivated: nxtOutcome.nxtActivated,
        nxtMessage: nxtOutcome.nxtMessage,
        validity: nxtOutcome.validity,
      });
    }

    return NextResponse.json({
      success: true,
      ...result,
      paymentId: razorpay_payment_id,
    });
  } catch (err: any) {
    console.error("verify payment error:", err);
    return NextResponse.json(
      { error: err?.message || "Verification failed." },
      { status: 500 }
    );
  }
}
