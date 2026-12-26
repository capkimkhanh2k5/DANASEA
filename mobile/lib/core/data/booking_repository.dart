import '../auth/auth_session.dart';
import 'weather_repository.dart';

class BookingHold {
  const BookingHold({
    required this.id,
    required this.status,
    required this.totalAmount,
    required this.expiresAt,
  });
  final String id, status;
  final num totalAmount;
  final DateTime? expiresAt;

  bool get confirmed => status == 'CONFIRMED';
  bool get expired => expiresAt != null && !DateTime.now().isBefore(expiresAt!);

  factory BookingHold.fromJson(Map<String, dynamic> json) {
    final expiresAt = DateTime.tryParse(
      json['holdExpiresAt']?.toString() ?? '',
    );
    if (json['bookingId'] is! String ||
        (json['bookingId'] as String).isEmpty ||
        json['status'] is! String ||
        json['totalAmount'] is! num ||
        (json['status'] == 'HOLD' && expiresAt == null)) {
      throw AuthFailure('Dữ liệu máy chủ không hợp lệ.');
    }
    return BookingHold(
      id: json['bookingId'] as String,
      status: json['status'] as String,
      totalAmount: json['totalAmount'] as num,
      expiresAt: expiresAt,
    );
  }
}

class SlotSafetyFailure extends AuthFailure {
  SlotSafetyFailure(super.message);
}

class BookingRepository {
  BookingRepository({AuthSession? session})
    : session = session ?? AuthSession.instance;
  final AuthSession session;

  Future<BookingPage> list({int page = 0, String? status}) async {
    final query = Uri(
      queryParameters: {
        'page': '$page',
        'size': '10',
        'sortBy': 'createdAt',
        'sortDir': 'desc',
        if (status != null) 'status': status,
      },
    ).query;
    final json = await session.request('/api/bookings?$query');
    return BookingPage(
      (json['content'] as List)
          .map((e) => CustomerBooking.fromJson(e as Map<String, dynamic>))
          .toList(),
      json['page'] as int,
      json['totalPages'] as int,
    );
  }

  Future<CustomerBooking> detail(String id) async => CustomerBooking.fromJson(
    await session.request('/api/bookings/${Uri.encodeComponent(id)}'),
  );

