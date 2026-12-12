import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../firebase_options.dart';
import '../models/models.dart';
import '../services/nxt_digital_service.dart';
import '../services/sms_service.dart';
import '../services/whatsapp_service.dart';
import '../theme/app_theme.dart';

class OperatorProfileScreen extends StatefulWidget {
  final OperatorModel? operator;
  final String operatorUid;

  const OperatorProfileScreen({
    super.key,
    required this.operator,
    required this.operatorUid,
  });

  @override
  State<OperatorProfileScreen> createState() => _OperatorProfileScreenState();
}

class _OperatorProfileScreenState extends State<OperatorProfileScreen> {
  final _formKey = GlobalKey<FormState>();
  late TextEditingController _nameController;
  late TextEditingController _businessNameController;
  late TextEditingController _helplineController;
  final _stateController = TextEditingController();
  final _districtController = TextEditingController();
  final _mandalController = TextEditingController();
  final _villageController = TextEditingController();

  bool _isSaving = false;
  bool _isSendingReset = false;
  String _planName = '';
  String _subStatus = '';
  DateTime? _expiresAt;

  // Per-operator Payment Gateway & NXT Self-Recharge sync
  final _gwKeyIdController = TextEditingController();
  final _gwSecretController = TextEditingController();
  final _nxtUserController = TextEditingController();
  final _nxtPassController = TextEditingController();
  String _gwProvider = 'cashfree';
  String _gwEnv = 'production';
  bool _gwConfigured = false;
  String _gwMaskedKey = '';
  bool _isEditingGateway = false;
  bool _nxtSynced = false;
  bool _nxtLocalConfigured = false;
  bool _isEditingNxt = false;
  bool _isSavingGateway = false;
  bool _isSyncingNxt = false;

  String get _tenantAdminId =>
      (widget.operator?.adminId.isNotEmpty == true)
          ? widget.operator!.adminId
          : widget.operatorUid;

  String get _resolvedEmail {
    final opEmail = widget.operator?.email.trim() ?? '';
    if (opEmail.isNotEmpty) return opEmail;
    return FirebaseAuth.instance.currentUser?.email?.trim() ?? '';
  }

  @override
  void initState() {
    super.initState();
    _nameController = TextEditingController(
      text: widget.operator?.name ?? 'Operator',
    );
    _businessNameController = TextEditingController(
      text: widget.operator?.businessName ?? 'CableKhata',
    );
    _helplineController = TextEditingController(
      text: widget.operator?.helpline ?? widget.operator?.mobile ?? '9010737882',
    );
    _loadTenantDetails();
    _loadSelfPayConfigs();
    NxtDigitalService.hasCredentials().then((hasLocal) {
      if (!mounted) return;
      setState(() {
        _nxtLocalConfigured = hasLocal;
      });
    });
  }

  String get _apiBaseUrl {
    const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
    if (definedBaseUrl.isNotEmpty) return definedBaseUrl;
    return (DefaultFirebaseOptions.isStaging || (kIsWeb && Uri.base.host == 'localhost'))
        ? 'http://localhost:9002'
        : WhatsAppService.publicBaseUrl;
  }

