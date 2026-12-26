import type { EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import type { EngineHealthStatus, MonitorWindow, TimeBucket } from '../../../types/adminAiMonitor';

export type BadgeTone = 'teal' | 'amber' | 'rose' | 'neutral';

const ROUTE_LABELS: Record<string, string> = {
  llm_tools: 'Gọi công cụ tra cứu AI',
  llm_text: 'Hội thoại tạo văn bản AI',
  llm: 'Xử lý hội thoại AI (LLM)',
  fast_path: 'Phản hồi nhanh (luồng chuẩn)',
  fallback: 'Phản hồi dự phòng (Fallback)',
  idempotent_replay: 'Trả kết quả đã lưu (Idempotent)',
  assistant_chat: 'Chat trợ lý khách hàng',
  customer_copilot: 'Trợ lý khách hàng',
  vendor_copilot: 'Copilot Đối tác',
  admin_copilot: 'Copilot Quản trị',
  'copilot:customer': 'Trợ lý khách hàng',
  'copilot:vendor': 'Copilot Đối tác',
  'copilot:admin': 'Copilot Quản trị',
  moderation: 'Kiểm duyệt nội dung',
  relevance: 'Kiểm tra độ liên quan câu hỏi',
  intent: 'Phân loại ý định câu hỏi',
  service_category: 'Phân loại danh mục dịch vụ',
  review: 'Phân tích đánh giá khách hàng',
  complaint: 'Phân loại khiếu nại',
  risk: 'Đánh giá rủi ro giao dịch',
  chat: 'Nhật ký chat khách hàng',
  confirm_booking: 'Xác nhận đặt chỗ',
  search_knowledge: 'Tra cứu tri thức hệ thống',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const WINDOW_LABELS: Record<MonitorWindow, string> = {
  '7d': '7 ngày',
  '30d': '30 ngày',
  '12m': '12 tháng',
};

export function getWindowLabel(window: MonitorWindow): string {
  return WINDOW_LABELS[window] ?? '7 ngày';
}

export function getHealthMeta(status: EngineHealthStatus): { label: string; tone: BadgeTone } {
  switch (String(status).toUpperCase()) {
    case 'UP':
      return { label: 'Hoạt động', tone: 'teal' };
    case 'DEGRADED':
      return { label: 'Suy giảm', tone: 'amber' };
    case 'DOWN':
      return { label: 'Ngừng phản hồi', tone: 'rose' };
    case 'DISABLED':
      return { label: 'Đã tắt', tone: 'neutral' };
    default:
      return { label: String(status || 'Không rõ'), tone: 'neutral' };
  }
}

export function getEventStatusMeta(status: string): { label: string; tone: BadgeTone } {
  switch (String(status).toUpperCase()) {
    case 'SUCCESS':
      return { label: 'Thành công', tone: 'teal' };
    case 'FALLBACK':
      return { label: 'Dự phòng', tone: 'amber' };
    case 'ERROR':
      return { label: 'Lỗi', tone: 'rose' };
    case 'MODERATION_BLOCKED':
      return { label: 'Chặn kiểm duyệt', tone: 'amber' };
    case 'QUYET_BUSY':
      return { label: 'Quyet bận', tone: 'amber' };
    case 'QUYET_COOLDOWN':
      return { label: 'Tạm nghỉ Quyet', tone: 'rose' };
    case 'LOGGED':
      return { label: 'Ghi nhận', tone: 'neutral' };
    default:
      return { label: String(status || 'Không rõ'), tone: 'neutral' };
  }
}

export function getRouteLabel(route: string): string {
  if (!route) return 'Không rõ';
  return ROUTE_LABELS[route] ?? route;
}

export function formatLatency(latencyMs: number | null | undefined): string {
  if (latencyMs === null || latencyMs === undefined || !Number.isFinite(latencyMs)) {
    return '—';
  }
  const rounded = Math.max(0, Math.round(latencyMs));
  if (rounded >= 1000) {
    return `${(rounded / 1000).toFixed(2).replace(/\.00$/, '')} s`;
  }
  return `${rounded} ms`;
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '0';
  }
  return new Intl.NumberFormat('vi-VN').format(Math.round(value));
}

export function formatAxisTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(Math.round(value));
}

