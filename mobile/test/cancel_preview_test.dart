import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/order_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/features/refund_dispute/presentation/screens/cancel_booking_screen.dart';
import 'package:mobile/shared/widgets/app_pill_button.dart';

class _Orders extends Fake implements OrderRepository {
  var response = Completer<OrderCancellationPreview>();
  final calls = <String>[];
  @override
  Future<OrderCancellationPreview> cancellationPreview(String id) {
    calls.add('preview/$id');
    return response.future;
  }

  @override
  Future<List<RefundModel>> requestRefund(
    String id, {
    required String idempotencyKey,
    String? reason,
    String? masterOrderId,
    Map<String, String>? subOrderServiceNames,
  }) async {
    calls.add('refund/$id');
    expect(masterOrderId, 'm');
    expect(idempotencyKey, isNotEmpty);
    expect(subOrderServiceNames?.keys, ['a', 'b']);
    return [];
  }
}

void main() {
  for (final amount in [-1, 0, 50, 90, 180]) {
    testWidgets('Cancellation requires a positive preview ($amount)', (
      t,
    ) async {
      await t.binding.setSurfaceSize(const Size(800, 2400));
      addTearDown(() => t.binding.setSurfaceSize(null));
      final orders = _Orders();
      SubOrderModel sub(String id) => SubOrderModel(
        id: id,
        masterOrderId: 'm',
        vendorId: 'v',
        vendorName: 'Vendor',
        serviceId: 's',
        serviceName: 'Service $id',
        serviceImageUrl: '',
        locationName: 'DN',
        slotId: 'slot',
        slotDate: DateTime(2027),
        slotTime: '07:00',
        quantity: 1,
        unitPrice: 100,
        subtotalAmount: 100,
        status: SubOrderStatus.confirmed,
        qrSecret: '',
      );
      await t.pumpWidget(
        MaterialApp(
          home: CancelBookingScreen(
            order: MasterOrderModel(
              id: 'm',
              customerId: 'u',
              status: MasterOrderStatus.paid,
              totalAmount: 180,
              discountAmount: 20,
              createdAt: DateTime(2026),
              subOrders: [sub('a'), sub('b')],
            ),
            repository: orders,
          ),
        ),
      );
      bool enabled() =>
          t.widget<AppPillButton>(find.byType(AppPillButton).last).onPressed !=
          null;
      expect(enabled(), isFalse);
      expect(find.byType(LinearProgressIndicator), findsOneWidget);
      orders.response.completeError(AuthFailure('Preview failed'));
      await t.pumpAndSettle();
      expect(enabled(), isFalse);
      final retry = find.widgetWithText(TextButton, 'Try again');
      await t.ensureVisible(retry);
      orders.response = Completer<OrderCancellationPreview>();
      await t.tap(retry);
      await t.pump();
      expect(enabled(), isFalse);
      orders.response.complete(
        OrderCancellationPreview(
          orderId: 'm',
          originalAmount: 180,
          refundPercentage: amount * 100 / 180,
          refundAmount: amount,
          policyApplied: 'Policy',
          items: [
            for (final id in ['a', if (amount != 50) 'b'])
              SubOrderCancellationPreviewItem(
                subOrderId: id,
                serviceId: 's',
                slotId: 'slot',
                originalAmount: 90,
                refundPercentage: 100,
                refundAmount: amount == 90 && id == 'b'
                    ? 0
                    : amount == 180
                    ? 90
                    : amount,
                policyApplied: 'policy',
              ),
          ],
        ),
      );
      await t.pumpAndSettle();
      expect(enabled(), amount == 180);
      expect(find.text('Service a'), findsOneWidget);
      expect(find.text('Service b'), findsOneWidget);
      expect(orders.calls, ['preview/m', 'preview/m']);
      if (amount == 180) {
        await t.tap(find.byType(AppPillButton).last);
        await t.pumpAndSettle();
        final dialog = find.byType(AlertDialog);
        expect(dialog, findsOneWidget);
        expect(
          find.descendant(
            of: dialog,
            matching: find.textContaining('Customer requested cancellation'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(of: dialog, matching: find.textContaining('180')),
          findsOneWidget,
        );
        expect(orders.calls, ['preview/m', 'preview/m']);
        await t.tap(
          find.descendant(of: dialog, matching: find.byType(FilledButton)),
        );
        await t.pumpAndSettle();
        expect(orders.calls.last, 'refund/m');
        expect(enabled(), isFalse);
        expect(find.textContaining('Chưa nhận đủ xác nhận'), findsOneWidget);
      }
      expect(
        find.textContaining('Không thể gửi yêu cầu vì'),
        amount == 180 || amount == 50 ? findsNothing : findsOneWidget,
      );
    });
  }
}
