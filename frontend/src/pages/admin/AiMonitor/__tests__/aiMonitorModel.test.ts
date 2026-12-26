import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLatencyChartOption,
  buildRouteBreakdownOption,
  buildStabilityChartOption,
  buildUsageChartOption,
  formatAxisTokens,
  formatCompactNumber,
  formatLatency,
  getEventStatusMeta,
  getHealthMeta,
  getRouteLabel,
  getWindowLabel,
} from '../aiMonitorModel';

test('aiMonitorModel maps health, window, and event statuses accurately', () => {
  assert.deepEqual(getHealthMeta('UP'), { label: 'Hoạt động', tone: 'teal' });
  assert.deepEqual(getHealthMeta('DEGRADED'), { label: 'Suy giảm', tone: 'amber' });
  assert.deepEqual(getHealthMeta('DOWN'), { label: 'Ngừng phản hồi', tone: 'rose' });
  assert.deepEqual(getHealthMeta('DISABLED'), { label: 'Đã tắt', tone: 'neutral' });

  assert.equal(getWindowLabel('7d'), '7 ngày');
  assert.equal(getWindowLabel('30d'), '30 ngày');
  assert.equal(getWindowLabel('12m'), '12 tháng');

  assert.deepEqual(getEventStatusMeta('SUCCESS'), { label: 'Thành công', tone: 'teal' });
  assert.deepEqual(getEventStatusMeta('FALLBACK'), { label: 'Dự phòng', tone: 'amber' });
  assert.deepEqual(getEventStatusMeta('ERROR'), { label: 'Lỗi', tone: 'rose' });
  assert.deepEqual(getEventStatusMeta('QUYET_BUSY'), { label: 'Quyet bận', tone: 'amber' });
  assert.deepEqual(getEventStatusMeta('LOGGED'), { label: 'Ghi nhận', tone: 'neutral' });
});

test('aiMonitorModel formats latency, tokens, numbers, and route labels cleanly', () => {
  assert.equal(formatLatency(null), '—');
  assert.equal(formatLatency(240), '240 ms');
  assert.equal(formatLatency(1250), '1.25 s');
  assert.equal(formatCompactNumber(12500), '12.500');
  assert.equal(formatAxisTokens(0), '0');
  assert.equal(formatAxisTokens(650), '650');
  assert.equal(formatAxisTokens(56040), '56k');
  assert.equal(formatAxisTokens(1500000), '1.5M');
  assert.equal(getRouteLabel('llm_tools'), 'Gọi công cụ tra cứu AI');
  assert.equal(getRouteLabel('llm_text'), 'Hội thoại tạo văn bản AI');
  assert.equal(getRouteLabel('llm'), 'Xử lý hội thoại AI (LLM)');
  assert.equal(getRouteLabel('fast_path'), 'Phản hồi nhanh (luồng chuẩn)');
  assert.equal(getRouteLabel('fallback'), 'Phản hồi dự phòng (Fallback)');
  assert.equal(getRouteLabel('idempotent_replay'), 'Trả kết quả đã lưu (Idempotent)');
  assert.equal(getRouteLabel('relevance'), 'Kiểm tra độ liên quan câu hỏi');
  assert.equal(getRouteLabel('review'), 'Phân tích đánh giá khách hàng');
  assert.equal(getRouteLabel('copilot:admin'), 'Copilot Quản trị');
  assert.equal(getRouteLabel('assistant_chat'), 'Chat trợ lý khách hàng');
  assert.equal(getRouteLabel('custom_route'), 'custom_route');
});

test('aiMonitorModel builds usage, stability, latency, and top-8 sorted route chart options', () => {
  const sampleSeries = [
    {
      bucketStart: '2026-12-24T00:00:00Z',
      label: '24/12',
      requests: 12,
      errors: 1,
      fallbacks: 2,
      blockedOrBusy: 3,
      tokens: 24500,
      avgLatencyMs: 210,
      p50LatencyMs: 180,
      p95LatencyMs: 420,
      successRate: 91.7,
    },
    {
      bucketStart: '2026-12-25T00:00:00Z',
      label: '25/12',
      requests: 8,
      errors: 0,
      fallbacks: 0,
      blockedOrBusy: 0,
      tokens: 12400,
      avgLatencyMs: 130,
      p50LatencyMs: 120,
      p95LatencyMs: 250,
      successRate: 100,
    },
  ];

  const usage = buildUsageChartOption(sampleSeries);
  assert.deepEqual((usage.xAxis as { data: string[] }).data, ['24/12', '25/12']);
  const usageSeries = usage.series as Array<{ data: number[] }>;
  assert.equal(usageSeries.length, 3);
  assert.deepEqual(usageSeries[0].data, [12, 8]);
  assert.deepEqual(usageSeries[1].data, [3, 0]);
  assert.deepEqual(usageSeries[2].data, [24500, 12400]);

  const stability = buildStabilityChartOption(sampleSeries);
  assert.deepEqual((stability.xAxis as { data: string[] }).data, ['24/12', '25/12']);
  const stabilitySeries = stability.series as Array<{ data: number[] }>;
  assert.equal(stabilitySeries.length, 4);
  assert.deepEqual(stabilitySeries[0].data, [9, 8]);
  assert.deepEqual(stabilitySeries[1].data, [2, 0]);
  assert.deepEqual(stabilitySeries[2].data, [1, 0]);
  assert.deepEqual(stabilitySeries[3].data, [91.7, 100]);

  const latency = buildLatencyChartOption(sampleSeries);
  assert.deepEqual((latency.xAxis as { data: string[] }).data, ['24/12', '25/12']);
  const latencySeries = latency.series as Array<{ data: number[] }>;
  assert.equal(latencySeries.length, 3);
  assert.deepEqual(latencySeries[0].data, [420, 250]);
  assert.deepEqual(latencySeries[1].data, [180, 120]);
  assert.deepEqual(latencySeries[2].data, [210, 130]);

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