  Future<void> _loadSelfPayConfigs() async {
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      if (token == null) return;
      final headers = {'Authorization': 'Bearer $token'};
      final results = await Future.wait([
        http.get(Uri.parse('$_apiBaseUrl/api/operator/payment-config'), headers: headers),
        http.get(Uri.parse('$_apiBaseUrl/api/operator/nxt-config'), headers: headers),
      ]);
      if (!mounted) return;
      if (results[0].statusCode == 200) {
        final d = jsonDecode(results[0].body) as Map<String, dynamic>;
        setState(() {
          _gwConfigured = d['configured'] == true;
          if (_gwConfigured) WhatsAppService.hasPaymentGateway = true;
          if (d['provider'] != null) _gwProvider = d['provider'].toString();
          if (d['environment'] != null) _gwEnv = d['environment'].toString();
          _gwMaskedKey = (d['maskedKey'] ?? '').toString();
        });
      }
      if (results[1].statusCode == 200) {
        final d = jsonDecode(results[1].body) as Map<String, dynamic>;
        setState(() {
          _nxtSynced = d['configured'] == true;
        });
      }
    } catch (_) {}
  }

  Future<void> _savePaymentGatewayConfig() async {
    final keyId = _gwKeyIdController.text.trim();
    final keySecret = _gwSecretController.text.trim();
    if (keyId.isEmpty || keySecret.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter both App ID / Key ID and Secret Key.'),
          backgroundColor: AppColors.danger,
        ),
      );
      return;
    }
    setState(() => _isSavingGateway = true);
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      if (token == null) throw Exception('Not signed in');
      final res = await http.post(
        Uri.parse('$_apiBaseUrl/api/operator/payment-config'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
        body: jsonEncode({
          'provider': _gwProvider,
          'environment': _gwEnv,
          'keyId': keyId,
          'keySecret': keySecret,
        }),
      );
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200 || data['success'] != true) {
        throw Exception(data['error'] ?? 'Failed to save gateway config');
      }
      if (!mounted) return;
      WhatsAppService.hasPaymentGateway = true;
      setState(() {
        _gwConfigured = true;
        _isEditingGateway = false;
        _gwMaskedKey = (data['maskedKey'] ?? '').toString();
        _gwKeyIdController.clear();
        _gwSecretController.clear();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Payment Gateway saved & encrypted! ✅'),
          backgroundColor: AppColors.success,
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error: $e'), backgroundColor: AppColors.danger),
        );
      }
    } finally {
      if (mounted) setState(() => _isSavingGateway = false);
    }
  }

  Future<void> _syncNxtForSelfRecharge() async {
    final u = _nxtUserController.text.trim();
    final p = _nxtPassController.text.trim();
    if (u.isEmpty || p.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter your NXT Portal Username and Password.'),
          backgroundColor: AppColors.danger,
        ),
      );
      return;
    }
    setState(() => _isSyncingNxt = true);
    try {
      await NxtDigitalService.saveCredentials(u, p);
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      if (token == null) throw Exception('Not signed in');
      final res = await http.post(
        Uri.parse('$_apiBaseUrl/api/operator/nxt-config'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
        body: jsonEncode({'username': u, 'password': p, 'enabled': true}),
      );
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200 || data['success'] != true) {
        throw Exception(data['error'] ?? 'Failed to verify & sync NXT login');
      }
      if (!mounted) return;
      setState(() {
        _nxtSynced = true;
        _nxtLocalConfigured = true;
        _isEditingNxt = false;
        _nxtUserController.clear();
        _nxtPassController.clear();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('NXT Portal Login verified, saved & synced! ✅'),
          backgroundColor: AppColors.success,
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error: $e'), backgroundColor: AppColors.danger),
        );
      }
    } finally {
      if (mounted) setState(() => _isSyncingNxt = false);
    }
  }

  Future<void> _loadTenantDetails() async {
    try {
      final doc = await FirebaseFirestore.instance
          .collection('tenants')
          .doc(_tenantAdminId)
          .get();
      if (!doc.exists || !mounted) return;
      final d = doc.data() ?? {};
      final rawExp = d['validUntil'] ?? d['trialEndsAt'];
      DateTime? parsedExp;
      if (rawExp is Timestamp) {
        parsedExp = rawExp.toDate();
      } else if (rawExp is String) {
        parsedExp = DateTime.tryParse(rawExp);
      }
      setState(() {
        _stateController.text = (d['state'] ?? '').toString();
        _districtController.text = (d['district'] ?? '').toString();
        _mandalController.text = (d['mandal'] ?? '').toString();
        _villageController.text = (d['village'] ?? '').toString();
        _planName = (d['plan'] ?? 'trial').toString();
        _subStatus = (d['status'] ?? 'trial').toString();
        _expiresAt = parsedExp;
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _nameController.dispose();
    _businessNameController.dispose();
    _helplineController.dispose();
    _stateController.dispose();
    _districtController.dispose();
    _mandalController.dispose();
    _villageController.dispose();
    super.dispose();
  }

  Future<void> _saveProfile() async {
    if (!_formKey.currentState!.validate()) return;

    final newName = _nameController.text.trim();
    final newBusinessName = _businessNameController.text.trim();
    final newHelpline = _helplineController.text.trim();
    final state = _stateController.text.trim();
    final district = _districtController.text.trim();
    final mandal = _mandalController.text.trim();
    final village = _villageController.text.trim();

    setState(() => _isSaving = true);

    try {
      final staffQuery = await FirebaseFirestore.instance
          .collection('staff')
          .where('uid', isEqualTo: widget.operatorUid)
          .limit(1)
          .get();

      if (staffQuery.docs.isNotEmpty) {
        await staffQuery.docs.first.reference.update({
          'name': newName,
          'businessName': newBusinessName,
          'helpline': newHelpline,
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }

      await FirebaseFirestore.instance.collection('tenants').doc(_tenantAdminId).set({
        'businessName': newBusinessName,
        'helpline': newHelpline,
        'ownerName': newName,
        'state': state,
        'district': district,
        'mandal': mandal,
        'village': village,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));

      await FirebaseFirestore.instance.collection('users').doc(widget.operatorUid).set({
        'name': newName,
        'businessName': newBusinessName,
        'mobile': newHelpline,
        'state': state,
        'district': district,
        'mandal': mandal,
        'village': village,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));

      final resolvedName = (newBusinessName.trim().isEmpty ||
              newBusinessName.trim() == 'Sony Cable Network')
          ? 'SONY CABLE & DTH SERVICE'
          : newBusinessName.trim();
      WhatsAppService.businessName = resolvedName;
      WhatsAppService.helpline = newHelpline;
      SmsService.businessName = resolvedName;

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('operator_name', newName);
      await prefs.setString('operator_business_name', newBusinessName);
      await prefs.setString('operator_helpline', newHelpline);

      HapticFeedback.lightImpact();

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Row(
              children: [
                Icon(Icons.check_circle_rounded, color: Colors.white, size: 20),
                SizedBox(width: 8),
                Expanded(
                  child: Text("Profile & Network Info saved successfully!"),
                ),
              ],
            ),
            backgroundColor: AppColors.success,
            behavior: SnackBarBehavior.floating,
          ),
        );
        Navigator.pop(context, true);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text("Error saving profile: $e"),
            backgroundColor: AppColors.danger,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _sendPasswordReset() async {
    final email = _resolvedEmail;
    if (email.isEmpty || !email.contains('@')) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text("No valid registered email found for this account."),
          backgroundColor: AppColors.danger,
        ),
      );
      return;
    }

    setState(() => _isSendingReset = true);
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
      HapticFeedback.lightImpact();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text("Password reset link sent to $email (check Inbox/Spam)."),
            backgroundColor: AppColors.success,
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    } on FirebaseAuthException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(e.message ?? "Could not send password reset email."),
            backgroundColor: AppColors.danger,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _isSendingReset = false);
    }
  }

  void _openRenewPage() {
    if (_tenantAdminId.isEmpty) return;
    const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
    final baseUrl = definedBaseUrl.isNotEmpty
        ? definedBaseUrl
        : ((DefaultFirebaseOptions.isStaging || (kIsWeb && Uri.base.host == 'localhost'))
            ? 'http://localhost:9002'
            : WhatsAppService.publicBaseUrl);
    launchUrl(
      Uri.parse('$baseUrl/subscribe?tenantId=${Uri.encodeComponent(_tenantAdminId)}&plan=monthly'),
      mode: LaunchMode.externalApplication,
    );
  }

  Widget _buildSectionHeading(String title) {
    return Row(
      children: [
        Container(
          width: 4,
          height: 14,
          decoration: BoxDecoration(
            color: AppColors.primary,
            borderRadius: BorderRadius.circular(2),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          title,
          style: const TextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.1,
            color: AppColors.textSecondary,
          ),
        ),
      ],
    );
  }

  InputDecoration _fieldDecoration({
    required String label,
    required String hint,
    required IconData icon,
    Color iconColor = AppColors.primary,
  }) {
    return InputDecoration(
      labelText: label,
      hintText: hint,
      prefixIcon: Icon(icon, color: iconColor, size: 19),
      filled: true,
      fillColor: AppColors.inputBg,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    );
  }

  @override
  Widget build(BuildContext context) {
    final operatorName = _nameController.text.isNotEmpty
        ? _nameController.text
        : (widget.operator?.name ?? "Operator");
    final initialLetter = operatorName.isNotEmpty ? operatorName[0].toUpperCase() : "O";
    final email = _resolvedEmail;
    final role = widget.operator?.role.isNotEmpty == true ? widget.operator!.role : "Admin";
    final daysLeft = _expiresAt?.difference(DateTime.now()).inDays;
    final expStr = _expiresAt != null ? DateFormat('dd MMM yyyy').format(_expiresAt!) : 'Not Set';

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text(
          "Operator Profile & Security",
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
        ),
        backgroundColor: Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. CableKhata Navy-Teal Profile Hero Card
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [Color(0xFF0B192C), Color(0xFF0F2A44), Color(0xFF0D9488)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(20),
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
                      children: [
                        CircleAvatar(
                          radius: 26,
                          backgroundColor: Colors.white,
                          child: Text(
                            initialLetter,
                            style: const TextStyle(
                              color: AppColors.primaryDark,
                              fontWeight: FontWeight.w900,
                              fontSize: 22,
                            ),
                          ),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      operatorName,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w800,
                                        fontSize: 17.5,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFA7F3D0),
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: Text(
                                      role.toUpperCase(),
                                      style: const TextStyle(
                                        color: Color(0xFF065F46),
                                        fontSize: 9.5,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 3),
                              Text(
                                _businessNameController.text.isNotEmpty
                                    ? _businessNameController.text
                                    : 'CableKhata',
                                style: const TextStyle(
                                  color: Color(0xFF99F6E4),
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              if (email.isNotEmpty) ...[
                                const SizedBox(height: 2),
                                Text(
                                  email,
                                  style: const TextStyle(color: Colors.white70, fontSize: 12),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ),
                    if (_expiresAt != null) ...[
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.11),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.workspace_premium_rounded, color: Color(0xFF99F6E4), size: 18),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    "${_planName.toUpperCase()} • ${_subStatus.toUpperCase()}",
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  Text(
                                    "Valid until $expStr${daysLeft != null ? ' (${daysLeft >= 0 ? "$daysLeft days left" : "Expired"})' : ''}",
                                    style: const TextStyle(
                                      color: Colors.white70,
                                      fontSize: 11,
                                      fontFeatures: [FontFeature.tabularFigures()],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            TextButton(
                              onPressed: _openRenewPage,
                              style: TextButton.styleFrom(
                                backgroundColor: Colors.white,
                                foregroundColor: AppColors.primaryDark,
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                minimumSize: Size.zero,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                              ),
                              child: const Text(
                                "Renew",
                                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 20),

              // 2. Network, Helpline & Location Details
              _buildSectionHeading("NETWORK, HELPLINE & LOCATION DETAILS"),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.border),
                  boxShadow: AppColors.cardShadow,
                ),
                child: Column(
                  children: [
                    TextFormField(
                      controller: _nameController,
                      decoration: _fieldDecoration(
                        label: "Operator Name *",
                        hint: "e.g. Prasad",
                        icon: Icons.person_outline_rounded,
                      ),
                      validator: (val) => (val == null || val.trim().isEmpty) ? "Please enter your name" : null,
                      onChanged: (_) => setState(() {}),
                    ),
                    const SizedBox(height: 14),
                    TextFormField(
                      controller: _businessNameController,
                      decoration: _fieldDecoration(
                        label: "Network Name (Shown in Receipts & App) *",
                        hint: "e.g. Sri Sai Cable Network",
                        icon: Icons.tv_rounded,
                        iconColor: AppColors.primaryDark,
                      ),
                      validator: (val) => (val == null || val.trim().isEmpty) ? "Please enter your network name" : null,
                      onChanged: (_) => setState(() {}),
                    ),
                    const SizedBox(height: 14),
                    TextFormField(
                      controller: _helplineController,
                      keyboardType: TextInputType.phone,
                      decoration: _fieldDecoration(
                        label: "Mobile / Helpline Number *",
                        hint: "e.g. 9010737882",
                        icon: Icons.phone_in_talk_rounded,
                        iconColor: const Color(0xFF059669),
                      ),
                      validator: (val) {
                        if (val == null || val.trim().isEmpty) return "Please enter helpline number";
                        if (val.trim().length < 10) return "Enter valid 10-digit number";
                        return null;
                      },
                      onChanged: (_) => setState(() {}),
                    ),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: _stateController,
                            decoration: _fieldDecoration(
                              label: "State",
                              hint: "Andhra Pradesh",
                              icon: Icons.map_outlined,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: _districtController,
                            decoration: _fieldDecoration(
                              label: "District",
                              hint: "District",
                              icon: Icons.location_city_outlined,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: _mandalController,
                            decoration: _fieldDecoration(
                              label: "Mandal",
                              hint: "Mandal",
                              icon: Icons.account_balance_outlined,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: _villageController,
                            decoration: _fieldDecoration(
                              label: "Village / Town",
                              hint: "Village",
                              icon: Icons.home_work_outlined,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton.icon(
                        onPressed: _isSaving ? null : _saveProfile,
                        icon: _isSaving
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2.5),
                              )
                            : const Icon(Icons.check_rounded, color: Colors.white),
                        label: Text(
                          _isSaving ? "Saving..." : "Save Profile & Network Settings",
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          elevation: 0,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              // 3. Account & Password Security
              _buildSectionHeading("ACCOUNT & PASSWORD SECURITY"),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.border),
                  boxShadow: AppColors.cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: AppColors.primaryBg,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(Icons.lock_reset_rounded, color: AppColors.primary, size: 20),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                "Reset Login Password",
                                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                              ),
                              Text(
                                email.isNotEmpty
                                    ? "Send a password reset link to $email"
                                    : "Registered email not available",
                                style: const TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      height: 44,
                      child: OutlinedButton.icon(
                        onPressed: (_isSendingReset || email.isEmpty) ? null : _sendPasswordReset,
                        icon: _isSendingReset
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
                              )
                            : const Icon(Icons.mark_email_read_outlined, size: 18),
                        label: Text(
                          _isSendingReset ? "Sending Reset Link..." : "Send Password Reset Email",
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.primaryDark,
                          side: const BorderSide(color: AppColors.primaryBorder, width: 1.3),
                          backgroundColor: AppColors.primaryBg,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              // 4. Customer Self-Pay Gateway & NXT Sync (Admin only)
              if (role.toLowerCase() == 'admin' || role.toLowerCase() == 'superadmin') ...[
                _buildSectionHeading("Customer Self-Pay & Gateway"),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.qr_code_2_rounded, color: AppColors.primary, size: 20),
                          const SizedBox(width: 8),
                          const Expanded(
                            child: Text(
                              "Your Payment Gateway Keys",
                              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5, color: AppColors.textPrimary),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: _gwConfigured ? const Color(0xFFF0FDF4) : AppColors.warningBg,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              _gwConfigured ? "${_gwProvider.toUpperCase()} ($_gwMaskedKey)" : "Not Set",
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.bold,
                                color: _gwConfigured ? const Color(0xFF15803D) : const Color(0xFF92400E),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        "Customer online payments go directly to your bank account via your own Cashfree or Razorpay keys.",
                        style: TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: DropdownButtonFormField<String>(
                              initialValue: _gwProvider,
                              isExpanded: true,
                              decoration: InputDecoration(
                                labelText: "Gateway",
                                isDense: true,
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                              items: const [
                                DropdownMenuItem(value: 'cashfree', child: Text('Cashfree', overflow: TextOverflow.ellipsis)),
                                DropdownMenuItem(value: 'razorpay', child: Text('Razorpay', overflow: TextOverflow.ellipsis)),
                              ],
                              onChanged: (_gwConfigured && !_isEditingGateway)
                                  ? null
                                  : (v) {
                                      if (v != null) setState(() => _gwProvider = v);
                                    },
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: DropdownButtonFormField<String>(
                              initialValue: _gwEnv,
                              isExpanded: true,
                              decoration: InputDecoration(
                                labelText: "Mode",
                                isDense: true,
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                              items: const [
                                DropdownMenuItem(value: 'production', child: Text('Live (Prod)', overflow: TextOverflow.ellipsis)),
                                DropdownMenuItem(value: 'sandbox', child: Text('Test (Sandbox)', overflow: TextOverflow.ellipsis)),
                              ],
                              onChanged: (_gwConfigured && !_isEditingGateway)
                                  ? null
                                  : (v) {
                                      if (v != null) setState(() => _gwEnv = v);
                                    },
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      if (_gwConfigured && !_isEditingGateway) ...[
                        TextFormField(
                          key: const ValueKey('gw_masked_id'),
                          initialValue: '••••••••••••',
                          readOnly: true,
                          decoration: InputDecoration(
                            labelText: _gwProvider == 'cashfree' ? "Cashfree App ID (Configured)" : "Razorpay Key ID (Configured)",
                            isDense: true,
                            filled: true,
                            fillColor: AppColors.surfaceSecondary,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextFormField(
                          key: const ValueKey('gw_masked_secret'),
                          initialValue: '••••••••••••••••••••',
                          readOnly: true,
                          decoration: InputDecoration(
                            labelText: _gwProvider == 'cashfree' ? "Cashfree Secret Key (Configured)" : "Razorpay Key Secret (Configured)",
                            isDense: true,
                            filled: true,
                            fillColor: AppColors.surfaceSecondary,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 12),
                        SizedBox(
                          width: double.infinity,
                          height: 42,
                          child: OutlinedButton.icon(
                            onPressed: () {
                              _gwKeyIdController.clear();
                              _gwSecretController.clear();
                              setState(() => _isEditingGateway = true);
                            },
                            icon: const Icon(Icons.edit_outlined, size: 16),
                            label: const Text("Edit Gateway Keys", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: AppColors.primaryDark,
                              side: const BorderSide(color: AppColors.border, width: 1.3),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                          ),
                        ),
                      ] else ...[
                        TextField(
                          controller: _gwKeyIdController,
                          decoration: InputDecoration(
                            labelText: _gwProvider == 'cashfree' ? "Cashfree App ID" : "Razorpay Key ID",
                            isDense: true,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _gwSecretController,
                          obscureText: true,
                          decoration: InputDecoration(
                            labelText: _gwProvider == 'cashfree' ? "Cashfree Secret Key" : "Razorpay Key Secret",
                            isDense: true,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            if (_gwConfigured) ...[
                              TextButton(
                                onPressed: _isSavingGateway
                                    ? null
                                    : () {
                                        _gwKeyIdController.clear();
                                        _gwSecretController.clear();
                                        setState(() => _isEditingGateway = false);
                                      },
                                child: const Text("Cancel"),
                              ),
                              const SizedBox(width: 8),
                            ],
                            Expanded(
                              child: SizedBox(
                                height: 42,
                                child: ElevatedButton.icon(
                                  onPressed: _isSavingGateway ? null : _savePaymentGatewayConfig,
                                  icon: _isSavingGateway
                                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                      : const Icon(Icons.lock_outline_rounded, size: 16),
                                  label: const Text("Save Encrypted Gateway Keys", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.primaryDark,
                                    foregroundColor: Colors.white,
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                      const SizedBox(height: 12),
                      const Divider(),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          const Icon(Icons.satellite_alt_rounded, color: Color(0xFF0284C7), size: 18),
                          const SizedBox(width: 8),
                          const Expanded(
                            child: Text(
                              "NXT Digital Portal Login",
                              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5, color: AppColors.textPrimary),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: (_nxtSynced || _nxtLocalConfigured) ? const Color(0xFFF0FDF4) : AppColors.warningBg,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              (_nxtSynced || _nxtLocalConfigured) ? "Active" : "Not Set",
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.bold,
                                color: (_nxtSynced || _nxtLocalConfigured) ? const Color(0xFF15803D) : const Color(0xFF92400E),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        "Used for operator recharges, live wallet balance & customer self-recharge.",
                        style: TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                      ),
                      const SizedBox(height: 10),
                      if ((_nxtSynced || _nxtLocalConfigured) && !_isEditingNxt) ...[
                        TextFormField(
                          key: const ValueKey('nxt_masked_user'),
                          initialValue: '••••••••••••',
                          readOnly: true,
                          decoration: InputDecoration(
                            labelText: "NXT LCO / Subuser ID (Configured)",
                            isDense: true,
                            filled: true,
                            fillColor: AppColors.surfaceSecondary,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextFormField(
                          key: const ValueKey('nxt_masked_pass'),
                          initialValue: '••••••••••••',
                          readOnly: true,
                          decoration: InputDecoration(
                            labelText: "NXT Portal Password (Configured)",
                            isDense: true,
                            filled: true,
                            fillColor: AppColors.surfaceSecondary,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 12),
                        SizedBox(
                          width: double.infinity,
                          height: 42,
                          child: OutlinedButton.icon(
                            onPressed: () {
                              _nxtUserController.clear();
                              _nxtPassController.clear();
                              setState(() => _isEditingNxt = true);
                            },
                            icon: const Icon(Icons.edit_outlined, size: 16),
                            label: const Text("Edit NXT Login", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFF0284C7),
                              side: const BorderSide(color: Color(0xFF7DD3FC), width: 1.3),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                          ),
                        ),
                      ] else ...[
                        TextField(
                          controller: _nxtUserController,
                          decoration: InputDecoration(
                            labelText: "NXT LCO / Subuser ID (e.g. LCO200031351)",
                            isDense: true,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _nxtPassController,
                          obscureText: true,
                          decoration: InputDecoration(
                            labelText: "NXT Portal Password",
                            isDense: true,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            if (_nxtSynced || _nxtLocalConfigured) ...[
                              TextButton(
                                onPressed: _isSyncingNxt
                                    ? null
                                    : () {
                                        _nxtUserController.clear();
                                        _nxtPassController.clear();
                                        setState(() => _isEditingNxt = false);
                                      },
                                child: const Text("Cancel"),
                              ),
                              const SizedBox(width: 8),
                            ],
                            Expanded(
                              child: SizedBox(
                                height: 42,
                                child: OutlinedButton.icon(
                                  onPressed: _isSyncingNxt ? null : _syncNxtForSelfRecharge,
                                  icon: _isSyncingNxt
                                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                                      : const Icon(Icons.verified_user_outlined, size: 16),
                                  label: Text(
                                    _isSyncingNxt ? "Verifying & Syncing..." : "Verify, Save & Sync NXT Login",
                                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                                  ),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: const Color(0xFF0284C7),
                                    side: const BorderSide(color: Color(0xFF7DD3FC), width: 1.3),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 20),
              ],

              // 5. Live Customer Message Preview
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFF0FDF4),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFBBF7D0)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Row(
                      children: [
                        Icon(Icons.mark_chat_read_rounded, color: Color(0xFF16A34A), size: 18),
                        SizedBox(width: 8),
                        Text(
                          "Live Customer Message Preview",
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: Color(0xFF166534)),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFDCFCE7)),
                      ),
                      child: Text(
                        "Recharge Successful!\n"
                        "Network: ${_businessNameController.text.trim()}\n"
                        "Customer ID: 101 (Ramesh)\n"
                        "Pack: ₹300 (Validity: 30 Days)\n"
                        "Helpline: ${_helplineController.text.trim()}",
                        style: const TextStyle(fontSize: 12, color: AppColors.textPrimary, height: 1.4),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 30),
            ],
          ),
        ),
      ),
    );
  }
}