export function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function buildUsageChartOption(timeseries: TimeBucket[]): EChartsOption {
  const labels = timeseries.map((bucket) => bucket.label);
  const requests = timeseries.map((bucket) => bucket.requests);
  const blockedOrBusy = timeseries.map((bucket) => bucket.blockedOrBusy);
  const tokens = timeseries.map((bucket) => bucket.tokens);

  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
    },
    legend: {
      bottom: 0,
      textStyle: { fontSize: 12, color: '#525252' },
    },
    grid: {
      top: 22,
      right: 52,
      bottom: 38,
      left: 42,
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#595959', fontSize: 11 },
      axisLine: { lineStyle: { color: '#e3eaed' } },
    },
    yAxis: [
      {
        type: 'value',
        name: 'Lượt',
        nameTextStyle: { color: '#595959', fontSize: 11 },
        minInterval: 1,
        axisLabel: { color: '#595959', fontSize: 11 },
        splitLine: { lineStyle: { color: '#eef3f5' } },
      },
      {
        type: 'value',
        name: 'Token',
        nameTextStyle: { color: '#595959', fontSize: 11 },
        min: 0,
        axisLabel: { color: '#595959', fontSize: 11, formatter: formatAxisTokens },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: 'Lượt gọi',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: DANASEA_CHART_COLORS.teal, borderRadius: [4, 4, 0, 0] },
        data: requests,
      },
      {
        name: 'Chặn & Tắc nghẽn',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: DANASEA_CHART_COLORS.rose, borderRadius: [4, 4, 0, 0] },
        data: blockedOrBusy,
      },
      {
        name: 'Token LLM',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2.5, color: DANASEA_CHART_COLORS.primary },
        itemStyle: { color: DANASEA_CHART_COLORS.primary },
        areaStyle: { color: 'rgba(2, 132, 199, 0.12)' },
        data: tokens,
      },
    ],
  };
}

export function buildStabilityChartOption(timeseries: TimeBucket[]): EChartsOption {
  const labels = timeseries.map((bucket) => bucket.label);
  const successCalls = timeseries.map((bucket) =>
    Math.max(0, bucket.requests - bucket.errors - bucket.fallbacks),
  );
  const fallbacks = timeseries.map((bucket) => bucket.fallbacks);
  const errors = timeseries.map((bucket) => bucket.errors);
  const stability = timeseries.map((bucket) => bucket.successRate);

  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
    },
    legend: {
      bottom: 0,
      textStyle: { fontSize: 12, color: '#525252' },
    },
    grid: {
      top: 22,
      right: 48,
      bottom: 38,
      left: 42,
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#595959', fontSize: 11 },
      axisLine: { lineStyle: { color: '#e3eaed' } },
    },
    yAxis: [
      {
        type: 'value',
        name: 'Lượt',
        nameTextStyle: { color: '#595959', fontSize: 11 },
        minInterval: 1,
        axisLabel: { color: '#595959', fontSize: 11 },
        splitLine: { lineStyle: { color: '#eef3f5' } },
      },
      {
        type: 'value',
        min: 0,
        max: 100,
        interval: 25,
        axisLabel: { color: '#595959', fontSize: 11, formatter: '{value}%' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: 'Thành công',
        type: 'bar',
        stack: 'requests',
        barMaxWidth: 20,
        itemStyle: { color: DANASEA_CHART_COLORS.teal, borderRadius: [0, 0, 0, 0] },
        data: successCalls,
      },
      {
        name: 'Dự phòng',
        type: 'bar',
        stack: 'requests',
        barMaxWidth: 20,
        itemStyle: { color: DANASEA_CHART_COLORS.amber },
        data: fallbacks,
      },
      {
        name: 'Lỗi',
        type: 'bar',
        stack: 'requests',
        barMaxWidth: 20,
        itemStyle: { color: DANASEA_CHART_COLORS.rose, borderRadius: [4, 4, 0, 0] },
        data: errors,
      },
      {
        name: 'Độ ổn định (%)',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2.5, color: DANASEA_CHART_COLORS.emerald },
        itemStyle: { color: DANASEA_CHART_COLORS.emerald },
        data: stability,
      },
    ],
  };
}

