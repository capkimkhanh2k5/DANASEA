import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_answer.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_details.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_itinerary_card.dart';

class _Repository implements AssistantRepository {
  @override
  Future<AiSavedItineraryModel> getItinerary(String id) async =>
      AiSavedItineraryModel(
        id: id,
        version: 2,
        status: 'AVAILABLE',
        lifecycle: 'ACCEPTED',
        totalPrice: 950000,
        items: const [],
      );

  @override
  Future<List<Map<String, dynamic>>> listItineraryProposals(String id) async =>
      [];

  @override
  Future<List<Map<String, dynamic>>> listItineraryRevisions(String id) async =>
      [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _host(Widget child) => MaterialApp(
  home: Scaffold(body: SingleChildScrollView(child: child)),
);

void main() {
  testWidgets('saved itinerary uses facts and opens the saved itinerary ID', (
    tester,
  ) async {
    await tester.pumpWidget(
      _host(
        AssistantItineraryCard(
          repository: _Repository(),
          card: const AssistantCardModel(
            id: 'tool-call',
            type: 'ITINERARY',
            title: '',
            subtitle: '',
            raw: {
              'facts': {
                'itineraryId': 'saved-itinerary',
                'version': 2,
                'lifecycle': 'ACCEPTED',
                'plan': {
                  'totalPrice': 950000,
                  'items': [
                    {'serviceName': 'Chèo SUP', 'weatherWarning': 'Sóng cao'},
                  ],
                },
              },
            },
          ),
        ),
      ),
    );
    expect(find.text('Chèo SUP'), findsOneWidget);
    expect(find.text('Sóng cao'), findsOneWidget);
    await tester.tap(find.text('View details'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<AssistantDetails>(find.byType(AssistantDetails)).id,
      'saved-itinerary',
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'history shows revisions and does not duplicate the restored proposal',
    (tester) async {
      await tester.pumpWidget(
        _host(
          AssistantItineraryCard(
            repository: _Repository(),
            card: const AssistantCardModel(
              id: 'tool-call',
              type: 'ITINERARY_HISTORY',
              title: '',
              subtitle: '',
              raw: {
                'facts': {
                  'itineraryId': 'saved-itinerary',
                  'revisions': [
                    {'version': 2, 'lifecycle': 'ACCEPTED'},
                  ],
                  'restoredProposal': {
                    'id': 'p',
                    'state': 'PENDING',
                    'baseVersion': 2,
                  },
                  'proposals': [
                    {'id': 'p', 'state': 'PENDING', 'baseVersion': 2},
                  ],
                },
              },
            ),
          ),
        ),
      );
      expect(find.text('Version history'), findsOneWidget);
      expect(find.text('Adjustment proposals'), findsOneWidget);
      expect(find.text('Pending approval'), findsOneWidget);
      expect(find.textContaining('v2'), findsNWidgets(2));
    },
  );

  testWidgets('answer preserves numbered steps and separates paragraphs', (
    tester,
  ) async {
    await tester.pumpWidget(
      _host(
        const AssistantAnswer(
          text:
              '## Gợi ý\n\nLịch của bạn\ncó hai hoạt động.\n\n1. **Mô tô nước**\n2. Chèo SUP',
        ),
      ),
    );
    expect(find.text('Gợi ý', findRichText: true), findsOneWidget);
    expect(
      find.text('Lịch của bạn có hai hoạt động.', findRichText: true),
      findsOneWidget,
    );
    expect(find.text('1.'), findsOneWidget);
    expect(find.text('2.'), findsOneWidget);
  });
}
