import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/bill_pdf_service.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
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
              IconButton(
                icon: const Icon(Icons.call_outlined, color: AppColors.textPrimary),
                tooltip: "Call Customer",
                onPressed: () => WhatsAppService.makeCall(cust.mobile),
              ),
              IconButton(
                icon: const Icon(Icons.chat_bubble_outline_rounded, color: Color(0xFF16A34A)),
                tooltip: "WhatsApp",
                onPressed: () {
                  final msg = WhatsAppService.getReminderMessage(
                    customerName: cust.name,
                    customerId: cust.displayId,
                    customerDocId: cust.id,
                    expiryDate: cust.expiryDate,
                    balanceAmount: cust.balanceAmount,
                  );
                  WhatsAppService.sendWhatsApp(mobile: cust.mobile, message: msg);
                },
              ),
              IconButton(
                icon: const Icon(Icons.edit_outlined, color: AppColors.primary),
                tooltip: "Edit Info",
                onPressed: () => ActionModals.showEditCustomerModal(context, customer: cust),
              ),
            ],
          ),
          body: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 100),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // 1. Customer Hero Identity Card
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: AppColors.border),
                    boxShadow: AppColors.cardShadow,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          CircleAvatar(
                            radius: 28,
                            backgroundColor: cust.balanceAmount > 0 ? const Color(0xFFFEF2F2) : const Color(0xFFF0FDF4),
                            child: Text(
                              cust.name.isNotEmpty ? cust.name[0].toUpperCase() : 'C',
                              style: TextStyle(
                                color: cust.balanceAmount > 0 ? AppColors.danger : const Color(0xFF16A34A),
                                fontWeight: FontWeight.bold,
                                fontSize: 24,
                              ),
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  cust.name,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 18,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: AppColors.surfaceSecondary,
                                        borderRadius: BorderRadius.circular(6),
                                        border: Border.all(color: AppColors.border),
                                      ),
                                      child: Text(
                                        "ID: ${cust.displayId}",
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 12,
                                          color: AppColors.textPrimary,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: !hasRecharge
                                            ? const Color(0xFFF1F5F9)
                                            : (isExpired ? const Color(0xFFFEE2E2) : const Color(0xFFDCFCE7)),
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        !hasRecharge
                                            ? "NO RECHARGE"
                                            : (isExpired ? "EXPIRED" : "ACTIVE"),
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w900,
                                          color: !hasRecharge
                                              ? const Color(0xFF64748B)
                                              : (isExpired ? AppColors.danger : const Color(0xFF16A34A)),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Row(
                                  children: [
                                    const Icon(Icons.phone_outlined, size: 14, color: AppColors.textSecondary),
                                    const SizedBox(width: 4),
                                    Text(
                                      cust.mobile,
                                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600),
                                    ),
                                  ],
                                ),
                                if (cust.area.isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Row(
                                    children: [
                                      const Icon(Icons.location_on_outlined, size: 14, color: AppColors.textMuted),
                                      const SizedBox(width: 4),
                                      Text(
                                        cust.area,
                                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                                      ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // 2. Financial Overview: Due Balance & Expiry
                Row(
                  children: [
                    // Due Balance Card
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: cust.balanceAmount > 0 ? const Color(0xFFFFF1F2) : const Color(0xFFF0FDF4),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: cust.balanceAmount > 0 ? const Color(0xFFFECDD3) : const Color(0xFFBBF7D0),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  cust.balanceAmount > 0 ? "Due Balance" : "Account Status",
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.bold,
                                    color: cust.balanceAmount > 0 ? const Color(0xFF9F1239) : const Color(0xFF166534),
                                  ),
                                ),
                                Icon(
                                  Icons.currency_rupee_rounded,
                                  size: 16,
                                  color: cust.balanceAmount > 0 ? const Color(0xFF9F1239) : const Color(0xFF166534),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              "₹${currency.format(cust.balanceAmount.toInt())}",
                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.w900,
                                color: cust.balanceAmount > 0 ? AppColors.danger : const Color(0xFF166534),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              cust.balanceAmount > 0 ? "Pending Payment" : "All Clear",
                              style: TextStyle(
                                fontSize: 11,
                                color: cust.balanceAmount > 0 ? const Color(0xFFBE123C) : const Color(0xFF15803D),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),

                    // Expiry Date Card
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: !hasRecharge
                              ? const Color(0xFFF8FAFC)
                              : (isExpired ? const Color(0xFFFEF2F2) : const Color(0xFFEFF6FF)),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: !hasRecharge
                                ? const Color(0xFFE2E8F0)
                                : (isExpired ? const Color(0xFFFECACA) : const Color(0xFFBFDBFE)),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  "Expiry Date",
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.bold,
                                    color: !hasRecharge
                                        ? const Color(0xFF64748B)
                                        : (isExpired ? AppColors.danger : const Color(0xFF1E40AF)),
                                  ),
                                ),
                                Icon(
                                  Icons.calendar_today_rounded,
                                  size: 15,
                                  color: !hasRecharge
                                      ? const Color(0xFF64748B)
                                      : (isExpired ? AppColors.danger : const Color(0xFF1E40AF)),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              expStr,
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w900,
                                color: !hasRecharge
                                    ? const Color(0xFF475569)
                                    : (isExpired ? AppColors.danger : const Color(0xFF1E40AF)),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              !hasRecharge
                                  ? "No Active Pack"
                                  : (isExpired ? "Package Expired" : "Valid Subscription"),
                              style: TextStyle(
                                fontSize: 11,
                                color: !hasRecharge
                                    ? const Color(0xFF94A3B8)
                                    : (isExpired ? AppColors.danger : const Color(0xFF3B82F6)),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),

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
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Row(
                                  children: [
                                    const Icon(Icons.check_circle_rounded, color: Color(0xFF10B981), size: 18),
                                    const SizedBox(width: 8),
                                    Text("STB ID copied: $val"),
                                  ],
                                ),
                                duration: const Duration(seconds: 2),
                                behavior: SnackBarBehavior.floating,
                                backgroundColor: const Color(0xFF0F172A),
                              ),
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
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Row(
                                  children: [
                                    const Icon(Icons.check_circle_rounded, color: Color(0xFF10B981), size: 18),
                                    const SizedBox(width: 8),
                                    Text("VC Number copied: $val"),
                                  ],
                                ),
                                duration: const Duration(seconds: 2),
                                behavior: SnackBarBehavior.floating,
                                backgroundColor: const Color(0xFF0F172A),
                              ),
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

                // 4. Quick Action Hub (Full Buttons)
                const Text(
                  "ACTIONS & SERVICES",
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 1.1,
                    color: AppColors.textMuted,
                  ),
                ),
                const SizedBox(height: 10),

                _buildActionButton(
                  title: "Recharge Package",
                  subtitle: "Renew subscription & extend expiry date",
                  icon: Icons.credit_card_rounded,
                  iconColor: const Color(0xFF16A34A),
                  bgColor: const Color(0xFFF0FDF4),
                  borderColor: const Color(0xFFBBF7D0),
                  onTap: () {
                    ActionModals.showRechargeModal(
                      context,
                      allCustomers: widget.allCustomers,
                      packages: widget.packages,
                      operatorName: widget.operatorName,
                      operatorUid: widget.operatorUid,
                      preSelectedCustomer: cust,
                    );
                  },
                ),
                const SizedBox(height: 10),

                if (WhatsAppService.isCustomerPayLinkEnabled()) ...[
                  _buildActionButton(
                    title: "Send Payment Link (WhatsApp)",
                    subtitle: "Share customer's personal online pay link",
                    icon: Icons.send_to_mobile_rounded,
                    iconColor: const Color(0xFF16A34A),
                    bgColor: const Color(0xFFF0FDF4),
                    borderColor: const Color(0xFFBBF7D0),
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
                  ),
                  const SizedBox(height: 10),
                ],

                _buildActionButton(
                  title: "Collect Due Payment",
                  subtitle: "Record cash / PhonePe payment & generate receipt",
                  icon: Icons.currency_rupee_rounded,
                  iconColor: AppColors.primary,
                  bgColor: AppColors.primaryBg,
                  borderColor: AppColors.primaryBorder,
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
                const SizedBox(height: 10),

                _buildActionButton(
                  title: "Customer Ledger / Passbook",
                  subtitle: "View complete payment & recharge statement history",
                  icon: Icons.menu_book_rounded,
                  iconColor: const Color(0xFF2563EB),
                  bgColor: const Color(0xFFEFF6FF),
                  borderColor: const Color(0xFFBFDBFE),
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
                const SizedBox(height: 10),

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
              ],
            ),
          ),
          bottomSheet: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: Colors.white,
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.05),
                  offset: const Offset(0, -3),
                  blurRadius: 10,
                ),
              ],
            ),
            child: Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => WhatsAppService.makeCall(cust.mobile),
                    icon: const Icon(Icons.call_rounded, size: 18),
                    label: const Text("Call Customer", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFF334155),
                      side: const BorderSide(color: Color(0xFFCBD5E1)),
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: () {
                      final msg = WhatsAppService.getReminderMessage(
                        customerName: cust.name,
                        customerId: cust.displayId,
                        customerDocId: cust.id,
                        expiryDate: cust.expiryDate,
                        balanceAmount: cust.balanceAmount,
                      );
                      WhatsAppService.sendWhatsApp(mobile: cust.mobile, message: msg);
                    },
                    icon: const Icon(Icons.chat_bubble_rounded, size: 18),
                    label: const Text("WhatsApp", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF16A34A),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ),
              ],
            ),
          ),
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
        Text(
          label,
          style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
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
                      color: const Color(0xFFEFF6FF),
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: const Color(0xFFBFDBFE)),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.copy_rounded,
                          size: 13,
                          color: Color(0xFF2563EB),
                        ),
                        SizedBox(width: 4),
                        Text(
                          "Copy",
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF2563EB),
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
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: borderColor),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.white,
                shape: BoxShape.circle,
                border: Border.all(color: borderColor),
              ),
              child: Icon(icon, color: iconColor, size: 22),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 15,
                      color: iconColor,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
            Icon(Icons.arrow_forward_ios_rounded, color: iconColor.withValues(alpha: 0.6), size: 14),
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

