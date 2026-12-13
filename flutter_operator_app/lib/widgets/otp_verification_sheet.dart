import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../theme/app_theme.dart';
import 'app_feedback.dart';

/// Modern, non-dismissible 6-digit Email OTP verification sheet styled in
/// CableKhata Navy + Teal. Waits for explicit button tap before verifying.
class OtpVerificationSheet extends StatefulWidget {
  final String email;
  final Future<String?> Function(String otp) onVerify;
  final Future<String?> Function() onResend;

  const OtpVerificationSheet({
    super.key,
    required this.email,
    required this.onVerify,
    required this.onResend,
  });

  static Future<bool> show(
    BuildContext context, {
    required String email,
    required Future<String?> Function(String otp) onVerify,
    required Future<String?> Function() onResend,
  }) async {
    final result = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      isDismissible: false,
      enableDrag: false,
      useSafeArea: true,
      barrierColor: Colors.black54,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (_) => PopScope(
        canPop: false,
        child: OtpVerificationSheet(
          email: email,
          onVerify: onVerify,
          onResend: onResend,
        ),
      ),
    );
    return result == true;
  }

  @override
  State<OtpVerificationSheet> createState() => _OtpVerificationSheetState();
}

class _OtpVerificationSheetState extends State<OtpVerificationSheet> {
  final _otpController = TextEditingController();
  final _focusNode = FocusNode();
  Timer? _timer;
  int _cooldownSec = 60;
  bool _isVerifying = false;
  bool _isResending = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _startCooldown();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _otpController.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  void _startCooldown() {
    _timer?.cancel();
    setState(() => _cooldownSec = 60);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_cooldownSec <= 1) {
        t.cancel();
        setState(() => _cooldownSec = 0);
      } else {
        setState(() => _cooldownSec -= 1);
      }
    });
  }

  Future<void> _submit() async {
    final code = _otpController.text.trim();
    if (code.length != 6) {
      setState(() => _error = 'Enter all 6 digits from your email first.');
      return;
    }

    setState(() {
      _isVerifying = true;
      _error = null;
    });

    final err = await widget.onVerify(code);
    if (!mounted) return;

    if (err != null) {
      setState(() {
        _isVerifying = false;
        _error = err;
      });
      return;
    }

    HapticFeedback.lightImpact();
    Navigator.pop(context, true);
  }

  Future<void> _handleResend() async {
    if (_cooldownSec > 0 || _isResending) return;
    setState(() {
      _isResending = true;
      _error = null;
    });

    final err = await widget.onResend();
    if (!mounted) return;

    setState(() => _isResending = false);
    if (err != null) {
      setState(() => _error = err);
      return;
    }

    _otpController.clear();
    _startCooldown();
    AppFeedback.success(context, 'New 6-digit code sent to ${widget.email}.');
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    final currentText = _otpController.text;

    return Center(
      heightFactor: 1,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: Responsive.modalMaxWidth(context)),
        child: Padding(
          padding: EdgeInsets.only(bottom: bottomInset),
          child: SafeArea(
            top: false,
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(18, 16, 18, 20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Modern Navy -> Teal Hero Header Card
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [AppColors.primaryDark, AppColors.primary],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.16),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: Colors.white.withValues(alpha: 0.25),
                            ),
                          ),
                          child: const Icon(
                            Icons.mark_email_read_rounded,
                            color: Colors.white,
                            size: 22,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Verify Your Email',
                                style: TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.w800,
                                  color: Colors.white,
                                  letterSpacing: -0.2,
                                ),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                'Enter the 6-digit code sent to\n${widget.email}',
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  color: Color(0xFFCCFBF1),
                                  height: 1.35,
                                ),
                              ),
                            ],
                          ),
                        ),
                        TextButton(
                          onPressed: _isVerifying
                              ? null
                              : () => Navigator.pop(context, false),
                          style: TextButton.styleFrom(
                            foregroundColor: Colors.white,
                            backgroundColor: Colors.white.withValues(alpha: 0.14),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            minimumSize: const Size(0, 32),
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          child: const Text(
                            'Change',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  if (_error != null) ...[
                    AppInlineBanner(
                      type: AppFeedbackType.error,
                      title: 'Check Verification Code',
                      message: _error!,
                    ),
                    const SizedBox(height: 14),
                  ],
                  // 6 Segmented OTP Boxes + seamless backing TextField
                  GestureDetector(
                    onTap: () => _focusNode.requestFocus(),
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        Row(
                          children: List.generate(6, (idx) {
                            final hasChar = idx < currentText.length;
                            final isCurrent = idx == currentText.length ||
                                (currentText.length == 6 && idx == 5);
                            final char = hasChar ? currentText[idx] : '';
                            return Expanded(
                              child: AnimatedContainer(
                                duration: const Duration(milliseconds: 140),
                                height: 54,
                                margin: EdgeInsets.only(right: idx == 5 ? 0 : 7),
                                decoration: BoxDecoration(
                                  color: hasChar
                                      ? AppColors.primaryBg
                                      : AppColors.inputBg,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(
                                    color: isCurrent
                                        ? AppColors.primary
                                        : hasChar
                                            ? AppColors.primaryBorder
                                            : AppColors.border,
                                    width: isCurrent ? 1.8 : 1.2,
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  char.isEmpty ? '•' : char,
                                  style: TextStyle(
                                    fontSize: char.isEmpty ? 18 : 22,
                                    fontWeight: FontWeight.w800,
                                    color: char.isEmpty
                                        ? AppColors.textMuted
                                        : AppColors.primaryDark,
                                    fontFeatures: const [
                                      FontFeature.tabularFigures(),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          }),
                        ),
                        Opacity(
                          opacity: 0.0,
                          child: TextField(
                            controller: _otpController,
                            focusNode: _focusNode,
                            autofocus: true,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            inputFormatters: [
                              FilteringTextInputFormatter.digitsOnly,
                            ],
                            onChanged: (_) => setState(() {
                              if (_error != null) _error = null;
                            }),
                            decoration: const InputDecoration(
                              counterText: '',
                              border: InputBorder.none,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Expanded(
                        child: Text(
                          'Check Inbox or Spam folder',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      TextButton(
                        onPressed: (_cooldownSec > 0 || _isResending || _isVerifying)
                            ? null
                            : _handleResend,
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          backgroundColor: AppColors.primaryBg,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          minimumSize: const Size(0, 34),
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        child: Text(
                          _isResending
                              ? 'Sending...'
                              : _cooldownSec > 0
                                  ? 'Resend (${_cooldownSec}s)'
                                  : 'Resend Code',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    height: 50,
                    child: ElevatedButton(
                      onPressed: _isVerifying ? null : _submit,
                      child: _isVerifying
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                color: Colors.white,
                                strokeWidth: 2,
                              ),
                            )
                          : const Text('Verify & Create Account'),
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
