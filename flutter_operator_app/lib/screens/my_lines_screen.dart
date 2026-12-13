import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import '../models/customer.dart';
import '../services/sound_service.dart';
import '../services/tenant_queries.dart';
import '../theme/app_theme.dart';
import '../widgets/app_confirm_dialog.dart';
import '../widgets/app_feedback.dart';
import '../widgets/primary_add_button.dart';
import '../widgets/skeleton_loader.dart';
import 'line_design_screen.dart';

class MyLinesScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;

  const MyLinesScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
  });

  @override
  State<MyLinesScreen> createState() => _MyLinesScreenState();
}

class _MyLinesScreenState extends State<MyLinesScreen> {
  String _searchQuery = "";

  void _showAddEditLineDialog({DocumentSnapshot? existingDoc}) {
    final isEditing = existingDoc != null;
    final initialName = isEditing ? (existingDoc.data() as Map<String, dynamic>)['name']?.toString() ?? "" : "";
    final controller = TextEditingController(text: initialName);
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
                              child: const Icon(Icons.alt_route_rounded, color: AppColors.primary, size: 20),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isEditing ? "Edit Line" : "Add New Line",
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
                                    "Enter the area or street name for this line.",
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
                      Padding(
                        padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (inlineError != null) ...[
                              AppInlineBanner(
                                type: AppFeedbackType.error,
                                title: "Line Name Needed",
                                message: inlineError!,
                              ),
                              const SizedBox(height: 14),
                            ],
                            TextField(
                              controller: controller,
                              autofocus: true,
                              textCapitalization: TextCapitalization.characters,
                              style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.textPrimary, fontSize: 14),
                              decoration: const InputDecoration(
                                labelText: "Line / Area Name *",
                                hintText: "e.g. LINE-10, MAIN ROAD, TEMPLE ST",
                                prefixIcon: Icon(Icons.location_on_outlined, color: AppColors.primary, size: 20),
                              ),
                            ),
                          ],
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
                                          final name = controller.text.trim();
                                          if (name.isEmpty) {
                                            setDialogState(() {
                                              inlineError = "Enter a Line or Area name before saving.";
                                            });
                                            return;
                                          }

