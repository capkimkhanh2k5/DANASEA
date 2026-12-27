import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/auth/auth_session.dart';
import '../../../core/data/booking_repository.dart';
import '../../../core/data/order_repository.dart';
import '../../../core/models/danasea_models.dart';
import '../../cart/data/cart_item.dart';

typedef CartHold = ({String id, DateTime deadline});

/// Only store identifiers. Always check the current status and deadline online.
class CheckoutHolds {
  CheckoutHolds(this.repository, this.customer);
  final BookingRepository repository;
  final String customer;
  String get _key => 'checkout.holds.v1.$customer';
  static final _running = <String, Future<BookingHold>>{};

  static String selection(List<CartItemData> items) {
    final rows = items.expand(_lineRows).toList()..sort();
    return jsonEncode(rows);
  }

  static Iterable<String> _lineRows(CartItemData item) {
    final option = item.optionId;
    if (option == null || option.isEmpty) {
      throw AuthFailure(
        'Vui lòng chọn lại gói dịch vụ và khung giờ trong giỏ hàng.',
      );
    }
    return BookingRepository.holdRows(
      slotId: item.slot.id,
      optionId: option,
      units: item.units,
      guests: item.quantity,
      perPackage: item.slot.perPackage,
      allowSplit: item.allowSplit,
      flashSaleId: item.flashSaleId,
    ).map(jsonEncode);
  }

  // A cart lookup must never reserve inventory or extend an existing hold.
  Future<Map<String, CartHold>> cartHolds(List<CartItemData> items) async {
    final deadlines = <String, CartHold>{};
    if (customer.isEmpty || items.isEmpty) return deadlines;
    final prefs = await SharedPreferences.getInstance();
    final entries = jsonDecode(prefs.getString(_key) ?? '{}') as Map;
    final now = DateTime.now().millisecondsSinceEpoch;
    final lines = <String, List<String>>{};
    for (final item in items) {
      if (item.pendingOrders.isNotEmpty || item.optionId?.isNotEmpty != true) {
        continue;
      }
      // Each line can contribute several rows for a private package.
      lines[item.id] = _lineRows(item).toList();
    }
    if (lines.isEmpty) return deadlines;

    final candidates = <({String id, List<String> lines, int until})>[];
    for (final entry in entries.entries) {
      final id = entry.value['id'];
      final until = entry.value['until'];
      if (id is! String ||
          until is! int ||
          until <= now ||
          prefs.containsKey('$_key.order.$id')) {
        continue;
      }
      var rows = (jsonDecode(entry.key) as List).cast<String>();
      final matched = <String>[];
      for (final line in lines.entries) {
        final rest = List.of(rows);
        if (line.value.every(rest.remove)) {
          matched.add(line.key);
          rows = rest;
        }
      }
      // Checkout can only resume a complete selection, including all packages.
      if (matched.isNotEmpty && rows.isEmpty) {
        candidates.add((id: id, lines: matched, until: until));
      }
    }

    // Prefer the latest verified reservation when the same line was rebooked.
    candidates.sort((a, b) => b.until.compareTo(a.until));
    for (final candidate in candidates) {
      if (candidate.lines.any(deadlines.containsKey)) continue;
      try {
        final booking = await repository.detail(candidate.id);
        final end = booking.expiresAt;
        if (booking.id != candidate.id ||
            booking.status != 'HOLD' ||
            end == null ||
            !end.isAfter(DateTime.now()) ||
            prefs.containsKey('$_key.order.${candidate.id}')) {
          continue;
        }
        for (final line in candidate.lines) {
          deadlines[line] = (id: booking.id, deadline: end);
        }
      } catch (_) {
        // A failed lookup for one booking should not hide other active holds.
        continue;
      }
    }
    return deadlines;
  }

  Future<BookingHold> open(
    List<CartItemData> items,
    String requestKey, {
    bool resumePending = false,
  }) {
    final signature = selection(items);
    final rows = (jsonDecode(signature) as List)
        .map((row) => jsonDecode(row) as Map<String, dynamic>)
        .toList();
    final key = '$_key/$signature';
    return _running.putIfAbsent(
      key,
      () => _open(rows, signature, requestKey, resumePending).whenComplete(() {
        _running.remove(key);
      }),
    );
  }

