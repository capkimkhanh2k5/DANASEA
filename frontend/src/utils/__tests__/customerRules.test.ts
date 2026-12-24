import { checkinFallback } from '../checkinFallback.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeDispute, contactErrors, disputeBlock, holdState, wishlistPrice } from '../customerRules.ts';
import type { ServiceSummaryDto } from '../../types/service';

test('vendor check-in fallback separates opening, deadline, ended and unrelated states', () => {
  assert.equal(checkinFallback('CHECKIN_NOT_OPEN', false), 'Chưa đến giờ check-in cho ca này.');
  assert.equal(checkinFallback('CHECKIN_CLOSED', false), 'Đã quá hạn check-in cho ca này.');
  assert.equal(checkinFallback('SLOT_ALREADY_CONCLUDED', true), 'The service slot has already ended.');
  assert.equal(checkinFallback('INVALID_CHECKIN_STATE', true), 'The current state does not allow check-in.');
  assert.equal(checkinFallback('UNKNOWN', false), undefined);
});

const now = Date.parse('2026-12-01T03:00:00Z');
test('checkout requires an identified, active hold with a future deadline', () => {
  const hold = { bookingId: '11111111-1111-4111-8111-111111111111', status: 'HOLD', expiresAt: new Date(now + 1).toISOString() };
  assert.equal(holdState(null, now), 'loading');
  assert.equal(holdState(hold, now), 'ready');
  assert.equal(holdState(hold, now + 1), 'expired');
  for (const change of [{ bookingId: '' }, { status: 'CANCELLED' }, { expiresAt: 'invalid' }]) {
    assert.equal(holdState({ ...hold, ...change }, now), 'failed');
  }
});
test('contact accepts Vietnamese names and rejects blank and malformed values', () => {
  assert.ok(Object.values(contactErrors('  ', 'xx', 'bad', false)).every(Boolean));
  assert.ok(Object.values(contactErrors(' Đỗ An ', '+84 912 345 678', ' an@example.org ', false)).every(v => !v));
});
test('checkout accepts Vietnamese mobiles and international numbers with a country code', () => {
  const error = (phone: string) => contactErrors('An', phone, 'an@example.org', false).phone;
  for (const phone of ["0312345678", "0512345678", "0712345678", "0812345678", "0912345678", "+84 912 345 678", "+1 (202) 555-0123", "+44 20 7946 0958"]) assert.equal(error(phone), '', phone);
  for (const phone of ["0212345678", "091234567", "09123456789", "+840912345678", "+84212345678", "+849123456789", "84912345678", "12025550123", "+012345678", "+1234567", "+1234567890123456"]) assert.ok(error(phone), phone);
});
test('wishlist displays only real discounts within the offer window', () => {
  const service = { price: 100, flashSales: [{ originalPrice: 100, salePrice: 80, remainingQuota: 1,
    availability: 'AVAILABLE', startsAt: '2026-12-01T02:00Z', endsAt: '2026-12-01T04:00Z' }] } as ServiceSummaryDto;
  assert.deepEqual(wishlistPrice(service, now), { price: 80, originalPrice: 100 });
  assert.deepEqual(wishlistPrice(service, now + 3600000), { price: 100, originalPrice: undefined });
  assert.deepEqual(wishlistPrice(undefined, now), {});
  assert.deepEqual(wishlistPrice({ ...service, price: 0 }, now), { price: 0 });
});
test('disputes follow Vietnam departure time and end after D+7', () => {
  for (const status of ['PENDING', 'CANCELLED', 'REFUNDED']) assert.equal(disputeBlock(status), 'status');
  const check = (instant: number) => disputeBlock('CONFIRMED', '2026-12-01', '10:00', instant);
  assert.equal(check(now - 1), 'early');
  assert.equal(check(now), undefined);
  const end = Date.parse('2026-12-09T00:00+07:00');
  assert.equal(check(end - 1), undefined);
  assert.equal(check(end), 'expired');
  assert.equal(disputeBlock('CHECKED_IN', '2026-12-01', '11:00', now), undefined);
  assert.equal(disputeBlock('COMPLETED'), undefined);
  assert.equal(activeDispute('OPEN'), true);
  assert.equal(activeDispute('UNDER_REVIEW'), true);
  assert.equal(activeDispute('RESOLVED_REJECTED'), false);
});
