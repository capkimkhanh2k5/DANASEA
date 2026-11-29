import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronDown, Eye, Search, SlidersHorizontal } from 'lucide-react';
import { MOCK_ADMIN_VENDORS } from '../../../data/adminMockData';
import { adminVendorService, getAdminVendorError } from '../../../services/adminVendorService';
import type { AdminVendorResponse } from '../../../types/adminVendor';
import { BADGE_TIER_VALUES, getBadgeTierLabel, getBadgeTierTone, normalizeBadgeTier } from '../../../utils/badgeTier';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { AdminButton, AdminFilterTabs, AdminNotice, AdminPagination } from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { AdminDocumentPreviewModal } from '../../../components/admin/AdminDocumentPreviewModal';
import { applyVendorDecision, filterVendors, formatTaxCode, type VendorRecord, type VendorReviewState } from './vendorApprovalModel';
import { VendorProfile, VendorStatus } from './VendorProfile';
import './VendorApproval.css';

function mapVendorResponseToRecord(v: AdminVendorResponse): VendorRecord {
  return {
    id: v.id,
    vendorCode: (v as AdminVendorResponse & { vendorCode?: string | null }).vendorCode ?? null,
    userId: v.userId,
    businessName: v.businessName,
    taxCode: v.taxCode || '',
    email: '',
    phone: '',
    address: v.address || 'Đà Nẵng',
    avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(v.businessName)}&background=00646F&color=fff`,
    ratingAvg: v.ratingAvg || 5.0,
    ratingCount: v.ratingCount || 0,
    verificationStatus: (v.verificationStatus === 'APPROVED' ? 'VERIFIED' : v.verificationStatus) as unknown as VendorRecord['verificationStatus'],
    badgeTier: normalizeBadgeTier(v.badgeTier),
    bankName: v.bankName || '',
    bankAccountNumber: v.bankAccountNumber || '',
    bankAccountHolder: v.bankAccountHolder || '',
    verifiedBy: v.verifiedBy || '',
    verifiedByName: v.verifiedByName || null,
    verifiedAt: v.verifiedAt || '',
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    rejectionReason: v.rejectionReason,
  };
}

export function VendorApproval() {
  const location = useLocation();
  const demo = import.meta.env.DEV && new URLSearchParams(location.search).get('demo') === '1';
  const [review, setReview] = useState<VendorReviewState>(() => ({ vendors: demo ? MOCK_ADMIN_VENDORS : [], timeline: [] }));
  const [loading, setLoading] = useState(() => !demo);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [note, setNote] = useState('');
  const [documentName, setDocumentName] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [documentOpen, setDocumentOpen] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const profileReqIdRef = useRef(0);

  useEffect(() => {
    if (demo) return;

    let isMounted = true;
    adminVendorService.getVendors({ page: 0, size: 50 })
      .then(res => {
        if (!isMounted) return;
        const mapped = (res.content || []).map(mapVendorResponseToRecord);
        setReview({ vendors: mapped, timeline: [] });
        setLoading(false);
      })
      .catch(err => {
        if (!isMounted) return;
        const msg = getAdminVendorError(err, 'Không thể tải danh sách đối tác.');
        setErrorMessage(msg);
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [demo]);

  const visibleVendors = review.vendors;
  const selected = visibleVendors.find(vendor => vendor.id === selectedId);
  const filtered = useMemo(() => filterVendors(visibleVendors, search, status, tierFilter), [visibleVendors, search, status, tierFilter]);
  const count = (value: string) => visibleVendors.filter(vendor => vendor.verificationStatus === value).length;
  const PAGE_SIZE = 8;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE) || 1;
  const activePage = Math.min(Math.max(1, currentPage), totalPages);

  const resetFilters = () => {
    setSearch('');
    setStatus('all');
    setTierFilter('all');
    setCurrentPage(1);
  };

  const paginatedVendors = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, activePage]);
  const openProfile = async (vendor: VendorRecord) => {
    const reqId = ++profileReqIdRef.current;
    setSelectedId(vendor.id);
    setNote('');
    setNotice(null);
    setDocumentOpen(false);
    setPreviewUrl('');
    setDrawerOpen(true);

    if (!demo) {
      try {
        const full = await adminVendorService.getVendor(vendor.id);
        if (full && profileReqIdRef.current === reqId) {
          setReview(prev => ({
            ...prev,
            vendors: prev.vendors.map(v => v.id === vendor.id ? {
              ...v,
              documents: full.documents || [],
              bankName: full.bankName || v.bankName,
              bankAccountNumber: full.bankAccountNumber || v.bankAccountNumber,
              bankAccountHolder: full.bankAccountHolder || v.bankAccountHolder,
              address: full.address || v.address,
            } : v)
          }));
        }
      } catch (err) {
        console.error('Không thể tải chi tiết chứng từ đối tác:', err);
      }
    }
  };

  const handleApproveDoc = async (docId: string) => {
    if (!selected) return;
    try {
      setIsSubmitting(true);
      await adminVendorService.approveVendorDocument(selected.id, docId);
      setReview(prev => ({
        ...prev,
        vendors: prev.vendors.map(v => v.id === selected.id ? {
          ...v,
          documents: v.documents?.map(d => d.id === docId ? { ...d, status: 'APPROVED' } : d)
        } : v)
      }));
      setNotice('Đã phê duyệt chứng từ.');
    } catch (err) {
      setNotice(getAdminVendorError(err, 'Lỗi khi phê duyệt chứng từ.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRejectDoc = async (docId: string, reason: string) => {
    if (!selected) return;
    try {
      setIsSubmitting(true);
      await adminVendorService.rejectVendorDocument(selected.id, docId, reason || 'Chứng từ chưa đạt yêu cầu');
      setReview(prev => ({
        ...prev,
        vendors: prev.vendors.map(v => v.id === selected.id ? {
          ...v,
          documents: v.documents?.map(d => d.id === docId ? { ...d, status: 'REJECTED' } : d)
        } : v)
      }));
      setNotice('Đã từ chối chứng từ và yêu cầu bổ sung.');
    } catch (err) {
      setNotice(getAdminVendorError(err, 'Lỗi khi từ chối chứng từ.'));
    } finally {
      setIsSubmitting(false);
    }
  };
  const confirmDecision = async () => {
    if (!selected || !decisionOpen) return;
    if (decision === 'reject' && !note.trim()) {
      setNotice('Vui lòng nhập lý do từ chối bắt buộc để thông báo cho đối tác.');
      return;
    }
    if (demo) {
      const action = { vendorId: selected.id, kind: decision, note, at: new Date().toISOString() };
      setReview(previous => applyVendorDecision(previous, action, demo));
      setDecisionOpen(false);
      setNote('');
      setNotice(`Đã ${decision === 'approve' ? 'cập nhật phê duyệt' : 'ghi nhận từ chối'} cho ${selected.businessName} trong bản demo.`);
      return;
    }

    try {
      setIsSubmitting(true);
      if (decision === 'approve') {
        const approved = await adminVendorService.approveVendor(selected.id);
        setReview(prev => ({
          ...prev,
          vendors: prev.vendors.map(v => v.id === selected.id ? {
            ...v,
            verificationStatus: 'VERIFIED' as unknown as VendorRecord['verificationStatus'],
            badgeTier: approved?.badgeTier ? normalizeBadgeTier(approved.badgeTier) : v.badgeTier,
          } : v)
        }));
        setNotice(`Đã phê duyệt đối tác "${selected.businessName}".`);
      } else {
        await adminVendorService.rejectVendor(selected.id, note || 'Không đạt điều kiện xét duyệt');
        setReview(prev => ({
          ...prev,
          vendors: prev.vendors.map(v => v.id === selected.id ? { ...v, verificationStatus: 'REJECTED' as unknown as VendorRecord['verificationStatus'] } : v)
        }));
        setNotice(`Đã từ chối duyệt đối tác "${selected.businessName}".`);
      }
      setDecisionOpen(false);
      setNote('');
    } catch (err) {
      const msg = getAdminVendorError(err, 'Lỗi khi cập nhật trạng thái đối tác.');
      setNotice(msg);
      setDecisionOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseDocument = () => {
    setDocumentOpen(false);
    setPreviewUrl('');
    setIsRetrying(false);
  };

  const handleRetryPreview = async () => {
    if (isRetrying) return;
    setIsRetrying(true);

    try {
      if (!demo && selected) {
        const full = await adminVendorService.getVendor(selected.id);
        if (full?.documents && full.documents.length > 0) {
          setReview(prev => ({
            ...prev,
            vendors: prev.vendors.map(v => v.id === selected.id ? { ...v, documents: full.documents || [] } : v)
          }));

          const isLicense = documentName.includes('Kinh doanh') || documentName.includes('GPKD');
          const matched = full.documents.find(d => isLicense ? d.docType === 'BUSINESS_LICENSE' : d.docType === 'SAFETY_CERT')
            || full.documents.find(d => d.fileUrl === previewUrl)
            || full.documents[0];

          if (matched?.fileUrl) {
            setPreviewUrl(matched.fileUrl);
            return;
          }
        }
      }
    } catch (err) {
      console.error('Lỗi khi làm mới liên kết chứng từ:', err);
    } finally {
      setIsRetrying(false);
    }
  };

  return <div className="admin-workspace-page admin-vendors">
    <section className="admin-vendors-list" aria-labelledby="vendor-list-title">
      <div className="admin-vendors-list-heading">
        <h2 id="vendor-list-title">Danh sách đối tác</h2>
        <span>{filtered.length} / {visibleVendors.length} hồ sơ</span>
      </div>
      <AdminFilterTabs label="Lọc trạng thái hồ sơ" value={status} onChange={val => { setStatus(val); setCurrentPage(1); }} items={[
        { value: 'all', label: 'Tất cả', count: visibleVendors.length },
        { value: 'PENDING', label: 'Chờ duyệt', count: count('PENDING') },
        { value: 'VERIFIED', label: 'Đã duyệt', count: count('VERIFIED') },
        { value: 'REJECTED', label: 'Từ chối', count: count('REJECTED') },
      ]} />
      <div className="admin-workspace-toolbar">
        <label className="admin-search-field">
          <Search size={18} aria-hidden="true" />
          <input type="search" value={search} onChange={event => { setSearch(event.target.value); setCurrentPage(1); }}
            aria-label="Tìm đối tác theo tên hoặc mã số thuế" placeholder="Tìm tên đối tác hoặc mã số thuế…" />
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <label className="admin-field admin-vendors-tier-filter">
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Huy hiệu</span>
            <div className="admin-select-wrap">
              <select
                className="admin-select-input"
                value={tierFilter}
                onChange={event => { setTierFilter(event.target.value); setCurrentPage(1); }}
                aria-label="Lọc theo huy hiệu đối tác"
              >
                <option value="all">Tất cả hạng</option>
                {BADGE_TIER_VALUES.map(value => (
                  <option key={value} value={value}>{getBadgeTierLabel(value)}</option>
                ))}
              </select>
              <ChevronDown size={15} className="admin-select-chevron" aria-hidden="true" />
            </div>
          </label>
          {(search || status !== 'all' || tierFilter !== 'all') && <AdminButton onClick={resetFilters}>Xóa bộ lọc</AdminButton>}
        </div>
      </div>

      {loading && (
        <AdminState kind="empty" compact title="Đang tải danh sách đối tác..." description="Vui lòng đợi trong giây lát khi hệ thống kết nối máy chủ." />
      )}
      {errorMessage && !loading && (
        <AdminState kind="error" compact title="Không thể tải đối tác" description={errorMessage} />
      )}

      {!loading && !errorMessage && (
      <div key={status} className="admin-vendors-table-scroll admin-tab-pane" role="region" aria-label="Bảng đối tác" tabIndex={0}>
        <table className="admin-workspace-table admin-vendors-table"><caption className="sr-only">Hồ sơ đối tác; chọn Xem hồ sơ để mở chi tiết</caption><thead><tr>
          <th scope="col">Đối tác</th><th scope="col">Mã số thuế</th><th scope="col">Khu vực & đánh giá</th><th scope="col">Trạng thái</th><th scope="col">Huy hiệu</th><th scope="col"><span className="sr-only">Thao tác</span></th>
        </tr></thead><tbody>{paginatedVendors.map(vendor => <tr key={vendor.id} data-selected={vendor.id === selectedId}>
          <td><div className="admin-vendors-identity"><img src={vendor.avatarUrl} alt="" width="38" height="38" /><div><strong>{vendor.businessName}</strong>
            <span>{vendor.bankAccountHolder || vendor.email || 'Chưa cập nhật đại diện'}</span></div></div></td>
          <td>
            {formatTaxCode(vendor.taxCode) === 'Chưa cập nhật' ? (
              <span style={{ fontStyle: 'italic', color: '#64748b' }}>Chưa cập nhật</span>
            ) : (
              <span className="admin-vendors-mono">{vendor.taxCode}</span>
            )}
            <small>
              {vendor.bankName
                ? `${vendor.bankName}${vendor.bankAccountNumber ? ` · ${vendor.bankAccountNumber}` : ''}`
                : 'Chưa cập nhật ngân hàng'}
            </small>
          </td>
          <td className="admin-vendors-area"><span>{vendor.address}</span><small>{vendor.ratingAvg} / 5 · {vendor.ratingCount} đánh giá</small></td>
          <td><VendorStatus status={vendor.verificationStatus} /></td><td><AdminBadge tone={getBadgeTierTone(vendor.badgeTier)}>{getBadgeTierLabel(vendor.badgeTier)}</AdminBadge></td>
          <td>
            <button
              type="button"
              className="admin-action-icon-btn"
              aria-label={`Xem hồ sơ ${vendor.businessName}`}
              title="Xem hồ sơ"
              aria-haspopup="dialog"
              aria-expanded={drawerOpen && vendor.id === selectedId}
              onClick={() => openProfile(vendor)}
            >
              <Eye size={17} aria-hidden="true" />
            </button>
          </td>
        </tr>)}</tbody></table>
      </div>
      )}
      {!loading && !errorMessage && filtered.length > 0 && (
        <AdminPagination
          currentPage={activePage}
          totalPages={totalPages}
          totalRecords={filtered.length}
          pageSize={PAGE_SIZE}
          recordLabel="đối tác"
          onPageChange={setCurrentPage}
        />
      )}
      {!loading && !errorMessage && filtered.length === 0 && (
        <AdminState
          kind="empty"
          compact
          title={
            search || status !== 'all' || tierFilter !== 'all'
              ? 'Không tìm thấy hồ sơ đối tác phù hợp'
              : 'Hiện không có hồ sơ đối tác cần xử lý'
          }
          description={
            search || status !== 'all' || tierFilter !== 'all'
              ? 'Không có kết quả khớp với từ khóa tìm kiếm hoặc điều kiện lọc hiện tại. Hãy thử điều chỉnh hoặc xóa bộ lọc.'
              : 'Tất cả hồ sơ đăng ký đối tác đã được thẩm định hoặc chưa có hồ sơ mới gửi yêu cầu.'
          }
          action={
            (search || status !== 'all' || tierFilter !== 'all') ? (
              <AdminButton onClick={resetFilters}>Xóa bộ lọc</AdminButton>
            ) : undefined
          }
        />
      )}
      <div className="admin-vendors-list-footer">Hiển thị {filtered.length} hồ sơ {demo ? 'mẫu' : 'từ hệ thống DANASEA'} · Chi tiết mở trong ngăn riêng, giữ nguyên danh sách và bộ lọc.</div>
    </section>
    {!drawerOpen && <AdminNotice message={notice} onDismiss={() => setNotice(null)} />}

    <AdminDialog open={drawerOpen} onClose={() => setDrawerOpen(false)} variant="drawer" title={selected?.businessName || 'Hồ sơ đối tác'} description="Hồ sơ đối tác · Rà soát tính hợp lệ và chứng từ"
      footer={selected && <div className="admin-drawer-actions admin-vendors-actions"><p>{demo ? 'Thao tác demo chỉ lưu trong phiên này. Tải lại trang sẽ khôi phục dữ liệu mẫu.' : 'Quyết định phê duyệt sẽ cập nhật trạng thái hoạt động thực của đối tác.'}</p>
        <div><AdminButton disabled={isSubmitting} variant="danger" onClick={() => { setNote(''); setDecision('reject'); setDecisionOpen(true); }}>Từ chối</AdminButton>
          <AdminButton disabled={isSubmitting} variant="primary" onClick={() => { setNote(''); setDecision('approve'); setDecisionOpen(true); }}>{selected.verificationStatus === 'VERIFIED' ? 'Cập nhật phê duyệt' : 'Phê duyệt đối tác'}</AdminButton></div></div>}>
      {selected && <><VendorProfile key={selected.id} vendor={selected} timeline={demo ? review.timeline.filter(event => event.vendorId === selected.id) : []} demo={demo}
        onPreview={(urlOrName, name) => {
          setIsRetrying(false);
          if (urlOrName.startsWith('http')) {
            setPreviewUrl(urlOrName);
            setDocumentName(name || 'Bản scan chứng từ');
          } else {
            setPreviewUrl('');
            setDocumentName(urlOrName);
          }
          setDocumentOpen(true);
        }}
        onApproveDoc={handleApproveDoc}
        onRejectDoc={handleRejectDoc}
        isSubmitting={isSubmitting} />
        {drawerOpen && <AdminNotice message={notice} onDismiss={() => setNotice(null)} />}</>}
    </AdminDialog>

    <AdminDialog open={decisionOpen} onClose={() => setDecisionOpen(false)} title={decision === 'reject' ? 'Xác nhận từ chối' : 'Xác nhận phê duyệt'}
      description={demo ? 'Chỉ thay đổi dữ liệu mẫu trong phiên hiện tại; không gửi quyết định đến đối tác.' : 'Thao tác sẽ gửi thông báo và cập nhật quyền bán dịch vụ của đối tác.'}
      footer={<><AdminButton onClick={() => setDecisionOpen(false)}>Quay lại hồ sơ</AdminButton><AdminButton variant={decision === 'reject' ? 'danger' : 'primary'} disabled={isSubmitting || !selected} onClick={confirmDecision}>
        {isSubmitting ? 'Đang xử lý...' : decision === 'reject' ? 'Xác nhận từ chối' : 'Xác nhận phê duyệt'}</AdminButton></>}>
      <div className="admin-vendors-confirm"><p><strong>{selected?.businessName}</strong></p>
        <p>{decision === 'reject' ? 'Trạng thái sẽ chuyển thành Từ chối; huy hiệu hiện tại được giữ nguyên.' : `Trạng thái sẽ chuyển thành Đã duyệt; huy hiệu hiện tại (${getBadgeTierLabel(selected?.badgeTier)}) được giữ nguyên và tự động cập nhật theo đánh giá.`}</p>
        <label className="admin-field"><span>{decision === 'reject' ? 'Lý do từ chối (bắt buộc) *' : 'Ghi chú quyết định (tùy chọn)'}</span>
          <textarea value={note} onChange={event => setNote(event.target.value)} rows={4} placeholder={decision === 'reject' ? 'Nhập chi tiết lý do từ chối để thông báo cho đối tác…' : 'Ghi chú thẩm định…'} required={decision === 'reject'} /></label>
        <p className="admin-detail-note">Xác minh đầy đủ giấy phép kinh doanh và chứng nhận an toàn trước khi duyệt.</p></div>
    </AdminDialog>

    <AdminDocumentPreviewModal
      open={documentOpen}
      onClose={handleCloseDocument}
      imageUrl={previewUrl}
      title={documentName}
      description="Hồ sơ chứng từ pháp lý đối tác"
      onRetry={handleRetryPreview}
      isRetrying={isRetrying}
    />
  </div>;
}

export default VendorApproval;
