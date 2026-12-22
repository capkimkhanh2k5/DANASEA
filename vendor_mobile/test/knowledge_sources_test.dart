import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/widgets/knowledge_sources.dart';

void main() {
  testWidgets(
    'collapses sources by default, groups by document without duplicating SOP prefix, and skips malformed references',
    (tester) async {
      const hit1 = {
        'docId': 'vendor-departures-incidents',
        'sectionId': 'interruptions',
        'title': 'SOP Vendor · Xử lý gián đoạn khởi hành',
        'sectionTitle': 'Ngừng khởi hành',
        'canonicalUrl': '/vendor/sop/departures-incidents#interruptions',
        'locale': 'vi',
      };
      const hit2 = {
        'docId': 'vendor-departures-incidents',
        'sectionId': 'before-opening',
        'title': 'SOP Vendor · Xử lý gián đoạn khởi hành',
        'sectionTitle': 'Trước khi mở lịch',
        'canonicalUrl': '/vendor/sop/departures-incidents#before-opening',
        'locale': 'vi',
      };
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: KnowledgeSources(
              results: [
                hit1,
                hit1,
                hit2,
                {
                  'docId': '../admin',
                  'sectionId': 'valid-section',
                  'sectionTitle': 'Invalid source',
                  'locale': 'en',
                },
              ],
            ),
          ),
        ),
      );

      expect(find.text('Sources (1)'), findsOneWidget);
      expect(find.text('SOP Vendor · Xử lý gián đoạn khởi hành'), findsNothing);
      expect(find.text('Invalid source'), findsNothing);

      await tester.tap(find.text('Sources (1)'));
      await tester.pumpAndSettle();

      expect(find.text('SOP Vendor · Xử lý gián đoạn khởi hành'), findsOneWidget);
    },
  );
}
