import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contactErrors, holdState } from '../customerRules.ts';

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
