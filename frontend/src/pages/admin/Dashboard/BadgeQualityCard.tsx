import { AdminDialog } from '../../../components/admin/AdminDialog';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, AlertTriangle, Award, CheckCircle2, ArrowUpRight, Info } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { BADGE_TIER_VALUES, getBadgeTierLabel, getBadgeTierTone } from '../../../utils/badgeTier';
import { getBadgeRiskAlertViewState, type BadgeRiskAlert, type VendorBadgeDistribution } from './dashboardModel';

interface BadgeQualityCardProps {
  distribution?: VendorBadgeDistribution | null;
  atRiskAlerts?: BadgeRiskAlert[] | null;
  allAlerts?: BadgeRiskAlert[] | null;
  loading: boolean;
}

type AlertFilter = 'ALL' | 'CRITICAL' | 'WARNING';

function getIssueMeta(issueType: string): { label: string; tone: 'rose' | 'amber' | 'neutral' } {
  switch (issueType.toUpperCase()) {
    case 'HIGH_CANCELLATION':
      return { label: 'Tỷ lệ hủy cao', tone: 'rose' };
    case 'OVERLOADED':
      return { label: 'Quá tải ≥ 95%', tone: 'amber' };
    case 'BADGE_AT_RISK':
      return { label: 'Nguy cơ rớt hạng', tone: 'amber' };
    case 'LOW_RATING':
      return { label: 'Đánh giá thấp', tone: 'rose' };
    case 'UNDERPERFORMING':
      return { label: 'Hiệu suất thấp', tone: 'neutral' };
    default:
      return { label: issueType, tone: 'neutral' };
  }
}

