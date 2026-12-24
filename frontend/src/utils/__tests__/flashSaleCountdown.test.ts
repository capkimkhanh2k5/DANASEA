import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFlashSaleCountdown,
  formatFlashSaleCompactLabel,
  getServerNowMs,
  isFlashSaleActive,
  isSameFlashSaleCountdownDisplay,
  resetServerClockOffset,
  resolveEarliestFlashSaleEndTime,
  resolveEarliestFutureEndTimeMs,
  subscribeFlashSaleTick,
  subscribeServerClockSync,
  syncServerClockFromHttpDate,
} from '../flashSaleCountdown.ts';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

test('formats 189 days 5 hours as months_days with 6 months and 9 remaining days', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const target = now + 189 * DAY + 5 * HOUR;
  const result = computeFlashSaleCountdown(target, now);

  assert.equal(result.mode, 'months_days');
  assert.equal(result.months, 6);
  assert.equal(result.remainingDays, 9);
  assert.equal(result.days, 189);
  assert.equal(result.hours, 5);
});

test('uses months_days at exact 30-day and 60-day boundaries', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');

  const m1 = computeFlashSaleCountdown(now + 30 * DAY, now);
  assert.equal(m1.mode, 'months_days');
  assert.equal(m1.months, 1);
  assert.equal(m1.remainingDays, 0);
  assert.equal(m1.days, 30);

  const m2 = computeFlashSaleCountdown(now + 60 * DAY, now);
  assert.equal(m2.mode, 'months_days');
  assert.equal(m2.months, 2);
  assert.equal(m2.remainingDays, 0);
  assert.equal(m2.days, 60);
});

test('uses days_only below 30 days at 29d 23h 59m 59s', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const result = computeFlashSaleCountdown(now + 29 * DAY + 23 * HOUR + 59 * MIN + 59 * SEC, now);

  assert.equal(result.mode, 'days_only');
  assert.equal(result.months, 0);
  assert.equal(result.remainingDays, 29);
  assert.equal(result.days, 29);
});

test('formats 352 hours (14d 16h) as days_only with 14 days', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const target = now + 352 * HOUR;
  const result = computeFlashSaleCountdown(target, now);

  assert.equal(result.mode, 'days_only');
  assert.equal(result.days, 14);
  assert.equal(result.hours, 16);
  assert.equal(result.minutes, 0);
  assert.equal(result.seconds, 0);
});

test('uses days_only at exact 7-day boundary', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const result = computeFlashSaleCountdown(now + 7 * DAY, now);

  assert.equal(result.mode, 'days_only');
  assert.equal(result.days, 7);
});

test('uses days_hours_minutes for 6d 23h 59m 59s', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const target = now + 6 * DAY + 23 * HOUR + 59 * MIN + 59 * SEC;
  const result = computeFlashSaleCountdown(target, now);

  assert.equal(result.mode, 'days_hours_minutes');
  assert.equal(result.days, 6);
  assert.equal(result.hours, 23);
  assert.equal(result.minutes, 59);
  assert.equal(result.seconds, 59);
});

test('uses days_hours_minutes at exact 1-day boundary', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const result = computeFlashSaleCountdown(now + 1 * DAY, now);

  assert.equal(result.mode, 'days_hours_minutes');
  assert.equal(result.days, 1);
  assert.equal(result.hours, 0);
  assert.equal(result.minutes, 0);
});

test('uses hours_minutes_seconds below 24 hours', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const target = now + 23 * HOUR + 59 * MIN + 59 * SEC;
  const result = computeFlashSaleCountdown(target, now);

  assert.equal(result.mode, 'hours_minutes_seconds');
  assert.equal(result.days, 0);
  assert.equal(result.hours, 23);
  assert.equal(result.minutes, 59);
  assert.equal(result.seconds, 59);
});

test('returns zeroed hours_minutes_seconds for expired or invalid targets', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');

  for (const target of [now, now - 5 * MIN, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
    const result = computeFlashSaleCountdown(target, now);
    assert.equal(result.mode, 'hours_minutes_seconds');
    assert.equal(result.days, 0);
    assert.equal(result.hours, 0);
    assert.equal(result.minutes, 0);
    assert.equal(result.seconds, 0);
    assert.equal(result.totalSeconds, 0);
  }
});

