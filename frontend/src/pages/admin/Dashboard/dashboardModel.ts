import type { MonitorWindow } from '../../../types/adminAiMonitor';

export interface DateRange { from: string; to: string }
export type AdminDatePreset = '7d' | '30d' | '90d' | 'custom';

export interface AdminOutletContext {
  preset: AdminDatePreset;
  range: DateRange;
  setPreset: (preset: AdminDatePreset) => void;
  setCustomRange: (range: DateRange) => void;
  aiMonitorWindow?: MonitorWindow;
  setAiMonitorWindow?: (window: MonitorWindow) => void;
}

export interface BookingMetric {
  periodKey: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  inProgressOrders?: number;
  cancellationReasonBreakdown?: Record<string, number>;
  unknownCancellationCount?: number;
}
export interface RevenueMetric {
  netVendorPayout?: number;
  discountAmount?: number;
  orderCount?: number;
  periodKey: string;
  collectedCash: number | string;
  gmv: number | string;
  platformCommission: number | string;
  refunds: number | string;
  vendorDiscountAmount?: number | string;
  flashSaleSubsidy?: number | string;
  platformVoucherSubsidy?: number | string;
  compensationVoucherAmount?: number | string;
  platformSubsidy?: number | string;
  netPlatformRevenue?: number | string;
}
export interface DailyMetric {
  date: string;
  bookings: number;
  completed: number;
  cancelled: number;
  inProgress?: number;
  revenue: number;
  commission: number;
  gmv: number;
  refunds: number;
  vendorDiscount: number;
  flashSaleSubsidy: number;
  platformVoucherSubsidy: number;
  compensationVoucher: number;
  platformSubsidy: number;
  netPlatformRevenue: number;
}
export type OperationKind = 'vendors' | 'services' | 'refunds' | 'disputes' | 'settlements' | 'roleApplications';
export type OperationCounts = Record<OperationKind, number | null>;

export interface WorkloadGroup {
  key: OperationKind;
  label: string;
  actionLabel: string;
  path: string;
  color: string;
  priority: 1 | 2 | 3;
  slaLabel: string;
}

export const workloadGroups: WorkloadGroup[] = [
  { key: 'disputes', label: 'Khiếu nại', actionLabel: 'Xử lý hồ sơ khiếu nại', path: '/admin/disputes?queue=OPEN', color: '#DC2626', priority: 1, slaLabel: 'Khẩn cấp' },
  { key: 'refunds', label: 'Hoàn tiền chờ xử lý', actionLabel: 'Kiểm tra yêu cầu hoàn tiền', path: '/admin/orders?queue=refunds', color: '#D97706', priority: 1, slaLabel: 'Khẩn cấp' },
  { key: 'services', label: 'Kiểm duyệt dịch vụ', actionLabel: 'Xem dịch vụ chờ duyệt', path: '/admin/service-approval?queue=PENDING_APPROVAL', color: '#0B5D6F', priority: 2, slaLabel: 'Cần duyệt' },
  { key: 'vendors', label: 'Thẩm định đối tác', actionLabel: 'Xem hồ sơ đối tác', path: '/admin/vendor-approval?queue=PENDING', color: '#0284C7', priority: 2, slaLabel: 'Cần duyệt' },
  { key: 'roleApplications', label: 'Duyệt vai trò', actionLabel: 'Xem đơn đăng ký vai trò', path: '/admin/role-applications?queue=PENDING', color: '#0EA5E9', priority: 2, slaLabel: 'Cần duyệt' },
  { key: 'settlements', label: 'Quyết toán & chi trả', actionLabel: 'Xem kỳ đối soát & chi trả', path: '/admin/payouts?queue=REQUESTED', color: '#475569', priority: 3, slaLabel: 'Định kỳ' },
];

