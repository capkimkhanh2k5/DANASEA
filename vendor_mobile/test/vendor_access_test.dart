import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/features/auth/presentation/screens/vendor_access_screen.dart';

class _Session extends Fake implements AuthSession {
  String role = 'CUSTOMER';
  String? status;
  String? posted;
  int loads = 0;
  @override
  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    if (path == '/api/users/me') return {'role': role};
    final vendor = role == 'VENDOR';
    if (method == 'POST') {
      posted = path;
      expect(data?.length, vendor ? null : 6);
      status = 'PENDING';
    } else {
      loads++;
      expect(
        path,
        vendor ? '/api/vendor/profile' : '/api/partner-applications/my',
      );
      if (status == null) throw AuthFailure('Missing', 404);
    }
    return {if (vendor) 'verificationStatus': status else 'status': status};
  }
}

void main() {
  for (final scenario in [
    ('CUSTOMER', null, '/api/partner-applications'),
    ('CUSTOMER', 'REJECTED', '/api/partner-applications/resubmit'),
    ('VENDOR', 'REJECTED', '/api/vendor/profile/resubmit'),
  ]) {
    testWidgets('Submit and reload ${scenario.$3}', (tester) async {
      final session = _Session()
        ..role = scenario.$1
        ..status = scenario.$2;
      await tester.pumpWidget(
        MaterialApp(home: VendorAccessScreen(session: session)),
      );
      await tester.pumpAndSettle();
      if (session.role == 'CUSTOMER') {
        for (var i = 0; i < 6; i++) {
          await tester.enterText(find.byType(TextField).at(i), 'field $i');
        }
      }
      final button = find.byType(FilledButton);
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(session.posted, scenario.$3);
      expect(session.loads, 2);
      expect(find.byType(FilledButton), findsNothing);
      expect(tester.takeException(), isNull);
    });
  }
}
