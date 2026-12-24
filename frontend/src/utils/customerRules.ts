export function contactErrors(name: string, phone: string, email: string, en: boolean) {
  const number = phone.trim().replace(/[ ().-]/g, '');
  return {
    name: name.trim().length > 150 ? (en ? 'Maximum 150 characters.' : 'Tối đa 150 ký tự.') : name.trim() ? '' : en ? 'Enter your full name.' : 'Vui lòng nhập họ và tên.',
    phone: /^(?:(?:0|\+84)[35789][0-9]{8}|\+(?!84)[1-9][0-9]{7,14})$/.test(number) ? '' : en ? 'Enter a Vietnamese mobile number or include + and the country code.' : 'Nhập số di động Việt Nam hoặc số quốc tế có dấu + và mã quốc gia.',
    email: email.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? '' : en ? 'Enter a valid email.' : 'Vui lòng nhập email hợp lệ.',
  };
}

export function holdState(hold: { bookingId: string; status: string; holdExpiresAt?: string; expiresAt?: string } | null, now = Date.now()) {
  if (!hold) return 'loading';
  const deadline = Date.parse(hold.holdExpiresAt || hold.expiresAt || '');
  if (hold.status !== 'HOLD' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(hold.bookingId) || !Number.isFinite(deadline)) return 'failed';
  return deadline <= now ? 'expired' : 'ready';
}
