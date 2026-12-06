import type { BookingConfirmOutcome } from '../../services/aiService';

export const CHECKOUT_BOOKING_PARAM = 'bookingId';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Deadline of a booking hold as epoch milliseconds, or undefined when missing or invalid. */
export function holdDeadlineMillis(outcome: Pick<BookingConfirmOutcome, 'holdExpiresAt'>): number | undefined {
  const raw: unknown = outcome.holdExpiresAt;
  if (typeof raw !== 'string') return undefined;
  const millis = Date.parse(raw);
  return Number.isFinite(millis) ? millis : undefined;
}

export function holdSecondsRemaining(deadlineMillis: number | undefined, nowMillis: number): number | undefined {
  if (deadlineMillis === undefined) return undefined;
  return Math.max(0, Math.ceil((deadlineMillis - nowMillis) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Route to the real checkout page for an existing booking hold, or undefined if the id is unusable. */
export function checkoutPathForHold(bookingId: string | undefined): string | undefined {
  return bookingId && UUID_PATTERN.test(bookingId)
    ? `/checkout?${CHECKOUT_BOOKING_PARAM}=${encodeURIComponent(bookingId)}`
    : undefined;
}

export function shortBookingCode(bookingId: string): string {
  return `#${bookingId.slice(0, 8).toUpperCase()}`;
}

export type BookingHoldPhase = 'active' | 'paid' | 'expired';

export function resolveBookingHoldPhase(
  outcome: Pick<BookingConfirmOutcome, 'bookingStatus' | 'holdExpiresAt'>,
  nowMillis: number,
): BookingHoldPhase {
  const status = typeof outcome.bookingStatus === 'string' ? outcome.bookingStatus.toUpperCase() : '';
  if (status === 'CONFIRMED') return 'paid';
  if (status === 'CANCELLED' || status === 'REJECTED') return 'expired';
  const remaining = holdSecondsRemaining(holdDeadlineMillis(outcome), nowMillis);
  return remaining === 0 ? 'expired' : 'active';
}
