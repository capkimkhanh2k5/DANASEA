import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../l10n/app_localizations.dart';

class AuthFailure implements Exception {
  final String message;
  final int status;
  final Map<String, dynamic>? payload;
  AuthFailure(this.message, [this.status = 0, this.payload]);
  @override
  String toString() => message;
}

class AuthSession {
  static final instance = AuthSession();

  static String normalizeBaseUrl(String? custom) {
    var raw = (custom ??
            const String.fromEnvironment(
              'API_BASE_URL',
              defaultValue: 'http://127.0.0.1:8080',
            ))
        .trim();
    while (raw.endsWith('/')) {
      raw = raw.substring(0, raw.length - 1);
    }
    if (!kIsWeb && Platform.isAndroid && raw.contains('//localhost')) {
      raw = raw.replaceFirst('//localhost', '//127.0.0.1');
    }
    return raw;
  }

  final FlutterSecureStorage storage;
  final HttpClient client;
  final String baseUrl;

  AuthSession({
    FlutterSecureStorage? storage,
    HttpClient? client,
    String? baseUrl,
  })  : storage = storage ?? const FlutterSecureStorage(),
        client = client ?? HttpClient(),
        baseUrl = normalizeBaseUrl(baseUrl);

  String? _access, _refresh;
  String? pendingName;
  String? pendingEmail;
  bool remember = true;
  bool pendingVerification = false;
  Map<String, dynamic>? profile;
  Future<void>? _refreshing;
  final accountVersion = ValueNotifier<int>(0);

  void _changeAccount() {
    _refreshing = null;
    profile = null;
    accountVersion.value++;
  }

  void _checkAccount(int version) {
    if (version != accountVersion.value) {
      throw AuthFailure('Phiên đăng nhập đã thay đổi.');
    }
  }
  String get _key => 'auth.session.$baseUrl';

