import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/features/cart/data/cart_manager.dart';

class Session extends AuthSession {
  final checks = <Completer<Map<String, dynamic>>>[];
  @override
  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) {
    expect(method, 'GET');
    expect(path, '/api/orders/order');
    final c = Completer<Map<String, dynamic>>();
    checks.add(c);
    return c.future;
  }
}

class Catalog extends CatalogRepository {
  Catalog(Session session) : super(session: session);
  final service = CatalogRepository.serviceFromJson({
    'id': 's',
    'name': 'Trip',
    'price': 500,
  });
  @override
  Future<ServiceModel> summary(String id) async => service;
}

void main() {
  late Session session;
  late Catalog catalog;
  late CartManager cart;
  late SharedPreferences prefs;
  MasterOrderModel order(MasterOrderStatus status) => MasterOrderModel(
    id: 'order',
    customerId: 'alice',
    status: status,
    totalAmount: 500,
    createdAt: DateTime(2026),
    subOrders: const [],
  );
  void add(String slot) {
    expect(
      cart.addItem(
        service: catalog.service,
        slot: CatalogSlot(
          id: slot,
          date: '2030-01-01',
          startTime: '08:00',
          endTime: '09:00',
          availableCapacity: 20,
          bookable: true,
        ),
        quantity: 1,
      ),
      isTrue,
    );
  }

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    prefs = await SharedPreferences.getInstance();
    session = Session()..profile = {'id': 'alice'};
    catalog = Catalog(session);
    cart = CartManager(catalog: catalog)..initialize(prefs);
    add('a');
    add('b');
    await cart.trackOrder(order(MasterOrderStatus.pendingPayment), [
      cart.items.first,
    ]);
  });
  tearDown(() => cart.dispose());
  test(
    'reopen reconciles only linked lines, including after adding the same slot again',
    () async {
      add('a');
      cart.dispose();
      await prefs.reload();
      cart = CartManager(catalog: catalog)..initialize(prefs);
      expect(cart.count, 3);
      session.checks.single.complete({
        'id': 'order',
        'customerId': 'alice',
        'status': 'PAID',
      });
      await Future<void>.delayed(Duration.zero);
      expect(cart.items.map((i) => i.slot.id), ['b', 'a']);
      await cart.reconcilePayments();
      expect(session.checks, hasLength(1));
    },
  );
  test(
    'failed reads, mismatched responses and pending orders keep the cart intact',
    () async {
      var attempt = cart.reconcilePayments();
      session.checks.last.completeError(Exception('offline'));
      await attempt;
      for (final response in [
        {'id': 'other', 'customerId': 'alice', 'status': 'PAID'},
        {'id': 'order', 'customerId': 'bob', 'status': 'PAID'},
        {'id': 'order', 'customerId': 'alice', 'status': 'PENDING_PAYMENT'},
        {'id': 'order', 'customerId': 'alice', 'status': 'CANCELLED'},
      ]) {
        attempt = cart.reconcilePayments();
        session.checks.last.complete(response);
        await attempt;
        expect(cart.count, 2);
      }
      expect(cart.items.first.pendingOrders, isEmpty);
    },
  );
  test('paying again from details is idempotent', () {
    cart.applyOrder(order(MasterOrderStatus.paid));
    cart.applyOrder(order(MasterOrderStatus.completed));
    expect(cart.items.single.slot.id, 'b');
  });
  test('ignores delayed replies after account switch', () async {
    final attempt = cart.reconcilePayments();
    session.profile = {'id': 'bob'};
    session.accountVersion.value++;
    add('a');
    cart.items.single.pendingOrders.add('order');
    session.checks.single.complete({
      'id': 'order',
      'customerId': 'bob',
      'status': 'PAID',
    });
    await attempt;
    expect(cart.count, 1);
  });
}
