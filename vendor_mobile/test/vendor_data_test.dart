import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/data/vendor_store.dart';
import 'package:vendor_mobile/core/models/vendor_models.dart';

class _Session extends Fake implements AuthSession {
  Map<String, dynamic> response = {};
  String? path;
  List<dynamic> categories = [];

  @override
  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    dynamic data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    expect(method, 'GET');
    this.path = path;
    return categories;
  }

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
  test('Save and reload the selected category, reject a stale category', () async {
    final session = _Session()..expectedMethod = 'POST';
    final repo = VendorServiceRepository(session: session);
    final store = VendorStore.instance;
    addTearDown(() => store.services.removeWhere((s) => s.id == 'edit'));
    final first = {'id': 'edit', 'categoryId': 'one', 'status': 'DRAFT'};
    session.response = first;
    await repo.createService(VendorServiceRepository.parseService(first));
    expect(session.path, '/api/vendor/services');
    expect(session.payload!['categoryId'], 'one');
    final next = {...first, 'categoryId': 'two'};
    session.expectedMethod = 'PATCH';
    final draft = VendorServiceRepository.parseService(next);
    await expectLater(repo.updateService(draft), throwsA(isA<AuthFailure>()));
    expect(store.services.last.categoryId, 'one');
    session.response = next;
    await repo.updateService(draft);
    expect(session.path, '/api/vendor/services/edit');
    expect(session.payload!['categoryId'], 'two');
    expect(session.payload!.containsKey('capacityPerSlot'), isFalse);
    session.response = {...next, 'capacityPerSlot': 8};
    await repo.updateService(draft.copyWith(capacityPerSlot: 8));
    expect(session.payload!['capacityPerSlot'], 8);
    store.services.removeWhere((s) => s.id == 'edit');
    session.expectedMethod = 'GET';
    expect((await repo.getServiceById('edit'))?.categoryId, 'two');
  });

  test('Vendor refunds use scoped history and server percentages', () async {
    final session = _Session()..categories = [
      {'id': 'r', 'subOrderId': 'sub', 'amount': 45000, 'refundPercentage': 75,
       'reason': 'CUSTOMER_REQUEST', 'status': 'PROCESSED'},
    ];
    final repo = VendorRefundRepository(session: session);
    final item = (await repo.getRefunds()).single;
    expect(session.path, '/api/vendor/ai/copilot/refunds?limit=100');
    expect(item.subOrderId, 'sub');
    expect(item.refundPercentage, 75);
    expect(item.reason, RefundReason.customerRequest);
    expect(item.isProcessed, isTrue);
    expect(item.createdAt, isNull);
    session.categories = [];
    expect(await repo.getRefundById('r'), isNull);
  });

  test('Bank details require confirmation from the matching profile', () async {
    final store = VendorStore.instance;
    final old = store.currentVendor;
    addTearDown(() => store.currentVendor = old);
    final session = _Session();
    final repo = VendorProfileRepository(session: session);
    Future<VendorModel> save() => repo.updateBankProfile(
      bankName: 'Test Bank', bankAccountNumber: '123', bankAccountHolder: 'TEST',
    );
    await expectLater(save(), throwsA(isA<AuthFailure>()));
    expect(store.currentVendor, same(old));
    expect(session.path, '/api/vendor/profile');
    session.response = {'id': 'vendor', ...session.payload!};
    expect((await save()).bankName, 'Test Bank');
    session.expectedMethod = 'GET';
    store.currentVendor = old;
    expect((await repo.getVendorProfile()).bankAccountNumber, '123');
  });

  test('Voucher status requires a matching server response', () async {
    final session = _Session();
    final repo = VendorVoucherRepository(session: session);
    session.response = {'id': 'v', 'isActive': true};
    await expectLater(repo.toggleVoucherActive('v', false), throwsA(isA<AuthFailure>()));
    expect(session.path, '/api/vendor/discount-codes/v');
    expect(session.payload, {'isActive': false});
    session.response = {'id': 'v', 'isActive': false, 'usedCount': 3};
    expect((await repo.toggleVoucherActive('v', false)).usedCount, 3);
  });

  test('Departure cancellation needs a matching ID and timestamp', () async {
    final session = _Session()..expectedMethod = 'POST';
    final repo = VendorSlotRepository(session: session);
    final store = VendorStore.instance;
    addTearDown(() => store.slots.removeWhere((s) => s.id == 'slot'));
    store.slots.add(VendorSlotRepository.parseSlot({'id': 'slot', 'serviceId': 's'}));
    await expectLater(repo.cancelSlot('s', 'slot', 'test'), throwsA(isA<AuthFailure>()));
    expect(store.slots.last.status, SlotStatus.open);
    session.response = {'slotId': 'slot', 'cancelledAt': '2026-12-25T03:00:00Z'};
    await repo.cancelSlot('s', 'slot', 'test');
    expect(store.slots.last.status, SlotStatus.cancelled);
  });

  test('Vendor categories use active tree nodes and clear stale values', () async {
    final session = _Session()..categories = [
      {'id': 'a', 'name': 'A', 'children': [
        {'id': 'b', 'name': 'B', 'parentId': 'a'},
        {'id': 'c', 'isActive': false},
      ]},
    ];
    final repo = VendorServiceRepository(session: session);
    final items = await repo.getCategories();
    expect(session.path, '/api/categories');
    expect(items.map((c) => c.id), ['a', 'b']);
    expect(items.last.parentId, 'a');
    session.categories = [];
    await repo.getCategories();
    expect(VendorStore.instance.categories, isEmpty);
  });

  test('Only apply acknowledged service status and reload server data', () async {
    final session = _Session();
    final repo = VendorServiceRepository(session: session);
    final store = VendorStore.instance;
    addTearDown(() => store.services.removeWhere((s) => s.id == 'svc'));
    store.saveService(VendorServiceRepository.parseService({'id': 'svc', 'status': 'PUBLISHED'}));
    await expectLater(repo.updateServiceStatus('svc', ServiceStatus.paused),
        throwsA(isA<AuthFailure>()));
    expect(store.services.last.status, ServiceStatus.published);
    session.response = {'id': 'svc', 'name': 'Server', 'status': 'PAUSED'};
    final saved = await repo.updateServiceStatus('svc', ServiceStatus.paused);
    expect(session.path, '/api/vendor/services/svc/pause');
    expect(saved.name, 'Server');
    store.services.removeWhere((s) => s.id == 'svc');
    session.expectedMethod = 'GET';
    expect((await repo.getServiceById('svc'))?.status, ServiceStatus.paused);
    expect(session.path, '/api/vendor/services/svc');
  });

  test('Capacity uses PATCH response and rejects missing confirmation', () async {
    final session = _Session();
    final repo = VendorSlotRepository(session: session);
    final store = VendorStore.instance;
    addTearDown(() => store.slots.removeWhere((s) => s.id == 'slot'));
    final json = {'id': 'slot', 'serviceId': 'svc', 'capacity': 5};
    store.slots.add(VendorSlotRepository.parseSlot(json));
    await expectLater(repo.updateSlotCapacity('slot', 7), throwsA(isA<AuthFailure>()));
    expect(store.slots.last.capacity, 5);
    session.response = {...json, 'capacity': 7, 'bookedCount': 2};
    final saved = await repo.updateSlotCapacity('slot', 7);
    expect(session.path, '/api/vendor/services/svc/slots/slot');
    expect(session.payload, {'capacity': 7});
    expect(saved.bookedCount, 2);
  });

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