  bool get isAuthenticated => _access != null && !pendingVerification;

  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final body = await requestJson(
      path,
      method: method,
      data: data,
      headers: headers,
      retry: retry,
      authenticated: authenticated,
    );
    if (body is! Map<String, dynamic>) {
      throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
    }
    return body;
  }

  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    dynamic data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final version = accountVersion.value;
    final uri = Uri.parse('$baseUrl$path');
    if (kReleaseMode && uri.scheme != 'https') {
      throw AuthFailure('Backend phải dùng HTTPS.');
    }
    try {
      final req = await client
          .openUrl(method, uri)
          .timeout(const Duration(seconds: 15));
      if (version != accountVersion.value) {
        req.abort();
        throw AuthFailure('Phiên đăng nhập đã thay đổi.');
      }
      req.followRedirects = false;
      req.headers.contentType = ContentType.json;
      req.headers.set('Accept-Language', AppLanguage.instance.code);
      if (authenticated && _access != null) {
        req.headers.set('Authorization', 'Bearer $_access');
      }
      if (headers != null) {
        headers.forEach(req.headers.set);
      }
      if (_refresh != null &&
          (path == '/api/auth/refresh' || path == '/api/auth/logout')) {
        req.cookies.add(Cookie('refresh_token', _refresh!));
      }
      if (data != null) {
        req.write(jsonEncode(data));
      }
      final response = await req.close().timeout(const Duration(seconds: 20));
      final text = await utf8.decoder
          .bind(response)
          .join()
          .timeout(const Duration(seconds: 20));
      dynamic body;
      try {
        body = text.isEmpty ? <String, dynamic>{} : jsonDecode(text);
      } catch (_) {
        if (response.statusCode < 300) {
          throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
        }
      }
      _checkAccount(version);
      if (response.statusCode == 401 &&
          authenticated &&
          _access != null &&
          retry &&
          !pendingVerification &&
          !path.startsWith('/api/auth/')) {
        await refresh();
        _checkAccount(version);
        return requestJson(
          path,
          method: method,
          data: data,
          headers: headers,
          retry: false,
          authenticated: authenticated,
        );
      }
      if (response.statusCode >= 300) {
        throw AuthFailure(
          (body is Map ? body['message']?.toString() : null) ??
              'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
          response.statusCode,
          body is Map<String, dynamic> ? body : null,
        );
      }
      for (final cookie in response.cookies) {
        if (cookie.name == 'refresh_token' && cookie.value.isNotEmpty) {
          _refresh = cookie.value;
        }
      }
      if (body is Map<String, dynamic> && body['accessToken'] is String) {
        _access = body['accessToken'] as String;
      }
      return body;
    } on SocketException {
      throw AuthFailure(
        'Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ backend.',
      );
    } on TimeoutException {
      throw AuthFailure('Máy chủ phản hồi quá lâu. Vui lòng thử lại.');
    }
  }

  Future<String> requestText(
    String path, {
    String method = 'GET',
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final version = accountVersion.value;
    final uri = Uri.parse('$baseUrl$path');
    if (kReleaseMode && uri.scheme != 'https') {
      throw AuthFailure('Backend phải dùng HTTPS.');
    }
    try {
      final req = await client
          .openUrl(method, uri)
          .timeout(const Duration(seconds: 15));
      if (version != accountVersion.value) {
        req.abort();
        throw AuthFailure('Phiên đăng nhập đã thay đổi.');
      }
      req.followRedirects = false;
      req.headers.set('Accept-Language', AppLanguage.instance.code);
      if (authenticated && _access != null) {
        req.headers.set('Authorization', 'Bearer $_access');
      }
      if (headers != null) {
        headers.forEach(req.headers.set);
      }
      final response = await req.close().timeout(const Duration(seconds: 20));
      final text = await utf8.decoder
          .bind(response)
          .join()
          .timeout(const Duration(seconds: 20));
      _checkAccount(version);
      if (response.statusCode == 401 &&
          authenticated &&
          _access != null &&
          retry &&
          !pendingVerification &&
          !path.startsWith('/api/auth/')) {
        await refresh();
        _checkAccount(version);
        return requestText(
          path,
          method: method,
          headers: headers,
          retry: false,
          authenticated: authenticated,
        );
      }
      if (response.statusCode >= 300) {
        dynamic body;
        try {
          body = text.isEmpty ? <String, dynamic>{} : jsonDecode(text);
        } catch (_) {}
        throw AuthFailure(
          (body is Map ? body['message']?.toString() : null) ??
              'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
          response.statusCode,
          body is Map<String, dynamic> ? body : null,
        );
      }
      return text;
    } on SocketException {
      throw AuthFailure(
        'Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ backend.',
      );
    } on TimeoutException {
      throw AuthFailure('Máy chủ phản hồi quá lâu. Vui lòng thử lại.');
    }
  }

  Future<Map<String, dynamic>> requestMultipart(
    String path, {
    String fieldName = 'file',
    required Uint8List fileBytes,
    required String filename,
    required String contentType,
    Map<String, String>? fields,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final version = accountVersion.value;
    final uri = Uri.parse('$baseUrl$path');
    if (kReleaseMode && uri.scheme != 'https') {
      throw AuthFailure('Backend phải dùng HTTPS.');
    }
    final boundary =
        '----DanaseaFormBoundary${DateTime.now().microsecondsSinceEpoch}';
    final safeFilename = filename.replaceAll('"', '_');
    final payloadBytes = BytesBuilder(copy: false);

    if (fields != null && fields.isNotEmpty) {
      for (final entry in fields.entries) {
        final fieldPart =
            '--$boundary\r\n'
            'Content-Disposition: form-data; name="${entry.key}"\r\n\r\n'
            '${entry.value}\r\n';
        payloadBytes.add(utf8.encode(fieldPart));
      }
    }

    final headerStr =
        '--$boundary\r\n'
        'Content-Disposition: form-data; name="$fieldName"; filename="$safeFilename"\r\n'
        'Content-Type: $contentType\r\n\r\n';
    final footerStr = '\r\n--$boundary--\r\n';
    payloadBytes
      ..add(utf8.encode(headerStr))
      ..add(fileBytes)
      ..add(utf8.encode(footerStr));
    final rawPayload = payloadBytes.toBytes();

    try {
      final req = await client
          .openUrl('POST', uri)
          .timeout(const Duration(seconds: 60));
      if (version != accountVersion.value) {
        req.abort();
        throw AuthFailure('Phiên đăng nhập đã thay đổi.');
      }
      req.followRedirects = false;
      req.headers.set(
        HttpHeaders.contentTypeHeader,
        'multipart/form-data; boundary=$boundary',
      );
      req.headers.contentLength = rawPayload.length;
      req.headers.set('Accept-Language', AppLanguage.instance.code);
      if (authenticated && _access != null) {
        req.headers.set('Authorization', 'Bearer $_access');
      }
      req.add(rawPayload);
      final response = await req.close().timeout(const Duration(seconds: 45));
      final text = await utf8.decoder
          .bind(response)
          .join()
          .timeout(const Duration(seconds: 60));
      dynamic body;
      try {
        body = text.isEmpty ? <String, dynamic>{} : jsonDecode(text);
      } catch (_) {
        if (response.statusCode < 300) {
          throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
        }
      }
      _checkAccount(version);
      if (response.statusCode == 401 &&
          authenticated &&
          _access != null &&
          retry &&
          !pendingVerification &&
          !path.startsWith('/api/auth/')) {
        await refresh();
        _checkAccount(version);
        return requestMultipart(
          path,
          fieldName: fieldName,
          fileBytes: fileBytes,
          filename: filename,
          contentType: contentType,
          fields: fields,
          retry: false,
          authenticated: authenticated,
        );
      }
      if (response.statusCode >= 300) {
        throw AuthFailure(
          (body is Map ? body['message']?.toString() : null) ??
              'Không thể tải tệp lên đám mây. Vui lòng thử lại.',
          response.statusCode,
          body is Map<String, dynamic> ? body : null,
        );
      }
      if (body is! Map<String, dynamic>) {
        throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
      }
      return body;
    } on SocketException {
      throw AuthFailure(
        'Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ backend.',
      );
    } on TimeoutException {
      throw AuthFailure('Máy chủ phản hồi quá lâu khi tải tệp lên.');
    }
  }

  Future<Map<String, dynamic>> requestMultipartFromPath(
    String path, {
    required String filePath,
    String fieldName = 'file',
    Map<String, String>? fields,
  }) async {
    final file = File(filePath.trim());
    if (!await file.exists()) {
      throw AuthFailure('Không tìm thấy tệp tại đường dẫn đã chọn.');
    }
    final bytes = await file.readAsBytes();
    final lower = filePath.toLowerCase();
    final contentType = lower.endsWith('.pdf')
        ? 'application/pdf'
        : lower.endsWith('.webp')
        ? 'image/webp'
        : (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))
        ? 'image/jpeg'
        : 'image/png';
    final name = file.uri.pathSegments.isNotEmpty
        ? file.uri.pathSegments.last
        : 'upload.jpg';
    return requestMultipart(
      path,
      fieldName: fieldName,
      fileBytes: bytes,
      filename: name,
      contentType: contentType,
      fields: fields,
    );
  }

  Future<void> _save() => !remember
      ? storage.delete(key: _key)
      : storage.write(
          key: _key,
          value: jsonEncode({
            'refresh': _refresh,
            'access': pendingVerification ? _access : null,
            'pending': pendingVerification,
            'name': pendingName,
            'email': pendingEmail,
          }),
        );

  Future<bool> restore() async {
    final raw = await storage.read(key: _key);
    if (raw == null) return false;
    try {
      final saved = jsonDecode(raw) as Map<String, dynamic>;
      _refresh = saved['refresh'] as String?;
      _access = saved['access'] as String?;
      pendingVerification = saved['pending'] == true;
      pendingName = saved['name'] as String?;
      pendingEmail = saved['email'] as String?;
      if (pendingVerification) return true;
      await refresh();
      await loadProfile();
      return true;
    } on AuthFailure catch (e) {
      if (e.status != 401) rethrow;
      await clear();
      return false;
    } on FormatException {
      await clear();
      return false;
    }
  }

  Future<void> loginWithGoogle(String idToken) async {
    if (idToken.trim().isEmpty) {
      throw AuthFailure('Thiếu thông tin xác thực Google.');
    }
    await clear();
    try {
      await request(
        '/api/auth/oauth2/google',
        method: 'POST',
        data: {'idToken': idToken},
        authenticated: false,
        retry: false,
      );
      await loadProfile();
      await _save();
    } catch (_) {
      await clear();
      rethrow;
    }
  }

  Future<void> login(String email, String password) async {
    await request(
      '/api/auth/login',
      method: 'POST',
      data: {'email': email.trim(), 'password': password},
    );
    _changeAccount();
    pendingVerification = false;
    if (pendingEmail?.toLowerCase() != email.trim().toLowerCase()) {
      pendingName = null;
    }
    pendingEmail = null;
    await _save();
    await loadProfile();
  }

  void setPendingVerification({
    required String email,
    String? accessToken,
    String? name,
  }) {
    pendingVerification = true;
    pendingEmail = email.trim();
    if (name != null) pendingName = name.trim();
    if (accessToken != null && accessToken.isNotEmpty) {
      _access = accessToken;
    }
    _save();
  }

  Future<void> register(String name, String email, String password) async {
    await request(
      '/api/auth/register',
      method: 'POST',
      data: {'email': email.trim(), 'password': password},
    );
    pendingName = name.trim();
    pendingEmail = email.trim();
    pendingVerification = true;
    await _save();
  }

  Future<void> requestPasswordReset(String email) async {
    await request(
      '/api/auth/forgot-password',
      method: 'POST',
      data: {'email': email.trim()},
      authenticated: false,
      retry: false,
    );
  }

  Future<void> resetPassword(String email, String otp, String password) async {
    await request(
      '/api/auth/reset-password',
      method: 'POST',
      data: {'email': email.trim(), 'otp': otp.trim(), 'newPassword': password},
      authenticated: false,
      retry: false,
    );
    await clear();
  }

  Future<void> sendOtp() async {
    await request('/api/auth/otp/send', method: 'POST');
  }

  Future<void> verify(String code) async {
    if (pendingVerification) {
      await request(
        '/api/auth/otp/verify',
        method: 'POST',
        data: {'code': code.trim()},
      );
    }
    pendingVerification = false;
    await _save();
    await loadProfile();
  }

  Future<void> loadProfile() async {
    profile = await request('/api/users/me');
    if (pendingName?.isNotEmpty == true) {
      profile = await request(
        '/api/users/me',
        method: 'PATCH',
        data: {'fullName': pendingName},
      );
      pendingName = null;
      await _save();
    }
  }

  Future<void> refresh() {
    final version = accountVersion.value;
    return _refreshing ??= _doRefresh().whenComplete(() {
      if (version == accountVersion.value) _refreshing = null;
    });
  }

  Future<void> _doRefresh() async {
    if (_refresh == null) throw AuthFailure('Phiên đăng nhập đã hết hạn.', 401);
    await request('/api/auth/refresh', method: 'POST', retry: false);
    await _save();
  }

  Future<void> logout() async {
    try {
      await request('/api/auth/logout', method: 'POST', retry: false);
    } finally {
      await clear();
    }
  }

  Future<void> clear() async {
    _changeAccount();
    _access = null;
    _refresh = null;
    profile = null;
    pendingName = null;
    pendingEmail = null;
    pendingVerification = false;
    await storage.delete(key: _key);
  }

  static bool strongPassword(String value) =>
      value.length <= 100 &&
      RegExp(
        r'^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$',
      ).hasMatch(value);
}
