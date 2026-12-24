import { useMemo } from 'react';
import { AlertTriangle, BarChart3 } from 'lucide-react';
import { AdminState } from '../../../components/admin/AdminUI';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import { formatNumber, shortDate, type DailyMetric } from './dashboardModel';

interface OrderOutcomeChartProps {
  points: DailyMetric[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

export function OrderOutcomeChart({ points, loading, error, onRetry }: OrderOutcomeChartProps) {
  const totalCompleted = points.reduce((sum, p) => sum + p.completed, 0);
  const totalInProgress = points.reduce(
    (sum, p) => sum + (p.inProgress ?? Math.max(0, p.bookings - p.completed - p.cancelled)),
    0,
  );
  const totalCancelled = points.reduce((sum, p) => sum + p.cancelled, 0);
  const totalAll = points.reduce((sum, p) => sum + p.bookings, 0) || totalCompleted + totalInProgress + totalCancelled;
  const cancellationRate = totalAll > 0 ? Math.round((totalCancelled / totalAll) * 1000) / 10 : 0;
  const allZero = totalAll === 0 && totalCompleted === 0 && totalCancelled === 0;

  const option = useMemo<EChartsOption>(() => {
    const categories = points.map(p => shortDate(p.date));
    const completedData = points.map(p => p.completed);
    const inProgressData = points.map(
      p => p.inProgress ?? Math.max(0, p.bookings - p.completed - p.cancelled),
    );
    const cancelledData = points.map(p => p.cancelled);
    const cancelRateData = points.map(p => {
      const denom = p.bookings || p.completed + (p.inProgress ?? 0) + p.cancelled;
      return denom > 0 ? Math.round((p.cancelled / denom) * 1000) / 10 : 0;
    });

    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: '#334155',
        textStyle: { color: '#F8FAFC', fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const first = list[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? -1;
          const p = idx >= 0 ? points[idx] : undefined;
          if (!p) return '';
          const inProg = p.inProgress ?? Math.max(0, p.bookings - p.completed - p.cancelled);
          const rate = cancelRateData[idx] ?? 0;
          return [
            `<div style="font-weight:700;margin-bottom:4px;">Ngày ${shortDate(p.date)}/${p.date.slice(0, 4)}</div>`,
            `<div style="color:#34D399;">Hoàn thành: <strong>${formatNumber(p.completed)}</strong> đơn</div>`,
            `<div style="color:#38BDF8;">Đang xử lý: <strong>${formatNumber(inProg)}</strong> đơn</div>`,
            `<div style="color:#FDA4AF;">Đã hủy: <strong>${formatNumber(p.cancelled)}</strong> đơn (${rate}%)</div>`,
          ].join('');
        },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: '#475569', fontSize: 11.5 },
      },
      grid: {
        top: 36,
        left: 42,
        right: 44,
        bottom: 26,
      },
      xAxis: {
        type: 'category',
        data: categories,
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisLabel: { color: '#64748B', fontSize: 11, hideOverlap: true },
      },
      yAxis: [
        {
          type: 'value',
          minInterval: 1,
          splitLine: { lineStyle: { color: '#F1F5F9' } },
          axisLabel: { color: '#64748B', fontSize: 11 },
        },
        {
          type: 'value',
          min: 0,
          max: 100,
          splitLine: { show: false },
          axisLabel: { color: '#DC2626', fontSize: 11, formatter: '{value}%' },
        },
      ],
      series: [
        {
          name: 'Hoàn thành',
          type: 'bar',
          stack: 'orders',
          barMaxWidth: 24,
          itemStyle: { color: DANASEA_CHART_COLORS.emerald },
          data: completedData,
        },
        {
          name: 'Đang xử lý',
          type: 'bar',
          stack: 'orders',
          barMaxWidth: 24,
          itemStyle: { color: DANASEA_CHART_COLORS.primary },
          data: inProgressData,
        },
        {
          name: 'Đã hủy',
          type: 'bar',
          stack: 'orders',
          barMaxWidth: 24,
          itemStyle: { color: DANASEA_CHART_COLORS.rose, borderRadius: [4, 4, 0, 0] },
          data: cancelledData,
        },
        {
          name: 'Tỷ lệ hủy (%)',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { width: 2, type: 'dotted', color: '#DC2626' },
          itemStyle: { color: '#DC2626' },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: '#D97706', type: 'dashed', width: 1.2 },
            label: {
              formatter: 'Ngưỡng 20%',
              color: '#B45309',
              fontSize: 10,
              position: 'insideEndTop',
            },
            data: [{ yAxis: 20 }],
          },
          data: cancelRateData,
        },
      ],
    };
  }, [points]);

  return (
    <section className="admin-card admin-dashboard-chart-block" aria-label="Biểu đồ kết quả đơn hàng">
      <div className="admin-chart-header">
        <div>
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BarChart3 size={17} strokeWidth={2.2} style={{ color: '#0284C7' }} aria-hidden="true" />
            Kết quả đơn hàng 3 trạng thái
          </h2>
          <p className="admin-dashboard-block-sub">Hoàn thành · Đang xử lý · Đã hủy & tỷ lệ hủy ngày</p>
        </div>

        <div className="admin-chart-total-highlight">
          <div className="admin-chart-legend-row">
            <span className="admin-legend-item">
              <span className="admin-legend-dot" style={{ backgroundColor: '#10B981' }} />
              Hoàn thành: <strong>{formatNumber(totalCompleted)}</strong>
            </span>
            <span className="admin-legend-item">
              <span className="admin-legend-dot" style={{ backgroundColor: '#0284C7' }} />
              Đang xử lý: <strong>{formatNumber(totalInProgress)}</strong>
            </span>
            <span className="admin-legend-item">
              <span className="admin-legend-dot" style={{ backgroundColor: '#F43F5E' }} />
              Hủy: <strong>{formatNumber(totalCancelled)}</strong>
            </span>
          </div>
          {!loading && !error && totalAll > 0 && (
            <span
              className={`admin-cancel-rate-badge ${
                cancellationRate > 20 ? 'admin-cancel-rate-badge--danger' : 'admin-cancel-rate-badge--ok'
              }`}
            >
              {cancellationRate > 20 && <AlertTriangle size={12} aria-hidden="true" />}
              Tỷ lệ hủy kỳ: {cancellationRate}%
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang tải dữ liệu đơn hàng…" />
      ) : error ? (
        <AdminState
          compact
          kind="error"
          title="Không tải được báo cáo đơn hàng"
          description="Vui lòng kiểm tra kết nối và thử lại."
          action={<button type="button" className="admin-button" onClick={onRetry}>Thử lại</button>}
        />
      ) : allZero ? (
        <AdminState
          compact
          kind="empty"
          title="Chưa có đơn hàng trong kỳ"
          description="Không phát sinh đơn hàng trong khoảng thời gian đã chọn."
        />
      ) : (
        <div className="admin-echart-container">
          <EChartBox
            option={option}
            className="w-full h-[240px]"
            ariaLabel={`Biểu đồ cột chồng kết quả đơn hàng ${points.length} ngày`}
          />
        </div>
      )}
    </section>
  );
}
