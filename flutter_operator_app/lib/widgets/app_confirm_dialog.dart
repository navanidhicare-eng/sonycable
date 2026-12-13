import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Modern, responsive confirmation AlertDialog with top icon badge,
/// plain-language copy, and side-by-side Expanded action buttons that
/// never stack awkwardly on small phones.
class AppConfirmDialog extends StatelessWidget {
  final IconData icon;
  final Color accentColor;
  final Color accentBg;
  final String title;
  final String message;
  final String cancelLabel;
  final String confirmLabel;
  final VoidCallback onConfirm;

  const AppConfirmDialog({
    super.key,
    required this.icon,
    required this.accentColor,
    required this.accentBg,
    required this.title,
    required this.message,
    this.cancelLabel = 'Cancel',
    required this.confirmLabel,
    required this.onConfirm,
  });

  static Future<bool?> show(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String message,
    required String confirmLabel,
    String cancelLabel = 'Cancel',
    bool isDestructive = false,
  }) {
    final accent = isDestructive ? AppColors.danger : AppColors.primary;
    final bg = isDestructive ? AppColors.dangerBg : AppColors.primaryBg;

    return showDialog<bool>(
      context: context,
      builder: (ctx) => AppConfirmDialog(
        icon: icon,
        accentColor: accent,
        accentBg: bg,
        title: title,
        message: message,
        cancelLabel: cancelLabel,
        confirmLabel: confirmLabel,
        onConfirm: () => Navigator.pop(ctx, true),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
      contentPadding: const EdgeInsets.fromLTRB(22, 24, 22, 16),
      actionsPadding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              color: accentBg,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: accentColor, size: 26),
          ),
          const SizedBox(height: 14),
          Text(
            title,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w800,
              color: AppColors.textPrimary,
              letterSpacing: -0.2,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 13.5,
              color: AppColors.textSecondary,
              height: 1.45,
            ),
          ),
        ],
      ),
      actions: [
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: () => Navigator.pop(context, false),
                child: Text(cancelLabel),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: accentColor,
                  foregroundColor: Colors.white,
                ),
                onPressed: onConfirm,
                child: Text(confirmLabel),
              ),
            ),
          ],
        ),
      ],
    );
  }
}
