import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../models/models.dart';
import '../services/tenant_queries.dart';
import '../theme/app_theme.dart';

class MyCollectionsScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;
  final VoidCallback? onOpenDrawer;

  const MyCollectionsScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
    this.onOpenDrawer,
  });

  @override
  State<MyCollectionsScreen> createState() => _MyCollectionsScreenState();
}

class _MyCollectionsScreenState extends State<MyCollectionsScreen> {
  DateTime _selectedMonth = DateTime(DateTime.now().year, DateTime.now().month);

  void _changeMonth(int deltaMonths) {
    setState(() {
      _selectedMonth = DateTime(_selectedMonth.year, _selectedMonth.month + deltaMonths);
    });
  }

  @override
  Widget build(BuildContext context) {
    final currency = NumberFormat('#,##,###');

    return DefaultTabController(
      length: 2,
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
            "My Collections History",
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
          ),
          bottom: const TabBar(
            labelColor: AppColors.primary,
            unselectedLabelColor: AppColors.textSecondary,
            indicatorColor: AppColors.primary,
            indicatorWeight: 3,
            labelStyle: TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
            tabs: [
              Tab(text: "My Collections"),
              Tab(text: "Online Payments"),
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

        return Column(
          children: [
            Container(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(bottom: BorderSide(color: AppColors.border)),
              ),
              child: Column(
                children: [
                  // Month Selector Bar
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceSecondary,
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

                  // Daily + Monthly Cards
                  Row(
                    children: [
                      Expanded(
                        child: _buildSummaryCard(
                          label: "Today's Cashfree",
                          value: "₹${currency.format(todaysTotal.toInt())}",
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
                          value: "₹${currency.format(monthTotal.toInt())}",
                          subtitle: "${monthList.length} txns this month",
                          bgColor: AppColors.primaryBg,
                          borderColor: AppColors.primaryBorder,
                          textColor: AppColors.primaryDark,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),

                  // All Time Cashfree Banner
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
                          "Total Cashfree (All Time)",
                          style: TextStyle(
                            color: AppColors.success,
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          "₹${currency.format(allTimeTotal.toInt())} (${allCashfree.length} txns)",
                          style: const TextStyle(
                            color: AppColors.success,
                            fontSize: 14,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: _buildPaymentsList(
                monthList,
                currency: currency,
                emptyText: "No Cashfree online payments in $monthLabel",
                isOnline: true,
              ),
            ),
          ],
        );
      },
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
      itemBuilder: (context, index) {
        final payment = payments[index];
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
                "₹${currency.format(payment.amount.toInt())}",
                style: const TextStyle(
                  color: AppColors.success,
                  fontWeight: FontWeight.w900,
                  fontSize: 16,
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
