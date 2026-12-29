import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/catalog_repository.dart';

class _Session extends Fake implements AuthSession {
  final values = <Object>[AuthFailure('offline'), <String, dynamic>{}, []];
  @override
  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    expect(path, '/api/flash-sales/active');
    final value = values.removeAt(0);
    if (value is Exception) throw value;
    return value;
  }
}

void main() {
  test('active listings exclude exhausted offers and retain eligible and guest offers', () async {
    final session = _Session();
    session.values
      ..clear()
      ..add([
        {'flashSaleId': 'exhausted', 'remainingQuota': 9, 'maxPerUser': 1, 'userRemaining': 0},
        {'flashSaleId': 'eligible', 'remainingQuota': 9, 'maxPerUser': 1, 'userRemaining': 1},
        {'flashSaleId': 'guest', 'remainingQuota': 3, 'maxPerUser': 1},
        {'flashSaleId': 'sold-out', 'remainingQuota': 0},
        {'flashSaleId': 'inactive', 'remainingQuota': 2, 'availability': 'UNAVAILABLE'},
      ]);
    final offers = await CatalogRepository(session: session).flashSales();
    expect(offers.map((offer) => offer.flashSaleId), ['eligible', 'guest']);
  });

  test(
    'Flash Sale transport error and malformed body differ from successful empty response',
    () async {
      final repo = CatalogRepository(session: _Session());
      await expectLater(repo.flashSales(), throwsA(isA<AuthFailure>()));
      await expectLater(repo.flashSales(), throwsA(isA<AuthFailure>()));
      expect(await repo.flashSales(), isEmpty);
    },
  );
}
