import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import '../services/nxt_digital_service.dart';
import '../services/sound_service.dart';
import '../services/tenant_queries.dart';
import '../theme/app_theme.dart';
import '../widgets/app_confirm_dialog.dart';
import '../widgets/app_feedback.dart';
import '../widgets/primary_add_button.dart';
import '../widgets/skeleton_loader.dart';

class MyPackagesScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;

  const MyPackagesScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
  });

  @override
  State<MyPackagesScreen> createState() => _MyPackagesScreenState();
}

class _MyPackagesScreenState extends State<MyPackagesScreen> {
  String _searchQuery = "";

  void _showAddEditPackageDialog({DocumentSnapshot? existingDoc}) {
    final isEditing = existingDoc != null;
    final data = isEditing ? (existingDoc.data() as Map<String, dynamic>) : <String, dynamic>{};

    final nameController = TextEditingController(text: data['packageName'] ?? data['name'] ?? "");
    final priceController = TextEditingController(text: (data['packageAmount'] ?? data['price'] ?? "").toString());
    final rawMso = data['msoAmount'] ?? data['msoCost'] ?? "";
    final msoController = TextEditingController(text: rawMso.toString() == "0" ? "" : rawMso.toString());
    final descController = TextEditingController(text: data['description']?.toString() ?? "");
    String packageType = data['packageType'] ?? data['type'] ?? "CABLE";
    final rawNxt = data['nxtPlans'];
    List<Map<String, dynamic>> selectedNxtPlans = rawNxt is List
        ? rawNxt.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : <Map<String, dynamic>>[];
    bool isSaving = false;
    String? inlineError;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
            return Center(
              heightFactor: 1,
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: Responsive.modalMaxWidth(context),
                  maxHeight: MediaQuery.sizeOf(context).height * 0.9,
                ),
                child: Padding(
                  padding: EdgeInsets.only(bottom: bottomInset),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const SizedBox(height: 10),
                      Container(
                        width: 40,
                        height: 4,
                        decoration: BoxDecoration(
                          color: AppColors.border,
                          borderRadius: BorderRadius.circular(999),
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(20, 14, 16, 12),
                        child: Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(9),
                              decoration: const BoxDecoration(
                                color: AppColors.primaryBg,
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(Icons.layers_rounded, color: AppColors.primary, size: 20),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isEditing ? "Edit Package" : "Add New Package",
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 17,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  const Text(
                                    "Fill these details to set up a plan for your customers.",
                                    style: TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            IconButton(
                              onPressed: isSaving ? null : () => Navigator.pop(ctx),
                              icon: const Icon(Icons.close_rounded, color: AppColors.textMuted),
                            ),
                          ],
                        ),
                      ),
                      const Divider(height: 1, color: AppColors.borderLight),
                      Flexible(
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (inlineError != null) ...[
                                AppInlineBanner(
                                  type: AppFeedbackType.error,
                                  title: "Check Package Details",
                                  message: inlineError!,
                                ),
                                const SizedBox(height: 14),
                              ],

                    // Package Type Toggle
                    Row(
                      children: [
                        Expanded(
                          child: InkWell(
                            onTap: () => setDialogState(() => packageType = "CABLE"),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              decoration: BoxDecoration(
                                color: packageType == "CABLE" ? AppColors.primary : AppColors.surfaceSecondary,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Icon(Icons.tv_rounded, size: 14, color: packageType == "CABLE" ? Colors.white : AppColors.textSecondary),
                                  const SizedBox(width: 6),
                                  Text(
                                    "Cable TV",
                                    style: TextStyle(
                                      color: packageType == "CABLE" ? Colors.white : AppColors.textSecondary,
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: InkWell(
                            onTap: () => setDialogState(() => packageType = "DTH"),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              decoration: BoxDecoration(
                                color: packageType == "DTH" ? AppColors.primary : AppColors.surfaceSecondary,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Icon(Icons.satellite_alt_rounded, size: 14, color: packageType == "DTH" ? Colors.white : AppColors.textSecondary),
                                  const SizedBox(width: 6),
                                  Text(
                                    "DTH",
                                    style: TextStyle(
                                      color: packageType == "DTH" ? Colors.white : AppColors.textSecondary,
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),

                    // Package Name
                    TextField(
                      controller: nameController,
                      textCapitalization: TextCapitalization.words,
                      style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.textPrimary, fontSize: 14),
                      decoration: InputDecoration(
                        labelText: "Package Name *",
                        hintText: "e.g. Basic Telugu, HD Super",
                        filled: true,
                        fillColor: AppColors.inputBg,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),

                    // Package Amount
                    TextField(
                      controller: priceController,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setDialogState(() {}),
                      style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.textPrimary, fontSize: 14),
                      decoration: InputDecoration(
                        labelText: "Monthly Price (₹) *",
                        hintText: "e.g. 250, 300",
                        prefixIcon: const Icon(Icons.currency_rupee_rounded, color: AppColors.primary, size: 18),
                        filled: true,
                        fillColor: AppColors.inputBg,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),

                    // MSO Wholesale Cost (Required)
                    TextField(
                      controller: msoController,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setDialogState(() {}),
                      style: const TextStyle(fontWeight: FontWeight.bold, color: Color(0xFFB45309), fontSize: 14),
                      decoration: InputDecoration(
                        labelText: "MSO Wholesale Cost (₹) *",
                        hintText: "e.g. 170, 200",
                        prefixIcon: const Icon(Icons.account_balance_wallet_outlined, color: Color(0xFFD97706), size: 18),
                        filled: true,
                        fillColor: AppColors.inputBg,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: Color(0xFFD97706), width: 1.5),
                        ),
                      ),
                    ),
                    Builder(builder: (_) {
                      final pVal = double.tryParse(priceController.text.trim()) ?? 0;
                      final mVal = double.tryParse(msoController.text.trim());
                      if (pVal <= 0 || mVal == null) return const SizedBox(height: 14);
                      final margin = pVal - mVal;
                      return Padding(
                        padding: const EdgeInsets.only(top: 8, bottom: 14),
                        child: Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: margin >= 0 ? const Color(0xFFF0FDF4) : const Color(0xFFFEF2F2),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: margin >= 0 ? const Color(0xFFBBF7D0) : const Color(0xFFFECACA),
                            ),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text(
                                "Your Margin / Month:",
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary),
                              ),
                              Text(
                                "${margin >= 0 ? '+' : ''}₹${margin.toStringAsFixed(margin % 1 == 0 ? 0 : 2)}",
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w900,
                                  color: margin >= 0 ? const Color(0xFF16A34A) : AppColors.danger,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }),

                    // Description
                    TextField(
                      controller: descController,
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 13),
                      decoration: InputDecoration(
                        labelText: "Description (Optional)",
                        hintText: "e.g. All Telugu channels + Sports",
                        filled: true,
                        fillColor: AppColors.inputBg,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                        ),
                      ),
                    ),

                    if (packageType.toUpperCase() == "CABLE") ...[
                      const SizedBox(height: 14),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF6FF),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFBFDBFE)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              spacing: 8,
                              runSpacing: 4,
                              children: [
                                const Text(
                                  "NXT Digital Packs (Auto-Recharge)",
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.bold,
                                    color: Color(0xFF1E3A8A),
                                  ),
                                ),
                                TextButton.icon(
                                  onPressed: () async {
                                    final picked = await _openNxtPlansPicker(context, selectedNxtPlans);
                                    if (picked != null) {
                                      setDialogState(() {
                                        selectedNxtPlans = picked;
                                        if (msoController.text.trim().isEmpty && picked.isNotEmpty) {
                                          final estCost = picked.fold<double>(0.0, (acc, p) {
                                            final lco = double.tryParse(p['lcoprice']?.toString() ?? '') ?? 0.0;
                                            final ncf = double.tryParse(p['ncfprice']?.toString() ?? '') ?? 0.0;
                                            return acc + lco + ncf;
                                          });
                                          if (estCost > 0) {
                                            msoController.text = estCost.toStringAsFixed(0);
                                          }
                                        }
                                      });
                                    }
                                  },
                                  icon: const Icon(Icons.add_link_rounded, size: 16),
                                  label: Text(selectedNxtPlans.isEmpty ? "Link Packs" : "Edit (${selectedNxtPlans.length})"),
                                  style: TextButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                    minimumSize: Size.zero,
                                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                  ),
                                ),
                              ],
                            ),
                            if (selectedNxtPlans.isEmpty)
                              const Text(
                                "Link Base + Local + Add-on NXT packs so 1 click recharges all of them.",
                                style: TextStyle(fontSize: 11, color: Color(0xFF3B82F6)),
                              )
                            else
                              Padding(
                                padding: const EdgeInsets.only(top: 6),
                                child: Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: selectedNxtPlans.map((p) {
                                    return Chip(
                                      label: Text(
                                        p['planname']?.toString() ?? p['planid']?.toString() ?? '',
                                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                                      ),
                                      deleteIcon: const Icon(Icons.close, size: 14),
                                      onDeleted: () {
                                        setDialogState(() {
                                          selectedNxtPlans.removeWhere((x) => x['planid'] == p['planid']);
                                        });
                                      },
                                      visualDensity: VisualDensity.compact,
                                      backgroundColor: Colors.white,
                                      side: const BorderSide(color: Color(0xFF93C5FD)),
                                    );
                                  }).toList(),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const Divider(height: 1, color: AppColors.borderLight),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 14),
                child: Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: isSaving ? null : () => Navigator.pop(ctx),
                        child: const Text("Cancel"),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      flex: 2,
                      child: ElevatedButton(
                        onPressed: isSaving
                            ? null
                            : () async {
                                final name = nameController.text.trim();
                                final price = priceController.text.trim();
                                final msoText = msoController.text.trim();
                                final parsedPrice = double.tryParse(price);
                                final parsedMso = double.tryParse(msoText);
                                if (name.isEmpty ||
                                    parsedPrice == null ||
                                    parsedPrice <= 0 ||
                                    parsedMso == null ||
                                    parsedMso < 0) {
                                  setDialogState(() {
                                    inlineError = "Enter a Package Name, Monthly Price, and MSO Wholesale Cost.";
                                  });
                                  return;
                                }

                                setDialogState(() {
                                  inlineError = null;
                                  isSaving = true;
                                });
                          try {
                            final resolvedAdmin = TenantQueries.resolveAdminId();
                            final saveMap = <String, dynamic>{
                              'packageName': name,
                              'packageAmount': price,
                              'msoAmount': parsedMso,
                              'packageType': packageType,
                              'description': descController.text.trim(),
                              'nxtPlans': packageType.toUpperCase() == "CABLE" ? selectedNxtPlans : [],
                              'operatorUid': resolvedAdmin,
                              'adminId': resolvedAdmin,
                              'userId': resolvedAdmin,
                              'operatorName': widget.operatorName,
                              'updatedAt': FieldValue.serverTimestamp(),
                            };

                            if (isEditing) {
                              await FirebaseFirestore.instance.collection('packages').doc(existingDoc.id).update(saveMap);
                            } else {
                              saveMap['createdAt'] = FieldValue.serverTimestamp();
                              await FirebaseFirestore.instance.collection('packages').add(saveMap);
                            }

                            SoundService.playSuccessSound();
                            if (ctx.mounted) Navigator.pop(ctx);
                            if (mounted) {
                              AppFeedback.success(
                                context,
                                isEditing
                                    ? "Package '$name' updated."
                                    : "Package '$name' is ready to use.",
                              );
                            }
                          } catch (e) {
                            setDialogState(() => isSaving = false);
                            if (mounted) {
                              AppFeedback.error(context, AppFeedback.friendlyError(e));
                            }
                          }
                        },
                        child: isSaving
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                              )
                            : Text(isEditing ? "Save Changes" : "Create Package"),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
},
        );
      },
    );
  }

  Future<List<Map<String, dynamic>>?> _openNxtPlansPicker(
    BuildContext context,
    List<Map<String, dynamic>> initialSelected,
  ) async {
    final Map<String, Map<String, dynamic>> selectedMap = {
      for (final p in initialSelected)
        if ((p['planid'] ?? '').toString().isNotEmpty) p['planid'].toString(): Map<String, dynamic>.from(p),
    };
    String search = "";
    String filterType = "ALL"; // ALL, BASE, PACKAGE
    List<NxtPlan>? loadedPlans;
    String? loadError;
    bool isLoading = true;
    bool startedFetch = false;

    return showModalBottomSheet<List<Map<String, dynamic>>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setPickerState) {
            if (!startedFetch) {
              startedFetch = true;
              NxtDigitalService.fetchPlans().then((plans) {
                if (ctx.mounted) {
                  setPickerState(() {
                    loadedPlans = plans;
                    isLoading = false;
                  });
                }
              }).catchError((e) {
                if (ctx.mounted) {
                  setPickerState(() {
                    loadError = e.toString().replaceFirst('Exception: ', '');
                    isLoading = false;
                  });
                }
              });
            }

            final filtered = (loadedPlans ?? []).where((p) {
              if (filterType == "BASE" && p.planType != "BASE") return false;
              if (filterType == "PACKAGE" && p.planType == "BASE") return false;
              if (search.isNotEmpty) {
                final q = search.toLowerCase();
                return p.planName.toLowerCase().contains(q) || p.planCode.toLowerCase().contains(q);
              }
              return true;
            }).toList();

            final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
            final sheetHeight = (MediaQuery.sizeOf(context).height * 0.90) - bottomInset;

            return Center(
              heightFactor: 1,
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: Responsive.modalMaxWidth(context),
                ),
                child: Padding(
                  padding: EdgeInsets.only(bottom: bottomInset),
                  child: SizedBox(
                    height: sheetHeight.clamp(320.0, MediaQuery.sizeOf(context).height * 0.92),
                    child: Column(
                      children: [
                        const SizedBox(height: 10),
                        Container(
                          width: 40,
                          height: 4,
                          decoration: BoxDecoration(
                            color: AppColors.border,
                            borderRadius: BorderRadius.circular(999),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 12, 12, 10),
                          child: Row(
                            children: [
                              const Expanded(
                                child: Text(
                                  "Select NXT Digital Packs",
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 17,
                                    fontWeight: FontWeight.w800,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                decoration: BoxDecoration(
                                  color: AppColors.primaryBg,
                                  borderRadius: BorderRadius.circular(999),
                                  border: Border.all(color: AppColors.primaryBorder),
                                ),
                                child: Text(
                                  "${selectedMap.length} selected",
                                  style: const TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.primary,
                                  ),
                                ),
                              ),
                              IconButton(
                                tooltip: "Refresh Packs",
                                icon: const Icon(Icons.refresh_rounded, size: 20, color: AppColors.textSecondary),
                                onPressed: isLoading
                                    ? null
                                    : () {
                                        setPickerState(() {
                                          isLoading = true;
                                          loadError = null;
                                        });
                                        NxtDigitalService.fetchPlans(forceRefresh: true).then((plans) {
                                          if (ctx.mounted) {
                                            setPickerState(() {
                                              loadedPlans = plans;
                                              isLoading = false;
                                            });
                                          }
                                        }).catchError((e) {
                                          if (ctx.mounted) {
                                            setPickerState(() {
                                              loadError = e.toString().replaceFirst('Exception: ', '');
                                              isLoading = false;
                                            });
                                          }
                                        });
                                      },
                              ),
                              IconButton(
                                tooltip: "Close",
                                icon: const Icon(Icons.close_rounded, size: 20, color: AppColors.textMuted),
                                onPressed: () => Navigator.pop(ctx),
                              ),
                            ],
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                          child: TextField(
                            onChanged: (v) => setPickerState(() => search = v.trim()),
                            decoration: const InputDecoration(
                              hintText: "Search pack name (e.g. Telugu, Local, FTA)...",
                              prefixIcon: Icon(Icons.search_rounded, size: 18),
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        SizedBox(
                          height: 36,
                          child: SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            child: Row(
                              children: [
                                for (final opt in [
                                  {'key': 'ALL', 'label': 'All (${loadedPlans?.length ?? 0})'},
                                  {'key': 'BASE', 'label': 'Base Packs'},
                                  {'key': 'PACKAGE', 'label': 'Add-on / Local'},
                                ])
                                  Padding(
                                    padding: const EdgeInsets.only(right: 8),
                                    child: ChoiceChip(
                                      label: Text(
                                        opt['label']!,
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: filterType == opt['key'] ? FontWeight.w700 : FontWeight.w500,
                                          color: filterType == opt['key'] ? Colors.white : AppColors.textPrimary,
                                        ),
                                      ),
                                      selected: filterType == opt['key'],
                                      selectedColor: AppColors.primary,
                                      backgroundColor: AppColors.surfaceSecondary,
                                      showCheckmark: false,
                                      side: BorderSide(
                                        color: filterType == opt['key'] ? AppColors.primary : AppColors.border,
                                      ),
                                      onSelected: (_) => setPickerState(() => filterType = opt['key']!),
                                      visualDensity: VisualDensity.compact,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Divider(height: 1, color: AppColors.borderLight),
                        Expanded(
                          child: isLoading
                              ? const Center(
                                  child: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      CircularProgressIndicator(),
                                      SizedBox(height: 10),
                                      Text(
                                        "Loading packs from NXT Portal...",
                                        style: TextStyle(fontSize: 12.5, color: AppColors.textSecondary),
                                      ),
                                    ],
                                  ),
                                )
                              : loadError != null
                                  ? Center(
                                      child: Padding(
                                        padding: const EdgeInsets.all(16),
                                        child: AppInlineBanner(
                                          type: AppFeedbackType.error,
                                          title: "Could Not Load Packs",
                                          message: loadError!,
                                        ),
                                      ),
                                    )
                                  : filtered.isEmpty
                                      ? const Center(
                                          child: Text(
                                            "No matching packs found.",
                                            style: TextStyle(color: AppColors.textSecondary, fontSize: 13),
                                          ),
                                        )
                                      : ListView.separated(
                                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                          itemCount: filtered.length,
                                          separatorBuilder: (_, __) => const Divider(height: 1, color: AppColors.borderLight),
                                          itemBuilder: (_, idx) {
                                            final plan = filtered[idx];
                                            final isChecked = selectedMap.containsKey(plan.planId);
                                            return CheckboxListTile(
                                              dense: true,
                                              visualDensity: const VisualDensity(horizontal: 0, vertical: -2),
                                              contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 0),
                                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                              tileColor: isChecked ? AppColors.primaryBg : Colors.transparent,
                                              value: isChecked,
                                              activeColor: AppColors.primary,
                                              title: Text(
                                                plan.planName,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontSize: 13,
                                                  fontWeight: FontWeight.w700,
                                                  color: AppColors.textPrimary,
                                                ),
                                              ),
                                              subtitle: Text(
                                                "${plan.planType} • ${plan.tariffPeriod}M • ₹${plan.totalLcoCost.toStringAsFixed(2)} • ${plan.numChannels} ch",
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontSize: 11,
                                                  color: AppColors.textSecondary,
                                                  fontFeatures: [FontFeature.tabularFigures()],
                                                ),
                                              ),
                                              onChanged: (checked) {
                                                setPickerState(() {
                                                  if (checked == true) {
                                                    selectedMap[plan.planId] = plan.toStorageMap();
                                                  } else {
                                                    selectedMap.remove(plan.planId);
                                                  }
                                                });
                                              },
                                            );
                                          },
                                        ),
                        ),
                        const Divider(height: 1, color: AppColors.borderLight),
                        SafeArea(
                          top: false,
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                            child: Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton(
                                    onPressed: () => Navigator.pop(ctx),
                                    child: const Text("Cancel"),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  flex: 2,
                                  child: ElevatedButton(
                                    onPressed: () => Navigator.pop(ctx, selectedMap.values.toList()),
                                    child: Text(
                                      selectedMap.isEmpty
                                          ? "Save Selection"
                                          : "Save Selection (${selectedMap.length})",
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _confirmDeletePackage(DocumentSnapshot pkgDoc, String pkgName) async {
    final confirmed = await AppConfirmDialog.show(
      context,
      icon: Icons.delete_outline_rounded,
      title: "Delete Package?",
      message: "Remove '$pkgName' from your plans? Existing customer balances will not change.",
      confirmLabel: "Delete",
      isDestructive: true,
    );
    if (confirmed != true) return;
    try {
      await FirebaseFirestore.instance.collection('packages').doc(pkgDoc.id).delete();
      if (mounted) {
        AppFeedback.info(context, "Package '$pkgName' deleted.");
      }
    } catch (e) {
      if (mounted) {
        AppFeedback.error(context, AppFeedback.friendlyError(e));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, color: AppColors.textPrimary, size: 20),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          "My Packages",
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          PrimaryAddButton(
            label: "Add Plan",
            onTap: () => _showAddEditPackageDialog(),
          ),
        ],
      ),
      body: StreamBuilder<QuerySnapshot>(
        stream: TenantQueries.packagesStream(),
        builder: (context, pkgSnap) {
          if (pkgSnap.hasError) {
            return Center(child: Text("Error loading packages: ${pkgSnap.error}"));
          }
          if (!pkgSnap.hasData) {
            return const SkeletonListPlaceholder(itemCount: 5, cardHeight: 82);
          }

          final pkgDocs = pkgSnap.data!.docs;

          final filteredDocs = pkgDocs.where((d) {
            final data = d.data() as Map<String, dynamic>;
            final name = (data['packageName'] ?? data['name'] ?? "").toString().toLowerCase();
            return name.contains(_searchQuery.toLowerCase());
          }).toList();

          return Column(
            children: [
              // Search & Info Bar
              Container(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                decoration: const BoxDecoration(
                  color: Colors.white,
                  border: Border(bottom: BorderSide(color: AppColors.border)),
                ),
                child: Column(
                  children: [
                    TextField(
                      onChanged: (val) => setState(() => _searchQuery = val.trim()),
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5),
                      decoration: InputDecoration(
                        hintText: "Search your packages...",
                        hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                        prefixIcon: const Icon(Icons.search, color: AppColors.textMuted, size: 20),
                        filled: true,
                        fillColor: AppColors.inputBg,
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          "${filteredDocs.length} Total Plans",
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.textSecondary),
                        ),
                        Text(
                          "Operator: ${widget.operatorName}",
                          style: const TextStyle(fontSize: 11, color: AppColors.primary, fontWeight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ],
                ),
              ),

              // Package List
              Expanded(
                child: filteredDocs.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(Icons.layers_outlined, size: 48, color: AppColors.textMuted),
                            const SizedBox(height: 12),
                            Text(
                              _searchQuery.isNotEmpty ? "No plans match '$_searchQuery'" : "No packages created yet",
                              style: const TextStyle(color: AppColors.textMuted, fontSize: 14),
                            ),
                            const SizedBox(height: 16),
                            ElevatedButton.icon(
                              onPressed: () => _showAddEditPackageDialog(),
                              icon: const Icon(Icons.add, size: 18),
                              label: const Text("Create First Package"),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppColors.primary,
                                foregroundColor: Colors.white,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                            ),
                          ],
                        ),
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: filteredDocs.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 12),
                        itemBuilder: (context, index) {
                          final doc = filteredDocs[index];
                          final data = doc.data() as Map<String, dynamic>;
                          final name = (data['packageName'] ?? data['name'] ?? 'Unnamed Plan').toString();
                          final price = (data['packageAmount'] ?? data['price'] ?? '0').toString();
                          final msoVal = double.tryParse((data['msoAmount'] ?? data['msoCost'] ?? '0').toString()) ?? 0;
                          final priceVal = double.tryParse(price) ?? 0;
                          final marginVal = priceVal - msoVal;
                          final type = (data['packageType'] ?? data['type'] ?? 'CABLE').toString();
                          final desc = data['description']?.toString() ?? "";

                          return Container(
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(color: AppColors.border),
                              boxShadow: AppColors.cardShadow,
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(12),
                                  decoration: BoxDecoration(
                                    color: AppColors.primaryBg,
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(color: AppColors.primaryBorder),
                                  ),
                                  child: Icon(
                                    type.toUpperCase() == "DTH" ? Icons.satellite_alt_rounded : Icons.tv_rounded,
                                    color: AppColors.primary,
                                    size: 22,
                                  ),
                                ),
                                const SizedBox(width: 14),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Expanded(
                                            child: Text(
                                              name,
                                              style: const TextStyle(
                                                fontWeight: FontWeight.bold,
                                                fontSize: 15,
                                                color: AppColors.textPrimary,
                                              ),
                                            ),
                                          ),
                                          Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                            decoration: BoxDecoration(
                                              color: const Color(0xFFF0FDF4),
                                              borderRadius: BorderRadius.circular(8),
                                              border: Border.all(color: const Color(0xFFBBF7D0)),
                                            ),
                                            child: Text(
                                              "₹$price /mo",
                                              style: const TextStyle(
                                                fontWeight: FontWeight.w900,
                                                fontSize: 13,
                                                color: Color(0xFF16A34A),
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 4),
                                      Wrap(
                                        spacing: 6,
                                        runSpacing: 4,
                                        crossAxisAlignment: WrapCrossAlignment.center,
                                        children: [
                                          Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                            decoration: BoxDecoration(
                                              color: AppColors.surfaceSecondary,
                                              borderRadius: BorderRadius.circular(4),
                                            ),
                                            child: Text(
                                              type.toUpperCase(),
                                              style: const TextStyle(
                                                fontSize: 10,
                                                fontWeight: FontWeight.bold,
                                                color: AppColors.textSecondary,
                                              ),
                                            ),
                                          ),
                                          Text(
                                            "MSO: ₹${msoVal.toInt()} • Margin: +₹${marginVal.toInt()}",
                                            style: const TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w700,
                                              color: Color(0xFFB45309),
                                            ),
                                          ),
                                          if ((data['nxtPlans'] is List) && (data['nxtPlans'] as List).isNotEmpty)
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFEFF6FF),
                                                borderRadius: BorderRadius.circular(4),
                                                border: Border.all(color: const Color(0xFFBFDBFE)),
                                              ),
                                              child: Text(
                                                "NXT: ${(data['nxtPlans'] as List).length} packs",
                                                style: const TextStyle(
                                                  fontSize: 10,
                                                  fontWeight: FontWeight.bold,
                                                  color: Color(0xFF1D4ED8),
                                                ),
                                              ),
                                            ),
                                          if (desc.isNotEmpty)
                                            Text(
                                              desc,
                                              style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 8),
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18, color: AppColors.textSecondary),
                                  tooltip: "Edit Package",
                                  onPressed: () => _showAddEditPackageDialog(existingDoc: doc),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.delete_outline_rounded, size: 18, color: AppColors.danger),
                                  tooltip: "Delete Package",
                                  onPressed: () => _confirmDeletePackage(doc, name),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ],
          );
        },
      ),
    );
  }
}
