import 'dart:async';
import 'package:flutter/material.dart';
import 'package:vendor_mobile/features/vouchers/presentation/screens/voucher_management_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/data/vendor_store.dart';

class _Session extends Fake implements AuthSession {
  final calls = <String>[];
  final responses = <Object>[];

  @override
  Future<dynamic> requestJson(
    String path, {
    String method = 'GET',
    dynamic data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async {
    calls.add(path);
    final value = responses.removeAt(0);
    if (value is Exception) throw value;
    return value;
  }

  @override
  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? data,
    Map<String, String>? headers,
    bool retry = true,
    bool authenticated = true,
  }) async => (await requestJson(path)) as Map<String, dynamic>;
}

Map<String, dynamic> page(int index, int pages, List<dynamic> rows) => {
  'number': index,
  'totalPages': pages,
  'content': rows,
};
Map<String, dynamic> voucher(String id, int count) => {
  'id': id,
  'code': 'CODE$id',
  'usedCount': count,
  'isActive': true,
};

void main() {
  final db = VendorStore.instance;
  setUp(db.resetStore);
  test('late service responses cannot overwrite the new shop after reset', () async {
    final pending = Completer<dynamic>();
    final old = _Session()..responses.add(pending.future);
    final next = _Session()..responses.add([{'id': 'store-b'}]);
    final loading = VendorServiceRepository(session: old).getServices();
    await Future<void>.delayed(Duration.zero);
    db.resetStore();
    await VendorServiceRepository(session: next).getServices();
    final check = expectLater(loading, throwsA(isA<AuthFailure>()));
    pending.complete([{'id': 'store-a'}]);
    await check;
    expect(db.services.single.id, 'store-b');
    expect(db.staleSources, isEmpty);
  });

  test('chat uses the master code when no suborder is linked', () async {
    final session = _Session()..responses.add([
      {'id':'message-thread','masterOrderId':'00010000-0000-0000-0000-000000000001',
        'masterOrderCode':'ORD-00010001','updatedAt':'2026-12-26T10:00:00Z'},
      {'id':'no-order','updatedAt':'2026-12-26T11:00:00Z'},
    ]);
    final result = await VendorChatRepository(session:session).getConversations();
    expect(result.first.orderLabel, 'ORD-00010001');
    expect(result.last.orderLabel, isNull);
  });

  test('chat loads the newest message beyond the first 50 and preserves sequence order', () async {
    Map<String, dynamic> message(int sequence) => {
      'id': 'm$sequence', 'sequence': sequence, 'conversationId': 'thread',
      'senderId': 'customer', 'content': 'Message $sequence',
      'createdAt': '2026-12-26T10:00:00Z',
    };
    final session = _Session()..responses.addAll([
      List.generate(50, (i) => message(i + 1)),
      [message(51)],
    ]);
    addTearDown(() => VendorStore.instance.messages.remove('thread'));
    final messages = await VendorChatRepository(session: session).getMessages('thread');
    expect(session.calls, [
      '/api/conversations/thread/messages?size=50',
      '/api/conversations/thread/messages?size=50&afterSequence=50',
    ]);
    expect(messages.map((m) => m.id), List.generate(51, (i) => 'm${i + 1}'));
    expect(VendorStore.instance.messages['thread']?.last.content, 'Message 51');
  });

  test('message ownership uses the authenticated user rather than the shop id', () {
    final message=VendorChatRepository.parseMessage('thread',{
      'id':'one','conversationId':'thread','senderId':'OWNER','content':'Hi',
      'createdAt':'2026-12-26T10:00:00Z',
    });
    expect(message.isFromVendor(accountId:'owner'),isTrue);
    expect(message.isFromVendor(ownerId:'owner'),isTrue);
    expect(message.isFromVendor(accountId:'other',ownerId:'owner'),isFalse);
    expect(message.isFromVendor(),isFalse);
  });

  test('Copilot distinguishes failure from zero refund rows', () async {
    final s = _Session()
      ..responses.addAll([
        {},
        [
          {'id': 'r'},
        ],
        [],
      ]);
    final repo = VendorAiRepository(session: s);
    await expectLater(
      repo.getCopilotRefunds(limit: 100),
      throwsA(isA<AuthFailure>()),
    );
    await expectLater(
      repo.getCopilotRefunds(limit: 100),
      throwsA(isA<AuthFailure>()),
    );
    expect(await repo.getCopilotRefunds(limit: 100), isEmpty);
    expect(s.calls.toSet(), {'/api/vendor/ai/copilot/refunds?limit=100'});
  });
  test(
    'Detail errors cannot be mistaken for cached or missing service',
    () async {
      final s = _Session()
        ..responses.addAll([
          AuthFailure('offline'),
          AuthFailure('missing', 404),
        ]);
      db.services.add(VendorServiceRepository.parseService({'id': 's'}));
      final repo = VendorServiceRepository(session: s);
      await expectLater(repo.getServiceById('s'), throwsA(isA<AuthFailure>()));
      expect(await repo.getServiceById('s'), isNull);
    },
  );
  test('Filtered booking page leaves merged orders untouched', () async {
    final s = _Session()
      ..responses.addAll([
        [
          {'itemId': 'b'},
        ],
        AuthFailure('offline'),
      ]);
    db.subOrders.add(VendorOrderRepository.parseSubOrder({'id': 's'}));
    final repo = VendorOrderRepository(session: s);
    expect((await repo.getBookings()).single.id, 'b');
    await expectLater(repo.getBookings(), throwsA(isA<AuthFailure>()));
    expect(db.subOrders.single.id, 's');
  });
  tearDown(db.resetStore);
  testWidgets(
    'Voucher screen retains usage, edit and creation without order history',
    (tester) async {
      final session = _Session()
        ..responses.add(
          page(0, 1, [
            {...voucher('A', 4), 'maxUses': 12, 'discountValue': 10},
          ]),
        );
      await tester.pumpWidget(
        MaterialApp(
          home: VoucherManagementScreen(
            repository: VendorVoucherRepository(session: session),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('CODEA'), findsOneWidget);
      expect(find.text('Đã dùng: 4/12'), findsOneWidget);
      expect(find.text('Chỉnh sửa'), findsOneWidget);
      expect(find.text('Lịch sử áp dụng theo mã đơn tổng'), findsNothing);
      expect(find.textContaining('Chưa có lịch sử theo đơn'), findsNothing);
      await tester.tap(find.byType(Tab).last);
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsWidgets);
      expect(session.calls, ['/api/vendor/discount-codes?page=0&size=30']);
    },
  );
  test(
    'Vendor voucher usage loads every page once and deduplicates by ID',
    () async {
      final s = _Session()
        ..responses.addAll([
          page(0, 2, [voucher('a', 3)]),
          page(1, 2, [voucher('a', 4), voucher('b', 9)]),
        ]);
      final rows = await VendorVoucherRepository(session: s).getVouchers();
      expect(rows.map((v) => v.usedCount), [4, 9]);
      expect(s.calls, [
        '/api/vendor/discount-codes?page=0&size=30',
        '/api/vendor/discount-codes?page=1&size=30',
      ]);
      expect(db.vouchers.map((v) => v.usedCount), [4, 9]);
    },
  );
  test(
    'Failed second page and malformed response never replace cache. Empty success clears it',
    () async {
      final s = _Session()
        ..responses.addAll([
          page(0, 1, [voucher('a', 3)]),
          page(0, 2, [voucher('b', 4)]),
          AuthFailure('offline'),
          {},
          page(0, 0, []),
        ]);
      final repo = VendorVoucherRepository(session: s);
      await repo.getVouchers();
      for (int i = 0; i < 2; i++) {
        await expectLater(repo.getVouchers(), throwsA(isA<AuthFailure>()));
        expect(db.vouchers.single.id, 'a');
        expect(db.staleSources, contains('Mã giảm giá'));
      }
      await repo.getVouchers();
      expect(db.vouchers, isEmpty);
      expect(db.staleSources, isEmpty);
    },
  );
  test(
    'Partial order refresh does not replace linked orders with orphan items',
    () async {
      final s = _Session()
        ..responses.addAll([
          AuthFailure('offline'),
          [
            {'itemId': 'b'},
          ],
          [],
          [],
        ]);
      final repo = VendorOrderRepository(session: s);
      db.subOrders.add(
        VendorOrderRepository.parseSubOrder({
          'id': 'old',
          'masterOrderId': 'm',
        }),
      );
      expect((await repo.getSubOrders()).single.id, 'old');
      expect(db.staleSources, contains('Đơn hàng'));
      expect(await repo.getSubOrders(), isEmpty);
      expect(db.staleSources, isEmpty);
    },
  );
  test('Unlinked booking ID cannot be used as a sub-order ID', () {
    final rows = VendorOrderRepository.mergeVendorOrders(
      [
        {'id': 's', 'bookingItemId': 'b', 'masterOrderId': 'm'},
      ],
      [
        {'itemId': 'b'},
        {'itemId': 'unlinked'},
      ],
    );
    expect(rows.map((r) => r.hasSubOrder), [true, false]);
  });
  test(
    'Vendor refund list stops at the API limit without repeating the request',
    () async {
      final s = _Session()
        ..responses.add(
          List.generate(
            100,
            (i) => {
              'id': 'r$i',
              'subOrderId': 's$i',
              'amount': 500,
              'status': 'PENDING',
              'reason': 'WEATHER',
            },
          ),
        );
      final rows = await VendorRefundRepository(session: s).getRefunds();
      expect(rows.length, VendorRefundRepository.historyLimit);
      expect(rows.last.subOrderId, 's99');
      expect(s.calls, ['/api/vendor/ai/copilot/refunds?limit=100']);
    },
  );
  test(
    'Service list failure marks previous data stale until empty success',
    () async {
      final s = _Session()
        ..responses.addAll([
          [
            {'id': 's'},
          ],
          AuthFailure('offline'),
          [],
        ]);
      final repo = VendorServiceRepository(session: s);
      await repo.getServices();
      expect((await repo.getServices()).single.id, 's');
      expect(db.staleSources, contains('Dịch vụ'));
      expect(await repo.getServices(), isEmpty);
      expect(db.staleSources, isEmpty);
    },
  );
  test(
    'Schedule defaults only on 404 and propagates transport and malformed list failures',
    () async {
      final s = _Session()
        ..responses.addAll([
          AuthFailure('not found', 404),
          AuthFailure('offline'),
          {},
          AuthFailure('offline'),
        ]);
      final repo = VendorSlotRepository(session: s);
      expect(await repo.getOperatingSchedule('s'), isNull);
      await expectLater(
        repo.getOperatingSchedule('s'),
        throwsA(isA<AuthFailure>()),
      );
      await expectLater(
        repo.listScheduleExceptions('s'),
        throwsA(isA<AuthFailure>()),
      );
      await expectLater(
        repo.getSlotsForService('s', DateTime(2026)),
        throwsA(isA<AuthFailure>()),
      );
    },
  );
}