test('resolveEarliestFlashSaleEndTime picks earliest future endTime and ignores past/invalid values', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const earliest = resolveEarliestFlashSaleEndTime(
    [
      null,
      undefined,
      'not-a-date',
      '2026-12-22T09:00:00Z', // past
      '2026-12-22T10:00:00Z', // equal to now (expired)
      '2026-12-30T10:00:00Z',
      '2026-12-24T12:00:00Z', // earliest future
      '2027-01-05T00:00:00Z',
    ],
    now,
  );

  assert.equal(earliest, Date.parse('2026-12-24T12:00:00Z'));
  assert.equal(resolveEarliestFlashSaleEndTime(['2026-12-20T00:00:00Z', null], now), 0);
});

test('isSameFlashSaleCountdownDisplay compares only visible fields per mode', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');

  // months_days ignores hours/minutes/seconds changes within the same month/day
  const m6a = computeFlashSaleCountdown(now + 189 * DAY + 5 * HOUR, now);
  const m6b = computeFlashSaleCountdown(now + 189 * DAY + 1 * HOUR + 30 * SEC, now);
  const m6c = computeFlashSaleCountdown(now + 188 * DAY + 23 * HOUR, now);
  const m1 = computeFlashSaleCountdown(now + 30 * DAY, now);
  const d29 = computeFlashSaleCountdown(now + 29 * DAY + 23 * HOUR, now);
  assert.equal(isSameFlashSaleCountdownDisplay(m6a, m6b), true);
  assert.equal(isSameFlashSaleCountdownDisplay(m6a, m6c), false);
  assert.equal(isSameFlashSaleCountdownDisplay(m1, d29), false);

  // days_only ignores hours/minutes/seconds changes
  const d14a = computeFlashSaleCountdown(now + 14 * DAY + 16 * HOUR, now);
  const d14b = computeFlashSaleCountdown(now + 14 * DAY + 2 * HOUR + 10 * SEC, now);
  const d13 = computeFlashSaleCountdown(now + 13 * DAY + 23 * HOUR, now);
  assert.equal(isSameFlashSaleCountdownDisplay(d14a, d14b), true);
  assert.equal(isSameFlashSaleCountdownDisplay(d14a, d13), false);

  // days_hours_minutes ignores seconds changes
  const d2a = computeFlashSaleCountdown(now + 2 * DAY + 5 * HOUR + 10 * MIN + 40 * SEC, now);
  const d2b = computeFlashSaleCountdown(now + 2 * DAY + 5 * HOUR + 10 * MIN + 1 * SEC, now);
  const d2c = computeFlashSaleCountdown(now + 2 * DAY + 5 * HOUR + 9 * MIN + 59 * SEC, now);
  assert.equal(isSameFlashSaleCountdownDisplay(d2a, d2b), true);
  assert.equal(isSameFlashSaleCountdownDisplay(d2a, d2c), false);

  // hours_minutes_seconds compares seconds
  const h5a = computeFlashSaleCountdown(now + 5 * HOUR + 10 * MIN + 40 * SEC, now);
  const h5b = computeFlashSaleCountdown(now + 5 * HOUR + 10 * MIN + 39 * SEC, now);
  assert.equal(isSameFlashSaleCountdownDisplay(h5a, h5b), false);
  assert.equal(isSameFlashSaleCountdownDisplay(h5a, h5a), true);

  // Different modes are never equal
  assert.equal(isSameFlashSaleCountdownDisplay(d14a, d2a), false);
});

test('syncServerClockFromHttpDate adjusts getServerNowMs and ignores invalid dates', () => {
  resetServerClockOffset();
  const clientNow = Date.parse('2026-12-22T10:00:00Z');

  // Server is 5 minutes ahead of client
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 10:05:00 GMT', clientNow);
  assert.equal(getServerNowMs(clientNow), Date.parse('2026-12-22T10:05:00Z'));

  // Server is 3 minutes behind client
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 09:57:00 GMT', clientNow);
  assert.equal(getServerNowMs(clientNow), Date.parse('2026-12-22T09:57:00Z'));

  // Invalid date header leaves previous offset intact
  syncServerClockFromHttpDate('invalid-http-date', clientNow);
  assert.equal(getServerNowMs(clientNow), Date.parse('2026-12-22T09:57:00Z'));

  resetServerClockOffset();
  assert.equal(getServerNowMs(clientNow), clientNow);
});

