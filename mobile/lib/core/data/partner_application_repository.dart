import '../auth/auth_session.dart';

class PartnerApplicationRepository {
  PartnerApplicationRepository({AuthSession? session})
    : _session = session ?? AuthSession.instance;
  final AuthSession _session;
  static const path = '/api/partner-applications';

  Future<Map<String, dynamic>?> current() async {
    try {
      return await _session.request('$path/my');
    } on AuthFailure catch (e) {
      if (e.status == 404) return null;
      rethrow;
    }
  }

  Future<Map<String, dynamic>> submit(
    Map<String, String> data, {
    required bool resubmit,
  }) => _session.request(
    resubmit ? '$path/resubmit' : path,
    method: 'POST',
    data: data,
    retry: false,
  );
}
