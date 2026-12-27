import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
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
    calls++;
  }
}

void main() {
  testWidgets('Password rules block invalid requests before POST', (t) async {
    final auth = _Auth();
    await t.pumpWidget(
      MaterialApp(home: ChangePasswordScreen(repository: auth)),
    );
    final fields = find.byType(TextFormField);
    await t.enterText(fields.first, 'OldPass1!');
    for (final pass in [
      'Short1!',
      'noupper1!',
      'NOLOWER1!',
      'NoNumber!',
      'Invalid1#',
      'NoSymbol1',
      'OldPass1!',
      'Aa1!' + 'x' * 97,
      'Valid123!',
      'Aa1!' + 'x' * 96,
    ]) {
      await t.enterText(fields.at(1), pass);
      await t.pumpAndSettle();
      await t.enterText(fields.last, pass == 'Valid123!' ? 'bad' : pass);
      await t.pumpAndSettle();
      expect(t.widget<TextFormField>(fields.at(1)).controller!.text, pass);
      expect(
        t.widget<TextFormField>(fields.last).controller!.text,
        pass == 'Valid123!' ? 'bad' : pass,
      );
      final button = find.byType(VendorButton);
      await t.ensureVisible(button);
      await t.pumpAndSettle();
      await t.tap(button);
      await t.pumpAndSettle();
      if (pass.length != 100) {
        expect(
          find.text('Unable to update password'),
          findsOneWidget,
          reason: pass,
        );
      }
      expect(auth.calls, pass.length == 100 ? 1 : 0, reason: pass);
    }
  });
}
