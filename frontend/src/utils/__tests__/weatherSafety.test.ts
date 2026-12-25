import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAdvanceSafetyState } from '../weatherSafety';

test('GREEN safe forecast allows booking without blocking', () => {
  const result = resolveAdvanceSafetyState({
    alertLevel: 'GREEN',
    safetyStatus: 'GREEN',
    isSafe: true,
    isProvisional: false,
    stale: false,
    summaryMessage: 'Biển êm, điều kiện thuận lợi.',
  });
  assert.deepEqual(result, {
    level: 'GREEN',
    isBlocked: false,
    reason: 'Biển êm, điều kiện thuận lợi.',
  });
});

test('YELLOW forecast warns with BE message and still allows booking', () => {
  const result = resolveAdvanceSafetyState({
    alertLevel: 'YELLOW',
    safetyStatus: 'YELLOW',
    isSafe: true,
    warningMessage: 'Gió nhẹ tăng vào chiều.',
  });
  assert.deepEqual(result, {
    level: 'YELLOW',
    isBlocked: false,
    reason: 'Gió nhẹ tăng vào chiều.',
  });
});

test('RED forecast blocks booking and returns BE reason', () => {
  const result = resolveAdvanceSafetyState({
    alertLevel: 'RED',
    safetyStatus: 'RED',
    isSafe: false,
    warningMessage: 'Sóng vượt ngưỡng an toàn 1.5 m.',
  });
  assert.deepEqual(result, {
    level: 'RED',
    isBlocked: true,
    reason: 'Sóng vượt ngưỡng an toàn 1.5 m.',
  });
});

test('UNKNOWN, provisional, stale, unsafe-without-GREEN, and null never default to GREEN', () => {
  assert.equal(resolveAdvanceSafetyState(null).level, 'UNKNOWN');
  assert.equal(resolveAdvanceSafetyState(undefined).level, 'UNKNOWN');

  assert.equal(
    resolveAdvanceSafetyState({ alertLevel: 'UNKNOWN', safetyStatus: 'UNKNOWN', isSafe: false }).level,
    'UNKNOWN'
  );
  assert.equal(
    resolveAdvanceSafetyState({ alertLevel: 'GREEN', isSafe: true, isProvisional: true }).level,
    'UNKNOWN'
  );
  assert.equal(
    resolveAdvanceSafetyState({ alertLevel: 'GREEN', isSafe: true, stale: true }).level,
    'UNKNOWN'
  );
  assert.equal(
    resolveAdvanceSafetyState({ alertLevel: '', isSafe: false }).level,
    'UNKNOWN'
  );
  assert.equal(
    resolveAdvanceSafetyState({ alertLevel: 'GREEN', safe: false }).level,
    'UNKNOWN'
  );
});

test('reason fallback priority follows warningMessage > summaryMessage > advisoryDetails > details > dataCoverageNote', () => {
  assert.equal(
    resolveAdvanceSafetyState({
      alertLevel: 'YELLOW',
      warningMessage: 'warning',
      summaryMessage: 'summary',
      advisoryDetails: ['advisory'],
      details: ['detail'],
      dataCoverageNote: 'coverage',
    }).reason,
    'warning'
  );
  assert.equal(
    resolveAdvanceSafetyState({
      alertLevel: 'YELLOW',
      summaryMessage: 'summary',
      advisoryDetails: ['advisory'],
      details: ['detail'],
      dataCoverageNote: 'coverage',
    }).reason,
    'summary'
  );
  assert.equal(
    resolveAdvanceSafetyState({
      alertLevel: 'YELLOW',
      advisoryDetails: ['adv 1', ' ', 'adv 2'],
      details: ['detail'],
      dataCoverageNote: 'coverage',
    }).reason,
    'adv 1 adv 2'
  );
  assert.equal(
    resolveAdvanceSafetyState({
      alertLevel: 'YELLOW',
      details: ['det 1', 'det 2'],
      dataCoverageNote: 'coverage',
    }).reason,
    'det 1 det 2'
  );
  assert.equal(
    resolveAdvanceSafetyState({
      alertLevel: 'UNKNOWN',
      dataCoverageNote: 'Out of 16-day forecast range.',
    }).reason,
    'Out of 16-day forecast range.'
  );
});
