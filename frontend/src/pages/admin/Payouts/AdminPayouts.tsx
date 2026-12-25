import { useSearchParams } from 'react-router-dom';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Landmark, FileText, CircleX, CreditCard,
  Download,
  CheckCircle2,
  Clock,
  Search,
  Check,
  Copy,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { adminSettlementService, getAdminSettlementError } from '../../../services/adminSettlementService';
import { adminUserService } from '../../../services/adminUserService';
import { adminVendorService } from '../../../services/adminVendorService';
import { adminPayoutService } from '../../../services/adminPayoutService';
import type { AdminPayoutDetail } from '../../../services/adminPayoutService';
import type { SettlementDetailResponse, SettlementResponse } from '../../../types/adminSettlement';
import type { AdminVendorResponse } from '../../../types/adminVendor';
import { getBadgeTierLabel } from '../../../utils/badgeTier';
import {
  AdminBadge,
  AdminState,
} from '../../../components/admin/AdminUI';
import {
  AdminFilterTabs,
  AdminButton,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import {
  actionNames, allowedActions, validEvidence, commissionLabel, type FinanceAction,
  filterPayouts,
  calculatePayoutMetrics,
  formatDisplayCode,
  exportPayoutsCsv,
  type PayoutExtended,
  type PayoutStatusFilter,
} from './payoutsModel';
import './AdminPayouts.css';


const labels = {
  DRAFT: 'Bản nháp', PENDING: 'Chờ chốt', FINALIZED: 'Đã chốt', PAID: 'Đã chi trả',
  REQUESTED: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối',
};
const money = (amount?: number | null) => amount != null && Number.isFinite(amount)
  ? amount.toLocaleString('vi-VN') + ' đ' : '—';
const period = (s: { periodStart?: string | null; periodEnd?: string | null }) =>
  s.periodStart && s.periodEnd ? [s.periodStart, s.periodEnd].map(v => v.split('-').reverse().join('/')).join(' – ') : '—';

async function allPages<T>(fetchPage: (page: number) => Promise<{ content: T[]; totalPages: number }>) {
  const first = await fetchPage(0);
  if (!Array.isArray(first.content) || !Number.isInteger(first.totalPages)) throw new Error('Danh sách không hợp lệ.');
  const rows = [...first.content];
  for (let page = 1; page < first.totalPages; page++) rows.push(...(await fetchPage(page)).content);
  return rows;
}

type Detail = { kind: 'payout'; data: AdminPayoutDetail } | { kind: 'settlement'; data: SettlementDetailResponse };


const names = new Map<string, Promise<string | null>>();
function processorName(id: string) {
  const cached = names.get(id);
  if (cached) return cached;
  const request = adminUserService.getUserDetail(id).then(user => user.fullName?.trim() || null)
    .catch(() => { names.delete(id); return null; });
  names.set(id, request);
  return request;
}

function CopyValue({ value }: { value: string }) {
  const [state, setState] = useState('');
  return <button type="button" className="admin-payouts__copy-btn" aria-label="Sao chép" title={state || 'Sao chép'}
    onClick={async () => {
      try { await navigator.clipboard.writeText(value); setState('Đã sao chép'); }
      catch { setState('Không thể sao chép'); }
    }} >{state === 'Đã sao chép' ? <Check size={14}/> : <Copy size={14}/>}</button>;
}

function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="admin-payouts__info-row">
    <span className="admin-payouts__info-key">{title}</span>
    <span className="admin-payouts__info-val">{children}</span>
  </div>;
}

