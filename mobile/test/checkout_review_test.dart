import 'package:mobile/core/data/payment_repository.dart';
import 'package:mobile/features/checkout/presentation/screens/payment_result_screen.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/features/cart/presentation/screens/cart_screen.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/core/data/order_repository.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/booking_repository.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/features/cart/data/cart_manager.dart';
import 'package:mobile/features/checkout/data/checkout_holds.dart';
import 'package:mobile/features/checkout/presentation/screens/checkout_screen.dart';
import 'package:mobile/features/checkout/presentation/widgets/booking_review.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Orders extends OrderRepository {
  String? created;
  int posts = 0;
  late MasterOrderModel saved;
  @override
  Future<MasterOrderModel> detail(String orderId) async => saved;
  @override
  Future<MasterOrderModel> createOrder({
    required String bookingId,
    required String idempotencyKey,
    BookingContact? contact,
    String? discountCode,
  }) async {
    created = bookingId;
    posts++;
    return saved = MasterOrderModel(
      bookingId: bookingId,
      paymentDeadline: DateTime.now().add(const Duration(minutes: 4)),
      id: 'order',
      customerId: 'test',
      status: MasterOrderStatus.pendingPayment,
      totalAmount: 1000000,
      createdAt: DateTime.now(),
      subOrders: [],
    );
  }
}

class _Bookings extends BookingRepository {
  String? released;
  @override
  Future<void> cancel(String holdId) async {
    released = holdId;
  }

  int posts = 0;
  String status = 'HOLD';
  final until = DateTime.now().add(const Duration(minutes: 5));
  @override
  Future<BookingHold> holdItems(
    List<Map<String, dynamic>> items, {
    String? idempotencyKey,
  }) async {
    posts++;
    return BookingHold(
      id: 'hold$posts',
      status: 'HOLD',
      totalAmount: 1000000,
      expiresAt: until,
    );
  }

  @override
  Future<CustomerBooking> detail(String id) async => CustomerBooking(
    id: id,
    status: status,
    totalAmount: 999000,
    totalItems: 1,
    items: [],
    expiresAt: until,
  );
}

class _FlashSaleBookings extends _Bookings {
  final requests = <List<Map<String, dynamic>>>[];

  @override
  Future<BookingHold> holdItems(
    List<Map<String, dynamic>> items, {
    String? idempotencyKey,
  }) async {
    requests.add(items);
    if (requests.length == 1) {
      throw AuthFailure('Flash Sale limit exceeded', 409, {
        'code': 'FLASH_SALE_USER_LIMIT_EXCEEDED',
        'flashSaleId': 'exhausted',
        'slotId': items.singleWhere((item) => item['flashSaleId'] == 'exhausted')['slotId'],
      });
    }
    return super.holdItems(items, idempotencyKey: idempotencyKey);
  }
}

