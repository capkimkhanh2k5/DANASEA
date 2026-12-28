import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/checkout/presentation/widgets/checkout_amount_row.dart';

void main() {
  testWidgets('checkout shows the full total below the label in a narrow row', (
    tester,
  ) async {
    const label = 'Tổng tiền đã thanh toán';
    const amount = '999.999.999.999\u00a0₫';
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: Align(
            alignment: Alignment.topLeft,
            child: SizedBox(
              width: 220,
              child: CheckoutAmountRow(
                label: Text(label),
                amount: 999999999999,
                amountStyle: TextStyle(fontSize: 22),
              ),
            ),
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    expect(
      tester.getTopLeft(find.text(amount)).dy,
      greaterThan(tester.getBottomLeft(find.text(label)).dy),
    );
    expect(tester.getBottomRight(find.text(amount)).dx, lessThanOrEqualTo(220));
  });
}
