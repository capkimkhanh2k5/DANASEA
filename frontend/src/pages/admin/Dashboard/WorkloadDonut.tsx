import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Clock3 } from 'lucide-react';
import { AdminState } from '../../../components/admin/AdminUI';
import { formatNumber, formatWorkloadPercent, type OperationCounts, workloadGroups } from './dashboardModel';

interface WorkloadDonutProps {
  counts?: OperationCounts;
  loading: boolean;
  demo?: boolean;
}

export function WorkloadDonut({ counts, loading, demo = false }: WorkloadDonutProps) {
  const navigate = useNavigate();

  const href = (path: string) => `${path}${demo ? '?demo=1' : ''}`;

  const groups = workloadGroups
    .map(g => {
      const raw = counts ? counts[g.key] : null;
      const isUnknown = raw === null || raw === undefined;
      return {
        ...g,
        count: isUnknown ? 0 : raw,
        isUnknown,
      };
    })
    .sort((a, b) => {
      if (a.count > 0 !== b.count > 0) return a.count > 0 ? -1 : 1;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return b.count - a.count;
    });

  const totalCount = groups.reduce((sum, g) => sum + g.count, 0);
  const unknownGroups = groups.filter(g => g.isUnknown);
  const anyUnknown = !counts || unknownGroups.length > 0;
  const allZero = !anyUnknown && totalCount === 0;
  const maxItemCount = Math.max(1, ...groups.map(g => g.count));

  return (
    <section className="admin-card admin-dashboard-workload-block" aria-label="Hàng đợi công việc ưu tiên">
      <div className="admin-dashboard-block-header">
        <div>
          <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock3 size={17} strokeWidth={2.2} style={{ color: '#0B5D6F' }} aria-hidden="true" />
            Hàng đợi công việc ưu tiên
          </h2>
          <p className="admin-dashboard-block-sub">
            6 hàng đợi vận hành sắp theo SLA xử lý · Nhấn để mở
          </p>
        </div>
        {!loading && (
          <div className="admin-queue-total-pill">
            <strong>{anyUnknown ? `${formatNumber(totalCount)}+` : formatNumber(totalCount)}</strong>
            <span>mục chờ</span>
          </div>
        )}
      </div>

      {loading ? (
        <AdminState compact kind="loading" title="Đang kiểm tra công việc tồn đọng…" />
      ) : allZero ? (
        <AdminState
          compact
          kind="empty"
          title="Không có công việc đang chờ"
          description="Tất cả khiếu nại, hoàn tiền, dịch vụ, đối tác và quyết toán đã được xử lý xong."
        />
      ) : (
        <div className="admin-priority-queue-list" role="list" aria-label="Chi tiết 6 nhóm công việc chờ xử lý">
          {groups.map(item => {
            const pct = formatWorkloadPercent(item.count, totalCount);
            const barWidth = item.count > 0 ? Math.max(8, Math.round((item.count / maxItemCount) * 100)) : 0;
            const slaTone =
              item.priority === 1
                ? 'admin-sla-pill--urgent'
                : item.priority === 2
                  ? 'admin-sla-pill--normal'
                  : 'admin-sla-pill--routine';

            return (
              <button
                key={item.key}
                type="button"
                role="listitem"
                className="admin-priority-queue-row"
                onClick={() => navigate(href(item.path))}
                title={`${item.actionLabel} (${item.isUnknown ? 'Chưa xác định' : `${item.count} mục`})`}
              >
                <div className="admin-priority-queue-top">
                  <div className="admin-priority-queue-left">
                    <span
                      className="admin-legend-dot"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span className="admin-priority-queue-name">{item.label}</span>
                    <span className={`admin-sla-pill ${slaTone}`}>{item.slaLabel}</span>
                  </div>
                  <div className="admin-priority-queue-right">
                    <strong className="admin-priority-queue-count">
                      {item.isUnknown ? '—' : formatNumber(item.count)}
                    </strong>
                    <span className="admin-priority-queue-pct">
                      {item.isUnknown ? 'Chưa rõ' : `${pct}%`}
                    </span>
                    <ArrowUpRight size={14} className="admin-priority-queue-arrow" aria-hidden="true" />
                  </div>
                </div>
                <div className="admin-priority-bar-track" aria-hidden="true">
                  <div
                    className="admin-priority-bar-fill"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </button>
            );
          })}

          {anyUnknown && unknownGroups.length > 0 && (
            <div className="admin-queue-unknown-note" role="status">
              <AlertCircle size={13} aria-hidden="true" />
              <span>
                Chưa đọc được số lượng từ máy chủ: {unknownGroups.map(g => g.label).join(', ')}.
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
