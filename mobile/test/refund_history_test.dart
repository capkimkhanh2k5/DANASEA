import 'package:mobile/core/auth/auth_session.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/order_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';

class _History extends OrderRepository {
  final calls = <String>[];

  @override
  Future<OrderPage> list({int page = 0, int size = 20}) async {
    return OrderPage(
      page: page,
      size: 1,
      totalPages: 2,
      totalElements: 2,
      content: [
        MasterOrderModel(
          id: 'order-$page',
          customerId: 'test',
          totalAmount: 100,
          status: MasterOrderStatus.cancelled,
          createdAt: DateTime(2026),
          subOrders: const [],
        ),
      ],
    );
  }

  @override
  Future<List<RefundModel>> refunds(
    String orderId, {
    Map<String, String>? subOrderServiceNames,
  }) async {
    calls.add(orderId);
    return [];
  }
}

class _RefundSession extends Fake implements AuthSession {
  List<dynamic> rows = [];

  @override
  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    if (method == 'POST') {
      expect(path, '/api/orders/sub/refund-request');
      expect(headers?['Idempotency-Key'], 'key');
    } else {
      expect(path, '/api/orders/master/refunds');
    }
    return rows;
  }
}

void main() {
  test(
    'Refund confirmation must belong to this sub-order and survive reload',
    () async {
      final session = _RefundSession();
      final repo = OrderRepository(session: session);
      Future<List<RefundModel>> submit() => repo.requestRefund(
        'sub',
        idempotencyKey: 'key',
        masterOrderId: 'master',
      );
      await expectLater(submit(), throwsA(isA<AuthFailure>()));
      final row = {
        'id': 'r',
        'subOrderId': 'other',
        'amount': 70,
        'percentage': 70,
        'createdAt': '2026-01-01T00:00:00Z',
        'status': 'PENDING',
        'reason': 'CUSTOMER_CANCEL',
      };
      session.rows = [row];
      await expectLater(submit(), throwsA(isA<AuthFailure>()));
      session.rows = [
        {...row, 'subOrderId': 'sub'},
      ];
      expect((await submit()).single.amount, 70);
      session.rows = [
        {
          ...row,
          'subOrderId': 'sub',
          'status': 'PROCESSED',
          'percentage': null,
        },
      ];
      final saved = (await repo.refunds('master')).single;
      expect(saved.refundPercentage, isNull);
      expect(saved.status, RefundStatus.processed);
    },
  );

  test(
    'Refund history checks older orders even when the first page has no refunds',
    () async {
      final history = _History();
      await history.refundHistory();
      expect(history.calls, ['order-0', 'order-1']);
    },
  );
  test('A disposed screen stops requesting more pages', () async {
    final history = _History();
    await history.refundHistory(cancelled: () => history.calls.isNotEmpty);
    expect(history.calls, ['order-0']);
  });
}