function FinanceDetail({ kind, id, vendor, refresh, openPeriod }: {
  kind: Detail['kind']; id: string; vendor?: string;
  refresh: (notice: string) => void; openPeriod: (id: string) => void;
}) {
  const [linked, setLinked] = useState<SettlementDetailResponse>();
  const [linkFailed, setLinkFailed] = useState(false);
  const [processor, setProcessor] = useState<string | null>();
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [action, setAction] = useState<FinanceAction>();
  const [evidence, setEvidence] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const result: Detail = kind === 'payout'
        ? { kind, data: await adminPayoutService.getPayoutDetail(id) }
        : { kind, data: await adminSettlementService.getSettlementDetail(id) };
      if (result.data.id !== id) throw new Error('Mã hồ sơ không khớp.');
      if (!active) return;
      setDetail(result);
      if (result.kind === 'payout') {
        const { processedBy, settlementId } = result.data;
        if (processedBy) void processorName(processedBy).then(value => { if (active) setProcessor(value); });
        if (settlementId) void adminSettlementService.getSettlementDetail(settlementId).then(value => {
          if (!active) return;
          if (value.id === settlementId && value.vendorId === result.data.vendorId) setLinked(value);
          else setLinkFailed(true);
        }).catch(() => { if (active) setLinkFailed(true); });
      }
    }
    load().catch(err => { if (active) setError(getAdminSettlementError(err)); });
    return () => { active = false; };
  }, [kind, id, retry]);

  if (error) return <AdminState kind="error" title="Không tải được chi tiết" description={error}
    action={<AdminButton onClick={() => { setError(''); setRetry(n => n + 1); }}>Thử lại</AdminButton>} />;
  if (!detail) return <AdminState kind="loading" title="Đang tải chi tiết…" />;
  const record = detail.data;
  const actions = allowedActions(detail.kind, record.status);
  const amount = detail.kind === 'payout' ? detail.data.amount : detail.data.netPayableAmount;
  const name = detail.kind === 'payout' ? detail.data.vendorName || vendor : vendor;
  const code = detail.kind === 'payout' ? detail.data.payoutCode : detail.data.settlementCode;
  const cycle = detail.kind === 'settlement' ? detail.data : linked;
  const display = formatDisplayCode(code || id, kind === 'payout' ? 'PAYV' : 'STL');
  const date = (v: string) => new Date(v).toLocaleString('vi-VN');
  const confirm = async () => {
    if (!action || lock.current || !actions.includes(action) || !validEvidence(action, evidence)) return;
    lock.current = true;
    setBusy(true);
    try {
      switch (action) {
        case 'finalize': await adminSettlementService.finalizeSettlement(id); break;
        case 'approve': await adminPayoutService.approvePayout(id); break;
        case 'reject': await adminPayoutService.rejectPayout(id, evidence.trim()); break;
        case 'paid': await adminPayoutService.markPaid(id, evidence.trim()); break;
      }
      setAction(undefined);
      refresh(actionNames[action] + ' thành công.');
    } catch (err) {
      setFailure(getAdminSettlementError(err));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  return <aside className="admin-payouts__detail">
    <header className="admin-payouts__detail-header">
      <div>
        <span className="admin-payouts__detail-id-tag">{detail.kind === 'payout' ? 'Yêu cầu rút tiền' : 'Kỳ đối soát'} · {display}</span> <CopyValue value={code || id}/>
        <h2 className="admin-payouts__detail-vendor-name">{name || record.vendorId}</h2>
        <span>{period(record)}</span>
      </div>
      <AdminBadge tone={record.status === 'REJECTED' ? 'rose' : actions.length ? 'amber' : 'teal'}>{labels[record.status] || record.status}</AdminBadge>
    </header>
    <div className="finance-body">

      <div className="admin-payouts__amount-card">
        <div>
          <span className="admin-payouts__amount-label">{kind === 'payout' ? 'Số tiền yêu cầu rút' : 'Thực nhận trong kỳ'}</span>
          <div className="admin-payouts__amount-value">{money(amount)}</div>
        </div>
        {cycle?.lineItems && <strong className="finance-count">{cycle.lineItems.length} đơn trong kỳ</strong>}
      </div>
      {detail.kind === 'payout' ? <>
        {detail.data.rejectionReason && <div className="finance-reason"><strong>Lý do từ chối</strong>{detail.data.rejectionReason}</div>}
        <section className="admin-payouts__info-group">
          <div className="admin-payouts__info-title"><Landmark size={16}/> Tài khoản ngân hàng thụ hưởng</div>
          <div className="admin-payouts__info-card">
            <Row title="Ngân hàng">{detail.data.bankName || '—'}</Row>
            <Row title="Số tài khoản">{detail.data.bankAccountNumber || '—'}
              {detail.data.bankAccountNumber && <CopyValue value={detail.data.bankAccountNumber}/>}</Row>
            <Row title="Chủ tài khoản">{detail.data.bankAccountHolder || '—'}</Row>
          </div>
        </section>
        <section className="admin-payouts__info-group">
          <div className="admin-payouts__info-title"><FileText size={16}/> Thông tin hồ sơ quyết toán</div>
          <div className="admin-payouts__info-card">
            <Row title="Mã kỳ">{formatDisplayCode(linked?.settlementCode || detail.data.settlementId, 'STL')}
              <CopyValue value={linked?.settlementCode || detail.data.settlementId}/></Row>
            <Row title="Trạng thái kỳ">{detail.data.settlementStatus ? labels[detail.data.settlementStatus] : '—'}</Row>
            <Row title="Thực nhận trong kỳ">{money(detail.data.settlementNetPayableAmount)}</Row>
            <Row title="Thời gian tạo">{date(record.createdAt)}</Row>
            {detail.data.processedAt && <Row title="Thời gian xử lý">{date(detail.data.processedAt)}</Row>}
            {detail.data.processedBy && <Row title="Người xử lý">{processor === undefined ? 'Đang tải…' : processor || 'Không có thông tin tên'}</Row>}
            {detail.data.bankReference && <Row title="Tham chiếu ngân hàng">{detail.data.bankReference}</Row>}
            {(detail.data.vendorNote || detail.data.note)?.trim() && <Row title="Ghi chú đối tác">{detail.data.vendorNote || detail.data.note}</Row>}
            {detail.data.adminNote?.trim() && <Row title="Ghi chú quản trị">{detail.data.adminNote}</Row>}
          </div>
        </section>
        {linkFailed && <span role="alert">Không tải được danh sách đơn trong kỳ.</span>}
        <AdminButton onClick={() => openPeriod(detail.data.settlementId)}>Xem kỳ đối soát và từng đơn</AdminButton>
      </> : <section className="admin-payouts__info-group">
        <div className="admin-payouts__info-title"><FileText size={16}/> Tài chính và các khoản khấu trừ</div>
        <div className="admin-payouts__info-card">
          <Row title="Doanh thu">{money(detail.data.grossAmount)}</Row>
          <Row title="Hoa hồng">{money(detail.data.commissionAmount)}</Row>
          <Row title="Khấu trừ bồi thường">{money(detail.data.vendorFaultCompensationDeductedAmount)}</Row>
          <Row title="Hoàn phí an toàn">{money(detail.data.safetyRebateAmount)}</Row>
          <Row title="Thời gian tạo">{date(record.createdAt)}</Row>
          <Row title="Cập nhật">{date(record.updatedAt)}</Row>
        </div>
      </section>}
      {cycle?.lineItems && <details className="finance-orders" open={kind === 'settlement'}>
        <summary>Chi tiết đơn trong kỳ ({cycle.lineItems.length})</summary>
        {cycle.lineItems.map(item => <section className="admin-payouts__info-card" key={item.id}>
          <Row title="Mã đơn">#{formatDisplayCode(item.subOrderId, 'SUB')} <CopyValue value={item.subOrderId}/></Row>
          <Row title="Doanh thu">{money(item.grossAmount)}</Row>
          <Row title="Hoàn tiền">{money(item.refundAmount)}</Row>
          <Row title={'Hoa hồng · ' + commissionLabel(item.commissionRate)}>{money(item.commissionAmount)}</Row>
          <Row title="Giá trị ròng">{money(item.netAmount)}</Row>
          {item.isExcluded && <Row title="Loại trừ">{item.excludedReason || '—'}</Row>}
        </section>)}
        {!cycle.lineItems.length && <p>Không có đơn trong kỳ.</p>}
      </details>}
      {!action && failure && <span role="alert">{failure}</span>}
      <div className="finance-tools">
        {actions.map(next => <AdminButton key={next} disabled={busy} variant={next === 'reject' ? 'danger' : 'primary'}
          onClick={() => { setEvidence(''); setFailure(''); setAction(next); }}>{actionNames[next]}</AdminButton>)}
      </div>
    </div>
    {action && <AdminDialog open title={actionNames[action]} onClose={() => { if (!lock.current) setAction(undefined); }}
      footer={<div className="finance-tools">
        <AdminButton disabled={busy} onClick={() => setAction(undefined)}>Quay lại</AdminButton>
        <AdminButton variant={action === 'reject' ? 'danger' : 'primary'} disabled={busy || !validEvidence(action, evidence)} onClick={confirm}>
          {busy ? 'Đang xử lý…' : actionNames[action]}
        </AdminButton>
      </div>}>
      <p><strong>{name || record.vendorId}</strong> · {code || id} · {period(record)}</p>
      <p>{money(amount)}</p>
      {action === 'approve' && <p>Chỉ duyệt yêu cầu. Chưa ghi nhận chuyển khoản.</p>}
      {action === 'finalize' && <p>Kỳ đã chốt không thể tính lại. Thao tác này không xác nhận chi trả.</p>}
      {action === 'paid' && <p>Chỉ xác nhận khi đã chuyển tiền tới {detail.kind === 'payout' && [detail.data.bankName, detail.data.bankAccountNumber, detail.data.bankAccountHolder].filter(Boolean).join(' · ')}.</p>}
      {(action === 'paid' || action === 'reject') && <label className="admin-field">
        {action === 'paid' ? 'Mã giao dịch ngân hàng' : 'Lý do từ chối'}
        <input required disabled={busy} maxLength={action === 'paid' ? 100 : 500} value={evidence} onChange={e => setEvidence(e.target.value)} />
      </label>}
      {failure && <p role="alert">{failure}</p>}
    </AdminDialog>}
  </aside>;
}

export function AdminPayouts() {
  // Data & Selection State
  const [payouts, setPayouts] = useState<PayoutExtended[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedPayoutId, setSelectedPayoutId] = useState<string>('');
  const queue = useSearchParams()[0].get('queue');
  const [statusFilter, setStatusFilter] = useState<PayoutStatusFilter>(queue === 'REQUESTED' ? 'REQUESTED' : 'all');
  const [searchQuery, setSearchQuery] = useState('');

  // Vendors & Settlement Detail State
  const [vendors, setVendors] = useState<AdminVendorResponse[]>([]);

  const [tab, setTab] = useState<Detail['kind']>('payout');
  const [periods, setPeriods] = useState<SettlementResponse[]>([]);
  const [periodId, setPeriodId] = useState('');
  const [periodFilter, setPeriodFilter] = useState('all');
  const [periodQuery, setPeriodQuery] = useState('');
  const [vendorError, setVendorError] = useState(false);
  const [periodError, setPeriodError] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [genVendorId, setGenVendorId] = useState('');
  const [genPeriodStart, setGenPeriodStart] = useState('');
  const [genPeriodEnd, setGenPeriodEnd] = useState('');
  const [genError, setGenError] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const generating = useRef(false);

  function loadSettlementsData() {
    setLoading(true);
    setRevision(n => n + 1);
  }

  function refresh(message: string) {
    setNotice(message);
    loadSettlementsData();
  }

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      allPages(page => adminPayoutService.getPayoutRequests({ page, size: 100 })),
      allPages(page => adminSettlementService.getSettlements({ page, size: 50 })),
      allPages(page => adminVendorService.getVendors({ page, size: 100 })),
    ]).then(([requests, settlements, partners]) => {
      if (!active) return;
      const list = partners.status === 'fulfilled' ? partners.value : [];
      const cycles = settlements.status === 'fulfilled' ? settlements.value : [];
      setVendors(list);
      setVendorError(partners.status === 'rejected');
      setPeriods(cycles);
      setPeriodError(settlements.status === 'rejected' ? getAdminSettlementError(settlements.reason) : '');
      setErrorMessage(requests.status === 'rejected' ? getAdminSettlementError(requests.reason) : null);
      const vendorMap = new Map(list.map(v => [v.id, v]));
      const cycleMap = new Map(cycles.map(c => [c.id, c]));
      setPayouts(requests.status === 'rejected' ? [] : requests.value.map(request => {
        const vendor = vendorMap.get(request.vendorId);
        const cycle = cycleMap.get(request.settlementId);
        return {
          ...request,
          vendorName: vendor?.businessName || request.vendorId,
          bankName: vendor?.bankName ?? undefined,
          bankAccountNumber: vendor?.bankAccountNumber ?? undefined,
          bankAccountHolder: vendor?.bankAccountHolder ?? undefined,
          periodText: cycle ? period(cycle) : undefined,
        };
      }));
      setLoading(false);
    });
    return () => { active = false; };
  }, [revision]);

  async function handleGenerateSettlementSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    if (generating.current) return;
    if (!genVendorId || !genPeriodStart || !genPeriodEnd || genPeriodStart > genPeriodEnd) {
      setGenError('Chọn đối tác và khoảng ngày hợp lệ.');
      return;
    }
    generating.current = true;
    setIsGenerating(true);
    try {
      const result = await adminSettlementService.generateSettlement({
        vendorId: genVendorId, periodStart: genPeriodStart, periodEnd: genPeriodEnd,
      });
      setIsGenerateModalOpen(false);
      openPeriod(result.id);
      refresh('Đã tạo kỳ đối soát.');
    } catch (err) {
      setGenError(getAdminSettlementError(err));
    } finally {
      generating.current = false;
      setIsGenerating(false);
    }
  }

  function openPeriod(id: string) {
    setPeriodFilter('all');
    setPeriodQuery('');
    setPeriodId(id);
    setTab('settlement');
  }
  // Metrics
  const metrics = useMemo(() => calculatePayoutMetrics(payouts), [payouts]);

  // Filtered List
  const filteredPayouts = useMemo(() => {
    return filterPayouts(payouts, searchQuery, statusFilter);
  }, [payouts, searchQuery, statusFilter]);

  const PAGE_SIZE = 8;
  const [currentPage, setCurrentPage] = useState(1);

  const totalPages = Math.ceil(filteredPayouts.length / PAGE_SIZE) || 1;
  const activePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedPayouts = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filteredPayouts.slice(start, start + PAGE_SIZE);
  }, [filteredPayouts, activePage]);


  const selectedPayout = paginatedPayouts.find(p => p.id === selectedPayoutId) ?? paginatedPayouts[0];
  const vendorName = (id: string) => vendors.find(v => v.id === id)?.businessName || id;
  const visiblePeriods = periods.filter(c =>
    (periodFilter === 'all' || periodFilter === c.status)
    && [c.id, c.settlementCode, vendorName(c.vendorId), period(c)].some(v => v?.toLowerCase().includes(periodQuery.toLowerCase().trim())));
  const cycle = visiblePeriods.find(c => c.id === periodId) ?? visiblePeriods[0];
  const handleExportStatement = () => {
    const csvContent = exportPayoutsCsv(filteredPayouts);
    const blob = new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `DANASEA_Payout_Statement_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(`Đã xuất ${filteredPayouts.length} lệnh chi trả ra file CSV báo cáo`);
  };


  return (
    <div className="admin-payouts">
      <div className="finance-tools finance-toolbar">
        <AdminFilterTabs label="Loại hồ sơ" value={tab} onChange={v => setTab(v === 'settlement' ? 'settlement' : 'payout')}
          items={[{value:'payout',label:'Yêu cầu rút tiền'}, {value:'settlement',label:'Kỳ đối soát'}]} />
        <AdminButton disabled={loading} onClick={loadSettlementsData}><RefreshCw size={14} /> Làm mới</AdminButton>
        {tab === 'settlement' && <AdminButton variant="primary" disabled={loading || vendorError || !!periodError}
          onClick={() => {
            setGenVendorId(''); setGenPeriodStart(''); setGenPeriodEnd(''); setGenError(''); setIsGenerateModalOpen(true);
          }}><Plus size={14} /> Đối soát mới</AdminButton>}
      </div>
      {!loading && vendorError && <p role="alert">Không tải được danh sách đối tác. Đang hiển thị mã đối tác.</p>}
      {!loading && tab === 'payout' && periodError && <p role="alert">Không tải được kỳ đối soát liên quan.</p>}
      {loading ? <AdminState kind="loading" title="Đang tải dữ liệu…" /> :
        tab === 'settlement' ? periodError ? <AdminState kind="error" title="Không tải được các kỳ đối soát" description={periodError} /> : (
        <div className="admin-payouts__workspace">
          <div className="admin-payouts__master">
            <div className="admin-payouts__master-header">
              <strong>Kỳ đối soát · {visiblePeriods.length} / {periods.length}</strong>
              <AdminFilterTabs label="Trạng thái kỳ" value={periodFilter} onChange={setPeriodFilter}
                items={['all','DRAFT','PENDING','FINALIZED','PAID'].map(value => ({
                  value, label: value === 'all' ? 'Tất cả' : labels[value as SettlementResponse['status']],
                  count: periods.filter(c => value === 'all' || c.status === value).length,
                }))} />
              <div className="admin-payouts__search-box"><Search size={14} className="admin-payouts__search-icon"/>
              <input type="search" className="admin-payouts__search-input" aria-label="Tìm kỳ đối soát"
                placeholder="Tìm mã kỳ, đối tác hoặc ngày" value={periodQuery} onChange={e => setPeriodQuery(e.target.value)} /></div>
            </div>
            <div className="admin-payouts__list">
              {!visiblePeriods.length && <AdminState kind="empty" title="Không có kỳ đối soát phù hợp" />}
              {visiblePeriods.map(c => <button key={c.id} type="button" aria-pressed={cycle?.id === c.id}
                className={'admin-payouts__item finance-period' + (cycle?.id === c.id ? ' admin-payouts__item--selected' : '')}
                onClick={() => setPeriodId(c.id)}>
                <span><strong>{formatDisplayCode(c.settlementCode || c.id, 'STL')}</strong><AdminBadge tone={c.status === 'PAID' ? 'teal' : c.status === 'FINALIZED' ? 'neutral' : 'amber'}>{labels[c.status] || c.status}</AdminBadge></span>
                <b>{vendorName(c.vendorId)}</b>
                <span>{period(c)}<strong>{money(c.netPayableAmount)}</strong></span>
              </button>)}
            </div>
          </div>
          {cycle && <FinanceDetail key={'settlement'+cycle.id} kind="settlement" id={cycle.id} vendor={vendorName(cycle.vendorId)} openPeriod={openPeriod} refresh={refresh} />}
        </div>
      ) : errorMessage ? <AdminState kind="error" title="Không tải được yêu cầu rút tiền" description={errorMessage} /> : <>
      <div className="admin-payouts__summary-strip" aria-label="Tóm tắt trạng thái chi trả">
        <div className="admin-payouts__summary-item">
          <span>Tổng số lệnh:</span>
          <strong style={{ color: 'var(--admin-ink, #171717)' }}>{metrics.totalCount}</strong>
        </div>
        <div className="admin-payouts__summary-divider" />
        <div className="admin-payouts__summary-item">
          <span className="admin-payouts__summary-badge admin-payouts__summary-badge--pending">
            <Clock size={14} />
            Chờ duyệt: {metrics.pendingCount}
          </span>
          <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)' }}>
            ({metrics.totalPendingAmount.toLocaleString('vi-VN')} đ)
          </span>
        </div>
        <div className="admin-payouts__summary-divider" />
        <div className="admin-payouts__summary-item">
          <span className="admin-payouts__summary-badge" style={{ color: '#0284c7' }}>
            <Check size={14} />
            Đã duyệt: {metrics.approvedCount}
          </span>
          <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)' }}>
            ({metrics.totalApprovedAmount.toLocaleString('vi-VN')} đ)
          </span>
        </div>
        <div className="admin-payouts__summary-divider" />
        <div className="admin-payouts__summary-item">
          <span className="admin-payouts__summary-badge admin-payouts__summary-badge--paid">
            <CheckCircle2 size={14} />
            Đã chi trả: {metrics.paidCount}
          </span>
          <span style={{ fontSize: 12, color: 'var(--admin-muted, #737373)' }}>
            ({metrics.totalPaidAmount.toLocaleString('vi-VN')} đ)
          </span>
        </div>
        <div className="admin-payouts__summary-divider" />
        <div className="admin-payouts__summary-item">
          <span className="admin-payouts__summary-badge finance-rejected"><CircleX size={14}/> Từ chối: {metrics.rejectedCount}</span>
        </div>
      </div>

      {/* Master-Detail Console Workspace */}
      <div className="admin-payouts__workspace">
        {/* Left Column: Master List */}
        <div className="admin-payouts__master">
          <div className="admin-payouts__master-header">
            <div className="admin-payouts__master-title-row">
              <span className="admin-payouts__master-title">
                <CreditCard size={18} style={{ color: 'var(--admin-primary, #0B5D6F)' }} />
                Danh sách lệnh chi trả
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--admin-muted, #595959)', fontWeight: 600 }}>
                  {filteredPayouts.length} / {payouts.length} lệnh
                </span>
              </div>
            </div>

            {/* Filter Tabs */}
            <AdminFilterTabs
              label="Lọc trạng thái lệnh chi"
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val as PayoutStatusFilter);
                setCurrentPage(1);
              }}
              items={[
                { value: 'all', label: 'Tất cả', count: metrics.totalCount },
                { value: 'REQUESTED', label: 'Chờ duyệt', count: metrics.pendingCount },
                { value: 'APPROVED', label: 'Đã duyệt', count: metrics.approvedCount },
                { value: 'PAID', label: 'Đã chi trả', count: metrics.paidCount },
                { value: 'REJECTED', label: 'Từ chối', count: metrics.rejectedCount },
              ]}
            />

            {/* Action Bar: Search & Export */}
            <div className="admin-payouts__action-bar">
              <div className="admin-payouts__search-box">
                <Search size={14} className="admin-payouts__search-icon" aria-hidden="true" />
                <input
                  type="text"
                  placeholder="Tìm theo mã lệnh, đối tác, số TK..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="admin-payouts__search-input"
                  aria-label="Tìm kiếm lệnh chi trả"
                />
              </div>

              <AdminButton
                variant="secondary"
                onClick={handleExportStatement}
                disabled={filteredPayouts.length === 0}
                title="Xuất bảng kê chi trả ra file CSV"
              >
                <Download size={14} aria-hidden="true" />
                Xuất CSV
              </AdminButton>
            </div>
          </div>

          {/* List Body with Skeleton / Empty / Error */}
          <div className="admin-payouts__list-viewport">
            <div className="admin-payouts__list" role="list" aria-label="Danh sách các lệnh chi">
            {paginatedPayouts.length === 0 ? (
              <AdminState kind="empty" title="Không có yêu cầu rút tiền phù hợp" description="Kiểm tra trạng thái và từ khóa đang chọn." />
            ) : (
              paginatedPayouts.map((p) => {
                const isSelected = p.id === selectedPayout?.id;
                return (
                  <div
                    key={p.id}
                    role="listitem"
                    tabIndex={0}
                    className={`admin-payouts__item ${isSelected ? 'admin-payouts__item--selected' : ''}`}
                    onClick={() => setSelectedPayoutId(p.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPayoutId(p.id);
                      }
                    }}
                    aria-selected={isSelected}
                  >
                    <div className="admin-payouts__item-top">
                      <span className="admin-payouts__item-id" title={p.id}>
                        #{formatDisplayCode(p.payoutCode || p.id, 'PAYV')}
                      </span>
                      <AdminBadge
                        tone={
                          p.status === 'PAID'
                            ? 'teal'
                            : p.status === 'APPROVED'
                            ? 'neutral'
                            : p.status === 'REQUESTED'
                            ? 'amber'
                            : 'rose'
                        }
                      >
                        {p.status === 'PAID'
                          ? 'Đã chi trả'
                          : p.status === 'APPROVED'
                          ? 'Đã duyệt'
                          : p.status === 'REQUESTED'
                          ? 'Chờ duyệt'
                          : 'Từ chối'}
                      </AdminBadge>
                    </div>

                    <div className="admin-payouts__item-vendor" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>{p.vendorName}</span>
                      {p.vendorBadgeTier === 'TOP_RATED' && (
                        <AdminBadge tone="amber">Ưu tiên · {getBadgeTierLabel('TOP_RATED')}</AdminBadge>
                      )}
                    </div>

                    <div className="admin-payouts__item-meta">
                      <span>{p.periodText}</span>
                      <span className="admin-payouts__item-amount">
                        {p.amount.toLocaleString('vi-VN')} đ
                      </span>
                    </div>
                  </div>
                );
              })
            )}
            </div>
          </div>

          {!loading && !errorMessage && filteredPayouts.length > 0 && (
            <AdminPagination
              currentPage={activePage}
              totalPages={totalPages}
              totalRecords={filteredPayouts.length}
              pageSize={PAGE_SIZE}
              recordLabel="lệnh chi trả"
              onPageChange={setCurrentPage}
            />
          )}
        </div>

          {selectedPayout && <FinanceDetail key={'payout'+selectedPayout.id} kind="payout" id={selectedPayout.id} vendor={selectedPayout.vendorName} openPeriod={openPeriod} refresh={refresh} />}
        </div>
      </>}
      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />
      <AdminDialog
        open={isGenerateModalOpen}
        onClose={() => !isGenerating && setIsGenerateModalOpen(false)}
        variant="modal"
        title="Khởi tạo kỳ đối soát tài chính mới"
        description="Quét toàn bộ các đơn hàng con hoàn tất trong khoảng thời gian để kết chuyển doanh thu và tính phí hoa hồng sàn."
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, width: '100%' }}>
            <AdminButton disabled={isGenerating} onClick={() => setIsGenerateModalOpen(false)}>
              Hủy
            </AdminButton>
            <AdminButton variant="primary" disabled={isGenerating} onClick={handleGenerateSettlementSubmit}>
              {isGenerating ? 'Đang khởi tạo...' : 'Khởi tạo đối soát'}
            </AdminButton>
          </div>
        }
      >
        {genError && <p role="alert">{genError}</p>}
        <form onSubmit={handleGenerateSettlementSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontWeight: 600, fontSize: 12, color: 'var(--admin-secondary, #525252)' }}>
              Đối tác vận hành (Vendor):
            </label>
            <select
              value={genVendorId}
              onChange={(e) => setGenVendorId(e.target.value)}
              className="admin-payouts__search-input"
              style={{ width: '100%', padding: '8px 12px', background: '#fff' }}
              required
            >
              <option value="">-- Chọn đối tác --</option>
              {vendors.map(v => (
                <option key={v.id} value={v.id}>
                  {v.businessName || `#${formatDisplayCode((v as { vendorCode?: string }).vendorCode || v.id, 'VEN')}`}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontWeight: 600, fontSize: 12, color: 'var(--admin-secondary, #525252)' }}>
                Từ ngày (Period Start):
              </label>
              <input
                type="date"
                value={genPeriodStart}
                onChange={(e) => setGenPeriodStart(e.target.value)}
                className="admin-payouts__search-input"
                style={{ width: '100%', padding: '8px 12px' }}
                required
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontWeight: 600, fontSize: 12, color: 'var(--admin-secondary, #525252)' }}>
                Đến ngày (Period End):
              </label>
              <input
                type="date"
                value={genPeriodEnd}
                onChange={(e) => setGenPeriodEnd(e.target.value)}
                className="admin-payouts__search-input"
                style={{ width: '100%', padding: '8px 12px' }}
                required
              />
            </div>
          </div>
        </form>
      </AdminDialog>
    </div>
  );
}
