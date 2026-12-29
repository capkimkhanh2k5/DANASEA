import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  localizeNotificationBody,
  localizeNotificationTitle,
  resolveNotificationTargetUrl,
} from '../notificationLocalization.ts';

describe('notificationLocalization bidirectional VI <-> EN', () => {
  it('translates Vietnamese exact and prefixed notification titles to English', () => {
    assert.equal(
      localizeNotificationTitle('Quá thời hạn check-in chuyến đi', 'en'),
      'Check-in deadline passed'
    );
    assert.equal(
      localizeNotificationTitle('Cập nhật thời tiết cho chuyến đi sắp tới: Lặn san hô', 'en'),
      'Weather update for your upcoming trip: Lặn san hô'
    );
    assert.equal(
      localizeNotificationTitle('Đã hủy chuyến; đã yêu cầu hoàn 100%: Cano Sơn Trà', 'en'),
      'Trip cancelled; full refund requested: Cano Sơn Trà'
    );
  });

  it('translates English notification titles back to Vietnamese when language is vi', () => {
    assert.equal(
      localizeNotificationTitle('Check-in deadline passed', 'vi'),
      'Quá thời hạn check-in chuyến đi'
    );
    assert.equal(
      localizeNotificationTitle('Reschedule proposal from your vendor', 'vi'),
      'Đề xuất đổi ca từ nhà cung cấp'
    );
    assert.equal(
      localizeNotificationTitle('Weather alert for upcoming trip: Kayak Tour', 'vi'),
      'Cảnh báo thời tiết cho chuyến đi sắp tới: Kayak Tour'
    );
  });

  it('translates newly added parameterized notification bodies from VI to EN', () => {
    assert.equal(
      localizeNotificationBody(
        'Chuyến đi "Chèo SUP bình minh" lúc 05:30 của đối tác DaNaBeach đã quá thời hạn check-in. Quý khách vui lòng chủ động liên hệ nhà cung cấp qua 0905123456 để được hỗ trợ xử lý.',
        'en'
      ),
      'Your departure for "Chèo SUP bình minh" at 05:30 by vendor DaNaBeach has passed the check-in deadline. Please contact the vendor directly via 0905123456 or customer support for assistance.'
    );
    assert.equal(
      localizeNotificationBody(
        'Voucher cá nhân cho đơn con #SUB-123 đã có trong tài khoản của bạn. Bạn vẫn giữ voucher nếu đổi sang ca khác.',
        'en'
      ),
      'Your personal voucher for sub-order #SUB-123 is available in your account. You keep the voucher if you reschedule.'
    );
    assert.equal(
      localizeNotificationBody(
        'Điều kiện thời tiết biển cần được chú ý: Gió cấp 5. Đơn vị tổ chức đang tiếp tục theo dõi điều kiện khởi hành.',
        'en'
      ),
      'Marine weather requires attention: Gió cấp 5. The organizer is monitoring departure conditions.'
    );
  });

  it('translates English notification bodies back to Vietnamese when language is vi', () => {
    assert.equal(
      localizeNotificationBody('Your order has been paid successfully.', 'vi'),
      'Đơn hàng của bạn đã được thanh toán thành công.'
    );
    assert.equal(
      localizeNotificationBody('Your refund of 500,000 VND has been completed.', 'vi'),
      'Yêu cầu hoàn tiền 500,000 VNĐ đã được xử lý thành công.'
    );
    assert.equal(
      localizeNotificationBody('Operator DaNaBeach responded to your review.', 'vi'),
      'Nhà cung cấp DaNaBeach đã phản hồi đánh giá của bạn.'
    );
  });

  it('resolveNotificationTargetUrl routes ORDER, SUB_ORDER, RESCHEDULE_PROPOSAL, SERVICE_SLOT with raw UUIDs', () => {
    const uuid = '11111111-2222-3333-4444-555555555555';
    assert.equal(
      resolveNotificationTargetUrl({ type: 'PAYMENT_SUCCESS', relatedEntityType: 'ORDER', relatedEntityId: uuid }),
      `/profile/orders?orderId=${uuid}`
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'REVIEW_REPLY', relatedEntityType: 'SUB_ORDER', relatedEntityId: uuid }),
      `/profile/orders?subOrderId=${uuid}`
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'NEW_BOOKING_ORDER', relatedEntityType: 'SUB_ORDER', relatedEntityId: uuid }),
      `/profile/orders?subOrderId=${uuid}`
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'RESCHEDULE_PROPOSAL', relatedEntityType: 'SUB_ORDER', relatedEntityId: uuid }),
      `/profile/orders?subOrderId=${uuid}&rescheduleSubOrderId=${uuid}`
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'TRIP_REMINDER', relatedEntityType: 'SERVICE_SLOT', relatedEntityId: uuid }),
      `/profile/orders?slotId=${uuid}`
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'AUTO_CANCELLED_FOR_SAFETY', relatedEntityType: 'SERVICE_SLOT', relatedEntityId: uuid }),
      `/profile/orders?slotId=${uuid}`
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'PAYMENT_SUCCESS', relatedEntityType: 'ORDER', relatedEntityId: null }),
      '/profile/orders'
    );
    assert.equal(
      resolveNotificationTargetUrl({ type: 'NEW_CHAT_MESSAGE', relatedEntityType: 'CONVERSATION', relatedEntityId: uuid }),
      `/inbox?tab=messages&convId=${uuid}`
    );
  });

  it('localizes NEW_CHAT_MESSAGE titles and attachment body between VI and EN', () => {
    assert.equal(
      localizeNotificationTitle('Tin nhắn mới từ Kajin Vina', 'en'),
      'New message from Kajin Vina'
    );
    assert.equal(
      localizeNotificationTitle('New message from Kajin Vina', 'vi'),
      'Tin nhắn mới từ Kajin Vina'
    );
    assert.equal(
      localizeNotificationBody('[Đã gửi một tệp đính kèm]', 'en'),
      '[Sent an attachment]'
    );
    assert.equal(
      localizeNotificationBody('[Sent an attachment]', 'vi'),
      '[Đã gửi một tệp đính kèm]'
    );
  });
});
