import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/core/utils/flash_sale_countdown.dart';
import 'package:mobile/core/widgets/flash_sale_thumbnail_badge.dart';
import 'package:mobile/features/home/presentation/widgets/flash_sale_rating.dart';
import 'package:mobile/features/home/presentation/widgets/flash_sale_section.dart';

FlashSaleModel _makeFlashSale({
  required String id,
  required DateTime endsAt,
}) {
  return FlashSaleModel(
    flashSaleId: id,
    serviceId: 'svc-$id',
    serviceName: 'Tour Lặn San Hô $id',
    serviceImage: '',
    originalPrice: 650000,
    salePrice: 500000,
    actualDiscountAmount: 150000,
    actualDiscountPercent: 23,
    startsAt: endsAt.subtract(const Duration(days: 30)),
    endsAt: endsAt,
    remainingQuota: 10,
    availability: 'AVAILABLE',
    currency: 'VND',
  );
}

SaleRatings _seededRatings(String serviceId) {
  return SaleRatings()
    ..seed([
      CatalogRepository.serviceFromJson({
        'id': serviceId,
        'name': 'Tour Lặn San Hô',
        'price': 500000,
        'averageRating': 4.8,
        'reviewCount': 24,
      }),
    ]);
}

void main() {
  group('FlashSaleCountdown unit tests', () {
    test('formats 189 days 5 hours as monthsDays with 6 months and 9 remaining days', () {
      final result = FlashSaleCountdown.fromDuration(
        const Duration(days: 189, hours: 5),
      );

      expect(result.mode, FlashSaleCountdownMode.monthsDays);
      expect(result.months, 6);
      expect(result.remainingDays, 9);
      expect(result.days, 189);
      expect(result.hours, 5);
    });

    test('uses monthsDays at exact 30-day and 60-day boundaries', () {
      final m1 = FlashSaleCountdown.fromDuration(const Duration(days: 30));
      expect(m1.mode, FlashSaleCountdownMode.monthsDays);
      expect(m1.months, 1);
      expect(m1.remainingDays, 0);
      expect(m1.days, 30);

      final m2 = FlashSaleCountdown.fromDuration(const Duration(days: 60));
      expect(m2.mode, FlashSaleCountdownMode.monthsDays);
      expect(m2.months, 2);
      expect(m2.remainingDays, 0);
      expect(m2.days, 60);
    });

    test('uses daysOnly below 30 days at 29d 23h 59m 59s', () {
      final result = FlashSaleCountdown.fromDuration(
        const Duration(days: 29, hours: 23, minutes: 59, seconds: 59),
      );

      expect(result.mode, FlashSaleCountdownMode.daysOnly);
      expect(result.months, 0);
      expect(result.remainingDays, 29);
      expect(result.days, 29);
    });

    test('formats 352 hours (14d 16h) as daysOnly with 14 days', () {
      final result = FlashSaleCountdown.fromDuration(const Duration(hours: 352));

      expect(result.mode, FlashSaleCountdownMode.daysOnly);
      expect(result.days, 14);
      expect(result.hours, 16);
      expect(result.minutes, 0);
      expect(result.seconds, 0);
    });

    test('uses daysOnly at exact 7-day boundary', () {
      final result = FlashSaleCountdown.fromDuration(const Duration(days: 7));

      expect(result.mode, FlashSaleCountdownMode.daysOnly);
      expect(result.days, 7);
    });

    test('uses daysHoursMinutes for 6d 23h 59m 59s', () {
      final result = FlashSaleCountdown.fromDuration(
        const Duration(days: 6, hours: 23, minutes: 59, seconds: 59),
      );

      expect(result.mode, FlashSaleCountdownMode.daysHoursMinutes);
      expect(result.days, 6);
      expect(result.hours, 23);
      expect(result.minutes, 59);
      expect(result.seconds, 59);
    });

    test('uses daysHoursMinutes at exact 1-day boundary', () {
      final result = FlashSaleCountdown.fromDuration(const Duration(days: 1));

      expect(result.mode, FlashSaleCountdownMode.daysHoursMinutes);
      expect(result.days, 1);
      expect(result.hours, 0);
      expect(result.minutes, 0);
    });

    test('uses hoursMinutesSeconds below 24 hours', () {
      final result = FlashSaleCountdown.fromDuration(
        const Duration(hours: 23, minutes: 59, seconds: 59),
      );

      expect(result.mode, FlashSaleCountdownMode.hoursMinutesSeconds);
      expect(result.days, 0);
      expect(result.hours, 23);
      expect(result.minutes, 59);
      expect(result.seconds, 59);
    });

    test('clamps expired or negative durations to zero', () {
      final result = FlashSaleCountdown.fromDuration(const Duration(minutes: -10));

      expect(result.mode, FlashSaleCountdownMode.hoursMinutesSeconds);
      expect(result.days, 0);
      expect(result.hours, 0);
      expect(result.minutes, 0);
      expect(result.seconds, 0);
    });

    test('resolveEarliestRemaining picks earliest future date', () {
      final now = DateTime(2026, 12, 22, 10, 0, 0);
      final remaining = FlashSaleCountdown.resolveEarliestRemaining([
        now.subtract(const Duration(hours: 2)),
        now.add(const Duration(days: 14)),
        now.add(const Duration(days: 2, hours: 5)),
      ], now: now);

      expect(remaining, const Duration(days: 2, hours: 5));
      expect(
        FlashSaleCountdown.resolveEarliestRemaining([
          now.subtract(const Duration(minutes: 1)),
        ], now: now),
        Duration.zero,
      );
    });

    test('sameDisplayAs compares only visible fields per mode', () {
      final m6a = FlashSaleCountdown.fromDuration(
        const Duration(days: 189, hours: 5, seconds: 15),
      );
      final m6b = FlashSaleCountdown.fromDuration(
        const Duration(days: 189, hours: 1, seconds: 2),
      );
      final m6c = FlashSaleCountdown.fromDuration(
        const Duration(days: 188, hours: 23),
      );
      final m1 = FlashSaleCountdown.fromDuration(const Duration(days: 30));
      final d29 = FlashSaleCountdown.fromDuration(
        const Duration(days: 29, hours: 23),
      );
      expect(m6a.sameDisplayAs(m6b), isTrue);
      expect(m6a.sameDisplayAs(m6c), isFalse);
      expect(m1.sameDisplayAs(d29), isFalse);

      final d14a = FlashSaleCountdown.fromDuration(
        const Duration(days: 14, hours: 16, seconds: 20),
      );
      final d14b = FlashSaleCountdown.fromDuration(
        const Duration(days: 14, hours: 2, seconds: 5),
      );
      final d13 = FlashSaleCountdown.fromDuration(const Duration(days: 13));
      expect(d14a.sameDisplayAs(d14b), isTrue);
      expect(d14a.sameDisplayAs(d13), isFalse);

      final d2a = FlashSaleCountdown.fromDuration(
        const Duration(days: 2, hours: 16, minutes: 5, seconds: 45),
      );
      final d2b = FlashSaleCountdown.fromDuration(
        const Duration(days: 2, hours: 16, minutes: 5, seconds: 10),
      );
      final d2c = FlashSaleCountdown.fromDuration(
        const Duration(days: 2, hours: 16, minutes: 4, seconds: 59),
      );
      expect(d2a.sameDisplayAs(d2b), isTrue);
      expect(d2a.sameDisplayAs(d2c), isFalse);

      final h5a = FlashSaleCountdown.fromDuration(
        const Duration(hours: 5, minutes: 10, seconds: 20),
      );
      final h5b = FlashSaleCountdown.fromDuration(
        const Duration(hours: 5, minutes: 10, seconds: 19),
      );
      expect(h5a.sameDisplayAs(h5b), isFalse);
      expect(d14a.sameDisplayAs(d2a), isFalse);
    });

    test('syncServerClock adjusts serverNow and resets cleanly', () {
      FlashSaleCountdown.resetServerClock();
      final clientNow = DateTime.utc(2026, 12, 22, 10, 0, 0);
      final serverNowAhead = DateTime.utc(2026, 12, 22, 10, 5, 0);

      FlashSaleCountdown.syncServerClock(serverNowAhead, clientNow: clientNow);
      expect(
        FlashSaleCountdown.serverNow(clientNow),
        DateTime.utc(2026, 12, 22, 10, 5, 0),
      );

      FlashSaleCountdown.resetServerClock();
      expect(FlashSaleCountdown.serverNow(clientNow), clientNow);
    });

    test('syncServerClock compensates half RTT and ignores cached or >5s RTT responses', () {
      FlashSaleCountdown.resetServerClock();
      final clientNow = DateTime.utc(2026, 12, 22, 10, 0, 0);
      final serverNow = DateTime.utc(2026, 12, 22, 10, 5, 0);

      FlashSaleCountdown.syncServerClock(
        serverNow,
        clientNow: clientNow,
        rtt: const Duration(milliseconds: 600),
      );
      expect(
        FlashSaleCountdown.serverNow(clientNow),
        DateTime.utc(2026, 12, 22, 10, 5, 0, 300),
      );

      // Cached or >5s RTT responses must be ignored
      FlashSaleCountdown.syncServerClock(
        DateTime.utc(2026, 12, 22, 10, 20, 0),
        clientNow: clientNow,
        fromCache: true,
      );
      FlashSaleCountdown.syncServerClock(
        DateTime.utc(2026, 12, 22, 10, 20, 0),
        clientNow: clientNow,
        rtt: const Duration(seconds: 6),
      );
      expect(
        FlashSaleCountdown.serverNow(clientNow),
        DateTime.utc(2026, 12, 22, 10, 5, 0, 300),
      );

      FlashSaleCountdown.resetServerClock();
    });

    test('isExpired, totalSeconds, and formatCompactLabel/formatHeaderLabel work in VI and EN across all modes', () {
      final monthsDays = FlashSaleCountdown.fromDuration(
        const Duration(days: 189, hours: 5),
      );
      expect(monthsDays.isExpired, isFalse);
      expect(monthsDays.formatCompactLabel(), '6 tháng 9 ngày');
      expect(monthsDays.formatCompactLabel(languageCode: 'en'), '6mo 9d left');
      expect(monthsDays.formatHeaderLabel(), 'Còn 6 tháng 9 ngày');
      expect(
        monthsDays.formatHeaderLabel(languageCode: 'en'),
        '6 months 9 days left',
      );

      final oneMonth = FlashSaleCountdown.fromDuration(const Duration(days: 30));
      expect(oneMonth.formatCompactLabel(), 'Còn 1 tháng');
      expect(oneMonth.formatCompactLabel(languageCode: 'en'), '1 month left');
      expect(oneMonth.formatHeaderLabel(languageCode: 'en'), '1 month left');

      final oneMonthOneDay = FlashSaleCountdown.fromDuration(
        const Duration(days: 31),
      );
      expect(
        oneMonthOneDay.formatHeaderLabel(languageCode: 'en'),
        '1 month 1 day left',
      );

      final twoMonths = FlashSaleCountdown.fromDuration(
        const Duration(days: 60, hours: 2),
      );
      expect(twoMonths.formatCompactLabel(), 'Còn 2 tháng');
      expect(twoMonths.formatCompactLabel(languageCode: 'en'), '2 months left');
      expect(twoMonths.formatHeaderLabel(languageCode: 'en'), '2 months left');

      final daysOnly = FlashSaleCountdown.fromDuration(
        const Duration(days: 14, hours: 3),
      );
      expect(daysOnly.isExpired, isFalse);
      expect(daysOnly.totalSeconds, 14 * 86400 + 3 * 3600);
      expect(daysOnly.formatCompactLabel(), 'Còn 14 ngày');
      expect(daysOnly.formatCompactLabel(languageCode: 'en'), '14 days left');

      final dhm = FlashSaleCountdown.fromDuration(
        const Duration(days: 2, hours: 5, minutes: 7),
      );
      expect(dhm.isExpired, isFalse);
      expect(dhm.formatCompactLabel(), '2 ngày 05h:07m');
      expect(dhm.formatCompactLabel(languageCode: 'en'), '2d 05h:07m');

      final hms = FlashSaleCountdown.fromDuration(
        const Duration(hours: 5, minutes: 9, seconds: 4),
      );
      expect(hms.isExpired, isFalse);
      expect(hms.formatCompactLabel(), '05:09:04');
      expect(hms.formatCompactLabel(languageCode: 'en'), '05:09:04');

      final expired = FlashSaleCountdown.fromDuration(Duration.zero);
      expect(expired.isExpired, isTrue);
      expect(expired.totalSeconds, 0);
      expect(expired.formatCompactLabel(), '');
    });
  });

  group('FlashSaleSection widget tests', () {
    testWidgets('shows "6 tháng 9 ngày" when 189 days remain', (
      tester,
    ) async {
      final item = _makeFlashSale(
        id: 'months-189',
        endsAt: DateTime.now().add(const Duration(days: 189, hours: 5)),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleSection(
              items: [item],
              ratings: _seededRatings(item.serviceId),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('6 tháng 9 ngày'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('shows "Còn 14 ngày" and hides 352h when >= 7 days remain', (
      tester,
    ) async {
      final item = _makeFlashSale(
        id: '1',
        endsAt: DateTime.now().add(const Duration(hours: 352, minutes: 10)),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleSection(
              items: [item],
              ratings: _seededRatings(item.serviceId),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Còn 14 ngày'), findsOneWidget);
      expect(find.textContaining('352'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('shows days, hours, minutes when 1 to 6 days remain', (
      tester,
    ) async {
      final item = _makeFlashSale(
        id: '2',
        endsAt: DateTime.now().add(
          const Duration(days: 2, hours: 16, minutes: 5, seconds: 30),
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleSection(
              items: [item],
              ratings: _seededRatings(item.serviceId),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('2 ngày'), findsOneWidget);
      expect(find.text('16h'), findsOneWidget);
      expect(find.text('05m'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('shows HH : MM : SS boxes when < 24 hours remain', (
      tester,
    ) async {
      final item = _makeFlashSale(
        id: '3',
        endsAt: DateTime.now().add(
          const Duration(hours: 5, minutes: 12, seconds: 30),
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleSection(
              items: [item],
              ratings: _seededRatings(item.serviceId),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('05'), findsOneWidget);
      expect(find.text('12'), findsOneWidget);
      expect(find.textContaining('ngày'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets(
      'does not overflow on narrow 360px screen with 1.2x text scale in daysHoursMinutes mode',
      (tester) async {
        tester.view.physicalSize = const Size(360, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        final item = _makeFlashSale(
          id: '4',
          endsAt: DateTime.now().add(
            const Duration(days: 6, hours: 23, minutes: 59, seconds: 30),
          ),
        );
        await tester.pumpWidget(
          MaterialApp(
            home: MediaQuery(
              data: const MediaQueryData(
                size: Size(360, 800),
                textScaler: TextScaler.linear(1.2),
              ),
              child: Scaffold(
                body: FlashSaleSection(
                  items: [item],
                  ratings: _seededRatings(item.serviceId),
                  onSeeAll: () {},
                ),
              ),
            ),
          ),
        );
        await tester.pump();

        expect(tester.takeException(), isNull);
        expect(find.text('6 ngày'), findsOneWidget);
        expect(find.text('23h'), findsOneWidget);
        expect(find.text('59m'), findsOneWidget);

        await tester.pumpWidget(const SizedBox.shrink());
      },
    );

    testWidgets(
      'fires onExpired when first item expires in multi-item list and ignores same-item List rebuilds',
      (tester) async {
        addTearDown(FlashSaleCountdown.resetServerClock);
        var expiredCalls = 0;
        final itemA = _makeFlashSale(
          id: 'multi-a',
          endsAt: DateTime.now().add(const Duration(seconds: 2)),
        );
        final itemB = _makeFlashSale(
          id: 'multi-b',
          endsAt: DateTime.now().add(const Duration(hours: 4)),
        );

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: FlashSaleSection(
                items: [itemA, itemB],
                ratings: _seededRatings(itemA.serviceId),
                onExpired: () => expiredCalls += 1,
              ),
            ),
          ),
        );
        await tester.pump();

        // Rebuild with a new List instance holding the exact same items must NOT crash or trigger onExpired
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: FlashSaleSection(
                items: List<FlashSaleModel>.from([itemA, itemB]),
                ratings: _seededRatings(itemA.serviceId),
                onExpired: () => expiredCalls += 1,
              ),
            ),
          ),
        );
        await tester.pump();
        expect(tester.takeException(), isNull);
        expect(expiredCalls, 0);

        // Advance server clock past itemA.endsAt while itemB remains active
        FlashSaleCountdown.syncServerClock(
          DateTime.now().add(const Duration(seconds: 3)),
        );
        await tester.pump();
        expect(expiredCalls, 1);
        expect(find.text('03'), findsOneWidget);

        await tester.pumpWidget(const SizedBox.shrink());
      },
    );
  });

  group('FlashSaleThumbnailBadge widget tests', () {
    testWidgets('renders discount + monthsDays countdown', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().add(const Duration(days: 189, hours: 5)),
              discountPercent: 23,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-23%'), findsOneWidget);
      expect(find.text('6 tháng 9 ngày'), findsOneWidget);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().add(const Duration(days: 60, hours: 2)),
              discountPercent: 20,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-20%'), findsOneWidget);
      expect(find.text('Còn 2 tháng'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('renders discount + daysOnly countdown', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().add(const Duration(days: 10, hours: 2)),
              discountPercent: 23,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-23%'), findsOneWidget);
      expect(find.text('Còn 10 ngày'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('renders discount + daysHoursMinutes countdown', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().add(
                const Duration(days: 2, hours: 4, minutes: 8, seconds: 30),
              ),
              discountPercent: 25,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-25%'), findsOneWidget);
      expect(find.text('2 ngày 04h:08m'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    });

    testWidgets('renders discount + hoursMinutesSeconds countdown and hides badge by default when expired', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().add(
                const Duration(hours: 3, minutes: 15, seconds: 42),
              ),
              discountPercent: 30,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-30%'), findsOneWidget);
      expect(find.textContaining('03:15:'), findsOneWidget);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().subtract(const Duration(minutes: 5)),
              discountPercent: 30,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-30%'), findsNothing);
      expect(find.byIcon(Icons.schedule_rounded), findsNothing);

      // With hideWhenExpired: false, discount pill remains visible while timer is hidden
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: FlashSaleThumbnailBadge(
              endsAt: DateTime.now().subtract(const Duration(minutes: 5)),
              discountPercent: 30,
              hideWhenExpired: false,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('-30%'), findsOneWidget);
      expect(find.byIcon(Icons.schedule_rounded), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
    });
  });
}
