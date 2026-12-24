import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Flame, ShieldAlert } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import { groupTopNWithOther } from '../../../utils/analyticsDateRange';
import {
  formatVND,
  type AdminFlashSaleSummary,
  type AdminPaymentTelemetry,
} from './dashboardModel';

interface PlatformDomainInsightsRowProps {
  paymentTelemetry?: AdminPaymentTelemetry | null;
  flashSaleSummary?: AdminFlashSaleSummary | null;
  loading: boolean;
  demo?: boolean;
}

const PROVIDER_LABELS: Record<string, string> = {
  VNPAY: 'VNPay',
  PAYPAL: 'PayPal',
  MOMO: 'MoMo',
  SEPAY: 'SePay',
  PAYOS: 'PayOS',
  ZALOPAY: 'ZaloPay',
  UNKNOWN: 'Cổng khác',
};

const GATEWAY_PALETTE = [
  DANASEA_CHART_COLORS.teal,
  DANASEA_CHART_COLORS.primary,
  DANASEA_CHART_COLORS.emerald,
  DANASEA_CHART_COLORS.amber,
] as const;

export const PlatformDomainInsightsRow: React.FC<PlatformDomainInsightsRowProps> = ({
  paymentTelemetry,
  flashSaleSummary,
  loading,
  demo = false,
}) => {
  const demoQuery = demo ? '?demo=1' : '';

  const gatewaySlices = useMemo(() => {
    const items = (paymentTelemetry?.providerBreakdown ?? []).filter((p) => p.amount > 0);
    if (items.length === 0) return [];
    const grouped = groupTopNWithOther(
      items,
      (p) => PROVIDER_LABELS[p.provider] || p.provider,
      (p) => p.amount,
      3,
      'Cổng khác',
    );
    return grouped.map((slice, idx) => ({
      name: slice.label,
      value: Math.round(slice.value),
      count: items
        .filter((p) => (PROVIDER_LABELS[p.provider] || p.provider) === slice.label)
        .reduce((s, p) => s + p.count, 0),
      color: slice.isOther ? '#64748B' : GATEWAY_PALETTE[idx % GATEWAY_PALETTE.length],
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
          const item = params as { name?: string; value?: number; percent?: number };
          return `<div><strong>${item.name || ''}</strong></div><div>${formatVND(item.value ?? 0)} (${item.percent ?? 0}%)</div>`;
        },
      },
      series: [
        {
          name: 'Cổng thanh toán',
          type: 'pie',
          radius: ['52%', '78%'],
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
            text: totalAmount >= 1_000_000 ? `${(totalAmount / 1_000_000).toFixed(1)}tr` : `${gatewaySlices.length} cổng`,
            fill: '#0F2430',
            font: '700 13px sans-serif',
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

  return (
    <div className="admin-dashboard-row-2">
      {/* Card 1: Payment Gateway Breakdown + Checkout Drop-off */}
      <section className="admin-card admin-dashboard-ranking-block" aria-label="Cổng thanh toán và chuyển đổi checkout">
        <div className="admin-dashboard-block-header">
          <div>
            <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CreditCard size={17} strokeWidth={2.2} style={{ color: '#0B5D6F', flexShrink: 0 }} aria-hidden="true" />
              <span>Cổng thanh toán & giữ chỗ</span>
            </h2>
            <p className="admin-dashboard-block-sub">
              Phân bổ dòng tiền qua cổng & tỷ lệ gián đoạn thanh toán
            </p>
          </div>
          <Link to={`/admin/orders${demoQuery}`} className="admin-button admin-button--text">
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
                  {expiredHoldCount} booking
                </strong>
              </div>
            </div>

            {gatewayChartOption ? (
              <div className="admin-domain-gateway-grid">
                <EChartBox
                  option={gatewayChartOption}
                  className="admin-domain-donut-box"
                  ariaLabel="Biểu đồ tỷ trọng doanh thu theo cổng thanh toán"
                />
                <div className="admin-domain-gateway-list">
                  {(paymentTelemetry.providerBreakdown ?? []).slice(0, 4).map((item, idx) => (
                    <div key={item.provider} className="admin-domain-gateway-row">
                      <span className="admin-domain-gateway-name">
                        <span
                          className="admin-domain-dot"
                          style={{ backgroundColor: GATEWAY_PALETTE[idx % GATEWAY_PALETTE.length] }}
                        />
                        <span>{PROVIDER_LABELS[item.provider] || item.provider}</span>
                      </span>
                      <span className="admin-domain-gateway-meta">
                        <strong>{formatVND(item.amount)}</strong>
                        <span>{item.count} đơn · {item.sharePercent}%</span>
                      </span>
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

      {/* Card 2: Flash Sale Sell-through + AI Risk Queue */}
      <section className="admin-card admin-dashboard-ranking-block" aria-label="Flash Sale biển và hàng đợi rủi ro AI">
        <div className="admin-dashboard-block-header">
          <div>
            <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Flame size={17} strokeWidth={2.2} style={{ color: '#D97706', flexShrink: 0 }} aria-hidden="true" />
              <span>Flash Sale & Kiểm duyệt rủi ro AI</span>
            </h2>
            <p className="admin-dashboard-block-sub">
              Tỷ lệ bán hết suất ưu đãi biển & hồ sơ cần Admin rà soát
            </p>
          </div>
          <Link to={`/admin/flash-sales${demoQuery}`} className="admin-button admin-button--text">
            Flash Sale
          </Link>
        </div>

        {loading ? (
          <AdminState compact kind="loading" title="Đang tải hiệu suất Flash Sale & AI…" />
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
                    <span>Tỷ lệ tiêu thụ suất (Sell-through)</span>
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

            <div className="admin-domain-risk-box">
              <div className="admin-domain-risk-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, color: '#0F2430' }}>
                  <ShieldAlert size={16} style={{ color: pendingRiskCasesCount > 0 ? '#D97706' : '#059669' }} aria-hidden="true" />
                  <span>Hàng đợi AI phát hiện rủi ro (NEEDS_REVIEW)</span>
                </span>
                <AdminBadge tone={pendingRiskCasesCount > 0 ? 'amber' : 'teal'}>
                  {pendingRiskCasesCount} hồ sơ
                </AdminBadge>
              </div>
              <p className="admin-domain-hint" style={{ margin: 0 }}>
                {pendingRiskCasesCount > 0
                  ? 'Có hồ sơ đánh dấu NEEDS_REVIEW cần Admin kiểm tra bằng chứng trước khi quyết định xử lý.'
                  : 'Hiện không có hồ sơ rủi ro nào đang tồn đọng chờ rà soát.'}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Link to={`/admin/disputes${demoQuery}`} className="admin-digest-card-link">
                  Mở trung tâm xử lý &rarr;
                </Link>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
