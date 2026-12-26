import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/orders/presentation/screens/checkout_return.dart';

class _Detail extends StatefulWidget {
  const _Detail();

  @override
  State<_Detail> createState() => _DetailState();
}

class _DetailState extends State<_Detail> with CheckoutReturn<_Detail> {
  int refreshes = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: TextButton(
      onPressed: () => openCheckout(
        const Scaffold(body: Text('checkout')),
        () => setState(() => refreshes++),
      ),
      child: Text('refreshes $refreshes'),
    ),
  );
}

void main() {
  for (final retry in [true, false]) {
    testWidgets(
      retry
          ? 'refresh only after leaving payment result'
          : 'refresh after backing out of checkout',
      (tester) async {
        await tester.pumpWidget(const MaterialApp(home: _Detail()));
        final detail = tester.state<_DetailState>(find.byType(_Detail));
        await tester.tap(find.text('refreshes 0'));
        await tester.pumpAndSettle();
        if (retry) {
          Navigator.of(
            tester.element(find.text('checkout')),
          ).pushReplacement<void, void>(
            MaterialPageRoute(
              builder: (_) => const Scaffold(body: Text('result')),
            ),
          );
          await tester.pumpAndSettle();
          expect(find.text('result'), findsOneWidget);
          expect(detail.refreshes, 0);
        }
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(find.text('refreshes 1'), findsOneWidget);
      },
    );
  }
}
