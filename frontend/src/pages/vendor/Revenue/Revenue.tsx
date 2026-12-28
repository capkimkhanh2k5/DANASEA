import { formatVnd } from "../../../utils/formatVnd";
import { MoneyAmount } from "../../../components/common/MoneyAmount";
import { useState, useEffect, useCallback, useMemo } from 'react';
import { vendorSettlementService, type SettlementDetailResponse } from '../../../services/vendorSettlementService';
import { vendorPayoutService } from '../../../services/vendorPayoutService';
import { vendorProfileService, type VendorProfileDto } from '../../../services/vendorProfileService';
import {
  vendorReportService,
  type RevenueReportItemDto,
  type VendorCashflowItemDto,
} from '../../../services/vendorReportService';
import { getPresetDateRange, type IsoDateRange } from '../../../utils/analyticsDateRange';
import { CashflowAllocationCard } from './CashflowAllocationCard';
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
  AlertCircle,
} from 'lucide-react';
import { SettlementStatementDocument } from './SettlementStatementDocument';
import {
  AtlasPageHeader,
  AtlasFinancialGrid,
  AtlasMetricCard,
  AtlasSegmentedTabs,
  AtlasBadge,
  AtlasButton,
  AtlasPagination,
} from '../../../components/vendor/atlas/AtlasDesignSystem';
import { AtlasDateRangePicker } from '../../../components/common/AtlasDateRangePicker';
import { MetricInfoTooltip } from '../../../components/common/MetricInfoTooltip';
import { toast } from '../../../store/useToastStore';
import { formatDisplayCode } from '../../../utils/displayCode';
import { useAuthStore } from '../../../store/useAuthStore';

const EXCLUDED_REASON_LABELS: Record<string, string> = {
  FULL_REFUND: 'Đã hoàn tiền toàn phần',
  ACTIVE_DISPUTE: 'Đang có khiếu nại mở',
  DISPUTE_WINDOW_OPEN: 'Đang trong thời hạn khiếu nại',
  PENDING_REFUND: 'Đang chờ xử lý hoàn tiền',
  ACTIVE_DISRUPTION: 'Đang xử lý sự cố chuyến đi',
  NOT_ELIGIBLE: 'Chưa đủ điều kiện quyết toán',
};

function formatExcludedReason(reason?: string | null): string | undefined {
  if (!reason) return undefined;
  const key = reason.trim().toUpperCase();
  return EXCLUDED_REASON_LABELS[key] || reason;
}

export type TimeRangeFilter = 'TODAY' | 'WEEK' | 'MONTH' | 'CUSTOM';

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
  refundAmount?: number;
  isExcluded?: boolean;
  excludedReasonLabel?: string;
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
  status: 'PAID' | 'FINALIZED' | 'PENDING';
  itemsCount: number;
}

