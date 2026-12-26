import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_operator_app/utils/nxt_renewal_helper.dart';

void main() {
  final now = DateTime(2026, 12, 26, 7, 0);

  test('returns recharge (NEW) when expiryDate is null', () {
    final res = NxtRenewalEligibility.evaluateDates(
      customerType: 'CABLE',
      stbId: '100539265055164',
      lastRechargeDate: null,
      expiryDate: null,
      now: now,
    );
    expect(res.action, NxtRenewalAction.recharge);
    expect(res.allowed, true);
    expect(res.nxtType, 'NEW');
    expect(res.label, 'Recharge');
  });

  test('returns recharge (NEW) when expired even if recharged < 15 days ago', () {
    final res = NxtRenewalEligibility.evaluateDates(
      customerType: 'CABLE',
      stbId: '100539265055164',
      lastRechargeDate: DateTime(2026, 12, 20),
      expiryDate: DateTime(2026, 12, 25),
      now: now,
    );
    expect(res.action, NxtRenewalAction.recharge);
    expect(res.allowed, true);
    expect(res.nxtType, 'NEW');
  });

  test('returns locked when active and recharged 15 days ago', () {
    final res = NxtRenewalEligibility.evaluateDates(
      customerType: 'CABLE',
      stbId: '100539265055164',
      lastRechargeDate: DateTime(2026, 12, 11, 23, 0),
      expiryDate: DateTime(2027, 1, 10),
      now: now,
    );
    expect(res.action, NxtRenewalAction.locked);
    expect(res.allowed, false);
    expect(res.daysRemaining, 1);
    expect(res.label, 'Renew in 1d');
  });

  test('returns renewal (RENEW) at exact 16-day boundary (14 Days Left)', () {
    final res = NxtRenewalEligibility.evaluateDates(
      customerType: 'CABLE',
      stbId: '100539265055164',
      lastRechargeDate: DateTime(2026, 12, 10, 22, 0),
      expiryDate: DateTime(2027, 1, 9),
      now: now,
    );
    expect(res.action, NxtRenewalAction.renewal);
    expect(res.allowed, true);
    expect(res.nxtType, 'RENEW');
    expect(res.label, 'Renewal');
  });

  test('does not lock DTH or empty STB customers', () {
    final res = NxtRenewalEligibility.evaluateDates(
      customerType: 'DTH',
      stbId: '100539265055164',
      lastRechargeDate: DateTime(2026, 12, 25),
      expiryDate: DateTime(2027, 1, 25),
      now: now,
    );
    expect(res.action, NxtRenewalAction.recharge);
    expect(res.allowed, true);
  });
}
