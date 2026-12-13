import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_operator_app/services/nxt_digital_service.dart';
import 'package:flutter_operator_app/services/update_service.dart';
import 'package:flutter_operator_app/theme/app_theme.dart';
import 'package:flutter_operator_app/widgets/app_confirm_dialog.dart';
import 'package:flutter_operator_app/widgets/otp_verification_sheet.dart';
import 'package:flutter_operator_app/widgets/app_feedback.dart';
import 'package:flutter_operator_app/widgets/primary_add_button.dart';

void main() {
  Widget wrapWithResponsiveApp({
    required Widget child,
    double width = 320,
    double textScale = 1.4,
  }) {
    return MediaQuery(
      data: MediaQueryData(
        size: Size(width, 640),
        textScaler: TextScaler.linear(textScale).clamp(
          minScaleFactor: 0.95,
          maxScaleFactor: 1.15,
        ),
      ),
      child: MaterialApp(
        theme: ThemeData(
          useMaterial3: true,
          colorScheme: const ColorScheme.light(primary: AppColors.primary),
        ),
        home: child,
      ),
    );
  }

  testWidgets('Bottom nav bar renders all 4 tabs without overflow at 320dp & 1.4x scale',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final navItems = [
      {'icon': Icons.dashboard_rounded, 'label': 'Dashboard'},
      {'icon': Icons.people_alt_rounded, 'label': 'Customers'},
      {'icon': Icons.notifications_active_rounded, 'label': 'Reminders'},
      {'icon': Icons.history_rounded, 'label': 'Collections'},
    ];

    await tester.pumpWidget(
      wrapWithResponsiveApp(
        width: 320,
        textScale: 1.4,
        child: Scaffold(
          bottomNavigationBar: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
              child: Row(
                children: List.generate(navItems.length, (index) {
                  final item = navItems[index];
                  return Expanded(
                    child: Container(
                      margin: const EdgeInsets.symmetric(horizontal: 2),
                      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(item['icon'] as IconData, size: 21),
                          const SizedBox(height: 3),
                          FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              item['label'] as String,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              textAlign: TextAlign.center,
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }),
              ),
            ),
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    for (final item in navItems) {
      expect(find.text(item['label'] as String), findsOneWidget);
    }
    // Verify Collections tab stays strictly inside the 320px viewport
    final collectionsBox = tester.getRect(find.text('Collections'));
    expect(collectionsBox.right <= 320, isTrue);
  });

  testWidgets('AppFeedback top pill and AppInlineBanner render cleanly on 320dp screen',
      (WidgetTester tester) async {
    late BuildContext capturedContext;
    await tester.pumpWidget(
      wrapWithResponsiveApp(
        width: 320,
        textScale: 1.4,
        child: Scaffold(
          body: Builder(
            builder: (context) {
              capturedContext = context;
              return const Padding(
                padding: EdgeInsets.all(12),
                child: AppInlineBanner(
                  type: AppFeedbackType.warning,
                  title: 'Check Details',
                  message: 'Enter a valid Package Name and Monthly Price.',
                ),
              );
            },
          ),
        ),
      ),
    );

    expect(find.text('Check Details'), findsOneWidget);
    expect(tester.takeException(), isNull);

    AppFeedback.error(
      capturedContext,
      'Could not save package. Check internet and tap Retry.',
      actionLabel: 'Retry',
      onAction: () {},
    );
    await tester.pumpAndSettle();

    expect(find.text('Action Needed'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
    expect(tester.takeException(), isNull);

    AppFeedback.dismiss();
    await tester.pumpAndSettle();
  });

  testWidgets('AppBar with PrimaryAddButton does not overflow at 320dp',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      wrapWithResponsiveApp(
        width: 320,
        textScale: 1.4,
        child: Scaffold(
          appBar: AppBar(
            title: const Text(
              'My Packages',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            actions: [
              PrimaryAddButton(
                label: 'Add Package',
                onTap: () {},
              ),
            ],
          ),
        ),
      ),
    );

    expect(find.text('My Packages'), findsOneWidget);
    expect(find.text('Add Package'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('AppFeedback.friendlyError translates raw exceptions to plain instructions', () {
    expect(
      AppFeedback.friendlyError('SocketException: Failed host lookup'),
      contains('No internet connection'),
    );
    expect(
      AppFeedback.friendlyError('permission-denied'),
      contains('Permission denied'),
    );
    expect(
      AppFeedback.friendlyError('TimeoutException'),
      contains('Taking too long'),
    );
  });

  test('UpdateService.isValidApkDownloadUrl enforces HTTPS and valid host', () {
    expect(
      UpdateService.isValidApkDownloadUrl('https://cdn.cablekhata.in/app.apk'),
      isTrue,
    );
    expect(
      UpdateService.isValidApkDownloadUrl('http://cdn.cablekhata.in/app.apk'),
      isFalse,
    );
    expect(
      UpdateService.isValidApkDownloadUrl('javascript:alert(1)'),
      isFalse,
    );
    expect(UpdateService.isValidApkDownloadUrl(''), isFalse);
  });

  test('NxtDigitalService scopes credential keys per tenant and clears caches safely', () {
    final opAKey = NxtDigitalService.credentialKey('nxt_username', 'operatorA');
    final opBKey = NxtDigitalService.credentialKey('nxt_username', 'operatorB');
    expect(opAKey, equals('nxt_username_operatorA'));
    expect(opBKey, equals('nxt_username_operatorB'));
    expect(opAKey, isNot(equals(opBKey)));
    NxtDigitalService.clearSessionCache();
  });

  testWidgets('AppConfirmDialog renders cleanly at 320dp with side-by-side buttons',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(
      wrapWithResponsiveApp(
        width: 320,
        textScale: 1.4,
        child: Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () => AppConfirmDialog.show(
                  context,
                  icon: Icons.delete_outline_rounded,
                  title: 'Delete Package?',
                  message: 'Remove this plan from your list?',
                  confirmLabel: 'Delete',
                  isDestructive: true,
                ),
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();

    expect(find.text('Delete Package?'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);
    expect(find.text('Delete'), findsOneWidget);
    expect(tester.takeException(), isNull);

    // Verify Cancel and Delete sit side-by-side (same vertical row), not stacked
    final cancelRect = tester.getRect(find.text('Cancel'));
    final deleteRect = tester.getRect(find.text('Delete'));
    expect((cancelRect.center.dy - deleteRect.center.dy).abs() < 4, isTrue);
  });

  testWidgets('OtpVerificationSheet renders cleanly at 320dp and verifies 6-digit code',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    String? submittedOtp;
    await tester.pumpWidget(
      wrapWithResponsiveApp(
        width: 320,
        textScale: 1.4,
        child: Scaffold(
          body: OtpVerificationSheet(
            email: 'operator@cablekhata.navanidhi.org',
            onVerify: (otp) async {
              submittedOtp = otp;
              return null;
            },
            onResend: () async => null,
          ),
        ),
      ),
    );

    expect(find.text('Verify Your Email'), findsOneWidget);
    expect(find.text('Verify & Create Account'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.enterText(find.byType(TextField), '482910');
    await tester.pump();
    // Must NOT auto-verify on 6th digit; waits for explicit Verify button tap
    expect(submittedOtp, isNull);

    await tester.tap(find.text('Verify & Create Account'));
    await tester.pump();
    expect(submittedOtp, equals('482910'));
  });
}