export function BadgeQualityCard({
  distribution,
  atRiskAlerts,
  allAlerts,
  loading,
}: BadgeQualityCardProps) {
  const [severityFilter, setSeverityFilter] = useState<AlertFilter>('ALL');

  const totalVendors = distribution
    ? distribution.TOP_RATED + distribution.VERIFIED + distribution.NONE
    : 0;
  const alertState = getBadgeRiskAlertViewState(distribution, atRiskAlerts);
  const consolidatedAlerts = allAlerts ?? atRiskAlerts ?? [];
  const hasServerAlertError = allAlerts == null && atRiskAlerts == null;

  const criticalCount = consolidatedAlerts.filter(a => a.severity === 'CRITICAL').length;
  const warningCount = consolidatedAlerts.filter(a => a.severity !== 'CRITICAL').length;

  const [expanded, setExpanded] = useState(false);
  const filteredAlerts = consolidatedAlerts.filter(alert => {
    if (severityFilter === 'CRITICAL') return alert.severity === 'CRITICAL';
    if (severityFilter === 'WARNING') return alert.severity !== 'CRITICAL';
    return true;
  }).sort((a, b) => Number(b.severity === 'CRITICAL') - Number(a.severity === 'CRITICAL'));

  const renderAlerts = (full: boolean) => (
          <div className="admin-badge-risk-section">
            <div className="admin-badge-risk-header">
              <span className="admin-badge-risk-title">
                <AlertTriangle
                  size={14}
                  style={{ color: consolidatedAlerts.length > 0 ? '#d97706' : '#64748b', flexShrink: 0 }}
                  aria-hidden="true"
                />
                <span>Trung tâm cảnh báo ({consolidatedAlerts.length})</span>
              </span>

              {consolidatedAlerts.length > 0 && (
                <div className="admin-alert-filter-group" role="group" aria-label="Lọc theo mức độ cảnh báo">
                  <button
                    type="button"
                    aria-pressed={severityFilter === 'ALL'}
                    onClick={() => setSeverityFilter('ALL')}
                  >
                    Tất cả ({consolidatedAlerts.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={severityFilter === 'CRITICAL'}
                    onClick={() => setSeverityFilter('CRITICAL')}
                  >
                    Nghiêm trọng ({criticalCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={severityFilter === 'WARNING'}
                    onClick={() => setSeverityFilter('WARNING')}
                  >
                    Cảnh báo ({warningCount})
                  </button>
                </div>
              )}
            </div>

            {hasServerAlertError ? (
              <div className="admin-badge-status-box admin-badge-status-box--error" role="status">
                <AlertCircle size={15} aria-hidden="true" />
                <span>{alertState.kind === 'error' ? alertState.message : 'Chưa thể tải dữ liệu cảnh báo từ máy chủ.'}</span>
              </div>
            ) : filteredAlerts.length > 0 ? (
              <ul className="admin-badge-risk-list">
                {(full ? filteredAlerts : filteredAlerts.slice(0, 3)).map((alert) => {
                  const issueMeta = getIssueMeta(alert.issueType);
                  const isCritical = alert.severity === 'CRITICAL';
                  const detail = alert.message
                    .replaceAll(alert.businessName || 'Đối tác', '')
                    .replaceAll('TOP_RATED', '')
                    .replace(/^Đối tác\s*['’”"]*\s*/i, '')
                    .replace(/^có nguy cơ rớt hạng\s*\(điểm TB:\s*(.+)\)$/i, 'Điểm trung bình $1')
                    .replace(/^(có )?tỷ lệ hủy đơn cao( bất thường)?:\s*/i, '')
                    .replace(/\d+(?:\.\d+)?(?=%|\/5)|(?<=\/)5\.0+\b/g, n => Number(n).toLocaleString('vi-VN'))
                    .trim();
                  return (
                    <li key={`${alert.vendorId}-${alert.issueType}`}>
                      <Link
                        to={alert.vendorId ? `/admin/reports?vendorId=${encodeURIComponent(alert.vendorId)}` : '/admin/reports'}
                        className={`admin-badge-risk-item ${isCritical ? 'admin-badge-risk-item--critical' : ''}`}
                      >
                        <div className="admin-badge-risk-item-top">
                          <strong>{alert.vendorId ? alert.businessName : 'Toàn sàn'}</strong>
                          <ArrowUpRight size={16} aria-hidden="true" />
                        </div>
                        <span className="admin-alert-detail">
                          <AdminBadge tone={issueMeta.tone}>{issueMeta.label}</AdminBadge>
                          {detail}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : consolidatedAlerts.length > 0 ? (
              <div className="admin-badge-status-box admin-badge-status-box--neutral" role="status">
                <Info size={15} aria-hidden="true" />
                <span>Không có cảnh báo nào thuộc bộ lọc đã chọn.</span>
              </div>
            ) : alertState.kind === 'no_top_rated' ? (
              <div className="admin-badge-status-box admin-badge-status-box--neutral" role="status">
                <Info size={15} aria-hidden="true" />
                <span>{alertState.message}</span>
              </div>
            ) : (
              <div className="admin-badge-status-box admin-badge-status-box--ok" role="status">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Tất cả đối tác đang duy trì vận hành ổn định (0 cảnh báo).</span>
              </div>
            )}
          </div>
  );

  return (
    <section className="admin-card admin-dashboard-ranking-block admin-badge-quality-card" aria-label="Sức khỏe đối tác và trung tâm cảnh báo">
      <div className="admin-dashboard-block-header admin-badge-card-header">
        <div className="admin-badge-card-heading">
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Award size={17} strokeWidth={2.2} style={{ color: '#0B5D6F', flexShrink: 0 }} aria-hidden="true" />
            <span>Sức khỏe & cảnh báo đối tác</span>
          </h2>
          <p className="admin-dashboard-block-sub">
            Cơ cấu 3 hạng uy tín & 3 loại cảnh báo vận hành
          </p>
        </div>
        <Link to="/admin/vendor-approval" className="admin-button admin-button--text admin-badge-manage-link">
          Quản lý đối tác
        </Link>
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang tải sức khỏe & cảnh báo đối tác…" />
      ) : !distribution && consolidatedAlerts.length === 0 ? (
        <AdminState
          compact
          kind="empty"
          title="Chưa có dữ liệu sức khỏe đối tác"
          description="Hệ thống chưa tải được thống kê hạng uy tín đối tác từ máy chủ."
        />
      ) : (
        <div className="admin-badge-card-body">
          {distribution && (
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
          )}

          {renderAlerts(false)}
          {filteredAlerts.length > 3 && (
            <button type="button" className="admin-button admin-button--text" onClick={() => setExpanded(true)}>
              Xem tất cả ({filteredAlerts.length})
            </button>
          )}
          <AdminDialog open={expanded} onClose={() => setExpanded(false)} title="Cảnh báo đối tác" variant="drawer">
            {expanded && renderAlerts(true)}
          </AdminDialog>
        </div>
      )}
    </section>
  );
}
