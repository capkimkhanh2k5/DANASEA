import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/widgets/financial_amount.dart';

void main() {
  test('formats signed amounts with a nonbreaking currency unit', () {
    expect(formatVnd(0), '0\u00a0₫');
    expect(formatVnd(-999999999999), '-999.999.999.999\u00a0₫');
  });

  testWidgets('money cells reflow at narrow widths and large text sizes', (
    tester,
  ) async {
    final amount = formatVnd(999999999999);
    final pending = formatVnd(-17995500);

    Future<void> show(double width, double scale) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: MediaQuery(
              data: MediaQueryData(textScaler: TextScaler.linear(scale)),
              child: Align(
                alignment: Alignment.topLeft,
                child: SizedBox(
                  width: width,
                  child: FinancialMetricStrip(
                    children: [
                      FinancialAmount(amount),
                      FinancialAmount(pending),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }

    await show(320, 1);
    expect(
      tester.getTopLeft(find.text(amount)).dy,
      tester.getTopLeft(find.text(pending)).dy,
    );

    await show(240, 1.5);
    expect(tester.takeException(), isNull);
    expect(
      tester.getTopLeft(find.text(pending)).dy,
      greaterThan(tester.getBottomLeft(find.text(amount)).dy),
    );
    expect(tester.getBottomRight(find.text(amount)).dx, lessThanOrEqualTo(240));
  });
}
