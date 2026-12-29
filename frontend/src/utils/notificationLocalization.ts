const EXACT_TITLE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['Nhắc lịch chuyến đi sắp tới', 'Upcoming trip reminder'],
  ['Cẩm nang ra khơi 24h đã sẵn sàng', '24h Marine Briefing Ready'],
  ['Thanh toán thành công', 'Payment successful'],
  ['Đơn đặt dịch vụ mới', 'New service booking'],
  ['Hoàn tiền thành công', 'Refund completed'],
  ['Đề xuất đổi ca từ nhà cung cấp', 'Reschedule proposal from your vendor'],
  ['Đã đổi ca đặt chỗ', 'Booking rescheduled'],
  ['Chọn đổi ca hoặc hoàn toàn bộ tiền', 'Choose a new departure or a full refund'],
  ['Đã yêu cầu hoàn toàn bộ tiền', 'Full refund requested'],
  ['Đã hủy dịch vụ', 'Service cancelled'],
  ['Bạn có voucher bồi thường', 'Your compensation voucher is available'],
  ['Hệ thống tự động can thiệp vì an toàn', 'Automatic safety intervention'],
  ['Lịch trình của bạn cần được xem lại', 'Your itinerary needs review'],
  ['Đã tiếp nhận yêu cầu hỗ trợ', 'Support request received'],
  ['Có yêu cầu hỗ trợ khách hàng đang chờ', 'Customer support request waiting'],
  ['Yêu cầu hỗ trợ đã được cập nhật', 'Support request updated'],
  ['Phản hồi đánh giá từ nhà cung cấp', 'Review response from operator'],
  ['Hồ sơ đăng ký đối tác đã được phê duyệt', 'Partner application approved'],
  ['Hồ sơ đăng ký đối tác chưa được phê duyệt', 'Partner application rejected'],
  ['Quá thời hạn check-in chuyến đi', 'Check-in deadline passed'],
  ['Nhắc nhở: Chuyến đi riêng đang diễn ra', 'Reminder: Private trip in progress'],
  ['Bạn có tin nhắn mới', 'You have a new message'],
];

const EXTRA_EN_TO_VI_TITLES: Record<string, string> = {
  'Reschedule proposal from operator': 'Đề xuất đổi ca từ nhà cung cấp',
  'Choose a new departure or full refund': 'Chọn đổi ca hoặc hoàn toàn bộ tiền',
};

const PREFIX_TITLE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['Chuyến đi tự động hủy vì an toàn hàng hải:', 'Trip automatically cancelled for maritime safety:'],
  ['Đã hủy chuyến; đã yêu cầu hoàn 100%:', 'Trip cancelled; full refund requested:'],
  ['Cảnh báo thời tiết cho chuyến đi sắp tới:', 'Weather alert for upcoming trip:'],
  ['Cập nhật thời tiết cho chuyến đi sắp tới:', 'Weather update for your upcoming trip:'],
  ['Cảnh báo thời tiết nguy hiểm cho dịch vụ:', 'Dangerous weather alert for service:'],
  ['Cảnh báo thời tiết sớm cho dịch vụ:', 'Early weather warning for service:'],
  ['Cảnh báo thời tiết leo thang lên mức ĐỎ:', 'Weather alert escalated to RED:'],
  ['Tin nhắn mới từ', 'New message from'],
];

const EXACT_BODY_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['Đơn hàng của bạn đã được thanh toán thành công.', 'Your order has been paid successfully.'],
  ['Bạn có một đơn đặt dịch vụ mới đã được thanh toán.', 'You have received a new paid service booking.'],
  [
    'Một hoạt động đã lưu có cảnh báo thời tiết hoặc không còn khả dụng. Hãy xem đề xuất lịch trình mới trước khi chấp nhận. Đề xuất này không thay đổi đặt chỗ hoặc thanh toán. Hãy kiểm tra trạng thái đơn hàng để xem cập nhật.',
    'A saved activity has a weather alert or is unavailable. Review the new itinerary proposal before accepting it. This proposal does not change bookings or payments. Check your order status for updates.',
  ],
  ['Nhà cung cấp đã phản hồi đánh giá của bạn.', 'The operator responded to your review.'],
  ['[Đã gửi một tệp đính kèm]', '[Sent an attachment]'],
];

