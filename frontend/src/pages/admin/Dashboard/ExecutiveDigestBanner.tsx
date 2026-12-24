import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgePercent,
  CircleDollarSign,
  RotateCcw,
  Store,
  Wallet,
} from 'lucide-react';
import { formatPeriodDelta } from '../../../utils/analyticsDateRange';
import { MetricInfoTooltip } from '../../../components/common/MetricInfoTooltip';
import { AnimatedKpiCounter } from './AnimatedKpiCounter';
import type { AdminOverviewTotals, DateRange, PeriodRevenueTotals } from './dashboardModel';
import './Dashboard.css';

function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '0 đ';
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

interface ExecutiveDigestBannerProps {
  range: DateRange;
  metrics: {
    gmv: number;
    revenue: number;
    commission: number;
    refunds: number;
    completed: number;
    bookings: number;
  };
  previousSummary?: PeriodRevenueTotals | null;
  adminTotals?: AdminOverviewTotals | null;
  loading?: boolean;
  unavailable?: boolean;
  demo?: boolean;
}

function DeltaPill({
  current,
  previous,
  inverse = false,
}: {
  current: number;
  previous?: number | null;
  inverse?: boolean;
}) {
  const delta = formatPeriodDelta(current, previous);
  if (!delta.label || delta.percentChange === null) {
    return <span className="admin-kpi-delta admin-kpi-delta--neutral">Chưa đủ dữ liệu kỳ trước</span>;
  }
  const isPositiveOutcome = inverse ? delta.percentChange <= 0 : delta.percentChange >= 0;
  const toneClass =
    delta.direction === 'flat'
      ? 'admin-kpi-delta--neutral'
      : isPositiveOutcome
        ? 'admin-kpi-delta--up'
        : 'admin-kpi-delta--down';
  const Icon = delta.percentChange < 0 ? ArrowDownRight : ArrowUpRight;

  return (
    <span className={`admin-kpi-delta ${toneClass}`}>
      <Icon size={12} aria-hidden="true" />
      <span>{delta.label}</span>
    </span>
  );
}

