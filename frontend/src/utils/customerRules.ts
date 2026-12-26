import type { ServiceSummaryDto } from '../types/service';
import { resolveServicePromotion } from './servicePromotion';

export function wishlistPrice(service: ServiceSummaryDto | undefined, now: number) {
  if (!service || !Number.isFinite(service.price) || service.price < 0) return {};
  if (service.price === 0) return { price: 0 };
  const flashSales = service.flashSales?.filter(sale =>
    Date.parse(sale.startsAt) <= now && now < Date.parse(sale.endsAt) && sale.salePrice < service.price);
  const promo = resolveServicePromotion({ price: service.price, flashSales });
  return { price: promo.effectivePrice, originalPrice: promo.strikethroughPrice ?? undefined };
}

export function contactErrors(name: string, phone: string, email: string, en: boolean) {
  const number = phone.trim().replace(/[ ().-]/g, '');
  const trimmedEmail = email.trim();
  return {
    name: name.trim().length > 150 ? (en ? 'Maximum 150 characters.' : 'Tối đa 150 ký tự.') : name.trim() ? '' : en ? 'Enter your full name.' : 'Vui lòng nhập họ và tên.',
    phone: !number
      ? (en ? 'Please enter your phone number.' : 'Vui lòng nhập số điện thoại.')
      : /^(?:(?:0|\+84)[35789][0-9]{8}|\+(?!84)[1-9][0-9]{7,14})$/.test(number)
        ? ''
        : (en ? 'Enter a Vietnamese mobile number or include + and the country code.' : 'Nhập số di động Việt Nam hoặc số quốc tế có dấu + và mã quốc gia.'),
    email: !trimmedEmail
      ? (en ? 'Please enter your email.' : 'Vui lòng nhập email.')
      : trimmedEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
        ? ''
        : (en ? 'Enter a valid email.' : 'Vui lòng nhập email hợp lệ.'),
  };
}

export function holdState(hold: { bookingId: string; status: string; holdExpiresAt?: string; expiresAt?: string } | null, now = Date.now()) {
  if (!hold) return 'loading';
  const deadline = Date.parse(hold.holdExpiresAt || hold.expiresAt || '');
  if (hold.status !== 'HOLD' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(hold.bookingId) || !Number.isFinite(deadline)) return 'failed';
  return deadline <= now ? 'expired' : 'ready';
}

export function activeDispute(status?: string) {
  return status === 'OPEN' || status === 'UNDER_REVIEW';
}

export function disputeBlock(status: string, date?: string, time?: string, now = Date.now()) {
  if (!['CONFIRMED', 'COMPLETED', 'CHECKED_IN', 'NO_SHOW'].includes(status)) return 'status';
  // PBL6 runs the dispute clock in Asia/Ho_Chi_Minh. Never infer a date from a missing public slot.
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const midnight = Date.parse(date + 'T00:00:00+07:00');
  if (now >= midnight + 8 * 86400000) return 'expired';
  if (status === 'CHECKED_IN' || status === 'NO_SHOW') return;
  const start = time && /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(time)
    ? Date.parse(date + 'T' + time + '+07:00') : midnight;
  if (now < start) return 'early';
}
