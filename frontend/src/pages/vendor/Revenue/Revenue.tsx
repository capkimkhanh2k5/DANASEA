import { useState, useEffect, useCallback, useMemo } from 'react';
import { vendorSettlementService } from '../../../services/vendorSettlementService';
import { vendorPayoutService } from '../../../services/vendorPayoutService';
import { vendorProfileService, type VendorProfileDto } from '../../../services/vendorProfileService';
import { vendorOrderService } from '../../../services/vendorOrderService';
import { vendorService } from '../../../services/vendorService';
import { vendorReportService } from '../../../services/vendorReportService';
import type { VendorSubOrderDto } from '../../../types/vendorOrder';
import { 
  Printer, 
  Download, 
  Search, 
  RotateCcw, 
  X, 
  Wallet, 
  ArrowUpRight, 
  Clock, 
  CheckCircle2, 
  AlertCircle
} from 'lucide-react';
import { SettlementStatementDocument } from './SettlementStatementDocument';
import { 
  AtlasPageHeader, 
  AtlasMetricCard, 
  AtlasSegmentedTabs,
  AtlasBadge, 
  AtlasButton,
  AtlasPagination
} from '../../../components/vendor/atlas/AtlasDesignSystem';
import { toast } from '../../../store/useToastStore';
import { formatDisplayCode } from '../../../utils/displayCode';

export type TimeRangeFilter = 'TODAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'ALL_TIME';

export interface CashflowTransaction {
  id: string;
  code: string;
  dateStr: string;
  timestamp: number;
  serviceName: string;
  customerName: string;
  quantity: number;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
  status: 'AVAILABLE' | 'ESCROW' | 'REFUNDED';
  orderStatus: string;
}

export interface SettlementItem {
  id: string;
  subOrderCode: string;
  serviceName: string;
  slotTime: string;
  customerName: string;
  quantity: number;
  unitPrice: number;
  gross: number;
  rate: string;
  commission: number;
  net: number;
}

export interface SettlementPeriod {
  id: string;
  code: string;
  dateRange: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
  payoutDate: string;
  status: 'PAID' | 'PENDING';
  itemsCount: number;
}

