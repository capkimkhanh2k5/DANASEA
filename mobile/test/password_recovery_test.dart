import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/features/auth/presentation/screens/forgot_password_screen.dart';
import 'package:mobile/features/auth/presentation/widgets/recovery_widgets.dart';

class FakeRecovery extends AuthSession {
  int sends = 0, resets = 0;
  @override
  Future<void> requestPasswordReset(String email) async { sends++; }
  @override
  Future<void> resetPassword(String email, String otp, String password) async {
    resets++;
    if (otp != '123456') throw AuthFailure('Invalid OTP');
  }
}
void main() {
  testWidgets('Recovery validates, preserves failed input and shows success only after reset', (tester) async {
    final auth = FakeRecovery();
    await tester.pumpWidget(MaterialApp(home: ForgotPasswordScreen(auth: auth)));
    await tester.tap(find.byType(FilledButton)); await tester.pump();
    expect(auth.sends, 0);
    await tester.enterText(find.byType(TextFormField).first, 'test@example.com');
    await tester.tap(find.byType(FilledButton)); await tester.pumpAndSettle();
    expect(auth.sends, 1);
    expect(find.byType(TextFormField), findsOneWidget);
    await tester.enterText(find.byType(TextFormField), '000000');
    await tester.ensureVisible(find.byType(FilledButton));
    await tester.tap(find.byType(FilledButton));
    await tester.pumpAndSettle();
    expect(find.byType(TextFormField), findsNWidgets(2));
    await tester.enterText(find.byType(TextFormField).first, 'NewStrong123!');
    await tester.enterText(find.byType(TextFormField).last, 'mismatch');
    await tester.ensureVisible(find.byType(FilledButton));
    await tester.tap(find.byType(FilledButton)); await tester.pump();
    expect(auth.resets, 0);
    await tester.enterText(find.byType(TextFormField).last, 'NewStrong123!');
    await tester.ensureVisible(find.byType(FilledButton));
    await tester.tap(find.byType(FilledButton)); await tester.pumpAndSettle();
    expect(find.text('Invalid OTP'), findsOneWidget);
    expect(auth.resets, 1);
    final editCode = find.byType(TextButton).last;
    await tester.ensureVisible(editCode);
    await tester.tap(editCode);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField), '123456');
    await tester.ensureVisible(find.byType(FilledButton));
    await tester.tap(find.byType(FilledButton));
    await tester.pumpAndSettle();
    expect(find.text('NewStrong123!'), findsNWidgets(2));
    await tester.ensureVisible(find.byType(FilledButton));
    await tester.tap(find.byType(FilledButton)); await tester.pumpAndSettle();
    expect(auth.resets, 2);
    expect(find.byType(RecoverySuccessMark), findsOneWidget);
    expect(find.byType(TextFormField), findsNothing);
    await tester.pumpWidget(const SizedBox());
    auth.client.close(force: true);
  });
}
