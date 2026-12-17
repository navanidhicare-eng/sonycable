import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';
import '../firebase_options.dart';
import '../models/models.dart';
import '../services/tenant_queries.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';

class MyCollectionsScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;
  final VoidCallback? onOpenDrawer;
  final int initialTabIndex;

  const MyCollectionsScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
    this.onOpenDrawer,
    this.initialTabIndex = 0,
  });

  @override
  State<MyCollectionsScreen> createState() => _MyCollectionsScreenState();
}

class _MyCollectionsScreenState extends State<MyCollectionsScreen> {
  DateTime _selectedMonth = DateTime(DateTime.now().year, DateTime.now().month);
  String _onlineViewMode = 'splits'; // 'splits' | 'payouts' | 'txns'

  bool _isLoadingSettlements = false;
  bool _isSyncingSettlements = false;
  String? _settlementError;
  Map<String, dynamic>? _settlementPayload;

  String get _apiBaseUrl {
    const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
    if (definedBaseUrl.isNotEmpty) return definedBaseUrl;
    return (DefaultFirebaseOptions.isStaging ||
            (kIsWeb && Uri.base.host == 'localhost'))
        ? 'http://localhost:9002'
        : WhatsAppService.publicBaseUrl;
  }

  @override
  void initState() {
    super.initState();
    _loadSettlements();
  }

  Future<void> _loadSettlements({bool sync = false}) async {
    if (!mounted) return;
    setState(() {
      if (sync) {
        _isSyncingSettlements = true;
      } else {
        _isLoadingSettlements = true;
      }
      _settlementError = null;
    });

    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      if (token == null || token.isEmpty) {
        if (mounted) {
          setState(() {
            _isLoadingSettlements = false;
            _isSyncingSettlements = false;
          });
        }
        return;
      }

      final uri = Uri.parse(
        '$_apiBaseUrl/api/operator/settlements${sync ? '?sync=true' : ''}',
      );
      final res = await http
          .get(uri, headers: {'Authorization': 'Bearer $token'})
          .timeout(const Duration(seconds: 20));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (!mounted) return;

      if (res.statusCode == 200) {
        setState(() {
          _settlementPayload = data;
          _isLoadingSettlements = false;
          _isSyncingSettlements = false;
        });
      } else {
        setState(() {
          _settlementError =
              (data['error'] ?? 'Could not load bank payout status.').toString();
          _isLoadingSettlements = false;
          _isSyncingSettlements = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _settlementError = 'Could not reach payout server.';
        _isLoadingSettlements = false;
        _isSyncingSettlements = false;
      });
    }
  }

  void _changeMonth(int deltaMonths) {
    setState(() {
      _selectedMonth = DateTime(_selectedMonth.year, _selectedMonth.month + deltaMonths);
    });
  }

