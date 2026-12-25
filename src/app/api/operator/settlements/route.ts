import { NextRequest, NextResponse } from "next/server";
import {
  getEasySplitOrderSplits,
  getEasySplitVendorBalances,
} from "@/lib/cashfree/easy-split-client";
import {
  computeOperatorMoneySummary,
  EasySplitOrderRecord,
  extractCashfreeOrderSettlementInfo,
  VendorSettlementBatch,
} from "@/lib/cashfree/settlement-summary";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { canTransitionOrderStatus } from "@/lib/payments/order-state";
import {
  buildCorsHeaders,
  getTokenProjectMismatchHint,
  verifyOperatorFirebaseToken,
} from "@/lib/server-auth";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

function toMs(val: any): number | null {
  if (!val) return null;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?._seconds === "number") return val._seconds * 1000;
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return jsonCors(
        req,
        { error: getTokenProjectMismatchHint(req) || "Unauthorized" },
        401
      );
    }

    const requestedOpId = req.nextUrl.searchParams.get("operatorId")?.trim() || auth.adminId;
    if (requestedOpId !== auth.adminId && auth.role !== "SuperAdmin") {
      return jsonCors(req, { error: "Forbidden: cross-tenant access denied." }, 403);
    }

    const adminDb = getAdminDb();
    const tenantRef = adminDb.collection("tenants").doc(requestedOpId);
    const [tenantSnap, intentsSnap, settlementsSnap] = await Promise.all([
      tenantRef.get(),
      adminDb.collection("payment_intents").where("adminId", "==", requestedOpId).get(),
      adminDb.collection("vendor_settlements").where("adminId", "==", requestedOpId).get(),
    ]);

    const tData = tenantSnap.exists ? tenantSnap.data() || {} : {};
    const vendorId = String(tData.cashfreeVendorId || "").trim();
    const vendorKycStatus = String(
      tData.vendorKycStatus || (vendorId ? "IN_PROGRESS" : "NOT_ONBOARDED")
    );
    const shouldSync = req.nextUrl.searchParams.get("sync") === "true";

    // Extract Easy Split PAID / SETTLED orders for this operator
    const orderRows: Array<{ docId: string; data: Record<string, any> }> = [];
    for (const doc of intentsSnap.docs) {
      const d = doc.data() || {};
      if (d.splitMode !== "easy_split") continue;
      const s = String(d.status || "").toUpperCase();
      if (s === "PAID" || s === "SETTLED") {
        orderRows.push({ docId: doc.id, data: d });
      }
    }

    orderRows.sort(
      (a, b) =>
        (toMs(b.data.paidAt) ?? toMs(b.data.createdAt) ?? 0) -
        (toMs(a.data.paidAt) ?? toMs(a.data.createdAt) ?? 0)
    );

    // Live Cashfree vendor balance (`vendor_unsettled`)
    let liveVendorUnsettled: number | null = null;
    if (vendorId) {
      try {
        const balances = await getEasySplitVendorBalances(vendorId);
        liveVendorUnsettled = balances.vendorUnsettled;
      } catch {
        liveVendorUnsettled = null;
      }
    }

    // Sync unsettled PAID orders via Cashfree GET /easy-split/orders/{order_id}
    // Automatically run when ?sync=true, or when Cashfree live unsettled balance is 0
    // while PAID orders still exist, or when any PAID order is older than 12 hours.
    const nowMs = Date.now();
    const hasPaidOrders = orderRows.some(
      (r) => String(r.data.status || "").toUpperCase() === "PAID"
    );
    const hasStalePaidOrder = orderRows.some((r) => {
      if (String(r.data.status || "").toUpperCase() !== "PAID") return false;
      const paidMs = toMs(r.data.paidAt) ?? toMs(r.data.createdAt) ?? nowMs;
      return nowMs - paidMs > 12 * 60 * 60 * 1000;
    });
    const autoSyncNeeded =
      hasPaidOrders && (liveVendorUnsettled === 0 || hasStalePaidOrder);

    let syncedAnySettlement = false;
    if ((shouldSync || autoSyncNeeded) && vendorId) {
      const pendingSyncTargets = orderRows
        .filter((r) => String(r.data.status || "").toUpperCase() === "PAID")
        .slice(0, 10);

      const batchTotals = new Map<
        string,
        { settlementId: string; utr: string | null; amount: number }
      >();

      await Promise.all(
        pendingSyncTargets.map(async (row) => {
          try {
            const rawSplit = await getEasySplitOrderSplits(row.docId);
            const info = extractCashfreeOrderSettlementInfo(rawSplit, vendorId);
            if (!info.settled) return;

            const now = AdminTimestamp.now();
            const intentRef = adminDb.collection("payment_intents").doc(row.docId);
            await adminDb.runTransaction(async (tx) => {
              const fresh = await tx.get(intentRef);
              if (canTransitionOrderStatus(fresh.data()?.status, "SETTLED")) {
                tx.update(intentRef, {
                  status: "SETTLED",
                  settlementId: info.settlementId,
                  settlementUtr: info.utr,
                  settledAt: now,
                  updatedAt: now,
                });
              }
            });

            row.data.status = "SETTLED";
            row.data.settlementId = info.settlementId;
            row.data.settlementUtr = info.utr;
            row.data.settledAt = now;
            syncedAnySettlement = true;

            if (info.settlementId) {
              const orderAmt =
                info.settledAmount ?? Number(row.data.operatorShare ?? 0);
              const existing = batchTotals.get(info.settlementId);
              if (existing) {
                existing.amount = Math.round((existing.amount + orderAmt) * 100) / 100;
                if (!existing.utr && info.utr) existing.utr = info.utr;
              } else {
                batchTotals.set(info.settlementId, {
                  settlementId: info.settlementId,
                  utr: info.utr,
                  amount: orderAmt,
                });
              }
            }
          } catch {
            // Keep graceful fallback if Cashfree rate-limits or order recon isn't available yet
          }
        })
      );

      if (batchTotals.size > 0) {
        const now = AdminTimestamp.now();
        await Promise.all(
          Array.from(batchTotals.values()).map(async (batch) => {
            const batchRef = adminDb
              .collection("vendor_settlements")
              .doc(`${vendorId}_${batch.settlementId}`);
            const existingSnap = await batchRef.get().catch(() => null);
            const existingAmt = Number(existingSnap?.data()?.amountSettled ?? 0);
            const finalAmt =
              existingAmt > batch.amount ? existingAmt : batch.amount;
            await batchRef
              .set(
                {
                  adminId: requestedOpId,
                  vendorId,
                  settlementId: batch.settlementId,
                  utr: batch.utr,
                  status: "SUCCESS",
                  settlementAmount: finalAmt,
                  amountSettled: finalAmt,
                  updatedAt: now,
                },
                { merge: true }
              )
              .catch(() => {});
          })
        );
      }
    }

    // Re-read settlements if sync wrote any new batch records
    const finalSettlementSnap =
      shouldSync || syncedAnySettlement
        ? await adminDb.collection("vendor_settlements").where("adminId", "==", requestedOpId).get()
        : settlementsSnap;

    const settlements: VendorSettlementBatch[] = finalSettlementSnap.docs
      .map((doc) => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          settlementId: String(d.settlementId || doc.id),
          utr: d.utr ? String(d.utr) : null,
          status: String(d.status || "UNKNOWN").toUpperCase(),
          settlementAmount: Number(d.settlementAmount ?? 0),
          amountSettled: Number(d.amountSettled ?? d.settlementAmount ?? 0),
          serviceCharge: Number(d.serviceCharge ?? 0),
          serviceTax: Number(d.serviceTax ?? 0),
          reason: d.reason ? String(d.reason) : null,
          settledOn: d.settledOn ? String(d.settledOn) : null,
          createdAtMs: toMs(d.updatedAt) ?? 0,
        };
      })
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

    // Resolve customer names for recent orders (unique customerDocIds up to 30 orders)
    const topOrders = orderRows.slice(0, 30);
    const uniqueCustIds = Array.from(
      new Set(
        topOrders
          .map((r) => String(r.data.customerDocId || "").trim())
          .filter(Boolean)
      )
    );
    const customerNameMap: Record<string, string> = {};
    await Promise.all(
      uniqueCustIds.map(async (cid) => {
        try {
          const cSnap = await adminDb.collection("customers").doc(cid).get();
          if (cSnap.exists) {
            customerNameMap[cid] = String(cSnap.data()?.name || "Customer");
          }
        } catch {}
      })
    );

    const allOrdersForMath: EasySplitOrderRecord[] = orderRows.map(({ docId, data }) => ({
      orderId: docId,
      customerDocId: String(data.customerDocId || ""),
      customerName: customerNameMap[String(data.customerDocId || "")] || "Subscriber",
      mode: String(data.mode || "due_only"),
      status: String(data.status || "PAID").toUpperCase(),
      grossAmount: Number(data.grossAmount ?? data.expectedAmount ?? 0),
      platformCommission: Number(data.platformCommission ?? 0),
      operatorShare: Number(
        data.operatorShare ??
          Math.max(
            0,
            Number(data.grossAmount ?? data.expectedAmount ?? 0) -
              Number(data.platformCommission ?? 0)
          )
      ),
      settlementId: data.settlementId ? String(data.settlementId) : null,
      settlementUtr: data.settlementUtr ? String(data.settlementUtr) : null,
      paidAtMs: toMs(data.paidAt),
      settledAtMs: toMs(data.settledAt),
      createdAtMs: toMs(data.createdAt) ?? 0,
    }));

    const summary = computeOperatorMoneySummary({
      orders: allOrdersForMath,
      settlements,
      liveVendorUnsettled,
    });

    return jsonCors(req, {
      onboarded: Boolean(vendorId),
      cashfreeVendorId: vendorId || null,
      vendorKycStatus,
      onlineCollectionEnabled: Boolean(tData.onlineCollectionEnabled),
      vendorBankMasked: String(tData.vendorBankMasked || ""),
      vendorIfsc: String(tData.vendorIfsc || ""),
      vendorAccountHolder: String(tData.vendorAccountHolder || ""),
      summary,
      lastSettlement: {
        status: tData.lastSettlementStatus ? String(tData.lastSettlementStatus) : null,
        utr: tData.lastSettlementUtr ? String(tData.lastSettlementUtr) : null,
        amount:
          typeof tData.lastSettlementAmount === "number"
            ? tData.lastSettlementAmount
            : null,
        settledAtMs: toMs(tData.lastSettlementAt),
        failureReason: tData.lastSettlementFailureReason
          ? String(tData.lastSettlementFailureReason)
          : null,
      },
      recentOrders: allOrdersForMath.slice(0, 30),
      settlements: settlements.slice(0, 25),
    });
  } catch (err: any) {
    console.error("GET /api/operator/settlements error:", err);
    return jsonCors(
      req,
      { error: err?.message || "Failed to load settlement summary." },
      500
    );
  }
}
