import 'dart:async';
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

enum AppFeedbackType { success, error, warning, info }

/// Centralized, top-floating feedback pill and inline guidance system.
///
/// Positioned below the status bar so it is never covered by the keyboard or
/// bottom navigation bar, with high-contrast icon + plain-language copy for
/// low-literacy field operators.
class AppFeedback {
  static OverlayEntry? _activeEntry;
  static Timer? _dismissTimer;

  static void dismiss() {
    _dismissTimer?.cancel();
    _dismissTimer = null;
    _activeEntry?.remove();
    _activeEntry = null;
  }

  static void success(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
    Duration duration = const Duration(seconds: 3),
  }) {
    show(
      context,
      message: message,
      title: title,
      type: AppFeedbackType.success,
      actionLabel: actionLabel,
      onAction: onAction,
      duration: duration,
    );
  }

  static void error(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
    Duration duration = const Duration(seconds: 4),
  }) {
    show(
      context,
      message: message,
      title: title,
      type: AppFeedbackType.error,
      actionLabel: actionLabel,
      onAction: onAction,
      duration: duration,
    );
  }

  static void warning(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
    Duration duration = const Duration(seconds: 4),
  }) {
    show(
      context,
      message: message,
      title: title,
      type: AppFeedbackType.warning,
      actionLabel: actionLabel,
      onAction: onAction,
      duration: duration,
    );
  }

  static void info(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
    Duration duration = const Duration(seconds: 3),
  }) {
    show(
      context,
      message: message,
      title: title,
      type: AppFeedbackType.info,
      actionLabel: actionLabel,
      onAction: onAction,
      duration: duration,
    );
  }

  static void show(
    BuildContext context, {
    required String message,
    String? title,
    AppFeedbackType type = AppFeedbackType.info,
    String? actionLabel,
    VoidCallback? onAction,
    Duration duration = const Duration(seconds: 3),
  }) {
    dismiss();

    final overlay = Overlay.maybeOf(context, rootOverlay: true);
    if (overlay == null) {
      // Fallback for isolated test trees without a root Overlay.
      final messenger = ScaffoldMessenger.maybeOf(context);
      messenger?.hideCurrentSnackBar();
      messenger?.showSnackBar(
        SnackBar(
          content: Text(message),
          backgroundColor: _styleFor(type).accent,
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    late OverlayEntry entry;
    entry = OverlayEntry(
      builder: (ctx) => _TopFeedbackBanner(
        title: title,
        message: message,
        type: type,
        actionLabel: actionLabel,
        onAction: onAction,
        onDismiss: () {
          if (_activeEntry == entry) {
            dismiss();
          }
        },
      ),
    );

    _activeEntry = entry;
    overlay.insert(entry);
    _dismissTimer = Timer(duration, () {
      if (_activeEntry == entry) {
        dismiss();
      }
    });
  }

  /// Translates technical exceptions into short, clear instructions.
  static String friendlyError(Object error) {
    final raw = error.toString().toLowerCase();
    if (raw.contains('socketexception') ||
        raw.contains('network') ||
        raw.contains('unavailable') ||
        raw.contains('failed host lookup')) {
      return 'No internet connection. Turn on Data or Wi-Fi and tap Retry.';
    }
    if (raw.contains('permission-denied')) {
      return 'Permission denied. Contact your Admin to enable this action.';
    }
    if (raw.contains('timeout') || raw.contains('deadline-exceeded')) {
      return 'Taking too long to connect. Please try again in a moment.';
    }
    return 'Something went wrong. Please check your details and try again.';
  }
}

class _FeedbackStyle {
  final Color accent;
  final Color bg;
  final Color border;
  final IconData icon;
  final String defaultTitle;

  const _FeedbackStyle({
    required this.accent,
    required this.bg,
    required this.border,
    required this.icon,
    required this.defaultTitle,
  });
}

_FeedbackStyle _styleFor(AppFeedbackType type) {
  switch (type) {
    case AppFeedbackType.success:
      return const _FeedbackStyle(
        accent: AppColors.success,
        bg: Color(0xFFF0FDF4),
        border: Color(0xFF86EFAC),
        icon: Icons.check_circle_rounded,
        defaultTitle: 'Done',
      );
    case AppFeedbackType.error:
      return const _FeedbackStyle(
        accent: AppColors.danger,
        bg: Color(0xFFFEF2F2),
        border: Color(0xFFFCA5A5),
        icon: Icons.error_rounded,
        defaultTitle: 'Action Needed',
      );
    case AppFeedbackType.warning:
      return const _FeedbackStyle(
        accent: AppColors.warning,
        bg: Color(0xFFFFFBEB),
        border: Color(0xFFFCD34D),
        icon: Icons.warning_amber_rounded,
        defaultTitle: 'Please Check',
      );
    case AppFeedbackType.info:
      return const _FeedbackStyle(
        accent: AppColors.primary,
        bg: Color(0xFFF0FDFA),
        border: Color(0xFF99F6E4),
        icon: Icons.info_rounded,
        defaultTitle: 'Update',
      );
  }
}

class _TopFeedbackBanner extends StatefulWidget {
  final String? title;
  final String message;
  final AppFeedbackType type;
  final String? actionLabel;
  final VoidCallback? onAction;
  final VoidCallback onDismiss;

  const _TopFeedbackBanner({
    this.title,
    required this.message,
    required this.type,
    this.actionLabel,
    this.onAction,
    required this.onDismiss,
  });

  @override
  State<_TopFeedbackBanner> createState() => _TopFeedbackBannerState();
}

class _TopFeedbackBannerState extends State<_TopFeedbackBanner>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  late final Animation<Offset> _slide;
  late final Animation<double> _fade;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 240),
    );
    _slide = Tween<Offset>(
      begin: const Offset(0, -0.35),
      end: Offset.zero,
    ).animate(CurvedAnimation(parent: _controller, curve: Curves.easeOutCubic));
    _fade = CurvedAnimation(parent: _controller, curve: Curves.easeOut);
    _controller.forward();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final style = _styleFor(widget.type);
    final topInset = MediaQuery.paddingOf(context).top;

    return Positioned(
      top: topInset + 10,
      left: 12,
      right: 12,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: SlideTransition(
            position: _slide,
            child: FadeTransition(
              opacity: _fade,
              child: Material(
                color: Colors.transparent,
                child: Dismissible(
                  key: UniqueKey(),
                  direction: DismissDirection.up,
                  onDismissed: (_) => widget.onDismiss(),
                  child: Container(
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: style.border, width: 1.2),
                      boxShadow: [
                        BoxShadow(
                          color: const Color(0xFF0F172A).withValues(alpha: 0.10),
                          blurRadius: 18,
                          offset: const Offset(0, 6),
                        ),
                      ],
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: IntrinsicHeight(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Container(width: 5, color: style.accent),
                          Expanded(
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 11,
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    width: 34,
                                    height: 34,
                                    decoration: BoxDecoration(
                                      color: style.bg,
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: Icon(
                                      style.icon,
                                      color: style.accent,
                                      size: 20,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      mainAxisSize: MainAxisSize.min,
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          widget.title ?? style.defaultTitle,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w800,
                                            color: style.accent,
                                          ),
                                        ),
                                        const SizedBox(height: 1),
                                        Text(
                                          widget.message,
                                          maxLines: 3,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontSize: 13,
                                            fontWeight: FontWeight.w600,
                                            color: AppColors.textPrimary,
                                            height: 1.3,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  if (widget.actionLabel != null &&
                                      widget.onAction != null) ...[
                                    const SizedBox(width: 8),
                                    TextButton(
                                      onPressed: () {
                                        widget.onDismiss();
                                        widget.onAction?.call();
                                      },
                                      style: TextButton.styleFrom(
                                        backgroundColor: style.bg,
                                        foregroundColor: style.accent,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 6,
                                        ),
                                        minimumSize: const Size(0, 34),
                                        tapTargetSize:
                                            MaterialTapTargetSize.shrinkWrap,
                                      ),
                                      child: Text(
                                        widget.actionLabel!,
                                        style: const TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                  ],
                                  IconButton(
                                    onPressed: widget.onDismiss,
                                    icon: const Icon(Icons.close_rounded, size: 18),
                                    color: AppColors.textMuted,
                                    padding: const EdgeInsets.all(4),
                                    constraints: const BoxConstraints(
                                      minWidth: 28,
                                      minHeight: 28,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Inline guidance card for forms, empty states, and recovery instructions.
class AppInlineBanner extends StatelessWidget {
  final AppFeedbackType type;
  final String title;
  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;

  const AppInlineBanner({
    super.key,
    required this.type,
    required this.title,
    required this.message,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    final style = _styleFor(type);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: style.bg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: style.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(style.icon, color: style.accent, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: style.accent,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  message,
                  style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: AppColors.textPrimary,
                    height: 1.35,
                  ),
                ),
                if (actionLabel != null && onAction != null) ...[
                  const SizedBox(height: 8),
                  SizedBox(
                    height: 36,
                    child: OutlinedButton(
                      onPressed: onAction,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: style.accent,
                        side: BorderSide(color: style.border),
                        backgroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                      ),
                      child: Text(
                        actionLabel!,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