export function buildLatencyChartOption(timeseries: TimeBucket[]): EChartsOption {
  const labels = timeseries.map((bucket) => bucket.label);
  const p95Values = timeseries.map((bucket) => bucket.p95LatencyMs);
  const p50Values = timeseries.map((bucket) => bucket.p50LatencyMs);
  const avgValues = timeseries.map((bucket) => bucket.avgLatencyMs);

  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line' },
    },
    legend: {
      bottom: 0,
      textStyle: { fontSize: 12, color: '#525252' },
    },
    grid: {
      top: 22,
      right: 18,
      bottom: 38,
      left: 56,
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#595959', fontSize: 11 },
      axisLine: { lineStyle: { color: '#e3eaed' } },
    },
    yAxis: {
      type: 'value',
      min: 0,
      axisLabel: { color: '#595959', fontSize: 11, formatter: '{value} ms' },
      splitLine: { lineStyle: { color: '#eef3f5' } },
    },
    series: [
      {
        name: 'Độ trễ p95',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2.5, color: DANASEA_CHART_COLORS.primary },
        itemStyle: { color: DANASEA_CHART_COLORS.primary },
        areaStyle: { color: 'rgba(2, 132, 199, 0.12)' },
        data: p95Values,
      },
      {
        name: 'Độ trễ p50',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2, color: DANASEA_CHART_COLORS.teal },
        itemStyle: { color: DANASEA_CHART_COLORS.teal },
        data: p50Values,
      },
      {
        name: 'Trung bình',
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 1.75, type: 'dashed', color: DANASEA_CHART_COLORS.slate },
        itemStyle: { color: DANASEA_CHART_COLORS.slate },
        data: avgValues,
      },
    ],
  };
}

export function buildRouteBreakdownOption(byRoute: Record<string, number>): EChartsOption {
  const sorted = Object.entries(byRoute || {})
    .filter(([, count]) => Number(count) > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .reverse();

  const labels = sorted.map(([route]) => getRouteLabel(route));
  const counts = sorted.map(([, count]) => count);

  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const item = Array.isArray(params) ? params[0] : params;
        const dataIndex =
          typeof item === 'object' && item !== null && 'dataIndex' in item
            ? Number((item as { dataIndex?: number }).dataIndex)
            : -1;
        const entry = sorted[dataIndex];
        if (!entry) return '';
        const [rawRoute, count] = entry;
        const label = getRouteLabel(rawRoute);
        const safeLabel = escapeHtml(label);
        const safeRaw = escapeHtml(rawRoute);
        return label === rawRoute
          ? `${safeLabel}<br/>Số lượt: <b>${formatCompactNumber(count)}</b>`
          : `${safeLabel}<br/><span style="color:#64748b;font-size:11px">Mã kỹ thuật: ${safeRaw}</span><br/>Số lượt: <b>${formatCompactNumber(count)}</b>`;
      },
    },
    grid: {
      top: 12,
      right: 24,
      bottom: 24,
      left: 225,
    },
    xAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: '#595959', fontSize: 11 },
      splitLine: { lineStyle: { color: '#eef3f5' } },
    },
    yAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#262626', fontSize: 12, width: 215, overflow: 'truncate' },
      axisLine: { lineStyle: { color: '#e3eaed' } },
    },
    series: [
      {
        name: 'Số lượt',
        type: 'bar',
        barMaxWidth: 20,
        itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [0, 4, 4, 0] },
        data: counts,
      },
    ],
  };
}
