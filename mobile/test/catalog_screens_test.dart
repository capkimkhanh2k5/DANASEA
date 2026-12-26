import 'dart:async';
import 'package:mobile/features/auth/presentation/screens/login_register_screen.dart';
import 'package:mobile/features/cart/data/cart_manager.dart';
import 'package:mobile/features/cart/presentation/screens/cart_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/features/search/presentation/screens/search_screen.dart';
import 'package:mobile/features/experience_detail/presentation/screens/catalog_detail_screen.dart';

ServiceModel service(String id) =>
    CatalogRepository.serviceFromJson({'id': id, 'name': id, 'price': 300000});

class FakeCatalog extends CatalogRepository {
  final pending = <Completer<CatalogPage>>[];
  final pages = <int>[];
  final dates = <DateTime?>[];
  final guestCounts = <int?>[];
  final badgeTiers = <String?>[];
  final onSales = <bool?>[];
  bool failDetail = false;
  List<CatalogSlot> slotsForDetail = [];
  @override
  Future<List<CategoryModel>> categories() async => [];
  @override
  Future<CatalogPage> search({
    String? keyword,
    String? categoryId,
    int? maxPrice,
    int page = 0,
    int size = 20,
    String? sortBy,
    String? badgeTier,
    bool? onSale,
    DateTime? date,
    int? guests,
  }) {
    pages.add(page);
    dates.add(date);
    guestCounts.add(guests);
    badgeTiers.add(badgeTier);
    onSales.add(onSale);
    final completer = Completer<CatalogPage>();
    pending.add(completer);
    return completer.future;
  }

  @override
  Future<ServiceModel> detail(String id) async {
    if (failDetail) throw Exception('Unavailable');
    return service(id).copyWith(catalogSlots: slotsForDetail);
  }
}