  Future<BookingHold> _open(
    List<Map<String, dynamic>> rows,
    String signature,
    String requestKey,
    bool resumePending,
  ) async {
    final prefs = await SharedPreferences.getInstance();
    Map<String, dynamic> read() => jsonDecode(prefs.getString(_key) ?? '{}');
    final previous = read()[signature];
    if (previous != null &&
        (previous['until'] > DateTime.now().millisecondsSinceEpoch ||
            (resumePending &&
                previous['id'] != null &&
                prefs.containsKey('$_key.order.${previous['id']}')))) {
      if (previous['uncertain'] == true) {
        throw AuthFailure(
          'Chưa thể xác minh giữ chỗ. Vui lòng thử lại sau.',
          409,
        );
      }
      final booking = await repository.detail(previous['id']);
      if ((booking.status == 'HOLD' &&
              booking.expiresAt?.isAfter(DateTime.now()) == true) ||
          (resumePending && booking.status == 'PENDING_PAYMENT')) {
        if (booking.expiresAt == null ||
            !booking.expiresAt!.isAfter(DateTime.now())) {
          throw AuthFailure('Thời gian giữ chỗ đã hết. Vui lòng đặt lại.', 409);
        }
        return BookingHold(
          id: booking.id,
          items: booking.items,
          status: booking.status,
          totalAmount: booking.totalAmount,
          expiresAt: booking.expiresAt,
        );
      }
      if (booking.status == 'PENDING_PAYMENT') {
        throw AuthFailure(
          'Bạn đã tạo đơn. Vui lòng tiếp tục thanh toán trong Đơn hàng của tôi.',
          409,
        );
      }
      if (!['CANCELLED', 'EXPIRED', 'HOLD'].contains(booking.status) &&
          previous['until'] > DateTime.now().millisecondsSinceEpoch) {
        throw AuthFailure(
          'Vui lòng kiểm tra Đơn hàng của tôi trước khi đặt lại.',
          409,
        );
      }
    }
    final BookingHold hold;
    try {
      hold = await repository.holdItems(rows, idempotencyKey: requestKey);
    } catch (error) {
      if (error is! SlotSafetyFailure &&
          (error is! AuthFailure || error.status == 0 || error.status >= 500)) {
        // A lost POST response is not permission to reserve inventory again.
        final pending = read();
        pending[signature] = {
          'uncertain': true,
          'until': DateTime.now()
              .add(const Duration(minutes: 5))
              .millisecondsSinceEpoch,
        };
        await prefs.setString(_key, jsonEncode(pending));
      }
      rethrow;
    }
    if (hold.status != 'HOLD' || hold.expiresAt == null || hold.expired) {
      throw AuthFailure('Lượt đặt không còn ở trạng thái giữ chỗ.', 409);
    }
    final entries = read()
      ..removeWhere(
        (_, v) => v['until'] <= DateTime.now().millisecondsSinceEpoch,
      );
    entries[signature] = {
      'id': hold.id,
      'until': hold.expiresAt!.millisecondsSinceEpoch,
    };
    await prefs.setString(_key, jsonEncode(entries));
    return hold;
  }

  // Private packages may be split into several rows by guest count.
  // Match the totals per slot, date, start time and unit price independently.
  static bool matches(List<CartItemData> items, BookingHold hold) {
    if (hold.totalAmount != items.fold<int>(0, (sum, i) => sum + i.subtotal)) {
      return false;
    }
    if (hold.items.isEmpty) return true;
    final quantities = <(String, String, String, String, num), int>{};
    String time(String value) =>
        value.length >= 5 ? value.substring(0, 5) : value;
    for (final item in items) {
      final slot = item.slot;
      final key = (
        item.service.id,
        slot.id,
        slot.date.toIso8601String().split('T').first,
        time(slot.startTime),
        item.effectiveUnitPrice,
      );
      quantities[key] = (quantities[key] ?? 0) + item.units;
    }
    for (final row in hold.items) {
      final key = (
        row.serviceId,
        row.slotId ?? '',
        row.date,
        time(row.time),
        row.price,
      );
      quantities[key] = (quantities[key] ?? 0) - row.quantity;
    }
    return quantities.values.every((n) => n == 0);
  }

