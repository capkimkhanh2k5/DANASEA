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

type MetricMode = 'revenue' | 'gmv';

function formatCompactAxis(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')} tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')} tr`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)} k`;
  return String(value);
}

export function RevenueChart({ points, loading, error, onRetry }: RevenueChartProps) {
  const [metricMode, setMetricMode] = useState<MetricMode>('revenue');
  const [showRefunds, setShowRefunds] = useState<boolean>(true);

  const totalRevenue = points.reduce((sum, p) => sum + p.revenue, 0);
  const totalGmv = points.reduce((sum, p) => sum + p.gmv, 0);
  const empty = points.every(
    p => p.revenue === 0 && p.gmv === 0 && p.commission === 0 && p.netPlatformRevenue === 0 && p.refunds === 0,
  );

  const option = useMemo<EChartsOption>(() => {
    const categories = points.map(p => shortDate(p.date));
    const metricLabel = metricMode === 'gmv' ? 'GMV toàn sàn' : 'Thực thu';
    const platformLineLabel = 'Doanh thu ròng';
    const line = {
      type: 'line',
      smooth: 0.25,
      smoothMonotone: 'x',
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 9,
      emphasis: { itemStyle: { borderColor: '#fff', borderWidth: 2 } },
    } as const;
    const barColor = metricMode === 'gmv' ? DANASEA_CHART_COLORS.teal : DANASEA_CHART_COLORS.primary;
    const teal = '#059669';
    const axisMin = points.every(
      p =>
        p[metricMode] >= 0
        && p.netPlatformRevenue >= 0
        && (!showRefunds || p.refunds >= 0),
    )
      ? 0 : undefined;
    const dateAxis = (limit: number) => ({
      axisLabel: { interval: Math.max(0, Math.ceil((points.length - 1) / (limit - 1)) - 1) },
    });
    const series: EChartsOption['series'] = [
      {
        name: metricLabel,
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 26,
        itemStyle: {
          color: barColor,
          borderRadius: [5, 5, 0, 0],
        },
        data: points.map(p => metricMode === 'gmv' ? p.gmv : p.revenue),
      },
      {
        ...line, name: platformLineLabel, yAxisIndex: 1,
        itemStyle: { color: teal },
        lineStyle: { width: 2.5 },
        data: points.map(p => p.netPlatformRevenue),
      },
    ];
    if (showRefunds) {
      series.push({
        ...line, name: 'Hoàn tiền', yAxisIndex: 0,
        itemStyle: { color: DANASEA_CHART_COLORS.rose },
        lineStyle: { width: 2, type: 'dashed' },
        data: points.map(p => p.refunds),
      });
    }

    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: {
          type: 'line', axis: 'x', label: { show: false },
          lineStyle: { color: '#A5B4FC', type: 'solid', width: 1.5 },
        },
        backgroundColor: '#fff',
        borderColor: '#E2E8F0',
        padding: [10, 12],
        extraCssText: 'border-radius:10px;box-shadow:0 4px 14px rgba(15,23,42,.12);',
        textStyle: { color: '#0F2430', fontSize: 13 },
        formatter: params => {
          if (!Array.isArray(params) || !params.length) return '';
          const point = points[params[0].dataIndex];
          if (!point) return '';
          const rows = [
            { label: 'GMV toàn sàn', value: point.gmv, color: DANASEA_CHART_COLORS.teal },
            { label: 'Thực thu', value: point.revenue, color: DANASEA_CHART_COLORS.primary },
            { label: 'Hoa hồng gộp', value: point.commission, color: '#0284C7' },
            ...(point.flashSaleSubsidy !== 0 ? [{ label: 'Trợ giá Flash Sale', value: -point.flashSaleSubsidy, color: '#D97706' }] : []),
            ...(point.platformVoucherSubsidy !== 0 ? [{ label: 'Voucher sàn', value: -point.platformVoucherSubsidy, color: '#D97706' }] : []),
            { label: 'Doanh thu ròng', value: point.netPlatformRevenue, color: point.netPlatformRevenue < 0 ? '#DC2626' : '#059669' },
            ...(showRefunds ? [{ label: 'Hoàn tiền', value: point.refunds, color: DANASEA_CHART_COLORS.rose }] : []),
          ].map(item => `
            <div style="display:flex;align-items:center;gap:6px;line-height:22px">
              <span style="width:8px;height:8px;border-radius:50%;background:${item.color}"></span>
              <span>${item.label}</span>
              <strong style="margin-left:auto;padding-left:14px;font-variant-numeric:tabular-nums">${formatVND(item.value)}</strong>
            </div>`);
          return `<div style="color:#475569;font-weight:600;margin-bottom:4px">${shortDate(point.date)}/${point.date.slice(0, 4)}</div>${rows.join('')}`;
        },
      },
      legend: {
        top: 0,
        left: 'center',
        itemGap: 14,
        itemWidth: 18,
        textStyle: { color: '#334155', fontSize: 13 },
      },
      media: [
        { query: { maxWidth: 450 }, option: { grid: { top: 84 }, xAxis: dateAxis(4) } },
        { query: { minWidth: 451, maxWidth: 840 }, option: { grid: { top: 58 }, xAxis: dateAxis(7) } },
        { query: { minWidth: 841 }, option: { grid: { top: 58 }, xAxis: dateAxis(12) } },
      ],
      grid: {
        top: 58,
        left: 56,
        right: 56,
        bottom: 28,
      },
      xAxis: {
        type: 'category',
        boundaryGap: true,
        data: categories,
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisLabel: { color: '#475569', fontSize: 12, interval: 'auto', hideOverlap: true, showMinLabel: true, showMaxLabel: true },
      },
      yAxis: [
        {
          type: 'value',
          min: axisMin,
          name: metricLabel,
          nameGap: 14,
          nameTextStyle: { color: '#475569', fontSize: 12, align: 'left' },
          splitLine: { lineStyle: { color: '#EEF2F7' } },
          axisLabel: { color: '#475569', fontSize: 12, formatter: (v: number) => formatCompactAxis(v) },
        },
        {
          type: 'value',
          min: axisMin,
          name: 'Doanh thu ròng',
          nameGap: 14,
          nameTextStyle: { color: '#047857', fontSize: 12, align: 'right' },
          splitLine: { show: false },
          axisLabel: { color: '#047857', fontSize: 12, formatter: (v: number) => formatCompactAxis(v) },
        },
      ],
      series,
    };
  }, [points, metricMode, showRefunds]);

  return (
    <section className="admin-card admin-dashboard-chart-block" aria-label="Biểu đồ xu hướng doanh thu và hoa hồng">
      <div className="admin-chart-header">
        <div>
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <TrendingUp size={17} strokeWidth={2.2} style={{ color: '#0B5D6F' }} aria-hidden="true" />
            Xu hướng doanh thu, hoa hồng & hoàn tiền
          </h2>
        </div>

        <div className="admin-chart-header-controls">
          <div className="admin-time-segmented" role="group" aria-label="Chỉ số cột chính">
            <button type="button" aria-pressed={metricMode === 'revenue'} onClick={() => setMetricMode('revenue')}>
              Thực thu
            </button>
            <button type="button" aria-pressed={metricMode === 'gmv'} onClick={() => setMetricMode('gmv')}>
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
              {metricMode === 'gmv' ? 'Tổng GMV kỳ' : 'Tổng thực thu kỳ'}
            </span>
            <strong className="admin-chart-total-value">
              {loading || error ? '—' : formatVND(metricMode === 'gmv' ? totalGmv : totalRevenue)}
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
            renderer="svg"
            option={option}
            className="w-full h-[300px]"
            ariaLabel={`Biểu đồ kết hợp doanh thu và hoa hồng ${points.length} ngày`}
          />
        </div>
      )}
    </section>
  );
}
