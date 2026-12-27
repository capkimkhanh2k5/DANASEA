import 'package:flutter/material.dart';
import 'package:mobile/features/checkout/presentation/screens/checkout_screen.dart';
import 'package:mobile/features/checkout/presentation/screens/e_ticket_qr_screen.dart';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/booking_repository.dart';
import 'package:mobile/core/data/order_repository.dart';
import 'package:mobile/core/l10n/translations.dart';

class _OrderSession extends Fake implements AuthSession {
  @override
  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    const departure = {
      'slotId': 'a', 'date': '2026-12-27',
      'startTime': '08:30:00', 'endTime': '10:30:00',
    };
    return {
      'id': 'order', 'customerId': 'customer', 'status': 'CANCELLED',
      'totalAmount': 100, 'createdAt': '2026-12-24T10:00:00',
      'items': [
        {'slotId': 'a', 'departure': departure, 'slotStartTime': '01:00', 'slotEndTime': '02:00'},
        {'slotId': 'b', 'departure': departure},
        {'slotId': 'a', 'departure': {...departure, 'date': '2026-02-30'}},
        {'slotId': 'c', 'slotStartTime': '09:00', 'slotEndTime': '11:00'},
        {'slotId': 'd'},
      ],
    };
  }
}

void main() {
  test('C05 uses the matching departure and never substitutes order date or ID', () async {
    final order = await OrderRepository(session: _OrderSession()).detail('order');
    expect(order.subOrders.map((sub) => sub.departureLabel), [
      '08:30 - 10:30 • 27/12/2026',
      'Chưa có thông tin',
      'Chưa có thông tin',
      '09:00 - 11:00',
      'Chưa có thông tin',
    ]);
  });

  test('D30 check-in windows override ambiguous server messages only for known codes', () {
    String notice(String code) => ETicketQrScreen.checkinMessage(
      AuthFailure('Thông báo máy chủ', 400, {'code': code}),
    );
    expect(notice('CHECKIN_NOT_OPEN'), 'Chưa đến giờ check-in cho ca này.');
    expect(notice('CHECKIN_CLOSED'), 'Đã quá hạn check-in cho ca này.');
    expect(notice('SLOT_ALREADY_CONCLUDED'), 'Khung giờ dịch vụ đã kết thúc.');
    expect(notice('INVALID_QR_TOKEN'), 'Thông báo máy chủ');
  });

  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('D05 vouchers require a live hold', (tester) async {
    for (final minutes in [5, -1]) {
      await tester.pumpWidget(MaterialApp(home: CheckoutScreen(
        key: ValueKey(minutes),
        hold: BookingHold(id: 'hold', status: 'HOLD', totalAmount: 250000,
          expiresAt: DateTime.now().add(Duration(minutes: minutes))),
      )));
      await tester.pump();
      expect(tester.widget<TextField>(find.byType(TextField)).enabled, minutes > 0);
    }
    await tester.pumpWidget(const SizedBox.shrink());
  });

  test('D18 policy headings are localized', () {
    expect(englishTranslations['Quy chuẩn an toàn biển'], 'Marine safety standards');
    expect(englishTranslations['Chính sách hoàn hủy'], 'Cancellation and refund policy');
  });

  test('D05 voucher request order and D26 server cancellation time', () async {
    HttpOverrides.global = null;
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final session = AuthSession(baseUrl: 'http://127.0.0.1:${server.port}');
    addTearDown(() async {
      session.client.close(force: true);
      await server.close(force: true);
    });
    final paths = <String>[];
    server.listen((request) async {
      paths.add(request.uri.path);
      final body = jsonDecode(await utf8.decoder.bind(request).join());
      if (!request.uri.path.endsWith('/cancel')) expect(body['bookingId'], 'hold');
      request.response.headers.contentType = ContentType.json;
      if (request.uri.path == '/api/checkout/discount-preview') {
        expect(body['code'], 'BIENXANH98');
        request.response.write(jsonEncode({'valid': true, 'code': body['code']}));
      } else if (request.uri.path == '/api/orders') {
        expect(body['discountCode'], 'BIENXANH98');
        expect(body['contactName'], 'An');
        expect(body['contactEmail'], 'an@example.org');
        expect(body['contactPhone'], '0901234567');
        expect(request.headers.value('Idempotency-Key'), 'order-key');
        request.response.write(jsonEncode({'id': 'order', 'customerId': 'customer',
          'status': 'PENDING_PAYMENT', 'totalAmount': 250000}));
      } else {
        request.response.write(jsonEncode({'cancelledAt': '2026-12-24T08:12:00Z',
          'refundEligible': false, 'refundPercentage': 0, 'refundAmount': 0}));
      }
      await request.response.close();
    });
    final repo = OrderRepository(session: session);
    final preview = await repo.previewDiscount(bookingId: 'hold', code: ' BIENXANH98 ');
    expect(preview.valid, isTrue);
    await repo.createOrder(bookingId: 'hold', idempotencyKey: 'order-key', discountCode: preview.code,
      contact: (name: 'An', email: 'an@example.org', phone: '0901234567'));
    expect(paths, ['/api/checkout/discount-preview', '/api/orders']);
    final cancellation = await BookingRepository(session: session).cancelBooking('hold');
    expect(cancellation.cancelledAt, DateTime.utc(2026, 12, 24, 8, 12));
  });

  test('cart holds all selected slots in one booking and preserves options', () async {
    HttpOverrides.global = null;
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final session = AuthSession(baseUrl: 'http://127.0.0.1:${server.port}');
    addTearDown(() async {
      session.client.close(force: true);
      await server.close(force: true);
    });
    final items = [
      {'slotId': 'slot-1', 'optionId': 'option-1', 'quantity': 2,
        'participantsCount': 2, 'allowSplit': true},
      {'slotId': 'slot-2', 'optionId': 'option-2', 'quantity': 1,
        'participantsCount': 1, 'allowSplit': false},
    ];
    var requests = 0;
    final checked = <String>[];
    var safe = true;
    server.listen((request) async {
      if (request.uri.path == '/api/weather/advance-safety-check') {
        checked.add(request.uri.queryParameters['slotId']!);
        request.response.headers.contentType = ContentType.json;
        request.response.write(jsonEncode({'safe': safe, 'alertLevel': 'GREEN'}));
        await request.response.close();
        return;
      }
      requests++;
      expect(request.method, 'POST');
      expect(request.uri.path, '/api/bookings/hold');
      expect(jsonDecode(await utf8.decoder.bind(request).join()), {'items': items});
      request.response.headers.contentType = ContentType.json;
      request.response.write(jsonEncode({
        'bookingId': 'booking-cart', 'status': 'HOLD', 'totalAmount': 420000,
        'holdExpiresAt': DateTime.now().add(const Duration(minutes: 5)).toIso8601String(),
      }));
      await request.response.close();
    });
    final repository = BookingRepository(session: session);
    final hold = await repository.holdItems(items);
    expect(checked, unorderedEquals(['slot-1', 'slot-2']));
    expect(hold.id, 'booking-cart');
    expect(hold.totalAmount, 420000);
    expect(requests, 1);
    safe = false;
    await expectLater(repository.holdItems(items), throwsA(isA<AuthFailure>()));
    await expectLater(repository.hold(slotId: 'slot-1', optionId: 'option-1', quantity: 1),
        throwsA(isA<AuthFailure>()));
    await expectLater(repository.holdItems([]), throwsA(isA<AuthFailure>()));
    expect(requests, 1);
  });
}
