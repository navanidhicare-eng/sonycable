import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/customer.dart';
import '../services/sound_service.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';
import 'success_dialog.dart';

class UpiPaymentModal extends StatefulWidget {
  final Customer customer;
  final String operatorName;
  final String operatorUid;
  final double? initialAmount;

  const UpiPaymentModal({
    super.key,
    required this.customer,
    required this.operatorName,
    required this.operatorUid,
    this.initialAmount,
  });

  // Secure immutable PhonePe merchant configuration
  static const String merchantVpa = 'Q339453897@ybl';
  static const String merchantName = 'SONY CABLE & DTH NETWORK';
  static const String merchantCode = 'MSL5UFCB6';
  static const String merchantHelpline = '9010737882';
  static const double minAmount = 1.0;
  static const double maxAmount = 50000.0;

  static Future<void> show(
    BuildContext context, {
    required Customer customer,
    required String operatorName,
    required String operatorUid,
    double? initialAmount,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => UpiPaymentModal(
        customer: customer,
        operatorName: operatorName,
        operatorUid: operatorUid,
        initialAmount: initialAmount,
      ),
    );
  }

  @override
  State<UpiPaymentModal> createState() => _UpiPaymentModalState();
}

class _UpiPaymentModalState extends State<UpiPaymentModal> {
  late TextEditingController _amountController;
  final TextEditingController _utrController = TextEditingController();
  bool _isRecording = false;
  bool _showUtrField = false;

  @override
  void initState() {
    super.initState();
    double initAmt = widget.initialAmount ??
        (widget.customer.balanceAmount > 0
            ? widget.customer.balanceAmount
            : 300.0);
    if (initAmt < UpiPaymentModal.minAmount) {
      initAmt = 300.0;
    }
    _amountController = TextEditingController(
      text: initAmt.toStringAsFixed(0),
    );
  }

  @override
  void dispose() {
    _amountController.dispose();
    _utrController.dispose();
    super.dispose();
  }

  double? get _currentAmount {
    final text = _amountController.text.trim();
    final parsed = double.tryParse(text);
    if (parsed == null || parsed < UpiPaymentModal.minAmount) return null;
    if (parsed > UpiPaymentModal.maxAmount) return UpiPaymentModal.maxAmount;
    return (parsed * 100).round() / 100;
  }

  String get _upiUrl {
    final amt = _currentAmount;
    if (amt == null) return '';
    final cleanId = widget.customer.customerId
        .replaceAll(RegExp(r'[^a-zA-Z0-9-]'), '');
    final note = 'SONY-$cleanId';
    final amtStr = amt.toStringAsFixed(2);
    final encodedPn = Uri.encodeComponent(UpiPaymentModal.merchantName);
    final encodedTn = Uri.encodeComponent(note);

    return 'upi://pay?pa=${UpiPaymentModal.merchantVpa}&pn=$encodedPn&am=$amtStr&cu=INR&tn=$encodedTn';
  }

  String get webPayUrl {
    final amt = _currentAmount;
    final amtParam = amt != null ? '&amt=${amt.toInt()}' : '';
    return 'https://sony.navanidhi.org/pay?id=${widget.customer.id}$amtParam';
  }

