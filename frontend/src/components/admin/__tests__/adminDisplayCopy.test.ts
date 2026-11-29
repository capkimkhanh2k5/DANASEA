import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePrefixedDisplayCode } from '../adminDisplayCopy.ts';

describe('adminDisplayCopy — normalized # copy formatting', () => {
  test('ensures a single leading # across already-prefixed and unprefixed codes', () => {
    assert.equal(normalizePrefixedDisplayCode('ORD-1234ABCD'), '#ORD-1234ABCD');
    assert.equal(normalizePrefixedDisplayCode('#ORD-1234ABCD'), '#ORD-1234ABCD');
    assert.equal(normalizePrefixedDisplayCode('##SRV-088D874C'), '#SRV-088D874C');
    assert.equal(normalizePrefixedDisplayCode('  #VEN-BA010000-3  '), '#VEN-BA010000-3');
  });

  test('returns empty string for blank inputs', () => {
    assert.equal(normalizePrefixedDisplayCode(''), '');
    assert.equal(normalizePrefixedDisplayCode('   '), '');
    assert.equal(normalizePrefixedDisplayCode(null), '');
  });
});
