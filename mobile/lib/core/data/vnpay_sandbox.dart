import 'dart:convert';

import '../auth/auth_session.dart';

/// Only the server can verify a signed VNPAY return and settle the order.
class VnpaySandbox {
  static const endpoint = '/api/payments/sandbox/vnpay/return';
  final AuthSession session;
  final String paymentId;
  final Uri gateway;
  final Uri returnUrl;
  final int _account;

  VnpaySandbox._(this.session, this.paymentId, this.gateway, this.returnUrl)
    : _account = session.accountVersion.value;

  static bool isSandbox(Uri uri) =>
      const {'sandbox.vnpayment.vn', 'sandbox.vnpaytest.vn'}.contains(uri.host);

  static VnpaySandbox parse(
    AuthSession session,
    Uri gateway,
    String paymentId,
  ) {
    final params = gateway.queryParametersAll;
    final target = Uri.tryParse(gateway.queryParameters['vnp_ReturnUrl'] ?? '');
    if (!isSandbox(gateway) ||
        gateway.scheme != 'https' ||
        gateway.port != 443 ||
        gateway.userInfo.isNotEmpty ||
        gateway.path != '/paymentv2/vpcpay.html' ||
        paymentId.isEmpty ||
        params['vnp_TxnRef']?.length != 1 ||
        params['vnp_TxnRef']!.single != paymentId ||
        params['vnp_ReturnUrl']?.length != 1 ||
        target == null ||
        !target.hasAuthority ||
        target.userInfo.isNotEmpty ||
        !(target.scheme == 'https' ||
            (target.scheme == 'http' &&
                const {
                  'localhost',
                  '127.0.0.1',
                  '10.0.2.2',
                }.contains(target.host))) ||
        target.path != '/payment/vnpay-return' ||
        target.hasFragment ||
        target.hasQuery) {
      throw AuthFailure('Liên kết VNPAY thử nghiệm không hợp lệ.');
    }
    return VnpaySandbox._(session, paymentId, gateway, target);
  }

  bool matches(Uri uri) =>
      uri.scheme == returnUrl.scheme &&
      uri.host == returnUrl.host &&
      uri.port == returnUrl.port &&
      uri.path == returnUrl.path &&
      uri.userInfo.isEmpty &&
      !uri.hasFragment;

  void _checkAccount() {
    if (session.accountVersion.value != _account ||
        session.profile?['id'] == null) {
      throw AuthFailure('Tài khoản đã thay đổi. Vui lòng mở lại đơn hàng.');
    }
  }

  Future<bool> enabled() async {
    _checkAccount();
    final result = await session.requestJson(endpoint);
    _checkAccount();
    return result == true;
  }

  static final _visible = <VnpaySandbox>{};

  void setVisible(bool visible) {
    if (visible) {
      _visible.add(this);
    } else {
      _visible.remove(this);
    }
  }

  static final _running = <(AuthSession, int, String), Future<void>>{};
  static const _ttl = Duration(minutes: 30);

  static String _prefix(AuthSession session) {
    final scope = jsonEncode([session.baseUrl, session.profile?['id']]);
    return 'vnpay.return.v1.${base64Url.encode(utf8.encode(scope))}.';
  }

  void _validate(Uri callback) {
    _checkAccount();
    final params = callback.queryParametersAll;
    if (!matches(callback) ||
        params.entries.any(
          (e) =>
              !RegExp(r'^vnp_[A-Za-z0-9]+$').hasMatch(e.key) ||
              e.value.length != 1,
        ) ||
        callback.queryParameters['vnp_TxnRef'] != paymentId ||
        (callback.queryParameters['vnp_SecureHash'] ?? '').trim().isEmpty) {
      throw AuthFailure('Kết quả VNPAY không khớp giao dịch.');
    }
  }

  Future<void> verify(Uri callback) async {
    _validate(callback);
    final key = '${_prefix(session)}$paymentId';
    return _once(() async {
      // Persist before the first network call. Never store card input or OTP.
      try {
        await session.storage.write(
          key: key,
          value: jsonEncode({
            'expires': DateTime.now().add(_ttl).millisecondsSinceEpoch,
            'gateway': gateway.toString(),
            'callback': callback.toString(),
          }),
        );
      } catch (_) {
        // A locked keychain must not prevent live verification.
      }
      await _send(callback, key);
    });
  }

  Future<void> _once(Future<void> Function() work) {
    final token = (session, _account, paymentId);
    return _running.putIfAbsent(
      token,
      () => work().whenComplete(() {
        _running.remove(token);
      }),
    );
  }

  Future<bool> _isPending() async {
    _checkAccount();
    final detail = await session.request(
      '/api/payments/detail/${Uri.encodeComponent(paymentId)}',
    );
    _checkAccount();
    if (detail['id'] != paymentId || detail['provider'] != 'VNPAY') {
      throw AuthFailure('Kết quả VNPAY không khớp giao dịch.');
    }
    if (detail['status'] == 'PENDING') return true;
    if (const {
      'SUCCESS',
      'FAILED',
      'CANCELLED',
      'EXPIRED',
    }.contains(detail['status'])) {
      return false;
    }
    throw AuthFailure(
      'Không tải được trạng thái thanh toán. Vui lòng thử lại.',
    );
  }

  Future<void> retryVerification(Uri callback) async {
    _validate(callback);
    final key = '${_prefix(session)}$paymentId';
    await _once(() async {
      if (await _isPending()) {
        await _send(callback, key);
      } else {
        await _forget(session, key);
      }
    });
  }

  Future<void> _send(Uri callback, String key) async {
    _validate(callback);
    try {
      await session.requestJson(
        endpoint,
        method: 'POST',
        headers: const {'Content-Type': 'application/x-www-form-urlencoded'},
        data: callback.queryParameters,
      );
    } on AuthFailure catch (e) {
      if (const {400, 422}.contains(e.status)) await _forget(session, key);
      rethrow;
    }
    await _forget(session, key);
    _checkAccount();
  }

  static Future<void> _forget(AuthSession session, String key) async {
    try {
      await session.storage.delete(key: key);
    } catch (_) {
      // Recovery also checks the server status before replaying a return.
    }
  }

  static Future<Set<String>> recover(AuthSession session) async {
    final verified = <String>{};
    if (session.profile?['id'] == null) return verified;
    final account = session.accountVersion.value;
    final prefix = _prefix(session);
    final Map<String, String> stored;
    try {
      stored = Map.of(await session.storage.readAll());
    } catch (_) {
      return verified;
    }
    for (final key in stored.keys.where((k) => k.startsWith(prefix))) {
      if (session.accountVersion.value != account) return verified;
      final id = key.substring(prefix.length);
      if (_visible.any(
        (flow) =>
            flow.session == session &&
            flow._account == account &&
            flow.paymentId == id,
      )) {
        continue;
      }
      try {
        final row = jsonDecode(stored[key]!) as Map<String, dynamic>;
        if ((row['expires'] as int) <= DateTime.now().millisecondsSinceEpoch) {
          await _forget(session, key);
          continue;
        }
        final flow = parse(session, Uri.parse(row['gateway'] as String), id);
        final callback = Uri.parse(row['callback'] as String);
        flow._validate(callback);
        await flow._once(() async {
          // The previous POST may have succeeded even if its response was lost.
          if (await session.storage.read(key: key) != stored[key]) return;
          flow._checkAccount();
          if (await flow._isPending()) {
            await flow._send(callback, key);
          } else {
            await _forget(session, key);
          }
          verified.add(id);
        });
      } catch (_) {
        // Keep transient failures for the next resume. Never create a payment.
      }
    }
    return verified;
  }
}
