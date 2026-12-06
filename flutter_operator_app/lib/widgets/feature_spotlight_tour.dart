import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../theme/app_theme.dart';

class SpotlightStep {
  final GlobalKey targetKey;
  final String title;
  final String description;
  final IconData icon;
  final double borderRadius;

  const SpotlightStep({
    required this.targetKey,
    required this.title,
    required this.description,
    required this.icon,
    this.borderRadius = 16,
  });
}

class FeatureSpotlightTour {
  static Future<void> show({
    required BuildContext context,
    required List<SpotlightStep> steps,
    VoidCallback? onComplete,
  }) async {
    if (steps.isEmpty) return;

    await showGeneralDialog<void>(
      context: context,
      barrierDismissible: false,
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (ctx, _, __) {
        return _SpotlightOverlay(
          steps: steps,
          onFinish: () {
            Navigator.of(ctx).pop();
            onComplete?.call();
          },
        );
      },
    );
  }
}

class _SpotlightOverlay extends StatefulWidget {
  final List<SpotlightStep> steps;
  final VoidCallback onFinish;

  const _SpotlightOverlay({
    required this.steps,
    required this.onFinish,
  });

  @override
  State<_SpotlightOverlay> createState() => _SpotlightOverlayState();
}

class _SpotlightOverlayState extends State<_SpotlightOverlay> {
  int _currentIndex = 0;
  Rect? _targetRect;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _resolveTargetRect());
  }

  Future<void> _resolveTargetRect() async {
    if (!mounted) return;
    final step = widget.steps[_currentIndex];
    final targetContext = step.targetKey.currentContext;
    if (targetContext == null) {
      if (mounted) setState(() => _targetRect = null);
      return;
    }

    try {
      await Scrollable.ensureVisible(
        targetContext,
        duration: const Duration(milliseconds: 260),
        curve: Curves.easeOutCubic,
        alignment: 0.35,
      );
    } catch (_) {}

    await Future.delayed(const Duration(milliseconds: 60));
    if (!mounted) return;

    final renderObject = step.targetKey.currentContext?.findRenderObject();
    if (renderObject is RenderBox && renderObject.hasSize) {
      final offset = renderObject.localToGlobal(Offset.zero);
      final rect = offset & renderObject.size;
      setState(() {
        _targetRect = rect.inflate(6);
      });
    } else {
      setState(() => _targetRect = null);
    }
  }

  void _next() {
    HapticFeedback.selectionClick();
    if (_currentIndex < widget.steps.length - 1) {
      setState(() => _currentIndex++);
      WidgetsBinding.instance.addPostFrameCallback((_) => _resolveTargetRect());
    } else {
      HapticFeedback.lightImpact();
      widget.onFinish();
    }
  }

  void _prev() {
    HapticFeedback.selectionClick();
    if (_currentIndex > 0) {
      setState(() => _currentIndex--);
      WidgetsBinding.instance.addPostFrameCallback((_) => _resolveTargetRect());
    }
  }

  @override
  Widget build(BuildContext context) {
    final step = widget.steps[_currentIndex];
    final size = MediaQuery.of(context).size;
    final padding = MediaQuery.of(context).padding;

    final rect = _targetRect;
    final showBelow = rect == null || (rect.center.dy < size.height * 0.52);

    double? cardTop;
    double? cardBottom;
    if (rect == null) {
      cardTop = size.height * 0.34;
    } else if (showBelow) {
      cardTop = (rect.bottom + 14).clamp(padding.top + 16, size.height - 260);
    } else {
      cardBottom = (size.height - rect.top + 14).clamp(padding.bottom + 16, size.height - 260);
    }

    return Material(
      type: MaterialType.transparency,
      child: Stack(
        children: [
          // Dimmed Backdrop with Cutout
          Positioned.fill(
            child: GestureDetector(
              onTap: _next,
              child: CustomPaint(
                painter: _SpotlightPainter(
                  targetRect: rect,
                  borderRadius: step.borderRadius,
                ),
              ),
            ),
          ),

          // Floating Tooltip Card
          Positioned(
            left: 16,
            right: 16,
            top: cardTop,
            bottom: cardBottom,
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 200),
                  child: Container(
                    key: ValueKey(_currentIndex),
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: AppColors.primaryBorder, width: 1.5),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withOpacity(0.22),
                          blurRadius: 24,
                          offset: const Offset(0, 10),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(9),
                              decoration: BoxDecoration(
                                color: AppColors.primaryBg,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Icon(step.icon, color: AppColors.primary, size: 20),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    "STEP ${_currentIndex + 1} OF ${widget.steps.length}",
                                    style: const TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w800,
                                      color: AppColors.primary,
                                      letterSpacing: 0.6,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    step.title,
                                    style: const TextStyle(
                                      fontSize: 16,
                                      fontWeight: FontWeight.w900,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            TextButton(
                              onPressed: () {
                                HapticFeedback.selectionClick();
                                widget.onFinish();
                              },
                              style: TextButton.styleFrom(
                                foregroundColor: AppColors.textMuted,
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                minimumSize: Size.zero,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              child: const Text(
                                "Skip",
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Text(
                          step.description,
                          style: const TextStyle(
                            fontSize: 13.5,
                            height: 1.45,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 16),
                        Row(
                          children: [
                            // Progress dots
                            Row(
                              children: List.generate(widget.steps.length, (i) {
                                final active = i == _currentIndex;
                                return AnimatedContainer(
                                  duration: const Duration(milliseconds: 180),
                                  margin: const EdgeInsets.only(right: 5),
                                  width: active ? 18 : 6,
                                  height: 6,
                                  decoration: BoxDecoration(
                                    color: active ? AppColors.primary : AppColors.border,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                );
                              }),
                            ),
                            const Spacer(),
                            if (_currentIndex > 0) ...[
                              TextButton(
                                onPressed: _prev,
                                style: TextButton.styleFrom(
                                  foregroundColor: AppColors.textSecondary,
                                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                ),
                                child: const Text("Back", style: TextStyle(fontWeight: FontWeight.w700)),
                              ),
                              const SizedBox(width: 4),
                            ],
                            ElevatedButton(
                              onPressed: _next,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppColors.primary,
                                foregroundColor: Colors.white,
                                elevation: 0,
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                              ),
                              child: Text(
                                _currentIndex == widget.steps.length - 1 ? "Finish Tour" : "Next →",
                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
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
          ),
        ],
      ),
    );
  }
}

class _SpotlightPainter extends CustomPainter {
  final Rect? targetRect;
  final double borderRadius;

  _SpotlightPainter({
    required this.targetRect,
    required this.borderRadius,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final overlayPaint = Paint()..color = const Color(0xBD0B192C);
    final outerPath = Path()..addRect(Offset.zero & size);

    if (targetRect != null) {
      final rrect = RRect.fromRectAndRadius(targetRect!, Radius.circular(borderRadius));
      final cutoutPath = Path()..addRRect(rrect);
      final combined = Path.combine(PathOperation.difference, outerPath, cutoutPath);
      canvas.drawPath(combined, overlayPaint);

      final borderPaint = Paint()
        ..color = const Color(0xFF2DD4BF)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5;
      canvas.drawRRect(rrect, borderPaint);
    } else {
      canvas.drawPath(outerPath, overlayPaint);
    }
  }

  @override
  bool shouldRepaint(covariant _SpotlightPainter oldDelegate) {
    return oldDelegate.targetRect != targetRect || oldDelegate.borderRadius != borderRadius;
  }
}
