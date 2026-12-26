import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../firebase_options.dart';
import '../models/customer.dart';
import '../models/models.dart';
import '../services/auth_service.dart';
import '../services/tenant_queries.dart';
import '../services/whatsapp_service.dart';
import '../services/nxt_digital_service.dart';
import '../theme/app_theme.dart';
import '../utils/nxt_renewal_helper.dart';
import '../widgets/app_confirm_dialog.dart';
import '../widgets/app_feedback.dart';
import '../widgets/action_modals.dart';
import '../widgets/feature_spotlight_tour.dart';
import '../widgets/nxt_digital_modals.dart';
import '../widgets/barcode_scanner_modal.dart';
import 'customers_screen.dart';
import 'complaints_screen.dart';
import 'reminders_screen.dart';
import 'my_collections_screen.dart';
import 'customer_ledger_screen.dart';
import 'recharge_expenses_screen.dart';
import 'reports_screen.dart';
import 'my_lines_screen.dart';
import 'line_design_screen.dart';
import 'optical_power_calculator_screen.dart';
import 'my_packages_screen.dart';
import 'operator_profile_screen.dart';
import '../services/sms_service.dart';
import '../services/update_service.dart';

class DashboardScreen extends StatefulWidget {
  final AuthService authService;
  const DashboardScreen({super.key, required this.authService});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();
  final GlobalKey _drawerMenuKey = GlobalKey();
  final GlobalKey _kpiSectionKey = GlobalKey();
  final GlobalKey _quickActionsKey = GlobalKey();
  final GlobalKey _stbLocatorKey = GlobalKey();
  final GlobalKey _bottomNavKey = GlobalKey();
  int _currentTabIndex = 0;
  bool _shownExpiryPopup = false;
  String? _nxtWalletBalance;
  bool _isLoadingNxtWallet = false;
  bool _hasPaymentGateway = false;
  String _gatewayProvider = '';
  bool _hasNxtActive = false;
  bool _hasNxtLocalCreds = false;
  bool _hasEasySplitVendor = false;
  double _settledAmount = 0;
  double _pendingSettlementAmount = 0;
  String _vendorBankMasked = '';
  String _lastSettlementUtr = '';
  bool _isLoadingSettlementSummary = false;
  String _appVersion = '';

