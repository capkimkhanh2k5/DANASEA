import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Flag, Search, Star } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { adminReviewService } from '../../../services/adminReviewService';
import type { ReviewResponse } from '../../../services/reviewService';
import { getAdminOrderError } from '../../../services/adminOrderService';
import { formatDisplayCode } from '../../../utils/displayCode';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';

type ReviewTab = 'all' | 'flagged' | 'visible' | 'hidden';

const PAGE_SIZE = 10;

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
}

export function AdminReviews() {
  const [reviews, setReviews] = useState<ReviewResponse[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [tab, setTab] = useState<ReviewTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedReview, setSelectedReview] = useState<ReviewResponse | null>(null);
  const [moderationNote, setModerationNote] = useState('');
  const [saving, setSaving] = useState(false);

  const loadReviews = useCallback(async (pageOneIndexed: number, activeTab: ReviewTab) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const pageData = await adminReviewService.getReviews({
        page: Math.max(0, pageOneIndexed - 1),
        size: PAGE_SIZE,
        isFlagged: activeTab === 'flagged' ? true : undefined,
        isVisible: activeTab === 'visible' ? true : activeTab === 'hidden' ? false : undefined,
      });
      setReviews(pageData.content || []);
      setTotalRecords(pageData.totalElements ?? (pageData.content?.length || 0));
      setTotalPages(Math.max(1, pageData.totalPages ?? 1));
    } catch (err) {
      setErrorMessage(getAdminOrderError(err, 'Không thể tải danh sách đánh giá.'));
      setReviews([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews(currentPage, tab);
  }, [currentPage, tab, loadReviews]);

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return reviews;
    return reviews.filter((r) => {
      const code = (r.reviewCode || formatDisplayCode(r.id, 'REV')).toLowerCase();
      return (
        code.includes(q) ||
        (r.serviceName || '').toLowerCase().includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        (r.comment || '').toLowerCase().includes(q) ||
        (r.flagReason || '').toLowerCase().includes(q)
      );
    });
  }, [reviews, searchQuery]);

  const openDetail = (review: ReviewResponse) => {
    setSelectedReview(review);
    setModerationNote(review.moderationNote || '');
  };

  const handleToggleVisibility = async (isVisible: boolean) => {
    if (!selectedReview || saving) return;
    setSaving(true);
    try {
      const updated = await adminReviewService.updateVisibility(selectedReview.id, {
        isVisible,
        note: moderationNote.trim() || null,
      });
      setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setSelectedReview(updated);
      setNotice(
        isVisible
          ? `Đã bật hiển thị lại đánh giá #${updated.reviewCode || formatDisplayCode(updated.id, 'REV')}.`
          : `Đã ẩn đánh giá #${updated.reviewCode || formatDisplayCode(updated.id, 'REV')}.`,
      );
    } catch (err) {
      setNotice(`Lỗi: ${getAdminOrderError(err, 'Không thể cập nhật trạng thái hiển thị đánh giá.')}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="admin-workspace-page">
      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />

      <AdminFilterTabs
        label="Lọc đánh giá theo trạng thái kiểm duyệt"
        value={tab}
        onChange={(next) => {
          setTab(next as ReviewTab);
          setCurrentPage(1);
        }}
        items={[
          { value: 'all', label: 'Tất cả' },
          { value: 'flagged', label: 'Bị báo cáo' },
          { value: 'visible', label: 'Đang hiển thị' },
          { value: 'hidden', label: 'Đã ẩn' },
        ]}
      />

      <div className="admin-workspace-toolbar">
        <label className="admin-search-field">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mã đánh giá, dịch vụ, khách hàng hoặc nội dung..."
            aria-label="Tìm đánh giá"
          />
        </label>
        <AdminButton onClick={() => void loadReviews(currentPage, tab)} disabled={loading}>
          Làm mới
        </AdminButton>
      </div>

      {loading ? (
        <div className="admin-card">
          <AdminState kind="loading" title="Đang tải danh sách đánh giá..." />
        </div>
      ) : errorMessage ? (
        <div className="admin-card">
          <AdminState
            kind="error"
            title="Không tải được đánh giá"
            description={errorMessage}
            action={<AdminButton variant="primary" onClick={() => void loadReviews(currentPage, tab)}>Thử lại</AdminButton>}
          />
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="admin-card">
          <AdminState
            kind="empty"
            title="Không có đánh giá phù hợp"
            description="Thử chuyển tab lọc khác hoặc xóa từ khóa tìm kiếm."
          />
        </div>
      ) : (
        <div className="admin-card">
          <div className="admin-orders-table-scroll" role="region" aria-label="Bảng kiểm duyệt đánh giá" tabIndex={0}>
            <table className="admin-workspace-table">
              <thead>
                <tr>
                  <th scope="col">Mã &amp; Thời gian</th>
                  <th scope="col">Dịch vụ</th>
                  <th scope="col">Khách hàng</th>
                  <th scope="col">Điểm</th>
                  <th scope="col">Nội dung &amp; Báo cáo</th>
                  <th scope="col">Hiển thị</th>
                  <th scope="col"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredReviews.map((review) => {
                  const code = review.reviewCode || formatDisplayCode(review.id, 'REV');
                  const visible = review.isVisible !== false;
                  return (
                    <tr key={review.id}>
                      <td>
                        <strong>#{code}</strong>
                        <small style={{ display: 'block', color: '#64748b' }}>{formatDateTime(review.createdAt)}</small>
                      </td>
                      <td>{review.serviceName || `#${formatDisplayCode(review.serviceId || '', 'SRV')}`}</td>
                      <td>{review.customerName || `#${formatDisplayCode(review.customerId, 'USR')}`}</td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}>
                          <Star size={14} aria-hidden="true" className="text-amber-500 fill-amber-500" />
                          {review.rating}/5
                        </span>
                      </td>
                      <td style={{ maxWidth: 320 }}>
                        <p style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {review.comment || 'Không có nhận xét'}
                        </p>
                        {review.isFlagged && (
                          <div style={{ marginTop: 4 }}>
                            <AdminBadge tone="rose">
                              <Flag size={11} aria-hidden="true" />
                              Bị báo cáo{review.flagReason ? `: ${review.flagReason}` : ''}
                            </AdminBadge>
                          </div>
                        )}
                      </td>
                      <td>
                        <AdminBadge tone={visible ? 'teal' : 'neutral'}>
                          {visible ? 'Đang hiển thị' : 'Đã ẩn'}
                        </AdminBadge>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-action-icon-btn"
                          aria-label={`Kiểm duyệt đánh giá #${code}`}
                          onClick={() => openDetail(review)}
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

          <AdminPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalRecords={totalRecords}
            pageSize={PAGE_SIZE}
            recordLabel="đánh giá"
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      <AdminDialog
        open={Boolean(selectedReview)}
        onClose={() => setSelectedReview(null)}
        variant="drawer"
        title={selectedReview ? `Kiểm duyệt #${selectedReview.reviewCode || formatDisplayCode(selectedReview.id, 'REV')}` : 'Chi tiết đánh giá'}
        description="Xem nội dung đánh giá và quyết định ẩn hoặc hiển thị công khai"
        footer={
          selectedReview && (
            <div className="admin-drawer-actions">
              {selectedReview.isVisible !== false ? (
                <AdminButton
                  variant="danger"
                  loading={saving}
                  onClick={() => void handleToggleVisibility(false)}
                >
                  <EyeOff size={15} aria-hidden="true" /> Ẩn đánh giá
                </AdminButton>
              ) : (
                <AdminButton
                  variant="primary"
                  loading={saving}
                  onClick={() => void handleToggleVisibility(true)}
                >
                  <Eye size={15} aria-hidden="true" /> Hiện lại đánh giá
                </AdminButton>
              )}
              <AdminButton disabled={saving} onClick={() => setSelectedReview(null)}>
                Đóng
              </AdminButton>
            </div>
          )
        }
      >
        {selectedReview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="admin-detail-section">
              <dl className="admin-detail-grid">
                <div>
                  <dt>Dịch vụ</dt>
                  <dd>{selectedReview.serviceName || `#${formatDisplayCode(selectedReview.serviceId || '', 'SRV')}`}</dd>
                </div>
                <div>
                  <dt>Khách hàng</dt>
                  <dd>{selectedReview.customerName || `#${formatDisplayCode(selectedReview.customerId, 'USR')}`}</dd>
                </div>
                <div>
                  <dt>Số sao</dt>
                  <dd>{selectedReview.rating} / 5</dd>
                </div>
                <div>
                  <dt>Trạng thái hiển thị</dt>
                  <dd>
                    <AdminBadge tone={selectedReview.isVisible !== false ? 'teal' : 'neutral'}>
                      {selectedReview.isVisible !== false ? 'Đang hiển thị' : 'Đã ẩn'}
                    </AdminBadge>
                  </dd>
                </div>
              </dl>
            </section>

            <section className="admin-detail-section">
              <h4>Nội dung đánh giá</h4>
              <p className="admin-detail-note" style={{ color: '#0f172a', whiteSpace: 'pre-wrap' }}>
                {selectedReview.comment || 'Không có bình luận văn bản.'}
              </p>
              {Array.isArray(selectedReview.images) && selectedReview.images.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  {selectedReview.images.map((img, idx) => (
                    <a key={idx} href={img} target="_blank" rel="noopener noreferrer">
                      <img
                        src={img}
                        alt={`Ảnh đánh giá ${idx + 1}`}
                        style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 8, border: '1px solid #e2e8f0' }}
                      />
                    </a>
                  ))}
                </div>
              )}
            </section>

            {selectedReview.isFlagged && (
              <section className="admin-detail-section">
                <h4>Thông tin báo cáo vi phạm</h4>
                <div className="admin-detail-note" style={{ background: '#fff1f2', borderColor: '#fecdd3', color: '#9f1239' }}>
                  {selectedReview.flagReason || 'Đánh giá này đang bị gắn cờ báo cáo vi phạm.'}
                </div>
              </section>
            )}

            {selectedReview.vendorReply && (
              <section className="admin-detail-section">
                <h4>Phản hồi từ đối tác</h4>
                <p className="admin-detail-note">{selectedReview.vendorReply}</p>
              </section>
            )}

            <section className="admin-detail-section">
              <label className="admin-field">
                <span>Ghi chú kiểm duyệt của quản trị viên</span>
                <textarea
                  rows={3}
                  maxLength={255}
                  value={moderationNote}
                  onChange={(e) => setModerationNote(e.target.value)}
                  placeholder="Nhập lý do ẩn hoặc xác minh lại đánh giá (tối đa 255 ký tự)..."
                />
              </label>
            </section>
          </div>
        )}
      </AdminDialog>
    </main>
  );
}

export default AdminReviews;
