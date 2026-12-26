import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Search } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import {
  adminSupportService,
  type AdminSupportRequest,
  type AdminSupportStatus,
} from '../../../services/adminSupportService';
import { getAdminOrderError } from '../../../services/adminOrderService';
import { formatDisplayCode } from '../../../utils/displayCode';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';

const STATUS_TABS: { value: AdminSupportStatus; label: string }[] = [
  { value: 'WAITING_REVIEW', label: 'Chờ tiếp nhận' },
  { value: 'IN_REVIEW', label: 'Đang xử lý' },
  { value: 'RESOLVED', label: 'Đã giải quyết' },
  { value: 'DECLINED', label: 'Từ chối' },
  { value: 'CANCELLED', label: 'Khách đã hủy' },
];

function getStatusMeta(status: AdminSupportStatus): { label: string; tone: 'teal' | 'amber' | 'rose' | 'neutral' } {
  switch (status) {
    case 'WAITING_REVIEW':
      return { label: 'Chờ tiếp nhận', tone: 'amber' };
    case 'IN_REVIEW':
      return { label: 'Đang xử lý', tone: 'teal' };
    case 'RESOLVED':
      return { label: 'Đã giải quyết', tone: 'teal' };
    case 'DECLINED':
      return { label: 'Đã từ chối', tone: 'rose' };
    case 'CANCELLED':
      return { label: 'Đã hủy', tone: 'neutral' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

function getKindLabel(kind: string): string {
  if (kind === 'CHANGE_REQUEST') return 'Đề nghị đổi lịch';
  if (kind === 'HANDOFF') return 'Hỗ trợ trực tiếp';
  return kind;
}

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
}

export function AdminSupportRequests() {
  const [statusTab, setStatusTab] = useState<AdminSupportStatus>('WAITING_REVIEW');
  const [items, setItems] = useState<AdminSupportRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminSupportRequest | null>(null);
  const [responseNote, setResponseNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = useCallback(async (targetStatus: AdminSupportStatus) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const list = await adminSupportService.listSupportRequests(targetStatus, 50);
      setItems(list);
    } catch (err) {
      setItems([]);
      setErrorMessage(getAdminOrderError(err, 'Không thể tải danh sách yêu cầu hỗ trợ.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests(statusTab);
  }, [statusTab, loadRequests]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((req) => {
      const reqCode = formatDisplayCode(req.id, 'SUP').toLowerCase();
      const ordCode = formatDisplayCode(req.orderId, 'ORD').toLowerCase();
      return (
        reqCode.includes(q) ||
        ordCode.includes(q) ||
        req.message.toLowerCase().includes(q) ||
        (req.responseNote || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery]);

  const openDetail = async (item: AdminSupportRequest) => {
    setSelected(item);
    setResponseNote(item.responseNote || '');
    try {
      const latest = await adminSupportService.getSupportRequest(item.id);
      setSelected(latest);
      setResponseNote(latest.responseNote || '');
    } catch {
      // Keep list snapshot if detail refresh fails
    }
  };

  const handleTransition = async (nextStatus: 'IN_REVIEW' | 'RESOLVED' | 'DECLINED') => {
    if (!selected || submitting) return;
    const trimmedNote = responseNote.trim();
    if (!trimmedNote) {
      setNotice('Vui lòng nhập ghi chú phản hồi trước khi cập nhật trạng thái.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await adminSupportService.handleSupportRequest(selected.id, {
        expectedVersion: selected.version,
        status: nextStatus,
        responseNote: trimmedNote,
      });
      setSelected(updated);
      setNotice(`Đã cập nhật yêu cầu #${formatDisplayCode(updated.id, 'SUP')} sang ${getStatusMeta(updated.status).label}.`);
      await loadRequests(statusTab);
    } catch (err) {
      setNotice(`Lỗi: ${getAdminOrderError(err, 'Không thể xử lý yêu cầu hỗ trợ. Vui lòng tải lại để cập nhật phiên bản mới nhất.')}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="admin-workspace-page">
      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />

      <AdminFilterTabs
        label="Lọc yêu cầu hỗ trợ theo trạng thái"
        value={statusTab}
        onChange={(next) => setStatusTab(next as AdminSupportStatus)}
        items={STATUS_TABS}
      />

      <div className="admin-workspace-toolbar">
        <label className="admin-search-field">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mã yêu cầu, mã đơn hàng hoặc nội dung..."
            aria-label="Tìm kiếm yêu cầu hỗ trợ"
          />
        </label>
        <AdminButton onClick={() => void loadRequests(statusTab)} disabled={loading}>
          Làm mới
        </AdminButton>
      </div>

      {loading ? (
        <div className="admin-card">
          <AdminState kind="loading" title="Đang tải danh sách yêu cầu hỗ trợ..." />
        </div>
      ) : errorMessage ? (
        <div className="admin-card">
          <AdminState
            kind="error"
            title="Không tải được yêu cầu hỗ trợ"
            description={errorMessage}
            action={<AdminButton variant="primary" onClick={() => void loadRequests(statusTab)}>Thử lại</AdminButton>}
          />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="admin-card">
          <AdminState
            kind="empty"
            title="Không có yêu cầu nào trong hàng đợi này"
            description="Các yêu cầu khách hàng gửi từ trang Hỗ trợ sẽ xuất hiện tại đây."
          />
        </div>
      ) : (
        <div className="admin-card">
          <div className="admin-orders-table-scroll" role="region" aria-label="Bảng yêu cầu hỗ trợ thủ công" tabIndex={0}>
            <table className="admin-workspace-table">
              <thead>
                <tr>
                  <th scope="col">Mã yêu cầu</th>
                  <th scope="col">Đơn hàng</th>
                  <th scope="col">Phân loại</th>
                  <th scope="col">Nội dung yêu cầu</th>
                  <th scope="col">Ngày mong muốn</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Thời gian gửi</th>
                  <th scope="col"><span className="sr-only">Chi tiết</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((req) => {
                  const meta = getStatusMeta(req.status);
                  return (
                    <tr key={req.id}>
                      <td><strong>#{formatDisplayCode(req.id, 'SUP')}</strong></td>
                      <td><code>#{formatDisplayCode(req.orderId, 'ORD')}</code></td>
                      <td>{getKindLabel(req.kind)}</td>
                      <td style={{ maxWidth: 320 }}>
                        <p style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {req.message}
                        </p>
                      </td>
                      <td>{req.desiredDate || '—'}</td>
                      <td><AdminBadge tone={meta.tone}>{meta.label}</AdminBadge></td>
                      <td>{formatDateTime(req.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-action-icon-btn"
                          aria-label={`Xử lý yêu cầu #${formatDisplayCode(req.id, 'SUP')}`}
                          onClick={() => void openDetail(req)}
                        >
                          <Eye size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AdminDialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        variant="drawer"
        title={selected ? `Yêu cầu hỗ trợ #${formatDisplayCode(selected.id, 'SUP')}` : 'Chi tiết yêu cầu hỗ trợ'}
        description="Tiếp nhận, phản hồi và cập nhật kết quả xử lý yêu cầu của khách hàng"
        footer={
          selected && (
            <div className="admin-drawer-actions">
              {selected.status === 'WAITING_REVIEW' && (
                <>
                  <AdminButton
                    variant="primary"
                    loading={submitting}
                    onClick={() => void handleTransition('IN_REVIEW')}
                  >
                    Tiếp nhận xử lý
                  </AdminButton>
                  <AdminButton
                    variant="danger"
                    loading={submitting}
                    onClick={() => void handleTransition('DECLINED')}
                  >
                    Từ chối yêu cầu
                  </AdminButton>
                </>
              )}
              {selected.status === 'IN_REVIEW' && (
                <>
                  <AdminButton
                    variant="primary"
                    loading={submitting}
                    onClick={() => void handleTransition('RESOLVED')}
                  >
                    Hoàn tất giải quyết
                  </AdminButton>
                  <AdminButton
                    variant="danger"
                    loading={submitting}
                    onClick={() => void handleTransition('DECLINED')}
                  >
                    Từ chối yêu cầu
                  </AdminButton>
                </>
              )}
              <AdminButton disabled={submitting} onClick={() => setSelected(null)}>
                Đóng
              </AdminButton>
            </div>
          )
        }
      >
        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="admin-detail-section">
              <dl className="admin-detail-grid">
                <div>
                  <dt>Đơn hàng liên quan</dt>
                  <dd><code>#{formatDisplayCode(selected.orderId, 'ORD')}</code></dd>
                </div>
                <div>
                  <dt>Tài khoản khách</dt>
                  <dd><code>#{formatDisplayCode(selected.ownerId, 'USR')}</code></dd>
                </div>
                <div>
                  <dt>Loại yêu cầu</dt>
                  <dd>{getKindLabel(selected.kind)}</dd>
                </div>
                <div>
                  <dt>Trạng thái hiện tại</dt>
                  <dd>
                    <AdminBadge tone={getStatusMeta(selected.status).tone}>
                      {getStatusMeta(selected.status).label}
                    </AdminBadge>
                  </dd>
                </div>
                <div>
                  <dt>Ngày mong muốn</dt>
                  <dd>{selected.desiredDate || 'Không chỉ định'}</dd>
                </div>
                <div>
                  <dt>Phiên bản xử lý</dt>
                  <dd>v{selected.version}</dd>
                </div>
              </dl>
            </section>

            <section className="admin-detail-section">
              <h4>Nội dung khách hàng gửi</h4>
              <p className="admin-detail-note" style={{ color: '#0f172a', whiteSpace: 'pre-wrap' }}>
                {selected.message}
              </p>
            </section>

            <section className="admin-detail-section">
              <label className="admin-field">
                <span>Phản hồi xử lý gửi khách hàng</span>
                <textarea
                  rows={4}
                  maxLength={1800}
                  disabled={selected.status !== 'WAITING_REVIEW' && selected.status !== 'IN_REVIEW'}
                  value={responseNote}
                  onChange={(e) => setResponseNote(e.target.value)}
                  placeholder="Nhập hướng xử lý, xác nhận liên hệ đối tác hoặc lý do từ chối..."
                />
              </label>
              {selected.handledAt && (
                <p className="admin-detail-note">
                  Cập nhật lần cuối lúc {formatDateTime(selected.handledAt)}
                </p>
              )}
            </section>
          </div>
        )}
      </AdminDialog>
    </main>
  );
}

export default AdminSupportRequests;