export function localizeNotificationTitle(title?: string | null, language: string = 'vi'): string {
  if (!title) return '';
  const trimmed = title.trim();
  const isEn = language === 'en';

  for (const [vi, en] of EXACT_TITLE_PAIRS) {
    if (isEn && trimmed === vi) return en;
    if (!isEn && trimmed === en) return vi;
  }

  if (!isEn && EXTRA_EN_TO_VI_TITLES[trimmed]) {
    return EXTRA_EN_TO_VI_TITLES[trimmed];
  }

  for (const [viPrefix, enPrefix] of PREFIX_TITLE_PAIRS) {
    if (isEn && trimmed.startsWith(viPrefix)) {
      return `${enPrefix}${trimmed.slice(viPrefix.length)}`;
    }
    if (!isEn && trimmed.startsWith(enPrefix)) {
      return `${viPrefix}${trimmed.slice(enPrefix.length)}`;
    }
  }

  return trimmed;
}

export function localizeNotificationBody(body?: string | null, language: string = 'vi'): string {
  if (!body) return '';
  const trimmed = body.trim();
  const isEn = language === 'en';

  for (const [vi, en] of EXACT_BODY_PAIRS) {
    if (isEn && trimmed === vi) return en;
    if (!isEn && trimmed === en) return vi;
  }

  if (isEn) {
    // 1. Trip reminder
    const tripReminderMatch = trimmed.match(
      /^Chuyến đi của bạn khởi hành lúc (.+?) ngày (.+?)\.\s*(?:Vui lòng chuẩn bị và đến .+|Vui lòng chuẩn bị và đến đúng giờ\.)$/
    );
    if (tripReminderMatch) {
      const [, time, date] = tripReminderMatch;
      return `Your trip departs at ${time} on ${date}. Please arrive prepared and on time.`;
    }

    // 2. Marine briefing ready
    const briefingMatch = trimmed.match(
      /^Xem chi tiết thời tiết biển, checklist đồ cần mang và hướng dẫn an toàn cho chuyến đi lúc (.+?) ngày (.+?)\.$/
    );
    if (briefingMatch) {
      const [, time, date] = briefingMatch;
      return `View marine conditions, packing checklist, and safety instructions for your trip at ${time} on ${date}.`;
    }

    // 3. Payment success (fallback substring)
    if (trimmed.includes('Đơn hàng của bạn đã được thanh toán thành công')) {
      return 'Your order has been paid successfully.';
    }

    // 4. Refund completed
    const refundMatch = trimmed.match(/^Yêu cầu hoàn tiền (.+?) VNĐ đã được xử lý thành công\.$/);
    if (refundMatch) {
      return `Your refund of ${refundMatch[1]} VND has been completed.`;
    }

    // 5. Reschedule proposal
    const rescheduleProposalMatch = trimmed.match(
      /^Nhà cung cấp đề xuất ca ngày (.+?) lúc (.+?)\. Lý do: (.+?)\. Xác nhận trước (.+?)\.$/
    );
    if (rescheduleProposalMatch) {
      const [, date, time, reason, deadline] = rescheduleProposalMatch;
      return `Your vendor proposes ${date} at ${time}. Reason: ${reason}. Accept before ${deadline}.`;
    }

    // 6. Reschedule completed
    const rescheduleDoneMatch = trimmed.match(
      /^Đơn (.+?) được chuyển sang ngày (.+?) lúc (.+?)\. Mở chi tiết đơn để xem vé mới\.$/
    );
    if (rescheduleDoneMatch) {
      const [, orderId, date, time] = rescheduleDoneMatch;
      return `Order ${orderId} has moved to ${date} at ${time}. Open the order to view the new ticket.`;
    }

    // 7. Disruption decision
    const disruptionDecisionMatch = trimmed.match(
      /^Dịch vụ của đơn con (.+?) không thể thực hiện theo lịch đã đặt\. Chọn đổi ca hoặc hoàn toàn bộ tiền trước (.+?); hết hạn chưa lựa chọn, hệ thống tự yêu cầu hoàn tiền\.$/
    );
    if (disruptionDecisionMatch) {
      const [, subOrder, deadline] = disruptionDecisionMatch;
      return `Service for sub-order ${subOrder} cannot be provided as booked. Choose a new departure or a full refund before ${deadline}; otherwise a full refund will be requested automatically.`;
    }

    // 8. Disruption refund
    const disruptionRefundMatch = trimmed.match(
      /^Đơn con (.+?) đã hủy do sự cố được xác minh\. Yêu cầu hoàn toàn bộ tiền đang chờ cổng thanh toán xác nhận\. Mã bù riêng, nếu áp dụng, nằm trong tài khoản của bạn\.$/
    );
    if (disruptionRefundMatch) {
      return `Sub-order ${disruptionRefundMatch[1]} was cancelled because of a verified disruption. A full refund is awaiting provider confirmation. Personal replacement vouchers, when applicable, are available in your account.`;
    }

    // 9. Disruption no payment
    const disruptionNoPayMatch = trimmed.match(
      /^Đơn con (.+?) đã hủy do sự cố được xác minh\. Số tiền thực trả là 0 nên không cần hoàn qua ngân hàng\. Mã bù, nếu áp dụng, nằm trong tài khoản của bạn\.$/
    );
    if (disruptionNoPayMatch) {
      return `Sub-order ${disruptionNoPayMatch[1]} was cancelled because of a verified disruption. Its paid amount was zero, so no bank refund is needed. Any applicable replacement voucher is available in your account.`;
    }

    // 10. Vendor compensation voucher
    const compensationMatch = trimmed.match(
      /^Voucher cá nhân cho đơn con (.+?) đã có trong tài khoản của bạn\. Bạn vẫn giữ voucher nếu đổi sang ca khác\.$/
    );
    if (compensationMatch) {
      return `Your personal voucher for sub-order ${compensationMatch[1]} is available in your account. You keep the voucher if you reschedule.`;
    }

    // 11. Weather auto-cancel customer
    const weatherCancelCustomerMatch = trimmed.match(
      /^Chuyến đi của bạn lúc (.+?) ngày (.+?) đã bị hủy do thời tiết nguy hiểm\. Yêu cầu hoàn tiền toàn bộ đang chờ cổng thanh toán xác nhận\.$/
    );
    if (weatherCancelCustomerMatch) {
      const [, time, date] = weatherCancelCustomerMatch;
      return `Your trip at ${time} on ${date} was cancelled due to dangerous weather. A full refund has been requested and is awaiting payment-provider confirmation.`;
    }

    // 12. Weather red customer
    const weatherRedCustomerMatch = trimmed.match(
      /^Dự báo ngày (.+?) lúc (.+?) cho thấy điều kiện có thể không an toàn: (.+?)\. Chuyến đi đang được xem xét\.$/
    );
    if (weatherRedCustomerMatch) {
      const [, date, time, summary] = weatherRedCustomerMatch;
      return `The forecast for ${date} at ${time} indicates potentially unsafe conditions: ${summary}. The trip is under review.`;
    }

    // 13. Weather yellow customer
    const weatherYellowCustomerMatch = trimmed.match(
      /^Điều kiện thời tiết biển cần được chú ý: (.+?)\. Đơn vị tổ chức đang tiếp tục theo dõi điều kiện khởi hành\.$/
    );
    if (weatherYellowCustomerMatch) {
      return `Marine weather requires attention: ${weatherYellowCustomerMatch[1]}. The organizer is monitoring departure conditions.`;
    }

    // 14. AI Support notifications
    const supportReceivedMatch = trimmed.match(
      /^Yêu cầu hỗ trợ (.+?) đang chờ nhân viên xem xét\. Đơn hàng và thanh toán của bạn vẫn giữ nguyên\.$/
    );
    if (supportReceivedMatch) {
      return `Support request ${supportReceivedMatch[1]} is waiting for human review. Your order and payment remain unchanged.`;
    }
    const supportUpdatedMatch = trimmed.match(
      /^Yêu cầu hỗ trợ (.+?) có trạng thái (.+?)\. Mở yêu cầu để đọc phản hồi của nhân viên hỗ trợ\. Trạng thái này không thay đổi đơn đặt chỗ hoặc thanh toán\.$/
    );
    if (supportUpdatedMatch) {
      const [, ref, status] = supportUpdatedMatch;
      return `Support request ${ref} now has status ${status}. Open the request to read the support response. This status does not change bookings or payments.`;
    }

    // 15. Review vendor reply variants
    const vendorReplyFullMatch = trimmed.match(
      /^Nhà cung cấp (.+?) đã phản hồi đánh giá của bạn cho dịch vụ "(.+?)"\.$/
    );
    if (vendorReplyFullMatch) {
      const [, vendorName, serviceName] = vendorReplyFullMatch;
      return `Operator ${vendorName} responded to your review for service "${serviceName}".`;
    }
    const vendorReplyVendorOnlyMatch = trimmed.match(
      /^Nhà cung cấp (.+?) đã phản hồi đánh giá của bạn\.$/
    );
    if (vendorReplyVendorOnlyMatch) {
      return `Operator ${vendorReplyVendorOnlyMatch[1]} responded to your review.`;
    }
    const vendorReplyServiceOnlyMatch = trimmed.match(
      /^Nhà cung cấp đã phản hồi đánh giá của bạn cho dịch vụ "(.+?)"\.$/
    );
    if (vendorReplyServiceOnlyMatch) {
      return `The operator responded to your review for service "${vendorReplyServiceOnlyMatch[1]}".`;
    }

    // 16. Check-in overdue & private late reminder
    const checkinOverdueMatch = trimmed.match(
      /^Chuyến đi "(.+?)" lúc (.+?) của đối tác (.+?) đã quá thời hạn check-in\. Quý khách vui lòng chủ động liên hệ nhà cung cấp qua (.+?) để được hỗ trợ xử lý\.$/
    );
    if (checkinOverdueMatch) {
      const [, service, time, vendor, contact] = checkinOverdueMatch;
      return `Your departure for "${service}" at ${time} by vendor ${vendor} has passed the check-in deadline. Please contact the vendor directly via ${contact} or customer support for assistance.`;
    }
    const privateLateMatch = trimmed.match(
      /^Bạn đang đến muộn dịch vụ "(.+?)" lúc (.+?) của đối tác (.+?)\. Dịch vụ thuê riêng vẫn có thể được sử dụng trong thời gian còn lại theo điều kiện vận hành\. Thời gian kết thúc không thay đổi\. Liên hệ nhà cung cấp qua (.+?)\.$/
    );
    if (privateLateMatch) {
      const [, service, time, vendor, contact] = privateLateMatch;
      return `You are running late for "${service}" at ${time} by vendor ${vendor}. Your private booking can still be used for the remaining slot duration subject to operational conditions. End time remains unchanged. Contact vendor via ${contact}.`;
    }

    return trimmed;
  }

  // Reverse direction (EN -> VI) when user switches back to Vietnamese after viewing notifications created while locale was 'en'
  const enTripReminder = trimmed.match(
    /^Your trip departs at (.+?) on (.+?)\. Please arrive prepared and on time\.$/
  );
  if (enTripReminder) {
    return `Chuyến đi của bạn khởi hành lúc ${enTripReminder[1]} ngày ${enTripReminder[2]}. Vui lòng chuẩn bị và đến đúng giờ.`;
  }

  const enBriefing = trimmed.match(
    /^View marine conditions, packing checklist, and safety instructions for your trip at (.+?) on (.+?)\.$/
  );
  if (enBriefing) {
    return `Xem chi tiết thời tiết biển, checklist đồ cần mang và hướng dẫn an toàn cho chuyến đi lúc ${enBriefing[1]} ngày ${enBriefing[2]}.`;
  }

  const enRefund = trimmed.match(/^Your refund of (.+?) VND has been completed\.$/);
  if (enRefund) {
    return `Yêu cầu hoàn tiền ${enRefund[1]} VNĐ đã được xử lý thành công.`;
  }

  const enRescheduleProposal = trimmed.match(
    /^Your vendor proposes (.+?) at (.+?)\. Reason: (.+?)\. Accept before (.+?)\.$/
  );
  if (enRescheduleProposal) {
    const [, date, time, reason, deadline] = enRescheduleProposal;
    return `Nhà cung cấp đề xuất ca ngày ${date} lúc ${time}. Lý do: ${reason}. Xác nhận trước ${deadline}.`;
  }

  const enRescheduleDone = trimmed.match(
    /^Order (.+?) has moved to (.+?) at (.+?)\. Open the order to view the new ticket\.$/
  );
  if (enRescheduleDone) {
    const [, orderId, date, time] = enRescheduleDone;
    return `Đơn ${orderId} được chuyển sang ngày ${date} lúc ${time}. Mở chi tiết đơn để xem vé mới.`;
  }

  const enDisruptionDecision = trimmed.match(
    /^Service for sub-order (.+?) cannot be provided as booked\. Choose a new departure or a full refund before (.+?); otherwise a full refund will be requested automatically\.$/
  );
  if (enDisruptionDecision) {
    return `Dịch vụ của đơn con ${enDisruptionDecision[1]} không thể thực hiện theo lịch đã đặt. Chọn đổi ca hoặc hoàn toàn bộ tiền trước ${enDisruptionDecision[2]}; hết hạn chưa lựa chọn, hệ thống tự yêu cầu hoàn tiền.`;
  }

  const enDisruptionRefund = trimmed.match(
    /^Sub-order (.+?) was cancelled because of a verified disruption\. A full refund is awaiting provider confirmation\. Personal replacement vouchers, when applicable, are available in your account\.$/
  );
  if (enDisruptionRefund) {
    return `Đơn con ${enDisruptionRefund[1]} đã hủy do sự cố được xác minh. Yêu cầu hoàn toàn bộ tiền đang chờ cổng thanh toán xác nhận. Mã bù riêng, nếu áp dụng, nằm trong tài khoản của bạn.`;
  }

  const enDisruptionNoPay = trimmed.match(
    /^Sub-order (.+?) was cancelled because of a verified disruption\. Its paid amount was zero, so no bank refund is needed\. Any applicable replacement voucher is available in your account\.$/
  );
  if (enDisruptionNoPay) {
    return `Đơn con ${enDisruptionNoPay[1]} đã hủy do sự cố được xác minh. Số tiền thực trả là 0 nên không cần hoàn qua ngân hàng. Mã bù, nếu áp dụng, nằm trong tài khoản của bạn.`;
  }

  const enCompensation = trimmed.match(
    /^Your personal voucher for sub-order (.+?) is available in your account\. You keep the voucher if you reschedule\.$/
  );
  if (enCompensation) {
    return `Voucher cá nhân cho đơn con ${enCompensation[1]} đã có trong tài khoản của bạn. Bạn vẫn giữ voucher nếu đổi sang ca khác.`;
  }

  const enWeatherCancel = trimmed.match(
    /^Your trip at (.+?) on (.+?) was cancelled due to dangerous weather\. A full refund has been requested and is awaiting payment-provider confirmation\.$/
  );
  if (enWeatherCancel) {
    return `Chuyến đi của bạn lúc ${enWeatherCancel[1]} ngày ${enWeatherCancel[2]} đã bị hủy do thời tiết nguy hiểm. Yêu cầu hoàn tiền toàn bộ đang chờ cổng thanh toán xác nhận.`;
  }

  const enWeatherRed = trimmed.match(
    /^The forecast for (.+?) at (.+?) indicates potentially unsafe conditions: (.+?)\. The trip is under review\.$/
  );
  if (enWeatherRed) {
    return `Dự báo ngày ${enWeatherRed[1]} lúc ${enWeatherRed[2]} cho thấy điều kiện có thể không an toàn: ${enWeatherRed[3]}. Chuyến đi đang được xem xét.`;
  }

  const enWeatherYellow = trimmed.match(
    /^Marine weather requires attention: (.+?)\. The organizer is monitoring departure conditions\.$/
  );
  if (enWeatherYellow) {
    return `Điều kiện thời tiết biển cần được chú ý: ${enWeatherYellow[1]}. Đơn vị tổ chức đang tiếp tục theo dõi điều kiện khởi hành.`;
  }

  const enSupportReceived = trimmed.match(
    /^Support request (.+?) is waiting for human review\. Your order and payment remain unchanged\.$/
  );
  if (enSupportReceived) {
    return `Yêu cầu hỗ trợ ${enSupportReceived[1]} đang chờ nhân viên xem xét. Đơn hàng và thanh toán của bạn vẫn giữ nguyên.`;
  }

  const enSupportUpdated = trimmed.match(
    /^Support request (.+?) now has status (.+?)\. Open the request to read the support response\. This status does not change bookings or payments\.$/
  );
  if (enSupportUpdated) {
    return `Yêu cầu hỗ trợ ${enSupportUpdated[1]} có trạng thái ${enSupportUpdated[2]}. Mở yêu cầu để đọc phản hồi của nhân viên hỗ trợ. Trạng thái này không thay đổi đơn đặt chỗ hoặc thanh toán.`;
  }

  const enVendorReplyFull = trimmed.match(
    /^Operator (.+?) responded to your review for service "(.+?)"\.$/
  );
  if (enVendorReplyFull) {
    return `Nhà cung cấp ${enVendorReplyFull[1]} đã phản hồi đánh giá của bạn cho dịch vụ "${enVendorReplyFull[2]}".`;
  }

  const enVendorReplyOnly = trimmed.match(/^Operator (.+?) responded to your review\.$/);
  if (enVendorReplyOnly) {
    return `Nhà cung cấp ${enVendorReplyOnly[1]} đã phản hồi đánh giá của bạn.`;
  }

  const enVendorReplyService = trimmed.match(
    /^The operator responded to your review for service "(.+?)"\.$/
  );
  if (enVendorReplyService) {
    return `Nhà cung cấp đã phản hồi đánh giá của bạn cho dịch vụ "${enVendorReplyService[1]}".`;
  }

  const enCheckinOverdue = trimmed.match(
    /^Your departure for "(.+?)" at (.+?) by vendor (.+?) has passed the check-in deadline\. Please contact the vendor directly via (.+?) or customer support for assistance\.$/
  );
  if (enCheckinOverdue) {
    return `Chuyến đi "${enCheckinOverdue[1]}" lúc ${enCheckinOverdue[2]} của đối tác ${enCheckinOverdue[3]} đã quá thời hạn check-in. Quý khách vui lòng chủ động liên hệ nhà cung cấp qua ${enCheckinOverdue[4]} để được hỗ trợ xử lý.`;
  }

  const enPrivateLate = trimmed.match(
    /^You are running late for "(.+?)" at (.+?) by vendor (.+?)\. Your private booking can still be used for the remaining slot duration subject to operational conditions\. End time remains unchanged\. Contact vendor via (.+?)\.$/
  );
  if (enPrivateLate) {
    return `Bạn đang đến muộn dịch vụ "${enPrivateLate[1]}" lúc ${enPrivateLate[2]} của đối tác ${enPrivateLate[3]}. Dịch vụ thuê riêng vẫn có thể được sử dụng trong thời gian còn lại theo điều kiện vận hành. Thời gian kết thúc không thay đổi. Liên hệ nhà cung cấp qua ${enPrivateLate[4]}.`;
  }

  return trimmed;
}

