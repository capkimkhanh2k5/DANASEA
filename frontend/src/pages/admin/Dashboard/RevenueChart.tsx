import { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { AdminState } from '../../../components/admin/AdminUI';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import { formatVND, shortDate, type DailyMetric } from './dashboardModel';

interface RevenueChartProps {
  points: DailyMetric[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

type BarMetricMode = 'revenue' | 'gmv';

function formatCompactAxis(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')} tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')} tr`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)} k`;
  return String(value);
}

export function RevenueChart({ points, loading, error, onRetry }: RevenueChartProps) {
  const [barMode, setBarMode] = useState<BarMetricMode>('revenue');
  const [showRefunds, setShowRefunds] = useState<boolean>(true);

  const totalRevenue = points.reduce((sum, p) => sum + p.revenue, 0);
  const totalGmv = points.reduce((sum, p) => sum + p.gmv, 0);
  const totalCommission = points.reduce((sum, p) => sum + p.commission, 0);
  const empty = points.every(p => p.revenue === 0 && p.gmv === 0 && p.commission === 0 && p.refunds === 0);

  const option = useMemo<EChartsOption>(() => {
    const categories = points.map(p => shortDate(p.date));
    const barLabel = barMode === 'gmv' ? 'GMV toàn sàn' : 'Thực thu';
    const barColor = barMode === 'gmv' ? DANASEA_CHART_COLORS.teal : DANASEA_CHART_COLORS.primary;
    const barValues = points.map(p => (barMode === 'gmv' ? p.gmv : p.revenue));
    const commissionValues = points.map(p => p.commission);
    const refundValues = points.map(p => p.refunds);

    const series: EChartsOption['series'] = [
      {
        name: barLabel,
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 26,
        itemStyle: {
          color: barColor,
          borderRadius: [5, 5, 0, 0],
        },
        data: barValues,
      },
      {
        name: 'Hoa hồng sàn',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbol: 'circle',
        symbolSize: points.length <= 14 ? 7 : 4,
        lineStyle: {
          width: 2.5,
          color: DANASEA_CHART_COLORS.emerald,
        },
        itemStyle: {
          color: DANASEA_CHART_COLORS.emerald,
        },
        data: commissionValues,
      },
    ];

    if (showRefunds) {
      series.push({
        name: 'Hoàn tiền',
        type: 'line',
        yAxisIndex: 0,
        smooth: true,
        symbol: 'diamond',
        symbolSize: 6,
        lineStyle: {
          width: 2,
          type: 'dashed',
          color: DANASEA_CHART_COLORS.rose,
        },
        itemStyle: {
          color: DANASEA_CHART_COLORS.rose,
        },
        data: refundValues,
      });
    }

    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'cross' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: '#334155',
        textStyle: { color: '#F8FAFC', fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const first = list[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? -1;
          const point = idx >= 0 ? points[idx] : undefined;
          if (!point) return '';
          return [
            `<div style="font-weight:700;margin-bottom:4px;">Ngày ${shortDate(point.date)}/${point.date.slice(0, 4)}</div>`,
            `<div>GMV: <strong>${formatVND(point.gmv)}</strong></div>`,
            `<div>Thực thu: <strong>${formatVND(point.revenue)}</strong></div>`,
            `<div>Hoa hồng sàn: <strong style="color:#34D399;">${formatVND(point.commission)}</strong></div>`,
            `<div>Hoàn tiền: <strong style="color:#FDA4AF;">${formatVND(point.refunds)}</strong></div>`,
          ].join('');
        },
      },
      legend: {
        top: 0,
        left: 'center',
        itemGap: 18,
        textStyle: { color: '#475569', fontSize: 12 },
      },
      grid: {
        top: 54,
        left: 56,
        right: 56,
        bottom: 28,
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
          name: barLabel,
          nameGap: 14,
          nameTextStyle: { color: '#64748B', fontSize: 11, align: 'left' },
          splitLine: { lineStyle: { color: '#F1F5F9' } },
          axisLabel: { color: '#64748B', fontSize: 11, formatter: (v: number) => formatCompactAxis(v) },
        },
        {
          type: 'value',
          name: 'Hoa hồng',
          nameGap: 14,
          nameTextStyle: { color: '#059669', fontSize: 11, align: 'right' },
          splitLine: { show: false },
          axisLabel: { color: '#059669', fontSize: 11, formatter: (v: number) => formatCompactAxis(v) },
        },
      ],
      series,
    };
  }, [points, barMode, showRefunds]);

  return (
    <section className="admin-card admin-dashboard-chart-block" aria-label="Biểu đồ xu hướng doanh thu và hoa hồng">
      <div className="admin-chart-header">
        <div>
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <TrendingUp size={17} strokeWidth={2.2} style={{ color: '#0B5D6F' }} aria-hidden="true" />
            Xu hướng doanh thu, hoa hồng & hoàn tiền
          </h2>
          <p className="admin-dashboard-block-sub">
            Đối chiếu theo ngày · Hoa hồng kỳ: {loading || error ? '—' : formatVND(totalCommission)}
          </p>
        </div>

        <div className="admin-chart-header-controls">
          <div className="admin-time-segmented" role="group" aria-label="Chỉ số cột chính">
            <button type="button" aria-pressed={barMode === 'revenue'} onClick={() => setBarMode('revenue')}>
              Thực thu
            </button>
            <button type="button" aria-pressed={barMode === 'gmv'} onClick={() => setBarMode('gmv')}>
              GMV
            </button>
          </div>
          <button
            type="button"
            className={`admin-filter-chip ${showRefunds ? 'admin-filter-chip--active' : ''}`}
            aria-pressed={showRefunds}
            onClick={() => setShowRefunds(prev => !prev)}
          >
            Hoàn tiền
          </button>
          <div className="admin-chart-total-highlight">
            <span className="admin-chart-total-label">
              {barMode === 'gmv' ? 'Tổng GMV kỳ' : 'Tổng thực thu kỳ'}
            </span>
            <strong className="admin-chart-total-value">
              {loading || error ? '—' : formatVND(barMode === 'gmv' ? totalGmv : totalRevenue)}
            </strong>
          </div>
        </div>
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang tải dữ liệu doanh thu…" />
      ) : error ? (
        <AdminState
          compact
          kind="error"
          title="Không tải được báo cáo doanh thu"
          description="Vui lòng kiểm tra kết nối và thử lại."
          action={<button type="button" className="admin-button" onClick={onRetry}>Thử lại</button>}
        />
      ) : empty ? (
        <AdminState
          compact
          kind="empty"
          title="Chưa phát sinh doanh thu trong kỳ"
          description="Không có giao dịch ghi nhận trong khoảng thời gian đã chọn."
        />
      ) : (
        <div className="admin-echart-container admin-echart-container--tall">
          <EChartBox
            option={option}
            className="w-full h-[270px]"
            ariaLabel={`Biểu đồ kết hợp doanh thu và hoa hồng ${points.length} ngày`}
          />
        </div>
      )}
    </section>
  );
}
