import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/widgets/knowledge_sources.dart';

void main() {
  testWidgets(
    'shows valid source metadata once and skips malformed references',
    (tester) async {
      const hit = {
        'docId': 'customer-weather',
        'sectionId': 'assessment-colours',
        'sectionTitle': 'Assessment colours',
        'locale': 'en',
      };
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: KnowledgeSources(
              results: [
                hit,
                hit,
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

      expect(find.text('Sources'), findsOneWidget);
      expect(find.text('Assessment colours · EN'), findsOneWidget);
      expect(find.text('Invalid source · EN'), findsNothing);
    },
  );
}
