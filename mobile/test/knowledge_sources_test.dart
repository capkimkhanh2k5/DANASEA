import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/widgets/knowledge_sources.dart';

void main() {
  testWidgets(
    'collapses sources by default, groups by document, and skips malformed references',
    (tester) async {
      const hit1 = {
        'docId': 'customer-weather',
        'sectionId': 'assessment-colours',
        'title': 'Weather safety policy',
        'sectionTitle': 'Assessment colours',
        'canonicalUrl': '/policy/weather#assessment-colours',
        'locale': 'en',
      };
      const hit2 = {
        'docId': 'customer-weather',
        'sectionId': 'reschedule-rules',
        'title': 'Weather safety policy',
        'sectionTitle': 'Reschedule rules',
        'canonicalUrl': '/policy/weather#reschedule-rules',
        'locale': 'en',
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
      expect(find.text('Policy · Weather safety policy'), findsNothing);
      expect(find.text('Invalid source'), findsNothing);

      await tester.tap(find.text('Sources (1)'));
      await tester.pumpAndSettle();

      expect(find.text('Policy · Weather safety policy'), findsOneWidget);
    },
  );
}
