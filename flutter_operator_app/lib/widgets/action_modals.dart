import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/nxt_digital_service.dart';
import '../services/sound_service.dart';
import '../services/tenant_queries.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
import '../utils/nxt_renewal_helper.dart';
import '../screens/edit_customer_screen.dart';
import '../screens/my_packages_screen.dart';
import 'app_feedback.dart';
import 'success_dialog.dart';

class ActionModals {
  static double _parseBalance(dynamic val) {
    if (val is num) return val.toDouble();
    if (val is String) return double.tryParse(val) ?? 0.0;
    return 0.0;
  }

  static String _resolveTenantAdminId(Customer c) {
    return c.adminId.isNotEmpty ? c.adminId : TenantQueries.resolveAdminId();
  }

  // Helper: Customer Picker Modal
  static Future<Customer?> pickCustomer(
    BuildContext context,
    List<Customer> allCustomers,
  ) async {
    return showModalBottomSheet<Customer>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        String query = "";
        return StatefulBuilder(
          builder: (context, setModalState) {
            final filtered = allCustomers.where((c) {
              final q = query.toLowerCase();
              return c.name.toLowerCase().contains(q) ||
                  c.customerId.toLowerCase().contains(q) ||
                  c.mobile.contains(q) ||
                  (c.stbId != null && c.stbId!.toLowerCase().contains(q));
            }).toList();

            return Container(
              height: MediaQuery.of(context).size.height * 0.75,
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        "Select Customer",
                        style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close, color: AppColors.textSecondary),
                        onPressed: () => Navigator.pop(context),
                      )
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    autofocus: true,
                    style: const TextStyle(color: AppColors.textPrimary),
                    decoration: InputDecoration(
                      hintText: "Search by Name, STB ID, Mobile...",
                      hintStyle: const TextStyle(color: AppColors.textMuted),
                      prefixIcon: const Icon(Icons.search, color: AppColors.textMuted),
                      filled: true,
                      fillColor: AppColors.surfaceSecondary,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(14),
                        borderSide: const BorderSide(color: AppColors.border),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(14),
                        borderSide: const BorderSide(color: AppColors.border),
                      ),
                    ),
                    onChanged: (val) {
                      setModalState(() => query = val);
                    },
                  ),
                  const SizedBox(height: 12),
                  Expanded(
                    child: filtered.isEmpty
                        ? Center(
                            child: Text(
                              "No customers found matching '$query'",
                              style: TextStyle(color: Colors.white.withOpacity(0.4)),
                            ),
                          )
                        : ListView.separated(
                            itemCount: filtered.length,
                            separatorBuilder: (_, __) => const Divider(color: AppColors.border),
                            itemBuilder: (context, index) {
                              final cust = filtered[index];
                              return ListTile(
                                contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                leading: CircleAvatar(
                                  backgroundColor: AppColors.primaryBg,
                                  child: Text(
                                    cust.name.isNotEmpty ? cust.name[0].toUpperCase() : 'C',
                                    style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.bold),
                                  ),
                                ),
                                title: Text(
                                  cust.name,
                                  style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w600),
                                ),
                                subtitle: Text(
                                  "ID: ${cust.displayId} • ${cust.mobile}",
                                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                                ),
                                trailing: Text(
                                  "₹${cust.balanceAmount.toInt()}",
                                  style: TextStyle(
                                    color: cust.balanceAmount > 0 ? AppColors.danger : AppColors.success,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                onTap: () => Navigator.pop(context, cust),
                              );
                            },
                          ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  // Helper: Live Customer Selector with ID Input & Auto-retrieved Details
  static Widget _buildCustomerSelector({
    required BuildContext context,
    required TextEditingController controller,
    required Customer? selectedCustomer,
    required List<Customer> suggestions,
    required List<Customer> allCustomers,
    required void Function(Customer?) onSelect,
    required void Function(List<Customer>) onSuggestions,
  }) {
    final isExpired = selectedCustomer?.expiryDate != null &&
        selectedCustomer!.expiryDate!.isBefore(DateTime.now());

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: controller,
                keyboardType: TextInputType.text,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontWeight: FontWeight.bold,
                  fontSize: 14,
                ),
                decoration: InputDecoration(
                  hintText: "Enter Customer ID (e.g. 438, 001)...",
                  hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                  prefixIcon: const Icon(Icons.badge_outlined, color: AppColors.primary, size: 20),
                  suffixIcon: controller.text.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.clear_rounded, size: 18, color: AppColors.textMuted),
                          onPressed: () {
                            controller.clear();
                            onSelect(null);
                            onSuggestions([]);
                          },
                        )
                      : null,
                  filled: true,
                  fillColor: AppColors.surfaceSecondary,
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: const BorderSide(color: AppColors.primary, width: 2),
                  ),
                ),
                onChanged: (val) {
                  final q = val.trim().toLowerCase();
                  if (q.isEmpty) {
                    onSelect(null);
                    onSuggestions([]);
                    return;
                  }

                  // 1. Exact match by displayId, customerId, stbId, or mobile
                  final exact = allCustomers.where((c) {
                    return c.displayId.toLowerCase() == q ||
                        c.customerId.toLowerCase() == q ||
                        (c.stbId != null && c.stbId!.toLowerCase() == q) ||
                        c.mobile.toLowerCase() == q;
                  }).toList();

                  if (exact.isNotEmpty) {
                    onSelect(exact.first);
                    onSuggestions([]);
                  } else {
                    // 2. Partial matches for suggestions
                    final matches = allCustomers.where((c) {
                      return c.displayId.toLowerCase().contains(q) ||
                          c.customerId.toLowerCase().contains(q) ||
                          c.name.toLowerCase().contains(q) ||
                          c.mobile.contains(q) ||
                          (c.stbId != null && c.stbId!.toLowerCase().contains(q));
                    }).take(5).toList();

                    onSuggestions(matches);
                    if (selectedCustomer != null) {
                      onSelect(null);
                    }
                  }
                },
              ),
            ),
            const SizedBox(width: 8),
            InkWell(
              onTap: () async {
                final picked = await pickCustomer(context, allCustomers);
                if (picked != null) {
                  controller.text = picked.displayId;
                  onSelect(picked);
                  onSuggestions([]);
                }
              },
              borderRadius: BorderRadius.circular(14),
              child: Container(
                height: 44,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                decoration: BoxDecoration(
                  color: AppColors.primaryBg,
                  border: Border.all(color: AppColors.primaryBorder),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.list_alt_rounded, color: AppColors.primary, size: 18),
                    SizedBox(width: 4),
                    Text(
                      "List",
                      style: TextStyle(
                        color: AppColors.primary,
                        fontWeight: FontWeight.bold,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),

        // Live Suggestions List when typing
        if (selectedCustomer == null && suggestions.isNotEmpty) ...[
          const SizedBox(height: 6),
          Container(
            constraints: const BoxConstraints(maxHeight: 180),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.border),
              boxShadow: AppColors.cardShadow,
            ),
            child: ListView.separated(
              shrinkWrap: true,
              itemCount: suggestions.length,
              separatorBuilder: (_, __) => const Divider(height: 1, color: AppColors.border),
              itemBuilder: (context, idx) {
                final s = suggestions[idx];
                return ListTile(
                  dense: true,
                  visualDensity: VisualDensity.compact,
                  leading: CircleAvatar(
                    radius: 14,
                    backgroundColor: AppColors.primaryBg,
                    child: Text(
                      s.name.isNotEmpty ? s.name[0].toUpperCase() : 'C',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.primary),
                    ),
                  ),
                  title: Text(
                    "${s.name} (ID: ${s.displayId})",
                    style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                  ),
                  subtitle: Text(
                    "${s.mobile} • ${s.area.isNotEmpty ? s.area : 'No area'}",
                    style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                  ),
                  trailing: const Icon(Icons.touch_app_rounded, size: 16, color: AppColors.primary),
                  onTap: () {
                    controller.text = s.displayId;
                    onSelect(s);
                    onSuggestions([]);
                  },
                );
              },
            ),
          ),
        ],

        // Selected Customer Details Card
        if (selectedCustomer != null) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.5)),
              boxShadow: [
                BoxShadow(
                  color: const Color(0xFF10B981).withValues(alpha: 0.08),
                  blurRadius: 8,
                  offset: const Offset(0, 2),
                ),
              ],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 16,
                            backgroundColor: const Color(0xFFECFDF5),
                            child: Text(
                              selectedCustomer.name.isNotEmpty ? selectedCustomer.name[0].toUpperCase() : 'C',
                              style: const TextStyle(color: Color(0xFF059669), fontWeight: FontWeight.bold, fontSize: 13),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  selectedCustomer.name,
                                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                Text(
                                  "ID: ${selectedCustomer.displayId} • ${selectedCustomer.mobile}",
                                  style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: isExpired ? AppColors.dangerBg : AppColors.successBg,
                        border: Border.all(color: isExpired ? AppColors.dangerBorder : AppColors.successBorder),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        isExpired ? "EXPIRED" : "ACTIVE",
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.bold,
                          color: isExpired ? AppColors.danger : AppColors.success,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                const Divider(height: 1, color: AppColors.border),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text("Area / Line", style: TextStyle(fontSize: 10, color: AppColors.textMuted)),
                        Text(
                          selectedCustomer.area.isNotEmpty ? selectedCustomer.area : "N/A",
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                        ),
                      ],
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text("Current Expiry", style: TextStyle(fontSize: 10, color: AppColors.textMuted)),
                        Text(
                          selectedCustomer.expiryDate != null
                              ? DateFormat('dd MMM yyyy').format(selectedCustomer.expiryDate!)
                              : "No date",
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: isExpired ? AppColors.danger : AppColors.textPrimary,
                          ),
                        ),
                      ],
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        const Text("Due Balance", style: TextStyle(fontSize: 10, color: AppColors.textMuted)),
                        Text(
                          "₹${selectedCustomer.balanceAmount.toInt()}",
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: selectedCustomer.balanceAmount > 0 ? AppColors.danger : AppColors.success,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  // 1. RECHARGE MODAL
  static Future<void> showRechargeModal(
    BuildContext context, {
    required List<Customer> allCustomers,
    required List<CablePackage> packages,
    required String operatorName,
    required String operatorUid,
    Customer? preSelectedCustomer,
  }) async {
    final effectivePackages = packages;

    Customer? selectedCustomer = preSelectedCustomer;
    CablePackage? selectedPackage;
    if (effectivePackages.isNotEmpty) {
      if (preSelectedCustomer != null &&
          (preSelectedCustomer.packageName ?? '').trim().isNotEmpty) {
        final target = (preSelectedCustomer.packageName ?? '').trim().toLowerCase();
        selectedPackage = effectivePackages.firstWhere(
          (p) => p.name.trim().toLowerCase() == target,
          orElse: () => effectivePackages.first,
        );
      } else {
        selectedPackage = effectivePackages.first;
      }
    }
    int selectedMonths = 1;
    bool isSubmitting = false;
    bool rechargeOnNxt = true;
    final bool hasNxtCreds = await NxtDigitalService.hasCredentials();
    String? nxtWalletBalance;
    bool startedWalletFetch = false;
    if (!context.mounted) return;
    final idSearchController = TextEditingController(
      text: preSelectedCustomer != null ? preSelectedCustomer.displayId : "",
    );
    List<Customer> suggestions = [];

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            if (hasNxtCreds && !startedWalletFetch) {
              startedWalletFetch = true;
              NxtDigitalService.fetchWalletBalance().then((bal) {
                if (context.mounted && bal != null) {
                  setModalState(() => nxtWalletBalance = bal);
                }
              });
            }
            int? lockedNxtMonths;
            if (hasNxtCreds &&
                rechargeOnNxt &&
                selectedCustomer != null &&
                selectedPackage != null &&
                selectedPackage!.hasNxtPlans &&
                (selectedCustomer!.customerType?.toUpperCase() != 'DTH') &&
                (selectedCustomer!.stbId ?? '').trim().isNotEmpty) {
              final rawPeriod = int.tryParse(selectedPackage!.nxtPlans.first['tariffperiod']?.toString() ?? '1') ?? 1;
              lockedNxtMonths = [1, 3, 6, 12].contains(rawPeriod) ? rawPeriod : 1;
              selectedMonths = lockedNxtMonths;
            }

            double totalAmount;
            if (selectedPackage != null) {
              if (selectedMonths == 3 && selectedPackage!.threeMonthPrice != null && selectedPackage!.threeMonthPrice! > 0) {
                totalAmount = selectedPackage!.threeMonthPrice!;
              } else if (selectedMonths == 6 && selectedPackage!.sixMonthPrice != null && selectedPackage!.sixMonthPrice! > 0) {
                totalAmount = selectedPackage!.sixMonthPrice!;
              } else if (selectedMonths == 12 && selectedPackage!.twelveMonthPrice != null && selectedPackage!.twelveMonthPrice! > 0) {
                totalAmount = selectedPackage!.twelveMonthPrice!;
              } else {
                totalAmount = selectedPackage!.price * selectedMonths;
              }
            } else {
              totalAmount = 0.0;
            }

            final modalRenewal = selectedCustomer != null
                ? NxtRenewalEligibility.evaluateCustomer(selectedCustomer!)
                : null;
            final bool isStrictRenewal =
                modalRenewal?.action == NxtRenewalAction.renewal;
            final bool hasMatchedExistingPack = selectedCustomer != null &&
                (selectedCustomer!.packageName ?? '').trim().isNotEmpty &&
                effectivePackages.any(
                  (p) =>
                      p.name.trim().toLowerCase() ==
                      (selectedCustomer!.packageName ?? '').trim().toLowerCase(),
                );
            final bool lockPackInRenewal =
                isStrictRenewal && hasMatchedExistingPack;

            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 20,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.credit_card_rounded, color: Color(0xFF10B981), size: 22),
                            const SizedBox(width: 8),
                            Text(
                              isStrictRenewal ? "Customer Renewal" : "Customer Recharge",
                              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: const Icon(Icons.close, color: AppColors.textSecondary),
                          onPressed: () => Navigator.pop(context),
                        )
                      ],
                    ),
                    const SizedBox(height: 14),

                    // Customer Selector with Direct ID Input
                    const Text("Customer", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    _buildCustomerSelector(
                      context: context,
                      controller: idSearchController,
                      selectedCustomer: selectedCustomer,
                      suggestions: suggestions,
                      allCustomers: allCustomers,
                      onSelect: (c) {
                        setModalState(() {
                          selectedCustomer = c;
                          suggestions = [];
                          if (c != null &&
                              effectivePackages.isNotEmpty &&
                              (c.packageName ?? '').trim().isNotEmpty) {
                            final target = (c.packageName ?? '').trim().toLowerCase();
                            selectedPackage = effectivePackages.firstWhere(
                              (p) => p.name.trim().toLowerCase() == target,
                              orElse: () => effectivePackages.first,
                            );
                          }
                        });
                      },
                      onSuggestions: (sList) {
                        setModalState(() => suggestions = sList);
                      },
                    ),
                    const SizedBox(height: 16),

                    // Package Selection (rigidly locked to current pack during Renewal)
                    Text(
                      isStrictRenewal ? "Renewing Current Pack" : "Package",
                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 6),
                    if (effectivePackages.isEmpty)
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: AppColors.warningBg,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.warningBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              "No packages created yet. Please add your plans in My Packages to recharge.",
                              style: TextStyle(
                                color: Color(0xFF92400E),
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 10),
                            SizedBox(
                              height: 36,
                              child: ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.primary,
                                  foregroundColor: Colors.white,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  elevation: 0,
                                ),
                                icon: const Icon(Icons.add_rounded, size: 16),
                                label: const Text(
                                  "Add Package",
                                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                ),
                                onPressed: () {
                                  Navigator.pop(context);
                                  Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => MyPackagesScreen(
                                        operatorName: operatorName,
                                        operatorUid: operatorUid,
                                      ),
                                    ),
                                  );
                                },
                              ),
                            ),
                          ],
                        ),
                      )
                    else if (lockPackInRenewal && selectedPackage != null)
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDFA),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: const Color(0xFF99F6E4)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.lock_outline_rounded, size: 18, color: Color(0xFF0F766E)),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    "${selectedPackage!.name} — ₹${totalAmount.toInt()} / ${selectedMonths}M",
                                    style: const TextStyle(
                                      color: AppColors.textPrimary,
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const Text(
                                    "Locked to customer's existing active pack",
                                    style: TextStyle(
                                      color: Color(0xFF0F766E),
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        decoration: BoxDecoration(
                          color: AppColors.surfaceSecondary,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<CablePackage>(
                            value: selectedPackage,
                            dropdownColor: Colors.white,
                            isExpanded: true,
                            items: effectivePackages.map((pkg) {
                              return DropdownMenuItem<CablePackage>(
                                value: pkg,
                                child: Text(
                                  "${pkg.name} — ₹${pkg.price.toInt()}/month",
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              );
                            }).toList(),
                            onChanged: (pkg) {
                              if (pkg != null) setModalState(() => selectedPackage = pkg);
                            },
                          ),
                        ),
                      ),
                    if (selectedPackage != null) ...[
                      if (!isStrictRenewal) ...[
                        const SizedBox(height: 16),

                        // Months validity
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text("Validity Period", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                            if (lockedNxtMonths != null)
                              Text(
                                "Locked to ${lockedNxtMonths}M (NXT pack)",
                                style: const TextStyle(color: Color(0xFF1D4ED8), fontSize: 11, fontWeight: FontWeight.w600),
                              ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Row(
                          children: [1, 3, 6, 12].map((m) {
                            final isSelected = selectedMonths == m;
                            final isDisabled = lockedNxtMonths != null && lockedNxtMonths != m;
                            return Expanded(
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 4),
                                child: ChoiceChip(
                                  label: Text("$m Mo"),
                                  selected: isSelected,
                                  selectedColor: const Color(0xFF10B981),
                                  backgroundColor: isDisabled ? const Color(0xFFF1F5F9) : const Color(0xFFF8FAFC),
                                  side: BorderSide(
                                    color: isSelected
                                        ? const Color(0xFF10B981)
                                        : (isDisabled ? const Color(0xFFE2E8F0) : const Color(0xFFCBD5E1)),
                                    width: 1.2,
                                  ),
                                  labelStyle: TextStyle(
                                    color: isSelected
                                        ? Colors.white
                                        : (isDisabled ? const Color(0xFF94A3B8) : const Color(0xFF334155)),
                                    fontWeight: FontWeight.bold,
                                    fontSize: 12,
                                  ),
                                  onSelected: isDisabled
                                      ? null
                                      : (_) {
                                          setModalState(() => selectedMonths = m);
                                        },
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                      ],
                      const SizedBox(height: 20),

                    // Summary Breakdown Box (Old Balance + Recharge Amount = New Total Due)
                    Builder(builder: (_) {
                      final double oldBal = selectedCustomer?.balanceAmount ?? 0.0;
                      final double newTotalDue = oldBal + totalAmount;
                      final currency = NumberFormat('#,##,###');

                      return Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDF4),
                          border: Border.all(color: const Color(0xFF86EFAC)),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Column(
                          children: [
                            // 1. Recharge / Renewal Amount Row
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  isStrictRenewal ? "Renewal Amount:" : "Recharge Amount:",
                                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                                ),
                                Text(
                                  "₹${totalAmount.toInt()}",
                                  style: const TextStyle(
                                    color: Color(0xFF059669),
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ],
                            ),

                              // MSO Cost & Margin Row
                              Builder(builder: (_) {
                                final msoPerMo = selectedPackage!.effectiveMsoAmount;
                              final msoTotal = (msoPerMo * selectedMonths).roundToDouble();
                              final margin = totalAmount - msoTotal;

                              return Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    const Text(
                                      "MSO Cost:",
                                      style: TextStyle(color: Color(0xFFB45309), fontSize: 12, fontWeight: FontWeight.w500),
                                    ),
                                    Text(
                                      "₹${msoTotal.toInt()}  (Margin: +₹${margin.toInt()})",
                                      style: const TextStyle(
                                        color: Color(0xFFB45309),
                                        fontSize: 12,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            }),

                            if (selectedCustomer != null) ...[
                              const SizedBox(height: 6),
                              // 2. Old Due Balance Row
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text(
                                    "Previous Due:",
                                    style: TextStyle(color: AppColors.textMuted, fontSize: 12),
                                  ),
                                  Text(
                                    oldBal < 0
                                        ? "-₹${currency.format(oldBal.abs().toInt())} (Adv)"
                                        : (oldBal == 0
                                            ? "₹0"
                                            : "₹${currency.format(oldBal.toInt())}"),
                                    style: TextStyle(
                                      color: oldBal > 0 ? const Color(0xFFDC2626) : const Color(0xFF16A34A),
                                      fontSize: 13,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ],
                              ),
                              const Padding(
                                padding: EdgeInsets.symmetric(vertical: 8),
                                child: Divider(height: 1, color: Color(0xFFBBF7D0)),
                              ),
                              // 3. New Total Due Row
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text(
                                    "New Total Due:",
                                    style: TextStyle(
                                      color: AppColors.textPrimary,
                                      fontSize: 14,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  Text(
                                    newTotalDue < 0
                                        ? "-₹${currency.format(newTotalDue.abs().toInt())} (Adv)"
                                        : "₹${currency.format(newTotalDue.toInt())}",
                                    style: TextStyle(
                                      color: newTotalDue > 0
                                          ? const Color(0xFFB91C1C)
                                          : const Color(0xFF059669),
                                      fontSize: 22,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      );
                    }),
                    ],
                    const SizedBox(height: 16),

                    if (selectedCustomer != null &&
                        selectedPackage != null &&
                        selectedPackage!.hasNxtPlans &&
                        (selectedCustomer!.customerType?.toUpperCase() != 'DTH')) ...[
                      Builder(builder: (_) {
                        final stb = (selectedCustomer!.stbId ?? '').trim();
                        if (!hasNxtCreds || stb.isEmpty) {
                          return Container(
                            width: double.infinity,
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: AppColors.warningBg,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.warningBorder),
                            ),
                            child: Text(
                              !hasNxtCreds
                                  ? "NXT Portal Sync: Add NXT login in Settings to auto-recharge on NXT."
                                  : "NXT Portal Sync: Customer STB/VC number missing — CableKhata only.",
                              style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: Color(0xFF92400E)),
                            ),
                          );
                        }
                        return Container(
                          margin: const EdgeInsets.only(bottom: 12),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEFF6FF),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFFBFDBFE)),
                          ),
                          child: SwitchListTile(
                            dense: true,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                            activeThumbColor: const Color(0xFF1D4ED8),
                            title: Text(
                              "Auto-Recharge on NXT (${selectedPackage!.nxtPlanIds.length} packs)",
                              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold, color: Color(0xFF1E3A8A)),
                            ),
                            subtitle: Text(
                              nxtWalletBalance != null
                                  ? "STB: $stb • NXT Wallet: ₹$nxtWalletBalance"
                                  : "STB: $stb",
                              style: const TextStyle(fontSize: 11, color: Color(0xFF3B82F6)),
                            ),
                            value: rechargeOnNxt,
                            onChanged: isSubmitting ? null : (v) => setModalState(() => rechargeOnNxt = v),
                          ),
                        );
                      }),
                    ] else
                      const SizedBox(height: 4),

                    Builder(builder: (_) {
                      final renewal = selectedCustomer != null
                          ? NxtRenewalEligibility.evaluateCustomer(selectedCustomer!)
                          : null;
                      final bool isNxtEligibleTarget = selectedCustomer != null &&
                          (selectedPackage?.hasNxtPlans ?? false) &&
                          (selectedCustomer!.stbId ?? '').trim().isNotEmpty &&
                          (selectedCustomer!.customerType?.toUpperCase() != 'DTH');
                      final bool isMissingNxtCreds =
                          !hasNxtCreds && isNxtEligibleTarget;
                      final bool willCallNxt =
                          hasNxtCreds && rechargeOnNxt && isNxtEligibleTarget;
                      final bool isNxtLocked = willCallNxt &&
                          renewal != null &&
                          renewal.action == NxtRenewalAction.locked;
                      final bool isRenewalMode =
                          renewal != null && renewal.action == NxtRenewalAction.renewal;
                      final String buttonText = isMissingNxtCreds
                          ? "Add NXT Login First"
                          : (isNxtLocked
                              ? "Renew in ${renewal.daysRemaining}d"
                              : (isRenewalMode ? "Renewal" : "Recharge"));

                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (isMissingNxtCreds)
                            Container(
                              padding: const EdgeInsets.all(10),
                              margin: const EdgeInsets.only(bottom: 10),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFEF2F2),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: const Color(0xFFFECACA)),
                              ),
                              child: const Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Icon(Icons.error_outline_rounded, size: 17, color: Color(0xFFDC2626)),
                                  SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      "NXT Portal credentials are not added on this device. Add your NXT login in Profile/Settings before recharging or renewing this box.",
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w600,
                                        color: Color(0xFF991B1B),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          if (isNxtLocked)
                            Container(
                              padding: const EdgeInsets.all(10),
                              margin: const EdgeInsets.only(bottom: 10),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFFBEB),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: const Color(0xFFFCD34D)),
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(Icons.lock_clock_rounded, size: 17, color: Color(0xFFB45309)),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      "NXT 15-Day Lock: Recharged ${renewal.daysSinceRecharge} day(s) ago. Renewal opens in ${renewal.daysRemaining} day(s).",
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w600,
                                        color: Color(0xFF92400E),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          SizedBox(
                            width: double.infinity,
                            height: 50,
                            child: ElevatedButton.icon(
                              icon: Icon(
                                (isNxtLocked || isMissingNxtCreds)
                                    ? Icons.lock_clock_rounded
                                    : Icons.check_circle_rounded,
                                size: 20,
                              ),
                              label: isSubmitting
                                  ? const CircularProgressIndicator(color: Colors.white, strokeWidth: 2)
                                  : Text(buttonText, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF10B981),
                                foregroundColor: Colors.white,
                                disabledBackgroundColor: const Color(0xFFE2E8F0),
                                disabledForegroundColor: const Color(0xFF94A3B8),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                              ),
                              onPressed: (isSubmitting ||
                                      selectedCustomer == null ||
                                      selectedPackage == null ||
                                      isMissingNxtCreds ||
                                      isNxtLocked)
                                  ? null
                                  : () async {
                                setModalState(() => isSubmitting = true);
                                try {
                                  final now = DateTime.now();
                                  final stbId = (selectedCustomer!.stbId ?? '').trim();
                                  final shouldCallNxt = hasNxtCreds &&
                                      rechargeOnNxt &&
                                      (selectedPackage?.hasNxtPlans ?? false) &&
                                      stbId.isNotEmpty &&
                                      (selectedCustomer!.customerType?.toUpperCase() != 'DTH');

                                  final effectiveAdminId = _resolveTenantAdminId(selectedCustomer!);
                                  NxtRechargeResult? nxtResult;
                                  DateTime? nxtParsedValidity;
                                  bool recordNxtSync = false;
                                  if (shouldCallNxt) {
                                    final eligibility = NxtRenewalEligibility.evaluateCustomer(selectedCustomer!);
                                    if (!eligibility.allowed) {
                                      if (context.mounted) {
                                        setModalState(() => isSubmitting = false);
                                        AppFeedback.warning(
                                          context,
                                          "NXT allows Renewal 15 days after recharge (${eligibility.daysRemaining} day(s) left).",
                                        );
                                      }
                                      return;
                                    }
                                    nxtResult = await NxtDigitalService.rechargeStb(
                                      stbOrVcNumber: stbId,
                                      planIds: selectedPackage!.nxtPlanIds,
                                      activationType: eligibility.nxtType,
                                    );
                                    await NxtDigitalService.logRechargeAttempt(
                                      adminId: effectiveAdminId,
                                      operatorUid: operatorUid,
                                      customerId: selectedCustomer!.id,
                                      customerName: selectedCustomer!.name,
                                      stbId: stbId,
                                      packageId: selectedPackage?.id ?? '',
                                      packageName: selectedPackage?.name ?? 'Standard Package',
                                      planIds: selectedPackage!.nxtPlanIds,
                                      amount: totalAmount,
                                      result: nxtResult,
                                    );
                                    if (nxtResult.hasPartialSuccess) {
                                      bool confirmRecord = false;
                                      if (context.mounted) {
                                        confirmRecord = await showDialog<bool>(
                                          context: context,
                                          barrierDismissible: false,
                                          builder: (dCtx) => AlertDialog(
                                            title: const Text('Partial NXT Activation'),
                                            content: Text(
                                              'NXT Portal deducted wallet and activated pack(s): ${nxtResult!.activationIds.join(', ')}.\n\n'
                                              'Warning from NXT: ${nxtResult.errors.join(' | ')}\n\n'
                                              'Do you want to record this ₹${totalAmount.toInt()} recharge in CableKhata?',
                                            ),
                                            actions: [
                                              TextButton(
                                                onPressed: () => Navigator.pop(dCtx, false),
                                                child: const Text('Skip'),
                                              ),
                                              ElevatedButton(
                                                onPressed: () => Navigator.pop(dCtx, true),
                                                child: const Text('Record Recharge'),
                                              ),
                                            ],
                                          ),
                                        ) ?? false;
                                      }
                                      if (!confirmRecord) {
                                        if (context.mounted) setModalState(() => isSubmitting = false);
                                        return;
                                      }
                                      recordNxtSync = true;
                                    } else if (!nxtResult.isSuccess) {
                                      if (context.mounted) {
                                        setModalState(() => isSubmitting = false);
                                        AppFeedback.error(
                                          context,
                                          nxtResult.message,
                                          duration: const Duration(seconds: 5),
                                        );
                                      }
                                      return;
                                    } else {
                                      recordNxtSync = true;
                                    }
                                    if (nxtResult.validity != null) {
                                      final parsedValidity = DateTime.tryParse(nxtResult.validity!);
                                      if (parsedValidity != null) {
                                        nxtParsedValidity = DateTime(parsedValidity.year, parsedValidity.month, parsedValidity.day, 23, 59, 59);
                                      }
                                    }
                                  }

                                  final double msoPerMo = selectedPackage!.effectiveMsoAmount;
                                  final double msoTotal = (msoPerMo * selectedMonths).roundToDouble();
                                  final double profitMargin = totalAmount - msoTotal;

                                  double previousBalance = selectedCustomer!.balanceAmount;
                                  double newBalance = previousBalance + totalAmount;

                                  // Atomic transaction: update Customer expiry/balance + add Recharge record together
                                  final custRef = FirebaseFirestore.instance.collection('customers').doc(selectedCustomer!.id);
                                  final rechargeRef = FirebaseFirestore.instance.collection('recharges').doc();

                                  await FirebaseFirestore.instance.runTransaction((tx) async {
                                    final freshSnap = await tx.get(custRef);
                                    if (!freshSnap.exists) {
                                      throw Exception('Customer record not found.');
                                    }
                                    final freshData = freshSnap.data() ?? {};
                                    previousBalance = _parseBalance(freshData['balanceAmount']);
                                    newBalance = previousBalance + totalAmount;

                                    DateTime? currentExp;
                                    final rawExp = freshData['expiryDate'];
                                    if (rawExp is Timestamp) {
                                      currentExp = rawExp.toDate();
                                    } else if (rawExp is String) {
                                      currentExp = DateTime.tryParse(rawExp);
                                    }
                                    final baseStart = (currentExp != null && currentExp.isAfter(now)) ? currentExp : now;
                                    final DateTime newExpiry = nxtParsedValidity ?? baseStart.add(Duration(days: 30 * selectedMonths));

                                    tx.update(custRef, {
                                      'expiryDate': Timestamp.fromDate(newExpiry),
                                      'lastRechargeDate': Timestamp.fromDate(now),
                                      'balanceAmount': newBalance,
                                      if ((selectedPackage?.name ?? '').trim().isNotEmpty)
                                        'packageName': selectedPackage!.name.trim(),
                                      'updatedAt': FieldValue.serverTimestamp(),
                                    });

                                    tx.set(rechargeRef, {
                                      'customerId': selectedCustomer!.id,
                                      'customerName': selectedCustomer!.name,
                                      'packageId': selectedPackage?.id ?? '',
                                      'packageName': selectedPackage?.name ?? 'Standard Package',
                                      'amount': totalAmount,
                                      'msoCost': msoTotal,
                                      'profitMargin': profitMargin,
                                      'months': selectedMonths,
                                      'rechargeDate': Timestamp.fromDate(now),
                                      'rechargedBy': operatorUid,
                                      'rechargedByName': operatorName,
                                      'adminId': effectiveAdminId,
                                      'type': 'Recharge',
                                      'paymentReceived': false,
                                      if (recordNxtSync && nxtResult != null) ...{
                                        'nxtSynced': true,
                                        'nxtCan': nxtResult.customerCan,
                                        'nxtActivationIds': nxtResult.activationIds,
                                      },
                                    });
                                  });

                                  if (context.mounted) {
                                    Navigator.pop(context);

                                    // Play PhonePe success chime
                                    HapticFeedback.lightImpact();
                                    SoundService.playSuccessSound();

                                    // Show PhonePe-style Success Popup
                                    PaymentSuccessDialog.show(
                                      context,
                                      customer: selectedCustomer!,
                                      amountPaid: totalAmount,
                                      paymentMethod: recordNxtSync ? "NXT + Due" : "Billed to Due",
                                      remainingBalance: newBalance,
                                      previousBalance: previousBalance,
                                      operatorName: operatorName,
                                      packageName: selectedPackage?.name,
                                      isRecharge: true,
                                    );
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    setModalState(() => isSubmitting = false);
                                    AppFeedback.error(
                                      context,
                                      AppFeedback.friendlyError(e),
                                    );
                                  }
                                }
                              },
                      ),
                    ),
                        ],
                      );
                    }),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  // 2. COLLECT PAYMENT MODAL
  static Future<void> showCollectModal(
    BuildContext context, {
    required List<Customer> allCustomers,
    required String operatorName,
    required String operatorUid,
    Customer? preSelectedCustomer,
  }) async {
    Customer? selectedCustomer = preSelectedCustomer;
    final amountController = TextEditingController();
    final idSearchController = TextEditingController(
      text: preSelectedCustomer != null ? preSelectedCustomer.displayId : "",
    );
    List<Customer> suggestions = [];
    String paymentMethod = "Cash";
    bool isSubmitting = false;

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 20,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.currency_rupee, color: Color(0xFFEA580C), size: 22),
                            SizedBox(width: 8),
                            Text(
                              "Collect Bill Payment",
                              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: const Icon(Icons.close, color: AppColors.textSecondary),
                          onPressed: () => Navigator.pop(context),
                        )
                      ],
                    ),
                    const SizedBox(height: 14),

                    // Customer Selector with Direct ID Input
                    const Text("Customer", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    _buildCustomerSelector(
                      context: context,
                      controller: idSearchController,
                      selectedCustomer: selectedCustomer,
                      suggestions: suggestions,
                      allCustomers: allCustomers,
                      onSelect: (c) {
                        setModalState(() {
                          selectedCustomer = c;
                          suggestions = [];
                        });
                      },
                      onSuggestions: (sList) {
                        setModalState(() => suggestions = sList);
                      },
                    ),
                    const SizedBox(height: 16),

                    // Amount to Collect
                    const Text("Amount Collected (₹)", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    TextField(
                      controller: amountController,
                      keyboardType: TextInputType.number,
                      onChanged: (val) => setModalState(() {}),
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 18, fontWeight: FontWeight.bold),
                      decoration: InputDecoration(
                        hintText: "Enter amount",
                        hintStyle: const TextStyle(color: AppColors.textMuted),
                        prefixIcon: const Icon(Icons.currency_rupee, color: AppColors.textMuted),
                        filled: true,
                        fillColor: AppColors.surfaceSecondary,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.primary, width: 2)),
                      ),
                    ),

                    // Live Remaining / Advance Balance Box
                    Builder(
                      builder: (context) {
                        final enteredAmount = double.tryParse(amountController.text.trim()) ?? 0.0;
                        if (selectedCustomer == null || amountController.text.trim().isEmpty) {
                          return const SizedBox.shrink();
                        }

                        final remainingBalance = selectedCustomer!.balanceAmount - enteredAmount;

                        return Container(
                          margin: const EdgeInsets.only(top: 10),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          decoration: BoxDecoration(
                            color: remainingBalance < 0
                                ? const Color(0xFFEFF6FF)
                                : remainingBalance == 0
                                    ? const Color(0xFFF0FDF4)
                                    : const Color(0xFFFFF7ED),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: remainingBalance < 0
                                  ? const Color(0xFFBFDBFE)
                                  : remainingBalance == 0
                                      ? const Color(0xFFBBF7D0)
                                      : const Color(0xFFFFEDD5),
                              width: 1.2,
                            ),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  Icon(
                                    remainingBalance < 0
                                        ? Icons.account_balance_wallet_outlined
                                        : remainingBalance == 0
                                            ? Icons.check_circle_outline_rounded
                                            : Icons.pending_actions_rounded,
                                    size: 20,
                                    color: remainingBalance < 0
                                        ? const Color(0xFF2563EB)
                                        : remainingBalance == 0
                                            ? const Color(0xFF16A34A)
                                            : const Color(0xFFEA580C),
                                  ),
                                  const SizedBox(width: 8),
                                  Text(
                                    remainingBalance < 0
                                        ? "Advance Balance (-):"
                                        : remainingBalance == 0
                                            ? "Balance Cleared:"
                                            : "Remaining Due Balance:",
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.bold,
                                      color: remainingBalance < 0
                                          ? const Color(0xFF1E40AF)
                                          : remainingBalance == 0
                                              ? const Color(0xFF166534)
                                              : const Color(0xFF9A3412),
                                    ),
                                  ),
                                ],
                              ),
                              Text(
                                remainingBalance < 0
                                    ? "-₹${(-remainingBalance).toInt()}"
                                    : "₹${remainingBalance.toInt()}",
                                style: TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.w900,
                                  color: remainingBalance < 0
                                      ? const Color(0xFF2563EB)
                                      : remainingBalance == 0
                                          ? const Color(0xFF16A34A)
                                          : const Color(0xFFEA580C),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 16),

                    // Payment Method
                    const Text("Payment Method", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    Row(
                      children: ["Cash", "PhonePe"].map((method) {
                        final isSel = paymentMethod == method;
                        return Expanded(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: ChoiceChip(
                              label: Text(method),
                              selected: isSel,
                              selectedColor: const Color(0xFFEA580C),
                              backgroundColor: const Color(0xFFF8FAFC),
                              side: BorderSide(
                                color: isSel ? const Color(0xFFEA580C) : const Color(0xFFCBD5E1),
                                width: 1.2,
                              ),
                              labelStyle: TextStyle(
                                color: isSel ? Colors.white : const Color(0xFF334155),
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                              ),
                              onSelected: (_) => setModalState(() => paymentMethod = method),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 24),

                    // Submit & WhatsApp Button
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton.icon(
                        icon: const Icon(Icons.check_circle_rounded, size: 20),
                        label: isSubmitting
                            ? const CircularProgressIndicator(color: Colors.white, strokeWidth: 2)
                            : const Text("Collect", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFEA580C),
                          foregroundColor: Colors.white,
                          disabledBackgroundColor: const Color(0xFFE2E8F0),
                          disabledForegroundColor: const Color(0xFF94A3B8),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        onPressed: (isSubmitting || selectedCustomer == null)
                            ? null
                            : () async {
                                final amount = double.tryParse(amountController.text) ?? 0.0;
                                if (amount <= 0) {
                                  AppFeedback.warning(
                                    context,
                                    "Please enter a valid amount.",
                                  );
                                  return;
                                }

                                setModalState(() => isSubmitting = true);
                                try {
                                  final now = DateTime.now();
                                  final effectiveAdminId = _resolveTenantAdminId(selectedCustomer!);
                                  double previousBalance = selectedCustomer!.balanceAmount;
                                  double newBalance = previousBalance - amount;

                                  // Atomic transaction: deduct Customer balance + record Payment together
                                  final custRef = FirebaseFirestore.instance.collection('customers').doc(selectedCustomer!.id);
                                  final paymentRef = FirebaseFirestore.instance.collection('payments').doc();

                                  await FirebaseFirestore.instance.runTransaction((tx) async {
                                    final freshSnap = await tx.get(custRef);
                                    if (!freshSnap.exists) {
                                      throw Exception('Customer record not found.');
                                    }
                                    previousBalance = _parseBalance(freshSnap.data()?['balanceAmount']);
                                    newBalance = previousBalance - amount;

                                    tx.update(custRef, {
                                      'balanceAmount': newBalance,
                                      'updatedAt': FieldValue.serverTimestamp(),
                                    });

                                    tx.set(paymentRef, {
                                      'customerId': selectedCustomer!.id,
                                      'customerName': selectedCustomer!.name,
                                      'amount': amount,
                                      'method': paymentMethod,
                                      'collectedBy': operatorUid,
                                      'collectedByName': operatorName,
                                      'collectionDate': Timestamp.fromDate(now),
                                      'adminId': effectiveAdminId,
                                    });
                                  });

                                  if (context.mounted) {
                                    Navigator.pop(context);

                                    // Play PhonePe success chime
                                    HapticFeedback.lightImpact();
                                    SoundService.playSuccessSound();

                                    // Show PhonePe-style Success Popup
                                    PaymentSuccessDialog.show(
                                      context,
                                      customer: selectedCustomer!,
                                      amountPaid: amount,
                                      paymentMethod: paymentMethod,
                                      remainingBalance: newBalance,
                                      previousBalance: previousBalance,
                                      operatorName: operatorName,
                                    );
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    setModalState(() => isSubmitting = false);
                                    AppFeedback.error(
                                      context,
                                      AppFeedback.friendlyError(e),
                                    );
                                  }
                                }
                              },
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  // 3. + EXTRA DUE MODAL (Service Charge)
  static Future<void> showExtraDueModal(
    BuildContext context, {
    required List<Customer> allCustomers,
    required String operatorName,
    required String operatorUid,
    Customer? preSelectedCustomer,
  }) async {
    Customer? selectedCustomer = preSelectedCustomer;
    String selectedReason = "Wire Repair";
    final customReasonController = TextEditingController();
    final amountController = TextEditingController(text: "200");
    final idSearchController = TextEditingController(
      text: preSelectedCustomer != null ? preSelectedCustomer.displayId : "",
    );
    List<Customer> suggestions = [];
    bool isSubmitting = false;

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 20,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.add_circle_outline, color: Colors.amber, size: 22),
                            SizedBox(width: 8),
                            Text(
                              "Add Extra Due / Service Charge",
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: const Icon(Icons.close, color: AppColors.textSecondary),
                          onPressed: () => Navigator.pop(context),
                        )
                      ],
                    ),
                    const SizedBox(height: 14),

                    // Customer Selector with Direct ID Input
                    const Text("Customer", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    _buildCustomerSelector(
                      context: context,
                      controller: idSearchController,
                      selectedCustomer: selectedCustomer,
                      suggestions: suggestions,
                      allCustomers: allCustomers,
                      onSelect: (c) {
                        setModalState(() {
                          selectedCustomer = c;
                          suggestions = [];
                        });
                      },
                      onSuggestions: (sList) {
                        setModalState(() => suggestions = sList);
                      },
                    ),
                    const SizedBox(height: 16),

                    // Service Reason
                    const Text("Reason for Extra Due", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: ["Wire Repair", "Replace STB", "STB Shift", "Connector", "New Remote", "Technician Visit", "Others"].map((r) {
                        final isSel = selectedReason == r;
                        return ChoiceChip(
                          label: Text(r),
                          selected: isSel,
                          selectedColor: const Color(0xFFD97706),
                          backgroundColor: const Color(0xFFF8FAFC),
                          side: BorderSide(
                            color: isSel ? const Color(0xFFD97706) : const Color(0xFFCBD5E1),
                            width: 1.2,
                          ),
                          labelStyle: TextStyle(
                            color: isSel ? Colors.white : const Color(0xFF334155),
                            fontWeight: FontWeight.bold,
                            fontSize: 11,
                          ),
                          onSelected: (_) => setModalState(() => selectedReason = r),
                        );
                      }).toList(),
                    ),
                    if (selectedReason == "Others") ...[
                      const SizedBox(height: 12),
                      TextField(
                        controller: customReasonController,
                        textCapitalization: TextCapitalization.sentences,
                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                        decoration: InputDecoration(
                          hintText: "Type reason (e.g. New Connection)",
                          hintStyle: const TextStyle(color: AppColors.textMuted),
                          prefixIcon: const Icon(Icons.edit_note_rounded, color: AppColors.textMuted),
                          filled: true,
                          fillColor: AppColors.surfaceSecondary,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Color(0xFFD97706), width: 2)),
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),

                    // Amount
                    const Text("Charge Amount (₹)", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    TextField(
                      controller: amountController,
                      keyboardType: TextInputType.number,
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 18, fontWeight: FontWeight.bold),
                      decoration: InputDecoration(
                        hintText: "Enter amount",
                        hintStyle: const TextStyle(color: AppColors.textMuted),
                        prefixIcon: const Icon(Icons.currency_rupee, color: AppColors.textMuted),
                        filled: true,
                        fillColor: AppColors.surfaceSecondary,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Color(0xFFD97706), width: 2)),
                      ),
                    ),
                    const SizedBox(height: 24),

                    // Submit & WhatsApp Button
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton.icon(
                        icon: const Icon(Icons.add_task, size: 18),
                        label: isSubmitting
                            ? const CircularProgressIndicator(color: Colors.white, strokeWidth: 2)
                            : const Text("Add Due & Send WhatsApp Alert", style: TextStyle(fontWeight: FontWeight.bold)),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFD97706),
                          foregroundColor: Colors.white,
                          disabledBackgroundColor: const Color(0xFFE2E8F0),
                          disabledForegroundColor: const Color(0xFF94A3B8),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        onPressed: (isSubmitting || selectedCustomer == null)
                            ? null
                            : () async {
                                final amount = double.tryParse(amountController.text) ?? 0.0;
                                if (amount <= 0) return;
                                final effectiveReason = selectedReason == "Others"
                                    ? customReasonController.text.trim()
                                    : selectedReason;
                                if (effectiveReason.isEmpty) {
                                  AppFeedback.warning(context, "Please type a reason.");
                                  return;
                                }

                                setModalState(() => isSubmitting = true);
                                try {
                                  final now = DateTime.now();
                                  final effectiveAdminId = _resolveTenantAdminId(selectedCustomer!);
                                  double previousBalance = selectedCustomer!.balanceAmount;
                                  double newTotal = previousBalance + amount;

                                  // Atomic transaction: update Customer balance + add Extra Due record together
                                  final custRef = FirebaseFirestore.instance.collection('customers').doc(selectedCustomer!.id);
                                  final rechargeRef = FirebaseFirestore.instance.collection('recharges').doc();

                                  await FirebaseFirestore.instance.runTransaction((tx) async {
                                    final freshSnap = await tx.get(custRef);
                                    if (!freshSnap.exists) {
                                      throw Exception('Customer record not found.');
                                    }
                                    previousBalance = _parseBalance(freshSnap.data()?['balanceAmount']);
                                    newTotal = previousBalance + amount;

                                    tx.update(custRef, {
                                      'balanceAmount': newTotal,
                                      'updatedAt': FieldValue.serverTimestamp(),
                                    });

                                    tx.set(rechargeRef, {
                                      'customerId': selectedCustomer!.id,
                                      'customerName': selectedCustomer!.name,
                                      'amount': amount,
                                      'msoCost': 0.0, // Extra due is 100% operator service revenue
                                      'profitMargin': amount,
                                      'packageName': "Service Charge - $effectiveReason",
                                      'isExtraDue': true,
                                      'reason': effectiveReason,
                                      'rechargeDate': Timestamp.fromDate(now),
                                      'rechargedBy': operatorUid,
                                      'rechargedByName': operatorName,
                                      'adminId': effectiveAdminId,
                                      'type': 'Extra Due',
                                      'paymentReceived': false,
                                    });
                                  });

                                  if (context.mounted) {
                                    Navigator.pop(context);

                                    // Play success chime
                                    HapticFeedback.lightImpact();
                                    SoundService.playSuccessSound();

                                    // Show PhonePe-style Success Popup
                                    PaymentSuccessDialog.show(
                                      context,
                                      customer: selectedCustomer!,
                                      amountPaid: amount,
                                      paymentMethod: "Added to Due ($effectiveReason)",
                                      remainingBalance: newTotal,
                                      previousBalance: previousBalance,
                                      operatorName: operatorName,
                                      packageName: "Service: $effectiveReason",
                                      isRecharge: false,
                                      isExtraDue: true,
                                    );
                                  }

                                  final msg = WhatsAppService.getExtraDueReceiptMessage(
                                    customerName: selectedCustomer!.name,
                                    customerId: selectedCustomer!.displayId,
                                    customerDocId: selectedCustomer!.id,
                                    reason: effectiveReason,
                                    amount: amount,
                                    newTotalBalance: newTotal,
                                    operatorName: operatorName,
                                  );

                                  await WhatsAppService.sendWhatsApp(
                                    mobile: selectedCustomer!.mobile,
                                    message: msg,
                                  );
                                } catch (e) {
                                  AppFeedback.error(
                                    context,
                                    AppFeedback.friendlyError(e),
                                  );
                                }
                              },
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  // 4. COMPLAINT REGISTRATION MODAL
  static Future<void> showComplaintModal(
    BuildContext context, {
    required List<Customer> allCustomers,
    required String operatorName,
    required String operatorUid,
    Customer? preSelectedCustomer,
  }) async {
    Customer? selectedCustomer = preSelectedCustomer;
    String selectedIssue = "No Signal / Blue Screen";
    final detailsController = TextEditingController();
    final idSearchController = TextEditingController(
      text: preSelectedCustomer != null ? preSelectedCustomer.displayId : "",
    );
    List<Customer> suggestions = [];
    bool isSubmitting = false;

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 20,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.message_outlined, color: Color(0xFFFB7185), size: 22),
                            SizedBox(width: 8),
                            Text(
                              "Register Customer Complaint",
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: const Icon(Icons.close, color: AppColors.textSecondary),
                          onPressed: () => Navigator.pop(context),
                        )
                      ],
                    ),
                    const SizedBox(height: 14),

                    // Customer Selector with Direct ID Input
                    const Text("Customer", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    _buildCustomerSelector(
                      context: context,
                      controller: idSearchController,
                      selectedCustomer: selectedCustomer,
                      suggestions: suggestions,
                      allCustomers: allCustomers,
                      onSelect: (c) {
                        setModalState(() {
                          selectedCustomer = c;
                          suggestions = [];
                        });
                      },
                      onSuggestions: (sList) {
                        setModalState(() => suggestions = sList);
                      },
                    ),
                    if (selectedCustomer != null) ...[
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDF4),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFBBF7D0)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.check_circle_rounded, color: Color(0xFF16A34A), size: 16),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                "${selectedCustomer!.name} (ID: ${selectedCustomer!.displayId}) • ${selectedCustomer!.area}",
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF166534)),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),

                    // Common Issues
                    const Text("Common Issues", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        "No Signal / Blue Screen",
                        "Wire Cut / Fiber Damage",
                        "Remote Not Working",
                        "Box Not Powering ON",
                        "Audio / Picture Glitch",
                        "STB Relocation",
                        "Replace STB",
                      ].map((issue) {
                        final isSel = selectedIssue == issue;
                        return ChoiceChip(
                          label: Text(issue),
                          selected: isSel,
                          selectedColor: const Color(0xFFDC2626),
                          backgroundColor: const Color(0xFFF8FAFC),
                          side: BorderSide(
                            color: isSel ? const Color(0xFFDC2626) : const Color(0xFFCBD5E1),
                            width: 1.2,
                          ),
                          labelStyle: TextStyle(
                            color: isSel ? Colors.white : const Color(0xFF334155),
                            fontWeight: FontWeight.bold,
                            fontSize: 11.5,
                          ),
                          onSelected: (_) => setModalState(() => selectedIssue = issue),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 16),

                    // Additional details
                    const Text("Notes / Description (Optional)", style: TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    TextField(
                      controller: detailsController,
                      maxLines: 2,
                      style: const TextStyle(color: AppColors.textPrimary),
                      decoration: InputDecoration(
                        hintText: "Add landmark or specific customer comment...",
                        hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                        filled: true,
                        fillColor: AppColors.surfaceSecondary,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Color(0xFFDC2626), width: 2)),
                      ),
                    ),
                    const SizedBox(height: 24),

                    // Submit & WhatsApp Button
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton.icon(
                        icon: const Icon(Icons.send_rounded, size: 18),
                        label: isSubmitting
                            ? const CircularProgressIndicator(color: Colors.white, strokeWidth: 2)
                            : const Text("Register & Send WhatsApp Alert", style: TextStyle(fontWeight: FontWeight.bold)),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFDC2626),
                          foregroundColor: Colors.white,
                          disabledBackgroundColor: const Color(0xFFE2E8F0),
                          disabledForegroundColor: const Color(0xFF94A3B8),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        onPressed: isSubmitting
                            ? null
                            : () async {
                                if (selectedCustomer == null) {
                                  AppFeedback.warning(
                                    context,
                                    "Please select a customer first.",
                                  );
                                  return;
                                }

                                setModalState(() => isSubmitting = true);
                                try {
                                  final fullIssue = detailsController.text.trim().isNotEmpty
                                      ? "$selectedIssue (${detailsController.text.trim()})"
                                      : selectedIssue;

                                  final now = DateTime.now();
                                  final cId = selectedCustomer!.displayId.replaceAll(RegExp(r'[^a-zA-Z0-9]'), '');
                                  final ticketId = cId.isNotEmpty
                                      ? "CMP-$cId-${DateFormat('ddMM').format(now)}"
                                      : "CMP-${(now.millisecondsSinceEpoch % 1000000).toString().padLeft(6, '0')}";

                                  await FirebaseFirestore.instance.collection('complaints').add({
                                    'ticketNumber': ticketId,
                                    'complaintNumber': ticketId,
                                    'customerId': selectedCustomer!.id,
                                    'customerDisplayId': selectedCustomer!.displayId,
                                    'customerName': selectedCustomer!.name,
                                    'customerMobile': selectedCustomer!.mobile,
                                    'customerAddress': selectedCustomer!.area,
                                    'complaint': fullIssue,
                                    'status': 'Pending',
                                    'createdAt': Timestamp.now(),
                                    'registeredBy': operatorUid,
                                    'adminId': selectedCustomer!.adminId,
                                  });

                                  if (context.mounted) {
                                    Navigator.pop(context);

                                    // Play PhonePe success chime
                                    HapticFeedback.lightImpact();
                                    SoundService.playSuccessSound();

                                    AppFeedback.success(
                                      context,
                                      "Complaint for ${selectedCustomer!.name} registered ($ticketId).",
                                    );
                                  }

                                  final msg = WhatsAppService.getComplaintRegisteredMessage(
                                    customerName: selectedCustomer!.name,
                                    customerId: selectedCustomer!.displayId,
                                    complaintText: fullIssue,
                                    complaintId: ticketId,
                                  );

                                  await WhatsAppService.sendWhatsApp(
                                    mobile: selectedCustomer!.mobile,
                                    message: msg,
                                  );
                                } catch (e) {
                                  AppFeedback.error(
                                    context,
                                    AppFeedback.friendlyError(e),
                                  );
                                }
                              },
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  // 5. EDIT CUSTOMER DETAILS (FULL SCREEN PAGE)
  static Future<void> showEditCustomerModal(
    BuildContext context, {
    required Customer customer,
  }) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => EditCustomerScreen(customer: customer),
      ),
    );
  }
}
