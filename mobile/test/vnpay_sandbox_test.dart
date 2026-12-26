import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/vnpay_sandbox.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const target = 'https://danasea.example/payment/vnpay-return';
  const id = '95e75e1a-679b-48bb-b686-4405aaf29a95';
  final gateway = Uri.https('sandbox.vnpayment.vn', '/paymentv2/vpcpay.html', {
    'vnp_ReturnUrl': target,
    'vnp_TxnRef': id,
  });
  final callback = Uri.parse(
    '$target?vnp_TxnRef=$id&vnp_ResponseCode=00&vnp_TransactionStatus=00&vnp_OrderInfo=Tour+%26+SUP%2B&vnp_SecureHash=test-only',
  );
  late AuthSession session;
  late HttpServer server;
  late VnpaySandbox flow;
  setUp(() async {
    HttpOverrides.global = null;
    FlutterSecureStorage.setMockInitialValues({});
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    session = AuthSession(baseUrl: 'http://127.0.0.1:${server.port}')
      ..profile = {'id': 'customer'};
    flow = VnpaySandbox.parse(session, gateway, id);
  });
  tearDown(() async {
    session.client.close(force: true);
    await server.close(force: true);
  });
  test(
    'uses the app bearer session and form encoding, accepts empty HTTP 204',
    () async {
      final calls = <String>[];
      server.listen((req) async {
        calls.add(req.method);
        if (req.uri.path == '/session') {
          req.response.write(jsonEncode({'accessToken': 'local-test'}));
        } else {
          expect(req.uri.path, VnpaySandbox.endpoint);
          expect(req.uri.hasQuery, isFalse);
          expect(req.headers.value('authorization'), 'Bearer local-test');
          if (req.method == 'GET') {
            req.response.write('true');
          } else {
            expect(
              req.headers.contentType?.mimeType,
              'application/x-www-form-urlencoded',
            );
            final raw = await utf8.decoder.bind(req).join();
            expect(Uri.splitQueryString(raw), callback.queryParameters);
            expect(Uri.splitQueryString(raw)['vnp_OrderInfo'], 'Tour & SUP+');
            req.response.statusCode = 204;
          }
        }
        await req.response.close();
      });
      await session.requestJson('/session');
      expect(await flow.enabled(), isTrue);
      await flow.verify(callback);
      expect(calls, ['GET', 'GET', 'POST']);
    },
  );
  test(
    'rejects wrong origin, transaction, duplicates and missing signatures before POST',
    () async {
      for (final url in [
        callback.replace(host: 'wrong.example'),
        callback.replace(path: '/login'),
        callback.replace(
          queryParameters: {...callback.queryParameters, 'vnp_TxnRef': 'other'},
        ),
        Uri.parse('$callback&vnp_ResponseCode=24'),
        Uri.parse('$callback&extra=value'),
        Uri.parse('$target?vnp_TxnRef=$id'),
      ]) {
        await expectLater(
          flow.verify(url),
          throwsA(
            isA<AuthFailure>().having(
              (e) => e.message,
              'reason',
              contains('VNPAY'),
            ),
          ),
        );
      }
    },
  );
  test('rejects another account and non-sandbox gateways', () async {
    expect(
      () => VnpaySandbox.parse(
        session,
        gateway.replace(host: 'other.example'),
        id,
      ),
      throwsA(isA<AuthFailure>()),
    );
    expect(
      () => VnpaySandbox.parse(session, gateway, 'other'),
      throwsA(isA<AuthFailure>()),
    );
    session.accountVersion.value++;
    await expectLater(
      flow.verify(callback),
      throwsA(
        isA<AuthFailure>().having(
          (e) => e.message,
          'reason',
          contains('Tài khoản'),
        ),
      ),
    );
  });
  test('server rejection never becomes payment success', () async {
    server.listen((req) async {
      await req.drain<void>();
      req.response.statusCode = 400;
      req.response.write('{"message":"invalid return"}');
      await req.response.close();
    });
    await expectLater(
      flow.verify(callback),
      throwsA(isA<AuthFailure>().having((e) => e.status, 'status', 400)),
    );
  });

  for (final status in ['PENDING', 'SUCCESS']) {
    test(
      'recover $status after restart without creating a new payment',
      () async {
        var posts = 0;
        var reads = 0;
        server.listen((req) async {
          if (req.method == 'POST') {
            expect(req.uri.path, VnpaySandbox.endpoint);
            expect(
              Uri.splitQueryString(await utf8.decoder.bind(req).join()),
              callback.queryParameters,
            );
            posts++;
            req.response.statusCode = posts == 1 ? 503 : 204;
          } else {
            reads++;
            expect(req.uri.path, '/api/payments/detail/$id');
            req.response.write(
              jsonEncode({'id': id, 'provider': 'VNPAY', 'status': status}),
            );
          }
          await req.response.close();
        });
        await expectLater(flow.verify(callback), throwsA(isA<AuthFailure>()));
        final restarted = AuthSession(baseUrl: session.baseUrl)
          ..profile = {'id': 'other'};
        addTearDown(() => restarted.client.close(force: true));
        await VnpaySandbox.recover(restarted);
        expect(reads, 0);
        restarted.profile = {'id': 'customer'};
        await Future.wait([
          VnpaySandbox.recover(restarted),
          VnpaySandbox.recover(restarted),
        ]);
        await VnpaySandbox.recover(restarted);
        expect(reads, 1);
        expect(posts, status == 'PENDING' ? 2 : 1);
        expect(await restarted.storage.readAll(), isEmpty);
      },
    );
  }
}
