import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDeparture } from '../orderDeparture.ts';

const departure = { slotId: 'current', date: '2026-12-28', startTime: '08:00:00', endTime: '10:00:00' };
test('uses the current slot and preserves historical local dates', () => {
  assert.equal(formatDeparture({ slotId: 'current', departure }, false), '08:00 – 10:00, 28/12/2026');
  assert.equal(formatDeparture({ departure: { ...departure, date: '2024-01-02' } }, false), '08:00 – 10:00, 02/01/2024');
});
test('never prints a slot code, mismatched time or invented end time', () => {
  for (const item of [{ slotId: 'SLOT-D2440515' }, { slotId: 'changed', departure },
    { departure: { ...departure, endTime: '' } }]) {
    assert.equal(formatDeparture(item, false), 'Chưa có thông tin');
  }
});
