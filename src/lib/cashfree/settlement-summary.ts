export interface EasySplitOrderRecord {
  orderId: string;
  customerDocId: string;
  customerName?: string;
  mode?: string;
  status: string;
  grossAmount: number;
  platformCommission: number;
  operatorShare: number;
  settlementId?: string | null;
  settlementUtr?: string | null;
  paidAtMs?: number | null;
  settledAtMs?: number | null;
  createdAtMs?: number;
}

export interface VendorSettlementBatch {
  id: string;
  settlementId: string;
  utr: string | null;
  status: string;
  settlementAmount: number;
  amountSettled: number;
  serviceCharge: number;
  serviceTax: number;
  reason?: string | null;
  settledOn?: string | null;
  createdAtMs?: number;
}

export interface OperatorMoneySummary {
  grossCollected: number;
  platformCommissionTotal: number;
  netOperatorShareTotal: number;
  settledAmount: number;
  pendingSettlementAmount: number;
  totalOrdersCount: number;
  settledOrdersCount: number;
  pendingOrdersCount: number;
  balanceSource: "cashfree_live" | "ledger_computed";
  settledBatchesTotal: number;
}

export interface CashfreeOrderSettlementInfo {
  settled: boolean;
  status: string;
  settlementId: string | null;
  utr: string | null;
  settledAmount: number | null;
}

export function roundRupees(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Extracts vendor-level settlement status, UTR, and settlement ID from Cashfree's
 * `GET /easy-split/orders/{order_id}` response.
 */
export function extractCashfreeOrderSettlementInfo(
  raw: Record<string, any> | null | undefined,
  vendorId?: string
): CashfreeOrderSettlementInfo {
  if (!raw || typeof raw !== "object") {
    return {
      settled: false,
      status: "PENDING",
      settlementId: null,
      utr: null,
      settledAmount: null,
    };
  }

  const vendorList = Array.isArray(raw.vendors)
    ? raw.vendors
    : Array.isArray(raw.vendor_splits)
      ? raw.vendor_splits
      : [];
  const matchedSplit =
    vendorList.find(
      (v: any) =>
        vendorId &&
        String(v?.vendor_id || v?.merchant_vendor_id || "").trim() === vendorId.trim()
    ) || vendorList[0];

  const splitStatus = String(
    matchedSplit?.status ||
      matchedSplit?.settlement_status ||
      raw?.settlement_details?.status ||
      "PENDING"
  )
    .trim()
    .toUpperCase();

  const settlementIdRaw =
    matchedSplit?.settlement_id ??
    matchedSplit?.vendor_settlement_id ??
    raw?.settlement_details?.cf_settlement_id ??
    raw?.settlement_details?.settlement_id ??
    null;

  const hasVendorSettlementId =
    settlementIdRaw !== null &&
    settlementIdRaw !== undefined &&
    String(settlementIdRaw).trim() !== "" &&
    String(settlementIdRaw).trim().toLowerCase() !== "null";

  const vendorUtrRaw =
    matchedSplit?.vendor_settlement_utr ??
    matchedSplit?.transfer_utr ??
    matchedSplit?.utr ??
    raw?.settlement_details?.transfer_utr ??
    raw?.settlement_details?.utr ??
    null;

  const settled =
    hasVendorSettlementId ||
    splitStatus === "SUCCESS" ||
    splitStatus === "SETTLED" ||
    splitStatus === "COMPLETED" ||
    splitStatus === "PROCESSED" ||
    splitStatus === "TRANSFER_PROCESSED" ||
    matchedSplit?.settled === true ||
    raw?.settlement_details?.settled === true ||
    Boolean(vendorUtrRaw && String(vendorUtrRaw).trim());

  const utrRaw =
    vendorUtrRaw ?? (settled ? raw?.settlement?.transfer_utr ?? null : null);

  const amountRaw =
    matchedSplit?.settlement_amount ??
    matchedSplit?.vendor_split_amount ??
    matchedSplit?.split_amount ??
    raw?.payment_details?.settlement_amount ??
    null;

  return {
    settled,
    status: settled ? "SETTLED" : splitStatus || "PENDING",
    settlementId: hasVendorSettlementId ? String(settlementIdRaw).trim() : null,
    utr: utrRaw ? String(utrRaw).trim() || null : null,
    settledAmount:
      amountRaw !== null && amountRaw !== undefined && Number.isFinite(Number(amountRaw))
        ? roundRupees(Number(amountRaw))
        : null,
  };
}

/**
 * Computes consistent Gross, Commission, Net Share, Settled, and Pending amounts
 * for an Easy Split operator without drifting between Cashfree live balance and ledger totals.
 */
export function computeOperatorMoneySummary(params: {
  orders: EasySplitOrderRecord[];
  settlements: VendorSettlementBatch[];
  liveVendorUnsettled: number | null;
}): OperatorMoneySummary {
  const { orders, settlements, liveVendorUnsettled } = params;

  const paidOrSettled = orders.filter((o) => {
    const s = String(o.status || "").toUpperCase();
    return s === "PAID" || s === "SETTLED";
  });

  let grossCollected = 0;
  let platformCommissionTotal = 0;
  let netOperatorShareTotal = 0;
  let settledLedgerSum = 0;
  let pendingLedgerSum = 0;
  let settledOrdersCount = 0;
  let pendingOrdersCount = 0;

  for (const order of paidOrSettled) {
    const gross = Number(order.grossAmount || 0);
    const fee = Number(order.platformCommission || 0);
    const share = Number(order.operatorShare ?? Math.max(0, gross - fee));

    grossCollected += gross;
    platformCommissionTotal += fee;
    netOperatorShareTotal += share;

    if (String(order.status || "").toUpperCase() === "SETTLED") {
      settledLedgerSum += share;
      settledOrdersCount += 1;
    } else {
      pendingLedgerSum += share;
      pendingOrdersCount += 1;
    }
  }

  grossCollected = roundRupees(grossCollected);
  platformCommissionTotal = roundRupees(platformCommissionTotal);
  netOperatorShareTotal = roundRupees(netOperatorShareTotal);
  settledLedgerSum = roundRupees(settledLedgerSum);
  pendingLedgerSum = roundRupees(pendingLedgerSum);

  const settledBatchesTotal = roundRupees(
    settlements
      .filter((s) => String(s.status || "").toUpperCase() === "SUCCESS")
      .reduce((acc, s) => acc + Number(s.amountSettled || s.settlementAmount || 0), 0)
  );

  const hasLiveBalance =
    liveVendorUnsettled !== null &&
    liveVendorUnsettled !== undefined &&
    Number.isFinite(liveVendorUnsettled) &&
    liveVendorUnsettled >= 0;

  const pendingSettlementAmount = hasLiveBalance
    ? roundRupees(liveVendorUnsettled!)
    : pendingLedgerSum;

  let settledAmount: number;
  if (hasLiveBalance) {
    settledAmount = Math.max(
      0,
      roundRupees(netOperatorShareTotal - pendingSettlementAmount)
    );
  } else {
    settledAmount = settledLedgerSum > 0 ? settledLedgerSum : settledBatchesTotal;
  }

  return {
    grossCollected,
    platformCommissionTotal,
    netOperatorShareTotal,
    settledAmount,
    pendingSettlementAmount,
    totalOrdersCount: paidOrSettled.length,
    settledOrdersCount,
    pendingOrdersCount,
    balanceSource: hasLiveBalance ? "cashfree_live" : "ledger_computed",
    settledBatchesTotal,
  };
}
