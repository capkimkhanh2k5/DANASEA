import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/models/vendor_models.dart';

void main() {
  final now = DateTime.utc(2026, 12, 25, 23); // 06:00 in Da Nang
  ServiceSlotModel slot(String id, String time, {bool blocked = false, int day = 26}) =>
      ServiceSlotModel(
        serviceId: id, date: DateTime(2026, 12, day), startTime: time,
        endTime: '16:00', capacity: 10, isBlocked: blocked,
      );

  test('selects the earliest future open departure across services', () {
    final next = slot('b', '07:30:00');
    expect(nextDeparture([
      slot('a', '12:00'), slot('a', '05:00'), slot('a', '06:30', blocked: true),
      slot('unknown', '06:10'), slot('a', 'bad'), next,
    ], {'a', 'b'}, now), same(next));
  });

  test('ignores past and next-day departures', () {
    expect(nextDeparture([slot('a', '05:59'), slot('a', '07:00', day: 27)], {'a'}, now), isNull);
  });
}
