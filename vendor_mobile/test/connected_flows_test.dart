import 'dart:io';
import 'dart:typed_data';

import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';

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
    requests++;
    expect(path, expectedPath);
    expect(fieldName, 'file');
    expect(filename, 'sample.mp4');
    expect(contentType, 'video/mp4');
    expect(fileBytes, [1, 2, 3]);
    expect(retry, isFalse);
    expect(authenticated, isTrue);
    return response as Map<String, dynamic>;
  }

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
  test(
    'Vendor uploads video as a multipart file to the video endpoint',
    () async {
      final directory = await Directory.systemTemp.createTemp(
        'danasea-video-test-',
      );
      final file = await File.fromUri(
        directory.uri.resolve('sample.mp4'),
      ).writeAsBytes([1, 2, 3]);
      addTearDown(() async {
        await file.delete();
        await directory.delete();
      });
      const url = 'https://example.test/video.mp4';
      final session = _Session('POST', '/api/vendor/services/service/video', {
        'videoUrl': url,
      });
      expect(
        await VendorServiceRepository(
          session: session,
        ).uploadServiceVideo('service', file.path),
        url,
      );
      expect(session.requests, 1);
    },
  );

  test(
    'Vendor reads the video URL and deletes video through its own endpoint',
    () async {
      final read = _Session('GET', '/api/vendor/services/service', {
        'videoUrl': 'https://example.test/video.mp4',
      });
      expect(
        await VendorServiceRepository(session: read).getServiceVideo('service'),
        'https://example.test/video.mp4',
      );
      final delete = _Session(
        'DELETE',
        '/api/vendor/services/service/video',
        null,
      );
      await VendorServiceRepository(
        session: delete,
      ).deleteServiceVideo('service');
      expect(delete.requests, 1);
    },
  );

  test(
    'Vendor sends the selected sub-order and target for early dispatch',
    () async {
      final session = _Session(
        'POST',
        '/api/vendor/checkin/early-dispatch',
        {},
        expectedData: {'subOrderId': 'order', 'targetSlotId': 'slot'},
      );
      await VendorOrderRepository(
        session: session,
      ).earlyDispatch(subOrderId: 'order', targetSlotId: 'slot');
      expect(session.requests, 1);
    },
  );

  test('Vendor deletes the selected service', () async {
    final session = _Session(
      'DELETE',
      '/api/vendor/services/test-service',
      null,
    );
    await VendorServiceRepository(
      session: session,
    ).deleteService('test-service');
    expect(session.requests, 1);
  });

  test('Vendor removes one specific unit assignment', () async {
    final session = _Session(
      'DELETE',
      '/api/vendor/equipment/equipment/slots/slot/units/2',
      null,
    );
    await VendorEquipmentRepository(session: session).detachEquipmentFromSlot(
      equipmentId: 'equipment',
      slotId: 'slot',
      unitNumber: 2,
    );
    expect(session.requests, 1);
  });

  test(
    'Vendor reports use the selected date range for both endpoints',
    () async {
      final from = DateTime(2026, 12, 1);
      final to = DateTime(2026, 12, 26);
      const query = '?from=2026-12-01&to=2026-12-26';
      final breakdown = _Session(
        'GET',
        '/api/vendor/reports/breakdown' + query,
        {'summary': {}},
      );
      final cashflow = _Session('GET', '/api/vendor/reports/cashflow' + query, {
        'items': [],
      });
      expect(
        await VendorReportRepository(
          session: breakdown,
        ).getBreakdownReport(from, to),
        contains('summary'),
      );
      expect(
        await VendorReportRepository(
          session: cashflow,
        ).getCashflowReport(from, to),
        contains('items'),
      );
    },
  );

  test('Vendor loads saved review coaching results', () async {
    final session = _Session('GET', '/api/vendor/ai/review-coaching/history', [
      {'id': 'one', 'payloadJson': '{}'},
    ]);
    final history = await VendorAiRepository(
      session: session,
    ).getReviewCoachingHistory();
    expect(history.single['id'], 'one');
  });

  test('Vendor renames a Copilot conversation', () async {
    final session = _Session(
      'PATCH',
      '/api/vendor/ai/copilot/conversations/one',
      {},
      expectedData: {'title': 'New title'},
    );
    await VendorAiRepository(
      session: session,
    ).renameConversation('one', title: 'New title');
    expect(session.requests, 1);
  });

  test('Vendor submits a review report to the shared endpoint', () async {
    final session = _Session(
      'POST',
      '/api/reviews/one/flag',
      {'isFlagged': true},
      expectedData: {'reason': 'Test reason'},
    );
    await VendorReviewRepository(
      session: session,
    ).flagReview('one', 'Test reason');
    expect(session.requests, 1);
  });
}
