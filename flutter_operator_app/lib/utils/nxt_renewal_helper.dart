import '../models/customer.dart';

enum NxtRenewalAction { recharge, renewal, locked }

class NxtRenewalEligibility {
  final NxtRenewalAction action;
  final bool allowed;
  final String nxtType; // 'NEW' or 'RENEW'
  final String label;
  final int daysRemaining;
  final int? daysSinceRecharge;

  const NxtRenewalEligibility({
    required this.action,
    required this.allowed,
    required this.nxtType,
    required this.label,
    required this.daysRemaining,
    this.daysSinceRecharge,
  });

  static DateTime _dateOnly(DateTime dt) => DateTime(dt.year, dt.month, dt.day);

  static NxtRenewalEligibility evaluateCustomer(
    Customer customer, {
    DateTime? now,
  }) {
    return evaluateDates(
      customerType: customer.customerType,
      stbId: customer.stbId,
      lastRechargeDate: customer.lastRechargeDate,
      expiryDate: customer.expiryDate,
      now: now,
    );
  }

  static NxtRenewalEligibility evaluateDates({
    required String? customerType,
    required String? stbId,
    DateTime? lastRechargeDate,
    DateTime? expiryDate,
    DateTime? now,
  }) {
    final cType = (customerType ?? 'CABLE').trim().toUpperCase();
    final stb = (stbId ?? '').trim();
    final today = _dateOnly(now ?? DateTime.now());

    final int? daysSince = lastRechargeDate != null
        ? today.difference(_dateOnly(lastRechargeDate)).inDays.clamp(0, 99999)
        : null;

    final isNxtBox = cType != 'DTH' && stb.isNotEmpty;
    if (!isNxtBox) {
      return NxtRenewalEligibility(
        action: NxtRenewalAction.recharge,
        allowed: true,
        nxtType: 'NEW',
        label: 'Recharge',
        daysRemaining: 0,
        daysSinceRecharge: daysSince,
      );
    }

    final isExpired =
        expiryDate == null || _dateOnly(expiryDate).isBefore(today);
    if (isExpired) {
      return NxtRenewalEligibility(
        action: NxtRenewalAction.recharge,
        allowed: true,
        nxtType: 'NEW',
        label: 'Recharge',
        daysRemaining: 0,
        daysSinceRecharge: daysSince,
      );
    }

    if (daysSince != null && daysSince < 16) {
      final rem = 16 - daysSince;
      return NxtRenewalEligibility(
        action: NxtRenewalAction.locked,
        allowed: false,
        nxtType: 'RENEW',
        label: 'Renew in ${rem}d',
        daysRemaining: rem,
        daysSinceRecharge: daysSince,
      );
    }

    return NxtRenewalEligibility(
      action: NxtRenewalAction.renewal,
      allowed: true,
      nxtType: 'RENEW',
      label: 'Renewal',
      daysRemaining: 0,
      daysSinceRecharge: daysSince,
    );
  }
}
