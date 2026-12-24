import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, Building2 } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { getBadgeTierLabel, getBadgeTierTone, isPublicBadgeVisible } from '../../../utils/badgeTier';
import { formatNumber, formatVND, type TopVendorItem } from './dashboardModel';

interface TopVendorsCardProps {
  vendors?: TopVendorItem[] | null;
  loading: boolean;
  rangeLabel: string;
  demo?: boolean;
}

export function TopVendorsCard({ vendors, loading, rangeLabel, demo = false }: TopVendorsCardProps) {
  const items = (vendors ?? []).filter(v => v.revenue > 0);
  const empty = !loading && items.length === 0;
  const demoSuffix = demo ? '&demo=1' : '';

  return (
    <section className="admin-card admin-dashboard-ranking-block" aria-label="Top 5 đối tác theo doanh thu">
      <div className="admin-dashboard-block-header">
        <div>
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Building2 size={17} strokeWidth={2.2} style={{ color: '#0B5D6F' }} aria-hidden="true" />
            Top 5 đối tác theo doanh thu
          </h2>
          <p className="admin-dashboard-block-sub">
            {rangeLabel} · Đóng góp thị phần, lấp đầy slot & tỷ lệ hủy · Nhấn để xem báo cáo đối tác
          </p>
        </div>
        <Link to={`/admin/reports${demo ? '?demo=1' : ''}`} className="admin-button admin-button--text">
          Xem toàn bộ đối tác
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang tải danh sách đối tác…" />
      ) : empty ? (
        <AdminState
          compact
          kind="empty"
          title="Chưa có phát sinh doanh thu đối tác"
          description="Chưa có đơn hàng hoàn thành nào từ đối tác trong khoảng thời gian đã chọn."
        />
      ) : (
        <div className="admin-ranking-list">
          {items.map((item, index) => {
            const rank = index + 1;
            const isTop1 = rank === 1;
            const hasHighCancel = (item.cancellationRate ?? 0) > 20;
            const isOverloaded = (item.slotOccupancyRate ?? 0) >= 95;

            return (
              <Link
                to={`/admin/reports?vendorId=${encodeURIComponent(item.vendorId)}${demoSuffix}`}
                className="admin-ranking-row admin-ranking-row--link"
                key={item.vendorId}
              >
                <div className="admin-ranking-row-top">
                  <div className="admin-ranking-identity">
                    <span
                      className={`admin-rank-badge ${isTop1 ? 'admin-rank-badge--first' : ''}`}
                      aria-label={`Thứ hạng ${rank}`}
                    >
                      #{rank}
                    </span>
                    <div className="admin-ranking-names">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <strong className="admin-ranking-title" title={item.vendorName}>
                          {item.vendorName}
                        </strong>
                        {isPublicBadgeVisible(item.badgeTier) && (
                          <AdminBadge tone={getBadgeTierTone(item.badgeTier)}>
                            {getBadgeTierLabel(item.badgeTier)}
                          </AdminBadge>
                        )}
                      </div>
                      <div className="admin-ranking-sub-chips">
                        <span>{formatNumber(item.completedOrders)} đơn hoàn thành</span>
                        <span>·</span>
                        <span className={isOverloaded ? 'admin-metric-chip--warn' : undefined}>
                          Lấp đầy: {item.slotOccupancyRate != null ? `${item.slotOccupancyRate}%` : '—'}
                        </span>
                        <span>·</span>
                        <span className={hasHighCancel ? 'admin-metric-chip--danger' : undefined}>
                          {hasHighCancel && <AlertTriangle size={11} aria-hidden="true" />}
                          Hủy: {item.cancellationRate != null ? `${item.cancellationRate}%` : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="admin-ranking-metric">
                    <strong className="admin-ranking-metric-num" style={{ color: '#0B5D6F' }}>
                      {formatVND(item.revenue)}
                    </strong>
                    <span className="admin-ranking-share-pill">
                      {item.sharePercent}% thị phần
                    </span>
                  </div>
                </div>

                <div className="admin-ranking-bar-track" aria-hidden="true">
                  <div
                    className="admin-ranking-bar-fill"
                    style={{
                      width: `${Math.min(100, Math.max(4, item.sharePercent))}%`,
                      backgroundColor: isTop1 ? '#0B5D6F' : '#2D8192',
                    }}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