                                          setDialogState(() {
                                            inlineError = null;
                                            isSaving = true;
                                          });
                                          try {
                                            if (isEditing) {
                                              final oldName = initialName;
                                              await FirebaseFirestore.instance.collection('areas').doc(existingDoc.id).update({
                                                'name': name,
                                                'updatedAt': FieldValue.serverTimestamp(),
                                              });

                                              if (oldName.isNotEmpty && oldName != name) {
                                                final custs = await FirebaseFirestore.instance
                                                    .collection('customers')
                                                    .where('area', isEqualTo: oldName)
                                                    .get();
                                                final batch = FirebaseFirestore.instance.batch();
                                                for (var c in custs.docs) {
                                                  batch.update(c.reference, {'area': name});
                                                }
                                                await batch.commit();
                                              }
                                            } else {
                                              final resolvedAdmin = TenantQueries.resolveAdminId();
                                              await FirebaseFirestore.instance.collection('areas').add({
                                                'name': name,
                                                'operatorUid': resolvedAdmin,
                                                'adminId': resolvedAdmin,
                                                'userId': resolvedAdmin,
                                                'operatorName': widget.operatorName,
                                                'createdAt': FieldValue.serverTimestamp(),
                                              });
                                            }

                                            SoundService.playSuccessSound();
                                            if (ctx.mounted) Navigator.pop(ctx);
                                            if (!mounted) return;
                                            AppFeedback.success(
                                              this.context,
                                              isEditing ? "Line updated." : "Line '$name' added.",
                                            );
                                          } catch (e) {
                                            if (ctx.mounted) setDialogState(() => isSaving = false);
                                            if (!mounted) return;
                                            AppFeedback.error(this.context, AppFeedback.friendlyError(e));
                                          }
                                        },
                                  child: isSaving
                                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                                      : Text(isEditing ? "Save Changes" : "Create Line"),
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

  Future<void> _confirmDeleteLine(DocumentSnapshot areaDoc, String lineName, int customerCount) async {
    final confirmed = await AppConfirmDialog.show(
      context,
      icon: Icons.delete_outline_rounded,
      title: "Delete Line?",
      message: customerCount > 0
          ? "Line '$lineName' has $customerCount customers. Deleting it will leave them without an assigned line."
          : "Remove line '$lineName' from your locations?",
      confirmLabel: "Delete",
      isDestructive: true,
    );
    if (confirmed != true) return;
    try {
      await FirebaseFirestore.instance.collection('areas').doc(areaDoc.id).delete();
      if (mounted) {
        AppFeedback.info(context, "Line '$lineName' deleted.");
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
          "My Lines (Locations)",
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
        ),
        actions: [
          PrimaryAddButton(
            label: "Add Line",
            onTap: () => _showAddEditLineDialog(),
          ),
        ],
      ),
      body: StreamBuilder<QuerySnapshot>(
        stream: TenantQueries.areasStream(),
        builder: (context, areaSnap) {
          if (areaSnap.hasError) {
            return Center(child: Text("Error loading lines: ${areaSnap.error}"));
          }
          if (!areaSnap.hasData) {
            return const SkeletonListPlaceholder(itemCount: 5, cardHeight: 82);
          }

          final areaDocs = areaSnap.data!.docs;

          return StreamBuilder<QuerySnapshot>(
            stream: TenantQueries.customersStream(),
            builder: (context, custSnap) {
              final customers = custSnap.hasData
                  ? custSnap.data!.docs.map((d) => Customer.fromFirestore(d)).toList()
                  : <Customer>[];

              // Filter by search query
              final filteredDocs = areaDocs.where((d) {
                final name = (d.data() as Map<String, dynamic>)['name']?.toString().toLowerCase() ?? "";
                return name.contains(_searchQuery.toLowerCase());
              }).toList();

              // Sort lines alphabetically
              filteredDocs.sort((a, b) {
                final nameA = (a.data() as Map<String, dynamic>)['name']?.toString() ?? "";
                final nameB = (b.data() as Map<String, dynamic>)['name']?.toString() ?? "";
                return nameA.compareTo(nameB);
              });

              return Column(
                children: [
                  // Search Bar & Summary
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
                            hintText: "Search your lines...",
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
                              "${filteredDocs.length} Total Lines",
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

                  // Line Cards List
                  Expanded(
                    child: filteredDocs.isEmpty
                        ? Center(
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                const Icon(Icons.alt_route_rounded, size: 48, color: AppColors.textMuted),
                                const SizedBox(height: 12),
                                Text(
                                  _searchQuery.isNotEmpty ? "No lines match '$_searchQuery'" : "No lines created yet",
                                  style: const TextStyle(color: AppColors.textMuted, fontSize: 14),
                                ),
                                const SizedBox(height: 16),
                                ElevatedButton.icon(
                                  onPressed: () => _showAddEditLineDialog(),
                                  icon: const Icon(Icons.add, size: 18),
                                  label: const Text("Create First Line"),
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
                            separatorBuilder: (_, __) => const SizedBox(height: 10),
                            itemBuilder: (context, index) {
                              final doc = filteredDocs[index];
                              final data = doc.data() as Map<String, dynamic>;
                              final lineName = data['name']?.toString() ?? doc.id;
                              final custCount = customers.where((c) => c.area.trim().toLowerCase() == lineName.trim().toLowerCase()).length;

                              return Container(
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(color: AppColors.border),
                                  boxShadow: AppColors.cardShadow,
                                ),
                                child: Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(10),
                                      decoration: BoxDecoration(
                                        color: AppColors.primaryBg,
                                        borderRadius: BorderRadius.circular(10),
                                        border: Border.all(color: AppColors.primaryBorder),
                                      ),
                                      child: const Icon(Icons.location_on_rounded, color: AppColors.primary, size: 20),
                                    ),
                                    const SizedBox(width: 14),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            lineName,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 14.5,
                                              color: AppColors.textPrimary,
                                            ),
                                          ),
                                          const SizedBox(height: 5),
                                          Wrap(
                                            spacing: 8,
                                            runSpacing: 6,
                                            crossAxisAlignment: WrapCrossAlignment.center,
                                            children: [
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                decoration: BoxDecoration(
                                                  color: custCount > 0 ? const Color(0xFFF0FDF4) : AppColors.surfaceSecondary,
                                                  borderRadius: BorderRadius.circular(6),
                                                ),
                                                child: Text(
                                                  "$custCount Customers",
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.bold,
                                                    color: custCount > 0 ? const Color(0xFF16A34A) : AppColors.textMuted,
                                                  ),
                                                ),
                                              ),
                                              InkWell(
                                                onTap: () {
                                                  Navigator.push(
                                                    context,
                                                    MaterialPageRoute(
                                                      builder: (_) => LineDesignScreen(
                                                        operatorName: widget.operatorName,
                                                        operatorUid: widget.operatorUid,
                                                        initialLineName: lineName,
                                                      ),
                                                    ),
                                                  );
                                                },
                                                borderRadius: BorderRadius.circular(6),
                                                child: Container(
                                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                                  decoration: BoxDecoration(
                                                    color: const Color(0xFFEFF6FF),
                                                    borderRadius: BorderRadius.circular(6),
                                                    border: Border.all(color: const Color(0xFFBFDBFE)),
                                                  ),
                                                  child: const Row(
                                                    mainAxisSize: MainAxisSize.min,
                                                    children: [
                                                      Icon(Icons.account_tree_rounded, size: 12, color: Color(0xFF2563EB)),
                                                      SizedBox(width: 4),
                                                      Text(
                                                        "Fiber Map",
                                                        style: TextStyle(
                                                          fontSize: 11,
                                                          fontWeight: FontWeight.bold,
                                                          color: Color(0xFF1D4ED8),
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
                                    IconButton(
                                      icon: const Icon(Icons.edit_outlined, size: 18, color: AppColors.textSecondary),
                                      tooltip: "Edit Line",
                                      padding: const EdgeInsets.all(6),
                                      constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
                                      onPressed: () => _showAddEditLineDialog(existingDoc: doc),
                                    ),
                                    IconButton(
                                      icon: const Icon(Icons.delete_outline_rounded, size: 18, color: AppColors.danger),
                                      tooltip: "Delete Line",
                                      onPressed: () => _confirmDeleteLine(doc, lineName, custCount),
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
          );
        },
      ),
    );
  }
}

