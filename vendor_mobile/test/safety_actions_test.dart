import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/data/vendor_store.dart';
import 'package:vendor_mobile/features/services/presentation/screens/service_safety_cert_screen.dart';

class _Picker extends ImagePickerPlatform {
  @override
  Future<XFile?> getImageFromSource({
    required ImageSource source,
    ImagePickerOptions options = const ImagePickerOptions(),
  }) async => XFile('new.jpg');
}

class _Session extends Fake implements AuthSession {
  _Session(this.status);
  final String status;
  final calls = <String>[];
  static const root = '/api/vendor/services/s/safety-documents';
  Map<String, dynamic> doc(String id, String status) => {
    'id': id,
    'status': status,
    'serviceId': 's',
    'fileUrl': 'https://example.org/$id.jpg',
    'fileName': '$id.jpg',
  };
  @override
  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    dynamic data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    calls.add('$method $path');
    if (calls.length == 1)
      return [doc('old', status), doc('verified', 'APPROVED')];
    if (status == 'PENDING' && calls[1].startsWith('DELETE'))
      throw AuthFailure('reload failed');
    return [if (calls[1].contains('/replace ')) doc('new', 'PENDING')];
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
    calls.add('$method $path');
    return doc(
      'old',
      status == 'PENDING' && method == 'POST' ? 'PENDING' : 'WITHDRAWN',
    );
  }

  @override
  Future<Map<String, dynamic>> requestMultipartFromPath(
    String path, {
    required String filePath,
    String fieldName = 'file',
    Map<String, String>? fields,
  }) async {
    calls.add('POST $path $fieldName $filePath');
    return doc('new', 'PENDING');
  }
}

void main() {
  const root = _Session.root;
  for (final state in ['PENDING', 'REJECTED']) {
    for (final action in ['Thay thế', 'Rút chứng chỉ', 'Xóa chứng chỉ']) {
      testWidgets('$action on $state', (t) async {
        final old = ImagePickerPlatform.instance;
        ImagePickerPlatform.instance = _Picker();
        addTearDown(() {
          ImagePickerPlatform.instance = old;
          VendorStore.instance.serviceSafetyDocs.clear();
        });
        final session = _Session(state);
        final repo = VendorServiceRepository(session: session);
        final service = VendorServiceRepository.parseService({
          'id': 's',
          'name': 'test',
        });
        await t.pumpWidget(
          MaterialApp(
            home: ServiceSafetyCertScreen(service: service, repository: repo),
          ),
        );
        await t.pumpAndSettle();
        final menu = find.byTooltip('Quản lý chứng chỉ');
        expect(menu, findsOneWidget);
        await t.ensureVisible(menu);
        await t.pumpAndSettle();
        await t.tap(menu);
        await t.pumpAndSettle();
        await t.tap(find.text(action));
        await t.pumpAndSettle();
        expect(session.calls, ['GET $root']);
        await t.tap(
          action == 'Thay thế'
              ? find.textContaining('Thư viện')
              : find.text(action.split(' ').first),
        );
        await t.pumpAndSettle();
        final fail = state == 'PENDING' && action.startsWith('Rút');
        expect(session.calls, [
          'GET $root',
          switch (action) {
            'Thay thế' => 'POST $root/old/replace file new.jpg',
            'Rút chứng chỉ' => 'POST $root/old/withdraw',
            _ => 'DELETE $root/old',
          },
          if (!fail) 'GET $root',
        ]);
        if (fail) expect(find.text('old.jpg'), findsOneWidget);
        if (action == 'Thay thế') expect(find.text('new.jpg'), findsOneWidget);
        if (action.startsWith('Xóa') && state == 'PENDING')
          expect(
            find.textContaining('Không tải được chứng chỉ'),
            findsOneWidget,
          );
        await t.pump(const Duration(seconds: 5));
        await t.pumpAndSettle();
      });
    }
  }
}
