import 'package:vendor_mobile/core/auth/auth_session.dart';
import 'package:vendor_mobile/features/orders/presentation/screens/qr_checkin_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_mobile/core/data/vendor_repositories.dart';
import 'package:vendor_mobile/core/models/vendor_models.dart';

void main() {
  test('Finalized is unpaid and absent settlement counts remain unknown', () {
    final summary = VendorSettlementRepository.parseSettlement({
      'status': 'FINALIZED', 'grossAmount': 650000, 'netPayableAmount': 585000,
    });
    expect(summary.paid, isFalse);
    expect(summary.orderCount, isNull);
    final detail = VendorSettlementRepository.parseSettlement({
      'status': 'PAID',
      'lineItems': [
        {'subOrderId': 's1', 'netAmount': 585000},
        {'subOrderId': 's2', 'isExcluded': true},
      ],
    });
    expect(detail.paid, isTrue);
    expect(detail.orderCount, 1);
    expect(detail.includedOrders!.single.net, 585000);
  });

  test('Missing settlement amounts differ from real zeroes', () {
    final missing = VendorOrderRepository.parseSubOrder({'finalAmount': 300000});
    expect(missing.commissionRate, isNull);
    expect(missing.commissionAmount, isNull);
    expect(missing.vendorPayoutAmount, isNull);
    final zero = VendorOrderRepository.parseSubOrder({
      'commissionRate': 0, 'commissionAmount': 0, 'vendorPayoutAmount': 0,
      'finalAmount': 300000,
    });
    expect(zero.commissionRate, 0);
    expect(zero.commissionAmount, 0);
    expect(zero.vendorPayoutAmount, 0);
  });

  test('D30 check-in windows override ambiguous server messages only for known codes', () {
    String notice(String code) => QrCheckinScreen.checkinMessage(
      AuthFailure('Thông báo máy chủ', 400, {'code': code}),
    );
    expect(notice('CHECKIN_NOT_OPEN'), 'Chưa đến giờ check-in cho ca này.');
    expect(notice('CHECKIN_CLOSED'), 'Đã quá hạn check-in cho ca này.');
    expect(notice('SLOT_ALREADY_CONCLUDED'), 'Khung giờ dịch vụ đã kết thúc.');
    expect(notice('INVALID_QR_TOKEN'), 'Thông báo máy chủ');
  });

  test('D21 joins by booking item, preserves unlinked holds and order status', () {
    final rows = VendorOrderRepository.mergeVendorOrders([
      {'id': 'sub', 'bookingItemId': 'b', 'customerName': 'Mai',
       'serviceTitle': 'Chèo SUP', 'status': 'CONFIRMED', 'masterOrderStatus': 'CANCELLED'},
    ], [
      {'itemId': 'a', 'bookingTime': '08:00', 'bookingStatus': 'HOLD'},
      {'itemId': 'b', 'bookingTime': '09:00', 'bookingStatus': 'CONFIRMED'},
    ]);
    expect(rows.map((row) => row.id), ['sub', 'a']);
    expect(rows.first.copyWith().bookingItemId, 'b');
    expect(rows.last.bookingItemId, 'a');
    expect(rows.first.customerName, 'Mai');
    expect(rows.first.serviceName, 'Chèo SUP');
    expect(rows.first.slotTime, '09:00');
    expect(rows.first.pendingCheckin, isFalse);
    expect(rows.last.slotTime, '08:00');
  });

  test('D01 missing, stale and conflicting data cannot authorize a departure', () {
    for (final data in <Map<String, dynamic>>[
      {},
      {'safe': false, 'safetyStatus': 'GREEN'},
      {'safe': true, 'alertLevel': 'RED'},
      {'safe': true, 'stale': true},
      {'bookingAllowed': false, 'canBook': true},
    ]) {
      expect(AdvanceSafetyCheckModel.fromJson(data).canBook, isFalse);
    }
    expect(AdvanceSafetyCheckModel.fromJson({'safe': true, 'safetyStatus': 'GREEN'}).canBook, isTrue);
  });

  test('D06 only confirmed, unused tickets appear in the queue', () {
    for (final status in ['PENDING', 'CANCELLED', 'REFUNDED', 'REJECTED', 'COMPLETED']) {
      expect(VendorOrderRepository.parseSubOrder({'status': status}).pendingCheckin, isFalse);
    }
    expect(VendorOrderRepository.parseSubOrder({'bookingStatus': 'CONFIRMED'}).pendingCheckin, isTrue);
    expect(VendorOrderRepository.parseSubOrder({
      'status': 'CONFIRMED',
      'checkedInAt': '2026-12-24T10:00:00Z',
    }).pendingCheckin, isFalse);
  });
}
