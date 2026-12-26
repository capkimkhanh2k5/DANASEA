import { useCallback, useEffect, useMemo, useState } from 'react';
import { CloudLightning, RefreshCw, ShieldAlert } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import {
  adminWeatherAlertService,
  type AdminWeatherAlert,
} from '../../../services/adminWeatherAlertService';
import { getAdminOrderError } from '../../../services/adminOrderService';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';

type AlertFilter = 'all' | 'AWAITING_ADMIN_RESOLUTION' | 'MONITORING_YELLOW';

function getAlertTone(level?: string | null): 'rose' | 'amber' | 'teal' | 'neutral' {
  if (level === 'RED') return 'rose';
  if (level === 'YELLOW') return 'amber';
  if (level === 'GREEN') return 'teal';
  return 'neutral';
}

function getAlertLabel(level?: string | null): string {
  if (level === 'RED') return 'Nguy hiểm mức đỏ';
  if (level === 'YELLOW') return 'Cảnh báo vàng';
  if (level === 'GREEN') return 'An toàn';
  return level || 'Chưa xác định';
}

function getStatusLabel(status: string): string {
  if (status === 'AWAITING_ADMIN_RESOLUTION') return 'Chờ quyết định';
  if (status === 'MONITORING_YELLOW') return 'Đang theo dõi';
  if (status === 'RESOLVED_CANCEL_AND_REFUND') return 'Đã hủy & hoàn tiền';
  if (status === 'RESOLVED_DISMISSED') return 'Đã bỏ qua';
  return status;
}

