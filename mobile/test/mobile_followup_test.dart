import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/core/data/order_repository.dart';
import 'package:mobile/core/data/review_repository.dart';
import 'package:mobile/core/l10n/app_localizations.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/features/chat/presentation/screens/ai_assistant_screen.dart';
import 'package:mobile/features/orders/presentation/screens/my_orders_screen.dart';
import 'package:mobile/features/reviews/presentation/screens/review_experience_screen.dart';

class _Orders extends Fake implements OrderRepository {
  final pages = <int>[];
  @override
  Future<OrderPage> list({int page = 0, int size = 20}) async {
    pages.add(page);
    return OrderPage(
      content: [
        MasterOrderModel(
          id: 'order$page',
          customerId: 'c',
          createdAt: DateTime(2026),
          totalAmount: 500,
          subOrders: const [],
          status: page == 2
              ? MasterOrderStatus.completed
              : MasterOrderStatus.paid,
        ),
      ],
      page: page,
      size: 1,
      totalElements: 3,
      totalPages: 3,
    );
  }
}

class _Support extends Fake implements AssistantRepository {
  final submitted = <String>[];

  @override
  Future<Map<String, dynamic>> previewSupportRequest({
    required String orderId,
    required String kind,
    required String message,
    String? desiredDate,
    String? desiredSlotId,
  }) async {
    submitted.add('preview/$orderId/$kind/$message');
    return {};
  }

  @override
  Future<AiSupportRequestModel> createSupportRequest({
    required String orderId,
    required String kind,
    required String message,
    String? desiredDate,
    String? desiredSlotId,
    String? idempotencyKey,
  }) async {
    submitted.add('create/$orderId/$kind/$message');
    return AiSupportRequestModel(
      id: 'support',
      orderId: orderId,
      kind: kind,
      message: message,
      status: 'OPEN',
      version: 0,
    );
  }

  @override
  Future<List<AiSupportRequestModel>> listSupportRequests() async => [];
  @override
  Future<Map<String, dynamic>> askAiSupport({
    String? orderId,
    required String message,
    bool includeCancellationPreview = false,
  }) async => {
    'status': 'AVAILABLE',
    'order': {
      'orderCode': 'ORD-001',
      'status': 'PAID',
      'items': List.generate(
        50,
        (i) => {'serviceName': 'Tour $i', 'id': 'internal-id'},
      ),
    },
    'actionDetails': [
      {'path': '/api/private'},
    ],
  };
}

class _ReviewSession extends Fake implements ReviewRepository {
  @override
  Future<ReviewModel?> forSubOrder(String id) async {
    expect(id, 'sub');
    return ReviewRepository.reviewFromJson({
      'id': 'r',
      'subOrderId': id,
      'rating': 4,
      'comment': 'Kayak',
    });
  }
}

void main() {
  testWidgets('Completed scans past nonmatching pages', (t) async {
    final orders = _Orders();
    await t.pumpWidget(MaterialApp(home: MyOrdersScreen(repository: orders)));
    await t.pumpAndSettle();
    await t.tap(find.text('Completed').first);
    await t.pumpAndSettle();
    expect(orders.pages, [0, 0, 1, 2]);
    expect(find.text('Order details'), findsOneWidget);
    expect(find.text('Chưa có đơn hàng trong mục này'), findsNothing);
  });
  testWidgets('Support scrolls on a narrow screen and hides metadata', (
    t,
  ) async {
    await t.binding.setSurfaceSize(const Size(360, 640));
    addTearDown(() => t.binding.setSurfaceSize(null));
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AiSupportSheet(repository: _Support(), orders: _Orders()),
        ),
      ),
    );
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField).last, 'QR?');
    await t.tap(find.text('Ask AI about order'));
    await t.pumpAndSettle();
    expect(t.takeException(), isNull);
    expect(find.textContaining('Tour 49'), findsOneWidget);
    expect(find.textContaining('internal-id'), findsNothing);
    expect(find.textContaining('/api/private'), findsNothing);
    await t.drag(find.byType(ListView).first, const Offset(0, -300));
    await t.pumpAndSettle();
    expect(t.takeException(), isNull);
  });
  testWidgets('Order support sends the linked order ID and display code', (
    t,
  ) async {
    final orders = _Orders();
    final support = _Support();
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AiSupportSheet(
            repository: support,
            orders: orders,
            initialOrder: MasterOrderModel(
              id: 'linked-order',
              orderCode: 'ORD-00000123',
              customerId: 'c',
              createdAt: DateTime(2026),
              totalAmount: 500,
              subOrders: const [],
              status: MasterOrderStatus.paid,
            ),
          ),
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(orders.pages, isEmpty);
    expect(find.textContaining('ORD-00000123'), findsOneWidget);
    await t.enterText(find.byType(TextField).last, 'Cancellation note');
    await t.tap(find.text('Submit support ticket'));
    await t.pumpAndSettle();
    expect(support.submitted, [
      'preview/linked-order/HANDOFF/Order code: #ORD-00000123\nCancellation note',
      'create/linked-order/HANDOFF/Order code: #ORD-00000123\nCancellation note',
    ]);
  });

  testWidgets('Existing review pre-fills the editor', (t) async {
    await t.pumpWidget(
      MaterialApp(
        home: ReviewExperienceScreen(
          repository: _ReviewSession(),
          subOrder: SubOrderModel(
            id: 'sub',
            masterOrderId: 'o',
            vendorId: 'v',
            vendorName: 'Vendor',
            serviceId: 's',
            serviceName: 'SUP',
            serviceImageUrl: '',
            locationName: '',
            slotId: 'slot',
            slotDate: null,
            slotTime: '',
            quantity: 1,
            unitPrice: 500,
            subtotalAmount: 500,
            status: SubOrderStatus.completed,
            qrSecret: '',
          ),
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Edit review'), findsOneWidget);
    expect(
      t.widget<TextField>(find.byType(TextField)).controller!.text,
      'Kayak',
    );
  });
  test('Nearby and cart translations keep values', () {
    expect(translate('Cách bạn 7.4 km', 'en'), '7.4 km away');
    expect(translate('Khởi hành 10:30', 'en'), 'Departs 10:30');
    expect(translate('Chưa giữ chỗ', 'en'), 'Not reserved');
    expect(
      translate('1 khách • 530.000 đ/khách', 'en'),
      startsWith('1 guest •'),
    );
  });
}