  // Enter checkout with inventory only. Never submit an order on navigation.
  Future<({BookingHold hold, MasterOrderModel? order})> enter({
    required List<CartItemData> items,
    required OrderRepository orders,
    required String requestKey,
  }) async {
    final hold = await open(items, 'hold_$requestKey', resumePending: true);
    final prefs = await SharedPreferences.getInstance();
    final index = '$_key.order.${hold.id}';
    final existing = prefs.getString(index);
    if (existing != null) {
      return (hold: hold, order: _check(await orders.detail(existing), hold));
    }
    if (hold.status == 'PENDING_PAYMENT') {
      for (int page = 0; ; page++) {
        final result = await orders.list(page: page);
        for (final order in result.content) {
          if (order.bookingId == hold.id) {
            final verified = _check(order, hold);
            await prefs.setString(index, order.id);
            return (hold: hold, order: verified);
          }
        }
        if (page + 1 >= result.totalPages) break;
      }
      throw AuthFailure(
        'Bạn đã tạo đơn. Vui lòng tiếp tục thanh toán trong Đơn hàng của tôi.',
        409,
      );
    }
    if (!matches(items, hold)) {
      throw AuthFailure(
        'Giá hoặc lịch đã thay đổi. Vui lòng chọn lại dịch vụ.',
        409,
      );
    }
    return (hold: hold, order: null);
  }

  static final _submissions = <String, Future<MasterOrderModel>>{};

  Future<MasterOrderModel> submit({
    required BookingHold hold,
    required List<CartItemData> items,
    required OrderRepository orders,
    required ({String name, String phone, String email}) contact,
    required String code,
  }) {
    final index = '$_key.order.${hold.id}';
    return _submissions.putIfAbsent(index, () async {
      try {
        final prefs = await SharedPreferences.getInstance();
        final existing = prefs.getString(index);
        if (existing != null) {
          return _check(await orders.detail(existing), hold);
        }
        if (hold.status != 'HOLD' ||
            hold.id.isEmpty ||
            hold.expiresAt == null ||
            hold.expired) {
          throw AuthFailure('Thời gian giữ chỗ đã hết. Vui lòng đặt lại.', 409);
        }
        final created = await orders.createOrder(
          bookingId: hold.id,
          idempotencyKey: 'mobile-order-${hold.id}',
          contact: contact,
          discountCode: code.isEmpty ? null : code,
        );
        final order = _check(created, hold);
        await prefs.setString(index, order.id);
        if (items.isNotEmpty) {
          await prefs.setInt(
            'checkout.guests.$customer.${order.id}',
            items.fold<int>(0, (n, i) => n + i.quantity),
          );
        }
        return order;
      } finally {
        _submissions.remove(index);
      }
    });
  }

  Future<void> rememberDeadline(String bookingId, DateTime deadline) async {
    final prefs = await SharedPreferences.getInstance();
    final entries =
        jsonDecode(prefs.getString(_key) ?? '{}') as Map<String, dynamic>;
    for (final entry in entries.values) {
      if (entry['id'] == bookingId) {
        entry['until'] = deadline.millisecondsSinceEpoch;
        await prefs.setString(_key, jsonEncode(entries));
        break;
      }
    }
  }

  MasterOrderModel _check(MasterOrderModel order, BookingHold hold) {
    if (order.id.isEmpty ||
        order.customerId != customer ||
        order.bookingId != hold.id ||
        order.status != MasterOrderStatus.pendingPayment ||
        order.paymentDeadline == null ||
        !order.paymentDeadline!.isAfter(DateTime.now())) {
      throw AuthFailure(
        'Vui lòng kiểm tra Đơn hàng của tôi trước khi đặt lại.',
        409,
      );
    }
    return order;
  }
}
