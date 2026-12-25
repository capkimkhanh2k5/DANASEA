import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRouteBreakdownOption,
  buildTrafficChartOption,
  formatCompactNumber,
  formatLatency,
  getEventStatusMeta,
  getHealthMeta,
  getRouteLabel,
} from '../aiMonitorModel';

test('aiMonitorModel maps health and event statuses accurately', () => {
  assert.deepEqual(getHealthMeta('UP'), { label: 'Hoạt động', tone: 'teal' });
  assert.deepEqual(getHealthMeta('DEGRADED'), { label: 'Suy giảm', tone: 'amber' });
  assert.deepEqual(getHealthMeta('DOWN'), { label: 'Ngừng phản hồi', tone: 'rose' });
  assert.deepEqual(getHealthMeta('DISABLED'), { label: 'Đã tắt', tone: 'neutral' });

  assert.deepEqual(getEventStatusMeta('SUCCESS'), { label: 'Thành công', tone: 'teal' });
  assert.deepEqual(getEventStatusMeta('FALLBACK'), { label: 'Dự phòng', tone: 'amber' });
  assert.deepEqual(getEventStatusMeta('ERROR'), { label: 'Lỗi', tone: 'rose' });
  assert.deepEqual(getEventStatusMeta('QUYET_BUSY'), { label: 'Quyet bận', tone: 'amber' });
  assert.deepEqual(getEventStatusMeta('LOGGED'), { label: 'Ghi nhận', tone: 'neutral' });
});

test('aiMonitorModel formats latency, numbers, and route labels cleanly', () => {
  assert.equal(formatLatency(null), '—');
  assert.equal(formatLatency(240), '240 ms');
  assert.equal(formatLatency(1250), '1.25 s');
  assert.equal(formatCompactNumber(12500), '12.500');
  assert.equal(getRouteLabel('assistant_chat'), 'Chat khách hàng (LLM)');
  assert.equal(getRouteLabel('custom_route'), 'custom_route');
});

test('aiMonitorModel builds traffic and top-8 sorted route chart options', () => {
  const traffic = buildTrafficChartOption([
    { bucketStart: '2026-12-25T08:00:00Z', label: '15:00', requests: 12, errors: 1, fallbacks: 2, tokens: 900 },
    { bucketStart: '2026-12-25T09:00:00Z', label: '16:00', requests: 8, errors: 0, fallbacks: 0, tokens: 450 },
  ]);

  assert.equal((traffic.xAxis as { data: string[] }).data.length, 2);
  assert.equal((traffic.series as Array<{ data: number[] }>).length, 3);
  assert.deepEqual((traffic.series as Array<{ data: number[] }>)[0].data, [12, 8]);
  assert.deepEqual((traffic.series as Array<{ data: number[] }>)[2].data, [1, 0]);

  const manyRoutes: Record<string, number> = {
    r1: 1,
    r2: 2,
    r3: 3,
    r4: 4,
    r5: 5,
    r6: 6,
    r7: 7,
    r8: 8,
    r9: 9,
    r10: 10,
    zero_route: 0,
  };
  const breakdown = buildRouteBreakdownOption(manyRoutes);
  const categories = (breakdown.yAxis as { data: string[] }).data;
  const values = (breakdown.series as Array<{ data: number[] }>)[0].data;

  assert.equal(categories.length, 8);
  assert.deepEqual(values, [3, 4, 5, 6, 7, 8, 9, 10]);

  const emptyBreakdown = buildRouteBreakdownOption({});
  assert.deepEqual((emptyBreakdown.yAxis as { data: string[] }).data, []);
});
