import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Flame, ShieldAlert } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import {
  formatVND,
  type AdminFlashSaleSummary,
  type AdminPaymentTelemetry,
} from './dashboardModel';

interface PlatformDomainInsightsRowProps {
  paymentTelemetry?: AdminPaymentTelemetry | null;
  flashSaleSummary?: AdminFlashSaleSummary | null;
  paymentOnly?: boolean;
  loading: boolean;
}

const PROVIDER_LABELS: Record<string, string> = {
  VNPAY: 'VNPay',
  PAYPAL: 'PayPal',
  PAYOS: 'PayOS',
  ZALOPAY: 'ZaloPay',
};

const GATEWAY_PALETTE = [
  DANASEA_CHART_COLORS.teal,
  DANASEA_CHART_COLORS.primary,
  DANASEA_CHART_COLORS.emerald,
  DANASEA_CHART_COLORS.amber,
] as const;

export const PlatformDomainInsightsRow: React.FC<PlatformDomainInsightsRowProps> = ({
  paymentOnly,
  paymentTelemetry,
  flashSaleSummary,
  loading,
}) => {

  const gatewaySlices = useMemo(() => {
    const items = (paymentTelemetry?.providerBreakdown ?? [])
      .filter(item => item.amount > 0 && Object.hasOwn(PROVIDER_LABELS, item.provider));
    const total = items.reduce((sum, item) => sum + item.amount, 0);
    return items.map((item, index) => ({
      name: PROVIDER_LABELS[item.provider],
      value: item.amount,
      count: item.count,
      share: Math.round(item.amount / total * 1000) / 10,
      color: GATEWAY_PALETTE[index],
    }));
  }, [paymentTelemetry]);

  const gatewayChartOption = useMemo<EChartsOption | null>(() => {
    if (gatewaySlices.length === 0) return null;
    const totalAmount = gatewaySlices.reduce((s, item) => s + item.value, 0);
    return {
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: '#0F2430',
        borderWidth: 0,
        textStyle: { color: '#F8FAFC', fontSize: 12 },
        formatter: (params: unknown) => {
          const item = gatewaySlices[(params as { dataIndex: number }).dataIndex];
          return item ? `<strong>${item.name}</strong><br/>${formatVND(item.value)} · ${item.share}%` : '';
        },
      },
      series: [
        {
          name: 'Cổng thanh toán',
          type: 'pie',
          radius: ['61%', '96%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
          label: { show: false },
          data: gatewaySlices.map((s) => ({
            name: s.name,
            value: s.value,
            itemStyle: { color: s.color },
          })),
        },
      ],
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: 'center',
          style: {
            text: totalAmount >= 1_000_000 ? `${Number((totalAmount / 1_000_000).toFixed(2)).toLocaleString("vi-VN")} tr` : formatVND(totalAmount),
            fill: '#0F2430',
            font: '600 14px sans-serif',
            textAlign: 'center',
          },
        },
      ],
    };
  }, [gatewaySlices]);

  const totalAttempts = paymentTelemetry?.totalAttempts ?? 0;
  const failedCount = paymentTelemetry?.failedCount ?? 0;
  const failureRate = paymentTelemetry?.failureRate ?? 0;
  const expiredHoldCount = paymentTelemetry?.expiredHoldCount ?? 0;
  const pendingRiskCasesCount = paymentTelemetry?.pendingRiskCasesCount ?? 0;

  if (paymentOnly) return (
      <section className="admin-card admin-dashboard-ranking-block" aria-label="Cổng thanh toán và chuyển đổi checkout">
        <div className="admin-dashboard-block-header">
          <div>
            <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CreditCard size={17} strokeWidth={2.2} style={{ color: '#0B5D6F', flexShrink: 0 }} aria-hidden="true" />
              <span>Cổng thanh toán & giữ chỗ</span>
            </h2>
          </div>
          <Link to="/admin/orders" className="admin-button admin-button--text">
            Đơn hàng
          </Link>
        </div>

        {loading ? (
          <AdminState compact kind="loading" title="Đang tải dữ liệu cổng thanh toán…" />
        ) : !paymentTelemetry ? (
          <AdminState
            compact
            kind="empty"
            title="Chưa có dữ liệu cổng thanh toán"
            description="Máy chủ chưa trả về chi tiết giao dịch theo từng cổng trong kỳ này."
          />
        ) : (
          <div className="admin-domain-stack">
            <div className="admin-domain-metrics-strip">
              <div className="admin-domain-stat-box">
                <span className="admin-domain-stat-label">Lượt thanh toán</span>
                <strong className="admin-domain-stat-value">{totalAttempts.toLocaleString('vi-VN')}</strong>
              </div>
              <div className="admin-domain-stat-box">
                <span className="admin-domain-stat-label">Tỷ lệ lỗi cổng</span>
                <strong
                  className="admin-domain-stat-value"
                  style={{ color: failureRate >= 10 ? '#DC2626' : '#0F2430' }}
                >
                  {failureRate}% ({failedCount})
                </strong>
              </div>
              <div className="admin-domain-stat-box">
                <span className="admin-domain-stat-label">Giữ chỗ hết hạn</span>
                <strong
                  className="admin-domain-stat-value"
                  style={{ color: expiredHoldCount > 0 ? '#D97706' : '#0F2430' }}
                >
                  {expiredHoldCount} lượt
                </strong>
              </div>
            </div>

            {gatewayChartOption ? (
              <div className="admin-domain-gateway-grid">
                <EChartBox
                  renderer="svg"
                  option={gatewayChartOption}
                  className="admin-domain-donut-box"
                  ariaLabel="Biểu đồ tỷ trọng doanh thu theo cổng thanh toán"
                />
                <div className="admin-domain-gateway-list">
                  {gatewaySlices.map((item) => (
                    <div key={item.name} className="admin-domain-gateway-row">
                      <span className="admin-domain-gateway-name">
                        <span
                          className="admin-domain-dot"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>{item.name}</span>
                      </span>
                      <strong>{formatVND(item.value)}</strong>
                      <span>{item.count} lượt</span>
                      <span>{item.share}%</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="admin-domain-empty-box">
                Chưa phát sinh giao dịch thành công qua cổng thanh toán trong kỳ này.
              </div>
            )}
          </div>
        )}
      </section>
  );

  return (
    <div className="admin-dashboard-row-2 admin-dashboard-even admin-dashboard-final">
      <section className="admin-card admin-dashboard-ranking-block" aria-label="Flash Sale">
        <div className="admin-dashboard-block-header">
          <div>
            <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Flame size={17} strokeWidth={2.2} style={{ color: '#D97706', flexShrink: 0 }} aria-hidden="true" />
              <span>Flash Sale</span>
            </h2>
          </div>
          <Link to="/admin/flash-sales" className="admin-button admin-button--text">
            Flash Sale
          </Link>
        </div>

        {loading ? (
          <AdminState compact kind="loading" title="Đang tải hiệu suất Flash Sale…" />
        ) : (
          <div className="admin-domain-stack">
            {flashSaleSummary ? (
              <div className="admin-domain-flash-box">
                <div className="admin-domain-flash-head">
                  <span style={{ fontWeight: 700, fontSize: 13, color: '#0F2430' }}>
                    Chiến dịch Flash Sale
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <AdminBadge tone="teal">{flashSaleSummary.activeCount} đang mở</AdminBadge>
                    {flashSaleSummary.draftCount > 0 && (
                      <AdminBadge tone="neutral">{flashSaleSummary.draftCount} bản nháp</AdminBadge>
                    )}
                  </div>
                </div>

                <div className="admin-domain-progress-row">
                  <div className="admin-domain-progress-label">
                    <span>Tỷ lệ suất đã bán</span>
                    <strong>
                      {flashSaleSummary.consumedQuantity}/{flashSaleSummary.activeQuota} suất ({flashSaleSummary.sellThroughRate}%)
                    </strong>
                  </div>
                  <div className="admin-progress-track">
                    <div
                      className="admin-progress-fill admin-progress-fill--teal"
                      style={{ width: `${Math.min(100, flashSaleSummary.sellThroughRate)}%` }}
                    />
                  </div>
                  {flashSaleSummary.reservedQuantity > 0 && (
                    <span className="admin-domain-hint">
                      Đang giữ chỗ chờ thanh toán: {flashSaleSummary.reservedQuantity} suất
                    </span>
                  )}
                </div>

                <div className="admin-domain-progress-row">
                  <div className="admin-domain-progress-label">
                    <span>Ngân sách trợ giá đã dùng</span>
                    <strong>
                      {formatVND(flashSaleSummary.consumedBudget)} / {formatVND(flashSaleSummary.activeBudget)} ({flashSaleSummary.budgetUtilizationRate}%)
                    </strong>
                  </div>
                  <div className="admin-progress-track">
                    <div
                      className="admin-progress-fill admin-progress-fill--sky"
                      style={{ width: `${Math.min(100, flashSaleSummary.budgetUtilizationRate)}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="admin-domain-empty-box">
                Chưa có dữ liệu chiến dịch Flash Sale từ máy chủ.
              </div>
            )}

          </div>
        )}
      </section>
      <section className="admin-card admin-dashboard-ranking-block" aria-label="Cảnh báo rủi ro từ AI">
        <h2 className="admin-dashboard-block-title admin-risk-heading">
          <ShieldAlert size={17} color="#0B5D6F" aria-hidden="true" />
          Cảnh báo rủi ro từ AI
        </h2>
        {loading ? <AdminState compact kind="loading" title="Đang tải…" /> : !paymentTelemetry ? (
          <AdminState compact kind="error" title="Không tải được dữ liệu rủi ro" />
        ) : (
          <div className="admin-risk-summary">
            <AdminBadge tone={pendingRiskCasesCount > 0 ? 'amber' : 'teal'}>
              {pendingRiskCasesCount} hồ sơ
            </AdminBadge>
            <span>{pendingRiskCasesCount > 0 ? 'Chờ kiểm tra bằng chứng' : 'Không có hồ sơ chờ xử lý'}</span>
            <Link to="/admin/ai-monitor" className="admin-digest-card-link">Mở trung tâm xử lý &rarr;</Link>
          </div>
        )}
      </section>
    </div>
  );
};
