import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/data/vendor_store.dart';
import 'package:vendor_mobile/core/models/vendor_models.dart';

class _Session extends Fake implements AuthSession {
  Map<String, dynamic> response = {};
  String? path;
  String expectedMethod = 'PATCH';
  Map<String, dynamic>? payload;

  @override
  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    expect(method, expectedMethod);
    this.path = path;
    payload = data;
    return response;
  }
}

void main() {
  test('Chat must match the order and use only acknowledged messages', () async {
    final session = _Session()..expectedMethod = 'POST';
    final repo = VendorChatRepository(session: session);
    final store = VendorStore.instance;
    addTearDown(() => store.messages.remove('chat'));
    session.response = {'id': 'chat', 'masterOrderId': 'other'};
    await expectLater(repo.openForOrder('order'), throwsA(isA<AuthFailure>()));
    expect(session.path, '/api/conversations');
    expect(session.payload, {'masterOrderId': 'order'});
    session.response = {
      'id': 'chat', 'masterOrderId': 'order', 'vendorId': store.currentVendor.id,
    };
    expect(await repo.openForOrder('order'), 'chat');
    session.response = {};
    await expectLater(repo.sendMessage('chat', 'hello'), throwsA(isA<AuthFailure>()));
    expect(store.messages['chat'], isNull);
    session.response = {
      'id': 'm', 'senderId': 'v', 'conversationId': 'chat', 'content': 'hello',
      'createdAt': '2026-01-01T00:00:00Z', 'isRead': false,
    };
    final sent = await repo.sendMessage('chat', 'hello');
    expect(session.path, '/api/conversations/chat/messages');
    expect(sent.id, 'm');
    expect(sent.isRead, isFalse);
    expect(sent.createdAt.toUtc(), DateTime.utc(2026));
    expect(store.messages['chat']!.single.id, 'm');
  });

  test('Slot changes require a matching server response', () async {
    final session = _Session();
    final repo = VendorSlotRepository(session: session);
    final slots = VendorStore.instance.slots;
    addTearDown(slots.clear);
    final row = {'id': 'slot', 'serviceId': 'service', 'status': 'OPEN'};
    slots.add(VendorSlotRepository.parseSlot(row));
    await expectLater(repo.toggleBlockSlot('slot', true), throwsA(isA<AuthFailure>()));
    expect(slots.single.isBlocked, isFalse);
    expect(session.path, '/api/vendor/services/service/slots/slot');
    expect(session.payload, {'status': 'CLOSED'});
    session.response = {...row, 'status': 'CLOSED'};
    await repo.toggleBlockSlot('slot', true);
    expect(slots.single.isBlocked, isTrue);
    session.response = row;
    await repo.toggleBlockSlot('slot', false);
    expect(session.payload, {'status': 'OPEN'});
    expect(slots.single.isBlocked, isFalse);
  });

  test('An empty response cannot mark notifications read', () async {
    final session = _Session();
    final repo = VendorNotificationRepository(session: session);
    await expectLater(repo.markRead(), throwsA(isA<AuthFailure>()));
    expect(session.path, '/api/notifications/read-all');
    await expectLater(repo.markRead(notificationId: 'n'), throwsA(isA<AuthFailure>()));
    expect(session.path, '/api/notifications/n/read');
  });

  test('Rejection sends the booking item and never invents order status', () async {
    final session = _Session();
    final repo = VendorOrderRepository(session: session);
    final orders = VendorStore.instance.subOrders;
    addTearDown(orders.clear);
    orders.add(VendorOrderRepository.parseSubOrder({
      'id': 'sub', 'bookingItemId': 'item', 'status': 'CONFIRMED',
    }));
    await expectLater(repo.rejectSubOrder('sub', 'reason'), throwsA(isA<AuthFailure>()));
    expect(session.path, '/api/vendor/bookings/item/reject');
    expect(session.payload, {'reason': 'reason'});
    session.response = {'id': 'sub', 'status': 'CONFIRMED'};
    await repo.rejectSubOrder('sub', 'reason');
    expect(orders.single.status, SubOrderStatus.confirmed);
  });

  test('Dashboard distinguishes missing metrics from reported zeros', () {
    final metrics = VendorDashboardModel.fromJson({
      'newOrders': 0,
      'completionRate': 0,
      'cancellationRate': 12.5,
    });
    expect(metrics.totalRevenue, isNull);
    expect(metrics.completedOrders, isNull);
    expect(metrics.newOrders, 0);
    expect(metrics.completionRate, 0);
    expect(metrics.cancellationRate, 12.5);
  });

  test('Unknown ratings do not become five stars', () {
    expect(VendorModel.empty().ratingAvg, 0);
    expect(() => VendorReviewRepository.parseReview({}), throwsFormatException);
    expect(VendorReviewRepository.parseReview({'rating': 3}).rating, 3);
  });

  test('Missing equipment data does not imply a group or seats', () {
    final item = VendorEquipmentModel.fromJson({'id': 'e'});
    expect(item.capacity, 0);
    expect(item.compatibilityGroup, isEmpty);
    final slot = VendorSlotRepository.parseSlot({
      'units': [
        {'unitNumber': 1},
        {'unitNumber': 2, 'capacity': 4},
      ],
    });
    expect(slot.units.first['capacity'], isNull);
    expect(slot.units.last['capacity'], 4);
  });
}
