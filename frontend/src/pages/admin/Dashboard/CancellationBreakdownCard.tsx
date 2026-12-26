import { useMemo } from 'react';
import { CloudRain } from 'lucide-react';
import { AdminState } from '../../../components/admin/AdminUI';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import { formatNumber, type CancellationReasonItem } from './dashboardModel';

interface CancellationBreakdownCardProps {
  reasons?: CancellationReasonItem[] | null;
  totalCancelled: number;
  loading: boolean;
  error?: boolean;
  onRetry?: () => void;
}

function getReasonBarColor(reasonCode: string): string {
  switch (reasonCode) {
    case 'WEATHER':
    case 'BAD_WEATHER':
      return DANASEA_CHART_COLORS.primary;
    case 'VENDOR_FAULT':
    case 'VENDOR_CANCELLED':
      return DANASEA_CHART_COLORS.rose;
    case 'CUSTOMER_CANCEL':
    case 'CUSTOMER_REQUEST':
    case 'CUSTOMER_CANCELLED':
      return DANASEA_CHART_COLORS.amber;
    case 'DISPUTE':
    case 'COMPENSATION':
      return '#D97706';
    case 'PAYMENT_TIMEOUT':
      return '#0EA5E9';
    default:
      return DANASEA_CHART_COLORS.slate;
  }
}

export function CancellationBreakdownCard({
  reasons,
  totalCancelled,
  loading,
  error = false,
  onRetry,
}: CancellationBreakdownCardProps) {
  const items = reasons ?? [];
  const sortedAsc = useMemo(() => [...(reasons ?? [])].reverse(), [reasons]);

  const option = useMemo<EChartsOption>(() => {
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
          const item = idx >= 0 ? sortedAsc[idx] : undefined;
          if (!item) return '';
          return `<strong>${item.label}</strong><br/>Số đơn: <strong>${formatNumber(item.count)}</strong> (${item.sharePercent}%)`;
        },
      },
      media: [
        { query: { maxWidth: 480 }, option: { grid: { left: 105 }, yAxis: { axisLabel: { width: 92 } } } },
        { query: { minWidth: 481 }, option: { grid: { left: 165 }, yAxis: { axisLabel: { width: 152 } } } },
      ],
      grid: {
        top: 8,
        right: 84,
        bottom: 26,
        left: 165,
      },
      xAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: '#DFE7EE' } },
        axisLabel: { color: '#475569', fontSize: 12, hideOverlap: true },
      },
      yAxis: {
        type: 'category',
        data: sortedAsc.map(i => i.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#334155',
          fontSize: 12,
          width: 152,
          overflow: 'truncate',
        },
      },
      series: [
        {
          name: 'Đơn hủy',
          type: 'bar',
          barMaxWidth: 20,
          data: sortedAsc.map(item => ({
            value: item.count,
            itemStyle: {
              color: getReasonBarColor(item.reasonCode),
              borderRadius: [0, 5, 5, 0],
            },
          })),
          label: {
            show: true,
            position: 'right',
            color: '#334155',
            fontSize: 12,
            fontWeight: 600,
            formatter: (params: { dataIndex: number }) => {
              const item = sortedAsc[params.dataIndex];
              return item ? `${formatNumber(item.count)} (${item.sharePercent}%)` : '';
            },
          },
        },
      ],
    };
  }, [sortedAsc]);

  return (
    <section className="admin-card admin-dashboard-ranking-block" aria-label="Lý do hủy đơn toàn sàn">
      <div className="admin-dashboard-block-header">
        <div>
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CloudRain size={17} strokeWidth={2.2} style={{ color: '#0284C7' }} aria-hidden="true" />
            Lý do hủy đơn
          </h2>
        </div>
        <div className="admin-chart-total-highlight">
          <span className="admin-chart-total-label">Tổng đơn hủy</span>
          <strong className="admin-chart-total-value" style={{ color: totalCancelled > 0 ? '#DC2626' : '#059669' }}>
            {loading || error ? '—' : formatNumber(totalCancelled)}
          </strong>
        </div>
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang phân tích lý do hủy đơn…" />
      ) : error ? (
        <AdminState
          compact
          kind="error"
          title="Không tải được phân tích lý do hủy"
          action={onRetry ? <button type="button" className="admin-button" onClick={onRetry}>Thử lại</button> : undefined}
        />
      ) : items.length === 0 ? (
        <AdminState
          compact
          kind="empty"
          title="0 đơn hủy trong kỳ đã chọn"
          description="Hệ thống không ghi nhận đơn hủy nào trong khoảng thời gian này."
        />
      ) : (
        <div className="admin-echart-container admin-echart-fill">
          <EChartBox
            renderer="svg"
            option={option}
            className="admin-echart-plot"
            ariaLabel="Biểu đồ thanh ngang phân bổ lý do hủy đơn toàn sàn"
          />
        </div>
      )}
    </section>
  );
}