test('syncServerClockFromHttpDate compensates half RTT, ignores cache/high-RTT, and notifies subscribers on shift', () => {
  resetServerClockOffset();
  const clientNow = Date.parse('2026-12-22T10:00:00Z');
  let syncCalls = 0;
  const unsubSync = subscribeServerClockSync(() => {
    syncCalls += 1;
  });

  // RTT 400ms -> +200ms compensation
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 10:05:00 GMT', clientNow, {
    rttMs: 400,
    ageSeconds: 0,
  });
  assert.equal(getServerNowMs(clientNow), Date.parse('2026-12-22T10:05:00.200Z'));
  assert.equal(syncCalls, 1);

  // Cached response (ageSeconds > 0 or fromCache: true) is ignored
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 10:20:00 GMT', clientNow, {
    rttMs: 100,
    ageSeconds: 12,
  });
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 10:20:00 GMT', clientNow, {
    fromCache: true,
  });
  assert.equal(getServerNowMs(clientNow), Date.parse('2026-12-22T10:05:00.200Z'));

  // High RTT (> 5000ms) is ignored
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 10:30:00 GMT', clientNow, {
    rttMs: 6500,
  });
  assert.equal(getServerNowMs(clientNow), Date.parse('2026-12-22T10:05:00.200Z'));

  // Small drift (< 1000ms) does not fire shift listeners
  syncServerClockFromHttpDate('Tue, 22 Dec 2026 10:05:00 GMT', clientNow, {
    rttMs: 600,
  });
  assert.equal(syncCalls, 1);

  unsubSync();
  resetServerClockOffset();
});

test('isFlashSaleActive and resolveEarliestFutureEndTimeMs handle active and expired timestamps', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  assert.equal(isFlashSaleActive('2026-12-22T10:00:01Z', now), true);
  assert.equal(isFlashSaleActive('2026-12-22T10:00:00Z', now), false);
  assert.equal(isFlashSaleActive('invalid', now), false);
  assert.equal(isFlashSaleActive(null, now), false);

  const sorted = [now - 1000, now, now + 5000, now + 20000];
  assert.equal(resolveEarliestFutureEndTimeMs(sorted, now), now + 5000);
  assert.equal(resolveEarliestFutureEndTimeMs([now - 1000, now], now), 0);
});

test('formatFlashSaleCompactLabel formats VI and EN strings for all modes and expired state', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');

  const monthsDays = computeFlashSaleCountdown(now + 189 * DAY + 5 * HOUR, now);
  assert.equal(formatFlashSaleCompactLabel(monthsDays, 'vi'), '6 tháng 9 ngày');
  assert.equal(formatFlashSaleCompactLabel(monthsDays, 'en'), '6mo 9d left');

  const oneMonth = computeFlashSaleCountdown(now + 30 * DAY, now);
  assert.equal(formatFlashSaleCompactLabel(oneMonth, 'vi'), 'Còn 1 tháng');
  assert.equal(formatFlashSaleCompactLabel(oneMonth, 'en'), '1 month left');

  const twoMonths = computeFlashSaleCountdown(now + 60 * DAY + 2 * HOUR, now);
  assert.equal(formatFlashSaleCompactLabel(twoMonths, 'vi'), 'Còn 2 tháng');
  assert.equal(formatFlashSaleCompactLabel(twoMonths, 'en'), '2 months left');

  const daysOnly = computeFlashSaleCountdown(now + 14 * DAY + 3 * HOUR, now);
  assert.equal(formatFlashSaleCompactLabel(daysOnly, 'vi'), 'Còn 14 ngày');
  assert.equal(formatFlashSaleCompactLabel(daysOnly, 'en'), '14 days left');

  const dhm = computeFlashSaleCountdown(now + 2 * DAY + 5 * HOUR + 7 * MIN, now);
  assert.equal(formatFlashSaleCompactLabel(dhm, 'vi'), '2 ngày 05h:07m');
  assert.equal(formatFlashSaleCompactLabel(dhm, 'en'), '2d 05h:07m');

  const hms = computeFlashSaleCountdown(now + 5 * HOUR + 9 * MIN + 4 * SEC, now);
  assert.equal(formatFlashSaleCompactLabel(hms, 'vi'), '05:09:04');
  assert.equal(formatFlashSaleCompactLabel(hms, 'en'), '05:09:04');

  const expired = computeFlashSaleCountdown(now - 1000, now);
  assert.equal(formatFlashSaleCompactLabel(expired, 'vi'), '');
  assert.equal(formatFlashSaleCompactLabel(expired, 'en'), '');
});

test('subscribeFlashSaleTick subscribes and unsubscribes cleanly without leaking timers', () => {
  let called = 0;
  const unsubA = subscribeFlashSaleTick(() => {
    called += 1;
  });
  const unsubB = subscribeFlashSaleTick(() => {
    called += 1;
  });

  unsubA();
  unsubB();
  // Calling unsubscribe twice is a safe no-op
  unsubA();
  assert.equal(called, 0);
});
