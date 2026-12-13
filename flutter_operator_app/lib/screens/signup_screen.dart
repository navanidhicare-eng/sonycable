import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../services/auth_service.dart';
import '../theme/app_theme.dart';
import '../widgets/otp_verification_sheet.dart';

class SignupScreen extends StatefulWidget {
  final AuthService authService;

  const SignupScreen({super.key, required this.authService});

  @override
  State<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends State<SignupScreen> {
  int _step = 0; // 0 = Account & Network, 1 = Service Area
  bool _obscurePassword = true;
  bool _creating = false;
  String? _error;

  final _ownerCtrl = TextEditingController();
  final _businessCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();

  final _stateCtrl = TextEditingController();
  final _districtCtrl = TextEditingController();
  final _mandalCtrl = TextEditingController();
  final _villageCtrl = TextEditingController();

  @override
  void dispose() {
    _ownerCtrl.dispose();
    _businessCtrl.dispose();
    _mobileCtrl.dispose();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _stateCtrl.dispose();
    _districtCtrl.dispose();
    _mandalCtrl.dispose();
    _villageCtrl.dispose();
    super.dispose();
  }

  void _goToStep2() {
    final owner = _ownerCtrl.text.trim();
    final biz = _businessCtrl.text.trim();
    final mob = _mobileCtrl.text.trim();
    final email = _emailCtrl.text.trim();
    final pass = _passCtrl.text.trim();

    if (owner.isEmpty) {
      setState(() => _error = "Please enter your Operator Name.");
      return;
    }
    if (biz.isEmpty) {
      setState(() => _error = "Please enter your Network / Cable Name.");
      return;
    }
    if (mob.length < 10) {
      setState(() => _error = "Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!email.contains('@') || !email.contains('.')) {
      setState(() => _error = "Please enter a valid email address.");
      return;
    }
    if (pass.length < 6) {
      setState(() => _error = "Password must be at least 6 characters.");
      return;
    }

    HapticFeedback.selectionClick();
    setState(() {
      _error = null;
      _step = 1;
    });
  }

  Future<void> _submit() async {
    final state = _stateCtrl.text.trim();
    final district = _districtCtrl.text.trim();
    final mandal = _mandalCtrl.text.trim();
    final village = _villageCtrl.text.trim();

    if (state.isEmpty || district.isEmpty || mandal.isEmpty || village.isEmpty) {
      setState(() {
        _error = "Please enter State, District, Mandal, and Village / Town.";
      });
      return;
    }

    setState(() {
      _creating = true;
      _error = null;
    });

    final email = _emailCtrl.text.trim();
    final sendErr = await widget.authService.sendSignupOtp(email: email);
    if (!mounted) return;

    if (sendErr != null) {
      setState(() {
        _creating = false;
        _error = sendErr;
      });
      return;
    }

    setState(() => _creating = false);

    final verified = await OtpVerificationSheet.show(
      context,
      email: email,
      onVerify: (otp) => widget.authService.verifySignupOtpAndRegister(
        email: email,
        otp: otp,
        ownerName: _ownerCtrl.text.trim(),
        businessName: _businessCtrl.text.trim(),
        mobile: _mobileCtrl.text.trim(),
        password: _passCtrl.text.trim(),
        state: state,
        district: district,
        mandal: mandal,
        village: village,
      ),
      onResend: () => widget.authService.sendSignupOtp(email: email),
    );

    if (!mounted || !verified) return;

    // Mark spotlight tour pending for this newly registered operator
    final uid = widget.authService.currentUser?.uid;
    if (uid != null && uid.isNotEmpty) {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool('onboarding_tour_pending_$uid', true);
    }

    HapticFeedback.lightImpact();
    if (mounted) {
      Navigator.of(context).pop(true);
    }
  }

  Widget _buildField({
    required TextEditingController controller,
    required String label,
    required String hint,
    required IconData icon,
    TextInputType? keyboardType,
    bool obscure = false,
    Widget? suffixIcon,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: AppColors.textSecondary,
          ),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: controller,
          keyboardType: keyboardType,
          obscureText: obscure,
          style: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: AppColors.textPrimary,
          ),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
            prefixIcon: Icon(icon, size: 19, color: AppColors.primary),
            suffixIcon: suffixIcon,
            filled: true,
            fillColor: AppColors.inputBg,
            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.border),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.border),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.primary, width: 1.6),
            ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
            child: Container(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Top Back & Step Pill
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      TextButton.icon(
                        onPressed: _creating
                            ? null
                            : () {
                                if (_step == 1) {
                                  setState(() {
                                    _step = 0;
                                    _error = null;
                                  });
                                } else {
                                  Navigator.of(context).pop(false);
                                }
                              },
                        icon: const Icon(Icons.arrow_back_rounded, size: 18),
                        label: Text(_step == 1 ? "Back to Step 1" : "Back to Login"),
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.textPrimary,
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                        decoration: BoxDecoration(
                          color: AppColors.primaryBg,
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.primaryBorder),
                        ),
                        child: Text(
                          "Step ${_step + 1} of 2",
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),

                  // Navy-Teal Hero Header
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFF0B192C), Color(0xFF0F2A44), Color(0xFF0D9488)],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(20),
                      boxShadow: [
                        BoxShadow(
                          color: const Color(0xFF0B192C).withOpacity(0.18),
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
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: Colors.white.withOpacity(0.14),
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.auto_awesome_rounded, color: Color(0xFF5EEAD4), size: 13),
                                  SizedBox(width: 5),
                                  Text(
                                    "14-DAY FREE TRIAL",
                                    style: TextStyle(
                                      color: Colors.white,
                                      fontSize: 10,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 0.5,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Text(
                          _step == 0 ? "Create Your Operator Account" : "Set Your Service Area",
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _step == 0
                              ? "Set up your network profile & login credentials."
                              : "Tell us where you operate to personalize your dashboard.",
                          style: TextStyle(
                            color: Colors.white.withOpacity(0.82),
                            fontSize: 12.5,
                          ),
                        ),
                        const SizedBox(height: 14),
                        // 2-Segment Progress Bar
                        Row(
                          children: [
                            Expanded(
                              child: Container(
                                height: 5,
                                decoration: BoxDecoration(
                                  color: const Color(0xFF5EEAD4),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Container(
                                height: 5,
                                decoration: BoxDecoration(
                                  color: _step == 1
                                      ? const Color(0xFF5EEAD4)
                                      : Colors.white.withOpacity(0.24),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  // Form Card
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: AppColors.border),
                      boxShadow: AppColors.cardShadow,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_step == 0) ...[
                          _buildField(
                            controller: _ownerCtrl,
                            label: "Operator Name *",
                            hint: "e.g. Ramesh Kumar",
                            icon: Icons.person_outline_rounded,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _businessCtrl,
                            label: "Network / Cable Name *",
                            hint: "e.g. Sri Sai Cable Network",
                            icon: Icons.tv_rounded,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _mobileCtrl,
                            label: "Mobile / Helpline Number *",
                            hint: "10-digit mobile number",
                            icon: Icons.phone_outlined,
                            keyboardType: TextInputType.phone,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _emailCtrl,
                            label: "Email Address *",
                            hint: "operator@cablekhata.in",
                            icon: Icons.email_outlined,
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _passCtrl,
                            label: "Password (min 6 chars) *",
                            hint: "Create a strong password",
                            icon: Icons.lock_outline_rounded,
                            obscure: _obscurePassword,
                            suffixIcon: IconButton(
                              onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                              icon: Icon(
                                _obscurePassword ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                                size: 19,
                                color: AppColors.textMuted,
                              ),
                            ),
                          ),
                        ] else ...[
                          _buildField(
                            controller: _stateCtrl,
                            label: "State *",
                            hint: "e.g. Andhra Pradesh / Telangana",
                            icon: Icons.map_outlined,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _districtCtrl,
                            label: "District *",
                            hint: "e.g. Guntur",
                            icon: Icons.location_city_outlined,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _mandalCtrl,
                            label: "Mandal *",
                            hint: "e.g. Tenali",
                            icon: Icons.account_balance_outlined,
                          ),
                          const SizedBox(height: 14),
                          _buildField(
                            controller: _villageCtrl,
                            label: "Village / Town *",
                            hint: "e.g. Angalakuduru",
                            icon: Icons.home_work_outlined,
                          ),
                          const SizedBox(height: 14),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: AppColors.primaryBg,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.primaryBorder),
                            ),
                            child: const Row(
                              children: [
                                Icon(Icons.verified_user_rounded, color: AppColors.primary, size: 18),
                                SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    "Includes 14 days full access + interactive app tour on your dashboard.",
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: AppColors.primaryDark,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],

                        if (_error != null) ...[
                          const SizedBox(height: 14),
                          Container(
                            padding: const EdgeInsets.all(11),
                            decoration: BoxDecoration(
                              color: AppColors.dangerBg,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: AppColors.dangerBorder),
                            ),
                            child: Text(
                              _error!,
                              style: const TextStyle(
                                color: AppColors.danger,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],

                        const SizedBox(height: 18),
                        SizedBox(
                          height: 50,
                          child: ElevatedButton(
                            onPressed: _creating
                                ? null
                                : (_step == 0 ? _goToStep2 : _submit),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primary,
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                              elevation: 2,
                            ),
                            child: _creating
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
                                  )
                                : Text(
                                    _step == 0 ? "Continue to Service Area →" : "Start 14-Day Free Trial →",
                                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                                  ),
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
      ),
    );
  }
}