export function Revenue() {
  const { user } = useAuthStore();
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('MONTH');
  const [range, setRange] = useState<IsoDateRange>(() => getPresetDateRange('30d'));
  const [activeTab, setActiveTab] = useState<'ALL' | 'AVAILABLE' | 'ESCROW' | 'REFUNDED' | 'SETTLEMENTS'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [isLoading, setIsLoading] = useState(false);

  const [cashflowItems, setCashflowItems] = useState<VendorCashflowItemDto[]>([]);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItemDto[]>([]);
  const [eligibleBalance, setEligibleBalance] = useState(0);
  const [settlementPeriods, setSettlementPeriods] = useState<SettlementPeriod[]>([]);
  const [vendorProfile, setVendorProfile] = useState<VendorProfileDto | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [selectedSettlementDetail, setSelectedSettlementDetail] = useState<SettlementDetailResponse | null>(null);
  const [loadingSettlementDetailId, setLoadingSettlementDetailId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    vendorProfileService
      .getProfile()
      .then((p) => {
        setVendorProfile(p);
      })
      .catch((err) => {
        console.warn('[Revenue] Không thể tải hồ sơ đối tác:', err);
      });
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [cashflowRes, revenueRes, eligibleRes, settleRes] = await Promise.allSettled([
        vendorReportService.getCashflowLedger(range.from, range.to),
        vendorReportService.getRevenueReport(range.from, range.to, 'day'),
        vendorPayoutService.getEligibleSettlements(),
        vendorSettlementService.getSettlements({ size: 20 }),
      ]);

      if (cashflowRes.status === 'rejected' && settleRes.status === 'rejected') {
        setLoadError('Không thể tải dữ liệu doanh thu. Vui lòng kiểm tra kết nối và thử lại.');
      }

      setCashflowItems(
        cashflowRes.status === 'fulfilled' && cashflowRes.value?.items ? cashflowRes.value.items : [],
      );
      setRevenueItems(
        revenueRes.status === 'fulfilled' && revenueRes.value?.items ? revenueRes.value.items : [],
      );

      if (eligibleRes.status === 'fulfilled') {
        const totalEligible = (eligibleRes.value || []).reduce(
          (acc, c) => acc + (Number(c.remainingEligibleBalance) || 0),
          0,
        );
        setEligibleBalance(totalEligible);
      } else {
        setEligibleBalance(0);
      }

      if (settleRes.status === 'fulfilled' && settleRes.value?.content) {
        const mapped: SettlementPeriod[] = settleRes.value.content.map((s) => {
          const grossAmt = Number(s.grossAmount) || 0;
          const commAmt = Number(s.commissionAmount) || 0;
          return {
            id: s.id,
            code: s.settlementCode ? (s.settlementCode.startsWith('#') ? s.settlementCode : `#${s.settlementCode}`) : `#SET-${s.periodStart.replace(/-/g, '').substring(0, 6)}-${s.id.substring(0, 4)}`,
            dateRange: `${s.periodStart} – ${s.periodEnd}`,
            grossAmount: grossAmt,
            commissionRate: grossAmt > 0 ? commAmt / grossAmt : 0,
            commissionAmount: commAmt,
            netAmount: Number(s.netPayableAmount) || 0,
            payoutDate:
              s.status === 'PAID'
                ? 'Đã thanh toán ngân hàng'
                : s.status === 'FINALIZED'
                ? 'Đã chốt đối soát'
                : 'Đang xử lý đối soát',
            status: s.status === 'PAID' ? 'PAID' : s.status === 'FINALIZED' ? 'FINALIZED' : 'PENDING',
            itemsCount: Number((s as { itemsCount?: number }).itemsCount) || 0,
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
  }, [range]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!showPrintModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPrintModal(false);
        setSelectedSettlementDetail(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPrintModal]);

  const timeFilteredTransactions: CashflowTransaction[] = useMemo(() => {
    return cashflowItems.map((item) => {
      const tsSource = item.createdAt || item.bookingDate;
      const timestamp = tsSource ? Date.parse(tsSource) || 0 : 0;
      const rawCode = item.subOrderCode.startsWith('#')
        ? item.subOrderCode
        : `#${formatDisplayCode(item.subOrderCode || item.id, 'SUB')}`;
      return {
        id: item.id,
        code: rawCode,
        dateStr: item.bookingDate || '—',
        timestamp,
        serviceName: item.serviceName || 'Dịch vụ trải nghiệm biển',
        customerName: '',
        quantity: item.quantity || 1,
        grossAmount: Number(item.grossAmount) || 0,
        commissionRate: Number(item.commissionRate) || 0,
        commissionAmount: Number(item.commissionAmount) || 0,
        netAmount: Number(item.netAmount) || 0,
        status: item.cashStatus,
        orderStatus: item.orderStatus,
      };
    });
  }, [cashflowItems]);

  const reportSummary = useMemo(() => {
    return revenueItems.reduce(
      (acc, r) => ({
        gmv: acc.gmv + (Number(r.gmv) || 0),
        discount: acc.discount + (Number(r.discountAmount) || 0),
        collectedCash: acc.collectedCash + (Number(r.collectedCash) || 0),
        refunds: acc.refunds + (Number(r.refunds) || 0),
        commission: acc.commission + (Number(r.platformCommission) || 0),
        netPayout: acc.netPayout + (Number(r.netVendorPayout) || 0),
      }),
      { gmv: 0, discount: 0, collectedCash: 0, refunds: 0, commission: 0, netPayout: 0 },
    );
  }, [revenueItems]);

  const metrics = useMemo(() => {
    const valid = timeFilteredTransactions.filter((t) => t.status !== 'REFUNDED');
    const ledgerGross = valid.reduce((acc, t) => acc + t.grossAmount, 0);
    const ledgerNet = valid.reduce((acc, t) => acc + t.netAmount, 0);
    const ledgerComm = valid.reduce((acc, t) => acc + t.commissionAmount, 0);
    const ledgerRefunds = timeFilteredTransactions
      .filter((t) => t.status === 'REFUNDED')
      .reduce((acc, t) => acc + t.grossAmount, 0);

    const gross = revenueItems.length > 0 ? Math.round(reportSummary.collectedCash) : ledgerGross;
    const net = revenueItems.length > 0 ? Math.round(reportSummary.netPayout) : ledgerNet;
    const commission = revenueItems.length > 0 ? Math.round(reportSummary.commission) : ledgerComm;
    const refunds = revenueItems.length > 0 ? Math.round(reportSummary.refunds) : ledgerRefunds;
    // Fallback to ledger totals when aggregate revenueItems are empty (cashflow rows omit per-row discount).
    const gmv = revenueItems.length > 0 ? Math.round(reportSummary.gmv) : ledgerGross + ledgerRefunds;
    const discount = revenueItems.length > 0 ? Math.round(reportSummary.discount) : 0;

    const inEscrow = timeFilteredTransactions
      .filter((t) => t.status === 'ESCROW')
      .reduce((acc, t) => acc + t.netAmount, 0);

    return {
      gmv,
      discount,
      gross,
      net,
      commission,
      refunds,
      available: eligibleBalance,
      inEscrow,
    };
  }, [timeFilteredTransactions, eligibleBalance, revenueItems.length, reportSummary]);

  const filteredRows = useMemo(() => {
    if (activeTab === 'SETTLEMENTS') return [];

    return timeFilteredTransactions.filter((t) => {
      if (activeTab !== 'ALL' && t.status !== activeTab) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          t.code.toLowerCase().includes(q) ||
          t.serviceName.toLowerCase().includes(q) ||
          (t.customerName ? t.customerName.toLowerCase().includes(q) : false)
        );
      }
      return true;
    });
  }, [timeFilteredTransactions, activeTab, searchQuery]);

  const countAvailable = timeFilteredTransactions.filter((t) => t.status === 'AVAILABLE').length;
  const countEscrow = timeFilteredTransactions.filter((t) => t.status === 'ESCROW').length;
  const countRefunded = timeFilteredTransactions.filter((t) => t.status === 'REFUNDED').length;

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const paginatedRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleSelectPreset = (nextPreset: 'TODAY' | 'WEEK' | 'MONTH') => {
    setTimeRange(nextPreset);
    setCurrentPage(1);
    setRange(
      nextPreset === 'TODAY'
        ? getPresetDateRange('today')
        : nextPreset === 'WEEK'
          ? getPresetDateRange('7d')
          : getPresetDateRange('30d'),
    );
  };

  const handleCustomRange = (nextRange: IsoDateRange) => {
    setTimeRange('CUSTOM');
    setCurrentPage(1);
    setRange(nextRange);
  };

  const handleExportCSV = async () => {
    try {
      const blob = await vendorReportService.exportReport('revenue', range.from, range.to, 'day');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = `DANASEA_DOANH_THU_${range.from}_${range.to}.csv`;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        URL.revokeObjectURL(url);
      }
      toast.success('Đã tải báo cáo doanh thu chính thức từ hệ thống!');
      return;
    } catch {
      if (filteredRows.length === 0) {
        toast.error('Không có dữ liệu giao dịch để xuất file CSV.');
        return;
      }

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
      link.download = `DANASEA_DONG_TIEN_${range.from}_${range.to}.csv`;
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
        <AtlasPageHeader
          title="Doanh thu & Dòng tiền đối tác"
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 text-xs font-medium text-slate-600">
                {(
                  [
                    { id: 'TODAY', label: 'Hôm nay' },
                    { id: 'WEEK', label: '7 ngày' },
                    { id: 'MONTH', label: '30 ngày' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectPreset(r.id)}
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

              <AtlasDateRangePicker
                from={range.from}
                to={range.to}
                onChange={handleCustomRange}
                compact
              />

              <AtlasButton
                variant="outline"
                size="md"
                onClick={() => {
                  setSelectedSettlementDetail(null);
                  setShowPrintModal(true);
                }}
                icon={<Printer className="w-4 h-4 text-slate-500" />}
              >
                In biên bản
              </AtlasButton>

              <AtlasButton
                variant="primary"
                size="md"
                onClick={() => void handleExportCSV()}
                icon={<Download className="w-4 h-4" />}
              >
                Xuất CSV
              </AtlasButton>
            </div>
          }
        />

        {/* 4-Card Cashflow & Revenue Strip */}
        <AtlasFinancialGrid columns={4}>
          <AtlasMetricCard
            label="Doanh thu thực nhận (Net)"
            labelAction={<MetricInfoTooltip metricKey="NET_PAYOUT" align="left" />}
            value={<MoneyAmount amount={metrics.net} fit />}
            accent="emerald"
            icon={<Wallet className="w-5 h-5 text-emerald-600" />}
          />

          <AtlasMetricCard
            label="Số dư khả dụng rút"
            value={<MoneyAmount amount={metrics.available} fit />}
            accent="sky"
            icon={<CheckCircle2 className="w-5 h-5 text-sky-600" />}
          />

          <AtlasMetricCard
            label="Đang ký quỹ / Giữ chỗ"
            value={<MoneyAmount amount={metrics.inEscrow} fit />}
            accent="amber"
            icon={<Clock className="w-5 h-5 text-amber-600" />}
          />

          <AtlasMetricCard
            label="Khấu trừ hoa hồng sàn"
            labelAction={<MetricInfoTooltip metricKey="COMMISSION" align="right" />}
            value={<MoneyAmount amount={metrics.commission > 0 ? -metrics.commission : 0} fit />}
            accent="rose"
            icon={<ArrowUpRight className="w-5 h-5 text-rose-600" />}
          />
        </AtlasFinancialGrid>

        {/* 2-Tier 100% Cashflow Allocation Bar */}
        <CashflowAllocationCard
          from={range.from}
          to={range.to}
          isLoading={isLoading}
          metrics={{
            gmv: metrics.gmv,
            discount: metrics.discount,
            collectedCash: metrics.gross,
            refunds: metrics.refunds,
            commission: metrics.commission,
            netPayout: metrics.net,
            inEscrow: metrics.inEscrow,
            available: metrics.available,
          }}
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            setCurrentPage(1);
          }}
        />

        {/* Cashflow Ledger Table */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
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

          {activeTab !== 'SETTLEMENTS' ? (
            <>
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
                    placeholder="Tìm theo mã đơn, tên dịch vụ..."
                    className="w-full h-10 pl-10 pr-9 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTab('ALL');
                    setCurrentPage(1);
                    void loadData();
                    toast.success('Đã làm mới sổ cái dòng tiền!');
                  }}
                  className="h-10 w-10 flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 shadow-xs transition-colors cursor-pointer shrink-0"
                  aria-label="Làm mới sổ cái"
                >
                  <RotateCcw className="w-4 h-4 text-slate-600" />
                </button>
              </div>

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
                            <AtlasButton variant="outline" size="sm" onClick={() => void loadData()}>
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
                                {tx.customerName ? `${tx.customerName} • ` : ''}{tx.quantity} vé
                              </span>
                            </div>
                          </td>
                          <td className="py-4 px-4 text-right font-medium text-slate-900 tabular-nums">
                            {tx.status === 'REFUNDED' ? '-' : '+'}
                            {formatVnd(Math.abs(tx.grossAmount))}
                          </td>
                          <td className="py-4 px-4 text-right text-rose-600 tabular-nums text-xs">
                            {tx.commissionAmount > 0 ? `-${formatVnd(tx.commissionAmount)}` : formatVnd(0)}
                          </td>
                          <td className={`py-4 px-4 text-right font-bold tabular-nums ${tx.status === 'REFUNDED' || tx.netAmount < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                            {tx.status === 'REFUNDED' && tx.netAmount > 0 ? '-' : tx.netAmount > 0 ? '+' : ''}
                            {formatVnd(tx.netAmount)}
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
                          {formatVnd(period.grossAmount)}
                        </td>
                        <td className="py-4 px-4 text-right font-mono text-rose-600 tabular-nums text-xs">
                          -{formatVnd(period.commissionAmount)}
                        </td>
                        <td className="py-4 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatVnd(period.netAmount)}
                        </td>
                        <td className="py-4 px-4 text-center">
                          <AtlasBadge
                            label={
                              period.status === 'PAID'
                                ? 'Đã thanh toán'
                                : period.status === 'FINALIZED'
                                ? 'Đã chốt đối soát'
                                : 'Chờ đối soát'
                            }
                            variant={period.status === 'PAID' ? 'success' : period.status === 'FINALIZED' ? 'info' : 'warning'}
                            dot
                          />
                        </td>
                        <td className="py-4 px-4 text-center">
                          <button
                            type="button"
                            disabled={loadingSettlementDetailId === period.id}
                            onClick={async () => {
                              setLoadingSettlementDetailId(period.id);
                              try {
                                const detail = await vendorSettlementService.getSettlementDetail(period.id);
                                setSelectedSettlementDetail(detail);
                                setShowPrintModal(true);
                              } catch {
                                setLoadError('Không thể tải chi tiết biên bản đối soát. Vui lòng thử lại.');
                              } finally {
                                setLoadingSettlementDetailId(null);
                              }
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {loadingSettlementDetailId === period.id ? 'Đang tải...' : 'In biên bản'}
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

      {showPrintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:static print:inset-auto print:bg-white print:p-0 print:block">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto print:max-h-none print:overflow-visible print:shadow-none print:border-0 print:p-0 p-6 shadow-xl border border-slate-200 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 print:hidden">
              <h3 className="text-base font-bold text-slate-900">
                Biên bản đối soát & Quyết toán tài chính
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowPrintModal(false);
                  setSelectedSettlementDetail(null);
                }}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng biên bản"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <SettlementStatementDocument
              cycle={{
                code: selectedSettlementDetail
                  ? (selectedSettlementDetail.settlementCode || selectedSettlementDetail.id)
                  : `#CF-${range.from.replace(/-/g, '')}`,
                dateRange: selectedSettlementDetail
                  ? `${selectedSettlementDetail.periodStart} – ${selectedSettlementDetail.periodEnd}`
                  : `${range.from} – ${range.to}`,
                grossAmount: selectedSettlementDetail ? Number(selectedSettlementDetail.grossAmount) || 0 : metrics.gross,
                commissionAmount: selectedSettlementDetail ? Number(selectedSettlementDetail.commissionAmount) || 0 : metrics.commission,
                netAmount: selectedSettlementDetail ? Number(selectedSettlementDetail.netPayableAmount) || 0 : metrics.net,
                vendorFaultCompensationDeductedAmount: selectedSettlementDetail
                  ? Number(selectedSettlementDetail.vendorFaultCompensationDeductedAmount) || 0
                  : 0,
                safetyRebateAmount: selectedSettlementDetail ? selectedSettlementDetail.safetyRebateAmount : null,
                status: selectedSettlementDetail
                  ? (selectedSettlementDetail.status === 'PAID'
                      ? 'PAID'
                      : selectedSettlementDetail.status === 'FINALIZED'
                      ? 'FINALIZED'
                      : 'PENDING')
                  : 'PENDING',
                itemsCount: selectedSettlementDetail ? (selectedSettlementDetail.lineItems?.length ?? 0) : filteredRows.length,
              }}
              partnerEmailFallback={user?.email}
              items={
                selectedSettlementDetail?.lineItems?.length
                  ? selectedSettlementDetail.lineItems.map((li) => {
                      const liQty = Number((li as { quantity?: number }).quantity) || 1;
                      const liGross = Number(li.grossAmount) || 0;
                      const liExcluded = Boolean(li.isExcluded);
                      const reasonLabel = formatExcludedReason(li.excludedReason);
                      return {
                        id: li.id,
                        subOrderCode: `#${formatDisplayCode(li.subOrderId, 'SUB')}`,
                        serviceName: (li as { serviceName?: string }).serviceName || 'Giao dịch đối soát',
                        slotTime: `${selectedSettlementDetail.periodStart} – ${selectedSettlementDetail.periodEnd}`,
                        customerName: '—',
                        quantity: liQty,
                        unitPrice: liQty > 0 ? Math.round(liGross / liQty) : liGross,
                        gross: liGross,
                        rate: `${Math.round((Number(li.commissionRate) || 0) * 1000) / 10}%`,
                        commission: Number(li.commissionAmount) || 0,
                        net: Number(li.netAmount) || 0,
                        refundAmount: Number(li.refundAmount) || 0,
                        isExcluded: liExcluded,
                        excludedReasonLabel: reasonLabel,
                      };
                    })
                  : filteredRows.map((r) => ({
                      id: r.id,
                      subOrderCode: r.code,
                      serviceName: r.serviceName,
                      slotTime: r.dateStr,
                      customerName: r.customerName,
                      quantity: r.quantity,
                      unitPrice: r.quantity > 0 ? Math.round(r.grossAmount / r.quantity) : r.grossAmount,
                      gross: r.grossAmount,
                      rate: `${Math.round(r.commissionRate * 1000) / 10}%`,
                      commission: r.commissionAmount,
                      net: r.netAmount,
                    }))
              }
              bankInfo={{
                bankName: vendorProfile?.bankName || 'Chưa cập nhật',
                accountNumber: vendorProfile?.bankAccountNumber || 'Chưa cập nhật',
              }}
              vendorProfile={vendorProfile}
              onClose={() => {
                setShowPrintModal(false);
                setSelectedSettlementDetail(null);
              }}
            />

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 print:hidden">
              <AtlasButton
                variant="outline"
                size="md"
                onClick={() => {
                  setShowPrintModal(false);
                  setSelectedSettlementDetail(null);
                }}
              >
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
