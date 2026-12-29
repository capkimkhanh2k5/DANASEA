import { MoneyAmount } from '../../../components/common/MoneyAmount';
import { useId, useLayoutEffect, useRef, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BadgePercent,
  CircleDollarSign,
  ClipboardList,
  RotateCcw,
  ArrowDownUp,
  Building2,
  CircleHelp,
  Download,
  Filter,
  Search,
  Star,
  X,
} from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { AtlasDateRangePicker } from '../../../components/common/AtlasDateRangePicker';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import { createPortal } from 'react-dom';
import { AnimatedKpiCounter } from '../Dashboard/AnimatedKpiCounter';
import { adminDashboardService, getAdminDashboardError } from '../../../services/adminDashboardService';
import { useAuthStore } from '../../../store/useAuthStore';
import type {
  AdminExportReportType,
  AdminReportGroupBy,
  BookingReportItem,
  RevenueReportItem,
  VendorPerformanceItem,
} from '../../../types/adminDashboard';
import { getPresetDateRange, type AnalyticsPresetRange, type IsoDateRange } from '../../../utils/analyticsDateRange';
import { getBadgeTierLabel, getBadgeTierTone, isPublicBadgeVisible } from '../../../utils/badgeTier';
import {
  aggregateCancellationReasons,
  formatNumber as numberLabel,
  formatVND as currencyLabel,
  shortDate,
} from '../Dashboard/dashboardModel';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';
import '../Dashboard/Dashboard.css';

type SortKey = 'revenue' | 'netPayout' | 'totalOrders' | 'cancellationRate' | 'slotOccupancyRate' | 'rating';
type SeverityFilter = 'ALL' | 'CRITICAL' | 'WARNING' | 'HEALTHY';

const GROUP_BY_OPTIONS: { value: AdminReportGroupBy; label: string }[] = [
  { value: 'day', label: 'Theo ngày' },
  { value: 'week', label: 'Theo tuần' },
  { value: 'quarter', label: 'Theo quý' },
  { value: 'year', label: 'Theo năm' },
];

const ISSUE_VI_LABELS: Record<string, string> = {
  HIGH_CANCELLATION: 'Hủy cao (>20%)',
  OVERLOADED: 'Quá tải (≥95%)',
  BADGE_AT_RISK: 'Nguy cơ rớt hạng',
  LOW_RATING: 'Đánh giá thấp',
  UNDERPERFORMING: 'Hiệu suất thấp',
};

function formatPeriodLabel(periodKey: string, groupBy: AdminReportGroupBy): string {
  if (groupBy === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(periodKey)) {
    return shortDate(periodKey);
  }
  return periodKey;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatAxisCompact(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')} tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')} tr`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)} k`;
  return String(value);
}

const formatNumber = (n: number) => Number.isFinite(n) ? numberLabel(n) : '—';
const formatVND = (n: number) => Number.isFinite(n) ? currencyLabel(n) : '—';
const percent = (n: number) => Number.isFinite(n) ? `${n}%` : '—';
const point = (n: number) => Number.isFinite(n) ? n : '-';

// Never present a partial period as a complete total.
function vendorCsv(rows: VendorPerformanceItem[]) {
  const cell = (value: string | number | null | undefined) => {
    const text = value == null || (typeof value === 'number' && !Number.isFinite(value)) ? '' : String(value);
    const prefix = typeof value === 'string' && /^\s*[=+\-@]/.test(text) ? "'" : '';
    return '"' + prefix + text.replace(/"/g, '""') + '"';
  };
  const table = [
    ['Đối tác', 'Huy hiệu', 'Doanh thu', 'Chi trả ròng', 'Tổng đơn', 'Hoàn thành', 'Đã hủy',
      'Tỷ lệ hủy', 'Tỷ lệ lấp đầy', 'Đánh giá', 'Lượt đánh giá', 'Cảnh báo'],
    ...rows.map(v => [
      v.businessName, isPublicBadgeVisible(v.badgeTier) ? getBadgeTierLabel(v.badgeTier) : '',
      v.revenue, v.netPayout, v.totalOrders, v.completedOrders, v.cancelledOrders,
      percent(v.cancellationRate), percent(v.slotOccupancyRate),
      v.ratingCount === 0 ? 'Chưa có đánh giá' : v.rating, v.ratingCount,
      v.severity === 'CRITICAL' ? 'Nghiêm trọng' : v.severity === 'WARNING' ? 'Cảnh báo' : 'Ổn định',
    ]),
  ];
  return new Blob(['\uFEFF', table.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

function sum<T>(rows: T[], read: (row: T) => number) {
  if (!rows.length) return NaN;
  return rows.reduce((total, row) => {
    const value = read(row);
    return Number.isFinite(value) ? total + value : NaN;
  }, 0);
}

function ReportHint({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const anchor = button.current;
    const bubble = tip.current;
    if (!open || !anchor || !bubble) return;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const { width, height } = bubble.getBoundingClientRect();
      const left = Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2);
      bubble.style.left = Math.max(12, left) + 'px';
      bubble.style.top = (rect.top > height + 16 ? rect.top - height - 6 : rect.bottom + 6) + 'px';
    };
    const dismiss = () => setOpen(false);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <button
      type="button" ref={button} className="admin-report-hint"
      aria-label={`Giải thích ${label}`} aria-describedby={open ? id : undefined}
      onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true); }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') setOpen(false); }}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setOpen(true); }}
      onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
    >
      <CircleHelp size={14} aria-hidden="true" />
      {open && createPortal(
        <span ref={tip} id={id} role="tooltip" className="admin-report-bubble">{children}</span>,
        document.body,
      )}
    </button>
  );
}

