export function checkinFallback(code: string, en: boolean) {
  switch (code) {
    case 'CHECKIN_NOT_OPEN': return en ? 'Check-in is not open yet for this slot.' : 'Chưa đến giờ check-in cho ca này.';
    case 'CHECKIN_CLOSED': return en ? 'The check-in deadline for this slot has passed.' : 'Đã quá hạn check-in cho ca này.';
    case 'SLOT_ALREADY_CONCLUDED': return en ? 'The service slot has already ended.' : 'Khung giờ dịch vụ đã kết thúc.';
    case 'INVALID_CHECKIN_STATE': return en ? 'The current state does not allow check-in.' : 'Trạng thái hiện tại không cho phép check-in.';
  }
}