/**
 * Resolves the authoritative /profile/orders deep-link for a notification using raw UUIDs.
 * Supports ORDER, SUB_ORDER (including reschedule proposals & review replies), and SERVICE_SLOT.
 */
export function resolveNotificationTargetUrl(notif: {
  type?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
}): string {
  const entityType = (notif.relatedEntityType || '').trim().toUpperCase();
  const type = (notif.type || '').trim().toUpperCase();
  const id = (notif.relatedEntityId || '').trim();

  if (id) {
    if (entityType === 'CONVERSATION' || type === 'NEW_CHAT_MESSAGE') {
      return `/inbox?tab=messages&convId=${encodeURIComponent(id)}`;
    }
    if (
      entityType === 'SUB_ORDER' ||
      type === 'RESCHEDULE_PROPOSAL' ||
      type === 'DISRUPTION_DECISION' ||
      type === 'REVIEW_REPLY'
    ) {
      if (type === 'RESCHEDULE_PROPOSAL' || type === 'DISRUPTION_DECISION') {
        return `/profile/orders?subOrderId=${encodeURIComponent(id)}&rescheduleSubOrderId=${encodeURIComponent(id)}`;
      }
      return `/profile/orders?subOrderId=${encodeURIComponent(id)}`;
    }
    if (entityType === 'ORDER') {
      return `/profile/orders?orderId=${encodeURIComponent(id)}`;
    }
    if (entityType === 'SERVICE_SLOT') {
      return `/profile/orders?slotId=${encodeURIComponent(id)}`;
    }
  }

  if (entityType === 'CONVERSATION' || type === 'NEW_CHAT_MESSAGE') {
    return '/inbox?tab=messages';
  }

  return '/profile/orders';
}