  Future<void> _shareOnWhatsApp() async {
    final amt = _currentAmount;
    if (amt == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('దయచేసి సరైన మొత్తాన్ని నమోదు చేయండి')),
      );
      return;
    }

    final message = WhatsAppService.getPaymentRequestMessage(
      customerName: widget.customer.name,
      customerId: widget.customer.displayId,
      customerDocId: widget.customer.id,
      totalDue: widget.customer.balanceAmount,
      requestedAmount: amt,
    );

    final success = await WhatsAppService.sendWhatsApp(
      mobile: widget.customer.mobile,
      message: message,
    );

    if (!success && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('వాట్సాప్ ఓపెన్ చేయడంలో లోపం. మొబైల్ నంబర్ చెక్ చేయండి.'),
        ),
      );
    }
  }

  Future<void> _openUpiAppDirectly() async {
    final urlStr = _upiUrl;
    if (urlStr.isEmpty) return;

    final uri = Uri.parse(urlStr);
    try {
      if (await canLaunchUrl(uri)) {
        await launchUrl(uri, mode: LaunchMode.externalApplication);
      } else {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('ఈ పరికరంలో UPI యాప్‌లు కనుగొనబడలేదు. QR కోడ్ స్కాన్ చేయండి.'),
            ),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('UPI ఓపెన్ లోపం: $e')),
        );
      }
    }
  }

  Future<void> _confirmAndRecordPayment() async {
    final amt = _currentAmount;
    if (amt == null || amt <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('దయచేసి సరైన మొత్తాన్ని నమోదు చేయండి')),
      );
      return;
    }

    setState(() => _isRecording = true);

    try {
      final now = DateTime.now();
      final newBalance = widget.customer.balanceAmount - amt;
      final utr = _utrController.text.trim();

      // 1. Update customer balance in Firestore
      await FirebaseFirestore.instance
          .collection('customers')
          .doc(widget.customer.id)
          .update({'balanceAmount': newBalance});

      // 2. Record payment in Firestore
      await FirebaseFirestore.instance.collection('payments').add({
        'customerId': widget.customer.id,
        'customerName': widget.customer.name,
        'amount': amt,
        'method': 'PhonePe QR',
        'collectedBy': widget.operatorUid,
        'collectionDate': Timestamp.fromDate(now),
        'adminId': widget.customer.adminId,
        'utrNumber': utr.isNotEmpty ? utr : null,
      });

      if (!mounted) return;

      Navigator.pop(context);

      // Play success chime
      SoundService.playSuccessSound();

      // Show Payment Success Dialog
      PaymentSuccessDialog.show(
        context,
        customer: widget.customer,
        amountPaid: amt,
        paymentMethod: 'PhonePe QR',
        remainingBalance: newBalance,
        previousBalance: widget.customer.balanceAmount,
        operatorName: widget.operatorName,
      );
    } catch (e) {
      if (mounted) {
        setState(() => _isRecording = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('చెల్లింపు నమోదు లోపం: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final currency = NumberFormat('#,##,###');
    final amt = _currentAmount;
    final totalDue = widget.customer.balanceAmount;
    final remainingDue = amt != null ? totalDue - amt : null;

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
            // Modal Top Header
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xFF5F259F).withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.qr_code_scanner_rounded,
                        color: Color(0xFF5F259F),
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          "PhonePe & UPI QR Payment",
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        Row(
                          children: [
                            Container(
                              width: 6,
                              height: 6,
                              decoration: const BoxDecoration(
                                color: Color(0xFF16A34A),
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 4),
                            const Text(
                              "Verified Merchant: SONY CABLE & DTH",
                              style: TextStyle(
                                fontSize: 11,
                                color: AppColors.textSecondary,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ],
                ),
                IconButton(
                  icon: const Icon(Icons.close, color: AppColors.textSecondary),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Customer Summary Card
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.border),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.customer.name,
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 15,
                            color: AppColors.textPrimary,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          "ID: ${widget.customer.displayId} • ${widget.customer.mobile}",
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      const Text(
                        "Total Due",
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.bold,
                          color: AppColors.textMuted,
                          letterSpacing: 0.5,
                        ),
                      ),
                      Text(
                        "₹${currency.format(totalDue.toInt())}",
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: totalDue > 0 ? AppColors.danger : AppColors.success,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Editable Amount Label & Input
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  "Payment Amount (మార్చుకోవచ్చు):",
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                  ),
                ),
                if (totalDue > 0)
                  GestureDetector(
                    onTap: () {
                      setState(() {
                        _amountController.text = totalDue.toStringAsFixed(0);
                      });
                    },
                    child: const Text(
                      "Set Full Due",
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),

            // Amount TextField with Currency Prefix
            TextField(
              controller: _amountController,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              style: const TextStyle(
                fontSize: 22,
                fontWeight: FontWeight.w900,
                color: AppColors.textPrimary,
              ),
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                prefixIcon: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: Text(
                    "₹",
                    style: TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
                prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
                hintText: "Enter amount...",
                filled: true,
                fillColor: const Color(0xFFF8FAFC),
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: const BorderSide(color: AppColors.border),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: const BorderSide(color: AppColors.primary, width: 2),
                ),
              ),
            ),
            const SizedBox(height: 8),

            // Quick Amount Suggestion Chips
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  if (totalDue > 0)
                    _buildChip(
                      label: "Full (₹${totalDue.toInt()})",
                      value: totalDue,
                      isSelected: amt == totalDue,
                    ),
                  _buildChip(label: "₹500", value: 500.0, isSelected: amt == 500.0),
                  _buildChip(label: "₹300", value: 300.0, isSelected: amt == 300.0),
                  _buildChip(label: "₹200", value: 200.0, isSelected: amt == 200.0),
                  _buildChip(label: "₹100", value: 100.0, isSelected: amt == 100.0),
                ],
              ),
            ),
            const SizedBox(height: 10),

            // Live Calculation Status Badge
            if (amt != null && remainingDue != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(
                  color: remainingDue <= 0
                      ? const Color(0xFFF0FDF4)
                      : const Color(0xFFFFF7ED),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: remainingDue <= 0
                        ? const Color(0xFFBBF7D0)
                        : const Color(0xFFFFEDD5),
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Icon(
                          remainingDue <= 0
                              ? Icons.check_circle_rounded
                              : Icons.info_outline_rounded,
                          size: 16,
                          color: remainingDue <= 0
                              ? const Color(0xFF16A34A)
                              : const Color(0xFFEA580C),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          remainingDue == 0
                              ? "బాకీ పూర్తిగా క్లియర్ అవుతుంది (All Cleared)"
                              : remainingDue < 0
                                  ? "అడ్వాన్స్ క్రెడిట్: ₹${currency.format(remainingDue.abs().toInt())}"
                                  : "మిగిలే బాకీ: ₹${currency.format(remainingDue.toInt())}",
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: remainingDue <= 0
                                ? const Color(0xFF166534)
                                : const Color(0xFF9A3412),
                          ),
                        ),
                      ],
                    ),
                    Text(
                      "Paying ₹${amt.toInt()}",
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w900,
                        color: AppColors.textPrimary,
                      ),
                    ),
                  ],
                ),
              ),
            const SizedBox(height: 16),

            // Dynamic UPI QR Code Display Container
            Center(
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: const Color(0xFFE2E8F0), width: 1.5),
                  boxShadow: [
                    BoxShadow(
                      color: const Color(0xFF0F172A).withValues(alpha: 0.06),
                      blurRadius: 16,
                      offset: const Offset(0, 4),
                    ),
                  ],
                ),
                child: Column(
                  children: [
                    if (_upiUrl.isNotEmpty) ...[
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: QrImageView(
                          data: _upiUrl,
                          version: QrVersions.auto,
                          size: 200,
                          backgroundColor: Colors.white,
                          errorCorrectionLevel: QrErrorCorrectLevel.M,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: const Color(0xFF5F259F).withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          "Scan with PhonePe, GPay, Paytm",
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: const Color(0xFF5F259F).withValues(alpha: 0.9),
                          ),
                        ),
                      ),
                    ] else ...[
                      const SizedBox(
                        height: 200,
                        width: 200,
                        child: Center(
                          child: Text(
                            "సరైన మొత్తాన్ని నమోదు చేయండి",
                            style: TextStyle(color: AppColors.textMuted, fontSize: 13),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 8),
                    // VPA Copy Row & Web Pay Link
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Text(
                          "UPI VPA: ",
                          style: TextStyle(fontSize: 11, color: AppColors.textSecondary),
                        ),
                        Text(
                          UpiPaymentModal.merchantVpa,
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        const SizedBox(width: 4),
                        GestureDetector(
                          onTap: () {
                            Clipboard.setData(
                              const ClipboardData(text: UpiPaymentModal.merchantVpa),
                            );
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('UPI ID కాపీ చేయబడింది'),
                                duration: Duration(seconds: 1),
                              ),
                            );
                          },
                          child: const Icon(
                            Icons.copy_rounded,
                            size: 14,
                            color: AppColors.primary,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Container(width: 1, height: 12, color: AppColors.border),
                        const SizedBox(width: 12),
                        GestureDetector(
                          onTap: () {
                            Clipboard.setData(
                              ClipboardData(text: webPayUrl),
                            );
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('వెబ్ చెల్లింపు లింక్ కాపీ చేయబడింది'),
                                duration: Duration(seconds: 1),
                              ),
                            );
                          },
                          child: const Row(
                            children: [
                              Icon(Icons.link_rounded, size: 14, color: Color(0xFF2563EB)),
                              SizedBox(width: 2),
                              Text(
                                "Copy Web Link",
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF2563EB),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Optional UTR input toggle
            if (_showUtrField) ...[
              TextField(
                controller: _utrController,
                keyboardType: TextInputType.text,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                decoration: InputDecoration(
                  labelText: "UPI Ref / UTR Number (Optional - 12 Digits)",
                  labelStyle: const TextStyle(fontSize: 12),
                  hintText: "e.g. 432156789012",
                  filled: true,
                  fillColor: const Color(0xFFF8FAFC),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                ),
              ),
              const SizedBox(height: 12),
            ],

            // Action Buttons
            Row(
              children: [
                // Share WhatsApp Link Button
                Expanded(
                  flex: 3,
                  child: ElevatedButton.icon(
                    icon: const Icon(Icons.share_rounded, size: 18),
                    label: const Text(
                      "Share Link",
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF25D366),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                      elevation: 0,
                    ),
                    onPressed: _currentAmount != null ? _shareOnWhatsApp : null,
                  ),
                ),
                const SizedBox(width: 8),

                // Direct UPI App Launcher (for test or device payment)
                Expanded(
                  flex: 2,
                  child: OutlinedButton.icon(
                    icon: const Icon(Icons.open_in_new_rounded, size: 16),
                    label: const Text(
                      "Pay App",
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFF5F259F),
                      side: const BorderSide(color: Color(0xFF5F259F), width: 1.5),
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    onPressed: _currentAmount != null ? _openUpiAppDirectly : null,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),

            // Confirm & Record Payment Button
            SizedBox(
              width: double.infinity,
              height: 50,
              child: ElevatedButton.icon(
                icon: _isRecording
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          color: Colors.white,
                          strokeWidth: 2,
                        ),
                      )
                    : const Icon(Icons.check_circle_rounded, size: 20),
                label: Text(
                  _isRecording
                      ? "నమోదు అవుతోంది..."
                      : "Confirm Payment Received (₹${amt?.toInt() ?? 0})",
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFEA580C),
                  foregroundColor: Colors.white,
                  disabledBackgroundColor: const Color(0xFFE2E8F0),
                  disabledForegroundColor: const Color(0xFF94A3B8),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                  elevation: 1,
                ),
                onPressed: (_isRecording || amt == null)
                    ? null
                    : _confirmAndRecordPayment,
              ),
            ),
            const SizedBox(height: 8),

            // Small text: Add UTR reference toggle
            Center(
              child: GestureDetector(
                onTap: () {
                  setState(() => _showUtrField = !_showUtrField);
                },
                child: Text(
                  _showUtrField ? "- Hide UTR Field" : "+ Add UTR / Reference No",
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.textSecondary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildChip({
    required String label,
    required double value,
    required bool isSelected,
  }) {
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: ChoiceChip(
        label: Text(label),
        selected: isSelected,
        selectedColor: const Color(0xFFEA580C),
        backgroundColor: const Color(0xFFF1F5F9),
        side: BorderSide(
          color: isSelected ? const Color(0xFFEA580C) : const Color(0xFFE2E8F0),
        ),
        labelStyle: TextStyle(
          color: isSelected ? Colors.white : const Color(0xFF334155),
          fontWeight: FontWeight.bold,
          fontSize: 12,
        ),
        onSelected: (_) {
          setState(() {
            _amountController.text = value.toStringAsFixed(0);
          });
        },
      ),
    );
  }
}
