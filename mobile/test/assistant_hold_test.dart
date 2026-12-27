import 'dart:convert';
import 'package:mobile/features/auth/presentation/screens/login_register_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_hold_card.dart';
import 'package:mobile/features/profile/presentation/screens/help_screen.dart';

void main() {
  test('history decodes persisted outcomes and uses the action target', () {
    final card = {
      'facts': {'cardId': 'old'},
      'actions': [
        {
          'type': 'CONFIRM_BOOKING',
          'parameters': {'cardId': 'new'},
        },
      ],
      'confirmationOutcome': {'status': 'success'},
    };
    final restored = historyCards({
      'responsePayload': jsonEncode({
        'cards': [card],
      }),
    }).single;
    expect(confirmationTarget(restored), 'new');
    expect(restored['confirmationOutcome']['status'], 'success');
    expect(
      confirmationTarget({
        'facts': {'cardId': 'not-actionable'},
      }),
      isNull,
    );
    expect(historyCards({'responsePayload': 'bad'}), isEmpty);
  });
  test('hold deadline respects server time and never restarts', () {
    final now = DateTime.utc(2026, 12, 15);
    final hold = {'holdExpiresAt': '2026-12-15T07:05:00+07:00'};
    expect(remainingHoldSeconds(hold, now), 300);
    expect(remainingHoldSeconds(hold, now.add(const Duration(minutes: 6))), 0);
    expect(remainingHoldSeconds({}, now), isNull);
  });
  testWidgets('expired history cannot create a new order', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AssistantHoldCard(
            raw: {
              'confirmationOutcome': {
                'status': 'success',
                'bookingId': 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                'holdExpiresAt': '2000-01-01T00:00:00Z',
              },
            },
            conversationId: 'c',
            onLogin: () {},
          ),
        ),
      ),
    );
    expect(find.text('Hold expired'), findsOneWidget);
    expect(find.byType(FilledButton), findsNothing);
  });
  testWidgets('guest AI link is accessible on a narrow login screen', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(const MaterialApp(home: LoginRegisterScreen()));
    await tester.pumpAndSettle();
    final link = find.text('Try AI as a guest');
    await tester.ensureVisible(link);
    expect(link, findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('help lists and opens packaged policies', (tester) async {
    final data = await tester.runAsync(HelpScreen.loadPolicies);
    expect(data!['vi'], hasLength(7));
    await tester.pumpWidget(const MaterialApp(home: HelpScreen()));
    await tester.pumpAndSettle();
    expect(find.byType(ListTile), findsNWidgets(7));
    await tester.tap(find.text('Privacy Notice'));
    await tester.pumpAndSettle();
    expect(find.textContaining('DANASEA PRIVACY POLICY'), findsOneWidget);
  });

  testWidgets('hold card renders weather assessment and hides action button on weather_unsafe', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AssistantHoldCard(
            raw: {
              'facts': {
                'serviceName': 'SUP Mân Thái',
                'date': '2027-02-01',
                'weatherForecastTier': 'WAITING_FOR_FORECAST_BEYOND_16_DAYS',
                'weatherAssessment': {'status': 'WAITING_FOR_FORECAST'},
              },
              'actions': [
                {
                  'type': 'CONFIRM_BOOKING',
                  'parameters': {'cardId': 'card-1'},
                },
              ],
            },
            conversationId: 'c',
            onLogin: () {},
          ),
        ),
      ),
    );
    expect(find.textContaining('Forecast pending (>16 days'), findsOneWidget);
    expect(find.byType(FilledButton), findsOneWidget);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AssistantHoldCard(
            raw: {
              'facts': {
                'serviceName': 'SUP Mân Thái',
                'date': '2026-12-23',
                'weatherAssessment': {'status': 'UNSAFE', 'alertLevel': 'RED'},
              },
              'actions': [
                {
                  'type': 'CONFIRM_BOOKING',
                  'parameters': {'cardId': 'card-2'},
                },
              ],
              'confirmationOutcome': {
                'status': 'weather_unsafe',
                'message': 'Cảnh báo thời tiết mức ĐỎ',
              },
            },
            conversationId: 'c',
            onLogin: () {},
          ),
        ),
      ),
    );
    expect(find.textContaining('RED alert (unsafe)'), findsOneWidget);
    expect(find.textContaining('Cảnh báo thời tiết mức ĐỎ'), findsOneWidget);
    expect(find.byType(FilledButton), findsNothing);
  });

  testWidgets('multi-item hold card renders all items, grand total, and single confirm button', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AssistantHoldCard(
            raw: {
              'facts': {
                'cardId': 'multi-card-1',
                'itemCount': 2,
                'partyTotal': 2000000,
                'items': [
                  {
                    'serviceName': 'Chèo SUP Mân Thái',
                    'optionName': 'Ca sáng',
                    'date': '2026-12-31T09:30',
                    'participants': 4,
                    'participantsPerPackage': [4],
                    'partyTotal': 1000000,
                    'weatherAssessment': {'status': 'CAUTION', 'alertLevel': 'YELLOW'},
                  },
                  {
                    'serviceName': 'Kayak Hoàng Hôn',
                    'optionName': 'Ca chiều',
                    'date': '2026-12-31T15:00',
                    'participants': 4,
                    'participantsPerPackage': [4],
                    'partyTotal': 1000000,
                    'weatherAssessment': {'status': 'ACCEPTABLE', 'alertLevel': 'GREEN'},
                  },
                ],
              },
              'actions': [
                {
                  'type': 'CONFIRM_BOOKING',
                  'parameters': {'cardId': 'multi-card-1'},
                },
              ],
            },
            conversationId: 'c',
            onLogin: () {},
          ),
        ),
      ),
    );
    expect(find.text('Booking details (2 services)'), findsOneWidget);
    expect(find.textContaining('#1 · Chèo SUP Mân Thái'), findsOneWidget);
    expect(find.textContaining('#2 · Kayak Hoàng Hôn'), findsOneWidget);
    expect(find.textContaining('Order total: 2000000 ₫'), findsOneWidget);
    expect(find.byType(FilledButton), findsOneWidget);
  });
}