export const ExecutiveDigestBanner: React.FC<ExecutiveDigestBannerProps> = ({
  range,
  metrics,
  previousSummary = null,
  adminTotals = null,
  loading = false,
  unavailable = false,
  demo = false,
}) => {
  const demoQuery = demo ? '?demo=1' : '';
  const gmv = metrics.gmv;
  const collected = metrics.revenue;
  const commission = metrics.commission;
  const refunds = metrics.refunds || 0;
  const payout = collected - commission - refunds;
  const takeRate = collected > 0 ? ((commission / collected) * 100).toFixed(1) : '0.0';
  const completionRate = metrics.bookings > 0 ? ((metrics.completed / metrics.bookings) * 100).toFixed(1) : '0.0';

  const isFinancialUnavailable = loading || unavailable;
  const hasEcosystemTotals = adminTotals !== null && !loading;

  return (
    <section
      aria-label={`Tóm lược 5 chỉ số kinh doanh kỳ ${range.from} đến ${range.to}`}
      className="admin-digest-cards-grid admin-digest-cards-grid--five"
    >
      {/* Box 1: GMV */}
      <div className="admin-digest-card admin-digest-card--interactive">
        <div className="admin-digest-card-head" style={{ position: 'relative', zIndex: 2 }}>
          <div className="admin-digest-card-title">
            <CircleDollarSign size={15} style={{ color: '#0B5D6F' }} aria-hidden="true" />
            <span>GMV toàn sàn</span>
            <MetricInfoTooltip metricKey="GMV" align="left" />
          </div>
        </div>
        <div className="admin-digest-card-value">
          <AnimatedKpiCounter
            value={gmv}
            formatter={formatVnd}
            unavailable={isFinancialUnavailable}
          />
        </div>
        <div className="admin-digest-card-foot">
          {isFinancialUnavailable ? (
            <span className="admin-digest-card-sub">Chờ dữ liệu báo cáo</span>
          ) : (
            <DeltaPill current={gmv} previous={previousSummary?.gmv} />
          )}
          <Link to={`/admin/orders${demoQuery}`} className="admin-digest-card-link admin-digest-card-stretched-link">
            Đơn hàng
          </Link>
        </div>
      </div>

      {/* Box 2: Commission + Take Rate */}
      <div className="admin-digest-card admin-digest-card--interactive">
        <div className="admin-digest-card-head" style={{ position: 'relative', zIndex: 2 }}>
          <div className="admin-digest-card-title">
            <BadgePercent size={15} style={{ color: '#0284C7' }} aria-hidden="true" />
            <span>Hoa hồng sàn</span>
            <MetricInfoTooltip metricKey="COMMISSION" align="left" />
          </div>
          {!isFinancialUnavailable && (
            <span className="admin-digest-period-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <span>Take rate {takeRate}%</span>
              <MetricInfoTooltip metricKey="TAKE_RATE" align="right" />
            </span>
          )}
        </div>
        <div className="admin-digest-card-value" style={{ color: '#0284C7' }}>
          <AnimatedKpiCounter
            value={commission}
            formatter={formatVnd}
            unavailable={isFinancialUnavailable}
          />
        </div>
        <div className="admin-digest-card-foot">
          {isFinancialUnavailable ? (
            <span className="admin-digest-card-sub">Chờ dữ liệu báo cáo</span>
          ) : (
            <DeltaPill current={commission} previous={previousSummary?.commission} />
          )}
          <Link to={`/admin/reports${demoQuery}`} className="admin-digest-card-link admin-digest-card-stretched-link">
            Phân tích
          </Link>
        </div>
      </div>

      {/* Box 3: Net Vendor Payout */}
      <div className="admin-digest-card admin-digest-card--interactive">
        <div className="admin-digest-card-head" style={{ position: 'relative', zIndex: 2 }}>
          <div className="admin-digest-card-title">
            <Wallet size={15} style={{ color: '#059669' }} aria-hidden="true" />
            <span>Chi trả đối tác</span>
            <MetricInfoTooltip metricKey="NET_PAYOUT" align="left" />
          </div>
        </div>
        <div className="admin-digest-card-value" style={{ color: payout < 0 ? '#DC2626' : '#0f172a' }}>
          <AnimatedKpiCounter
            value={payout}
            formatter={formatVnd}
            unavailable={isFinancialUnavailable}
          />
        </div>
        <div className="admin-digest-card-foot">
          {isFinancialUnavailable ? (
            <span className="admin-digest-card-sub">Thực thu − Hoa hồng − Hoàn tiền</span>
          ) : (
            <DeltaPill current={payout} previous={previousSummary?.payout} />
          )}
          <Link to={`/admin/payouts${demoQuery}`} className="admin-digest-card-link admin-digest-card-stretched-link">
            Đối soát
          </Link>
        </div>
      </div>

      {/* Box 4: Refunds */}
      <div className="admin-digest-card admin-digest-card--interactive">
        <div className="admin-digest-card-head">
          <div className="admin-digest-card-title">
            <RotateCcw size={15} style={{ color: '#DC2626' }} aria-hidden="true" />
            <span>Tổng hoàn tiền</span>
          </div>
          {hasEcosystemTotals && adminTotals.pendingRefunds > 0 && (
            <span className="admin-digest-warn-pill">
              {adminTotals.pendingRefunds} chờ xử lý
            </span>
          )}
        </div>
        <div className="admin-digest-card-value" style={{ color: refunds > 0 ? '#DC2626' : '#0f172a' }}>
          <AnimatedKpiCounter
            value={refunds}
            formatter={formatVnd}
            unavailable={isFinancialUnavailable}
          />
        </div>
        <div className="admin-digest-card-foot">
          {isFinancialUnavailable ? (
            <span className="admin-digest-card-sub">Chờ dữ liệu hoàn tiền</span>
          ) : (
            <DeltaPill current={refunds} previous={previousSummary?.refunds} inverse />
          )}
          <Link to={`/admin/orders${demoQuery}`} className="admin-digest-card-link admin-digest-card-stretched-link">
            Chi tiết
          </Link>
        </div>
      </div>

      {/* Box 5: Ecosystem Activity */}
      <div className="admin-digest-card admin-digest-card--interactive">
        <div className="admin-digest-card-head">
          <div className="admin-digest-card-title">
            <Store size={15} style={{ color: '#475569' }} aria-hidden="true" />
            <span>Hệ sinh thái hoạt động</span>
          </div>
        </div>
        <div className="admin-digest-card-value">
          {hasEcosystemTotals ? (
            <>
              <AnimatedKpiCounter
                value={adminTotals.activeVendors}
                formatter={(n) => `${n}`}
                unavailable={false}
              />{' '}
              <span className="admin-digest-unit">đối tác</span>
              <span className="admin-digest-separator">·</span>
              <AnimatedKpiCounter
                value={adminTotals.activeServices}
                formatter={(n) => `${n}`}
                unavailable={false}
              />{' '}
              <span className="admin-digest-unit">dịch vụ</span>
            </>
          ) : (
            <span className="admin-digest-unit">{loading ? '—' : `Hoàn tất ${completionRate}%`}</span>
          )}
        </div>
        <div className="admin-digest-card-foot">
          <span className="admin-digest-card-sub">
            {hasEcosystemTotals
              ? `Hoàn tất ${completionRate}% · ${adminTotals.inProgressOrders} đơn đang xử lý`
              : `${metrics.completed}/${metrics.bookings} đơn hoàn tất`}
          </span>
          <Link to={`/admin/vendor-approval${demoQuery}`} className="admin-digest-card-link admin-digest-card-stretched-link">
            Đối tác
          </Link>
        </div>
      </div>
    </section>
  );
};
