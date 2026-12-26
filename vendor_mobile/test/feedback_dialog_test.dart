import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/widgets/feedback_dialog.dart';

void main() {
  testWidgets('feedback is modal and shown in order, one at a time', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(home: Scaffold(body: Text('home'))),
    );
    final context = tester.element(find.text('home'));
    for (final type in FeedbackDialog.values) {
      type.show(context, 'message ${type.name}');
    }
    for (final type in FeedbackDialog.values) {
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
      expect(find.byIcon(type.icon), findsOneWidget);
      expect(find.text('message ${type.name}'), findsOneWidget);
      expect(find.text(type.englishTitle), findsOneWidget);
      await tester.tap(find.text('Close'));
    }
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('feedback survives closing the source route', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(home: Scaffold(body: Text('home'))),
    );
    Navigator.of(tester.element(find.text('home'))).push(
      MaterialPageRoute<void>(
        builder: (_) => const Scaffold(body: Text('edit')),
      ),
    );
    await tester.pumpAndSettle();
    final context = tester.element(find.text('edit'));
    FeedbackDialog.success.show(context, 'saved');
    Navigator.pop(context);
    await tester.pumpAndSettle();
    expect(find.text('saved'), findsOneWidget);
    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();
    expect(find.text('home'), findsOneWidget);
    expect(find.text('edit'), findsNothing);
  });
}
