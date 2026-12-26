import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/tenant_queries.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
import '../utils/nxt_renewal_helper.dart';
import '../widgets/action_modals.dart';
import '../widgets/app_feedback.dart';
import '../widgets/skeleton_loader.dart';
import 'edit_customer_screen.dart';

class RemindersScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;
  final VoidCallback? onOpenDrawer;

  const RemindersScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
    this.onOpenDrawer,
  });

  @override
  State<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends State<RemindersScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 4, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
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
          "Recharge Reminders",
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
        ),
      ),
      body: StreamBuilder<QuerySnapshot>(
        stream: TenantQueries.customersStream(),
        builder: (context, custSnap) {
          return StreamBuilder<QuerySnapshot>(
            stream: TenantQueries.packagesStream(),
            builder: (context, pkgSnap) {
              if (custSnap.connectionState == ConnectionState.waiting && !custSnap.hasData) {
                return const SkeletonListPlaceholder(itemCount: 5, cardHeight: 108);
              }
              final allCustomers = custSnap.hasData
                  ? custSnap.data!.docs.map((d) => Customer.fromFirestore(d)).toList()
                  : <Customer>[];

              final packages = pkgSnap.hasData
                  ? pkgSnap.data!.docs.map((d) => CablePackage.fromFirestore(d)).toList()
                  : <CablePackage>[];

              final now = DateTime.now();

              // Categorize
              final expiredList = allCustomers.where((c) {
                if (c.expiryDate == null) return false;
                return c.expiryDate!.isBefore(now);
              }).toList();

              final in1DayList = allCustomers.where((c) {
                if (c.expiryDate == null) return false;
                final diff = c.expiryDate!.difference(now).inDays;
                return diff >= 0 && diff <= 1;
              }).toList();

              final in3DaysList = allCustomers.where((c) {
                if (c.expiryDate == null) return false;
                final diff = c.expiryDate!.difference(now).inDays;
                return diff > 1 && diff <= 3;
              }).toList();

              final in7DaysList = allCustomers.where((c) {
                if (c.expiryDate == null) return false;
                final diff = c.expiryDate!.difference(now).inDays;
                return diff > 3 && diff <= 7;
              }).toList();

              return Column(
                children: [
                  Container(
                    color: Colors.white,
                    child: TabBar(
                      controller: _tabController,
                      isScrollable: true,
                      tabAlignment: TabAlignment.start,
                      indicatorColor: AppColors.primary,
                      indicatorWeight: 2.5,
                      labelColor: AppColors.primaryDark,
                      unselectedLabelColor: AppColors.textSecondary,
                      labelStyle: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 11.5,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                      unselectedLabelStyle: const TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: 11.5,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                      tabs: [
                        Tab(text: "Expired (${expiredList.length})"),
                        Tab(text: "1D (${in1DayList.length})"),
                        Tab(text: "3D (${in3DaysList.length})"),
                        Tab(text: "7D (${in7DaysList.length})"),
                      ],
                    ),
                  ),
                  Expanded(
                    child: TabBarView(
                      controller: _tabController,
                      children: [
                        _buildCustomerReminderList(expiredList, allCustomers, packages, "Expired"),
                        _buildCustomerReminderList(in1DayList, allCustomers, packages, "Expires Today / Tomorrow"),
                        _buildCustomerReminderList(in3DaysList, allCustomers, packages, "Expires in 3 Days"),
                        _buildCustomerReminderList(in7DaysList, allCustomers, packages, "Expires in 7 Days"),
                      ],
                    ),
                  ),
                ],
              );
            },
          );
        },
      ),
    );
  }

  Widget _buildCustomerReminderList(
    List<Customer> list,
    List<Customer> allCustomers,
    List<CablePackage> packages,
    String categoryName,
  ) {
    if (list.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                padding: const EdgeInsets.all(14),
                decoration: const BoxDecoration(
                  color: AppColors.primaryBg,
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.verified_rounded, size: 36, color: AppColors.primary),
              ),
              const SizedBox(height: 12),
              Text(
                "All caught up!",
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontWeight: FontWeight.bold,
                  fontSize: 15,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                "No customers in '$categoryName'",
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5),
              ),
            ],
          ),
        ),
      );
    }

    final currency = NumberFormat('#,##,###');

    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 16),
      itemCount: list.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, index) {
        final cust = list[index];
        final expStr = cust.expiryDate != null ? DateFormat('dd MMM yy').format(cust.expiryDate!) : 'No date';
        final isExpired = cust.expiryDate != null && cust.expiryDate!.isBefore(DateTime.now());
        final hasDue = cust.balanceAmount > 0;

        return Container(
          padding: const EdgeInsets.fromLTRB(12, 11, 12, 10),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: isExpired ? AppColors.dangerBorder : AppColors.border,
            ),
            boxShadow: AppColors.cardShadow,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              InkWell(
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => EditCustomerScreen(customer: cust)),
                ),
                borderRadius: BorderRadius.circular(10),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 18,
                      backgroundColor: isExpired ? AppColors.dangerBg : AppColors.primaryBg,
                      child: Text(
                        cust.name.isNotEmpty ? cust.name[0].toUpperCase() : 'C',
                        style: TextStyle(
                          color: isExpired ? AppColors.danger : AppColors.primaryDark,
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            cust.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontWeight: FontWeight.bold,
                              fontSize: 14.5,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            [
                              "ID: ${cust.displayId}",
                              if (cust.area.isNotEmpty) cust.area,
                              if (cust.mobile.isNotEmpty) cust.mobile,
                            ].join(" • "),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.textSecondary,
                              fontSize: 11.5,
                              fontWeight: FontWeight.w500,
                              fontFeatures: [FontFeature.tabularFigures()],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        if (hasDue)
                          Text(
                            "Due ₹${currency.format(cust.balanceAmount.toInt())}",
                            style: const TextStyle(
                              color: AppColors.danger,
                              fontWeight: FontWeight.w900,
                              fontSize: 13.5,
                              fontFeatures: [FontFeature.tabularFigures()],
                            ),
                          ),
                        const SizedBox(height: 2),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            color: isExpired ? AppColors.dangerBg : AppColors.primaryBg,
                            border: Border.all(
                              color: isExpired ? AppColors.dangerBorder : AppColors.primaryBorder,
                            ),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            isExpired ? "EXPIRED" : expStr,
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: isExpired ? AppColors.danger : AppColors.primaryDark,
                              fontFeatures: const [FontFeature.tabularFigures()],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 9),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                decoration: BoxDecoration(
                  color: AppColors.surfaceSecondary,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        "Exp: $expStr",
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: isExpired ? AppColors.danger : AppColors.textSecondary,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                    // 1-Tap Call
                    InkWell(
                      onTap: () => WhatsAppService.makeCall(cust.mobile),
                      borderRadius: BorderRadius.circular(18),
                      child: Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          color: Colors.white,
                          shape: BoxShape.circle,
                          border: Border.all(color: AppColors.border),
                        ),
                        child: const Icon(Icons.call_outlined, size: 17, color: AppColors.textPrimary),
                      ),
                    ),
                    const SizedBox(width: 6),
                    // 1-Tap WhatsApp
                    InkWell(
                      onTap: () {
                        final msg = WhatsAppService.getReminderMessage(
                          customerName: cust.name,
                          customerId: cust.displayId,
                          customerDocId: cust.id,
                          expiryDate: cust.expiryDate,
                          balanceAmount: cust.balanceAmount,
                        );
                        WhatsAppService.sendWhatsApp(mobile: cust.mobile, message: msg);
                      },
                      borderRadius: BorderRadius.circular(18),
                      child: Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDF4),
                          shape: BoxShape.circle,
                          border: Border.all(color: const Color(0xFFBBF7D0)),
                        ),
                        child: const Icon(Icons.chat_bubble_rounded, size: 16, color: Color(0xFF16A34A)),
                      ),
                    ),
                    const SizedBox(width: 7),
                    // 1-Tap Recharge / Renewal (far right)
                    Builder(builder: (_) {
                      final renewal = NxtRenewalEligibility.evaluateCustomer(cust);
                      final isLocked = renewal.action == NxtRenewalAction.locked;
                      return InkWell(
                        onTap: () {
                          if (isLocked) {
                            AppFeedback.info(
                              context,
                              "NXT allows Renewal 15 days after recharge (${renewal.daysRemaining} day(s) left).",
                            );
                            return;
                          }
                          ActionModals.showRechargeModal(
                            context,
                            allCustomers: allCustomers,
                            packages: packages,
                            operatorName: widget.operatorName,
                            operatorUid: widget.operatorUid,
                            preSelectedCustomer: cust,
                          );
                        },
                        borderRadius: BorderRadius.circular(8),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
                          decoration: BoxDecoration(
                            color: isLocked ? const Color(0xFFF1F5F9) : AppColors.primary,
                            borderRadius: BorderRadius.circular(8),
                            border: isLocked
                                ? Border.all(color: const Color(0xFFCBD5E1))
                                : null,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                isLocked ? Icons.lock_clock_rounded : Icons.bolt_rounded,
                                size: 14,
                                color: isLocked ? const Color(0xFF64748B) : Colors.white,
                              ),
                              const SizedBox(width: 3),
                              Text(
                                renewal.label,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                  color: isLocked ? const Color(0xFF64748B) : Colors.white,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