export function AdminWeatherAlerts() {
  const [alerts, setAlerts] = useState<AdminWeatherAlert[]>([]);
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [resolvingAlert, setResolvingAlert] = useState<AdminWeatherAlert | null>(null);
  const [action, setAction] = useState<'CANCEL_AND_REFUND' | 'DISMISSED'>('CANCEL_AND_REFUND');
  const [resolutionNote, setResolutionNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const list = await adminWeatherAlertService.listAlerts();
      setAlerts(list);
    } catch (err) {
      setAlerts([]);
      setErrorMessage(getAdminOrderError(err, 'Không thể tải danh sách cảnh báo thời tiết biển.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const filtered = useMemo(() => {
    if (filter === 'all') return alerts;
    return alerts.filter((a) => a.status === filter);
  }, [alerts, filter]);

  const awaitingCount = alerts.filter((a) => a.status === 'AWAITING_ADMIN_RESOLUTION').length;
  const yellowCount = alerts.filter((a) => a.status === 'MONITORING_YELLOW').length;

  const openResolveModal = (alert: AdminWeatherAlert) => {
    setResolvingAlert(alert);
    setAction(alert.alertLevel === 'RED' ? 'CANCEL_AND_REFUND' : 'DISMISSED');
    setResolutionNote('');
  };

  const handleResolve = async () => {
    if (!resolvingAlert || submitting) return;
    setSubmitting(true);
    try {
      const res = await adminWeatherAlertService.resolveAlert(resolvingAlert.id, {
        action,
        resolutionNote: resolutionNote.trim() || undefined,
      });
      setNotice(
        res.message ||
          `Đã xử lý cảnh báo cho dịch vụ ${resolvingAlert.serviceName}.`,
      );
      setResolvingAlert(null);
      await loadAlerts();
    } catch (err) {
      setNotice(`Lỗi: ${getAdminOrderError(err, 'Không thể xử lý cảnh báo thời tiết.')}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="admin-workspace-page">
      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />

      <AdminFilterTabs
        label="Lọc cảnh báo thời tiết theo trạng thái"
        value={filter}
        onChange={(next) => setFilter(next as AlertFilter)}
        items={[
          { value: 'all', label: 'Tất cả', count: alerts.length },
          { value: 'AWAITING_ADMIN_RESOLUTION', label: 'Cần quyết định', count: awaitingCount },
          { value: 'MONITORING_YELLOW', label: 'Theo dõi vàng', count: yellowCount },
        ]}
      />

      <div className="admin-workspace-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#475569', fontSize: 13 }}>
          <CloudLightning size={16} aria-hidden="true" />
          <span>Các ca khởi hành có chỉ số gió, sóng hoặc dòng chảy biển vượt ngưỡng an toàn.</span>
        </div>
        <AdminButton onClick={() => void loadAlerts()} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" /> Làm mới
        </AdminButton>
      </div>

      {loading ? (
        <div className="admin-card">
          <AdminState kind="loading" title="Đang tải danh sách cảnh báo thời tiết..." />
        </div>
      ) : errorMessage ? (
        <div className="admin-card">
          <AdminState
            kind="error"
            title="Không tải được cảnh báo thời tiết"
            description={errorMessage}
            action={<AdminButton variant="primary" onClick={() => void loadAlerts()}>Thử lại</AdminButton>}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="admin-card">
          <AdminState
            kind="empty"
            title="Không có cảnh báo thời tiết cần xử lý"
            description="Hiện không ghi nhận ca chạy nào có chỉ số biển vượt ngưỡng cảnh báo."
          />
        </div>
      ) : (
        <div className="admin-card">
          <div className="admin-orders-table-scroll" role="region" aria-label="Bảng cảnh báo thời tiết biển" tabIndex={0}>
            <table className="admin-workspace-table">
              <thead>
                <tr>
                  <th scope="col">Dịch vụ &amp; Ca chạy</th>
                  <th scope="col">Mức cảnh báo</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Thông số biển</th>
                  <th scope="col">Đơn ảnh hưởng</th>
                  <th scope="col">Chi tiết cảnh báo</th>
                  <th scope="col"><span className="sr-only">Xử lý</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.serviceName}</strong>
                      <small style={{ display: 'block', color: '#64748b' }}>
                        {item.slotDate} {item.slotTime}
                      </small>
                    </td>
                    <td>
                      <AdminBadge tone={getAlertTone(item.alertLevel)}>
                        {getAlertLabel(item.alertLevel)}
                      </AdminBadge>
                    </td>
                    <td>
                      <AdminBadge tone={item.status === 'AWAITING_ADMIN_RESOLUTION' ? 'rose' : 'amber'}>
                        {getStatusLabel(item.status)}
                      </AdminBadge>
                    </td>
                    <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                      {item.peakWaveHeightM != null ? `Sóng ${item.peakWaveHeightM}m` : '—'}
                      {item.peakWindSpeedKmh != null ? ` · Gió ${item.peakWindSpeedKmh} km/h` : ''}
                      {item.peakWindGustKmh != null ? ` · Giật ${item.peakWindGustKmh} km/h` : ''}
                    </td>
                    <td><strong>{item.affectedBookingsCount}</strong> khách</td>
                    <td style={{ maxWidth: 280 }}>
                      <p style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.warningMessage || '—'}
                      </p>
                    </td>
                    <td>
                      <AdminButton variant="primary" onClick={() => openResolveModal(item)}>
                        <ShieldAlert size={14} aria-hidden="true" /> Xử lý
                      </AdminButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AdminDialog
        open={Boolean(resolvingAlert)}
        onClose={() => setResolvingAlert(null)}
        variant="modal"
        title="Quyết định xử lý cảnh báo thời tiết"
        description={resolvingAlert ? `${resolvingAlert.serviceName} · ${resolvingAlert.slotDate} ${resolvingAlert.slotTime}` : undefined}
        footer={
          <>
            <AdminButton disabled={submitting} onClick={() => setResolvingAlert(null)}>
              Hủy bỏ
            </AdminButton>
            <AdminButton
              variant={action === 'CANCEL_AND_REFUND' ? 'danger' : 'primary'}
              loading={submitting}
              onClick={() => void handleResolve()}
            >
              Xác nhận thực hiện
            </AdminButton>
          </>
        }
      >
        {resolvingAlert && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="admin-detail-note">
              {resolvingAlert.warningMessage || 'Cảnh báo thời tiết biển cho ca hoạt động này.'}
              <br />
              Số lượt đặt đang hoạt động bị ảnh hưởng: <strong>{resolvingAlert.affectedBookingsCount}</strong>
            </div>

            <label className="admin-field">
              <span>Phương án xử lý</span>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as 'CANCEL_AND_REFUND' | 'DISMISSED')}
              >
                <option value="CANCEL_AND_REFUND">Hủy ca chạy &amp; Hoàn tiền 100% cho khách</option>
                <option value="DISMISSED">Bỏ qua cảnh báo &amp; Tiếp tục vận hành ca chạy</option>
              </select>
            </label>

            <label className="admin-field">
              <span>Ghi chú quyết định</span>
              <textarea
                rows={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Nhập ghi chú biên bản hoặc khuyến nghị an toàn..."
              />
            </label>
          </div>
        )}
      </AdminDialog>
    </main>
  );
}

export default AdminWeatherAlerts;