export function formatWorkloadPercent(count: number, total: number): string {
  if (!Number.isFinite(count) || !Number.isFinite(total) || total <= 0 || count <= 0) {
    return '0';
  }
  const rounded = Math.round((count / total) * 1000) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export const operationGroups: { key: OperationKind; label: string; title: string; description: string; path: string; priority: number }[] = [
  { key: 'roleApplications', label: 'Vai trò', title: 'đơn đăng ký vai trò đối tác', description: 'Xét duyệt đơn đăng ký chuyển đổi vai trò sang VENDOR.', path: '/admin/role-applications?queue=PENDING', priority: 2 },
  { key: 'disputes', label: 'Khiếu nại', title: 'khiếu nại đang chờ giải quyết', description: 'Đối chiếu phản hồi và bằng chứng từ khách hàng, đối tác.', path: '/admin/disputes?queue=OPEN', priority: 1 },
  { key: 'refunds', label: 'Đơn hàng', title: 'yêu cầu hoàn tiền cần theo dõi', description: 'Kiểm tra tiến trình hoàn tiền và thông tin đơn liên quan.', path: '/admin/orders?queue=refunds', priority: 1 },
  { key: 'vendors', label: 'Đối tác', title: 'hồ sơ đối tác chờ thẩm định', description: 'Rà soát hồ sơ pháp lý và chứng từ của đối tác.', path: '/admin/vendor-approval?queue=PENDING', priority: 2 },
  { key: 'services', label: 'Dịch vụ', title: 'dịch vụ đang chờ kiểm duyệt', description: 'Kiểm tra nội dung, điều kiện và hồ sơ an toàn trải nghiệm.', path: '/admin/service-approval?queue=PENDING_APPROVAL', priority: 2 },
  { key: 'settlements', label: 'Quyết toán', title: 'kỳ quyết toán chưa chốt', description: 'Rà soát bảng kê và các khoản đối soát với đối tác.', path: '/admin/payouts?queue=REQUESTED', priority: 3 },
];

export interface CancellationReasonItem {
  reasonCode: string;
  label: string;
  count: number;
  sharePercent: number;
}

const CANCELLATION_REASON_LABELS: Record<string, string> = {
  WEATHER: 'Thời tiết xấu / Sóng lớn',
  BAD_WEATHER: 'Thời tiết xấu / Sóng lớn',
  VENDOR_FAULT: 'Lỗi từ đối tác',
  VENDOR_CANCELLED: 'Đối tác hủy ca',
  CUSTOMER_CANCEL: 'Khách hàng hủy',
  CUSTOMER_REQUEST: 'Khách yêu cầu hoàn/hủy',
  CUSTOMER_CANCELLED: 'Khách hàng hủy',
  SYSTEM_FAULT: 'Sự cố hệ thống / Thanh toán',
  ADMIN_OVERRIDE: 'Quản trị viên can thiệp',
  DISPUTE: 'Tranh chấp / Khiếu nại',
  COMPENSATION: 'Bồi hoàn dịch vụ',
  PAYMENT_TIMEOUT: 'Quá hạn thanh toán',
  OVERBOOKING: 'Quá tải chỗ',
  UNKNOWN: 'Khác / Chưa phân loại',
};

export function formatCancellationReasonLabel(code: string): string {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return CANCELLATION_REASON_LABELS.UNKNOWN;
  if (CANCELLATION_REASON_LABELS[key]) return CANCELLATION_REASON_LABELS[key];
  const normalized = key.replace(/_/g, ' ').toLowerCase();
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function aggregateCancellationReasons(bookings: BookingMetric[]): CancellationReasonItem[] {
  const counts = new Map<string, number>();

  for (const booking of bookings) {
    let breakdownSum = 0;
    if (booking.cancellationReasonBreakdown) {
      for (const [rawCode, rawCount] of Object.entries(booking.cancellationReasonBreakdown)) {
        const count = Number(rawCount);
        if (!Number.isFinite(count) || count <= 0) continue;
        const code = rawCode.trim().toUpperCase() || 'UNKNOWN';
        const canonicalCode = code === 'BAD_WEATHER' ? 'WEATHER' : code;
        counts.set(canonicalCode, (counts.get(canonicalCode) ?? 0) + count);
        breakdownSum += count;
      }
    }
    const unknownCount = booking.unknownCancellationCount != null
      ? Number(booking.unknownCancellationCount)
      : Math.max(0, Number(booking.cancelledOrders || 0) - breakdownSum);
    if (Number.isFinite(unknownCount) && unknownCount > 0) {
      counts.set('UNKNOWN', (counts.get('UNKNOWN') ?? 0) + unknownCount);
    }
  }

  const totalCancelled = Array.from(counts.values()).reduce((sum, v) => sum + v, 0);
  if (totalCancelled <= 0) return [];

  return Array.from(counts.entries())
    .map(([reasonCode, count]) => ({
      reasonCode,
      label: formatCancellationReasonLabel(reasonCode),
      count,
      sharePercent: Math.round((count / totalCancelled) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'));
}

export interface PeriodRevenueTotals {
  gmv: number;
  revenue: number;
  commission: number;
  refunds: number;
  payout: number;
  vendorDiscount: number;
  flashSaleSubsidy: number;
  platformVoucherSubsidy: number;
  compensationVoucher: number;
  platformSubsidy: number;
  netPlatformRevenue: number;
}

export interface PeriodComparisonSummary {
  current: PeriodRevenueTotals;
  previous: PeriodRevenueTotals | null;
}

export function summarizeRevenueList(items: RevenueMetric[]): PeriodRevenueTotals {
  const totals = items.reduce(
    (sum, item) => {
      const gmv = numeric(item.gmv);
      const revenue = numeric(item.collectedCash);
      const commission = numeric(item.platformCommission);
      const refunds = numeric(item.refunds);
      const vendorDiscount = item.vendorDiscountAmount == null ? 0 : numeric(item.vendorDiscountAmount);
      const flashSaleSubsidy = item.flashSaleSubsidy == null ? 0 : numeric(item.flashSaleSubsidy);
      const platformVoucherSubsidy = item.platformVoucherSubsidy == null ? 0 : numeric(item.platformVoucherSubsidy);
      const compensationVoucher = item.compensationVoucherAmount == null ? 0 : numeric(item.compensationVoucherAmount);
      const platformSubsidy = item.platformSubsidy == null
        ? flashSaleSubsidy + platformVoucherSubsidy
        : numeric(item.platformSubsidy);
      const netPlatformRevenue = item.netPlatformRevenue == null
        ? commission - platformSubsidy
        : numeric(item.netPlatformRevenue);
      return {
        gmv: sum.gmv + gmv,
        revenue: sum.revenue + revenue,
        commission: sum.commission + commission,
        refunds: sum.refunds + refunds,
        vendorDiscount: sum.vendorDiscount + vendorDiscount,
        flashSaleSubsidy: sum.flashSaleSubsidy + flashSaleSubsidy,
        platformVoucherSubsidy: sum.platformVoucherSubsidy + platformVoucherSubsidy,
        compensationVoucher: sum.compensationVoucher + compensationVoucher,
        platformSubsidy: sum.platformSubsidy + platformSubsidy,
        netPlatformRevenue: sum.netPlatformRevenue + netPlatformRevenue,
      };
    },
    {
      gmv: 0,
      revenue: 0,
      commission: 0,
      refunds: 0,
      vendorDiscount: 0,
      flashSaleSubsidy: 0,
      platformVoucherSubsidy: 0,
      compensationVoucher: 0,
      platformSubsidy: 0,
      netPlatformRevenue: 0,
    },
  );
  return {
    ...totals,
    payout: items.length ? items.reduce((sum, row) => sum + (row.netVendorPayout ?? NaN), 0) : NaN,
  };
}

export function summarizeRevenueComparison(
  current: RevenueMetric[],
  previous?: RevenueMetric[] | null,
): PeriodComparisonSummary {
  return {
    current: summarizeRevenueList(current),
    previous: previous ? summarizeRevenueList(previous) : null,
  };
}

export interface HotServiceItem {
  serviceId: string;
  serviceName: string;
  vendorName?: string;
  bookingCount: number;
  sharePercent: number;
}

export interface TopServingVendorItem {
  vendorId: string;
  vendorName: string;
  completedOrders: number;
  totalOrders: number;
  revenue: number;
  sharePercent: number;
}

export interface TopVendorItem {
  vendorId: string;
  vendorName: string;
  badgeTier?: 'NONE' | 'VERIFIED' | 'TOP_RATED';
  revenue: number;
  completedOrders: number;
  sharePercent: number;
  slotOccupancyRate?: number;
  cancellationRate?: number;
  rating?: number;
  ratingCount?: number;
  severity?: string;
  issues?: string[];
  netPayout?: number;
  totalOrders?: number;
  cancelledOrders?: number;
}

export interface RecentOrder {
  id: string;
  status: string;
  paymentStatus: string;
  totalAmount: number;
  createdAt: string;
}
export interface VendorBadgeDistribution {
  TOP_RATED: number;
  VERIFIED: number;
  NONE: number;
}
export interface BadgeRiskAlert {
  vendorId: string;
  businessName: string;
  issueType: string;
  severity: string;
  message: string;
  metricValue: number;
}
export interface AdminOverviewTotals {
  collectedCash: number | null;
  totalRefunds: number | null;
  inProgressOrders: number | null;
  activeVendors: number | null;
  activeServices: number | null;
  pendingRefunds: number | null;
}

export interface AdminPaymentProviderItem {
  provider: string;
  count: number;
  amount: number;
  sharePercent: number;
}

export interface AdminPaymentTelemetry {
  providerBreakdown: AdminPaymentProviderItem[];
  totalAttempts: number;
  failedCount: number;
  failureRate: number;
  expiredHoldCount: number;
  pendingRiskCasesCount: number;
}

export interface AdminFlashSaleSummary {
  activeCount: number;
  draftCount: number;
  activeQuota: number;
  consumedQuantity: number;
  reservedQuantity: number;
  activeBudget: number;
  consumedBudget: number;
  sellThroughRate: number;
  budgetUtilizationRate: number;
}

export interface DashboardData {
  bookings: BookingMetric[] | null;
  revenue: RevenueMetric[] | null;
  previousRevenue?: RevenueMetric[] | null;
  cancellationReasons?: CancellationReasonItem[] | null;
  operations: OperationCounts;
  hotServices?: HotServiceItem[] | null;
  topServingVendors?: TopServingVendorItem[] | null;
  topVendors?: TopVendorItem[] | null;
  vendorBadgeDistribution?: VendorBadgeDistribution | null;
  badgeRiskAlerts?: BadgeRiskAlert[] | null;
  allAlerts?: BadgeRiskAlert[] | null;
  adminTotals?: AdminOverviewTotals | null;
  paymentTelemetry?: AdminPaymentTelemetry | null;
  flashSaleSummary?: AdminFlashSaleSummary | null;
  recentOrders: RecentOrder[] | null;
  errors: string[];
}

export function getDateRange(days: 7 | 30 | 90, now = new Date()): DateRange {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  const to = `${part('year')}-${part('month')}-${part('day')}`;
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString().slice(0, 10), to };
}

export function numeric(value: unknown): number {
  if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && value.trim() === '') || !Number.isFinite(Number(value))) {
    throw new Error('Dữ liệu số không hợp lệ');
  }
  return Number(value);
}

export function mergeDailyReports(bookings: BookingMetric[], revenue: RevenueMetric[], range: DateRange): DailyMetric[] {
  const bookingMap = new Map(bookings.map(point => [point.periodKey, point]));
  const revenueMap = new Map(revenue.map(point => [point.periodKey, point]));
  const points: DailyMetric[] = [];
  const cursor = new Date(`${range.from}T00:00:00Z`);
  while (cursor.toISOString().slice(0, 10) <= range.to) {
    const date = cursor.toISOString().slice(0, 10);
    const booking = bookingMap.get(date);
    const money = revenueMap.get(date);
    const completed = booking ? numeric(booking.completedOrders) : 0;
    const cancelled = booking ? numeric(booking.cancelledOrders) : 0;
    const total = booking ? numeric(booking.totalOrders) : 0;
    const inProgress = booking?.inProgressOrders != null
      ? numeric(booking.inProgressOrders)
      : Math.max(0, total - completed - cancelled);
    const commission = money ? numeric(money.platformCommission) : 0;
    const vendorDiscount = money && money.vendorDiscountAmount != null ? numeric(money.vendorDiscountAmount) : 0;
    const flashSaleSubsidy = money && money.flashSaleSubsidy != null ? numeric(money.flashSaleSubsidy) : 0;
    const platformVoucherSubsidy = money && money.platformVoucherSubsidy != null ? numeric(money.platformVoucherSubsidy) : 0;
    const compensationVoucher = money && money.compensationVoucherAmount != null ? numeric(money.compensationVoucherAmount) : 0;
    const platformSubsidy = money && money.platformSubsidy != null
      ? numeric(money.platformSubsidy)
      : flashSaleSubsidy + platformVoucherSubsidy;
    const netPlatformRevenue = money && money.netPlatformRevenue != null
      ? numeric(money.netPlatformRevenue)
      : commission - platformSubsidy;
    points.push({
      date, bookings: total,
      completed,
      cancelled,
      inProgress,
      revenue: money ? numeric(money.collectedCash) : 0,
      commission,
      gmv: money ? numeric(money.gmv) : 0,
      refunds: money ? numeric(money.refunds) : 0,
      vendorDiscount,
      flashSaleSubsidy,
      platformVoucherSubsidy,
      compensationVoucher,
      platformSubsidy,
      netPlatformRevenue,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return points;
}

export function summarizeMetrics(points: DailyMetric[]) {
  return points.reduce((sum, point) => ({
    bookings: sum.bookings + point.bookings, completed: sum.completed + point.completed,
    cancelled: sum.cancelled + point.cancelled, revenue: sum.revenue + point.revenue,
    commission: sum.commission + point.commission, gmv: sum.gmv + point.gmv, refunds: sum.refunds + point.refunds,
    vendorDiscount: sum.vendorDiscount + point.vendorDiscount,
    flashSaleSubsidy: sum.flashSaleSubsidy + point.flashSaleSubsidy,
    platformVoucherSubsidy: sum.platformVoucherSubsidy + point.platformVoucherSubsidy,
    compensationVoucher: sum.compensationVoucher + point.compensationVoucher,
    platformSubsidy: sum.platformSubsidy + point.platformSubsidy,
    netPlatformRevenue: sum.netPlatformRevenue + point.netPlatformRevenue,
  }), {
    bookings: 0, completed: 0, cancelled: 0, revenue: 0, commission: 0, gmv: 0, refunds: 0,
    vendorDiscount: 0, flashSaleSubsidy: 0, platformVoucherSubsidy: 0, compensationVoucher: 0,
    platformSubsidy: 0, netPlatformRevenue: 0,
  });
}

export function chartDomain(values: number[]) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const roughStep = (high - low || 4) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = Math.ceil(roughStep / magnitude) * magnitude;
  return { min: Math.floor(low / step) * step, max: Math.ceil((high || (low === 0 ? 4 : 0)) / step) * step };
}

export const formatNumber = (value: number) => new Intl.NumberFormat('vi-VN').format(value);
export const formatVND = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value);
export const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export type BadgeRiskAlertViewState =
  | { kind: 'error'; countLabel: string; message: string }
  | { kind: 'alerts'; countLabel: string; alerts: BadgeRiskAlert[] }
  | { kind: 'no_top_rated'; countLabel: string; message: string }
  | { kind: 'stable'; countLabel: string; message: string };

export function getBadgeRiskAlertViewState(
  distribution?: VendorBadgeDistribution | null,
  atRiskAlerts?: BadgeRiskAlert[] | null
): BadgeRiskAlertViewState {
  if (atRiskAlerts == null) {
    return {
      kind: 'error',
      countLabel: '—',
      message: 'Chưa thể tải dữ liệu cảnh báo từ máy chủ.',
    };
  }
  if (atRiskAlerts.length > 0) {
    return {
      kind: 'alerts',
      countLabel: String(atRiskAlerts.length),
      alerts: atRiskAlerts,
    };
  }
  const topRatedCount = distribution?.TOP_RATED ?? 0;
  if (topRatedCount === 0) {
    return {
      kind: 'no_top_rated',
      countLabel: '0',
      message: 'Chưa có đối tác đạt huy hiệu hàng đầu.',
    };
  }
  return {
    kind: 'stable',
    countLabel: '0',
    message: 'Các đối tác hàng đầu đang duy trì chất lượng ổn định.',
  };
}
