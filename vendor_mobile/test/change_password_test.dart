import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/core/data/vendor_repository_interfaces.dart';
import 'package:vendor_mobile/core/widgets/vendor_button.dart';
import 'package:vendor_mobile/features/profile/presentation/screens/change_password_screen.dart';

class _Auth extends Fake implements IVendorAuthRepository {
  int calls = 0;

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    expect(currentPassword, 'OldPass123!');
    expect(newPassword, 'NewPass123!');
    if (++calls == 1) throw AuthFailure('Server rejected password');
  }
}

void main() {
  testWidgets('Keep inputs on failure and clear only after confirmation', (
    tester,
  ) async {
    final auth = _Auth();
    await tester.pumpWidget(
      MaterialApp(home: ChangePasswordScreen(repository: auth)),
    );
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.first, 'OldPass123!');
    await tester.enterText(fields.at(1), 'NewPass123!');
    await tester.enterText(fields.at(2), 'NewPass123!');
    final button = find.byType(VendorButton);
    for (var i = 1; i <= 2; i++) {
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(auth.calls, i);
      expect(
        find.text('Server rejected password'),
        i == 1 ? findsOneWidget : findsNothing,
      );
      expect(
        tester.widget<TextFormField>(fields.first).controller!.text,
        i == 1 ? 'OldPass123!' : '',
      );
    }
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
  });
}
