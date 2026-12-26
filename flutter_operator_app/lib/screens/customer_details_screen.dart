import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/bill_pdf_service.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
import '../utils/nxt_renewal_helper.dart';
import '../widgets/app_feedback.dart';
import '../widgets/action_modals.dart';
import '../widgets/nxt_digital_modals.dart';
import '../widgets/optical_power_modal.dart';
import 'customer_ledger_screen.dart';

class CustomerDetailsScreen extends StatefulWidget {
  final Customer customer;
  final String operatorName;
  final String operatorUid;
  final List<Customer> allCustomers;
  final List<CablePackage> packages;

  const CustomerDetailsScreen({
    super.key,
    required this.customer,
    required this.operatorName,
    required this.operatorUid,
    required this.allCustomers,
    required this.packages,
  });

  @override
  State<CustomerDetailsScreen> createState() => _CustomerDetailsScreenState();
}

class _CustomerDetailsScreenState extends State<CustomerDetailsScreen> {
  @override
  Widget build(BuildContext context) {
    return StreamBuilder<DocumentSnapshot>(
      stream: FirebaseFirestore.instance
          .collection('customers')
          .doc(widget.customer.id)
          .snapshots(),
      builder: (context, snapshot) {
        final cust = snapshot.hasData && snapshot.data!.exists
            ? Customer.fromFirestore(snapshot.data!)
            : widget.customer;

        final resolvedAdminId =
            cust.adminId.isNotEmpty ? cust.adminId : widget.operatorUid;

        return StreamBuilder<DocumentSnapshot>(
          stream: resolvedAdminId.isNotEmpty
              ? FirebaseFirestore.instance
                  .collection('tenants')
                  .doc(resolvedAdminId)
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

        final currency = NumberFormat('#,##,###');
        final hasRecharge = cust.expiryDate != null;
        final expStr = hasRecharge
            ? DateFormat('dd MMM yyyy').format(cust.expiryDate!)
            : 'Not Recharged';
        final isExpired = hasRecharge && cust.expiryDate!.isBefore(DateTime.now());

        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: Colors.white,
            elevation: 0,
            leading: IconButton(
              icon: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary),
              onPressed: () => Navigator.pop(context),
            ),
            title: const Text(
              "Customer Profile",
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
            ),
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: Center(
                  child: InkWell(
                    onTap: () {
                      HapticFeedback.lightImpact();
                      WhatsAppService.makeCall(cust.mobile);
                    },
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFCBD5E1)),
                      ),
                      child: const Icon(Icons.call_rounded, size: 18, color: AppColors.primaryDark),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: Center(
                  child: InkWell(
                    onTap: () {
                      HapticFeedback.lightImpact();
                      final msg = WhatsAppService.getReminderMessage(
                        customerName: cust.name,
                        customerId: cust.displayId,
                        customerDocId: cust.id,
                        expiryDate: cust.expiryDate,
                        balanceAmount: cust.balanceAmount,
                      );
                      WhatsAppService.sendWhatsApp(mobile: cust.mobile, message: msg);
                    },
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0FDF4),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFBBF7D0)),
                      ),
                      child: const Icon(Icons.chat_bubble_rounded, size: 17, color: Color(0xFF16A34A)),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Center(
                  child: InkWell(
                    onTap: () => ActionModals.showEditCustomerModal(context, customer: cust),
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: AppColors.primaryBg,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: AppColors.primaryBorder),
                      ),
                      child: const Icon(Icons.edit_rounded, size: 18, color: AppColors.primary),
                    ),
                  ),
                ),
              ),
            ],
          ),
          body: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // 1. CableKhata Navy-Teal Subscriber Hero Card (Identity + Due + Expiry)
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [Color(0xFF0B192C), Color(0xFF0F2A44), Color(0xFF0D9488)],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(22),
                    boxShadow: [
                      BoxShadow(
                        color: AppColors.primaryDark.withValues(alpha: 0.24),
                        blurRadius: 16,
                        offset: const Offset(0, 6),
                      ),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.center,
                        children: [
                          CircleAvatar(
                            radius: 24,
                            backgroundColor: Colors.white,
                            child: Text(
                              cust.name.isNotEmpty ? cust.name[0].toUpperCase() : 'C',
                              style: const TextStyle(
                                color: AppColors.primaryDark,
                                fontWeight: FontWeight.w900,
                                fontSize: 20,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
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
                                          fontWeight: FontWeight.w800,
                                          fontSize: 17.5,
                                          color: Colors.white,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: !hasRecharge
                                            ? Colors.white.withValues(alpha: 0.16)
                                            : (isExpired
                                                ? const Color(0xFFFEE2E2)
                                                : const Color(0xFFA7F3D0)),
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        !hasRecharge
                                            ? "NEW"
                                            : (isExpired ? "EXPIRED" : "ACTIVE"),
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w900,
                                          color: !hasRecharge
                                              ? Colors.white
                                              : (isExpired ? AppColors.danger : const Color(0xFF065F46)),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  [
                                    "ID: ${cust.displayId}",
                                    if (cust.mobile.isNotEmpty) cust.mobile,
                                    if (cust.area.isNotEmpty) cust.area,
                                  ].join(" • "),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white70,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w500,
                                    fontFeatures: [FontFeature.tabularFigures()],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),
                      // Glassmorphic Due & Expiry Split
                      Row(
                        children: [
                          Expanded(
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.11),
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        cust.balanceAmount > 0 ? "Due Balance" : "Balance",
                                        style: const TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
                                          color: Colors.white70,
                                        ),
                                      ),
                                      Icon(
                                        Icons.currency_rupee_rounded,
                                        size: 14,
                                        color: cust.balanceAmount > 0
                                            ? const Color(0xFFFDA4AF)
                                            : const Color(0xFF6EE7B7),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    "₹${currency.format(cust.balanceAmount.toInt())}",
                                    style: TextStyle(
                                      fontSize: 21,
                                      fontWeight: FontWeight.w900,
                                      color: cust.balanceAmount > 0
                                          ? const Color(0xFFFECDD3)
                                          : const Color(0xFFA7F3D0),
                                      fontFeatures: const [FontFeature.tabularFigures()],
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    cust.balanceAmount > 0 ? "Pending Payment" : "All Clear",
                                    style: const TextStyle(fontSize: 10.5, color: Colors.white70),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.11),
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        "Expiry Date",
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
                                          color: Colors.white70,
                                        ),
                                      ),
                                      Icon(
                                        Icons.calendar_today_rounded,
                                        size: 13,
                                        color: Color(0xFF99F6E4),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 5),
                                  Text(
                                    expStr,
                                    style: TextStyle(
                                      fontSize: 15.5,
                                      fontWeight: FontWeight.w900,
                                      color: isExpired ? const Color(0xFFFECDD3) : Colors.white,
                                      fontFeatures: const [FontFeature.tabularFigures()],
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    !hasRecharge
                                        ? "No Active Pack"
                                        : (isExpired ? "Package Expired" : "Valid Subscription"),
                                    style: const TextStyle(fontSize: 10.5, color: Colors.white70),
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
                const SizedBox(height: 12),

                // 2. Primary 3-Button Quick Action Bar (Recharge, Collect, Ledger)
                Row(
                  children: [
                    Expanded(
                      child: Builder(builder: (_) {
                        final renewal = NxtRenewalEligibility.evaluateCustomer(cust);
                        final isLocked = renewal.action == NxtRenewalAction.locked;
                        return _buildPrimaryTile(
                          label: renewal.label,
                          icon: isLocked ? Icons.lock_clock_rounded : Icons.bolt_rounded,
                          gradient: isLocked
                              ? const [Color(0xFF94A3B8), Color(0xFF64748B)]
                              : const [Color(0xFF0D9488), Color(0xFF10B981)],
                          bgColor: isLocked ? const Color(0xFFF1F5F9) : const Color(0xFFF0FDFA),
                          borderColor: isLocked ? const Color(0xFFCBD5E1) : const Color(0xFF99F6E4),
                          textColor: isLocked ? const Color(0xFF64748B) : const Color(0xFF0F766E),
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
                              allCustomers: widget.allCustomers,
                              packages: widget.packages,
                              operatorName: widget.operatorName,
                              operatorUid: widget.operatorUid,
                              preSelectedCustomer: cust,
                            );
                          },
                        );
                      }),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _buildPrimaryTile(
                        label: "Collect",
                        icon: Icons.currency_rupee_rounded,
                        gradient: const [Color(0xFF0F2A44), Color(0xFF1E40AF)],
                        bgColor: const Color(0xFFF1F5F9),
                        borderColor: const Color(0xFFCBD5E1),
                        textColor: AppColors.primaryDark,
                        onTap: () {
                          ActionModals.showCollectModal(
                            context,
                            allCustomers: widget.allCustomers,
                            operatorName: widget.operatorName,
                            operatorUid: widget.operatorUid,
                            preSelectedCustomer: cust,
                          );
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _buildPrimaryTile(
                        label: "Ledger",
                        icon: Icons.menu_book_rounded,
                        gradient: const [Color(0xFF0284C7), Color(0xFF0D9488)],
                        bgColor: const Color(0xFFF0F9FF),
                        borderColor: const Color(0xFFBAE6FD),
                        textColor: const Color(0xFF0369A1),
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => CustomerLedgerScreen(
                                initialCustomer: cust,
                                operatorName: widget.operatorName,
                                operatorUid: widget.operatorUid,
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),

                // 3. Box & Technical Info Card
                Container(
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
                      const Row(
                        children: [
                          Icon(Icons.tv_rounded, color: AppColors.primary, size: 20),
                          SizedBox(width: 8),
                          Text(
                            "Box & Connection Details",
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.bold,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),
                      _buildInfoRow(
                        "STB ID (Set Top Box):",
                        cust.stbId?.isNotEmpty == true ? cust.stbId! : "Not Assigned",
                        canCopy: true,
                        onCopy: () {
                          final val = cust.stbId ?? '';
                          if (val.isNotEmpty && val != '0') {
                            Clipboard.setData(ClipboardData(text: val));
                            AppFeedback.success(
                              context,
                              "STB ID copied: $val",
                              duration: const Duration(seconds: 2),
                            );
                          }
                        },
                      ),
                      const Divider(height: 18),
                      _buildInfoRow(
                        "STB VC Number (Smart Card):",
                        cust.gtplId?.isNotEmpty == true ? cust.gtplId! : "Not Assigned",
                        canCopy: true,
                        onCopy: () {
                          final val = cust.gtplId ?? '';
                          if (val.isNotEmpty && val != '0') {
                            Clipboard.setData(ClipboardData(text: val));
                            AppFeedback.success(
                              context,
                              "VC Number copied: $val",
                              duration: const Duration(seconds: 2),
                            );
                          }
                        },
                      ),
                      const Divider(height: 18),
                      _buildInfoRow("Assigned Area / Line:", cust.area.isNotEmpty ? cust.area : "Not Set"),
                      if (cust.isDthCustomer) ...[
                        const Divider(height: 18),
                        _buildInfoRow(
                          "DTH Location:",
                          cust.dthLocationSummary.isNotEmpty ? cust.dthLocationSummary : "Not Set",
                        ),
                        if (cust.landmark != null && cust.landmark!.trim().isNotEmpty) ...[
                          const Divider(height: 18),
                          _buildInfoRow("Landmark:", cust.landmark!.trim()),
                        ],
                      ],
                      if (cust.fiberBoxName != null && cust.fiberBoxName!.isNotEmpty) ...[
                        const Divider(height: 18),
                        _buildInfoRow(
                          "Fiber Box & Port:",
                          "${cust.fiberBoxName} • Port #${cust.fiberPortIndex ?? 1}",
                        ),
                      ],
                      const Divider(height: 18),
                      _buildInfoRow(
                        "Last Recharged:",
                        cust.lastRechargeDate != null
                            ? DateFormat('dd MMM yyyy, hh:mm a').format(cust.lastRechargeDate!)
                            : "Not Recharged Yet",
                      ),
                    ],
                  ),
                ),
                // 3B. Optical Power Card (Node / Receiver) - hidden for DTH / DishTV customers
                if (!cust.isDthCustomer) ...[
                  const SizedBox(height: 16),
                  _buildOpticalPowerCard(context, cust),
                ],
                const SizedBox(height: 20),

                // 4. Secondary Actions & Services
                const Text(
                  "MORE ACTIONS & SERVICES",
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.1,
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 8),

                if (isPayLinkReady) ...[
                  Container(
                    decoration: BoxDecoration(
                      color: const Color(0xFFF0FDF4),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFFBBF7D0)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: InkWell(
                            borderRadius: const BorderRadius.horizontal(
                              left: Radius.circular(14),
                            ),
                            onTap: () async {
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
                            child: const Padding(
                              padding: EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 13,
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.send_to_mobile_rounded,
                                    color: Color(0xFF16A34A),
                                    size: 20,
                                  ),
                                  SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          "Share Payment Link (WhatsApp)",
                                          style: TextStyle(
                                            fontSize: 13.5,
                                            fontWeight: FontWeight.bold,
                                            color: AppColors.textPrimary,
                                          ),
                                        ),
                                        Text(
                                          "Send customer's personal online pay link",
                                          style: TextStyle(
                                            fontSize: 11,
                                            color: AppColors.textSecondary,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: "Copy Payment Link",
                          icon: const Icon(
                            Icons.copy_rounded,
                            size: 18,
                            color: Color(0xFF15803D),
                          ),
                          onPressed: () async {
                            final url = WhatsAppService.getCustomerPayUrl(cust.id);
                            await Clipboard.setData(ClipboardData(text: url));
                            if (context.mounted) {
                              AppFeedback.success(
                                context,
                                "Payment link copied for ${cust.name}",
                              );
                            }
                          },
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                ],

                _buildActionButton(
                  title: "Monthly Bill PDF",
                  subtitle: "View payments & generate official monthly bill PDF",
                  icon: Icons.picture_as_pdf_rounded,
                  iconColor: const Color(0xFF059669),
                  bgColor: const Color(0xFFF0FDF4),
                  borderColor: const Color(0xFFBBF7D0),
                  onTap: () {
                    BillPdfService.showCustomerPaymentsBillSelectorModal(
                      context,
                      customer: cust,
                      operatorName: widget.operatorName,
                    );
                  },
                ),
                const SizedBox(height: 10),

                if (!cust.isDthCustomer) ...[
                  _buildActionButton(
                    title: "Optical Power & History",
                    subtitle: "Record node/receiver dBm (-6 Good, -10 Low, -12 Critical)",
                    icon: Icons.settings_input_antenna_rounded,
                    iconColor: const Color(0xFF0284C7),
                    bgColor: const Color(0xFFF0F9FF),
                    borderColor: const Color(0xFFBAE6FD),
                    onTap: () {
                      OpticalPowerModal.show(
                        context,
                        customer: cust,
                        operatorName: widget.operatorName,
                      );
                    },
                  ),
                  const SizedBox(height: 10),
                ],

                _buildActionButton(
                  title: "+ Extra Due / Service Charge",
                  subtitle: "Add wire repair, remote, or technician charges",
                  icon: Icons.add_circle_outline_rounded,
                  iconColor: const Color(0xFFD97706),
                  bgColor: const Color(0xFFFEFCE8),
                  borderColor: const Color(0xFFFEF08A),
                  onTap: () {
                    ActionModals.showExtraDueModal(
                      context,
                      allCustomers: widget.allCustomers,
                      operatorName: widget.operatorName,
                      operatorUid: widget.operatorUid,
                      preSelectedCustomer: cust,
                    );
                  },
                ),
                const SizedBox(height: 10),

                if (!cust.isDthCustomer) ...[
                  _buildActionButton(
                    title: "Refresh STB (NXT Digital)",
                    subtitle: "Send instant satellite rehit / activation signal to TV box",
                    icon: Icons.bolt_rounded,
                    iconColor: const Color(0xFF2563EB),
                    bgColor: const Color(0xFFEFF6FF),
                    borderColor: const Color(0xFFBFDBFE),
                    onTap: () {
                      final targetId = cust.stbId?.isNotEmpty == true
                          ? cust.stbId!
                          : (cust.gtplId?.isNotEmpty == true ? cust.gtplId! : '');
                      NxtDigitalModals.showRetrackModal(
                        context,
                        deviceId: targetId,
                        customerName: cust.name,
                      );
                    },
                  ),
                  const SizedBox(height: 10),
                  _buildActionButton(
                    title: "Send Payment OSD on TV",
                    subtitle: "Show pay subscription reminder directly on subscriber TV",
                    icon: Icons.tv_rounded,
                    iconColor: const Color(0xFFEA580C),
                    bgColor: const Color(0xFFFFF7ED),
                    borderColor: const Color(0xFFFED7AA),
                    onTap: () {
                      final targetId = cust.stbId?.isNotEmpty == true
                          ? cust.stbId!
                          : (cust.gtplId?.isNotEmpty == true ? cust.gtplId! : '');
                      NxtDigitalModals.showOsdModal(
                        context,
                        deviceId: targetId,
                        customerName: cust.name,
                      );
                    },
                  ),
                  const SizedBox(height: 10),
                ],

                _buildActionButton(
                  title: "Edit Customer Details",
                  subtitle: "Change STB ID, VC Number, Area/Line, Mobile, Expiry",
                  icon: Icons.edit_note_rounded,
                  iconColor: const Color(0xFF7C3AED),
                  bgColor: const Color(0xFFF5F3FF),
                  borderColor: const Color(0xFFDDD6FE),
                  onTap: () {
                    ActionModals.showEditCustomerModal(context, customer: cust);
                  },
                ),
                const SizedBox(height: 10),

                _buildActionButton(
                  title: "Register Complaint",
                  subtitle: "Log cable cut, no signal, or box glitch issue",
                  icon: Icons.support_agent_rounded,
                  iconColor: const Color(0xFFDC2626),
                  bgColor: const Color(0xFFFEF2F2),
                  borderColor: const Color(0xFFFECACA),
                  onTap: () {
                    ActionModals.showComplaintModal(
                      context,
                      allCustomers: widget.allCustomers,
                      operatorName: widget.operatorName,
                      operatorUid: widget.operatorUid,
                      preSelectedCustomer: cust,
                    );
                  },
                ),
                const SizedBox(height: 18),
                Row(
                  children: [
                Expanded(
                  child: Material(
                    color: Colors.transparent,
                    borderRadius: BorderRadius.circular(14),
                    child: InkWell(
                      onTap: () {
                        HapticFeedback.lightImpact();
                        WhatsAppService.makeCall(cust.mobile);
                      },
                      borderRadius: BorderRadius.circular(14),
                      child: Ink(
                        height: 48,
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [Color(0xFF0F2A44), Color(0xFF1E3A5F)],
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                          ),
                          borderRadius: BorderRadius.circular(14),
                          boxShadow: [
                            BoxShadow(
                              color: const Color(0xFF0F2A44).withValues(alpha: 0.28),
                              blurRadius: 10,
                              offset: const Offset(0, 4),
                            ),
                          ],
                        ),
                        child: const Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(Icons.call_rounded, size: 18, color: Colors.white),
                            SizedBox(width: 7),
                            Text(
                              "Call Customer",
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 13.5,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Material(
                    color: Colors.transparent,
                    borderRadius: BorderRadius.circular(14),
                    child: InkWell(
                      onTap: () {
                        HapticFeedback.lightImpact();
                        final msg = WhatsAppService.getReminderMessage(
                          customerName: cust.name,
                          customerId: cust.displayId,
                          customerDocId: cust.id,
                          expiryDate: cust.expiryDate,
                          balanceAmount: cust.balanceAmount,
                        );
                        WhatsAppService.sendWhatsApp(mobile: cust.mobile, message: msg);
                      },
                      borderRadius: BorderRadius.circular(14),
                      child: Ink(
                        height: 48,
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [Color(0xFF15803D), Color(0xFF22C55E)],
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                          ),
                          borderRadius: BorderRadius.circular(14),
                          boxShadow: [
                            BoxShadow(
                              color: const Color(0xFF16A34A).withValues(alpha: 0.3),
                              blurRadius: 10,
                              offset: const Offset(0, 4),
                            ),
                          ],
                        ),
                        child: const Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(Icons.chat_bubble_rounded, size: 17, color: Colors.white),
                            SizedBox(width: 7),
                            Text(
                              "WhatsApp",
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 13.5,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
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

  Widget _buildInfoRow(
    String label,
    String value, {
    bool canCopy = false,
    VoidCallback? onCopy,
  }) {
    final showCopy = canCopy && value.isNotEmpty && value != "Not Assigned" && value != "0";
    return Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Flexible(
          child: Text(
            label,
            style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
          ),
        ),
        const SizedBox(width: 10),
        Flexible(
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: Text(
                  value,
                  textAlign: TextAlign.end,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
              ),
              if (showCopy) ...[
                const SizedBox(width: 8),
                InkWell(
                  onTap: onCopy,
                  borderRadius: BorderRadius.circular(6),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                      decoration: BoxDecoration(
                        color: AppColors.primaryBg,
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: AppColors.primaryBorder),
                      ),
                      child: const Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.copy_rounded,
                            size: 13,
                            color: AppColors.primary,
                          ),
                          SizedBox(width: 4),
                          Text(
                            "Copy",
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.bold,
                              color: AppColors.primary,
                            ),
                          ),
                        ],
                      ),
                    ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildPrimaryTile({
    required String label,
    required IconData icon,
    required List<Color> gradient,
    required Color bgColor,
    required Color borderColor,
    required Color textColor,
    required VoidCallback onTap,
  }) {
    return Material(
      color: bgColor,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 6),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: borderColor),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: gradient,
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(10),
                  boxShadow: [
                    BoxShadow(
                      color: gradient.first.withValues(alpha: 0.25),
                      blurRadius: 8,
                      offset: const Offset(0, 3),
                    ),
                  ],
                ),
                child: Icon(icon, color: Colors.white, size: 19),
              ),
              const SizedBox(height: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w800,
                  color: textColor,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildActionButton({
    required String title,
    required String subtitle,
    required IconData icon,
    required Color iconColor,
    required Color bgColor,
    required Color borderColor,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.border),
          boxShadow: AppColors.cardShadow,
        ),
        child: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: bgColor,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: borderColor),
              ),
              child: Icon(icon, color: iconColor, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 14,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: AppColors.textMuted, size: 18),
          ],
        ),
      ),
    );
  }

  Widget _buildOpticalPowerCard(BuildContext context, Customer cust) {
    final double? power = cust.opticalPower;
    final bool hasPower = power != null;
    final Color color = hasPower ? OpticalPowerConfig.getStatusColor(power) : const Color(0xFF64748B);
    final Color bgColor = hasPower ? OpticalPowerConfig.getStatusBgColor(power) : Colors.white;
    final Color borderColor = hasPower ? OpticalPowerConfig.getStatusBorderColor(power) : AppColors.border;
    final String label = hasPower ? OpticalPowerConfig.getStatusLabel(power) : "Not Recorded";

    return InkWell(
      onTap: () {
        OpticalPowerModal.show(
          context,
          customer: cust,
          operatorName: widget.operatorName,
        );
      },
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: borderColor, width: 1.2),
          boxShadow: const [
            BoxShadow(
              color: Color(0x06000000),
              blurRadius: 6,
              offset: Offset(0, 2),
            ),
          ],
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: Colors.white,
                shape: BoxShape.circle,
                border: Border.all(color: borderColor),
              ),
              child: Icon(
                Icons.settings_input_antenna_rounded,
                color: color,
                size: 18,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Text(
                        "Optical Power: ",
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      Text(
                        hasPower ? "${power.toStringAsFixed(1)} dBm" : "Not Set",
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w900,
                          color: hasPower ? color : AppColors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 1),
                  Text(
                    hasPower && cust.opticalPowerDate != null
                        ? "Checked ${DateFormat('dd MMM yyyy, hh:mm a').format(cust.opticalPowerDate!)}"
                        : "Tap to record & view history",
                    style: const TextStyle(
                      fontSize: 10.5,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: hasPower ? color : const Color(0xFFF1F5F9),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                hasPower ? label : "+ Record",
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.bold,
                  color: hasPower ? Colors.white : const Color(0xFF64748B),
                ),
              ),
            ),
            const SizedBox(width: 4),
            Icon(Icons.arrow_forward_ios_rounded, size: 11, color: color),
          ],
        ),
      ),
    );
  }
}

