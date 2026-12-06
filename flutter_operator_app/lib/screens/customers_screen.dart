import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/tenant_queries.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
import '../widgets/action_modals.dart';
import '../widgets/optical_power_modal.dart';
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

  bool _isDth(Customer c) {
    final type = (c.customerType ?? '').toUpperCase();
    if (type == 'DTH' || type.contains('DTH') || type.contains('DISH')) return true;
    final area = c.area.toUpperCase();
    if (area.contains('DISH TV') || area.contains('DISHTV')) return true;
    return false;
  }

  bool _isCable(Customer c) {
    return !_isDth(c);
  }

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
          IconButton(
            icon: const Icon(Icons.person_add_alt_1_rounded, color: AppColors.primary),
            tooltip: "Add Customer",
            onPressed: _navigateToAddCustomer,
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: StreamBuilder<QuerySnapshot>(
        stream: TenantQueries.customersStream(),
        builder: (context, custSnap) {
          return StreamBuilder<QuerySnapshot>(
            stream: FirebaseFirestore.instance
                .collection('packages')
                .where('operatorUid', isEqualTo: widget.operatorUid)
                .snapshots(),
            builder: (context, pkgSnap) {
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
                            padding: const EdgeInsets.all(16),
                            itemCount: filtered.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 12),
                            itemBuilder: (context, index) {
                              final cust = filtered[index];
                              return _buildCustomerCard(
                                context,
                                cust: cust,
                                allCustomers: allCustomers,
                                packages: packages,
                              );
                            },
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

  Widget _buildCustomerCard(
    BuildContext context, {
    required Customer cust,
    required List<Customer> allCustomers,
    required List<CablePackage> packages,
  }) {
    final currency = NumberFormat('#,##,###');
    final hasRecharge = cust.expiryDate != null;
    final expStr = hasRecharge ? DateFormat('dd MMM yyyy').format(cust.expiryDate!) : 'No recharge';
    final isExpired = hasRecharge && cust.expiryDate!.isBefore(DateTime.now());

    final hasDue = cust.balanceAmount > 0;
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: hasDue ? const Color(0xFFFECDD3) : AppColors.border,
        ),
        boxShadow: AppColors.cardShadow,
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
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
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Top Row: Avatar, Name & ID, Due Badge
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CircleAvatar(
                      radius: 20,
                      backgroundColor: cust.balanceAmount > 0 ? const Color(0xFFFEF2F2) : const Color(0xFFF0FDF4),
                      child: Text(
                        cust.name.isNotEmpty ? cust.name[0].toUpperCase() : 'C',
                        style: TextStyle(
                          color: cust.balanceAmount > 0 ? AppColors.danger : const Color(0xFF16A34A),
                          fontWeight: FontWeight.bold,
                          fontSize: 16,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            cust.name,
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontWeight: FontWeight.bold,
                              fontSize: 15,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Row(
                            children: [
                              Text(
                                "ID: ${cust.displayId}",
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              if (_isDth(cust)) ...[
                                const Text(" • ", style: TextStyle(color: AppColors.textMuted)),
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
                                      fontSize: 9.5,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                              if (cust.area.isNotEmpty) ...[
                                const Text(" • ", style: TextStyle(color: AppColors.textMuted)),
                                const Icon(Icons.location_on_outlined, size: 12, color: AppColors.textMuted),
                                const SizedBox(width: 2),
                                Flexible(
                                  child: Text(
                                    cust.area,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 2),
                          Text(
                            cust.mobile,
                            style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
                          ),
                        ],
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          "₹${currency.format(cust.balanceAmount.toInt())}",
                          style: TextStyle(
                            color: cust.balanceAmount > 0 ? AppColors.danger : AppColors.success,
                            fontWeight: FontWeight.w900,
                            fontSize: 18,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                        const SizedBox(height: 2),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: cust.balanceAmount > 0 ? const Color(0xFFFEF2F2) : const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(
                              color: cust.balanceAmount > 0 ? const Color(0xFFFECACA) : const Color(0xFFBBF7D0),
                            ),
                          ),
                          child: Text(
                            cust.balanceAmount > 0 ? "Due Balance" : "No Due",
                            style: TextStyle(
                              color: cust.balanceAmount > 0 ? AppColors.danger : AppColors.success,
                              fontSize: 9.5,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 12),

                // Bottom Status & 1-Tap Field Action Bar
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceSecondary,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Icon(
                            !hasRecharge
                                ? Icons.hourglass_empty_rounded
                                : (isExpired ? Icons.cancel_outlined : Icons.check_circle_outline),
                            size: 14,
                            color: !hasRecharge
                                ? const Color(0xFF64748B)
                                : (isExpired ? AppColors.danger : AppColors.success),
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              "Expiry: $expStr",
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 11.5,
                                color: !hasRecharge
                                    ? const Color(0xFF475569)
                                    : (isExpired ? AppColors.danger : AppColors.textSecondary),
                                fontWeight: (isExpired || !hasRecharge) ? FontWeight.bold : FontWeight.w600,
                              ),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: !hasRecharge
                                  ? const Color(0xFFE2E8F0)
                                  : (isExpired ? const Color(0xFFFEE2E2) : const Color(0xFFDCFCE7)),
                              borderRadius: BorderRadius.circular(5),
                            ),
                            child: Text(
                              !hasRecharge
                                  ? "NEW"
                                  : (isExpired ? "EXPIRED" : "ACTIVE"),
                              style: TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w900,
                                color: !hasRecharge
                                    ? const Color(0xFF334155)
                                    : (isExpired ? AppColors.danger : const Color(0xFF16A34A)),
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          InkWell(
                            onTap: () {
                              OpticalPowerModal.show(
                                context,
                                customer: cust,
                                operatorName: widget.operatorName,
                              );
                            },
                            borderRadius: BorderRadius.circular(5),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: cust.opticalPower != null
                                    ? OpticalPowerConfig.getStatusBgColor(cust.opticalPower!)
                                    : Colors.white,
                                borderRadius: BorderRadius.circular(5),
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
                                    size: 11,
                                    color: cust.opticalPower != null
                                        ? OpticalPowerConfig.getStatusColor(cust.opticalPower!)
                                        : const Color(0xFF475569),
                                  ),
                                  const SizedBox(width: 3),
                                  Text(
                                    cust.opticalPower != null
                                        ? "${cust.opticalPower!.toStringAsFixed(1)} dBm"
                                        : "Power",
                                    style: TextStyle(
                                      fontSize: 9.5,
                                      fontWeight: FontWeight.bold,
                                      color: cust.opticalPower != null
                                          ? OpticalPowerConfig.getStatusColor(cust.opticalPower!)
                                          : const Color(0xFF334155),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          // 1-Tap Quick Call
                          InkWell(
                            onTap: () => WhatsAppService.makeCall(cust.mobile),
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: AppColors.border),
                              ),
                              child: const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.call_outlined, size: 14, color: AppColors.textPrimary),
                                  SizedBox(width: 4),
                                  Text(
                                    "Call",
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                ],
                              ),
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
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              decoration: BoxDecoration(
                                color: const Color(0xFFF0FDF4),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: const Color(0xFFBBF7D0)),
                              ),
                              child: const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.chat_bubble_rounded, size: 13, color: Color(0xFF16A34A)),
                                  SizedBox(width: 4),
                                  Text(
                                    "WhatsApp",
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF16A34A),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          const Spacer(),
                          // 1-Tap Collect (if due > 0) or Recharge
                          InkWell(
                            onTap: () {
                              if (hasDue) {
                                ActionModals.showCollectModal(
                                  context,
                                  allCustomers: allCustomers,
                                  operatorName: widget.operatorName,
                                  operatorUid: widget.operatorUid,
                                  preSelectedCustomer: cust,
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
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                              decoration: BoxDecoration(
                                color: hasDue ? AppColors.primary : AppColors.primaryBg,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: hasDue ? AppColors.primary : AppColors.primaryBorder,
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    hasDue ? Icons.currency_rupee_rounded : Icons.bolt_rounded,
                                    size: 14,
                                    color: hasDue ? Colors.white : AppColors.primaryDark,
                                  ),
                                  const SizedBox(width: 3),
                                  Text(
                                    hasDue ? "Collect" : "Recharge",
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800,
                                      color: hasDue ? Colors.white : AppColors.primaryDark,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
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
}