  @override
  Widget build(BuildContext context) {
    final currency = NumberFormat('#,##,##0.##');

    return DefaultTabController(
      length: 2,
      initialIndex: widget.initialTabIndex.clamp(0, 1),
      child: Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          backgroundColor: Colors.white,
          elevation: 0,
          leading: widget.onOpenDrawer != null
              ? IconButton(
                  icon: const Icon(Icons.menu_rounded, color: AppColors.textPrimary),
                  onPressed: widget.onOpenDrawer,
                )
              : null,
          title: const Text(
            "My Collections & Payouts",
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
          ),
          bottom: const TabBar(
            labelColor: AppColors.primary,
            unselectedLabelColor: AppColors.textSecondary,
            indicatorColor: AppColors.primary,
            indicatorWeight: 3,
            labelStyle: TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
            tabs: [
              Tab(text: "Cash & Field"),
              Tab(text: "Online & Payouts"),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            _buildOperatorCollectionsTab(currency),
            _buildCashfreeOnlineTab(currency),
          ],
        ),
      ),
    );
  }

  Widget _buildOperatorCollectionsTab(NumberFormat currency) {
    return StreamBuilder<QuerySnapshot>(
      stream: FirebaseFirestore.instance
          .collection('payments')
          .where('collectedBy', isEqualTo: widget.operatorUid)
          .snapshots(),
      builder: (context, snapshot) {
        final allPayments = snapshot.hasData
            ? snapshot.data!.docs.map((d) => PaymentModel.fromFirestore(d)).toList()
            : <PaymentModel>[];

        allPayments.sort((a, b) => b.collectionDate.compareTo(a.collectionDate));

        final now = DateTime.now();
        final todayStart = DateTime(now.year, now.month, now.day);
        final todaysList = allPayments.where((p) => !p.collectionDate.isBefore(todayStart)).toList();
        final todaysTotal = todaysList.fold<double>(0.0, (sum, p) => sum + p.amount);
        final totalAllTime = allPayments.fold<double>(0.0, (sum, p) => sum + p.amount);

        return Column(
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(bottom: BorderSide(color: AppColors.border)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: _buildSummaryCard(
                      label: "Today's Total",
                      value: "₹${currency.format(todaysTotal.toInt())}",
                      subtitle: "${todaysList.length} transactions",
                      bgColor: AppColors.primaryBg,
                      borderColor: AppColors.primaryBorder,
                      textColor: AppColors.primaryDark,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _buildSummaryCard(
                      label: "Total All Time",
                      value: "₹${currency.format(totalAllTime.toInt())}",
                      subtitle: "${allPayments.length} transactions",
                      bgColor: AppColors.successBg,
                      borderColor: AppColors.successBorder,
                      textColor: AppColors.success,
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: _buildPaymentsList(
                allPayments,
                currency: currency,
                emptyText: "No collections recorded yet",
                isOnline: false,
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _buildCashfreeOnlineTab(NumberFormat currency) {
    return StreamBuilder<QuerySnapshot>(
      stream: TenantQueries.paymentsStream(),
      builder: (context, snapshot) {
        final allCashfree = snapshot.hasData
            ? snapshot.data!.docs
                .where((d) {
                  final cb = ((d.data() as Map<String, dynamic>)['collectedBy'] ?? '').toString();
                  return cb.startsWith('online_');
                })
                .map((d) => PaymentModel.fromFirestore(d))
                .toList()
            : <PaymentModel>[];

        allCashfree.sort((a, b) => b.collectionDate.compareTo(a.collectionDate));

        final now = DateTime.now();
        final todayStart = DateTime(now.year, now.month, now.day);
        final todaysList = allCashfree.where((p) => !p.collectionDate.isBefore(todayStart)).toList();
        final todaysTotal = todaysList.fold<double>(0.0, (sum, p) => sum + p.amount);

        final monthList = allCashfree.where((p) {
          return p.collectionDate.year == _selectedMonth.year &&
              p.collectionDate.month == _selectedMonth.month;
        }).toList();
        final monthTotal = monthList.fold<double>(0.0, (sum, p) => sum + p.amount);
        final allTimeTotal = allCashfree.fold<double>(0.0, (sum, p) => sum + p.amount);

        final monthLabel = DateFormat('MMM yyyy').format(_selectedMonth);
        final isCurrentMonth =
            _selectedMonth.year == now.year && _selectedMonth.month == now.month;

        final payload = _settlementPayload;
        final bool isOnboarded = payload?['onboarded'] == true;
        final Map<String, dynamic> summary =
            (payload?['summary'] as Map<String, dynamic>?) ?? {};
        final Map<String, dynamic> lastSettlement =
            (payload?['lastSettlement'] as Map<String, dynamic>?) ?? {};
        final List<dynamic> recentOrders =
            (payload?['recentOrders'] as List<dynamic>?) ?? const [];
        final List<dynamic> settlementBatches =
            (payload?['settlements'] as List<dynamic>?) ?? const [];

        return RefreshIndicator(
          onRefresh: () => _loadSettlements(sync: true),
          color: AppColors.primary,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
            children: [
              // 1. Bank Payouts & Settlement Clarity Card
              _buildSettlementClarityCard(
                currency: currency,
                isOnboarded: isOnboarded,
                summary: summary,
                lastSettlement: lastSettlement,
                payload: payload,
              ),
              const SizedBox(height: 14),

              // 2. View Switcher Pills (Order Splits | Bank Payouts | Monthly Txns)
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(
                  color: AppColors.surfaceSecondary,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  children: [
                    _buildOnlineSegmentPill('splits', 'Order Splits (${recentOrders.length})'),
                    _buildOnlineSegmentPill('payouts', 'Bank Payouts (${settlementBatches.length})'),
                    _buildOnlineSegmentPill('txns', 'Monthly'),
                  ],
                ),
              ),
              const SizedBox(height: 12),

              if (_onlineViewMode == 'splits')
                ..._buildOrderSplitCards(recentOrders, currency)
              else if (_onlineViewMode == 'payouts')
                ..._buildSettlementBatchCards(settlementBatches, currency)
              else ...[
                // Month Selector + Legacy & All-Time Online Totals
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      IconButton(
                        icon: const Icon(Icons.chevron_left_rounded, color: AppColors.textPrimary),
                        onPressed: () => _changeMonth(-1),
                        visualDensity: VisualDensity.compact,
                      ),
                      Row(
                        children: [
                          const Icon(Icons.calendar_month_rounded, size: 16, color: AppColors.primary),
                          const SizedBox(width: 6),
                          Text(
                            monthLabel,
                            style: const TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 13,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ],
                      ),
                      IconButton(
                        icon: Icon(
                          Icons.chevron_right_rounded,
                          color: isCurrentMonth ? AppColors.textMuted : AppColors.textPrimary,
                        ),
                        onPressed: isCurrentMonth ? null : () => _changeMonth(1),
                        visualDensity: VisualDensity.compact,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: _buildSummaryCard(
                        label: "Today's Online",
                        value: "₹${currency.format(todaysTotal)}",
                        subtitle: "${todaysList.length} txns today",
                        bgColor: const Color(0xFFEFF6FF),
                        borderColor: const Color(0xFFBFDBFE),
                        textColor: const Color(0xFF1D4ED8),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _buildSummaryCard(
                        label: "$monthLabel Total",
                        value: "₹${currency.format(monthTotal)}",
                        subtitle: "${monthList.length} txns this month",
                        bgColor: AppColors.primaryBg,
                        borderColor: AppColors.primaryBorder,
                        textColor: AppColors.primaryDark,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: AppColors.successBg,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.successBorder),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        "Total Online (All Time)",
                        style: TextStyle(
                          color: AppColors.success,
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      Text(
                        "₹${currency.format(allTimeTotal)} (${allCashfree.length} txns)",
                        style: const TextStyle(
                          color: AppColors.success,
                          fontSize: 14,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                if (monthList.isEmpty)
                  _buildEmptyNotice("No online payments in $monthLabel")
                else
                  ...monthList.map(
                    (payment) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: _buildPaymentTile(payment, currency: currency, isOnline: true),
                    ),
                  ),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _buildOnlineSegmentPill(String key, String label) {
    final active = _onlineViewMode == key;
    return Expanded(
      child: InkWell(
        onTap: () => setState(() => _onlineViewMode = key),
        borderRadius: BorderRadius.circular(9),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
          decoration: BoxDecoration(
            color: active ? Colors.white : Colors.transparent,
            borderRadius: BorderRadius.circular(9),
            boxShadow: active ? AppColors.cardShadow : null,
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: active ? FontWeight.w800 : FontWeight.w600,
              color: active ? AppColors.primaryDark : AppColors.textSecondary,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildSettlementClarityCard({
    required NumberFormat currency,
    required bool isOnboarded,
    required Map<String, dynamic> summary,
    required Map<String, dynamic> lastSettlement,
    required Map<String, dynamic>? payload,
  }) {
    final double settled = ((summary['settledAmount'] ?? 0) as num).toDouble();
    final double pending = ((summary['pendingSettlementAmount'] ?? 0) as num).toDouble();
    final double gross = ((summary['grossCollected'] ?? 0) as num).toDouble();
    final double fee = ((summary['platformCommissionTotal'] ?? 0) as num).toDouble();
    final double netShare = ((summary['netOperatorShareTotal'] ?? 0) as num).toDouble();
    final int settledCount = ((summary['settledOrdersCount'] ?? 0) as num).toInt();
    final int pendingCount = ((summary['pendingOrdersCount'] ?? 0) as num).toInt();
    final String balanceSource = (summary['balanceSource'] ?? 'ledger_computed').toString();
    final String bankMasked = (payload?['vendorBankMasked'] ?? '').toString();
    final String kycStatus = (payload?['vendorKycStatus'] ?? 'NOT_ONBOARDED').toString();
    final String? lastUtr = lastSettlement['utr']?.toString();
    final String? lastStatus = lastSettlement['status']?.toString();
    final String? failureReason = lastSettlement['failureReason']?.toString();

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
        boxShadow: AppColors.cardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xFFECFDF5),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.account_balance_rounded,
                  size: 18,
                  color: Color(0xFF047857),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      "Bank Settlement Overview",
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    Text(
                      isOnboarded
                          ? (bankMasked.isNotEmpty
                              ? "Payout A/c $bankMasked • $kycStatus"
                              : "Easy Split • $kycStatus")
                          : "Complete Bank KYC in Profile to enable payouts",
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              InkWell(
                onTap: _isSyncingSettlements ? null : () => _loadSettlements(sync: true),
                borderRadius: BorderRadius.circular(20),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: AppColors.primaryBg,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: AppColors.primaryBorder),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (_isSyncingSettlements || _isLoadingSettlements)
                        const SizedBox(
                          width: 12,
                          height: 12,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.primaryDark,
                          ),
                        )
                      else
                        const Icon(Icons.sync_rounded, size: 14, color: AppColors.primaryDark),
                      const SizedBox(width: 4),
                      const Text(
                        "Sync",
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: AppColors.primaryDark,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          if (_settlementError != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFFECACA)),
              ),
              child: Text(
                _settlementError!,
                style: const TextStyle(fontSize: 11.5, color: Color(0xFFB91C1C)),
              ),
            ),
          ],
          if ((lastStatus == 'FAILED' || lastStatus == 'REVERSED') &&
              failureReason != null &&
              failureReason.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFFECACA)),
              ),
              child: Text(
                "Last payout failed: $failureReason",
                style: const TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFFB91C1C),
                ),
              ),
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: _buildSummaryCard(
                  label: "Settled to Bank",
                  value: "₹${currency.format(settled)}",
                  subtitle: lastUtr != null && lastUtr.isNotEmpty
                      ? "UTR: $lastUtr"
                      : "$settledCount orders settled",
                  bgColor: const Color(0xFFECFDF5),
                  borderColor: const Color(0xFFA7F3D0),
                  textColor: const Color(0xFF065F46),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _buildSummaryCard(
                  label: "Pending Settlement",
                  value: "₹${currency.format(pending)}",
                  subtitle: balanceSource == 'cashfree_live'
                      ? "Live Cashfree balance ($pendingCount)"
                      : "$pendingCount awaiting T+1 payout",
                  bgColor: const Color(0xFFFFFBEB),
                  borderColor: const Color(0xFFFDE68A),
                  textColor: const Color(0xFF92400E),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: AppColors.surfaceSecondary,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                _buildBreakdownCol("Paid by Cust", "₹${currency.format(gross)}", AppColors.textPrimary),
                const Text("−", style: TextStyle(fontWeight: FontWeight.bold, color: AppColors.textMuted)),
                _buildBreakdownCol("Platform Fee", "₹${currency.format(fee)}", const Color(0xFF9A3412)),
                const Text("=", style: TextStyle(fontWeight: FontWeight.bold, color: AppColors.textMuted)),
                _buildBreakdownCol("Your Share", "₹${currency.format(netShare)}", const Color(0xFF065F46)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBreakdownCol(String label, String value, Color valueColor) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 10, color: AppColors.textSecondary, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: valueColor),
        ),
      ],
    );
  }

  List<Widget> _buildOrderSplitCards(List<dynamic> orders, NumberFormat currency) {
    if (_isLoadingSettlements && _settlementPayload == null) {
      return [
        const Padding(
          padding: EdgeInsets.all(24),
          child: Center(child: CircularProgressIndicator(color: AppColors.primary)),
        ),
      ];
    }
    if (orders.isEmpty) {
      return [_buildEmptyNotice("No Easy Split online orders recorded yet")];
    }

    return orders.map((raw) {
      final item = raw as Map<String, dynamic>;
      final status = (item['status'] ?? 'PAID').toString().toUpperCase();
      final isSettled = status == 'SETTLED';
      final gross = ((item['grossAmount'] ?? 0) as num).toDouble();
      final fee = ((item['platformCommission'] ?? 0) as num).toDouble();
      final share = ((item['operatorShare'] ?? 0) as num).toDouble();
      final custName = (item['customerName'] ?? 'Subscriber').toString();
      final utr = item['settlementUtr']?.toString();
      final tsMs = ((item['paidAtMs'] ?? item['createdAtMs'] ?? 0) as num).toInt();
      final timeStr = tsMs > 0
          ? DateFormat('dd MMM yyyy, hh:mm a').format(DateTime.fromMillisecondsSinceEpoch(tsMs))
          : 'Recent';

      return Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.border),
          boxShadow: AppColors.cardShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        custName,
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        timeStr,
                        style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  decoration: BoxDecoration(
                    color: isSettled ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(
                      color: isSettled ? const Color(0xFFA7F3D0) : const Color(0xFFFDE68A),
                    ),
                  ),
                  child: Text(
                    isSettled ? "Settled ✓" : "Pending Settlement",
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      color: isSettled ? const Color(0xFF065F46) : const Color(0xFF92400E),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  "Paid ₹${currency.format(gross)}  •  Fee ₹${currency.format(fee)}",
                  style: const TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                ),
                Text(
                  "Your Share: ₹${currency.format(share)}",
                  style: const TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w900,
                    color: Color(0xFF065F46),
                  ),
                ),
              ],
            ),
            if (utr != null && utr.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                "Bank UTR: $utr",
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primaryDark,
                ),
              ),
            ],
          ],
        ),
      );
    }).toList();
  }

  List<Widget> _buildSettlementBatchCards(List<dynamic> batches, NumberFormat currency) {
    if (batches.isEmpty) {
      return [
        _buildEmptyNotice(
          "No bank payout batches recorded yet. Tap Sync after T+1 settlement.",
        ),
      ];
    }

    return batches.map((raw) {
      final b = raw as Map<String, dynamic>;
      final status = (b['status'] ?? 'INITIATED').toString().toUpperCase();
      final isSuccess = status == 'SUCCESS';
      final isFailed = status == 'FAILED' || status == 'REVERSED';
      final amountSettled = ((b['amountSettled'] ?? b['settlementAmount'] ?? 0) as num).toDouble();
      final utr = b['utr']?.toString();
      final settledOn = b['settledOn']?.toString();
      final reason = b['reason']?.toString();

      return Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isFailed ? const Color(0xFFFECACA) : AppColors.border,
          ),
          boxShadow: AppColors.cardShadow,
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: isSuccess
                    ? const Color(0xFFECFDF5)
                    : (isFailed ? const Color(0xFFFEF2F2) : const Color(0xFFFFFBEB)),
                shape: BoxShape.circle,
              ),
              child: Icon(
                isSuccess
                    ? Icons.check_circle_outline_rounded
                    : (isFailed ? Icons.error_outline_rounded : Icons.schedule_rounded),
                color: isSuccess
                    ? const Color(0xFF047857)
                    : (isFailed ? const Color(0xFFB91C1C) : const Color(0xFFD97706)),
                size: 20,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    "Settlement #${b['settlementId'] ?? '-'}",
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 13.5,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    utr != null && utr.isNotEmpty
                        ? "UTR: $utr"
                        : (settledOn ?? status),
                    style: const TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                  ),
                  if (reason != null && reason.isNotEmpty)
                    Text(
                      reason,
                      style: const TextStyle(fontSize: 11, color: Color(0xFFB91C1C)),
                    ),
                ],
              ),
            ),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  "₹${currency.format(amountSettled)}",
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 15,
                    color: isFailed ? const Color(0xFFB91C1C) : const Color(0xFF065F46),
                  ),
                ),
                Text(
                  status,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: isSuccess
                        ? const Color(0xFF047857)
                        : (isFailed ? const Color(0xFFB91C1C) : const Color(0xFF92400E)),
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    }).toList();
  }

  Widget _buildEmptyNotice(String text) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 16),
      alignment: Alignment.center,
      child: Column(
        children: [
          const Icon(Icons.receipt_long_outlined, size: 44, color: AppColors.textMuted),
          const SizedBox(height: 10),
          Text(
            text,
            textAlign: TextAlign.center,
            style: const TextStyle(color: AppColors.textMuted, fontSize: 12.5),
          ),
        ],
      ),
    );
  }

  Widget _buildSummaryCard({
    required String label,
    required String value,
    required String subtitle,
    required Color bgColor,
    required Color borderColor,
    required Color textColor,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: borderColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(color: textColor, fontSize: 11, fontWeight: FontWeight.bold),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 4),
          Text(
            value,
            style: TextStyle(color: textColor, fontSize: 20, fontWeight: FontWeight.w900),
          ),
          Text(
            subtitle,
            style: TextStyle(color: textColor.withValues(alpha: 0.75), fontSize: 10),
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentsList(
    List<PaymentModel> payments, {
    required NumberFormat currency,
    required String emptyText,
    required bool isOnline,
  }) {
    if (payments.isEmpty) {
      return Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.receipt_long_outlined, size: 48, color: AppColors.textMuted),
            const SizedBox(height: 12),
            Text(emptyText, style: const TextStyle(color: AppColors.textMuted)),
          ],
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: payments.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, index) => _buildPaymentTile(
        payments[index],
        currency: currency,
        isOnline: isOnline,
      ),
    );
  }

  Widget _buildPaymentTile(
    PaymentModel payment, {
    required NumberFormat currency,
    required bool isOnline,
  }) {
    final timeStr = DateFormat('dd MMM yyyy, hh:mm a').format(payment.collectionDate);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: AppColors.cardShadow,
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: isOnline ? const Color(0xFFEFF6FF) : AppColors.primaryBg,
              shape: BoxShape.circle,
            ),
            child: Icon(
              isOnline ? Icons.account_balance_wallet_rounded : Icons.currency_rupee,
              color: isOnline ? const Color(0xFF1D4ED8) : AppColors.primary,
              size: 18,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  payment.customerName,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontWeight: FontWeight.bold,
                    fontSize: 14,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  "$timeStr • ${payment.method}",
                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
                ),
              ],
            ),
          ),
          Text(
            "₹${currency.format(payment.amount)}",
            style: const TextStyle(
              color: AppColors.success,
              fontWeight: FontWeight.w900,
              fontSize: 16,
            ),
          ),
        ],
      ),
    );
  }
}
