import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_insights.dart';

class _Repository implements AssistantRepository {
  final votes = <(String, String, String)>[];
  @override
  Future<Map<String, dynamic>> discoverServices({
    required String query,
    String mode = 'SEARCH',
    int? partySize,
    num? totalBudget,
    bool weatherSafeOnly = false,
    double? latitude,
    double? longitude,
    double? radiusKm,
    int? limit,
  }) async {
    expect(mode, 'RECOMMENDATION');
    return {
      'recommendationId': 'rec',
      'candidates': [
        for (final id in ['a', 'b'])
          {
            'service': {'id': id, 'name': 'Tour $id'},
          },
      ],
    };
  }

  @override
  Future<Map<String, dynamic>> submitRecommendationFeedback({
    required String recommendationId,
    required String serviceId,
    required String signal,
    String? idempotencyKey,
  }) async {
    votes.add((recommendationId, serviceId, signal));
    return {'signal': signal};
  }

  @override
  Future<Map<String, dynamic>> getAssistantConversation(
    String conversationId,
  ) async => {
    'title': 'Details $conversationId',
    'startedAt': '2026-12-26T12:00:00',
    'pinned': true,
  };
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _host(Widget child) => MaterialApp(
  locale: const Locale('vi'),
  supportedLocales: const [Locale('vi')],
  localizationsDelegates: GlobalMaterialLocalizations.delegates,
  home: Scaffold(body: child),
);

void main() {
  testWidgets('save uses original preview and alternative identifiers', (
    tester,
  ) async {
    final saved = <(String, String)>[];
    await tester.pumpWidget(
      _host(
        ItineraryChoices(
          preview: {
            'id': 'p',
            'alternatives': [
              {
                'id': 'empty',
                'plan': {'items': []},
              },
              for (final key in ['a', 'c'])
                {
                  'id': key,
                  'plan': {
                    'items': [
                      {
                        'serviceName': 'Tour $key',
                        'start': '2026-12-27T09:00:00',
                      },
                    ],
                    'totalPrice': 500000,
                  },
                },
            ],
          },
          onSave: (p, a) => saved.add((p, a)),
          onCancel: () {},
        ),
      ),
    );
    expect(saved, isEmpty);
    expect(find.byType(FilledButton), findsNWidgets(2));
    await tester.tap(find.byType(FilledButton).last);
    expect(saved, [('p', 'c')]);
  });

  testWidgets('empty plans cannot be saved', (tester) async {
    await tester.pumpWidget(
      _host(
        ItineraryChoices(
          preview: const {'id': 'p', 'alternatives': []},
          onSave: (_, _) => fail('invalid save'),
          onCancel: () {},
        ),
      ),
    );
    expect(find.byType(FilledButton), findsNothing);
  });
  testWidgets('weather without coverage never displays favorable conditions', (
    tester,
  ) async {
    await tester.pumpWidget(
      _host(
        const WeatherAssessment(
          data: {
            'assessment': {
              'status': 'WAITING_FOR_FORECAST',
              'acceptable': true,
            },
          },
        ),
      ),
    );
    expect(find.text('Chưa có dự báo cho khung giờ này.'), findsOneWidget);
    expect(find.text('Điều kiện phù hợp'), findsNothing);
  });
  testWidgets(
    'feedback belongs to the returned recommendation and chosen service',
    (tester) async {
      final repo = _Repository();
      await tester.pumpWidget(_host(RecommendationSheet(repository: repo)));
      await tester.enterText(find.byType(TextField), 'Tour');
      await tester.tap(find.byIcon(Icons.search));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.thumb_down_outlined).last);
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.thumb_up_outlined).first);
      await tester.pumpAndSettle();
      expect(repo.votes, [('rec', 'b', 'NEGATIVE'), ('rec', 'a', 'POSITIVE')]);
    },
  );
  testWidgets('conversation uses fresh title and pinned state', (tester) async {
    await tester.pumpWidget(
      _host(
        Builder(
          builder: (context) => TextButton(
            onPressed: () =>
                showConversationInfo(context, _Repository(), 'abc', 'old'),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('Details abc'), findsOneWidget);
    expect(find.text('Đã ghim'), findsOneWidget);
  });
}
