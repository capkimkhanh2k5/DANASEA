import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkoutPathForHold,
  formatCountdown,
  holdDeadlineMillis,
  holdSecondsRemaining,
  resolveBookingHoldPhase,
  shortBookingCode,
} from '../bookingHold.ts';

const bookingId = '7a2f1c4d-1234-4abc-9def-0123456789ab';

test('builds the checkout route only for a valid booking id', () => {
  assert.equal(checkoutPathForHold(bookingId), `/checkout?bookingId=${bookingId}`);
  assert.equal(checkoutPathForHold(undefined), undefined);
  assert.equal(checkoutPathForHold('not-a-uuid'), undefined);
  assert.equal(checkoutPathForHold(`${bookingId}&x=1`), undefined);
});

test('computes hold countdown from backend holdExpiresAt', () => {
  const deadline = holdDeadlineMillis({ holdExpiresAt: '2026-12-05T10:05:00Z' });
  assert.equal(deadline, Date.parse('2026-12-05T10:05:00Z'));
  assert.equal(holdSecondsRemaining(deadline, Date.parse('2026-12-05T10:00:00Z')), 300);
  assert.equal(holdSecondsRemaining(deadline, Date.parse('2026-12-05T10:06:00Z')), 0);
  assert.equal(formatCountdown(300), '05:00');
  assert.equal(formatCountdown(65), '01:05');
});

test('ignores a missing or malformed holdExpiresAt', () => {
  assert.equal(holdDeadlineMillis({}), undefined);
  assert.equal(holdDeadlineMillis({ holdExpiresAt: 'garbage' }), undefined);
  assert.equal(holdSecondsRemaining(undefined, Date.now()), undefined);
});

test('shows a short readable hold code', () => {
  assert.equal(shortBookingCode(bookingId), '#7A2F1C4D');
});

test('resolves booking hold phase for active, paid, and expired states', () => {
  const future = '2026-12-05T10:05:00Z';
  const past = '2026-12-05T09:55:00Z';
  const now = Date.parse('2026-12-05T10:00:00Z');

  assert.equal(resolveBookingHoldPhase({ bookingStatus: 'CONFIRMED', holdExpiresAt: past }, now), 'paid');
  assert.equal(resolveBookingHoldPhase({ bookingStatus: 'CANCELLED', holdExpiresAt: future }, now), 'expired');
  assert.equal(resolveBookingHoldPhase({ bookingStatus: 'REJECTED', holdExpiresAt: future }, now), 'expired');
  assert.equal(resolveBookingHoldPhase({ bookingStatus: 'HOLD', holdExpiresAt: past }, now), 'expired');
  assert.equal(resolveBookingHoldPhase({ bookingStatus: 'HOLD', holdExpiresAt: future }, now), 'active');
  assert.equal(resolveBookingHoldPhase({ bookingStatus: 'PENDING_PAYMENT', holdExpiresAt: future }, now), 'active');
});