export function AdminReports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialVendorId = searchParams.get('vendorId') ?? '';

  const token = useAuthStore(state => state.accessToken);
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const userRole = useAuthStore(state => state.user?.role);
  const isRealAdmin = Boolean(isAuthenticated && token && !token.startsWith('mock_jwt_token_') && userRole === 'ADMIN');

  const [preset, setPreset] = useState<Exclude<AnalyticsPresetRange, 'today'>>('30d');
  const [range, setRange] = useState<IsoDateRange>(() => getPresetDateRange('30d'));
  const [groupBy, setGroupBy] = useState<AdminReportGroupBy>('day');
  const [vendorId, setVendorId] = useState<string>(initialVendorId);
  const [reloadTick, setReloadTick] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItem[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingReportItem[]>([]);
  const [vendorItems, setVendorItems] = useState<VendorPerformanceItem[]>([]);

  const [exportingType, setExportingType] = useState<AdminExportReportType | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [sortAsc, setSortAsc] = useState(false);

  const updateVendorSelection = useCallback(
    (nextVendorId: string) => {
      setVendorId(nextVendorId);
      const nextParams = new URLSearchParams(searchParams);
      if (nextVendorId) {
        nextParams.set('vendorId', nextVendorId);
      } else {
        nextParams.delete('vendorId');
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  useEffect(() => {
    let active = true;

    if (!isRealAdmin) {
      setLoading(false);
      setError('Vui lòng đăng nhập tài khoản Admin để xem báo cáo hệ thống.');
      return;
    }

    setLoading(true);
    setError(null);

    const vendorParam = vendorId || undefined;
    Promise.all([
      adminDashboardService.getRevenueReport({
        from: range.from,
        to: range.to,
        groupBy,
        vendorId: vendorParam,
      }),
      adminDashboardService.getBookingReport({
        from: range.from,
        to: range.to,
        groupBy,
        vendorId: vendorParam,
      }),
      adminDashboardService.getVendorPerformance({
        from: range.from,
        to: range.to,
      }),
    ])
      .then(([revRes, bookRes, venRes]) => {
        if (!active) return;
        if (![revRes.items, bookRes.items, venRes.items].every(Array.isArray)
          || [...revRes.items, ...bookRes.items].some(row => !row?.periodKey)
          || venRes.items.some(row => !row?.vendorId || typeof row.businessName !== 'string')) {
          throw new Error('Dữ liệu báo cáo không hợp lệ.');
        }
        setRevenueItems(revRes.items);
        setBookingItems(bookRes.items);
        setVendorItems(venRes.items);
        setLoading(false);
      })
      .catch(err => {
        if (!active) return;
        setError(getAdminDashboardError(err, 'Không thể tải báo cáo phân tích từ máy chủ.'));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isRealAdmin, range, groupBy, vendorId, reloadTick]);

  const handlePresetClick = (nextPreset: Exclude<AnalyticsPresetRange, 'today' | 'custom'>) => {
    setPreset(nextPreset);
    setRange(getPresetDateRange(nextPreset));
  };


  const summary = useMemo(() => {
    const gmv = sum(revenueItems, r => r.gmv);
    const collected = sum(revenueItems, r => r.collectedCash);
    const commission = sum(revenueItems, r => r.platformCommission);
    const vendorDiscount = sum(revenueItems, r => r.vendorDiscountAmount ?? 0);
    const flashSaleSubsidy = sum(revenueItems, r => r.flashSaleSubsidy ?? 0);
    const platformVoucherSubsidy = sum(revenueItems, r => r.platformVoucherSubsidy ?? 0);
    const compensationVoucher = sum(revenueItems, r => r.compensationVoucherAmount ?? 0);
    const platformSubsidy = sum(
      revenueItems,
      r => r.platformSubsidy ?? ((r.flashSaleSubsidy ?? 0) + (r.platformVoucherSubsidy ?? 0)),
    );
    const netPlatformRevenue = sum(
      revenueItems,
      r => r.netPlatformRevenue ?? (r.platformCommission - (r.platformSubsidy ?? 0)),
    );
    const refunds = sum(revenueItems, r => r.refunds);
    const payout = sum(revenueItems, r => r.netVendorPayout);

    const totalOrders = sum(bookingItems, b => b.totalOrders);
    const completedOrders = sum(bookingItems, b => b.completedOrders);
    const cancelledOrders = sum(bookingItems, b => b.cancelledOrders);
    const cancelRate = !Number.isFinite(totalOrders) || !Number.isFinite(cancelledOrders) ? NaN : totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 1000) / 10 : 0;
    const completionRate = !Number.isFinite(totalOrders) || !Number.isFinite(completedOrders) ? NaN : totalOrders > 0 ? Math.round((completedOrders / totalOrders) * 1000) / 10 : 0;
    const grossTakeRate = !Number.isFinite(gmv) || !Number.isFinite(commission) ? NaN : gmv > 0 ? Math.round((commission / gmv) * 1000) / 10 : 0;
    const netTakeRate = !Number.isFinite(gmv) || !Number.isFinite(netPlatformRevenue) ? NaN : gmv > 0 ? Math.round((netPlatformRevenue / gmv) * 1000) / 10 : 0;

    return {
      gmv,
      collected,
      commission,
      vendorDiscount,
      flashSaleSubsidy,
      platformVoucherSubsidy,
      compensationVoucher,
      platformSubsidy,
      netPlatformRevenue,
      refunds,
      payout,
      totalOrders,
      completedOrders,
      cancelledOrders,
      cancelRate,
      completionRate,
      grossTakeRate,
      netTakeRate,
    };
  }, [revenueItems, bookingItems]);

  const cancellationReasons = useMemo(
    () => aggregateCancellationReasons(bookingItems),
    [bookingItems],
  );

  const revenueChartOption = useMemo<EChartsOption>(() => {
    const labels = revenueItems.map(i => formatPeriodLabel(i.periodKey, groupBy));
    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'cross' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: '#334155',
        textStyle: { color: '#F8FAFC', fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const first = list[0] as { dataIndex?: number } | undefined;
          const item = first?.dataIndex != null ? revenueItems[first.dataIndex] : undefined;
          if (!item) return '';
          const flashSale = item.flashSaleSubsidy ?? 0;
          const platformVoucher = item.platformVoucherSubsidy ?? 0;
          const compVoucher = item.compensationVoucherAmount ?? 0;
          const platformSub = item.platformSubsidy ?? (flashSale + platformVoucher);
          const netRev = item.netPlatformRevenue ?? (item.platformCommission - platformSub);
          const netColor = netRev < 0 ? '#FDA4AF' : '#34D399';
          return [
            `<div style="font-weight:700;margin-bottom:4px;">Kỳ ${item.periodKey}</div>`,
            `<div>GMV: <strong>${formatVND(item.gmv)}</strong></div>`,
            `<div>Thực thu: <strong>${formatVND(item.collectedCash)}</strong></div>`,
            `<div>Hoa hồng gộp: <strong>${formatVND(item.platformCommission)}</strong></div>`,
            ...(flashSale !== 0 ? [`<div>Trợ giá Flash Sale: <strong style="color:#FBBF24">−${formatVND(flashSale)}</strong></div>`] : []),
            ...(platformVoucher !== 0 ? [`<div>Voucher sàn: <strong style="color:#FBBF24">−${formatVND(platformVoucher)}</strong></div>`] : []),
            ...(compVoucher !== 0 ? [`<div>Voucher bồi hoàn (truy thu): <strong>${formatVND(compVoucher)}</strong></div>`] : []),
            `<div>Doanh thu ròng: <strong style="color:${netColor};">${formatVND(netRev)}</strong></div>`,
            `<div>Chi trả đối tác: <strong>${formatVND(item.netVendorPayout)}</strong></div>`,
            `<div>Hoàn tiền: <strong style="color:#FDA4AF;">${formatVND(item.refunds)}</strong></div>`,
          ].join('');
        },
      },
      media: [
        { query: { maxWidth: 400 }, option: { grid: { top: 64 } } },
        { query: { minWidth: 401 }, option: { grid: { top: 38 } } },
      ],
      legend: { top: 0, right: 0, itemWidth: 16, textStyle: { color: '#334155', fontSize: 13 } },
      grid: { top: 38, left: 56, right: 56, bottom: 28 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisLabel: { color: '#475569', fontSize: 12, interval: 'auto', hideOverlap: true, showMinLabel: true, showMaxLabel: true },
      },
      yAxis: [
        {
          type: 'value',
          splitLine: { lineStyle: { color: '#DFE7EE' } },
          axisLabel: { color: '#475569', fontSize: 12, formatter: (v: number) => formatAxisCompact(v) },
        },
        {
          type: 'value',
          splitLine: { show: false },
          axisLabel: { color: '#047857', fontSize: 12, formatter: (v: number) => formatAxisCompact(v) },
        },
      ],
      series: [
        {
          name: 'Thực thu',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [5, 5, 0, 0] },
          data: revenueItems.map(i => point(i.collectedCash)),
        },
        {
          name: 'Hoàn tiền',
          type: 'line',
          yAxisIndex: 0,
          symbolSize: 6,
          lineStyle: { width: 2, type: 'dashed', color: DANASEA_CHART_COLORS.rose },
          itemStyle: { color: DANASEA_CHART_COLORS.rose },
          data: revenueItems.map(i => point(i.refunds)),
        },
        {
          name: 'Doanh thu ròng',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, color: DANASEA_CHART_COLORS.emerald },
          itemStyle: { color: DANASEA_CHART_COLORS.emerald },
          data: revenueItems.map(i => {
            const sub = i.platformSubsidy ?? ((i.flashSaleSubsidy ?? 0) + (i.platformVoucherSubsidy ?? 0));
            return point(i.netPlatformRevenue ?? (i.platformCommission - sub));
          }),
        },
      ],
    };
  }, [revenueItems, groupBy]);

  const bookingChartOption = useMemo<EChartsOption>(() => {
    const labels = bookingItems.map(i => formatPeriodLabel(i.periodKey, groupBy));
    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: '#334155',
        textStyle: { color: '#F8FAFC', fontSize: 12 },
      },
      media: [
        { query: { maxWidth: 400 }, option: { grid: { top: 64 } } },
        { query: { minWidth: 401 }, option: { grid: { top: 38 } } },
      ],
      legend: { top: 0, right: 0, itemWidth: 16, textStyle: { color: '#334155', fontSize: 13 } },
      grid: { top: 36, left: 42, right: 16, bottom: 28 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisLabel: { color: '#475569', fontSize: 12, interval: 'auto', hideOverlap: true, showMinLabel: true, showMaxLabel: true },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: '#DFE7EE' } },
        axisLabel: { color: '#475569', fontSize: 12, hideOverlap: true },
      },
      series: [
        {
          name: 'Hoàn thành',
          type: 'bar',
          stack: 'orders',
          barMaxWidth: 24,
          itemStyle: { color: DANASEA_CHART_COLORS.emerald },
          data: bookingItems.map(i => point(i.completedOrders)),
        },
        {
          name: 'Đang xử lý',
          type: 'bar',
          stack: 'orders',
          barMaxWidth: 24,
          itemStyle: { color: DANASEA_CHART_COLORS.primary },
          data: bookingItems.map(
            i => i.inProgressOrders != null ? point(i.inProgressOrders)
              : [i.totalOrders, i.completedOrders, i.cancelledOrders].every(Number.isFinite)
                ? Math.max(0, i.totalOrders - i.completedOrders - i.cancelledOrders) : '-',
          ),
        },
        {
          name: 'Đã hủy',
          type: 'bar',
          stack: 'orders',
          barMaxWidth: 24,
          itemStyle: { color: DANASEA_CHART_COLORS.rose, borderRadius: [4, 4, 0, 0] },
          data: bookingItems.map(i => point(i.cancelledOrders)),
        },
      ],
    };
  }, [bookingItems, groupBy]);

  const reasonChartOption = useMemo<EChartsOption>(() => {
    const asc = [...cancellationReasons].reverse();
    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: '#334155',
        textStyle: { color: '#F8FAFC', fontSize: 12 },
      },
      media: [
        { query: { maxWidth: 480 }, option: { grid: { left: 105 }, yAxis: { axisLabel: { width: 92 } } } },
        { query: { minWidth: 481 }, option: { grid: { left: 165 }, yAxis: { axisLabel: { width: 152 } } } },
      ],
      grid: { top: 8, right: 76, bottom: 26, left: 165 },
      xAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: '#DFE7EE' } },
        axisLabel: { color: '#475569', fontSize: 12, hideOverlap: true },
      },
      yAxis: {
        type: 'category',
        data: asc.map(r => r.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#334155', fontSize: 12, width: 152, overflow: 'truncate' },
      },
      series: [
        {
          name: 'Đơn hủy',
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [0, 5, 5, 0] },
          data: asc.map(r => r.count),
          label: {
            show: true,
            position: 'right',
            color: '#334155',
            fontSize: 12,
            fontWeight: 600,
            formatter: (params: { dataIndex: number }) => {
              const row = asc[params.dataIndex];
              return row ? `${row.count} (${row.sharePercent}%)` : '';
            },
          },
        },
      ],
    };
  }, [cancellationReasons]);

  const filteredVendors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vendorItems
      .filter(v => {
        if (q && !v.businessName.toLowerCase().includes(q) && !v.vendorId.toLowerCase().includes(q)) {
          return false;
        }
        if (severityFilter !== 'ALL' && String(v.severity).toUpperCase() !== severityFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        if (!Number.isFinite(va) || !Number.isFinite(vb)) return Number(Number.isFinite(vb)) - Number(Number.isFinite(va));
        return sortAsc ? va - vb : vb - va;
      });
  }, [vendorItems, searchQuery, severityFilter, sortKey, sortAsc]);

  const handleExport = async (type: AdminExportReportType) => {
    setExportingType(type);
    setExportMessage(null);
    try {
      const blob = type === 'vendors' ? vendorCsv(filteredVendors) : await adminDashboardService.exportReportCsv({
        type,
        from: range.from,
        to: range.to,
        groupBy,
        vendorId: vendorId || undefined,
      });
      if (!blob.size || /json|html/i.test(blob.type)) throw new Error('Tệp CSV không hợp lệ.');
      downloadBlob(blob, `danasea-${type}-${range.from}-${range.to}.csv`);
    } catch (err) {
      setExportMessage(getAdminDashboardError(err, 'Xuất CSV thất bại.'));
    } finally {
      setExportingType(null);
    }
  };

  const selectedVendor = vendorItems.find(v => v.vendorId === vendorId);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(prev => !prev);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  return (
    <main className="admin-dashboard-container">
      {/* Toolbar & Filters */}
      <section className="admin-card admin-reports-toolbar" aria-label="Bộ lọc báo cáo chuyên sâu">
        <div className="admin-reports-filters">
          <div className="admin-time-segmented" role="group" aria-label="Khoảng thời gian nhanh">
            <button type="button" aria-pressed={preset === '7d'} onClick={() => handlePresetClick('7d')}>
              7 ngày
            </button>
            <button type="button" aria-pressed={preset === '30d'} onClick={() => handlePresetClick('30d')}>
              30 ngày
            </button>
            <button type="button" aria-pressed={preset === '90d'} onClick={() => handlePresetClick('90d')}>
              90 ngày
            </button>
            <button type="button" aria-pressed={preset === '12m'} onClick={() => handlePresetClick('12m')}>
              12 tháng
            </button>
          </div>

          <AtlasDateRangePicker
            from={range.from}
            to={range.to}
            onChange={(next) => {
              setPreset('custom');
              setRange(next);
            }}
            compact
            align="left"
          />

          <select
            aria-label="Chu kỳ gom nhóm dữ liệu"
            className="admin-reports-select"
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as AdminReportGroupBy)}
          >
            {GROUP_BY_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo đối tác"
            className="admin-reports-select"
            value={vendorId}
            onChange={(e) => updateVendorSelection(e.target.value)}
          >
            <option value="">Tất cả đối tác toàn sàn</option>
            {vendorItems.map(v => (
              <option key={v.vendorId} value={v.vendorId}>
                {v.businessName}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-csv-quick-group" role="group" aria-label="Xuất file CSV báo cáo">
          <button
            type="button"
            className="admin-button admin-button--compact"
            disabled={exportingType !== null}
            onClick={() => void handleExport('revenue')}
          >
            <Download size={13} aria-hidden="true" />
            {exportingType === 'revenue' ? 'Đang xuất…' : 'Xuất Doanh thu'}
          </button>
          <button
            type="button"
            className="admin-button admin-button--compact"
            disabled={exportingType !== null}
            onClick={() => void handleExport('bookings')}
          >
            <Download size={13} aria-hidden="true" />
            {exportingType === 'bookings' ? 'Đang xuất…' : 'Xuất Đơn hàng'}
          </button>
          <button
            type="button"
            className="admin-button admin-button--compact"
            disabled={exportingType !== null || loading || !!error || !filteredVendors.length}
            onClick={() => void handleExport('vendors')}
          >
            <Download size={13} aria-hidden="true" />
            {exportingType === 'vendors' ? 'Đang xuất…' : 'Xuất Đối tác'}
          </button>
        </div>
      </section>

      {selectedVendor && (
        <div className="admin-data-banner" role="status">
          <Filter size={15} aria-hidden="true" />
          <span>
            Biểu đồ và chỉ số tóm tắt đang lọc riêng cho đối tác: <strong>{selectedVendor.businessName}</strong>
          </span>
          <button
            type="button"
            className="admin-button admin-button--compact"
            onClick={() => updateVendorSelection('')}
          >
            <X size={13} aria-hidden="true" />
            Xem toàn sàn
          </button>
        </div>
      )}

      {exportMessage && (
        <div className="admin-data-banner" role="alert">
          <CircleHelp size={15} aria-hidden="true" />
          <span>{exportMessage}</span>
          <button type="button" className="admin-button admin-button--text" onClick={() => setExportMessage(null)}>
            Đóng
          </button>
        </div>
      )}

      {error ? (
        <section className="admin-card">
          <AdminState
            kind="error"
            title="Không thể tải dữ liệu báo cáo"
            description={error}
            action={
              <button type="button" className="admin-button" onClick={() => setReloadTick(t => t + 1)}>
                Thử lại
              </button>
            }
          />
        </section>
      ) : loading ? (
        <section className="admin-card">
          <AdminState kind="loading" title="Đang tổng hợp dữ liệu báo cáo…" />
        </section>
      ) : (
        <>
          {/* Summary Strip */}
          <section className="admin-digest-cards-grid" aria-label="Tóm tắt kỳ báo cáo">
            <article className="admin-digest-card">
              <div className="admin-digest-card-head">
                <span className="admin-digest-card-title">
                  <CircleDollarSign size={15} color="#0B5D6F" aria-hidden="true" /><span>Tổng GMV kỳ</span>
                  <ReportHint label="GMV">Tổng giá trị các đơn đã thanh toán trong kỳ, trước khi trừ ưu đãi.</ReportHint>
                </span>
              </div>
              <div className="admin-digest-card-value"><AnimatedKpiCounter value={summary.gmv} formatter={(amount) => <MoneyAmount amount={amount} fit whole />} /></div>
              {Number.isFinite(summary.collected) && summary.collected !== summary.gmv && (
                <div className="admin-digest-card-sub">
                  Thực thu ghi nhận: {formatVND(summary.collected)}
                </div>
              )}
            </article>

            <article className="admin-digest-card">
              <div className="admin-digest-card-head">
                <span className="admin-digest-card-title">
                  <BadgePercent size={15} color={summary.netPlatformRevenue < 0 ? '#DC2626' : '#0284C7'} aria-hidden="true" /><span>Doanh thu ròng</span>
                  <ReportHint label="doanh thu ròng">
                    <span style={{ display: 'block' }}>
                      Doanh thu ròng = Hoa hồng gộp − Trợ giá sàn (không trừ Voucher bồi hoàn lỗi đối tác).
                    </span>
                    <span style={{ display: 'block', marginTop: 6 }}>
                      Hoa hồng gộp: {formatVND(summary.commission)} (Gross {percent(summary.grossTakeRate)})
                    </span>
                    {summary.flashSaleSubsidy > 0 && (
                      <span style={{ display: 'block' }}>
                        Trợ giá Flash Sale: −{formatVND(summary.flashSaleSubsidy)}
                      </span>
                    )}
                    {summary.platformVoucherSubsidy > 0 && (
                      <span style={{ display: 'block' }}>
                        Voucher sàn: −{formatVND(summary.platformVoucherSubsidy)}
                      </span>
                    )}
                    {summary.compensationVoucher > 0 && (
                      <span style={{ display: 'block' }}>
                        Voucher bồi hoàn (truy thu): {formatVND(summary.compensationVoucher)}
                      </span>
                    )}
                    <span style={{ display: 'block' }}>
                      Chi trả đối tác: {formatVND(summary.payout)}
                    </span>
                  </ReportHint>
                </span>
                <span className="admin-digest-period-pill">
                  <span>Net {percent(summary.netTakeRate)}</span>
                  <ReportHint label="Net Take Rate">{`Net Take Rate = Doanh thu ròng / GMV (${percent(summary.netTakeRate)}). Gross Take Rate = Hoa hồng gộp / GMV (${percent(summary.grossTakeRate)}).`}</ReportHint>
                </span>
              </div>
              <div className="admin-digest-card-value" style={{ color: summary.netPlatformRevenue < 0 ? '#DC2626' : '#0284C7' }}>
                <AnimatedKpiCounter value={summary.netPlatformRevenue} formatter={(amount) => <MoneyAmount amount={amount} fit whole />} />
              </div>
              <div className="admin-digest-card-sub">
                Gộp: {formatVND(summary.commission)}
                {summary.platformSubsidy > 0 ? ` · Trợ giá: −${formatVND(summary.platformSubsidy)}` : ''}
              </div>
            </article>

            <article className="admin-digest-card">
              <div className="admin-digest-card-head">
                <span className="admin-digest-card-title"><RotateCcw size={15} color="#DC2626" aria-hidden="true" /><span>Hoàn tiền phát sinh</span></span>
              </div>
              <div className="admin-digest-card-value" style={{ color: summary.refunds > 0 ? '#DC2626' : '#0f172a' }}>
                <AnimatedKpiCounter value={summary.refunds} formatter={(amount) => <MoneyAmount amount={amount} fit whole />} />
              </div>
            </article>

            <article className="admin-digest-card">
              <div className="admin-digest-card-head">
                <span className="admin-digest-card-title"><ClipboardList size={15} color="#475569" aria-hidden="true" /><span>Đơn hàng & tỷ lệ hủy</span></span>
              </div>
              <div className="admin-digest-card-value"><AnimatedKpiCounter value={summary.totalOrders} formatter={formatNumber} /> đơn</div>
              <div className="admin-digest-card-sub">
                Hoàn tất: {percent(summary.completionRate)} · Hủy: {percent(summary.cancelRate)} ({formatNumber(summary.cancelledOrders)})
              </div>
            </article>
          </section>

          {/* Chart Row 1: Revenue & Commission */}
          <section className="admin-card admin-dashboard-chart-block" aria-label="Xu hướng doanh thu và hoàn tiền">
            <div className="admin-chart-header">
              <div>
                <h2 className="admin-dashboard-block-title">Chuỗi thời gian doanh thu, hoa hồng & hoàn tiền</h2>
              </div>
            </div>
            {revenueItems.length === 0 ? (
              <AdminState compact kind="empty" title="Chưa có dữ liệu doanh thu trong kỳ" />
            ) : (
              <EChartBox
                renderer="svg"
                option={revenueChartOption}
                className="w-full h-[280px]"
                ariaLabel="Biểu đồ doanh thu, hoa hồng và hoàn tiền theo chu kỳ"
              />
            )}
          </section>

          {/* Chart Row 2: Order Outcomes + Cancellation Reasons */}
          <div className="admin-dashboard-row-2">
            <section className="admin-card admin-dashboard-chart-block" aria-label="Phân bổ kết quả đơn hàng">
              <div className="admin-chart-header">
                <div>
                  <h2 className="admin-dashboard-block-title">Kết quả đơn hàng</h2>
                  </div>
              </div>
              {bookingItems.length === 0 ? (
                <AdminState compact kind="empty" title="Chưa có dữ liệu đơn đặt" />
              ) : (
                <EChartBox
                  renderer="svg"
                  option={bookingChartOption}
                  className="w-full h-[240px]"
                  ariaLabel="Biểu đồ kết quả đơn hàng theo chu kỳ"
                />
              )}
            </section>

            <section className="admin-card admin-dashboard-chart-block" aria-label="Lý do hủy đơn theo kỳ">
              <div className="admin-chart-header">
                <div>
                  <h2 className="admin-dashboard-block-title">Cơ cấu lý do hủy đơn</h2>
                </div>
              </div>
              {cancellationReasons.length === 0 ? (
                <AdminState compact kind="empty" title={summary.cancelledOrders === 0 ? '0 đơn hủy trong kỳ lọc' : 'Chưa có dữ liệu lý do hủy'} />
              ) : (
                <EChartBox
                  renderer="svg"
                  option={reasonChartOption}
                  className="w-full h-[240px]"
                  ariaLabel="Biểu đồ lý do hủy đơn"
                />
              )}
            </section>
          </div>

          {/* Full Vendor Performance Table */}
          <section className="admin-card admin-dashboard-ranking-block" aria-label="Bảng hiệu suất toàn bộ đối tác">
            <div className="admin-dashboard-block-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <h2 className="admin-dashboard-block-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Building2 size={17} style={{ color: '#0B5D6F' }} aria-hidden="true" />
                  Hiệu suất & chẩn đoán đối tác ({filteredVendors.length})
                </h2>
                <p className="admin-dashboard-block-sub">
                  Nhấn vào tên cột để sắp xếp · Chọn một đối tác để lọc biểu đồ
                </p>
              </div>

              <div className="admin-reports-filters">
                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, color: '#64748b' }} aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên đối tác…"
                    aria-label="Tìm kiếm đối tác"
                    className="admin-reports-select"
                    style={{ paddingLeft: 30, minWidth: 190 }}
                  />
                </div>

                <div className="admin-alert-filter-group" role="group" aria-label="Lọc theo tình trạng đối tác">
                  {(['ALL', 'CRITICAL', 'WARNING', 'HEALTHY'] as SeverityFilter[]).map(sev => (
                    <button
                      key={sev}
                      type="button"
                      aria-pressed={severityFilter === sev}
                      onClick={() => setSeverityFilter(sev)}
                    >
                      {sev === 'ALL' ? 'Tất cả' : sev === 'CRITICAL' ? 'Nghiêm trọng' : sev === 'WARNING' ? 'Cảnh báo' : 'Ổn định'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredVendors.length === 0 ? (
              <AdminState compact kind="empty" title="Không có đối tác khớp điều kiện lọc" />
            ) : (
              <div className="admin-reports-table-wrap">
                <table className="admin-reports-table">
                  <thead>
                    <tr>
                      <th>Đối tác</th>
                      <th>
                        <button type="button" className="admin-sort-btn" onClick={() => toggleSort('revenue')}>
                          Doanh thu <ArrowDownUp size={12} aria-hidden="true" />
                        </button>
                      </th>
                      <th>
                        <button type="button" className="admin-sort-btn" onClick={() => toggleSort('netPayout')}>
                          Chi trả ròng <ArrowDownUp size={12} aria-hidden="true" />
                        </button>
                      </th>
                      <th>
                        <button type="button" className="admin-sort-btn" title="Tổng đơn hàng (số đơn hoàn thành / số đơn đã hủy)" onClick={() => toggleSort('totalOrders')}>
                          Đơn hàng <ArrowDownUp size={12} aria-hidden="true" />
                        </button>
                      </th>
                      <th>
                        <button type="button" className="admin-sort-btn" onClick={() => toggleSort('cancellationRate')}>
                          Tỷ lệ hủy <ArrowDownUp size={12} aria-hidden="true" />
                        </button>
                      </th>
                      <th>
                        <button type="button" className="admin-sort-btn" onClick={() => toggleSort('slotOccupancyRate')}>
                          Tỷ lệ lấp đầy <ArrowDownUp size={12} aria-hidden="true" />
                        </button>
                      </th>
                      <th>
                        <button type="button" className="admin-sort-btn" onClick={() => toggleSort('rating')}>
                          Đánh giá <ArrowDownUp size={12} aria-hidden="true" />
                        </button>
                      </th>
                      <th>Sức khỏe & Vấn đề</th>
                      <th>Phân tích</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVendors.map(v => {
                      const isSelected = vendorId === v.vendorId;
                      const sevTone =
                        v.severity === 'CRITICAL' ? 'rose' : v.severity === 'WARNING' ? 'amber' : 'teal';
                      const sevLabel =
                        v.severity === 'CRITICAL' ? 'Nghiêm trọng' : v.severity === 'WARNING' ? 'Cảnh báo' : 'Ổn định';
                      return (
                        <tr key={v.vendorId} className={isSelected ? 'admin-reports-row--selected' : undefined}>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <strong>{v.businessName}</strong>
                              {isPublicBadgeVisible(v.badgeTier) && (
                                <span>
                                  <AdminBadge tone={getBadgeTierTone(v.badgeTier)}>
                                    {getBadgeTierLabel(v.badgeTier)}
                                  </AdminBadge>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap"><strong>{formatVND(v.revenue)}</strong></td>
                          <td className="whitespace-nowrap">{formatVND(v.netPayout)}</td>
                          <td>
                            {formatNumber(v.totalOrders)} ({formatNumber(v.completedOrders)} / {formatNumber(v.cancelledOrders)})
                          </td>
                          <td>
                            <span className={v.cancellationRate > 20 ? 'admin-metric-chip--danger' : undefined}>
                              {percent(v.cancellationRate)}
                            </span>
                          </td>
                          <td>
                            <span className={v.slotOccupancyRate >= 95 ? 'admin-metric-chip--warn' : undefined}>
                              {percent(v.slotOccupancyRate)}
                            </span>
                          </td>
                          <td>
                            {v.ratingCount === 0 ? 'Chưa có đánh giá' : !Number.isFinite(v.ratingCount) || !Number.isFinite(v.rating) ? '—' : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Star size={12} style={{ color: '#F59E0B' }} aria-hidden="true" />
                                {v.rating.toFixed(2)} ({v.ratingCount})
                              </span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <span>
                                <AdminBadge tone={sevTone}>{sevLabel}</AdminBadge>
                              </span>
                              {v.issues && v.issues.length > 0 && (
                                <small style={{ color: '#64748b' }}>
                                  {v.issues.map(code => ISSUE_VI_LABELS[code] || code).join(', ')}
                                </small>
                              )}
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="admin-button admin-button--compact"
                              onClick={() => updateVendorSelection(isSelected ? '' : v.vendorId)}
                            >
                              {isSelected ? 'Bỏ lọc' : 'Lọc biểu đồ'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

export default AdminReports;
