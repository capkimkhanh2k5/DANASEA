import type { EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import type { EngineHealthStatus, TimeBucket } from '../../../types/adminAiMonitor';

export type BadgeTone = 'teal' | 'amber' | 'rose' | 'neutral';

const ROUTE_LABELS: Record<string, string> = {
  assistant_chat: 'Chat khách hàng (LLM)',
  customer_copilot: 'Trợ lý khách hàng',
  vendor_copilot: 'Copilot Đối tác',
  admin_copilot: 'Copilot Quản trị',
  moderation: 'Kiểm duyệt nội dung',
  intent: 'Phân loại ý định (Quyet)',
  service_category: 'Phân loại dịch vụ (Quyet)',
  review: 'Phân tích đánh giá (Quyet)',
  complaint: 'Phân loại khiếu nại (Quyet)',
  risk: 'Đánh giá rủi ro (Quyet)',
  chat: 'Nhật ký chat khách hàng',
  confirm_booking: 'Xác nhận đặt chỗ',
  search_knowledge: 'Tra cứu tri thức FTS',
};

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

export function buildTrafficChartOption(timeseries: TimeBucket[]): EChartsOption {
  const labels = timeseries.map((bucket) => bucket.label);
  const requests = timeseries.map((bucket) => bucket.requests);
  const errors = timeseries.map((bucket) => bucket.errors);
  const fallbacks = timeseries.map((bucket) => bucket.fallbacks);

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
      top: 16,
      right: 16,
      bottom: 36,
      left: 44,
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#595959', fontSize: 11 },
      axisLine: { lineStyle: { color: '#e3eaed' } },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: '#595959', fontSize: 11 },
      splitLine: { lineStyle: { color: '#eef3f5' } },
    },
    series: [
      {
        name: 'Tổng lượt gọi',
        type: 'bar',
        barMaxWidth: 22,
        itemStyle: { color: DANASEA_CHART_COLORS.teal, borderRadius: [4, 4, 0, 0] },
        data: requests,
      },
      {
        name: 'Dự phòng',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 6,
        lineStyle: { width: 2, color: DANASEA_CHART_COLORS.amber },
        itemStyle: { color: DANASEA_CHART_COLORS.amber },
        data: fallbacks,
      },
      {
        name: 'Lỗi',
        type: 'line',
        smooth: true,
        symbol: 'diamond',
        symbolSize: 6,
        lineStyle: { width: 2, color: DANASEA_CHART_COLORS.rose },
        itemStyle: { color: DANASEA_CHART_COLORS.rose },
        data: errors,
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
    },
    grid: {
      top: 12,
      right: 24,
      bottom: 24,
      left: 160,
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
      axisLabel: { color: '#262626', fontSize: 12, width: 150, overflow: 'truncate' },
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
