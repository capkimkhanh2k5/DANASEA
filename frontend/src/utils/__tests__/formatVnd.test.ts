import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatVnd } from '../formatVnd';

test('formats an exact VND amount and its symbol as one unit', () => {
  assert.equal(formatVnd(20_613_525), '20.613.525\u00a0₫');
  assert.equal(formatVnd(-999_999_999_999), '-999.999.999.999\u00a0₫');
  assert.equal(formatVnd(0), '0\u00a0₫');
  assert.equal(formatVnd(10000.6), '10.000,6\u00a0₫');
  assert.equal(formatVnd(10000.6, true), '10.001\u00a0₫');
  assert.equal(formatVnd(null), '—');
  assert.equal(formatVnd(Infinity), '—');
});
