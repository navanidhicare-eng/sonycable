import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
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

  Future<void> _contactWhatsApp() async {
    final op = widget.authService.currentOperator;
    final sub = widget.authService.subscription;
    final msg =
        "Hello CableKhata Support,\n"
        "Please renew my CableKhata subscription.\n"
        "• Business: ${sub?.businessName ?? op?.businessName ?? 'Operator'}\n"
        "• Email: ${op?.email ?? ''}\n"
        "• Admin ID: ${op?.adminId ?? ''}";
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
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton.icon(
                      onPressed: _contactWhatsApp,
                      icon: const Icon(Icons.chat_rounded, size: 18),
                      label: const Text(
                        "Renew on WhatsApp",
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
