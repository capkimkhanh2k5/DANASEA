import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/core/data/order_repository.dart';
import 'package:mobile/core/data/payment_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';

class _Session extends Fake implements AuthSession {
  _Session(
    this.expectedMethod,
    this.expectedPath,
    this.response, {
    this.expectedData,
    this.expectedHeaders,
  });

  final String expectedMethod;
  final String expectedPath;
  final Object? response;
  final Map<String, dynamic>? expectedData;
  final Map<String, String>? expectedHeaders;
  int requests = 0;

  @override
  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    dynamic data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    requests++;
    expect(method, expectedMethod);
    expect(path, expectedPath);
    expect(data, expectedData);
    expect(headers, expectedHeaders);
    expect(authenticated, isTrue);
    return response;
  }

  @override
  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    return await requestJson(
          path,
          method: method,
          data: data,
          headers: headers,
          retry: retry,
          authenticated: authenticated,
        )
        as Map<String, dynamic>;
  }
}

void main() {
  test('Public voucher wallet excludes exhausted codes', () async {
    final session = _Session('GET', '/api/discount-codes/public', {
      'content': [
        {'code': 'OPEN', 'discountValue': 20},
        {'code': 'USED', 'remainingUserUses': 0},
      ],
    });
    final vouchers = await OrderRepository(
      session: session,
    ).getPublicDiscountCodes();
    expect(vouchers.map((voucher) => voucher.code), ['OPEN']);
    expect(session.requests, 1);
  });

  test('Customer renames a conversation with PATCH', () async {
    final session = _Session(
      'PATCH',
      '/api/assistant/conversations/one',
      {},
      expectedData: {'title': 'New title'},
    );
    await AssistantRepository(
      session: session,
    ).updateConversation('one', title: 'New title');
    expect(session.requests, 1);
  });

  for (final archived in [true, false]) {
    test('Customer updates archive status to ' + archived.toString(), () async {
      final session = _Session(
        'PATCH',
        '/api/assistant/conversations/one',
        {},
        expectedData: {'archived': archived},
      );
      await AssistantRepository(
        session: session,
      ).updateConversation('one', archived: archived);
      expect(session.requests, 1);
    });
  }

  test(
    'Starting payment reads the new server deadline and QR',
    () async {
      const id = '00000000-0000-0000-0000-000000000001';
      const url = 'https://example.test/checkout';
      final session = _Session(
        'POST',
        '/api/payments/' + id + '/start-payment',
        {
          'paymentId': 'payment',
          'orderId': id,
          'provider': 'VNPAY',
          'amount': 120000,
          'status': 'PENDING',
          'paymentUrl': url,
          'qrCodeUrl': url,
          'danaseaDeadlineAt': '2028-01-01T00:05:00Z',
        },
        expectedData: {'provider': 'VNPAY'},
        expectedHeaders: {'Idempotency-Key': 'switch-test'},
      );
      final intent = await PaymentRepository(session: session).startPayment(
        orderId: id,
        provider: PaymentProvider.vnpay,
        idempotencyKey: 'switch-test',
      );
      expect(intent.qrCode, url);
      expect(intent.deadline, DateTime.utc(2028,1,1,0,5));
      expect(intent.paymentReference, url);
      expect(intent.hasRedirectUrl, isTrue);
      expect(session.requests, 1);
    },
  );

  test(
    'Switching provider uses paymentUrl from the payment window response',
    () async {
      const id = '00000000-0000-0000-0000-000000000001';
      const url = 'https://example.test/checkout';
      final session = _Session(
        'POST',
        '/api/payments/' + id + '/switch-provider',
        {
          'paymentId': 'payment',
          'orderId': id,
          'provider': 'VNPAY',
          'amount': 120000,
          'status': 'PENDING',
          'paymentUrl': url,
        },
        expectedData: {'provider': 'VNPAY'},
        expectedHeaders: {'Idempotency-Key': 'switch-test'},
      );
      final intent = await PaymentRepository(session: session).switchProvider(
        orderId: id,
        provider: PaymentProvider.vnpay,
        idempotencyKey: 'switch-test',
      );
      expect(intent.paymentReference, url);
      expect(intent.hasRedirectUrl, isTrue);
      expect(session.requests, 1);
    },
  );

  test(
    'Restoring an itinerary revision sends the current expected version',
    () async {
      final session = _Session(
        'POST',
        '/api/ai/itineraries/one/revisions/2/restore',
        {},
        expectedData: {'expectedVersion': 5},
      );
      await AssistantRepository(session: session).restoreItineraryRevision(
        id: 'one',
        expectedVersion: 5,
        revisionVersion: 2,
      );
      expect(session.requests, 1);
    },
  );
}
