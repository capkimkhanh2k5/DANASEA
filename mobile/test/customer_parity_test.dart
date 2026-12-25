import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/core/data/catalog_repository.dart';
import 'package:mobile/core/data/partner_application_repository.dart';
import 'package:mobile/core/models/danasea_models.dart';
import 'package:mobile/features/cart/data/cart_manager.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_hold_card.dart';
import 'package:mobile/features/experience_detail/presentation/screens/slot_selection.dart';
import 'package:mobile/features/profile/presentation/screens/partner_application_screen.dart';
import 'package:mobile/features/home/presentation/widgets/flash_sale_rating.dart';

class FakePartner extends PartnerApplicationRepository {
  bool? resubmitted;
  @override
  Future<Map<String, dynamic>?> current() async => {
    'status': 'REJECTED',
    'rejectionReason': 'Check tax ID',
    'businessName': 'Ocean',
    'taxCode': '100',
    'address': 'Da Nang',
    'bankName': 'Bank',
    'bankAccountNumber': '01234',
    'bankAccountHolder': 'Ocean',
  };
  @override
  Future<Map<String, dynamic>> submit(
    Map<String, String> data, {
    required bool resubmit,
  }) async {
    resubmitted = resubmit;
    return {...data, 'status': 'PENDING'};
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  ServiceSlotModel slot(String option, int capacity, {String time = '08:00'}) =>
      ServiceSlotModel(
        id: option,
        optionId: option,
        serviceId: 'service',
        date: DateTime(2027),
        startTime: time,
        endTime: '10:00',
        capacity: capacity,
      );
  test('same hour preserves option and sold out days have no selection', () {
    final previous = slot('a', 5);
    final other = slot('b', 3);
    final next = slot('a', 2);
    expect(selectAvailableSlot([other, next], previous), same(next));
    expect(selectAvailableSlot([other], previous), isNull);
    expect(selectAvailableSlot([slot('a', 0)], null), isNull);
  });
  test(
    'slot capacity is shared across cart promotions, except current edit',
    () {
      final cart = CartManager.instance;
      cart.clear();
      addTearDown(cart.clear);
      final service = CatalogRepository.serviceFromJson({
        'id': 'service',
        'name': 'SUP',
        'price': 200,
      });
      const s = CatalogSlot(
        id: 'slot',
        optionId: 'a',
        date: '2027-01-01',
        startTime: '08:00',
        endTime: '10:00',
        availableCapacity: 5,
        bookable: true,
      );
      expect(cart.addItem(service: service, slot: s, quantity: 3), isTrue);
      expect(cart.remainingFor('service', 'slot', 5), 2);
      expect(
        cart.addItem(
          service: service,
          slot: s,
          quantity: 3,
          flashSaleId: 'sale',
        ),
        isFalse,
      );
      expect(
        cart.addItem(
          service: service,
          slot: s,
          quantity: 2,
          flashSaleId: 'sale',
        ),
        isTrue,
      );
      expect(
        cart.remainingFor('service', 'slot', 5, editingId: cart.items.first.id),
        3,
      );
      expect(cart.addItem(service: service, slot: s, quantity: 1), isFalse);
    },
  );
  test(
    'guest chat restores only the matching conversation and clears on reset',
    () async {
      FlutterSecureStorage.setMockInitialValues({});
      final repo = AssistantRepository.instance;
      await repo.saveGuestHistory('c', [
        AiMessageModel(
          id: 'm',
          role: AiRole.assistant,
          content: 'Hello',
          createdAt: DateTime(2027),
          cards: const [
            AssistantCardModel(
              id: 'x',
              type: 'REVIEW',
              title: 'Review',
              subtitle: '',
              raw: {'id': 'x', 'type': 'REVIEW'},
            ),
          ],
        ),
      ]);
      expect(await repo.guestHistory('other'), isEmpty);
      final restored = (await repo.guestHistory('c')).single;
      expect(restored.content, 'Hello');
      expect(restored.cards.single.id, 'x');
      await repo.clearGuestHistory();
      expect(await repo.guestHistory('c'), isEmpty);
    },
  );
  test(
    'guest session token matches only its bound conversation and clears on reset',
    () async {
      FlutterSecureStorage.setMockInitialValues({});
      final repo = AssistantRepository.instance;
      await repo.saveGuestToken('conv-1', 'secret-token-1');
      expect(await repo.guestTokenFor('conv-1'), 'secret-token-1');
      expect(await repo.guestTokenFor('conv-2'), isNull);
      await repo.clearGuestHistory();
      expect(await repo.guestTokenFor('conv-1'), isNull);
    },
  );
  for (final status in ['CONFIRMED', 'CANCELLED', 'REJECTED']) {
    testWidgets('AI disables checkout for $status before the deadline', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AssistantHoldCard(
              conversationId: 'c',
              onLogin: () {},
              raw: {
                'confirmationOutcome': {
                  'status': 'success',
                  'bookingStatus': status,
                  'bookingId': 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                  'holdExpiresAt': DateTime.now()
                      .add(const Duration(minutes: 4))
                      .toIso8601String(),
                },
              },
            ),
          ),
        ),
      );
      expect(find.byType(FilledButton), findsNothing);
      expect(
        find.text(
          status == 'CONFIRMED'
              ? 'Payment confirmed'
              : 'Hold cancelled or expired',
        ),
        findsOneWidget,
      );
    });
  }
  testWidgets('rejected application can resubmit and locks while pending', (
    tester,
  ) async {
    final repo = FakePartner();
    await tester.pumpWidget(
      MaterialApp(home: PartnerApplicationScreen(repository: repo)),
    );
    await tester.pumpAndSettle();
    expect(find.text('Check tax ID'), findsOneWidget);
    final button = find.text('Resubmit');
    await tester.ensureVisible(button);
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(repo.resubmitted, isTrue);
    expect(find.byType(FilledButton), findsNothing);
    expect(
      tester
          .widgetList<TextField>(find.byType(TextField))
          .every((e) => e.readOnly),
      isTrue,
    );
  });
  testWidgets('rating uses the catalog value and actual review count', (
    tester,
  ) async {
    final cache = SaleRatings()
      ..seed([
        CatalogRepository.serviceFromJson({
          'id': 's',
          'name': 'SUP',
          'price': 200,
          'averageRating': 4.6,
          'reviewCount': 12,
        }),
      ]);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: FlashSaleRating(serviceId: 's', ratings: cache),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('4.6 (12)'), findsOneWidget);
  });
  test('history decoder filters out TOOL and intermediate tool-call ASSISTANT rows', () {
    final repo = AssistantRepository.instance;
    final decoded = repo.decodeHistoryMessages([
      {'id': 'u1', 'role': 'USER', 'content': 'Gợi ý hoạt động'},
      {
        'id': 'a-call',
        'role': 'ASSISTANT',
        'content': null,
        'toolCalls': '[{"id":"call_1","name":"ai_smart_search"}]',
      },
      {'id': 't1', 'role': 'TOOL', 'content': '{"status":"AVAILABLE"}'},
      {'id': 'a-empty', 'role': 'ASSISTANT', 'content': '   '},
      {
        'id': 'a-card',
        'role': 'ASSISTANT',
        'content': '',
        'responsePayload': '{"cards":[{"id":"c1","type":"SERVICE_LIST"}]}',
      },
      {'id': 'a-ok', 'role': 'ASSISTANT', 'content': 'Đây là danh sách dịch vụ.'},
      {'id': 'a-arr-str', 'role': 'ASSISTANT', 'content': 'Tin nhắn hợp lệ 1', 'toolCalls': '[]'},
      {'id': 'a-arr-raw', 'role': 'ASSISTANT', 'content': 'Tin nhắn hợp lệ 2', 'toolCalls': []},
      {'id': 'a-empty-cards', 'role': 'ASSISTANT', 'content': ' ', 'responsePayload': '{"cards":[]}'},
      {'id': 'sys-row', 'role': 'SYSTEM', 'content': 'internal'},
    ]);
    expect(decoded.map((m) => m.id).toList(), ['u1', 'a-card', 'a-ok', 'a-arr-str', 'a-arr-raw']);
  });
}
