import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/tenant_queries.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
import '../utils/nxt_renewal_helper.dart';
import '../widgets/action_modals.dart';
import '../widgets/app_feedback.dart';
import '../widgets/optical_power_modal.dart';
import '../widgets/primary_add_button.dart';
import '../widgets/skeleton_loader.dart';
import 'customer_details_screen.dart';
import 'add_customer_screen.dart';

class CustomersScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;
  final String? adminId;
  final VoidCallback? onOpenDrawer;

  const CustomersScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
    this.adminId,
    this.onOpenDrawer,
  });

  @override
  State<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends State<CustomersScreen> {
  String _searchQuery = "";
  bool _onlyWithDue = false;
  String _typeFilter = "ALL"; // "ALL", "CABLE", "DTH"

  bool _isDth(Customer c) => c.isDthCustomer;

  bool _isCable(Customer c) => !c.isDthCustomer;

  Widget _buildSegmentItem(String type, String label, int count, {IconData? icon}) {
    final isSelected = _typeFilter == type;
    final activeColor = type == "DTH" ? Colors.deepOrange : AppColors.primary;
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(9),
        onTap: () => setState(() => _typeFilter = type),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: isSelected ? activeColor : Colors.transparent,
            borderRadius: BorderRadius.circular(9),
            boxShadow: isSelected
                ? [
                    BoxShadow(
                      color: activeColor.withValues(alpha: 0.25),
                      blurRadius: 4,
                      offset: const Offset(0, 1),
                    ),
                  ]
                : null,
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(
                  icon,
                  size: 13,
                  color: isSelected ? Colors.white : AppColors.textSecondary,
                ),
                const SizedBox(width: 4),
              ],
              Flexible(
                child: Text(
                  "$label ($count)",
                  overflow: TextOverflow.ellipsis,
                  maxLines: 1,
                  style: TextStyle(
                    color: isSelected ? Colors.white : AppColors.textSecondary,
                    fontSize: 11.5,
                    fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _navigateToAddCustomer() async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => AddCustomerScreen(
          operatorName: widget.operatorName,
          operatorUid: widget.operatorUid,
          adminId: widget.adminId,
        ),
      ),
    );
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
          "Customers Directory",
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
        ),
        actions: [
          PrimaryAddButton(
            label: "Add Customer",
            icon: Icons.person_add_alt_1_rounded,
            onTap: _navigateToAddCustomer,
          ),
        ],
      ),
      body: StreamBuilder<DocumentSnapshot>(
        stream: TenantQueries.resolveAdminId(widget.adminId).isNotEmpty
            ? FirebaseFirestore.instance
                .collection('tenants')
                .doc(TenantQueries.resolveAdminId(widget.adminId))
                .snapshots()
            : const Stream.empty(),
        builder: (context, tenantSnap) {
          final tData = (tenantSnap.hasData && tenantSnap.data!.exists)
              ? tenantSnap.data!.data() as Map<String, dynamic>?
              : null;
          final hasVendor =
              (tData?['cashfreeVendorId'] ?? '').toString().trim().isNotEmpty;
          final bool isPayLinkReady = tData != null && hasVendor
              ? WhatsAppService.isBankPayoutReady(tData)
              : WhatsAppService.hasPaymentGateway;
          if (tData != null && hasVendor) {
            WhatsAppService.hasPaymentGateway = isPayLinkReady;
          }

          return StreamBuilder<QuerySnapshot>(
            stream: TenantQueries.customersStream(),
            builder: (context, custSnap) {
              return StreamBuilder<QuerySnapshot>(
                stream: TenantQueries.packagesStream(),
                builder: (context, pkgSnap) {
              if (custSnap.connectionState == ConnectionState.waiting && !custSnap.hasData) {
                return const SkeletonListPlaceholder(itemCount: 6, cardHeight: 108);
              }
              final allCustomers = custSnap.hasData
                  ? custSnap.data!.docs.map((d) => Customer.fromFirestore(d)).toList()
                  : <Customer>[];

              final packages = pkgSnap.hasData
                  ? pkgSnap.data!.docs.map((d) => CablePackage.fromFirestore(d)).toList()
                  : <CablePackage>[];

              final int cableCount = allCustomers.where(_isCable).length;
              final int dthCount = allCustomers.where(_isDth).length;

              var baseList = allCustomers;
              if (_typeFilter == "CABLE") {
                baseList = baseList.where(_isCable).toList();
              } else if (_typeFilter == "DTH") {
                baseList = baseList.where(_isDth).toList();
              }

              if (_onlyWithDue) {
                baseList = baseList.where((c) => c.balanceAmount > 0).toList();
              }

              final filtered = _searchQuery.trim().isEmpty
                  ? (List<Customer>.from(baseList)
                    ..sort((a, b) => a.name.trim().toLowerCase().compareTo(b.name.trim().toLowerCase())))
                  : CustomerSearchHelper.filterAndRank(baseList, _searchQuery);

              return Column(
                children: [
                  // Search & Filter Header
                  Container(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                    decoration: const BoxDecoration(
                      color: Colors.white,
                      border: Border(bottom: BorderSide(color: AppColors.border)),
                    ),
                    child: Column(
                      children: [
                        TextField(
                          style: const TextStyle(color: AppColors.textPrimary),
                          decoration: InputDecoration(
                            hintText: "Search Name, STB ID, Mobile, Area...",
                            hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                            prefixIcon: const Icon(Icons.search, color: AppColors.textMuted, size: 20),
                            suffixIcon: _searchQuery.isNotEmpty
                                ? IconButton(
                                    icon: const Icon(Icons.clear, color: AppColors.textMuted, size: 18),
                                    onPressed: () => setState(() => _searchQuery = ""),
                                  )
                                : null,
                            filled: true,
                            fillColor: AppColors.inputBg,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(14),
                              borderSide: const BorderSide(color: AppColors.border),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(14),
                              borderSide: const BorderSide(color: AppColors.border),
                            ),
                          ),
                          onChanged: (val) => setState(() => _searchQuery = val),
                        ),
                        const SizedBox(height: 10),
                        // Row 1: Segmented Control for Customer Type (Full width)
                        Container(
                          height: 38,
                          padding: const EdgeInsets.all(3),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceSecondary,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Row(
                            children: [
                              _buildSegmentItem("ALL", "All", allCustomers.length),
                              _buildSegmentItem("CABLE", "Cable TV", cableCount, icon: Icons.tv_rounded),
                              _buildSegmentItem("DTH", "Dish TV", dthCount, icon: Icons.satellite_alt_rounded),
                            ],
                          ),
                        ),
                        const SizedBox(height: 8),
                        // Row 2: Only With Due filter chip on left, Count & sorting on right
                        Row(
                          children: [
                            FilterChip(
                              label: const Text("Only With Due"),
                              selected: _onlyWithDue,
                              selectedColor: AppColors.danger,
                              backgroundColor: AppColors.surfaceSecondary,
                              checkmarkColor: Colors.white,
                              labelStyle: TextStyle(
                                color: _onlyWithDue ? Colors.white : AppColors.textSecondary,
                                fontSize: 11.5,
                                fontWeight: FontWeight.bold,
                              ),
                              padding: const EdgeInsets.symmetric(horizontal: 4),
                              materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              visualDensity: VisualDensity.compact,
                              onSelected: (val) => setState(() => _onlyWithDue = val),
                            ),
                            const Spacer(),
                            Text(
                              "A to Z • ${filtered.length} Customers",
                              style: const TextStyle(
                                color: AppColors.textMuted,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),

                  // Customer List
                  Expanded(
                    child: filtered.isEmpty
                        ? Center(
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                const Icon(Icons.person_search_outlined, size: 48, color: AppColors.textMuted),
                                const SizedBox(height: 12),
                                const Text(
                                  "No customers found",
                                  style: TextStyle(color: AppColors.textMuted),
                                ),
                              ],
                            ),
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.fromLTRB(14, 12, 14, 16),
                            itemCount: filtered.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 10),
                            itemBuilder: (context, index) {
                              final cust = filtered[index];
                              return _buildCustomerCard(
                                context,
                                cust: cust,
                                allCustomers: allCustomers,
                                packages: packages,
                                isPayLinkReady: isPayLinkReady,
                              );
                            },
                          ),
                  ),
                ],
              );
            },
          );
        },
      );
        },
      ),
    );
  }

  Widget _buildCustomerCard(
    BuildContext context, {
    required Customer cust,
    required List<Customer> allCustomers,
    required List<CablePackage> packages,
    required bool isPayLinkReady,
  }) {
    final currency = NumberFormat('#,##,###');
    final hasRecharge = cust.expiryDate != null;
    final expStr = hasRecharge ? DateFormat('dd MMM yy').format(cust.expiryDate!) : 'No recharge';
    final isExpired = hasRecharge && cust.expiryDate!.isBefore(DateTime.now());
    final hasDue = cust.balanceAmount > 0;
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: hasDue ? const Color(0xFFFECDD3) : AppColors.border,
        ),
        boxShadow: AppColors.cardShadow,
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => CustomerDetailsScreen(
                customer: cust,
                operatorName: widget.operatorName,
                operatorUid: widget.operatorUid,
                allCustomers: allCustomers,
                packages: packages,
              ),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 11, 12, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Top Row: Avatar, Name + Inline Meta, Due Balance
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    CircleAvatar(
                      radius: 18,
                      backgroundColor: hasDue ? const Color(0xFFFEF2F2) : const Color(0xFFF0FDF4),
                      child: Text(
                        cust.name.isNotEmpty ? cust.name[0].toUpperCase() : 'C',
                        style: TextStyle(
                          color: hasDue ? AppColors.danger : const Color(0xFF16A34A),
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
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  cust.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontWeight: FontWeight.bold,
                                    fontSize: 14.5,
                                  ),
                                ),
                              ),
                              if (_isDth(cust)) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                  decoration: BoxDecoration(
                                    color: Colors.deepOrange.withOpacity(0.12),
                                    borderRadius: BorderRadius.circular(4),
                                    border: Border.all(color: Colors.deepOrange.withOpacity(0.3), width: 0.5),
                                  ),
                                  child: const Text(
                                    "DTH",
                                    style: TextStyle(
                                      color: Colors.deepOrange,
                                      fontSize: 9,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ],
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
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          "₹${currency.format(cust.balanceAmount.toInt())}",
                          style: TextStyle(
                            color: hasDue ? AppColors.danger : AppColors.success,
                            fontWeight: FontWeight.w900,
                            fontSize: 16.5,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                        const SizedBox(height: 2),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                          decoration: BoxDecoration(
                            color: hasDue ? const Color(0xFFFEF2F2) : const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(5),
                            border: Border.all(
                              color: hasDue ? const Color(0xFFFECACA) : const Color(0xFFBBF7D0),
                            ),
                          ),
                          child: Text(
                            hasDue ? "Due" : "No Due",
                            style: TextStyle(
                              color: hasDue ? AppColors.danger : AppColors.success,
                              fontSize: 9.5,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 9),

                // Compact Single-Row Status & 1-Tap Field Action Bar
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceSecondary,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            Icon(
                              !hasRecharge
                                  ? Icons.hourglass_empty_rounded
                                  : (isExpired ? Icons.cancel_outlined : Icons.check_circle_outline),
                              size: 13,
                              color: !hasRecharge
                                  ? const Color(0xFF64748B)
                                  : (isExpired ? AppColors.danger : AppColors.success),
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                expStr,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: !hasRecharge
                                      ? const Color(0xFF475569)
                                      : (isExpired ? AppColors.danger : AppColors.textSecondary),
                                  fontWeight: (isExpired || !hasRecharge) ? FontWeight.bold : FontWeight.w600,
                                ),
                              ),
                            ),
                            const SizedBox(width: 5),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                              decoration: BoxDecoration(
                                color: !hasRecharge
                                    ? const Color(0xFFE2E8F0)
                                    : (isExpired ? const Color(0xFFFEE2E2) : const Color(0xFFDCFCE7)),
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(
                                !hasRecharge ? "NEW" : (isExpired ? "EXPIRED" : "ACTIVE"),
                                style: TextStyle(
                                  fontSize: 8.5,
                                  fontWeight: FontWeight.w900,
                                  color: !hasRecharge
                                      ? const Color(0xFF334155)
                                      : (isExpired ? AppColors.danger : const Color(0xFF16A34A)),
                                ),
                              ),
                            ),
                            const SizedBox(width: 4),
                            InkWell(
                              onTap: () {
                                OpticalPowerModal.show(
                                  context,
                                  customer: cust,
                                  operatorName: widget.operatorName,
                                );
                              },
                              borderRadius: BorderRadius.circular(4),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                                decoration: BoxDecoration(
                                  color: cust.opticalPower != null
                                      ? OpticalPowerConfig.getStatusBgColor(cust.opticalPower!)
                                      : Colors.white,
                                  borderRadius: BorderRadius.circular(4),
                                  border: Border.all(
                                    color: cust.opticalPower != null
                                        ? OpticalPowerConfig.getStatusBorderColor(cust.opticalPower!)
                                        : const Color(0xFFCBD5E1),
                                  ),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      Icons.settings_input_antenna_rounded,
                                      size: 10,
                                      color: cust.opticalPower != null
                                          ? OpticalPowerConfig.getStatusColor(cust.opticalPower!)
                                          : const Color(0xFF475569),
                                    ),
                                    if (cust.opticalPower != null) ...[
                                      const SizedBox(width: 2),
                                      Text(
                                        cust.opticalPower!.toStringAsFixed(1),
                                        style: TextStyle(
                                          fontSize: 9,
                                          fontWeight: FontWeight.bold,
                                          color: OpticalPowerConfig.getStatusColor(cust.opticalPower!),
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      // 1-Tap Quick Call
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
                      if (isPayLinkReady) ...[
                        const SizedBox(width: 6),
                        // 1-Tap Share Payment Link (visible only when Bank KYC is ACTIVE)
                        InkWell(
                          onTap: () => _showSharePayLinkSheet(context, cust),
                          borderRadius: BorderRadius.circular(18),
                          child: Container(
                            width: 34,
                            height: 34,
                            decoration: BoxDecoration(
                              color: const Color(0xFFEFF6FF),
                              shape: BoxShape.circle,
                              border: Border.all(color: const Color(0xFFBFDBFE)),
                            ),
                            child: const Icon(
                              Icons.share_rounded,
                              size: 16,
                              color: Color(0xFF1D4ED8),
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(width: 7),
                      // 1-Tap Collect or Recharge / Renewal (aligned at far right)
                      Builder(builder: (_) {
                        final renewal = NxtRenewalEligibility.evaluateCustomer(cust);
                        final isLocked = !hasDue && renewal.action == NxtRenewalAction.locked;
                        final btnLabel = hasDue ? "Collect" : renewal.label;
                        final btnIcon = hasDue
                            ? Icons.currency_rupee_rounded
                            : (isLocked ? Icons.lock_clock_rounded : Icons.bolt_rounded);

                        return InkWell(
                          onTap: () {
                            if (hasDue) {
                              ActionModals.showCollectModal(
                                context,
                                allCustomers: allCustomers,
                                operatorName: widget.operatorName,
                                operatorUid: widget.operatorUid,
                                preSelectedCustomer: cust,
                              );
                            } else if (isLocked) {
                              AppFeedback.info(
                                context,
                                "NXT allows Renewal 15 days after recharge (${renewal.daysRemaining} day(s) left).",
                              );
                            } else {
                              ActionModals.showRechargeModal(
                                context,
                                allCustomers: allCustomers,
                                packages: packages,
                                operatorName: widget.operatorName,
                                operatorUid: widget.operatorUid,
                                preSelectedCustomer: cust,
                              );
                            }
                          },
                          borderRadius: BorderRadius.circular(8),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
                            decoration: BoxDecoration(
                              color: hasDue
                                  ? AppColors.primary
                                  : (isLocked ? const Color(0xFFF1F5F9) : AppColors.primaryBg),
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: hasDue
                                    ? AppColors.primary
                                    : (isLocked ? const Color(0xFFCBD5E1) : AppColors.primaryBorder),
                              ),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  btnIcon,
                                  size: 14,
                                  color: hasDue
                                      ? Colors.white
                                      : (isLocked ? const Color(0xFF64748B) : AppColors.primaryDark),
                                ),
                                const SizedBox(width: 3),
                                Text(
                                  btnLabel,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                    color: hasDue
                                        ? Colors.white
                                        : (isLocked ? const Color(0xFF64748B) : AppColors.primaryDark),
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
          ),
        ),
      ),
    );
  }

  void _showSharePayLinkSheet(BuildContext context, Customer cust) {
    final payUrl = WhatsAppService.getCustomerPayUrl(cust.id);
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                "Share Payment Link • ${cust.name}",
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                payUrl,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
              ),
              const SizedBox(height: 14),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const CircleAvatar(
                  backgroundColor: Color(0xFFF0FDF4),
                  child: Icon(Icons.send_to_mobile_rounded, color: Color(0xFF16A34A)),
                ),
                title: const Text(
                  "Send on WhatsApp",
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: Text(
                  cust.mobile.isNotEmpty
                      ? "Send pay link to ${cust.mobile}"
                      : "Share via WhatsApp",
                ),
                onTap: () async {
                  Navigator.pop(sheetCtx);
                  final msg = WhatsAppService.getPayLinkMessage(
                    customerName: cust.name,
                    customerId: cust.displayId,
                    customerDocId: cust.id,
                    balanceAmount: cust.balanceAmount,
                  );
                  await WhatsAppService.sendWhatsApp(
                    mobile: cust.mobile,
                    message: msg,
                  );
                },
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const CircleAvatar(
                  backgroundColor: Color(0xFFEFF6FF),
                  child: Icon(Icons.copy_rounded, color: Color(0xFF1D4ED8)),
                ),
                title: const Text(
                  "Copy Payment Link",
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: const Text("Copy URL to clipboard"),
                onTap: () async {
                  Navigator.pop(sheetCtx);
                  await Clipboard.setData(ClipboardData(text: payUrl));
                  if (mounted) {
                    AppFeedback.success(this.context, "Payment link copied");
                  }
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}
