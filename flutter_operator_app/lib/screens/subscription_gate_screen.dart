import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';
import '../firebase_options.dart';
import '../services/auth_service.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';

class SubscriptionGateScreen extends StatefulWidget {
  final AuthService authService;

  const SubscriptionGateScreen({super.key, required this.authService});

  @override
  State<SubscriptionGateScreen> createState() => _SubscriptionGateScreenState();
}

class _SubscriptionGateScreenState extends State<SubscriptionGateScreen> {
  static const String _supportPhone = '9010737882';
  bool _refreshing = false;
  int _monthlyPrice = 299;
  int _yearlyPrice = 2999;

  @override
  void initState() {
    super.initState();
    _loadPlanPrices();
  }

  Future<void> _loadPlanPrices() async {
    try {
      final doc = await FirebaseFirestore.instance
          .collection('app_config')
          .doc('saas_plans')
          .get();
      if (doc.exists && mounted) {
        final d = doc.data() ?? {};
        setState(() {
          _monthlyPrice = int.tryParse('${d['monthlyPrice'] ?? 299}') ?? 299;
          _yearlyPrice = int.tryParse('${d['yearlyPrice'] ?? 2999}') ?? 2999;
        });
      }
    } catch (_) {}
  }

  Future<void> _handleRefresh() async {
    setState(() => _refreshing = true);
    await widget.authService.refreshSubscription();
    if (mounted) {
      setState(() => _refreshing = false);
      if (widget.authService.subscription?.isBlocked == true) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text("Subscription is still inactive. Please contact CableKhata support to renew."),
            backgroundColor: AppColors.warning,
          ),
        );
      }
    }
  }

  Future<void> _payOnline(String planId) async {
    final op = widget.authService.currentOperator;
    final adminId = op?.adminId.isNotEmpty == true
        ? op!.adminId
        : (widget.authService.currentUser?.uid ?? '');
    if (adminId.isEmpty) return;

    const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
    final baseUrl = definedBaseUrl.isNotEmpty
        ? definedBaseUrl
        : ((DefaultFirebaseOptions.isStaging || (kIsWeb && Uri.base.host == 'localhost'))
            ? 'http://localhost:9002'
            : WhatsAppService.publicBaseUrl);
    final url = Uri.parse(
      '$baseUrl/subscribe?tenantId=${Uri.encodeComponent(adminId)}&plan=$planId',
    );
    await launchUrl(url, mode: LaunchMode.externalApplication);
  }

  Future<void> _contactWhatsApp() async {
    final op = widget.authService.currentOperator;
    final sub = widget.authService.subscription;
    final phone = op?.mobile.trim() ?? '';
    final msg =
        "Hello CableKhata Support,\n"
        "Please renew my CableKhata subscription.\n"
        "• Business: ${sub?.businessName ?? op?.businessName ?? 'Operator'}\n"
        "• Email: ${op?.email ?? ''}"
        "${phone.isNotEmpty ? '\n• Phone: $phone' : ''}";
    await WhatsAppService.sendWhatsApp(mobile: _supportPhone, message: msg);
  }

  @override
  Widget build(BuildContext context) {
    final op = widget.authService.currentOperator;
    final sub = widget.authService.subscription;
    final isSuspended = sub?.isSuspended == true;
    final expStr = sub?.expiresAt != null
        ? DateFormat('dd MMM yyyy').format(sub!.expiresAt!)
        : 'N/A';

    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 420),
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(24),
                border: Border.all(color: AppColors.border),
                boxShadow: AppColors.cardShadow,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: isSuspended
                          ? AppColors.danger.withValues(alpha: 0.1)
                          : AppColors.primaryBg,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      isSuspended ? Icons.block_rounded : Icons.workspace_premium_rounded,
                      size: 36,
                      color: isSuspended ? AppColors.danger : AppColors.primary,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    isSuspended ? "Account Suspended" : "Subscription Expired",
                    style: const TextStyle(
                      fontSize: 21,
                      fontWeight: FontWeight.w900,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    isSuspended
                        ? "Your CableKhata account (${sub?.businessName ?? op?.businessName ?? ''}) has been suspended by the administrator."
                        : "Your CableKhata plan (${sub?.plan.toUpperCase() ?? 'TRIAL'}) expired on $expStr. Your customer data is completely safe — renew to continue.",
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 13.5,
                      color: AppColors.textSecondary,
                      height: 1.45,
                    ),
                  ),
                  const SizedBox(height: 22),
                  if (!isSuspended) ...[
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton.icon(
                        onPressed: () => _payOnline('monthly'),
                        icon: const Icon(Icons.lock_open_rounded, size: 18),
                        label: Text(
                          "Pay ₹$_monthlyPrice / Month (UPI / GPay)",
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    SizedBox(
                      width: double.infinity,
                      height: 44,
                      child: OutlinedButton(
                        onPressed: () => _payOnline('yearly'),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          side: const BorderSide(color: AppColors.primary),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        child: Text(
                          "Pay ₹$_yearlyPrice / Year",
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                  SizedBox(
                    width: double.infinity,
                    height: 46,
                    child: ElevatedButton.icon(
                      onPressed: _contactWhatsApp,
                      icon: const Icon(Icons.chat_rounded, size: 18),
                      label: const Text(
                        "Support on WhatsApp",
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF25D366),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    height: 46,
                    child: OutlinedButton.icon(
                      onPressed: () => WhatsAppService.makeCall(_supportPhone),
                      icon: const Icon(Icons.call_rounded, size: 18),
                      label: const Text("Call Support (+91 $_supportPhone)"),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.textPrimary,
                        side: const BorderSide(color: AppColors.border),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      TextButton.icon(
                        onPressed: _refreshing ? null : _handleRefresh,
                        icon: _refreshing
                            ? const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.refresh_rounded, size: 18),
                        label: const Text("Refresh Status"),
                      ),
                      TextButton.icon(
                        onPressed: () => widget.authService.logout(),
                        icon: const Icon(Icons.logout_rounded, size: 18, color: AppColors.danger),
                        label: const Text(
                          "Logout",
                          style: TextStyle(color: AppColors.danger),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