  Future<BookingCancellation> cancelBooking(String id, {String? reason}) async {
    final json = await session.request(
      '/api/bookings/${Uri.encodeComponent(id)}/cancel',
      method: 'PATCH',
      data: {
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    return BookingCancellation(
      json['message'] as String? ?? 'Đã hủy booking.',
      json['refundEligible'] as bool,
      json['refundPercentage'] as int,
      json['refundAmount'] as num,
      DateTime.tryParse(json['cancelledAt']?.toString() ?? ''),
    );
  }

  Future<void> _checkSafety(String slotId) async {
    final AdvanceBookingSafetyModel safety;
    try {
      safety = await WeatherRepository(session).checkAdvanceSafety(slotId: slotId);
    } on AuthFailure catch (e) {
      throw SlotSafetyFailure(e.message);
    }
    if (!safety.isSafe || safety.stale) {
      throw SlotSafetyFailure(
        safety.stale
            ? 'Dự báo đã cũ. Vui lòng cập nhật trước khi giữ chỗ.'
            : 'Chưa thể giữ chỗ vì điều kiện an toàn biển. Vui lòng chọn ca khác.',
      );
    }
  }

  Future<BookingHold> hold({
    required String slotId,
    required String optionId,
    required int quantity,
    int? participantsCount,
    bool allowSplit = false,
    String? flashSaleId,
    String? idempotencyKey,
  }) async {
    if (slotId.isEmpty ||
        optionId.isEmpty ||
        quantity < 1 ||
        quantity > 100 ||
        (participantsCount != null && participantsCount < 1)) {
      throw AuthFailure('Vui lòng kiểm tra số lượng và khung giờ.');
    }
    await _checkSafety(slotId);
    final cleanFlashSaleId =
        flashSaleId != null && flashSaleId.trim().isNotEmpty
            ? flashSaleId.trim()
            : null;
    final effectiveKey = idempotencyKey != null && idempotencyKey.trim().isNotEmpty
        ? idempotencyKey.trim()
        : (cleanFlashSaleId != null
              ? 'hold-$slotId-$optionId-${DateTime.now().microsecondsSinceEpoch}'
              : null);
    return BookingHold.fromJson(
      await session.request(
        '/api/bookings/hold',
        method: 'POST',
        headers: {
          if (effectiveKey != null) 'Idempotency-Key': effectiveKey,
        },
        data: {
          'items': [
            {
              'slotId': slotId,
              'optionId': optionId,
              'quantity': quantity,
              if (participantsCount != null)
                'participantsCount': participantsCount,
              'allowSplit': allowSplit,
              if (cleanFlashSaleId != null) 'flashSaleId': cleanFlashSaleId,
            },
          ],
        },
        retry: false,
      ),
    );
  }

  // The UI counts people across the booking. Private holds require pax per
  // package. Group equally occupied packages without rounding up the party.
  static List<Map<String, dynamic>> holdRows({
    required String slotId,
    required String optionId,
    required int units,
    required int guests,
    required bool perPackage,
    bool allowSplit = false,
    String? flashSaleId,
  }) {
    if (units < 1 || units > 100 || guests < units) {
      throw AuthFailure('Mỗi gói cần ít nhất một người tham gia.');
    }
    Map<String, dynamic> row(int quantity, int pax) => {
      'slotId': slotId,
      'optionId': optionId,
      'quantity': quantity,
      'participantsCount': pax,
      'allowSplit': !perPackage && allowSplit,
      if (flashSaleId != null && flashSaleId.isNotEmpty) 'flashSaleId': flashSaleId,
    };
    if (!perPackage) return [row(units, guests)];
    final each = guests ~/ units;
    final extra = guests % units;
    return [
      if (extra > 0) row(extra, each + 1),
      row(units - extra, each),
    ];
  }

  Future<BookingHold> holdItems(
    List<Map<String, dynamic>> items, {
    String? idempotencyKey,
  }) async {
    if (items.isEmpty) {
      throw AuthFailure('Vui lòng chọn dịch vụ để giữ chỗ.');
    }
    final slots = items.map((item) => item['slotId']?.toString() ?? '').toSet();
    if (slots.contains('')) throw AuthFailure('Vui lòng chọn lại khung giờ.');
    await Future.wait(slots.map(_checkSafety));
    final hasFlashSale = items.any(
      (item) => (item['flashSaleId']?.toString() ?? '').trim().isNotEmpty,
    );
    final effectiveKey = idempotencyKey != null && idempotencyKey.trim().isNotEmpty
        ? idempotencyKey.trim()
        : (hasFlashSale
              ? 'hold-cart-${DateTime.now().microsecondsSinceEpoch}'
              : null);
    return BookingHold.fromJson(await session.request(
      '/api/bookings/hold',
      method: 'POST',
      headers: {
        if (effectiveKey != null) 'Idempotency-Key': effectiveKey,
      },
      data: {'items': items},
      retry: false,
    ));
  }

  Future<BookingHold> confirm(String holdId) async => BookingHold.fromJson(
    await session.request(
      '/api/bookings/${Uri.encodeComponent(holdId)}/confirm',
      method: 'POST',
    ),
  );

  Future<void> cancel(String holdId) async {
    // DELETE returns 204 with no JSON payload.
    await session.requestJson(
      '/api/bookings/hold/${Uri.encodeComponent(holdId)}',
      method: 'DELETE',
    );
  }
}

class BookingPage {
  const BookingPage(this.content, this.page, this.totalPages);
  final List<CustomerBooking> content;
  final int page, totalPages;
}

class CustomerBooking {
  const CustomerBooking({
    required this.id,
    required this.status,
    required this.totalAmount,
    required this.totalItems,
    this.createdAt,
    this.expiresAt,
    required this.items,
  });
  final String id, status;
  final num totalAmount;
  final int totalItems;
  final DateTime? createdAt, expiresAt;
  final List<CustomerBookingItem> items;
  bool get canCancel =>
      ['HOLD', 'PENDING_PAYMENT', 'CONFIRMED'].contains(status);

  factory CustomerBooking.fromJson(Map<String, dynamic> json) {
    final items = (json['items'] as List? ?? [])
        .map((e) => CustomerBookingItem.fromJson(e as Map<String, dynamic>))
        .toList();
    return CustomerBooking(
      id: json['bookingId'] as String,
      status: json['status'] as String,
      totalAmount: json['totalAmount'] as num,
      totalItems: json['totalItems'] as int? ?? items.length,
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
      expiresAt: DateTime.tryParse(json['holdExpiresAt']?.toString() ?? ''),
      items: items,
    );
  }
}

class CustomerBookingItem {
  const CustomerBookingItem(
    this.serviceId,
    this.vendorId,
    this.date,
    this.time,
    this.quantity,
    this.price,
    this.subtotal,
  );
  final String serviceId, vendorId, date, time;
  final int quantity;
  final num price, subtotal;
  factory CustomerBookingItem.fromJson(Map<String, dynamic> json) =>
      CustomerBookingItem(
        json['serviceId'] as String,
        json['vendorId'] as String,
        json['bookingDate']?.toString() ?? '—',
        json['bookingTime']?.toString() ?? '—',
        json['quantity'] as int,
        json['price'] as num,
        json['subtotal'] as num,
      );
}

class BookingCancellation {
  const BookingCancellation(
    this.message,
    this.refundEligible,
    this.refundPercentage,
    this.refundAmount, [
    this.cancelledAt,
  ]);
  final DateTime? cancelledAt;
  final String message;
  final bool refundEligible;
  final int refundPercentage;
  final num refundAmount;
}
