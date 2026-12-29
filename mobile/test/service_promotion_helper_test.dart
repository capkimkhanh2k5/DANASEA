import 'package:flutter/material.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/core/data/booking_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/core/utils/service_promotion_helper.dart';
import 'package:mobile/features/cart/data/cart_manager.dart';
import 'package:mobile/features/experience_detail/presentation/screens/experience_detail_screen.dart';
import 'package:mobile/features/experience_detail/presentation/widgets/service_availability_sheet.dart';

class _FakeSlotsCatalogRepository extends CatalogRepository {
  final List<CatalogSlot> mockSlots;
  _FakeSlotsCatalogRepository(this.mockSlots);

  @override
  Future<List<CatalogSlot>> slots(String id, {String? optionId}) async {
    return mockSlots.where((slot) => slot.optionId == optionId).toList();
  }
}

void main() {
  testWidgets('Cart editing keeps two guests in one five-person package', (tester) async {
    final day = DateTime.now().add(const Duration(days: 1));
    final service = CatalogRepository.serviceFromJson({
      'id': 'boat', 'name': 'Boat', 'price': 1000000,
      'options': [{'id': 'opt', 'name': 'Private', 'status': 'ACTIVE'}],
      'slots': [{'slotId': 'slot', 'optionId': 'opt', 'price': 1000000,
        'startTime': '09:00', 'endTime': '10:00',
        'date': day.toIso8601String().split('T').first, 'pricingUnit': 'PER_PACKAGE',
        'maxPaxPerPackage': 5, 'availableCapacity': 2, 'bookable': true}],
    });
    (int, int)? result;
    await tester.pumpWidget(MaterialApp(home: Scaffold(
      body: ServiceAvailabilitySheet(
        service: service, initialDate: day, initialSlotId: 'slot',
        initialQuantity: 2, initialUnits: 1, isCartEdit: true,
        onUpdateCart: (_, guests, units, {required unitPrice, required flashSaleId, required originalUnitPrice}) =>
            result = (guests, units),
      ),
    )));
    await tester.pumpAndSettle();
    expect(find.text('Edit booking'), findsOneWidget);
    expect(find.text('Up to 5 guests'), findsOneWidget);
    expect(find.byType(ChoiceChip), findsNothing);
    final minus = find.byIcon(Icons.remove_rounded).last;
    final plus = find.byIcon(Icons.add_rounded).last;
    await tester.ensureVisible(minus);
    await tester.tap(minus);
    await tester.pump();
    expect(tester.widget<IconButton>(find.widgetWithIcon(IconButton, Icons.remove_rounded).last).onPressed, isNull);
    await tester.tap(plus);
    await tester.pump();
    expect(find.text('09:00 – 10:00'), findsOneWidget);
    expect(find.text('Update booking'), findsOneWidget);
    expect(find.textContaining('2.000.000'), findsNothing);
    await tester.tap(find.byIcon(Icons.check_rounded).last);
    await tester.pump();
    expect(result, (2, 1));
  });

  test('Package price and hold respect separate guest and unit counts', () {
    final service = CatalogRepository.serviceFromJson({
      'id': 'boat', 'name': 'Boat', 'price': 1000000,
      'slots': [{'slotId': 'slot', 'date': '2027-01-01', 'pricingUnit': 'PER_PACKAGE',
        'maxPaxPerPackage': 5, 'availableCapacity': 2, 'bookable': true}],
    });
    final cart = CartManager.instance..clear();
    addTearDown(cart.clear);
    final slot = service.catalogSlots.single;
    expect(cart.addItem(service: service, slot: slot, quantity: 2), isTrue);
    expect(cart.items.single.subtotal, 1000000);
    expect(cart.items.single.units, 1);
    expect(cart.addItem(service: service, slot: slot, quantity: 4), isTrue);
    expect(cart.items.single.subtotal, 2000000);
    expect(cart.items.single.quantity, 6);
    final rows = BookingRepository.holdRows(slotId: 'slot', optionId: 'opt',
        units: 2, guests: 7, perPackage: true);
    expect(rows.map((row) => row['participantsCount']), [4, 3]);
    expect(rows.map((row) => row['quantity']), [1, 1]);
  });

  test('Flash sale caps all slots and credits the line being edited', () {
    final sale = FlashSaleModel.fromJson({'flashSaleId': 'fs', 'maxPerUser': 1, 'remainingQuota': 5});
    final service = CatalogRepository.serviceFromJson({
      'id': 'fish', 'name': 'Fishing', 'price': 750000,
      'flashSales': [{'flashSaleId': 'fs', 'maxPerUser': 1, 'remainingQuota': 5,
        'endsAt': '2099-01-01T00:00:00Z', 'salePrice': 730000}],
    });
    final cart = CartManager.instance..clear();
    addTearDown(cart.clear);
    const slot = CatalogSlot(id: 'a', date: '2027-01-01', startTime: '09:00',
        endTime: '10:00', availableCapacity: 10, bookable: true);
    expect(cart.addItem(service: service, slot: slot, quantity: 2, flashSaleId: 'fs'), isFalse);
    expect(cart.addItem(service: service, slot: slot, quantity: 1, flashSaleId: 'fs'), isTrue);
    expect(cart.availableUnits(10, sale), 0);
    expect(cart.availableUnits(10, sale, editingId: cart.items.single.id), 1);
    expect(cart.availableUnits(10, FlashSaleModel.fromJson({'remainingQuota': 5})), 5);
  });

  testWidgets('Flash Sale price matches detail header and Shop Voucher eligibility', (tester) async {
    final now = DateTime.now();
    final service = ServiceModel(
      id: 'srv-1',
      vendorId: 'ven-1',
      vendorName: 'Kajin Vina',
      categoryId: 'cat-1',
      categoryName: 'Mô tô nước',
      name: 'Mô tô nước',
      slug: 'mo-to-nuoc',
      description: '',
      price: 650000,
      durationMinutes: 15,
      capacityPerSlot: 10,
      locationName: 'Mỹ Khê',
      address: 'Mỹ Khê',
      latitude: 16.0,
      longitude: 108.0,
      waiverContent: '',
      flashSales: [
        FlashSaleModel(
          flashSaleId: 'fs-opt1',
          serviceId: 'srv-1',
          serviceOptionId: 'opt-1',
          serviceName: 'Mô tô nước',
          serviceImage: '',
          originalPrice: 650000,
          salePrice: 500000,
          actualDiscountAmount: 150000,
          actualDiscountPercent: 23,
          startsAt: now.subtract(const Duration(hours: 1)),
          endsAt: now.add(const Duration(hours: 3)),
          remainingQuota: 5,
          availability: 'AVAILABLE',
          currency: 'VND',
        ),
      ],
      vendorPromotions: const [
        PublicVendorPromotionModel(
          code: 'KAJIN20K',
          discountType: 'FIXED',
          discountValue: 20000,
          minOrderAmount: 450000,
        ),
      ],
    );

    final opt1Promo = ServicePromotionHelper.summarize(service, optionId: 'opt-1');
    expect(opt1Promo.effectivePrice, 500000);
    expect(opt1Promo.strikethroughPrice, 650000);
    expect(opt1Promo.bestFlashSale?.flashSaleId, 'fs-opt1');
    expect(opt1Promo.estimatedAfterVoucherPrice, 480000);

    // Selecting opt-2 (without Flash Sale) must NOT reuse opt-1's flashSaleId
    final opt2Promo = ServicePromotionHelper.summarize(service, optionId: 'opt-2');
    expect(opt2Promo.bestFlashSale, isNull);
    expect(opt2Promo.effectivePrice, 650000);
    expect(opt2Promo.strikethroughPrice, isNull);
    await tester.pumpWidget(MaterialApp(
      home: ExperienceDetailScreen(
        service: service,
        catalogRepository: _FakeSlotsCatalogRepository([]),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byWidgetPredicate((w) => w is RichText &&
        w.text.toPlainText().startsWith('500.000 đ /khách')), findsOneWidget);
  });

  test('does not compute estimatedAfterVoucherPrice when minOrderAmount is not met', () {
    final service = ServiceModel(
      id: 'srv-2',
      vendorId: 'ven-1',
      vendorName: 'Surf Shack',
      categoryId: 'cat-1',
      categoryName: 'SUP',
      name: 'SUP',
      slug: 'sup',
      description: '',
      price: 300000,
      durationMinutes: 60,
      capacityPerSlot: 10,
      locationName: 'Mỹ Khê',
      address: 'Mỹ Khê',
      latitude: 16.0,
      longitude: 108.0,
      waiverContent: '',
      vendorPromotions: const [
        PublicVendorPromotionModel(
          code: 'SURF50K',
          discountType: 'FIXED',
          discountValue: 50000,
          minOrderAmount: 500000,
        ),
      ],
    );

    final summary = ServicePromotionHelper.summarize(service);
    expect(summary.estimatedAfterVoucherPrice, isNull);
    expect(summary.voucherConditionLabel, 'Đơn từ 500K');
  });

  test('multi-option tour: explore shows min base 300k, premium option shows 500k over 650k and 150k savings', () {
    final now = DateTime.now();
    final service = ServiceModel(
      id: 'srv-multi',
      vendorId: 'ven-1',
      vendorName: 'Đà Nẵng Sea',
      categoryId: 'cat-1',
      categoryName: 'Tour đảo',
      name: 'Tour lặn ngắm san hô',
      slug: 'tour-lan-ngam-san-ho',
      description: '',
      price: 300000,
      basePrice: 300000,
      durationMinutes: 180,
      capacityPerSlot: 20,
      locationName: 'Sơn Trà',
      address: 'Sơn Trà',
      latitude: 16.1,
      longitude: 108.2,
      waiverContent: '',
      options: const [
        CatalogOption(id: 'opt-regular', name: 'Gói thường'),
        CatalogOption(id: 'opt-premium', name: 'Gói cao cấp'),
      ],
      flashSales: [
        FlashSaleModel(
          flashSaleId: 'fs-premium',
          serviceId: 'srv-multi',
          serviceOptionId: 'opt-premium',
          serviceName: 'Tour lặn ngắm san hô',
          serviceImage: '',
          originalPrice: 650000,
          salePrice: 500000,
          actualDiscountAmount: 150000,
          actualDiscountPercent: 23,
          startsAt: now.subtract(const Duration(hours: 1)),
          endsAt: now.add(const Duration(hours: 3)),
          remainingQuota: 5,
          availability: 'AVAILABLE',
          currency: 'VND',
        ),
      ],
    );

    // Explore / Search card (no option selected) must show "from 300,000đ" without strikethrough 650k
    final exploreSummary = ServicePromotionHelper.summarize(service);
    expect(exploreSummary.effectivePrice, 300000);
    expect(exploreSummary.strikethroughPrice, isNull);
    expect(exploreSummary.hasFlashSale, isFalse);

    // Selecting regular option keeps 300,000đ with no Flash Sale
    final regularSummary = ServicePromotionHelper.summarize(
      service,
      optionId: 'opt-regular',
    );
    expect(regularSummary.effectivePrice, 300000);
    expect(regularSummary.strikethroughPrice, isNull);
    expect(regularSummary.hasFlashSale, isFalse);

    // Selecting premium option shows 500,000đ, strikethrough 650,000đ
    final premiumSummary = ServicePromotionHelper.summarize(
      service,
      optionId: 'opt-premium',
    );
    expect(premiumSummary.effectivePrice, 500000);
    expect(premiumSummary.strikethroughPrice, 650000);
    expect(premiumSummary.hasFlashSale, isTrue);
    expect(premiumSummary.bestFlashSale?.flashSaleId, 'fs-premium');

    // Checkout records 150,000đ savings per ticket even though service.basePrice is 300,000đ
    final savingsPerTicket = ServicePromotionHelper.computeItemFlashSaleSavings(
      service: service,
      effectiveUnitPrice: premiumSummary.effectivePrice,
      quantity: 1,
      optionId: 'opt-premium',
      flashSaleId: premiumSummary.bestFlashSale?.flashSaleId,
      originalUnitPrice: premiumSummary.strikethroughPrice ?? premiumSummary.basePrice,
    );
    expect(savingsPerTicket, 150000);

    // Even without originalUnitPrice explicitly passed, fallback resolves option strikethrough 650,000đ
    final fallbackSavingsTwoTickets =
        ServicePromotionHelper.computeItemFlashSaleSavings(
      service: service,
      effectiveUnitPrice: 500000,
      quantity: 2,
      optionId: 'opt-premium',
      flashSaleId: 'fs-premium',
    );
    expect(fallbackSavingsTwoTickets, 300000);
  });

  testWidgets(
    'tour from 300k selecting non-sale 650k slot shows 650k on sheet and adds 650k to cart',
    (tester) async {
      CartManager.instance.items.clear();
      final now = DateTime.now();
      final tomorrow = DateTime(now.year, now.month, now.day).add(
        const Duration(days: 1),
      );
      final tomorrowStr =
          '${tomorrow.year}-${tomorrow.month.toString().padLeft(2, '0')}-${tomorrow.day.toString().padLeft(2, '0')}';

      final service = ServiceModel(
        id: 'srv-slot-price',
        vendorId: 'ven-1',
        vendorName: 'Đà Nẵng Sea',
        categoryId: 'cat-1',
        categoryName: 'Tour đảo',
        name: 'Tour lặn ngắm san hô',
        slug: 'tour-lan-ngam-san-ho',
        description: '',
        price: 300000,
        basePrice: 300000,
        durationMinutes: 180,
        capacityPerSlot: 20,
        locationName: 'Sơn Trà',
        address: 'Sơn Trà',
        latitude: 16.1,
        longitude: 108.2,
        waiverContent: '',
        options: const [
          CatalogOption(id: 'opt-premium', name: 'Gói cao cấp'),
        ],
        catalogSlots: [
          CatalogSlot(
            id: 'slot-650',
            date: tomorrowStr,
            startTime: '09:00',
            endTime: '11:00',
            optionId: 'opt-premium',
            availableCapacity: 5,
            price: 650000,
            bookable: true,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ServiceAvailabilitySheet(
              service: service,
              initialDate: tomorrow,
              initialSlotId: 'slot-650',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Selection sheet bottom bar & slot card show 650.000 ₫ (no Flash Sale)
      expect(find.textContaining('650'), findsWidgets);

      // Tap Add to Cart button
      await tester.tap(find.byIcon(Icons.add_shopping_cart_rounded));
      await tester.pump();
      await tester.pump(const Duration(seconds: 4));

      expect(CartManager.instance.items, hasLength(1));
      final item = CartManager.instance.items.single;
      expect(item.optionId, 'opt-premium');
      expect(item.flashSaleId, isNull);
      expect(item.effectiveUnitPrice, 650000);
      expect(item.originalUnitPrice, 650000);

      CartManager.instance.items.clear();
    },
  );

  testWidgets(
    'ExperienceDetailScreen loads 650k slot from API when catalogSlots is empty and adds 650k to cart',
    (tester) async {
      final previousProfile = AuthSession.instance.profile;
      AuthSession.instance.profile = {'id': 'customer'};
      addTearDown(() => AuthSession.instance.profile = previousProfile);
      CartManager.instance.items.clear();
      final now = DateTime.now().add(const Duration(days: 2));
      final slotDate =
          '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';

      final service = ServiceModel(
        id: 'srv-detail-api',
        vendorId: 'ven-1',
        vendorName: 'Đà Nẵng Sea',
        categoryId: 'cat-1',
        categoryName: 'Tour đảo',
        name: 'Tour lặn ngắm san hô',
        slug: 'tour-lan-ngam-san-ho',
        description: 'Mô tả tour',
        price: 300000,
        basePrice: 300000,
        durationMinutes: 180,
        capacityPerSlot: 20,
        locationName: 'Sơn Trà',
        address: 'Sơn Trà',
        latitude: 16.1,
        longitude: 108.2,
        waiverContent: '',
        options: const [
          CatalogOption(id: 'opt-premium', name: 'Gói cao cấp'),
        ],
        catalogSlots: const [],
      );

      final fakeRepo = _FakeSlotsCatalogRepository([
        CatalogSlot(
          id: 'slot-api-650',
          date: slotDate,
          startTime: '09:00',
          endTime: '11:00',
          optionId: 'opt-premium',
          availableCapacity: 5,
          price: 650000,
          bookable: true,
        ),
      ]);

      await tester.pumpWidget(
        MaterialApp(
          home: ExperienceDetailScreen(
            service: service,
            catalogRepository: fakeRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Tap the loaded slot pill
      final slotPill = find.textContaining('09:00').first;
      await Scrollable.ensureVisible(
        tester.element(slotPill),
        alignment: 0.5,
      );
      await tester.pumpAndSettle();
      await tester.tap(slotPill);
      await tester.pumpAndSettle();
      final packageLabel = find.text('Service package');
      final summary = find.ancestor(of: packageLabel, matching: find.byType(Column)).first;
      expect(find.descendant(of: summary, matching: find.text('Gói cao cấp')), findsOneWidget);

      // Tap Add to Cart button
      final addBtn = find.byIcon(Icons.add_shopping_cart_rounded);
      await tester.ensureVisible(addBtn);
      await tester.tap(addBtn);
      await tester.pump();
      await tester.pump(const Duration(seconds: 4));

      expect(CartManager.instance.items, hasLength(1));
      final item = CartManager.instance.items.single;
      expect(item.optionId, 'opt-premium');
      expect(item.flashSaleId, isNull);
      expect(item.effectiveUnitPrice, 650000);
      expect(item.originalUnitPrice, 650000);

      CartManager.instance.items.clear();
    },
  );

  test('FlashSaleModel respects userRemaining and ServicePromotionHelper falls back to regular price when exhausted', () {
    final sale = FlashSaleModel.fromJson({
      'flashSaleId': 'fs-limited',
      'serviceId': 'srv-1',
      'serviceOptionId': 'opt-1',
      'originalPrice': 650000,
      'salePrice': 500000,
      'actualDiscountPercent': 23.0,
      'remainingQuota': 10,
      'maxPerUser': 3,
      'userUsed': 2,
      'userRemaining': 1,
      'availability': 'AVAILABLE',
      'currency': 'VND',
    });
    expect(sale.userUsed, 2);
    expect(sale.userRemaining, 1);
    expect(sale.purchaseLimit, 1);
    expect(sale.isUserLimitExhausted, isFalse);

    final exhaustedService = CatalogRepository.serviceFromJson({
      'id': 'srv-1',
      'name': 'Mô tô nước',
      'price': 650000,
      'options': [
        {'id': 'opt-1', 'name': 'Standard', 'status': 'ACTIVE'},
      ],
      'flashSales': [
        {
          'flashSaleId': 'fs-limited',
          'serviceId': 'srv-1',
          'serviceOptionId': 'opt-1',
          'originalPrice': 650000,
          'salePrice': 500000,
          'actualDiscountPercent': 23.0,
          'remainingQuota': 10,
          'maxPerUser': 2,
          'userUsed': 2,
          'userRemaining': 0,
          'availability': 'AVAILABLE',
          'currency': 'VND',
        },
      ],
    });

    final summary = ServicePromotionHelper.summarize(exhaustedService, optionId: 'opt-1');
    expect(summary.hasFlashSale, isFalse);
    expect(summary.bestFlashSale, isNull);
    expect(summary.flashSaleUserExhausted, isTrue);
    expect(summary.effectivePrice, 650000);
    expect(summary.strikethroughPrice, isNull);
  });
}