void main() {
  testWidgets('date and guests reach catalog and can be cleared', (
    tester,
  ) async {
    final repo = FakeCatalog();
    final date = DateTime(2027, 1, 2);
    await tester.pumpWidget(
      MaterialApp(
        home: SearchScreen(
          repository: repo,
          initialDate: date,
          initialGuests: 5,
        ),
      ),
    );
    expect(repo.dates.single, date);
    expect(repo.guestCounts.single, 5);
    repo.pending.first.complete(const CatalogPage([], 0, 0));
    await tester.pumpAndSettle();
    final reset = find.byKey(const ValueKey('clear-search-filters'));
    await tester.ensureVisible(reset);
    await tester.tap(reset);
    await tester.pump();
    expect(repo.dates.last, isNull);
    expect(repo.guestCounts.last, isNull);
  });
  testWidgets('Late search cannot replace newest query; next page appends', (
    tester,
  ) async {
    final repo = FakeCatalog();
    await tester.pumpWidget(MaterialApp(home: SearchScreen(repository: repo)));
    await tester.enterText(find.byType(TextField), 'new');
    await tester.pump(const Duration(milliseconds: 400));
    repo.pending[1].complete(CatalogPage([service('new-result')], 0, 2));
    await tester.pumpAndSettle();
    repo.pending[0].complete(CatalogPage([service('old-result')], 0, 1));
    await tester.pumpAndSettle();
    expect(find.text('new-result'), findsOneWidget);
    expect(find.text('old-result'), findsNothing);
    final results = find.byType(ListView).last;
    final more = find.byType(TextButton);
    await tester.scrollUntilVisible(
      more,
      150,
      scrollable: find
          .descendant(of: results, matching: find.byType(Scrollable))
          .first,
    );
    await tester.tap(more);
    await tester.pump();
    expect(repo.pages.last, 1);
    repo.pending.last.complete(CatalogPage([service('second-result')], 1, 2));
    await tester.pumpAndSettle();
    expect(find.text('new-result'), findsOneWidget);
    await tester.drag(find.byType(ListView).last, const Offset(0, -300));
    await tester.pumpAndSettle();
    expect(find.text('second-result'), findsOneWidget);
  });
  testWidgets('Detail failure can retry and render server service', (
    tester,
  ) async {
    final repo = FakeCatalog()..failDetail = true;
    await tester.pumpWidget(
      MaterialApp(
        home: CatalogDetailScreen(serviceId: 'real-service', repository: repo),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Exception: Unavailable'), findsOneWidget);
    repo.failDetail = false;
    await tester.tap(find.byType(TextButton));
    await tester.pumpAndSettle();
    expect(find.text('real-service'), findsOneWidget);
    expect(find.text('Exception: Unavailable'), findsNothing);
  });

  testWidgets('C04 cart shows the date and time, D12 removal updates listeners', (tester) async {
    await tester.binding.setSurfaceSize(const Size(360, 780));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final cart = CartManager.instance;
    addTearDown(cart.clear);
    final slot = CatalogSlot(
      id: 'morning',
      date: DateTime.now().toIso8601String().split('T').first,
      startTime: '08:00',
      endTime: '09:00',
      availableCapacity: 2,
      bookable: true,
    );
    const image = NetworkImage('https://example.invalid/sup.png');
    final thumbnail = (await tester.runAsync(() => createTestImage()))!;
    imageCache.putIfAbsent(image, () => OneFrameImageStreamCompleter(
      Future.value(ImageInfo(image: thumbnail)),
    ));
    addTearDown(() => imageCache.evict(image));
    final item = CatalogRepository.serviceFromJson({
      'id': 'sup', 'name': 'SUP', 'price': 300000, 'imageUrls': [image.url],
    });
    expect(cart.addItem(service: item, slot: slot, quantity: 1), isTrue);
    int? count;
    void listener() => count = cart.count;
    cart.addListener(listener);
    addTearDown(() => cart.removeListener(listener));
    await tester.pumpWidget(const MaterialApp(home: CartScreen()));
    final date = slot.date.split('-').reversed.join('/');
    expect(find.text('$date • 08:00 - 09:00'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.byIcon(Icons.delete_rounded));
    await tester.pump();
    expect(count, 0);
  });

  testWidgets('D14 empty results can scroll above the keyboard', (tester) async {
    final repo = FakeCatalog();
    await tester.binding.setSurfaceSize(const Size(390, 355));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(MaterialApp(home: SearchScreen(repository: repo)));
    repo.pending.single.complete(const CatalogPage([], 0, 0));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.byIcon(Icons.search_off_rounded), findsOneWidget);
    expect(find.ancestor(of: find.byIcon(Icons.search_off_rounded),
        matching: find.byType(SingleChildScrollView)), findsOneWidget);
  });

  testWidgets('D04 D28 preserve requested day and party in the detail screen', (tester) async {
    final day = DateTime.now().add(const Duration(days: 3));
    final repo = FakeCatalog()
      ..slotsForDetail = [
        for (final d in [day.subtract(const Duration(days: 1)), day])
          CatalogSlot(
            id: d.toIso8601String(),
            date: d.toIso8601String().split('T').first,
            startTime: '08:00',
            endTime: '09:00',
            availableCapacity: 5,
            bookable: true,
          ),
      ];
    await tester.pumpWidget(MaterialApp(home: CatalogDetailScreen(
      serviceId: 'sup',
      initialDate: day,
      initialGuests: 3,
      repository: repo,
    )));
    await tester.pumpAndSettle();
    expect(find.text('${day.day.toString().padLeft(2, '0')}/${day.month.toString().padLeft(2, '0')}'), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
  });

  testWidgets('Sold out slots disable both booking and cart', (tester) async {
    final repo = FakeCatalog()
      ..slotsForDetail = [
        CatalogSlot(
          id: 'sold',
          date: DateTime.now().toIso8601String().split('T').first,
          startTime: '08:00',
          endTime: '09:00',
          availableCapacity: 0,
          bookable: false,
        ),
      ];
    await tester.pumpWidget(
      MaterialApp(
        home: CatalogDetailScreen(serviceId: 'closed', repository: repo),
      ),
    );
    await tester.pumpAndSettle();
    for (final icon in [Icons.add_shopping_cart_rounded, Icons.arrow_forward_rounded]) {
      final button = find
          .ancestor(of: find.byIcon(icon).last, matching: find.byType(InkWell))
          .first;
      expect(tester.widget<InkWell>(button).onTap, isNull);
    }
  });

  testWidgets('Guests can view a service but adding to cart requires login', (
    tester,
  ) async {
    final count = CartManager.instance.count;
    await tester.pumpWidget(
      MaterialApp(
        home: CatalogDetailScreen(
          serviceId: 'public-service',
          repository: FakeCatalog()
            ..slotsForDetail = [
              CatalogSlot(
                id: 'open',
                date: DateTime.now()
                    .add(const Duration(days: 1))
                    .toIso8601String()
                    .split('T')
                    .first,
                startTime: '08:00',
                endTime: '09:00',
                availableCapacity: 5,
                bookable: true,
              ),
            ],
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('public-service'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.add_shopping_cart_rounded));
    await tester.pumpAndSettle();
    expect(find.byType(LoginRegisterScreen), findsOneWidget);
    expect(CartManager.instance.count, count);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('public-service'), findsOneWidget);
  });

  testWidgets('on-sale chip enables filtering and modal reset clears it', (tester) async {
    final repo = FakeCatalog();
    await tester.pumpWidget(MaterialApp(home: SearchScreen(repository: repo)));
    expect(repo.onSales.last, isNull);

    repo.pending.first.complete(CatalogPage([], 0, 0));
    await tester.pumpAndSettle();

    final chip = find.text('Đang ưu đãi').evaluate().isNotEmpty
        ? find.text('Đang ưu đãi')
        : find.text('On sale');
    await tester.ensureVisible(chip);
    await tester.tap(chip);
    await tester.pump();

    expect(repo.onSales.last, isTrue);
    repo.pending.last.complete(CatalogPage([], 0, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.tune_rounded));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining(RegExp(r'^(Đặt lại|Reset)$')));
    await tester.pump();
    expect(repo.onSales.last, isNull);
    repo.pending.last.complete(CatalogPage([], 0, 0));
    await tester.pumpAndSettle();
  });
}