  @override
  void initState() {
    super.initState();
    _loadAppVersion();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      UpdateService.checkOnStartup(context);
      _maybeShowExpiryReminder();
      _maybeStartOnboardingTour();
      _loadNxtWalletBalance();
      _loadIntegrationHealth();
    });
    widget.authService.addListener(_onAuthChanged);
  }

  Future<void> _loadAppVersion() async {
    try {
      final info = await PackageInfo.fromPlatform();
      if (mounted) {
        setState(() {
          _appVersion = 'v${info.version} (${info.buildNumber})';
        });
      }
    } catch (_) {}
  }

  Future<void> _loadIntegrationHealth() async {
    final operator = widget.authService.currentOperator;
    final adminId = (operator?.adminId.isNotEmpty == true)
        ? operator!.adminId
        : (widget.authService.currentUser?.uid ?? '');
    if (adminId.isEmpty) return;

    bool gwActive = false;
    String gwProv = '';
    bool hasEasySplit = false;
    bool nxtActive = await NxtDigitalService.hasCredentials();

    try {
      final tenantSnap = await FirebaseFirestore.instance
          .collection('tenants')
          .doc(adminId)
          .get();
      if (tenantSnap.exists) {
        final tData = tenantSnap.data() ?? {};
        final vendorId = (tData['cashfreeVendorId'] ?? '').toString();
        final kycStatus = (tData['vendorKycStatus'] ?? '').toString().toUpperCase();
        hasEasySplit = vendorId.isNotEmpty;
        if (vendorId.isNotEmpty &&
            kycStatus == 'ACTIVE' &&
            tData['onlineCollectionEnabled'] != false) {
          gwActive = true;
          gwProv = 'EASY SPLIT';
        }
      }
    } catch (_) {}

    // Always cross-verify with backend Admin SDK endpoints so the sidebar matches
    // the Profile page even if Firestore rules/cache are lagging.
    if (!gwActive || !hasEasySplit || !nxtActive) {
      try {
        final token = await FirebaseAuth.instance.currentUser?.getIdToken();
        if (token != null && token.isNotEmpty) {
          final headers = {'Authorization': 'Bearer $token'};
          if (!gwActive || !hasEasySplit) {
            final res = await http
                .get(Uri.parse('$_apiBaseUrl/api/onboard-vendor'), headers: headers)
                .timeout(const Duration(seconds: 12));
            if (res.statusCode == 200) {
              final v = jsonDecode(res.body) as Map<String, dynamic>;
              if (v['onboarded'] == true) hasEasySplit = true;
              final kyc = (v['vendorKycStatus'] ?? '').toString().toUpperCase();
              if (v['onboarded'] == true &&
                  kyc == 'ACTIVE' &&
                  v['onlineCollectionEnabled'] == true) {
                gwActive = true;
                gwProv = 'EASY SPLIT';
              }
            }
          }
          if (!nxtActive) {
            final nxtRes = await http
                .get(Uri.parse('$_apiBaseUrl/api/operator/nxt-config'), headers: headers)
                .timeout(const Duration(seconds: 12));
            if (nxtRes.statusCode == 200) {
              final n = jsonDecode(nxtRes.body) as Map<String, dynamic>;
              if (n['configured'] == true) nxtActive = true;
            }
          }
        }
      } catch (_) {}
    }

    if (!nxtActive) {
      try {
        final nxtSnap = await FirebaseFirestore.instance
            .collection('tenant_nxt_configs')
            .doc(adminId)
            .get();
        if (nxtSnap.exists) {
          final d = nxtSnap.data() ?? {};
          nxtActive = d['enabled'] != false && (d['encryptedCreds'] ?? '').toString().isNotEmpty;
        }
      } catch (_) {}
    }

    WhatsAppService.hasPaymentGateway = gwActive;
    if (mounted) {
      setState(() {
        _hasPaymentGateway = gwActive;
        _gatewayProvider = gwProv;
        _hasNxtActive = nxtActive;
        _hasEasySplitVendor = hasEasySplit;
      });
    }
    if (hasEasySplit) {
      await _loadSettlementSummary();
    }
  }

  String get _apiBaseUrl {
    const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
    if (definedBaseUrl.isNotEmpty) return definedBaseUrl;
    return (DefaultFirebaseOptions.isStaging ||
            (kIsWeb && Uri.base.host == 'localhost'))
        ? 'http://localhost:9002'
        : WhatsAppService.publicBaseUrl;
  }

  Future<void> _loadSettlementSummary({bool sync = false}) async {
    if (!mounted) return;
    setState(() => _isLoadingSettlementSummary = true);
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      if (token == null || token.isEmpty) {
        if (mounted) setState(() => _isLoadingSettlementSummary = false);
        return;
      }
      final uri = Uri.parse(
        '$_apiBaseUrl/api/operator/settlements${sync ? '?sync=true' : ''}',
      );
      final res = await http
          .get(uri, headers: {'Authorization': 'Bearer $token'})
          .timeout(const Duration(seconds: 15));
      if (!mounted) return;
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final summary = (data['summary'] as Map<String, dynamic>?) ?? {};
        final lastSet = (data['lastSettlement'] as Map<String, dynamic>?) ?? {};
        setState(() {
          _hasEasySplitVendor = data['onboarded'] == true;
          _settledAmount = ((summary['settledAmount'] ?? 0) as num).toDouble();
          _pendingSettlementAmount =
              ((summary['pendingSettlementAmount'] ?? 0) as num).toDouble();
          _vendorBankMasked = (data['vendorBankMasked'] ?? '').toString();
          _lastSettlementUtr = (lastSet['utr'] ?? '').toString();
          _isLoadingSettlementSummary = false;
        });
        return;
      }
    } catch (_) {}
    if (mounted) setState(() => _isLoadingSettlementSummary = false);
  }

  Future<void> _loadNxtWalletBalance({bool forceRefresh = false}) async {
    final hasLocal = await NxtDigitalService.hasCredentials();
    if (!hasLocal) {
      if (mounted) {
        setState(() {
          _hasNxtLocalCreds = false;
          _nxtWalletBalance = null;
          _isLoadingNxtWallet = false;
        });
      }
      return;
    }
    if (mounted) {
      setState(() {
        _hasNxtLocalCreds = true;
        _isLoadingNxtWallet = true;
      });
    }
    final bal = await NxtDigitalService.fetchWalletBalance(forceRefresh: forceRefresh);
    if (mounted) {
      setState(() {
        if (bal != null) _nxtWalletBalance = bal;
        _isLoadingNxtWallet = false;
      });
    }
  }

  Future<void> _maybeStartOnboardingTour() async {
    final uid = widget.authService.currentUser?.uid;
    if (uid == null || uid.isEmpty) return;
    final prefs = await SharedPreferences.getInstance();
    final pending = prefs.getBool('onboarding_tour_pending_$uid') ?? false;
    if (!pending || !mounted) return;
    await prefs.setBool('onboarding_tour_pending_$uid', false);
    await prefs.setBool('onboarding_tour_seen_$uid', true);
    await Future.delayed(const Duration(milliseconds: 450));
    if (mounted) {
      _startFeatureTour();
    }
  }

  Future<void> _startFeatureTour() async {
    if (_currentTabIndex != 0) {
      setState(() => _currentTabIndex = 0);
      await Future.delayed(const Duration(milliseconds: 120));
    }
    if (!mounted) return;
    await FeatureSpotlightTour.show(
      context: context,
      steps: [
        SpotlightStep(
          targetKey: _drawerMenuKey,
          title: "All Operator Tools & Settings",
          description: "Open the sidebar anytime to manage your Lines, Packages, Collections, Reports, Profile, and Optical Power Calculator.",
          icon: Icons.menu_rounded,
          borderRadius: 12,
        ),
        SpotlightStep(
          targetKey: _kpiSectionKey,
          title: "Live Business Pulse",
          description: "Track Total Outstanding dues, Today's Collection, Monthly Revenue, and Pending Complaints in real time.",
          icon: Icons.analytics_rounded,
          borderRadius: 18,
        ),
        SpotlightStep(
          targetKey: _quickActionsKey,
          title: "1-Tap Quick Actions",
          description: "Add new subscribers, collect dues, or send instant WhatsApp & SMS expiry reminders right from here.",
          icon: Icons.flash_on_rounded,
          borderRadius: 16,
        ),
        SpotlightStep(
          targetKey: _stbLocatorKey,
          title: "Quick STB & Customer Locator",
          description: "Type any STB, VC, or Mobile number to jump straight to Collect Due, Recharge, or Subscriber Ledger.",
          icon: Icons.qr_code_scanner_rounded,
          borderRadius: 18,
        ),
        SpotlightStep(
          targetKey: _bottomNavKey,
          title: "Fast Bottom Navigation",
          description: "Switch between Dashboard, Customers, Reminders, Complaints, and Collections with a single tap.",
          icon: Icons.dashboard_rounded,
          borderRadius: 14,
        ),
      ],
    );
  }

  @override
  void dispose() {
    widget.authService.removeListener(_onAuthChanged);
    super.dispose();
  }

  void _onAuthChanged() {
    if (mounted) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _maybeShowExpiryReminder();
        _loadIntegrationHealth();
      });
    }
  }

  void _openSubscribeCheckout() {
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
    launchUrl(
      Uri.parse('$baseUrl/subscribe?tenantId=${Uri.encodeComponent(adminId)}&plan=monthly'),
      mode: LaunchMode.externalApplication,
    );
  }

  void _maybeShowExpiryReminder() {
    if (_shownExpiryPopup || !mounted) return;
    final sub = widget.authService.subscription;
    if (sub == null || sub.isBlocked || sub.expiresAt == null) return;
    if (sub.daysRemaining > 3) return;

    _shownExpiryPopup = true;
    final expStr = DateFormat('dd MMM yyyy').format(sub.expiresAt!);
    final isTrial = sub.status == 'trial';
    final days = sub.daysRemaining;
    final dayLabel = days == 0 ? "today" : "in $days day${days == 1 ? '' : 's'}";

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: AppColors.primaryBg,
                borderRadius: BorderRadius.circular(10),
              ),
              child: const Icon(Icons.notifications_active_rounded, color: AppColors.primary, size: 22),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                isTrial ? "Free Trial Ending Soon" : "Plan Expiring Soon",
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
              ),
            ),
          ],
        ),
        content: Text(
          "Your CableKhata ${isTrial ? 'free trial' : '${sub.plan.toUpperCase()} plan'} expires $dayLabel ($expStr).\n\nRenew now to avoid interruption to your billing & collections.",
          style: const TextStyle(fontSize: 13.5, color: AppColors.textSecondary, height: 1.45),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text("Later"),
          ),
          ElevatedButton.icon(
            onPressed: () {
              Navigator.pop(ctx);
              _openSubscribeCheckout();
            },
            icon: const Icon(Icons.lock_open_rounded, size: 16),
            label: const Text("Renew Now", style: TextStyle(fontWeight: FontWeight.bold)),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _confirmLogout(BuildContext context) async {
    final confirmed = await AppConfirmDialog.show(
      context,
      icon: Icons.logout_rounded,
      title: "Sign Out?",
      message: "You will need to log in again to access your customers and collections.",
      confirmLabel: "Sign Out",
      isDestructive: true,
    );
    if (confirmed == true && context.mounted) {
      Navigator.of(context).pop(); // close drawer
      widget.authService.logout();
    }
  }

  Widget _buildSidebarHealthPill({
    required String label,
    required bool active,
    required String statusText,
    required IconData icon,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
          decoration: BoxDecoration(
            color: active ? const Color(0xFFF0FDF4) : const Color(0xFFFFFBEB),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: active ? const Color(0xFFBBF7D0) : const Color(0xFFFDE68A),
            ),
          ),
          child: Row(
            children: [
              Container(
                width: 7,
                height: 7,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: active ? const Color(0xFF16A34A) : const Color(0xFFD97706),
                ),
              ),
              const SizedBox(width: 6),
              Icon(
                icon,
                size: 13,
                color: active ? const Color(0xFF15803D) : const Color(0xFFB45309),
              ),
              const SizedBox(width: 5),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      label,
                      style: const TextStyle(
                        fontSize: 9.5,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textSecondary,
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      statusText,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w800,
                        color: active ? const Color(0xFF15803D) : const Color(0xFFB45309),
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildDrawerSectionHeader(String title) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 6),
      child: Row(
        children: [
          Container(
            width: 3.5,
            height: 11,
            decoration: BoxDecoration(
              color: AppColors.primary,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(width: 7),
          Text(
            title,
            style: GoogleFonts.plusJakartaSans(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.25,
              color: const Color(0xFF64748B),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildDrawerItem({
    required IconData icon,
    required String label,
    required VoidCallback onTap,
    bool isActive = false,
    Color? iconColor,
    Widget? trailing,
  }) {
    final resolvedColor = iconColor ?? AppColors.primary;
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      decoration: BoxDecoration(
        gradient: isActive
            ? const LinearGradient(
                colors: [Color(0xFFCCFBF1), Color(0xFFF0FDFA)],
                begin: Alignment.centerLeft,
                end: Alignment.centerRight,
              )
            : null,
        color: isActive ? null : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
        border: isActive
            ? Border.all(color: const Color(0xFF99F6E4))
            : Border.all(color: Colors.transparent),
      ),
      child: ListTile(
        dense: true,
        visualDensity: const VisualDensity(vertical: -1),
        contentPadding: const EdgeInsets.symmetric(horizontal: 10),
        leading: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: 3.5,
              height: isActive ? 22 : 0,
              margin: const EdgeInsets.only(right: 6),
              decoration: BoxDecoration(
                color: AppColors.primary,
                borderRadius: BorderRadius.circular(4),
              ),
            ),
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                color: isActive
                    ? AppColors.primary
                    : resolvedColor.withOpacity(0.11),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(
                icon,
                size: 18,
                color: isActive ? Colors.white : resolvedColor,
              ),
            ),
          ],
        ),
        title: Text(
          label,
          style: GoogleFonts.plusJakartaSans(
            color: isActive ? const Color(0xFF0F2A44) : const Color(0xFF1E293B),
            fontWeight: isActive ? FontWeight.w700 : FontWeight.w600,
            fontSize: 13,
            letterSpacing: -0.1,
          ),
        ),
        trailing: trailing,
        onTap: onTap,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }

  Widget _buildSidebarDrawer(BuildContext context, OperatorModel? operator) {
    final operatorName = operator?.name ?? "Operator";
    final operatorMobile = operator?.mobile.isNotEmpty == true ? operator!.mobile : "9010737882";
    final areasCount = operator?.areas.length ?? 0;
    final sub = widget.authService.subscription;
    final isTrial = sub?.status == 'trial' || sub?.plan == 'trial';

    return Drawer(
      backgroundColor: const Color(0xFFF8FAFC),
      child: Column(
        children: [
          // CableKhata Branded Midnight-Navy to Teal Header + Profile Card
          Container(
            padding: EdgeInsets.fromLTRB(
              16,
              MediaQuery.of(context).padding.top + 14,
              12,
              16,
            ),
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                colors: [Color(0xFF0B192C), Color(0xFF0F2A44), Color(0xFF0D9488)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
            ),
            child: Column(
              children: [
                Row(
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(11),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withOpacity(0.18),
                            blurRadius: 8,
                            offset: const Offset(0, 2),
                          ),
                        ],
                      ),
                      child: Image.asset(
                        'assets/images/app_icon.png',
                        fit: BoxFit.contain,
                        errorBuilder: (_, __, ___) => const Icon(
                          Icons.tv_rounded,
                          color: AppColors.primaryDark,
                          size: 22,
                        ),
                      ),
                    ),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            operator?.businessName.isNotEmpty == true
                                ? operator!.businessName
                                : "CableKhata",
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.plusJakartaSans(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              fontSize: 16.5,
                              letterSpacing: -0.3,
                            ),
                          ),
                          Text(
                            "CableKhata Operator Portal",
                            style: GoogleFonts.plusJakartaSans(
                              color: const Color(0xFF99F6E4),
                              fontWeight: FontWeight.w600,
                              fontSize: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, color: Colors.white70, size: 20),
                      onPressed: () => Navigator.pop(context),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                // Clickable Operator Profile Card
                InkWell(
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => OperatorProfileScreen(
                          operator: operator,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    ).then((_) {
                      _loadIntegrationHealth();
                      _loadNxtWalletBalance(forceRefresh: true);
                    });
                  },
                  borderRadius: BorderRadius.circular(14),
                  child: Container(
                    padding: const EdgeInsets.all(11),
                    decoration: BoxDecoration(
                      color: Colors.white.withOpacity(0.11),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: Colors.white.withOpacity(0.2)),
                    ),
                    child: Row(
                      children: [
                        CircleAvatar(
                          radius: 19,
                          backgroundColor: Colors.white,
                          child: Text(
                            operatorName.isNotEmpty ? operatorName[0].toUpperCase() : "O",
                            style: GoogleFonts.plusJakartaSans(
                              color: AppColors.primaryDark,
                              fontWeight: FontWeight.w900,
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
                                      operatorName,
                                      style: GoogleFonts.plusJakartaSans(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w700,
                                        fontSize: 13.5,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF10B981).withOpacity(0.25),
                                      borderRadius: BorderRadius.circular(6),
                                      border: Border.all(color: const Color(0xFF6EE7B7).withOpacity(0.5)),
                                    ),
                                    child: Text(
                                      isTrial ? "TRIAL" : "ACTIVE",
                                      style: GoogleFonts.plusJakartaSans(
                                        color: const Color(0xFFA7F3D0),
                                        fontSize: 9,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 2),
                              Text(
                                "$operatorMobile${areasCount > 0 ? ' • $areasCount Lines' : ''}",
                                style: GoogleFonts.plusJakartaSans(
                                  color: Colors.white70,
                                  fontSize: 11,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              "Profile",
                              style: GoogleFonts.plusJakartaSans(
                                color: Colors.white70,
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(width: 2),
                            const Icon(Icons.chevron_right_rounded, size: 17, color: Colors.white70),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),

          // Scrollable Grouped Menu Items
          Expanded(
            child: ListView(
              padding: const EdgeInsets.only(top: 8, bottom: 16),
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  child: Row(
                    children: [
                      _buildSidebarHealthPill(
                        label: "Gateway",
                        active: _hasPaymentGateway,
                        statusText: _hasPaymentGateway
                            ? (_gatewayProvider.isNotEmpty ? _gatewayProvider : "Active")
                            : "Tap to Setup",
                        icon: Icons.qr_code_2_rounded,
                        onTap: () async {
                          Navigator.pop(context);
                          await Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => OperatorProfileScreen(
                                operator: operator,
                                operatorUid: widget.authService.currentUser?.uid ?? "",
                              ),
                            ),
                          );
                          _loadIntegrationHealth();
                          _loadNxtWalletBalance(forceRefresh: true);
                        },
                      ),
                      const SizedBox(width: 8),
                      _buildSidebarHealthPill(
                        label: "NXT Portal",
                        active: _hasNxtLocalCreds,
                        statusText: _hasNxtLocalCreds
                            ? "Active"
                            : (_hasNxtActive ? "Link Phone" : "Tap to Setup"),
                        icon: Icons.satellite_alt_rounded,
                        onTap: () async {
                          Navigator.pop(context);
                          await Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => OperatorProfileScreen(
                                operator: operator,
                                operatorUid: widget.authService.currentUser?.uid ?? "",
                              ),
                            ),
                          );
                          _loadIntegrationHealth();
                          _loadNxtWalletBalance(forceRefresh: true);
                        },
                      ),
                    ],
                  ),
                ),
                _buildDrawerSectionHeader("DAILY OPERATIONS"),
                _buildDrawerItem(
                  icon: Icons.dashboard_rounded,
                  label: "Dashboard",
                  isActive: _currentTabIndex == 0,
                  onTap: () {
                    Navigator.pop(context);
                    setState(() => _currentTabIndex = 0);
                  },
                ),
                _buildDrawerItem(
                  icon: Icons.message_rounded,
                  label: "Customer Complaints",
                  iconColor: const Color(0xFFD97706),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => ComplaintsScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    );
                  },
                ),
                _buildDrawerItem(
                  icon: Icons.menu_book_rounded,
                  label: "Customer Ledger / Passbook",
                  iconColor: const Color(0xFF0284C7),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => CustomerLedgerScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                          businessName: operator?.businessName,
                          helpline: operator?.helpline,
                        ),
                      ),
                    );
                  },
                ),

                _buildDrawerSectionHeader("FINANCE & REPORTS"),
                _buildDrawerItem(
                  icon: Icons.query_stats_rounded,
                  label: "Recharge Expenses & Profit",
                  iconColor: const Color(0xFFD97706),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => RechargeExpensesScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    );
                  },
                ),
                _buildDrawerItem(
                  icon: Icons.picture_as_pdf_rounded,
                  label: "Customer Reports",
                  iconColor: const Color(0xFFE11D48),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => ReportsScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    );
                  },
                ),

                _buildDrawerSectionHeader("NETWORK & TOOLS"),
                _buildDrawerItem(
                  icon: Icons.alt_route_rounded,
                  label: "My Lines (Locations)",
                  iconColor: AppColors.primary,
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => MyLinesScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    );
                  },
                ),
                _buildDrawerItem(
                  icon: Icons.account_tree_rounded,
                  label: "Line Design (Fiber Map)",
                  iconColor: const Color(0xFF0284C7),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => LineDesignScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    );
                  },
                ),
                _buildDrawerItem(
                  icon: Icons.calculate_rounded,
                  label: "Optical Power Calculator",
                  iconColor: const Color(0xFFF59E0B),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => const OpticalPowerCalculatorScreen(),
                      ),
                    );
                  },
                ),
                _buildDrawerItem(
                  icon: Icons.layers_rounded,
                  label: "My Packages (Recharge Plans)",
                  iconColor: const Color(0xFF16A34A),
                  onTap: () {
                    Navigator.pop(context);
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => MyPackagesScreen(
                          operatorName: operatorName,
                          operatorUid: widget.authService.currentUser?.uid ?? "",
                        ),
                      ),
                    );
                  },
                ),

                _buildDrawerItem(
                  icon: Icons.system_update_rounded,
                  label: "Check for Updates",
                  iconColor: const Color(0xFF10B981),
                  onTap: () {
                    Navigator.pop(context);
                    UpdateService.checkManually(context);
                  },
                ),
              ],
            ),
          ),

          // Footer Logout
          Container(
            padding: EdgeInsets.fromLTRB(
              14,
              10,
              14,
              MediaQuery.of(context).padding.bottom + 12,
            ),
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(top: BorderSide(color: AppColors.border)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                InkWell(
                  onTap: () => _confirmLogout(context),
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    decoration: BoxDecoration(
                      color: AppColors.surfaceSecondary,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: const Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            Icon(Icons.logout_rounded, color: AppColors.danger, size: 18),
                            SizedBox(width: 10),
                            Text(
                              "Log Out",
                              style: TextStyle(
                                color: AppColors.textPrimary,
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                              ),
                            ),
                          ],
                        ),
                        Icon(Icons.chevron_right_rounded, color: AppColors.textMuted, size: 18),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                InkWell(
                  onTap: () => WhatsAppService.makeCall("9010737882"),
                  borderRadius: BorderRadius.circular(6),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    child: Text(
                      "CableKhata${_appVersion.isNotEmpty ? ' $_appVersion' : ''} • Tap to Call Support",
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 10.5,
                        color: AppColors.textSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final operator = widget.authService.currentOperator;
    if (operator != null) {
      final resolvedName = operator.businessName.trim().isEmpty
          ? 'CableKhata'
          : operator.businessName.trim();
      WhatsAppService.businessName = resolvedName;
      WhatsAppService.helpline = operator.helpline;
      SmsService.businessName = resolvedName;
    }
    final operatorName = operator?.name ?? "Operator";
    final operatorUid = widget.authService.currentUser?.uid ?? "";

    final screens = [
      _DashboardHomeTab(
        operatorName: operatorName,
        operatorUid: operatorUid,
        operator: operator,
        subscription: widget.authService.subscription,
        onOpenDrawer: () => _scaffoldKey.currentState?.openDrawer(),
        onNavigateToTab: (index) => setState(() => _currentTabIndex = index),
        drawerMenuKey: _drawerMenuKey,
        kpiSectionKey: _kpiSectionKey,
        quickActionsKey: _quickActionsKey,
        stbLocatorKey: _stbLocatorKey,
        nxtWalletBalance: _nxtWalletBalance,
        isLoadingNxtWallet: _isLoadingNxtWallet,
        hasNxtLocalCreds: _hasNxtLocalCreds,
        onRefreshNxtWallet: () => _loadNxtWalletBalance(forceRefresh: true),
        onLinkNxtWallet: () async {
          await NxtDigitalModals.showSettingsModal(context);
          await _loadIntegrationHealth();
          await _loadNxtWalletBalance(forceRefresh: true);
        },
        hasPaymentGateway: _hasPaymentGateway,
        gatewayProvider: _gatewayProvider,
        hasNxtActive: _hasNxtActive,
        hasEasySplitVendor: _hasEasySplitVendor,
        settledAmount: _settledAmount,
        pendingSettlementAmount: _pendingSettlementAmount,
        vendorBankMasked: _vendorBankMasked,
        lastSettlementUtr: _lastSettlementUtr,
        isLoadingSettlementSummary: _isLoadingSettlementSummary,
        onRefreshDashboard: () async {
          await _loadIntegrationHealth();
          await _loadSettlementSummary(sync: true);
        },
        onOpenPayoutDetails: () async {
          await Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => MyCollectionsScreen(
                operatorName: operatorName,
                operatorUid: operatorUid,
                initialTabIndex: 1,
              ),
            ),
          );
          _loadSettlementSummary();
        },
        onOpenGatewaySetup: () async {
          await Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => OperatorProfileScreen(
                operator: operator,
                operatorUid: operatorUid,
              ),
            ),
          );
          _loadIntegrationHealth();
          _loadNxtWalletBalance(forceRefresh: true);
        },
      ),
      CustomersScreen(
        operatorName: operatorName,
        operatorUid: operatorUid,
        adminId: operator?.adminId,
        onOpenDrawer: () => _scaffoldKey.currentState?.openDrawer(),
      ),
      RemindersScreen(
        operatorName: operatorName,
        operatorUid: operatorUid,
        onOpenDrawer: () => _scaffoldKey.currentState?.openDrawer(),
      ),
      MyCollectionsScreen(
        operatorName: operatorName,
        operatorUid: operatorUid,
        onOpenDrawer: () => _scaffoldKey.currentState?.openDrawer(),
      ),
    ];

    return Scaffold(
      key: _scaffoldKey,
      backgroundColor: AppColors.background,
      drawer: _buildSidebarDrawer(context, operator),
      body: IndexedStack(
        index: _currentTabIndex.clamp(0, screens.length - 1),
        children: screens,
      ),
      bottomNavigationBar: _buildBottomNavBar(),
    );
  }

  Widget _buildBottomNavBar() {
    final navItems = [
      {'icon': Icons.dashboard_rounded, 'label': 'Dashboard'},
      {'icon': Icons.people_alt_rounded, 'label': 'Customers'},
      {'icon': Icons.notifications_active_rounded, 'label': 'Reminders'},
      {'icon': Icons.history_rounded, 'label': 'Collections'},
    ];

    return Container(
      key: _bottomNavKey,
      decoration: BoxDecoration(
        color: Colors.white,
        border: const Border(
          top: BorderSide(color: Color(0xFFE2E8F0), width: 1.5),
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.06),
            blurRadius: 10,
            offset: const Offset(0, -3),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
          child: Row(
            children: List.generate(navItems.length, (index) {
              final isSelected = _currentTabIndex == index;
              final item = navItems[index];

              return Expanded(
                child: InkWell(
                  onTap: () => setState(() => _currentTabIndex = index),
                  borderRadius: BorderRadius.circular(14),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                    decoration: BoxDecoration(
                      color: isSelected ? AppColors.primaryBg : Colors.transparent,
                      borderRadius: BorderRadius.circular(14),
                      border: isSelected ? Border.all(color: AppColors.primaryBorder) : null,
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          item['icon'] as IconData,
                          color: isSelected ? AppColors.primary : AppColors.textSecondary,
                          size: 21,
                        ),
                        const SizedBox(height: 3),
                        FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            item['label'] as String,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: isSelected ? FontWeight.w700 : FontWeight.w600,
                              color: isSelected ? AppColors.primary : AppColors.textSecondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    );
  }
}

class _DashboardHomeTab extends StatelessWidget {
  final String operatorName;
  final String operatorUid;
  final OperatorModel? operator;
  final TenantSubscription? subscription;
  final VoidCallback onOpenDrawer;
  final Function(int) onNavigateToTab;
  final GlobalKey? drawerMenuKey;
  final GlobalKey? kpiSectionKey;
  final GlobalKey? quickActionsKey;
  final GlobalKey? stbLocatorKey;
  final String? nxtWalletBalance;
  final bool isLoadingNxtWallet;
  final bool hasNxtLocalCreds;
  final VoidCallback? onRefreshNxtWallet;
  final VoidCallback? onLinkNxtWallet;
  final bool hasPaymentGateway;
  final String gatewayProvider;
  final bool hasNxtActive;
  final bool hasEasySplitVendor;
  final double settledAmount;
  final double pendingSettlementAmount;
  final String vendorBankMasked;
  final String lastSettlementUtr;
  final bool isLoadingSettlementSummary;
  final Future<void> Function()? onRefreshDashboard;
  final VoidCallback? onOpenPayoutDetails;
  final VoidCallback? onOpenGatewaySetup;

  const _DashboardHomeTab({
    required this.operatorName,
    required this.operatorUid,
    required this.operator,
    this.subscription,
    required this.onOpenDrawer,
    required this.onNavigateToTab,
    this.drawerMenuKey,
    this.kpiSectionKey,
    this.quickActionsKey,
    this.stbLocatorKey,
    this.nxtWalletBalance,
    this.isLoadingNxtWallet = false,
    this.hasNxtLocalCreds = false,
    this.onRefreshNxtWallet,
    this.onLinkNxtWallet,
    this.hasPaymentGateway = false,
    this.gatewayProvider = '',
    this.hasNxtActive = false,
    this.hasEasySplitVendor = false,
    this.settledAmount = 0,
    this.pendingSettlementAmount = 0,
    this.vendorBankMasked = '',
    this.lastSettlementUtr = '',
    this.isLoadingSettlementSummary = false,
    this.onRefreshDashboard,
    this.onOpenPayoutDetails,
    this.onOpenGatewaySetup,
  });

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot>(
      stream: TenantQueries.customersStream(),
      builder: (context, custSnapshot) {
        return StreamBuilder<QuerySnapshot>(
          stream: TenantQueries.paymentsStream(),
          builder: (context, paymentsSnapshot) {
            return StreamBuilder<QuerySnapshot>(
              stream: TenantQueries.complaintsStream(),
              builder: (context, complaintsSnapshot) {
                return StreamBuilder<QuerySnapshot>(
                  stream: TenantQueries.packagesStream(),
                  builder: (context, packagesSnapshot) {
                    final allCustomers = custSnapshot.hasData
                        ? custSnapshot.data!.docs.map((d) => Customer.fromFirestore(d)).toList()
                        : <Customer>[];

                    final allPayments = paymentsSnapshot.hasData
                        ? paymentsSnapshot.data!.docs.map((d) => PaymentModel.fromFirestore(d)).toList()
                        : <PaymentModel>[];

                    final allComplaints = complaintsSnapshot.hasData
                        ? complaintsSnapshot.data!.docs.map((d) => ComplaintModel.fromFirestore(d)).toList()
                        : <ComplaintModel>[];

                    final allPackages = packagesSnapshot.hasData
                        ? packagesSnapshot.data!.docs.map((d) => CablePackage.fromFirestore(d)).toList()
                        : <CablePackage>[];

                    // Compute KPIs
                    final totalOutstanding = allCustomers.fold<double>(
                      0.0,
                      (sum, c) => sum + (c.balanceAmount > 0 ? c.balanceAmount : 0),
                    );

                    final pendingComplaints = allComplaints.where((c) => c.status.toLowerCase() == 'pending').length;

                    final isAdminRole = (operator?.role ?? '').toLowerCase() == 'admin';

                    // Today's Collection (all tenant payments for Admin; own collections for Staff)
                    final now = DateTime.now();
                    final todayStart = DateTime(now.year, now.month, now.day);
                    final todaysCollection = allPayments
                        .where((p) =>
                            (isAdminRole || p.collectedBy == operatorUid) &&
                            !p.collectionDate.isBefore(todayStart))
                        .fold<double>(0.0, (sum, p) => sum + p.amount);

                    // This Month's Collection
                    final monthStart = DateTime(now.year, now.month, 1);
                    final thisMonthCollection = allPayments
                        .where((p) =>
                            (isAdminRole || p.collectedBy == operatorUid) &&
                            !p.collectionDate.isBefore(monthStart))
                        .fold<double>(0.0, (sum, p) => sum + p.amount);

                    // Last 7 days daily collections & last 6 months monthly collections computed in-memory (0 extra Firestore reads)
                    final last7Days = List<double>.filled(7, 0.0);
                    final last6Months = List<double>.filled(6, 0.0);
                    final sevenDaysAgo = todayStart.subtract(const Duration(days: 6));
                    for (final p in allPayments) {
                      if (!isAdminRole && p.collectedBy != operatorUid) continue;
                      final pDay = DateTime(
                        p.collectionDate.year,
                        p.collectionDate.month,
                        p.collectionDate.day,
                      );
                      final idx = pDay.difference(sevenDaysAgo).inDays;
                      if (idx >= 0 && idx < 7) {
                        last7Days[idx] += p.amount;
                      }
                      final monthDiff = (now.year - p.collectionDate.year) * 12 +
                          (now.month - p.collectionDate.month);
                      if (monthDiff >= 0 && monthDiff < 6) {
                        last6Months[5 - monthDiff] += p.amount;
                      }
                    }

                    final today = DateTime(now.year, now.month, now.day);

                    // Expiring in next 3 days (today to next 3 days, excluding already expired)
                    final expiringCustomers = allCustomers.where((c) {
                      if (c.expiryDate == null) return false;
                      final expDate = DateTime(c.expiryDate!.year, c.expiryDate!.month, c.expiryDate!.day);
                      final diff = expDate.difference(today).inDays;
                      return diff >= 0 && diff <= 3;
                    }).toList();

                    expiringCustomers.sort((a, b) {
                      final aExp = a.expiryDate ?? DateTime.now();
                      final bExp = b.expiryDate ?? DateTime.now();
                      return aExp.compareTo(bExp);
                    });

                    final currency = NumberFormat('#,##,###');

                    return SafeArea(
                      child: RefreshIndicator(
                        onRefresh: onRefreshDashboard ?? () async {},
                        color: AppColors.primary,
                        backgroundColor: Colors.white,
                        child: SingleChildScrollView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // Top App Bar
                              _buildTopBar(context),
                              if (subscription != null && subscription!.expiresAt != null) ...[
                                const SizedBox(height: 12),
                                _buildSubscriptionBanner(subscription!),
                              ],
                              const SizedBox(height: 14),

                              // 4 Key Metric Cards
                              Column(
                                key: kpiSectionKey,
                                children: [
                                  Row(
                                    children: [
                                      Expanded(
                                        child: _buildMetricCard(
                                          title: "Total Outstanding",
                                          value: "₹${currency.format(totalOutstanding.toInt())}",
                                          subtitle: "Total Due Balance",
                                          icon: Icons.currency_rupee,
                                          bgColor: Colors.white,
                                          textColor: const Color(0xFF9F1239),
                                          accentColor: const Color(0xFFE11D48),
                                          borderColor: const Color(0xFFFECDD3),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: _buildMetricCard(
                                          title: "Pending Complaints",
                                          value: "$pendingComplaints",
                                          subtitle: "Pending Complaints",
                                          icon: Icons.warning_amber_rounded,
                                          bgColor: Colors.white,
                                          textColor: const Color(0xFF92400E),
                                          accentColor: const Color(0xFFD97706),
                                          borderColor: const Color(0xFFFDE68A),
                                          onTap: () => Navigator.push(
                                            context,
                                            MaterialPageRoute(
                                              builder: (_) => ComplaintsScreen(
                                                operatorName: operatorName,
                                                operatorUid: operatorUid,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 12),
                                  Row(
                                    children: [
                                      Expanded(
                                        child: _buildMetricCard(
                                          title: "Today's Collection",
                                          value: "₹${currency.format(todaysCollection.toInt())}",
                                          subtitle: "7-Day Daily Pulse",
                                          icon: Icons.account_balance_wallet_rounded,
                                          bgColor: Colors.white,
                                          textColor: AppColors.primaryDark,
                                          accentColor: AppColors.primary,
                                          borderColor: AppColors.primaryBorder,
                                          sparklineData: last7Days,
                                          sparklineColor: AppColors.primary,
                                          onTap: () => onNavigateToTab(3),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: _buildMetricCard(
                                          title: "This Month's Collection",
                                          value: "₹${currency.format(thisMonthCollection.toInt())}",
                                          subtitle: "6-Month Trend",
                                          icon: Icons.calendar_month_rounded,
                                          bgColor: AppColors.primaryDark,
                                          textColor: Colors.white,
                                          accentColor: Colors.white,
                                          borderColor: AppColors.primary,
                                          isDarkCard: true,
                                          gradient: const LinearGradient(
                                            colors: [AppColors.primaryDark, AppColors.primary],
                                            begin: Alignment.topLeft,
                                            end: Alignment.bottomRight,
                                          ),
                                          sparklineData: last6Months,
                                          sparklineColor: Colors.white,
                                          onTap: () => onNavigateToTab(3),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                              if (hasEasySplitVendor) ...[
                                const SizedBox(height: 14),
                                _buildBankPayoutsCard(context, currency),
                              ],
                              const SizedBox(height: 20),

                              // Quick Actions (4 Actions)
                              KeyedSubtree(
                                key: quickActionsKey,
                                child: _buildQuickActions(
                                  context,
                                  allCustomers: allCustomers,
                                  packages: allPackages,
                                ),
                              ),
                              const SizedBox(height: 20),

                              // STB Quick Locator (NXT Digital)
                              _StbQuickLocatorCard(key: stbLocatorKey),
                              const SizedBox(height: 24),

                              // Expiring Boxes Section
                              _buildExpiringBoxesSection(
                                context,
                                expiringCustomers: expiringCustomers,
                                allCustomers: allCustomers,
                                packages: allPackages,
                              ),
                              const SizedBox(height: 24),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                );
              },
            );
          },
        );
      },
    );
  }

  Widget _buildTopBar(BuildContext context) {
    return Row(
      children: [
        // Hamburger Drawer Button
        InkWell(
          key: drawerMenuKey,
          onTap: onOpenDrawer,
          borderRadius: BorderRadius.circular(12),
          child: Container(
            width: 42,
            height: 42,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppColors.border),
              boxShadow: AppColors.cardShadow,
            ),
            child: const Icon(Icons.menu_rounded, color: AppColors.textPrimary, size: 23),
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
                      operator?.businessName.isNotEmpty == true
                          ? operator!.businessName
                          : "CableKhata",
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                        color: AppColors.textPrimary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: AppColors.primaryBg,
                      border: Border.all(color: AppColors.primaryBorder),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.shield_outlined, size: 10, color: AppColors.primary),
                        SizedBox(width: 3),
                        Text(
                          "Cable Operator",
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                            color: AppColors.primary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 2),
              Text(
                "Welcome, $operatorName!",
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ),
        ),
        if (nxtWalletBalance != null || isLoadingNxtWallet) ...[
          const SizedBox(width: 8),
          InkWell(
            onTap: isLoadingNxtWallet ? null : onRefreshNxtWallet,
            borderRadius: BorderRadius.circular(12),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: const Color(0xFFF0FDF4),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF86EFAC), width: 1.2),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.account_balance_wallet_rounded, size: 11, color: Color(0xFF15803D)),
                      SizedBox(width: 3),
                      Text(
                        "NXT WALLET",
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.4,
                          color: Color(0xFF166534),
                        ),
                      ),
                    ],
                  ),
                  Text(
                    isLoadingNxtWallet ? "..." : "₹$nxtWalletBalance",
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      color: Color(0xFF15803D),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ] else if (hasNxtLocalCreds || hasNxtActive) ...[
          const SizedBox(width: 8),
          InkWell(
            onTap: hasNxtLocalCreds ? onRefreshNxtWallet : onLinkNxtWallet,
            borderRadius: BorderRadius.circular(12),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFFCD34D), width: 1.2),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.account_balance_wallet_rounded, size: 11, color: Color(0xFFB45309)),
                      SizedBox(width: 3),
                      Text(
                        "NXT WALLET",
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.4,
                          color: Color(0xFF92400E),
                        ),
                      ),
                    ],
                  ),
                  Text(
                    hasNxtLocalCreds ? "Retry" : "Tap to link",
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFFB45309),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildSubscriptionBanner(TenantSubscription sub) {
    final isTrial = sub.status == 'trial';
    final days = sub.daysRemaining;
    final expStr = sub.expiresAt != null
        ? DateFormat('dd MMM yyyy').format(sub.expiresAt!)
        : '';
    final isUrgent = days <= 3;

    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: () {
        final adminId = operator?.adminId.isNotEmpty == true
            ? operator!.adminId
            : operatorUid;
        if (adminId.isEmpty) return;
        const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
        final baseUrl = definedBaseUrl.isNotEmpty
            ? definedBaseUrl
            : ((DefaultFirebaseOptions.isStaging || (kIsWeb && Uri.base.host == 'localhost'))
                ? 'http://localhost:9002'
                : WhatsAppService.publicBaseUrl);
        launchUrl(
          Uri.parse('$baseUrl/subscribe?tenantId=${Uri.encodeComponent(adminId)}&plan=monthly'),
          mode: LaunchMode.externalApplication,
        );
      },
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: isUrgent ? const Color(0xFFFFF7ED) : const Color(0xFFF0F9FF),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isUrgent ? const Color(0xFFFED7AA) : const Color(0xFFBAE6FD),
          ),
        ),
        child: Row(
          children: [
            Icon(
              Icons.workspace_premium_rounded,
              size: 20,
              color: isUrgent ? AppColors.primary : const Color(0xFF0284C7),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isTrial
                        ? "Free Trial • $days day${days == 1 ? '' : 's'} left"
                        : "${sub.plan.toUpperCase()} Plan • $days day${days == 1 ? '' : 's'} left",
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.bold,
                      color: isUrgent ? AppColors.primaryDark : const Color(0xFF0369A1),
                    ),
                  ),
                  Text(
                    "Expires on $expStr",
                    style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(
                color: isUrgent ? AppColors.primary : AppColors.primaryDark,
                borderRadius: BorderRadius.circular(20),
              ),
              child: Text(
                isTrial ? "Upgrade" : "Renew",
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBankPayoutsCard(BuildContext context, NumberFormat currency) {
    return InkWell(
      onTap: onOpenPayoutDetails ?? () => onNavigateToTab(3),
      borderRadius: BorderRadius.circular(18),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: const Color(0xFFA7F3D0)),
          boxShadow: AppColors.cardShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(7),
                  decoration: BoxDecoration(
                    color: const Color(0xFFECFDF5),
                    borderRadius: BorderRadius.circular(9),
                  ),
                  child: const Icon(
                    Icons.account_balance_rounded,
                    size: 16,
                    color: Color(0xFF047857),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        "Online Bank Payouts",
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      Text(
                        vendorBankMasked.isNotEmpty
                            ? "Direct to $vendorBankMasked"
                            : "Easy Split Settlement Tracker",
                        style: const TextStyle(
                          fontSize: 10.5,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                if (isLoadingSettlementSummary)
                  const SizedBox(
                    width: 14,
                    height: 14,
                    child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
                  )
                else
                  const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        "Details",
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF047857),
                        ),
                      ),
                      Icon(Icons.chevron_right_rounded, size: 16, color: Color(0xFF047857)),
                    ],
                  ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          "Settled to Bank",
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF065F46),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          "₹${currency.format(settledAmount.round())}",
                          style: const TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w900,
                            color: Color(0xFF065F46),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFFBEB),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          "Pending Settlement",
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF92400E),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          "₹${currency.format(pendingSettlementAmount.round())}",
                          style: const TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w900,
                            color: Color(0xFF92400E),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            if (lastSettlementUtr.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                "Last UTR: $lastSettlementUtr",
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w600,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildMetricCard({
    required String title,
    required String value,
    required String subtitle,
    required IconData icon,
    required Color bgColor,
    required Color textColor,
    required Color borderColor,
    Color? accentColor,
    Gradient? gradient,
    bool isDarkCard = false,
    List<double>? sparklineData,
    Color? sparklineColor,
    VoidCallback? onTap,
  }) {
    final resolvedAccent = accentColor ?? textColor;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        decoration: BoxDecoration(
          color: gradient == null ? bgColor : null,
          gradient: gradient,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: borderColor, width: isDarkCard ? 0 : 1),
          boxShadow: [
            BoxShadow(
              color: (isDarkCard ? AppColors.primaryDark : Colors.black)
                  .withOpacity(isDarkCard ? 0.22 : 0.05),
              blurRadius: isDarkCard ? 16 : 12,
              offset: const Offset(0, 4),
            ),
          ],
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: Stack(
            children: [
              if (sparklineData != null && sparklineData.length >= 2)
                Positioned.fill(
                  child: IgnorePointer(
                    child: CustomPaint(
                      painter: _SparklineBackgroundPainter(
                        values: sparklineData,
                        color: sparklineColor ?? resolvedAccent,
                        isDarkCard: isDarkCard,
                      ),
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.all(15),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: isDarkCard
                                  ? Colors.white.withOpacity(0.85)
                                  : AppColors.textSecondary,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Container(
                          width: 30,
                          height: 30,
                          decoration: BoxDecoration(
                            color: isDarkCard
                                ? Colors.white.withOpacity(0.16)
                                : resolvedAccent.withOpacity(0.11),
                            borderRadius: BorderRadius.circular(9),
                          ),
                          child: Icon(
                            icon,
                            size: 16,
                            color: isDarkCard ? Colors.white : resolvedAccent,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      value,
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w900,
                        color: isDarkCard ? Colors.white : textColor,
                        letterSpacing: -0.5,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w500,
                        color: isDarkCard
                            ? Colors.white.withOpacity(0.78)
                            : AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildQuickActions(
    BuildContext context, {
    required List<Customer> allCustomers,
    required List<CablePackage> packages,
  }) {
    return Container(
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
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                "QUICK ACTIONS",
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 0.8,
                  color: AppColors.textSecondary,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  color: AppColors.primaryBg,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: AppColors.primaryBorder),
                ),
                child: const Text(
                  "4 ACTIONS",
                  style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.bold, color: AppColors.primary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              // 1. Recharge
              Expanded(
                child: _buildActionBtn(
                  label: "Recharge",
                  icon: Icons.bolt_rounded,
                  iconColor: const Color(0xFF0F766E),
                  gradientColors: const [Color(0xFF0D9488), Color(0xFF10B981)],
                  bgColor: const Color(0xFFF0FDFA),
                  borderColor: const Color(0xFF99F6E4),
                  onTap: () {
                    ActionModals.showRechargeModal(
                      context,
                      allCustomers: allCustomers,
                      packages: packages,
                      operatorName: operatorName,
                      operatorUid: operatorUid,
                    );
                  },
                ),
              ),
              const SizedBox(width: 8),

              // 2. Collect
              Expanded(
                child: _buildActionBtn(
                  label: "Collect",
                  icon: Icons.currency_rupee_rounded,
                  iconColor: AppColors.primaryDark,
                  gradientColors: const [Color(0xFF0F2A44), Color(0xFF1E40AF)],
                  bgColor: const Color(0xFFF1F5F9),
                  borderColor: const Color(0xFFCBD5E1),
                  onTap: () {
                    ActionModals.showCollectModal(
                      context,
                      allCustomers: allCustomers,
                      operatorName: operatorName,
                      operatorUid: operatorUid,
                    );
                  },
                ),
              ),
              const SizedBox(width: 8),

              // 3. + Extra Due
              Expanded(
                child: _buildActionBtn(
                  label: "+ Extra Due",
                  icon: Icons.add_circle_outline_rounded,
                  iconColor: const Color(0xFFB45309),
                  gradientColors: const [Color(0xFFD97706), Color(0xFFF59E0B)],
                  bgColor: const Color(0xFFFFFBEB),
                  borderColor: const Color(0xFFFCD34D),
                  onTap: () {
                    ActionModals.showExtraDueModal(
                      context,
                      allCustomers: allCustomers,
                      operatorName: operatorName,
                      operatorUid: operatorUid,
                    );
                  },
                ),
              ),
              const SizedBox(width: 8),

              // 4. Complaint
              Expanded(
                child: _buildActionBtn(
                  label: "Complaint",
                  icon: Icons.support_agent_rounded,
                  iconColor: const Color(0xFFBE123C),
                  gradientColors: const [Color(0xFFE11D48), Color(0xFFF43F5E)],
                  bgColor: const Color(0xFFFFF1F2),
                  borderColor: const Color(0xFFFDA4AF),
                  onTap: () {
                    ActionModals.showComplaintModal(
                      context,
                      allCustomers: allCustomers,
                      operatorName: operatorName,
                      operatorUid: operatorUid,
                    );
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildActionBtn({
    required String label,
    required IconData icon,
    required Color iconColor,
    required List<Color> gradientColors,
    required Color bgColor,
    required Color borderColor,
    required VoidCallback onTap,
  }) {
    return Material(
      color: bgColor,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: borderColor, width: 1.1),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: gradientColors,
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(11),
                  boxShadow: [
                    BoxShadow(
                      color: gradientColors.first.withOpacity(0.28),
                      blurRadius: 8,
                      offset: const Offset(0, 3),
                    ),
                  ],
                ),
                child: Icon(icon, color: Colors.white, size: 20),
              ),
              const SizedBox(height: 7),
              Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w800,
                  color: iconColor,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildExpiringBoxesSection(
    BuildContext context, {
    required List<Customer> expiringCustomers,
    required List<Customer> allCustomers,
    required List<CablePackage> packages,
  }) {
    final count = expiringCustomers.length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(6),
                    decoration: BoxDecoration(
                      color: AppColors.primaryBg,
                      borderRadius: BorderRadius.circular(9),
                    ),
                    child: const Icon(Icons.access_time_rounded, color: AppColors.primary, size: 17),
                  ),
                  const SizedBox(width: 8),
                  const Flexible(
                    child: Text(
                      "Expiring Boxes (Next 3 Days)",
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: AppColors.textPrimary),
                    ),
                  ),
                  const SizedBox(width: 7),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: count > 0 ? AppColors.primary : AppColors.primaryDark,
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      "$count",
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                  ),
                ],
              ),
            ),
            TextButton(
              onPressed: () => onNavigateToTab(2),
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text("View All", style: TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.bold)),
                  SizedBox(width: 3),
                  Icon(Icons.arrow_forward_rounded, color: AppColors.primary, size: 14),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),

        if (expiringCustomers.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 20),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: AppColors.border),
              boxShadow: AppColors.cardShadow,
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: const BoxDecoration(
                    color: AppColors.primaryBg,
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(Icons.verified_rounded, color: AppColors.primary, size: 18),
                ),
                const SizedBox(width: 10),
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      "No boxes expiring in the next 3 days!",
                      style: TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.bold, fontSize: 13),
                    ),
                    Text(
                      "All subscriber boxes are up to date.",
                      style: TextStyle(color: AppColors.textSecondary, fontSize: 11),
                    ),
                  ],
                ),
              ],
            ),
          )
        else
          ListView.separated(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: expiringCustomers.take(5).length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (context, index) {
              final cust = expiringCustomers[index];
              return _buildExpiringCard(
                context,
                cust: cust,
                allCustomers: allCustomers,
                packages: packages,
              );
            },
          ),
      ],
    );
  }

  Widget _buildExpiringCard(
    BuildContext context, {
    required Customer cust,
    required List<Customer> allCustomers,
    required List<CablePackage> packages,
  }) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final expDate = cust.expiryDate != null
        ? DateTime(cust.expiryDate!.year, cust.expiryDate!.month, cust.expiryDate!.day)
        : null;
    final diff = expDate != null ? expDate.difference(today).inDays : 0;

    String badgeText;
    Color badgeColor;
    if (diff < 0) {
      badgeText = "Expired";
      badgeColor = AppColors.danger;
    } else if (diff == 0) {
      badgeText = "Today";
      badgeColor = AppColors.warning;
    } else if (diff == 1) {
      badgeText = "Tomorrow";
      badgeColor = AppColors.primary;
    } else {
      badgeText = "in $diff Days";
      badgeColor = AppColors.primary;
    }

    // Initials
    final initials = cust.name.trim().isNotEmpty
        ? cust.name.trim().split(' ').map((e) => e.isNotEmpty ? e[0] : '').take(2).join().toUpperCase()
        : "CU";
    final currency = NumberFormat('#,##,###');

    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: AppColors.cardShadow,
      ),
      child: Column(
        children: [
          Row(
            children: [
              CircleAvatar(
                radius: 17,
                backgroundColor: AppColors.primaryBg,
                child: Text(
                  initials,
                  style: const TextStyle(
                    color: AppColors.primaryDark,
                    fontWeight: FontWeight.w800,
                    fontSize: 11.5,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      cust.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.bold,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 1),
                    Text(
                      [
                        "ID: ${cust.displayId}",
                        if (cust.area.isNotEmpty) cust.area,
                      ].join(" • "),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.textSecondary,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                    decoration: BoxDecoration(
                      color: badgeColor.withOpacity(0.11),
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: badgeColor.withOpacity(0.3)),
                    ),
                    child: Text(
                      badgeText,
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        color: badgeColor,
                      ),
                    ),
                  ),
                  if (cust.balanceAmount > 0) ...[
                    const SizedBox(height: 2),
                    Text(
                      "Due ₹${currency.format(cust.balanceAmount.toInt())}",
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: AppColors.danger,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                  ],
                ],
              ),
            ],
          ),
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
            decoration: BoxDecoration(
              color: AppColors.surfaceSecondary,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    cust.expiryDate != null
                        ? "Exp: ${DateFormat('dd MMM yy').format(cust.expiryDate!)}"
                        : "",
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textSecondary,
                      fontFeatures: [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
                InkWell(
                  onTap: () async {
                    if (cust.mobile.trim().isEmpty) {
                      AppFeedback.warning(
                        context,
                        "Mobile number not added for ${cust.name}. Edit customer to add one.",
                      );
                      return;
                    }
                    final ok = await WhatsAppService.makeCall(cust.mobile);
                    if (!ok && context.mounted) {
                      AppFeedback.error(context, "Unable to open phone dialer.");
                    }
                  },
                  borderRadius: BorderRadius.circular(16),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      shape: BoxShape.circle,
                      border: Border.all(color: AppColors.border),
                    ),
                    child: const Icon(Icons.call_outlined, size: 16, color: AppColors.textPrimary),
                  ),
                ),
                const SizedBox(width: 6),
                InkWell(
                  onTap: () async {
                    if (cust.mobile.trim().isEmpty) {
                      AppFeedback.warning(
                        context,
                        "Mobile number not added for ${cust.name}. Edit customer to add one.",
                      );
                      return;
                    }
                    final msg = WhatsAppService.getReminderMessage(
                      customerName: cust.name,
                      customerId: cust.displayId,
                      customerDocId: cust.id,
                      expiryDate: cust.expiryDate,
                      balanceAmount: cust.balanceAmount,
                    );
                    final ok = await WhatsAppService.sendWhatsApp(
                      mobile: cust.mobile,
                      message: msg,
                    );
                    if (!ok && context.mounted) {
                      AppFeedback.error(context, "Unable to open WhatsApp.");
                    }
                  },
                  borderRadius: BorderRadius.circular(16),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: const Color(0xFFF0FDF4),
                      shape: BoxShape.circle,
                      border: Border.all(color: const Color(0xFFBBF7D0)),
                    ),
                    child: const Icon(Icons.chat_bubble_rounded, size: 15, color: Color(0xFF16A34A)),
                  ),
                ),
                const SizedBox(width: 7),
                Builder(builder: (_) {
                  final renewal = NxtRenewalEligibility.evaluateCustomer(cust);
                  final isLocked = renewal.action == NxtRenewalAction.locked;
                  return InkWell(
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
                        allCustomers: allCustomers,
                        packages: packages,
                        operatorName: operatorName,
                        operatorUid: operatorUid,
                        preSelectedCustomer: cust,
                      );
                    },
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                      decoration: BoxDecoration(
                        color: isLocked ? const Color(0xFFF1F5F9) : AppColors.primary,
                        borderRadius: BorderRadius.circular(8),
                        border: isLocked
                            ? Border.all(color: const Color(0xFFCBD5E1))
                            : null,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            isLocked ? Icons.lock_clock_rounded : Icons.bolt_rounded,
                            size: 14,
                            color: isLocked ? const Color(0xFF64748B) : Colors.white,
                          ),
                          const SizedBox(width: 3),
                          Text(
                            renewal.label,
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w800,
                              color: isLocked ? const Color(0xFF64748B) : Colors.white,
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
    );
  }
}

/// Quick STB Locator Card on Homepage
class _StbQuickLocatorCard extends StatefulWidget {
  const _StbQuickLocatorCard({super.key});

  @override
  State<_StbQuickLocatorCard> createState() => _StbQuickLocatorCardState();
}

class _StbQuickLocatorCardState extends State<_StbQuickLocatorCard> {
  final TextEditingController _controller = TextEditingController();
  bool _isLoading = false;
  NxtTrackResult? _result;
  bool _showRawDebug = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _handleLocate() async {
    final text = _controller.text.trim();
    if (text.isEmpty) {
      AppFeedback.error(
        context,
        "Enter an STB Number or VC / Smartcard ID.",
      );
      return;
    }

    final hasCreds = await NxtDigitalService.hasCredentials();
    if (!hasCreds) {
      if (!mounted) return;
      AppFeedback.warning(
        context,
        "Please add your NXT Digital username & password first.",
      );
      NxtDigitalModals.showSettingsModal(context);
      return;
    }

    setState(() {
      _isLoading = true;
      _result = null;
      _showRawDebug = false;
    });

    final res = await NxtDigitalService.trackStb(text);

    if (mounted) {
      setState(() {
        _isLoading = false;
        _result = res;
      });
    }
  }

  Future<void> _handleScanBarcode() async {
    final code = await BarcodeScannerModal.scan(
      context,
      title: "Scan STB Barcode",
    );
    if (code != null && code.trim().isNotEmpty) {
      setState(() {
        _controller.text = code.trim();
      });
      _handleLocate();
    }
  }

  Widget _buildInfoRow(String label, String value, {Color? valueColor, bool isBold = false}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2.5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 105,
            child: Text(
              label,
              style: const TextStyle(fontSize: 11.5, color: AppColors.textSecondary, fontWeight: FontWeight.w500),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontSize: 12,
                color: valueColor ?? AppColors.textPrimary,
                fontWeight: isBold ? FontWeight.bold : FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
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
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.primaryBg,
                  borderRadius: BorderRadius.circular(9),
                  border: Border.all(color: AppColors.primaryBorder),
                ),
                child: const Icon(Icons.satellite_alt_rounded, color: AppColors.primary, size: 18),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      "STB Quick Locator",
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.bold,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    Text(
                      "Live search & retrack on NXT Digital Portal",
                      style: TextStyle(fontSize: 10.5, color: AppColors.textSecondary),
                    ),
                  ],
                ),
              ),
              InkWell(
                onTap: () => NxtDigitalModals.showSettingsModal(context),
                borderRadius: BorderRadius.circular(6),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: const Color(0xFFCBD5E1)),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.tune_rounded, size: 12, color: AppColors.textSecondary),
                      SizedBox(width: 4),
                      Text("Portal Login", style: TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: AppColors.textSecondary)),
                    ],
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Input field row
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _controller,
                  keyboardType: TextInputType.number,
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                  decoration: InputDecoration(
                    hintText: "Enter STB / VC Number...",
                    hintStyle: const TextStyle(fontWeight: FontWeight.normal, fontSize: 12, color: AppColors.textMuted),
                    prefixIcon: const Icon(Icons.search_rounded, color: AppColors.primary, size: 20),
                    suffixIcon: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (_controller.text.isNotEmpty)
                          IconButton(
                            icon: const Icon(Icons.clear_rounded, size: 16, color: AppColors.textMuted),
                            onPressed: () {
                              setState(() {
                                _controller.clear();
                                _result = null;
                              });
                            },
                          ),
                        IconButton(
                          tooltip: "Scan Barcode from Box",
                          icon: const Icon(Icons.qr_code_scanner_rounded, size: 20, color: AppColors.primary),
                          onPressed: _handleScanBarcode,
                        ),
                      ],
                    ),
                    filled: true,
                    fillColor: const Color(0xFFF8FAFC),
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                      borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                      borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                    ),
                  ),
                  onSubmitted: (_) => _handleLocate(),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                height: 42,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primaryDark,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    elevation: 0,
                  ),
                  onPressed: _isLoading ? null : _handleLocate,
                  child: _isLoading
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Row(
                          children: [
                            Icon(Icons.travel_explore_rounded, size: 16),
                            SizedBox(width: 4),
                            Text("Locate", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                          ],
                        ),
                ),
              ),
            ],
          ),

          // Result display
          if (_result != null) ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: _result!.isSuccess ? const Color(0xFFF0FDF4) : const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: _result!.isSuccess ? const Color(0xFFBBF7D0) : const Color(0xFFFECACA),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        _result!.isSuccess ? Icons.verified_rounded : Icons.info_outline_rounded,
                        color: _result!.isSuccess ? const Color(0xFF16A34A) : const Color(0xFFDC2626),
                        size: 18,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          _result!.isSuccess ? "STB Located on NXT Portal" : "Tracking Notice / Error",
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 12.5,
                            color: _result!.isSuccess ? const Color(0xFF166534) : const Color(0xFF991B1B),
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.8),
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(
                            color: _result!.isSuccess ? const Color(0xFFBBF7D0) : const Color(0xFFFECACA),
                          ),
                        ),
                        child: Text(
                          "${_result!.latencyMs}ms",
                          style: const TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: AppColors.textSecondary),
                        ),
                      ),
                    ],
                  ),
                  const Divider(height: 14),
                  if (_result!.customerName != null)
                    _buildInfoRow("Customer:", _result!.customerName!, isBold: true),
                  if (_result!.lcoCode != null)
                    _buildInfoRow("LCO Code:", _result!.lcoCode!),
                  if (_result!.canNumber != null)
                    _buildInfoRow("CAN Number:", _result!.canNumber!, valueColor: const Color(0xFF2563EB), isBold: true),
                  if (_result!.casType != null)
                    _buildInfoRow("CAS / Item:", "${_result!.casType} (${_result!.itemCode ?? ''})"),
                  _buildInfoRow("Server Msg:", _result!.rawMessage, valueColor: _result!.isSuccess ? const Color(0xFF166534) : const Color(0xFF991B1B)),

                  const SizedBox(height: 10),

                  // Action Buttons Row (1-Click Retrack + Send OSD + Debug Log)
                  Row(
                    children: [
                      Expanded(
                        child: SizedBox(
                          height: 36,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF16A34A),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                              elevation: 0,
                              padding: const EdgeInsets.symmetric(horizontal: 6),
                            ),
                            icon: const Icon(Icons.bolt_rounded, size: 15),
                            label: const Text(
                              "Refresh STB",
                              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 11),
                            ),
                            onPressed: () {
                              NxtDigitalModals.showRetrackModal(
                                context,
                                deviceId: _controller.text.trim(),
                                customerName: _result!.customerName ?? "Customer",
                              );
                            },
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: SizedBox(
                          height: 36,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFFEA580C),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                              elevation: 0,
                              padding: const EdgeInsets.symmetric(horizontal: 6),
                            ),
                            icon: const Icon(Icons.tv_rounded, size: 15),
                            label: const Text(
                              "Send OSD",
                              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 11),
                            ),
                            onPressed: () {
                              NxtDigitalModals.showOsdModal(
                                context,
                                deviceId: _controller.text.trim(),
                                customerName: _result!.customerName ?? "Customer",
                              );
                            },
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      SizedBox(
                        height: 36,
                        child: OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: AppColors.textSecondary,
                            side: const BorderSide(color: Color(0xFFCBD5E1)),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                            padding: const EdgeInsets.symmetric(horizontal: 8),
                          ),
                          onPressed: () {
                            setState(() => _showRawDebug = !_showRawDebug);
                          },
                          child: Text(
                            _showRawDebug ? "Hide Debug" : "Debug Log",
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold),
                          ),
                        ),
                      ),
                    ],
                  ),

                  // Raw Debug View
                  if (_showRawDebug) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0F172A),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text(
                                "RAW NXT RESPONSE",
                                style: TextStyle(color: Color(0xFF94A3B8), fontSize: 9.5, fontWeight: FontWeight.bold),
                              ),
                              InkWell(
                                onTap: () {
                                  Clipboard.setData(ClipboardData(text: _result!.rawResponse));
                                  AppFeedback.info(
                                    context,
                                    "Debug response copied.",
                                    duration: const Duration(seconds: 2),
                                  );
                                },
                                child: const Icon(Icons.copy_rounded, color: Colors.white70, size: 14),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            _result!.rawResponse,
                            style: const TextStyle(
                              fontFamily: 'monospace',
                              fontSize: 10,
                              color: Color(0xFF4ADE80),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _SparklineBackgroundPainter extends CustomPainter {
  final List<double> values;
  final Color color;
  final bool isDarkCard;

  const _SparklineBackgroundPainter({
    required this.values,
    required this.color,
    this.isDarkCard = false,
  });

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;

    double maxVal = 0;
    for (final v in values) {
      if (v > maxVal) maxVal = v;
    }
    // Avoid drawing a flat horizontal line across text when all values are 0
    if (maxVal <= 0) return;

    // Draw 7 sleek rounded mini-bars in the bottom-right corner (never crosses text)
    const double barWidth = 4.0;
    const double gap = 3.5;
    final int count = values.length;
    final double totalWidth = (count * barWidth) + ((count - 1) * gap);
    final double startX = size.width - totalWidth - 14;
    final double bottomY = size.height - 13;
    const double maxBarHeight = 24.0;

    for (int i = 0; i < count; i++) {
      final norm = (values[i] / maxVal).clamp(0.0, 1.0);
      final barHeight = norm > 0 ? (4.0 + norm * (maxBarHeight - 4.0)) : 3.0;
      final isToday = i == count - 1;
      final barPaint = Paint()
        ..color = color.withOpacity(
          isDarkCard
              ? (isToday ? 0.65 : 0.28)
              : (isToday ? 0.55 : 0.22),
        )
        ..style = PaintingStyle.fill;

      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(
          startX + i * (barWidth + gap),
          bottomY - barHeight,
          barWidth,
          barHeight,
        ),
        const Radius.circular(2),
      );
      canvas.drawRRect(rect, barPaint);
    }
  }

  @override
  bool shouldRepaint(covariant _SparklineBackgroundPainter oldDelegate) {
    return oldDelegate.values != values ||
        oldDelegate.color != color ||
        oldDelegate.isDarkCard != isDarkCard;
  }
}
