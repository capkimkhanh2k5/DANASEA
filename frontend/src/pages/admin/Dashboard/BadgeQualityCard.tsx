import { Link } from 'react-router-dom';
import { AlertCircle, AlertTriangle, Award, CheckCircle2, Info } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { BADGE_TIER_VALUES, getBadgeTierLabel, getBadgeTierTone } from '../../../utils/badgeTier';
import { getBadgeRiskAlertViewState, type BadgeRiskAlert, type VendorBadgeDistribution } from './dashboardModel';

interface BadgeQualityCardProps {
  distribution?: VendorBadgeDistribution | null;
  atRiskAlerts?: BadgeRiskAlert[] | null;
  loading: boolean;
}

export function BadgeQualityCard({ distribution, atRiskAlerts, loading }: BadgeQualityCardProps) {
  const totalVendors = distribution
    ? distribution.TOP_RATED + distribution.VERIFIED + distribution.NONE
    : 0;
  const alertState = getBadgeRiskAlertViewState(distribution, atRiskAlerts);

  return (
    <section className="admin-card admin-dashboard-ranking-block admin-badge-quality-card" aria-label="Uy tín đối tác và cảnh báo rớt hạng">
      <div className="admin-dashboard-block-header admin-badge-card-header">
        <div className="admin-badge-card-heading">
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Award size={17} strokeWidth={2.2} style={{ color: '#0B5D6F', flexShrink: 0 }} />
            <span>Uy tín đối tác</span>
          </h2>
          <p className="admin-dashboard-block-sub">
            Cơ cấu 3 hạng và cảnh báo rớt hạng
          </p>
        </div>
        <Link to="/admin/vendor-approval" className="admin-button admin-button--text admin-badge-manage-link">
          Quản lý đối tác
        </Link>
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang tải phân bổ huy hiệu đối tác…" />
      ) : !distribution ? (
        <AdminState
          compact
          kind="empty"
          title="Chưa có dữ liệu phân bổ huy hiệu"
          description="Hệ thống chưa tải được thống kê hạng uy tín đối tác từ máy chủ."
        />
      ) : (
        <div className="admin-badge-card-body">
          <div className="admin-badge-tier-grid">
            {BADGE_TIER_VALUES.slice().reverse().map((tier) => {
              const count = distribution[tier];
              const pct = totalVendors > 0 ? Math.round((count / totalVendors) * 100) : 0;
              return (
                <div key={tier} className="admin-badge-tier-box">
                  <AdminBadge tone={getBadgeTierTone(tier)}>{getBadgeTierLabel(tier)}</AdminBadge>
                  <div className="admin-badge-tier-metric">
                    <strong>{count}</strong>
                    <span>đối tác ({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="admin-badge-risk-section">
            <div className="admin-badge-risk-header">
              <span className="admin-badge-risk-title">
                <AlertTriangle size={14} style={{ color: alertState.kind === 'alerts' ? '#d97706' : '#64748b', flexShrink: 0 }} />
                <span>Cảnh báo nguy cơ rớt hạng ({alertState.countLabel})</span>
              </span>
              <span className="admin-badge-risk-rule">Ngưỡng: &lt; 4.65 sao hoặc hủy &gt; 15%</span>
            </div>

            {alertState.kind === 'error' ? (
              <div className="admin-badge-status-box admin-badge-status-box--error" role="status">
                <AlertCircle size={15} />
                <span>{alertState.message}</span>
              </div>
            ) : alertState.kind === 'alerts' ? (
              <ul className="admin-badge-risk-list">
                {alertState.alerts.map((alert) => (
                  <li key={`${alert.vendorId}-${alert.issueType}`} className="admin-badge-risk-item">
                    <div className="admin-badge-risk-item-top">
                      <strong>{alert.businessName}</strong>
                      <AdminBadge tone="amber">Nguy cơ rớt hạng</AdminBadge>
                    </div>
                    <span>{alert.message}</span>
                  </li>
                ))}
              </ul>
            ) : alertState.kind === 'no_top_rated' ? (
              <div className="admin-badge-status-box admin-badge-status-box--neutral" role="status">
                <Info size={15} />
                <span>{alertState.message}</span>
              </div>
            ) : (
              <div className="admin-badge-status-box admin-badge-status-box--ok" role="status">
                <CheckCircle2 size={15} />
                <span>{alertState.message}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