class _FlashSaleCatalog extends CatalogRepository {
  @override
  Future<ServiceModel> summary(String id) async =>
      CatalogRepository.serviceFromJson({
        'id': id,
        'name': 'Boat',
        'price': 1000000,
        'options': [
          {'id': 'opt', 'name': 'Private', 'status': 'ACTIVE', 'price': 1100000},
        ],
      });
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late List<CartItemData> items;
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    final service = CatalogRepository.serviceFromJson({
      'id': 'boat',
      'name': 'Boat',
      'price': 1000000,
      'options': [
        {'id': 'opt', 'name': 'Private', 'status': 'ACTIVE'},
      ],
      'slots': [
        {
          'slotId': 'slot',
          'optionId': 'opt',
          'date': '2028-01-01',
          'pricingUnit': 'PER_PACKAGE',
          'maxPaxPerPackage': 5,
          'availableCapacity': 2,
          'bookable': true,
        },
      ],
    });
    final cart = CartManager.instance..clear();
    cart.addItem(
      service: service,
      slot: service.catalogSlots.single,
      quantity: 2,
    );
    items = cart.items.toList();
  });
  tearDown(() => CartManager.instance.clear());

  testWidgets('editing a Flash Sale package at regular price keeps the selected price', (tester) async {
    await tester.binding.setSurfaceSize(const Size(500, 1000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final day = DateTime.now().add(const Duration(days: 1));
    final service = CatalogRepository.serviceFromJson({
      'id': 'boat', 'name': 'Boat', 'price': 650000,
      'options': [{'id': 'opt', 'name': 'Private', 'status': 'ACTIVE'}],
      'flashSales': [{
        'flashSaleId': 'sale', 'serviceOptionId': 'opt', 'originalPrice': 650000,
        'salePrice': 624000, 'remainingQuota': 9, 'maxPerUser': 1, 'userRemaining': 1,
      }],
      'slots': [{
        'slotId': 'slot', 'optionId': 'opt', 'price': 650000,
        'startTime': '09:00', 'endTime': '10:00',
        'date': day.toIso8601String().split('T').first, 'pricingUnit': 'PER_PACKAGE',
        'maxPaxPerPackage': 2, 'availableCapacity': 3, 'bookable': true,
      }],
    });
    final cart = CartManager.instance..clear();
    cart.addItem(
      service: service, slot: service.catalogSlots.single, quantity: 1, packageCount: 1,
      optionId: 'opt', flashSaleId: 'sale', unitPrice: 624000, originalUnitPrice: 650000,
    );
    await tester.pumpWidget(MaterialApp(home: CartScreen(bookingRepository: _Bookings())));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit'));
    await tester.pumpAndSettle();
    final regular = find.text('Book more at regular price');
    await tester.ensureVisible(regular);
    await tester.tap(regular);
    await tester.pumpAndSettle();
    final plus = find.byIcon(Icons.add_rounded).first;
    await tester.ensureVisible(plus);
    await tester.tap(plus);
    await tester.pumpAndSettle();
    expect(find.textContaining('1.300.000'), findsWidgets);
    await tester.tap(find.text('Update booking'));
    await tester.pumpAndSettle();
    final item = cart.items.single;
    expect(item.units, 2);
    expect(item.flashSaleId, isNull);
    expect(item.originalUnitPrice, isNull);
    expect(item.unitPrice, 650000);
    await tester.tap(find.text('Edit'));
    await tester.pumpAndSettle();
    expect(find.textContaining('1.300.000'), findsWidgets);
  });

  testWidgets('flash sale recovery changes only the affected line', (tester) async {
    final profile = AuthSession.instance.profile;
    addTearDown(() => AuthSession.instance.profile = profile);
    AuthSession.instance.profile = {'id': 'test'};
    await tester.binding.setSurfaceSize(const Size(900, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final first = items.single
      ..flashSaleId = 'exhausted'
      ..unitPrice = 950000
      ..originalUnitPrice = 1000000;
    final second = CartItemData(
      id: 'other-item',
      service: first.service,
      slot: ServiceSlotModel(
        id: 'other-slot',
        optionId: 'opt',
        serviceId: first.service.id,
        date: first.slot.date,
        startTime: '15:00',
        endTime: '16:00',
        capacity: 5,
      ),
      quantity: 1,
      optionId: 'opt',
      flashSaleId: 'valid',
      unitPrice: 900000,
    );
    final bookings = _FlashSaleBookings();
    await tester.pumpWidget(MaterialApp(home: CheckoutScreen(
      selectedItems: [first, second],
      bookingRepository: bookings,
      catalogRepository: _FlashSaleCatalog(),
    )));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue at regular price'));
    await tester.pumpAndSettle();

    expect(bookings.requests.length, 2);
    final retried = {for (final row in bookings.requests.last) row['slotId']: row};
    expect(retried[first.slot.id]?['flashSaleId'], isNull);
    expect(first.unitPrice, 1100000);
    expect(retried[second.slot.id]?['flashSaleId'], 'valid');
    expect(second.unitPrice, 900000);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  test(
    'same checkout reuses server deadline and total, including concurrent taps',
    () async {
      final repo = _Bookings();
      final flow = CheckoutHolds(repo, 'user');
      final first = await Future.wait([
        flow.open(items, 'a'),
        flow.open(items, 'b'),
      ]);
      expect(first.last.id, first.first.id);
      final resumed = await CheckoutHolds(repo, 'user').open(items, 'c');
      expect(resumed.expiresAt, repo.until);
      expect(resumed.totalAmount, 999000);
      expect(repo.posts, 1);
      repo.status = 'PENDING_PAYMENT';
      await expectLater(flow.open(items, 'd'), throwsA(anything));
      expect(repo.posts, 1);
      repo.status = 'CANCELLED';
      expect((await flow.open(items, 'e')).id, 'hold2');
      expect((await CheckoutHolds(repo, 'other').open(items, 'f')).id, 'hold3');
      items.first.quantity = 3;
      expect((await flow.open(items, 'g')).id, 'hold4');
    },
  );

  testWidgets('checkout holds once and edits contact only for this booking', (
    tester,
  ) async {
    final profile = AuthSession.instance.profile;
    addTearDown(() => AuthSession.instance.profile = profile);
    AuthSession.instance.profile = {'id': 'test', 'fullName': 'Original'};
    final bookings = _Bookings();
    final orders = _Orders();
    await tester.pumpWidget(
      MaterialApp(
        home: CheckoutScreen(
          selectedItems: items,
          bookingRepository: bookings,
          orderRepository: orders,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(bookings.posts, 1);
    expect(orders.posts, 0);
    final edit = find.text('Edit');
    await tester.ensureVisible(edit);
    await tester.pumpAndSettle();
    await tester.tap(edit);
    await tester.pumpAndSettle();
    expect(find.byType(BookingContactEditor), findsOneWidget);
    expect(find.text('Original'), findsWidgets);
    final dialog = find.descendant(
      of: find.byType(Dialog),
      matching: find.byType(Material),
    ).first;
    expect(
      tester.getCenter(dialog),
      tester.getCenter(find.byType(Scaffold).first),
    );
    Future<void> submit() async {
      final button = find.text('Save details');
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
    }

    await submit();
    expect(find.byType(BookingContactEditor), findsOneWidget);
    for (final (i, text) in [
      ' An ',
      '090 123 4567',
      'an@example.org',
    ].indexed) {
      await tester.enterText(find.byType(TextFormField).at(i), text);
    }
    tester.view.viewInsets = FakeViewPadding(
      bottom: 350 * tester.view.devicePixelRatio,
    );
    addTearDown(tester.view.resetViewInsets);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(
      tester.getRect(dialog).bottom,
      lessThanOrEqualTo(
        (tester.view.physicalSize.height - tester.view.viewInsets.bottom) /
            tester.view.devicePixelRatio,
      ),
    );
    await submit();
    expect(find.byType(BookingContactEditor), findsNothing);
    expect(find.textContaining('0901234567'), findsOneWidget);
    expect(AuthSession.instance.profile?['fullName'], 'Original');
    expect(bookings.posts, 1);
    expect(orders.posts, 0);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  test('only submit creates an order and concurrent taps share it', () async {
    final orders = _Orders();
    final bookings = _Bookings();
    final flow = CheckoutHolds(bookings, 'test');
    final entry = await flow.enter(
      items: items,
      orders: orders,
      requestKey: 'one',
    );
    expect(entry.order, isNull);
    expect(orders.posts, 0);
    Future<MasterOrderModel> submit() => flow.submit(
      hold: entry.hold,
      items: items,
      orders: orders,
      code: '',
      contact: (name: 'An', phone: '0901234567', email: 'an@example.org'),
    );
    final results = await Future.wait([submit(), submit()]);
    bookings.status = 'PENDING_PAYMENT';
    final resumed = (await flow.enter(
      items: items,
      orders: orders,
      requestKey: 'two',
    )).order!;
    expect(resumed.id, results.first.id);
    expect(resumed.paymentDeadline, results.first.paymentDeadline);
    expect(bookings.posts, 1);
    expect(orders.posts, 1);
  });

  test(
    'price mismatch leaves the cart untouched and creates no order',
    () async {
      final orders = _Orders();
      items.first.unitPrice = 123;
      await expectLater(
        CheckoutHolds(
          _Bookings(),
          'test',
        ).enter(items: items, orders: orders, requestKey: 'a'),
        throwsA(anything),
      );
      expect(orders.posts, 0);
      expect(CartManager.instance.items, items);
    },
  );

  test('remove only selected cart lines on successful checkout', () async {
    final cart = CartManager.instance;
    final unselected = CartItemData.fromJson(items.first.toJson())
      ..isSelected = false;
    cart.items.add(unselected);
    await cart.removeOrderedItems(items);
    expect(cart.items, [unselected]);
    await cart.removeOrderedItems(items);
    expect(cart.items, [unselected]);
  });

  testWidgets('cart shows only a matching active hold after leaving checkout', (
    tester,
  ) async {
    final profile = AuthSession.instance.profile;
    addTearDown(() => AuthSession.instance.profile = profile);
    AuthSession.instance.profile = {'id': 'test'};
    final bookings = _Bookings();
    await tester.pumpWidget(
      MaterialApp(home: CartScreen(bookingRepository: bookings)),
    );
    await tester.pumpAndSettle();
    final countdown = find.textContaining(RegExp(r'\d{2}:\d{2}$'));
    expect(find.text('Limited time slots'), findsNothing);
    expect(find.textContaining('Time left on hold'), findsNothing);
    expect(bookings.posts, 0);
    await tester.tap(find.text('Continue booking'));
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Leave'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Time left on hold'), findsOneWidget);
    expect(countdown, findsWidgets);
    expect(find.text('Select all'), findsNothing);
    expect(find.byIcon(Icons.delete_rounded), findsNothing);
    bookings.status = 'EXPIRED';
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.textContaining('Time left on hold'), findsNothing);
    expect(find.text('Select all'), findsOneWidget);
    expect(find.byIcon(Icons.delete_rounded), findsOneWidget);
    expect(bookings.posts, 1);
    expect(bookings.released, isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('separate holds with equal deadlines appear above regular lines', (tester) async {
    final profile = AuthSession.instance.profile;
    addTearDown(() => AuthSession.instance.profile = profile);
    AuthSession.instance.profile = {'id': 'test'};
    final bookings = _Bookings();
    final holds = CheckoutHolds(bookings, 'test');
    final cart = CartManager.instance;
    final first = items.first;
    CartItemData line(String id) => CartItemData(
      id: id,
      service: CatalogRepository.serviceFromJson({
        'id': id, 'name': id, 'price': 1000000, 'vendorId': 'vendor',
        'businessName': 'Vendor',
      }),
      slot: first.slot,
      optionId: id,
      quantity: 1,
    );
    final regular = line('Regular');
    final other = line('Other hold');
    final shared = line('Shared hold');
    cart.items.insertAll(0, [regular, other, shared]);
    await holds.open([first, shared], 'first');
    await holds.open([other], 'second');
    await tester.binding.setSurfaceSize(const Size(800, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(MaterialApp(home: CartScreen(bookingRepository: bookings)));
    await tester.pumpAndSettle();
    expect(find.textContaining('Time left on hold'), findsNWidgets(2));
    expect(find.byIcon(Icons.delete_rounded), findsOneWidget);
    expect(tester.getTopLeft(find.text('Other hold')).dy,
        lessThan(tester.getTopLeft(find.text('Regular')).dy));
    expect(tester.getTopLeft(find.text('Shared hold')).dy,
        lessThan(tester.getTopLeft(find.text('Regular')).dy));
    expect(bookings.posts, 2);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('vendor groups and select all only submit checked services', (
    tester,
  ) async {
    final cart = CartManager.instance;
    final first = items.first;
    for (final id in ['boat2', 'boat3']) {
      cart.items.add(
        CartItemData(
          id: id,
          service: CatalogRepository.serviceFromJson({
            'id': id,
            'name': id,
            'businessName': 'Vendor B',
            'vendorId': 'b',
            'price': 1200000,
          }),
          slot: first.slot,
          optionId: 'opt',
          quantity: 1,
        ),
      );
    }
    await tester.binding.setSurfaceSize(const Size(480, 1800));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const MaterialApp(home: CartScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Vendor B'), findsOneWidget);
    await tester.tap(find.text('Select all'));
    await tester.pumpAndSettle();
    expect(cart.items.any((i) => i.isSelected), isFalse);
    await tester.tap(find.byType(Checkbox).at(1));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue booking'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<CheckoutScreen>(find.byType(CheckoutScreen)).selectedItems,
      [first],
    );
    expect(cart.count, 3);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('show the QR only during the server payment window', (
    tester,
  ) async {
    final now = DateTime.now();
    final order = await _Orders().createOrder(
      bookingId: 'hold',
      idempotencyKey: 'test',
    );
    const url = 'https://example.test/checkout';
    for (final active in [true, false]) {
      final deadline = now.add(Duration(minutes: active ? 5 : -1));
      await tester.pumpWidget(
        MaterialApp(
          home: PaymentResultScreen(
            key: ValueKey(active),
            masterOrder: order.withPaymentDeadline(deadline),
            provider: PaymentProvider.vnpay,
            openGateway: true,
            paymentIntent: PaymentIntentModel(
              paymentId: 'payment',
              orderId: order.id,
              provider: 'VNPAY',
              amount: order.totalAmount,
              status: 'PENDING',
              paymentReference: url,
              qrCode: url,
              deadline: deadline,
              createdAt: now,
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.byType(QrImageView), active ? findsOneWidget : findsNothing);
    }
    await tester.pumpWidget(const SizedBox.shrink());
  });

  test('reject a changed time even if totals match', () {
    final line = items.first;
    final hold = BookingHold(
      id: 'hold',
      status: 'HOLD',
      totalAmount: line.subtotal,
      expiresAt: DateTime.now().add(const Duration(minutes: 4)),
      items: [
        CustomerBookingItem(
          line.service.id,
          'v',
          '2028-01-01',
          '23:59:00',
          line.units,
          line.effectiveUnitPrice,
          line.subtotal,
          line.slot.id,
        ),
      ],
    );
    expect(CheckoutHolds.matches(items, hold), isFalse);
  });

  testWidgets(
    'leaving pending checkout neither creates nor releases anything',
    (tester) async {
      await tester.pumpWidget(
        const MaterialApp(home: Scaffold(body: Text('Home'))),
      );
      final orders = _Orders();
      final bookings = _Bookings();
      void open() {
        Navigator.of(tester.element(find.text('Home'))).push(
          MaterialPageRoute(
            builder: (_) => CheckoutScreen(
              orderRepository: orders,
              bookingRepository: bookings,
              masterOrder: MasterOrderModel(
                id: 'order',
                customerId: 'test',
                createdAt: DateTime.now(),
                subOrders: [],
                status: MasterOrderStatus.pendingPayment,
                totalAmount: 1000000,
                paymentDeadline: DateTime.now().add(const Duration(minutes: 4)),
              ),
            ),
          ),
        );
      }

      open();
      await tester.pumpAndSettle();
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('Leave checkout?'), findsOneWidget);
      expect(find.text('Release hold', skipOffstage: false), findsNothing);
      expect(find.text('Hủy giữ chỗ', skipOffstage: false), findsNothing);
      await tester.tap(find.text('Continue to payment'));
      await tester.pumpAndSettle();
      expect(find.byType(CheckoutScreen), findsOneWidget);
      expect(bookings.released, isNull);
      expect(orders.created, isNull);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Leave'));
      await tester.pumpAndSettle();
      expect(find.text('Home'), findsOneWidget);
      expect(orders.created, isNull);
      expect(bookings.released, isNull);
    },
  );
}
