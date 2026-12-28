import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../l10n/app_localizations.dart';
import '../utils/flash_sale_countdown.dart';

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
              defaultValue: 'https://danasea.tailfc3563.ts.net',
            ))
        .trim();
    while (raw.endsWith('/')) {
      raw = raw.substring(0, raw.length - 1);
    }
    // On physical Android devices or emulators, localhost attempts IPv6 ::1 first
    // which fails with adb reverse (adb reverse only binds IPv4 127.0.0.1).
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
  }) : storage = storage ?? const FlutterSecureStorage(),
       client = client ?? HttpClient(),
       baseUrl = normalizeBaseUrl(baseUrl);
  String? _access, _refresh;
  String? pendingName;
  String? pendingEmail;
  bool remember = true;
  bool pendingVerification = false;
  Map<String, dynamic>? profile;
  final accountVersion = ValueNotifier<int>(0);
  Future<void>? _refreshing;
  String get _key => 'auth.session.$baseUrl';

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
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    if (kReleaseMode && uri.scheme != 'https')
      throw AuthFailure('Backend phải dùng HTTPS.');
    try {
      final req = await client
          .openUrl(method, uri)
          .timeout(const Duration(seconds: 30));
      req.followRedirects = false;
      req.headers.contentType = ContentType.json;
      req.headers.set('Accept-Language', AppLanguage.instance.code);
      if (authenticated && _access != null)
        req.headers.set('Authorization', 'Bearer $_access');
      if (headers != null) {
        headers.forEach(req.headers.set);
      }
      if (_refresh != null &&
          (path == '/api/auth/refresh' || path == '/api/auth/logout')) {
        req.cookies.add(Cookie('refresh_token', _refresh!));
      }
      if (data != null) {
        if (req.headers.contentType?.mimeType == 'application/x-www-form-urlencoded') {
          req.write(Uri(queryParameters: data.cast<String, String>()).query);
        } else {
          req.write(jsonEncode(data));
        }
      }
      final rttStopwatch = Stopwatch()..start();
      final response = await req.close().timeout(const Duration(seconds: 60));
      rttStopwatch.stop();
      final dateHeader = response.headers.value(HttpHeaders.dateHeader);
      final ageSeconds = int.tryParse(response.headers.value('age') ?? '') ?? 0;
      if (dateHeader != null &&
          dateHeader.isNotEmpty &&
          response.statusCode != HttpStatus.notModified &&
          ageSeconds <= 0) {
        try {
          FlashSaleCountdown.syncServerClock(
            HttpDate.parse(dateHeader),
            rtt: rttStopwatch.elapsed,
            fromCache: false,
          );
        } catch (_) {}
      }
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
      if (response.statusCode == 401 &&
          authenticated &&
          _access != null &&
          retry &&
          !pendingVerification &&
          !path.startsWith('/api/auth/')) {
        await refresh();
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
        if (cookie.name == 'refresh_token' && cookie.value.isNotEmpty)
          _refresh = cookie.value;
      }
      if (body is Map && body['accessToken'] is String)
        _access = body['accessToken'];
      return body;
    } on SocketException catch (e) {
      debugPrint('[AuthSession] SocketException on $method $uri: $e');
      throw AuthFailure(
        'Không kết nối được máy chủ ($baseUrl). Kiểm tra: chạy lệnh "adb reverse tcp:8080 tcp:8080" (cáp USB) hoặc kiểm tra địa chỉ IP backend.',
      );
    } on TimeoutException catch (e) {
      debugPrint('[AuthSession] TimeoutException on $method $uri: $e');
      throw AuthFailure('Máy chủ ($baseUrl) phản hồi quá lâu. Vui lòng thử lại.');
    }
  }

  Future<Uint8List> requestBytes(
    String path, {
    String method = 'GET',
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    if (kReleaseMode && uri.scheme != 'https')
      throw AuthFailure('Backend phải dùng HTTPS.');
    try {
      final req = await client
          .openUrl(method, uri)
          .timeout(const Duration(seconds: 30));
      req.followRedirects = false;
      req.headers.set('Accept-Language', AppLanguage.instance.code);
      if (authenticated && _access != null)
        req.headers.set('Authorization', 'Bearer $_access');
      if (headers != null) {
        headers.forEach(req.headers.set);
      }
      final response = await req.close().timeout(const Duration(seconds: 60));
      final chunks = await response
          .fold<List<int>>(<int>[], (acc, chunk) => acc..addAll(chunk))
          .timeout(const Duration(seconds: 60));
      if (response.statusCode == 401 &&
          authenticated &&
          _access != null &&
          retry &&
          !pendingVerification &&
          !path.startsWith('/api/auth/')) {
        await refresh();
        return requestBytes(
          path,
          method: method,
          headers: headers,
          retry: false,
          authenticated: authenticated,
        );
      }
      if (response.statusCode >= 300) {
        String? message;
        try {
          final decoded = jsonDecode(utf8.decode(chunks));
          if (decoded is Map) message = decoded['message']?.toString();
        } catch (_) {}
        throw AuthFailure(
          message ?? 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
          response.statusCode,
        );
      }
      return Uint8List.fromList(chunks);
    } on SocketException catch (e) {
      debugPrint('[AuthSession] SocketException on $method $uri: $e');
      throw AuthFailure(
        'Không kết nối được máy chủ ($baseUrl). Kiểm tra: chạy lệnh "adb reverse tcp:8080 tcp:8080" (cáp USB) hoặc kiểm tra địa chỉ IP backend.',
      );
    } on TimeoutException catch (e) {
      debugPrint('[AuthSession] TimeoutException on $method $uri: $e');
      throw AuthFailure('Máy chủ ($baseUrl) phản hồi quá lâu. Vui lòng thử lại.');
    }
  }

  Future<Map<String, dynamic>> requestMultipart(
    String path, {
    required String fieldName,
    required Uint8List fileBytes,
    required String filename,
    required String contentType,
    bool retry = true,
    bool authenticated = true,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    if (kReleaseMode && uri.scheme != 'https')
      throw AuthFailure('Backend phải dùng HTTPS.');
    final boundary =
        '----DanaseaFormBoundary${DateTime.now().microsecondsSinceEpoch}';
    final safeFilename = filename.replaceAll('"', '_');
    final headerStr =
        '--$boundary\r\n'
        'Content-Disposition: form-data; name="$fieldName"; filename="$safeFilename"\r\n'
        'Content-Type: $contentType\r\n\r\n';
    final footerStr = '\r\n--$boundary--\r\n';
    final payloadBytes = BytesBuilder(copy: false)
      ..add(utf8.encode(headerStr))
      ..add(fileBytes)
      ..add(utf8.encode(footerStr));
    final rawPayload = payloadBytes.toBytes();

    try {
      final req = await client
          .openUrl('POST', uri)
          .timeout(const Duration(seconds: 60));
      req.followRedirects = false;
      req.headers.set(
        HttpHeaders.contentTypeHeader,
        'multipart/form-data; boundary=$boundary',
      );
      req.headers.contentLength = rawPayload.length;
      req.headers.set('Accept-Language', AppLanguage.instance.code);
      if (authenticated && _access != null)
        req.headers.set('Authorization', 'Bearer $_access');
      req.add(rawPayload);
      final response = await req.close().timeout(const Duration(seconds: 30));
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
      if (response.statusCode == 401 &&
          authenticated &&
          _access != null &&
          retry &&
          !pendingVerification &&
          !path.startsWith('/api/auth/')) {
        await refresh();
        return requestMultipart(
          path,
          fieldName: fieldName,
          fileBytes: fileBytes,
          filename: filename,
          contentType: contentType,
          retry: false,
          authenticated: authenticated,
        );
      }
      if (response.statusCode >= 300) {
        throw AuthFailure(
          (body is Map ? body['message']?.toString() : null) ??
              'Không thể tải tệp lên máy chủ. Vui lòng thử lại.',
          response.statusCode,
          body is Map<String, dynamic> ? body : null,
        );
      }
      if (body is! Map<String, dynamic>) {
        throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
      }
      return body;
    } on SocketException catch (e) {
      debugPrint('[AuthSession] SocketException on POST $uri: $e');
      throw AuthFailure(
        'Không kết nối được máy chủ ($baseUrl). Kiểm tra: chạy lệnh "adb reverse tcp:8080 tcp:8080" (cáp USB) hoặc kiểm tra địa chỉ IP backend.',
      );
    } on TimeoutException catch (e) {
      debugPrint('[AuthSession] TimeoutException on POST $uri: $e');
      throw AuthFailure('Máy chủ ($baseUrl) phản hồi quá lâu. Vui lòng thử lại.');
    }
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

  Future<bool> loginWithGoogle(String idToken) async {
    if (idToken.trim().isEmpty)
      throw AuthFailure('Thiếu thông tin xác thực Google.');
    await clear();
    try {
      final response = await request(
        '/api/auth/oauth2/google',
        method: 'POST',
        data: {'idToken': idToken},
        authenticated: false,
        retry: false,
      );
      await loadProfile();
      await _save();
      return response['newAccount'] == true;
    } catch (_) {
      await clear();
      rethrow;
    }
  }

  Future<void> login(String email, String password) async {
    await clear();
    await request(
      '/api/auth/login',
      method: 'POST',
      data: {'email': email.trim(), 'password': password},
      authenticated: false,
      retry: false,
    );
    pendingVerification = false;
    if (pendingEmail?.toLowerCase() != email.trim().toLowerCase())
      pendingName = null;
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
    await clear();
    await request(
      '/api/auth/register',
      method: 'POST',
      data: {'email': email.trim(), 'password': password},
      authenticated: false,
      retry: false,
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
    if (pendingVerification)
      await request(
        '/api/auth/otp/verify',
        method: 'POST',
        data: {'code': code.trim()},
      );
    pendingVerification = false;
    await _save();
    await loadProfile();
  }

  Future<void> loadProfile() async {
    final previousId = profile?['id'];
    profile = await request('/api/users/me');
    if (previousId != profile?['id']) accountVersion.value++;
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

  Future<void> updateProfile({required String fullName}) async {
    profile = await request(
      '/api/users/me',
      method: 'PATCH',
      data: {'fullName': fullName.trim()},
    );
  }

  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    await request(
      '/api/users/me/change-password',
      method: 'POST',
      data: {
        'currentPassword': currentPassword,
        'newPassword': newPassword,
      },
      retry: false,
    );
  }

  Future<void> refresh() =>
      _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);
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
    _access = null;
    _refresh = null;
    profile = null;
    accountVersion.value++;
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