export function Revenue() {
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('THIS_MONTH');
  const [activeTab, setActiveTab] = useState<'ALL' | 'AVAILABLE' | 'ESCROW' | 'REFUNDED' | 'SETTLEMENTS'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [isLoading, setIsLoading] = useState(false);

  // Raw DB data
  const [orders, setOrders] = useState<VendorSubOrderDto[]>([]);
  const [eligibleBalance, setEligibleBalance] = useState(0);
  const [serviceNames, setServiceNames] = useState<Map<string, string>>(new Map());
  const [settlementPeriods, setSettlementPeriods] = useState<SettlementPeriod[]>([]);
  const [vendorProfile, setVendorProfile] = useState<VendorProfileDto | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    vendorProfileService.getProfile().then((p) => {
      setVendorProfile(p);
    }).catch(() => {});
  }, []);

  // Fetch live orders & settlements from DB
  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [ordersRes, eligibleRes, settleRes, servicesRes] = await Promise.allSettled([
        vendorOrderService.getVendorOrders(0, 100),
        vendorPayoutService.getEligibleSettlements(),
        vendorSettlementService.getSettlements({ size: 20 }),
        vendorService.getMyServices(),
      ]);

      if (ordersRes.status === 'rejected' && settleRes.status === 'rejected') {
        setLoadError('Không thể tải dữ liệu doanh thu. Vui lòng kiểm tra kết nối và thử lại.');
      }

      if (ordersRes.status === 'fulfilled' && ordersRes.value?.content?.length) {
        const rawOrders = ordersRes.value.content;
        const details = await Promise.allSettled(
          rawOrders.map((so) => vendorOrderService.getSubOrder(so.id))
        );
        const enriched = rawOrders.map((so, idx) => {
          const detail = details[idx];
          return detail?.status === 'fulfilled' && detail.value ? { ...so, ...detail.value } : so;
        });
        setOrders(enriched);
      } else {
        setOrders([]);
      }

      if (eligibleRes.status === 'fulfilled') {
        const totalEligible = (eligibleRes.value || []).reduce(
          (acc, c) => acc + (Number(c.remainingEligibleBalance) || 0),
          0
        );
        setEligibleBalance(totalEligible);
      } else {
        setEligibleBalance(0);
      }

      if (servicesRes.status === 'fulfilled' && servicesRes.value) {
        const sMap = new Map<string, string>();
        servicesRes.value.forEach((s) => sMap.set(s.id, s.name));
        setServiceNames(sMap);
      }

      if (settleRes.status === 'fulfilled' && settleRes.value?.content) {
        const mapped: SettlementPeriod[] = settleRes.value.content.map((s) => {
          const grossAmt = Number(s.grossAmount) || 0;
          const commAmt = Number(s.commissionAmount) || 0;
          return {
            id: s.id,
            code: `#SET-${s.periodStart.replace(/-/g, '').substring(0, 6)}-${s.id.substring(0, 4)}`,
            dateRange: `${s.periodStart} – ${s.periodEnd}`,
            grossAmount: grossAmt,
            commissionRate: grossAmt > 0 ? commAmt / grossAmt : 0,
            commissionAmount: commAmt,
            netAmount: Number(s.netPayableAmount) || 0,
            payoutDate: (s.status === 'PAID' || s.status === 'FINALIZED') ? 'Đã thanh toán ngân hàng' : 'Đang xử lý đối soát',
            status: (s.status === 'PAID' || s.status === 'FINALIZED') ? 'PAID' : 'PENDING',
            itemsCount: 0,
          };
        });
        setSettlementPeriods(mapped);
      } else {
        setSettlementPeriods([]);
      }
    } catch {
      setLoadError('Đã xảy ra lỗi khi tải dữ liệu doanh thu.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!showPrintModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPrintModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPrintModal]);

  // Only count paid sub-orders (DAN-23) and use eligible-settlements for withdrawable balance (DAN-01)
  const transactions: CashflowTransaction[] = useMemo(() => {
    const PAID_ORDER_STATUSES = new Set(['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW']);
    const REFUND_ORDER_STATUSES = new Set(['REFUNDED', 'PARTIALLY_REFUNDED']);

    return orders
      .filter((o) => {
        const payStatus = (o.paymentStatus || '').toUpperCase();
        if (REFUND_ORDER_STATUSES.has(o.status)) return true;
        if (!PAID_ORDER_STATUSES.has(o.status)) return false;
        if (payStatus && payStatus !== 'PAID') return false;
        return true;
      })
      .map((o) => {
        const gross = Number(o.finalAmount ?? o.subtotalAmount ?? (o.unitPrice * (o.quantity || 1))) || 0;
        const commission = Number(o.commissionAmount) || 0;
        const rawRate = o.commissionRate != null ? Number(o.commissionRate) : 0;
        const basis = Number(o.subtotalAmount) || gross;
        const rate = rawRate > 0 ? (rawRate > 1 ? rawRate / 100 : rawRate) : (basis > 0 ? commission / basis : 0);
        const net = o.vendorPayoutAmount != null ? Number(o.vendorPayoutAmount) : gross - commission;
        const dateSource = o.createdAt || o.checkedInAt || o.bookingDate;
        const createdDate = dateSource ? new Date(dateSource) : new Date();

        let cashStatus: CashflowTransaction['status'] = 'ESCROW';
        if (o.status === 'CHECKED_IN' || o.status === 'COMPLETED' || o.status === 'NO_SHOW') {
          cashStatus = 'AVAILABLE';
        } else if (REFUND_ORDER_STATUSES.has(o.status)) {
          cashStatus = 'REFUNDED';
        }

        return {
          id: o.id,
          code: `#${formatDisplayCode(o.subOrderCode || o.id, 'SUB')}`,
          dateStr: (o.bookingDate || (dateSource ? dateSource.slice(0, 10) : '—')),
          timestamp: createdDate.getTime(),
          serviceName: o.serviceName || serviceNames.get(o.serviceId) || 'Dịch vụ trải nghiệm biển',
          customerName: o.customerName || 'Khách đặt chỗ',
          quantity: o.quantity || 1,
          grossAmount: gross,
          commissionRate: rate,
          commissionAmount: commission,
          netAmount: net,
          status: cashStatus,
          orderStatus: o.status,
        };
      });
  }, [orders, serviceNames]);

  // Filter transactions by time range
  const timeFilteredTransactions = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayOfWeek = now.getDay() || 7;
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek + 1).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    return transactions.filter((t) => {
      if (timeRange === 'TODAY') return t.timestamp >= startOfToday;
      if (timeRange === 'THIS_WEEK') return t.timestamp >= startOfWeek;
      if (timeRange === 'THIS_MONTH') return t.timestamp >= startOfMonth;
      return true;
    });
  }, [transactions, timeRange]);

  const metrics = useMemo(() => {
    const valid = timeFilteredTransactions.filter((t) => t.status !== 'REFUNDED');
    const gross = valid.reduce((acc, t) => acc + t.grossAmount, 0);
    const net = valid.reduce((acc, t) => acc + t.netAmount, 0);
    const commission = valid.reduce((acc, t) => acc + t.commissionAmount, 0);

    const inEscrow = timeFilteredTransactions
      .filter((t) => t.status === 'ESCROW')
      .reduce((acc, t) => acc + t.netAmount, 0);

    return {
      gross,
      net,
      commission,
      available: eligibleBalance,
      inEscrow,
    };
  }, [timeFilteredTransactions, eligibleBalance]);

  // Filtered table rows based on activeTab and searchQuery
  const filteredRows = useMemo(() => {
    if (activeTab === 'SETTLEMENTS') return [];

    return timeFilteredTransactions.filter((t) => {
      if (activeTab !== 'ALL' && t.status !== activeTab) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          t.code.toLowerCase().includes(q) ||
          t.serviceName.toLowerCase().includes(q) ||
          t.customerName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [timeFilteredTransactions, activeTab, searchQuery]);

  // Tab counts
  const countAvailable = timeFilteredTransactions.filter((t) => t.status === 'AVAILABLE').length;
  const countEscrow = timeFilteredTransactions.filter((t) => t.status === 'ESCROW').length;
  const countRefunded = timeFilteredTransactions.filter((t) => t.status === 'REFUNDED').length;

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const paginatedRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleExportCSV = async () => {
    if (filteredRows.length === 0) {
      toast.error('Không có dữ liệu giao dịch để xuất file CSV.');
      return;
    }

    const now = new Date();
    const toDateStr = now.toISOString().slice(0, 10);
    let fromDateStr = toDateStr;
    if (timeRange === 'THIS_WEEK') {
      const dayOfWeek = now.getDay() || 7;
      const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek + 1);
      fromDateStr = startOfWeek.toISOString().slice(0, 10);
    } else if (timeRange === 'THIS_MONTH') {
      fromDateStr = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    } else if (timeRange === 'ALL_TIME') {
      fromDateStr = new Date(now.getTime() - 90 * 86400000).toISOString().slice(0, 10);
    }

    try {
      // 1. Try server-side official report export
      await vendorReportService.exportReport('revenue', fromDateStr, toDateStr, 'day');
      toast.success('Đã tải báo cáo doanh thu chính thức từ hệ thống!');
      return;
    } catch {
      // 2. Fallback to client-side formatted CSV
      const csvRows = [
        ['Mã Giao Dịch', 'Thời Gian', 'Dịch Vụ', 'Khách Hàng', 'Số Lượng', 'Doanh Thu Gộp', 'Khấu Trừ Sàn', 'Thực Nhận', 'Trạng Thái Dòng Tiền'],
        ...filteredRows.map((item) => [
          `"${item.code}"`,
          `"${item.dateStr}"`,
          `"${item.serviceName}"`,
          `"${item.customerName}"`,
          item.quantity.toString(),
          item.grossAmount.toString(),
          item.commissionAmount.toString(),
          item.netAmount.toString(),
          `"${item.status === 'AVAILABLE' ? 'Khả dụng' : item.status === 'ESCROW' ? 'Đang ký quỹ' : 'Đã hoàn tiền'}"`,
        ]),
      ];

      const csvString = '\uFEFF' + csvRows.map((e) => e.join(',')).join('\r\n');
      const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `DANASEA_DONG_TIEN_${timeRange}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Đã xuất ${filteredRows.length} dòng giao dịch thành công!`);
    }
  };

  return (
    <>
      <div className="w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5 print:hidden">
        {/* 1. Header Toolbar with Time Range Switcher */}
        <AtlasPageHeader
          title="Doanh thu & Dòng tiền đối tác"
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Time Range Selector */}
              <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 text-xs font-medium text-slate-600">
                {(
                  [
                    { id: 'TODAY', label: 'Hôm nay' },
                    { id: 'THIS_WEEK', label: 'Tuần này' },
                    { id: 'THIS_MONTH', label: 'Tháng này' },
                    { id: 'ALL_TIME', label: 'Tất cả' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      setTimeRange(r.id);
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                      timeRange === r.id
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'hover:text-slate-900'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <AtlasButton
                variant="outline"
                size="md"
                onClick={() => setShowPrintModal(true)}
                icon={<Printer className="w-4 h-4 text-slate-500" />}
              >
                In biên bản
              </AtlasButton>

              <AtlasButton
                variant="primary"
                size="md"
                onClick={handleExportCSV}
                icon={<Download className="w-4 h-4" />}
              >
                Xuất CSV
              </AtlasButton>
            </div>
          }
        />

        {/* 2. Atlas 4-Card Cashflow & Revenue Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <AtlasMetricCard
            label="Doanh thu thực nhận (Net)"
            value={`${metrics.net.toLocaleString('vi-VN')} đ`}
            accent="emerald"
            icon={<Wallet className="w-5 h-5 text-emerald-600" />}
          />

          <AtlasMetricCard
            label="Số dư khả dụng rút"
            value={`${metrics.available.toLocaleString('vi-VN')} đ`}
            accent="sky"
            icon={<CheckCircle2 className="w-5 h-5 text-sky-600" />}
          />

          <AtlasMetricCard
            label="Đang ký quỹ / Giữ chỗ"
            value={`${metrics.inEscrow.toLocaleString('vi-VN')} đ`}
            accent="amber"
            icon={<Clock className="w-5 h-5 text-amber-600" />}
          />

          <AtlasMetricCard
            label="Khấu trừ hoa hồng sàn"
            value={`-${metrics.commission.toLocaleString('vi-VN')} đ`}
            accent="rose"
            icon={<ArrowUpRight className="w-5 h-5 text-rose-600" />}
          />
        </div>

        {/* 3. Unified Card Container: Cashflow Ledger (Atlas Standard Table Layout) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
          {/* Card Head: Segmented Tabs */}
          <div className="p-4 sm:p-5 border-b border-slate-100">
            <AtlasSegmentedTabs<typeof activeTab>
              activeTab={activeTab}
              onChange={(tab) => {
                setActiveTab(tab);
                setCurrentPage(1);
              }}
              tabs={[
                { id: 'ALL', label: 'Tất cả dòng tiền', count: timeFilteredTransactions.length },
                { id: 'AVAILABLE', label: 'Đã phục vụ (Chờ đối soát)', count: countAvailable },
                { id: 'ESCROW', label: 'Đang ký quỹ (Chờ chạy)', count: countEscrow },
                { id: 'REFUNDED', label: 'Đã hoàn tiền', count: countRefunded },
                { id: 'SETTLEMENTS', label: 'Kỳ đối soát định kỳ', count: settlementPeriods.length },
              ]}
            />
          </div>

          {/* Conditional Rendering: Cashflow Ledger vs Period History Table */}
          {activeTab !== 'SETTLEMENTS' ? (
            <>
              {/* Card Toolbar */}
              <div className="p-3.5 border-b border-slate-100 bg-[#fbfcfd] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[260px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Tìm theo mã đơn, tên tour, khách hàng..."
                    className="w-full h-10 pl-10 pr-9 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTab('ALL');
                    setCurrentPage(1);
                    loadData();
                    toast.success('Đã làm mới sổ cái dòng tiền!');
                  }}
                  className="h-10 w-10 flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 shadow-xs transition-colors cursor-pointer shrink-0"
                  aria-label="Làm mới sổ cái"
                >
                  <RotateCcw className="w-4 h-4 text-slate-600" />
                </button>
              </div>

              {/* Table Body */}
              <div className="overflow-x-auto flex-1 scrollbar-thin">
                <table className="w-full text-left text-sm border-collapse table-auto">
                  <thead>
                    <tr className="bg-[#f8f9fa] text-slate-600 text-xs font-semibold border-b border-slate-200/80">
                      <th className="py-3.5 px-4 w-[130px]">Mã giao dịch</th>
                      <th className="py-3.5 px-4 w-[160px]">Thời gian</th>
                      <th className="py-3.5 px-4">Dịch vụ &amp; khách hàng</th>
                      <th className="py-3.5 px-4 text-right w-[140px]">Doanh thu gộp</th>
                      <th className="py-3.5 px-4 text-right w-[130px]">Khấu trừ sàn</th>
                      <th className="py-3.5 px-4 text-right w-[140px]">Thực nhận</th>
                      <th className="py-3.5 px-4 text-center w-[150px]">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {isLoading ? (
                      Array.from({ length: 4 }).map((_, idx) => (
                        <tr key={`sk-${idx}`}>
                          <td className="py-4 px-4"><div className="h-4 w-20 bg-slate-200/80 rounded" /></td>
                          <td className="py-4 px-4"><div className="h-4 w-28 bg-slate-200/80 rounded" /></td>
                          <td className="py-4 px-4"><div className="h-4 w-40 bg-slate-200/80 rounded" /></td>
                          <td className="py-4 px-4 text-right"><div className="h-4 w-24 bg-slate-200/80 rounded ml-auto" /></td>
                          <td className="py-4 px-4 text-right"><div className="h-4 w-20 bg-slate-200/80 rounded ml-auto" /></td>
                          <td className="py-4 px-4 text-right"><div className="h-4 w-24 bg-slate-200/80 rounded ml-auto" /></td>
                          <td className="py-4 px-4 text-center"><div className="h-6 w-20 bg-slate-200/80 rounded-full mx-auto" /></td>
                        </tr>
                      ))
                    ) : loadError ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center">
                          <div className="flex flex-col items-center justify-center gap-3 max-w-sm mx-auto">
                            <AlertCircle className="w-7 h-7 text-rose-500 stroke-[1.5]" />
                            <p className="text-sm font-medium text-slate-700">{loadError}</p>
                            <AtlasButton variant="outline" size="sm" onClick={loadData}>
                              Thử lại
                            </AtlasButton>
                          </div>
                        </td>
                      </tr>
                    ) : paginatedRows.length > 0 ? (
                      paginatedRows.map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-4 px-4 font-mono font-semibold text-slate-900 text-xs">
                            {tx.code}
                          </td>
                          <td className="py-4 px-4 text-slate-600 tabular-nums text-xs">
                            {tx.dateStr}
                          </td>
                          <td className="py-4 px-4">
                            <div className="flex flex-col">
                              <span className="font-semibold text-slate-900 text-sm">{tx.serviceName}</span>
                              <span className="text-xs text-slate-600 mt-0.5">
                                {tx.customerName} • {tx.quantity} vé
                              </span>
                            </div>
                          </td>
                          <td className="py-4 px-4 text-right font-medium text-slate-900 tabular-nums">
                            +{tx.grossAmount.toLocaleString('vi-VN')} đ
                          </td>
                          <td className="py-4 px-4 text-right text-rose-600 tabular-nums text-xs">
                            -{tx.commissionAmount.toLocaleString('vi-VN')} đ
                          </td>
                          <td className="py-4 px-4 text-right font-bold text-slate-900 tabular-nums">
                            +{tx.netAmount.toLocaleString('vi-VN')} đ
                          </td>
                          <td className="py-4 px-4 text-center">
                            {tx.status === 'AVAILABLE' && (
                              <AtlasBadge label="Đã phục vụ" variant="success" dot />
                            )}
                            {tx.status === 'ESCROW' && (
                              <AtlasBadge label="Đang ký quỹ" variant="warning" dot />
                            )}
                            {tx.status === 'REFUNDED' && (
                              <AtlasBadge label="Đã hoàn tiền" variant="neutral" dot />
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400 text-sm">
                          Chưa phát sinh giao dịch dòng tiền trong khoảng thời gian này
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <AtlasPagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={filteredRows.length}
                pageSize={pageSize}
                onPageSizeChange={setPageSize}
                onPageChange={setCurrentPage}
              />
            </>
          ) : (
            /* Period History Table (Kỳ đối soát định kỳ) */
            <div className="overflow-x-auto flex-1 scrollbar-thin">
              <table className="w-full text-left text-sm border-collapse table-auto">
                <thead>
                  <tr className="bg-[#f8f9fa] text-slate-600 text-xs font-semibold border-b border-slate-200/80">
                    <th className="py-3.5 px-4 w-[160px]">Mã kỳ đối soát</th>
                    <th className="py-3.5 px-4">Khoảng thời gian</th>
                    <th className="py-3.5 px-4 text-right w-[150px]">Doanh thu gộp</th>
                    <th className="py-3.5 px-4 text-right w-[130px]">Khấu trừ</th>
                    <th className="py-3.5 px-4 text-right w-[150px]">Thực nhận</th>
                    <th className="py-3.5 px-4 text-center w-[150px]">Trạng thái</th>
                    <th className="py-3.5 px-4 text-center w-[120px]">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {settlementPeriods.length > 0 ? (
                    settlementPeriods.map((period) => (
                      <tr key={period.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-4 px-4 font-mono font-bold text-slate-900 text-xs">
                          {period.code}
                        </td>
                        <td className="py-4 px-4 text-slate-600 font-mono text-xs">
                          {period.dateRange}
                        </td>
                        <td className="py-4 px-4 text-right font-mono font-medium text-slate-900 tabular-nums">
                          {period.grossAmount.toLocaleString('vi-VN')} đ
                        </td>
                        <td className="py-4 px-4 text-right font-mono text-rose-600 tabular-nums text-xs">
                          -{period.commissionAmount.toLocaleString('vi-VN')} đ
                        </td>
                        <td className="py-4 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {period.netAmount.toLocaleString('vi-VN')} đ
                        </td>
                        <td className="py-4 px-4 text-center">
                          <AtlasBadge
                            label={period.status === 'PAID' ? 'Đã quyết toán' : 'Chờ đối soát'}
                            variant={period.status === 'PAID' ? 'success' : 'warning'}
                            dot
                          />
                        </td>
                        <td className="py-4 px-4 text-center">
                          <button
                            onClick={() => setShowPrintModal(true)}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                          >
                            In biên bản
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400 text-sm">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <AlertCircle className="w-6 h-6 text-slate-300" />
                          <span>Chưa có kỳ đối soát định kỳ nào được chốt trong hệ thống</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Print Statement Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl border border-slate-200 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80">
              <h3 className="text-base font-bold text-slate-900">
                Biên bản đối soát & Quyết toán tài chính
              </h3>
              <button
                onClick={() => setShowPrintModal(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng biên bản"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <SettlementStatementDocument
              cycle={{
                code: settlementPeriods[0]?.code || '#SET-CURRENT',
                dateRange: settlementPeriods[0]?.dateRange || new Date().toISOString().slice(0, 10),
                grossAmount: metrics.gross,
                commissionAmount: metrics.commission,
                netAmount: metrics.net,
                status: 'PENDING',
                itemsCount: filteredRows.length,
              }}
              items={filteredRows.map((r) => ({
                id: r.id,
                subOrderCode: r.code,
                serviceName: r.serviceName,
                slotTime: r.dateStr,
                customerName: r.customerName,
                quantity: r.quantity,
                unitPrice: r.grossAmount,
                gross: r.grossAmount,
                rate: `${Math.round(r.commissionRate * 1000) / 10}%`,
                commission: r.commissionAmount,
                net: r.netAmount,
              }))}
              bankInfo={{
                bankName: vendorProfile?.bankName || 'Techcombank',
                accountNumber: vendorProfile?.bankAccountNumber || 'Chưa cập nhật',
              }}
              vendorProfile={vendorProfile}
              onClose={() => setShowPrintModal(false)}
            />

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <AtlasButton variant="outline" size="md" onClick={() => setShowPrintModal(false)}>
                Đóng
              </AtlasButton>
              <AtlasButton variant="primary" size="md" onClick={() => window.print()} icon={<Printer className="w-4 h-4" />}>
                In tài liệu ngay
              </AtlasButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
