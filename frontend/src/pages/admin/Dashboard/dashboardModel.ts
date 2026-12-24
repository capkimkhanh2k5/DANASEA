export interface DateRange { from: string; to: string }
export interface BookingMetric {
  periodKey: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  inProgressOrders?: number;
}
export interface RevenueMetric {
  periodKey: string;
  collectedCash: number | string;
  gmv: number | string;
  platformCommission: number | string;
  refunds: number | string;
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
}
export type OperationKind = 'vendors' | 'services' | 'refunds' | 'disputes' | 'settlements' | 'roleApplications';
export type OperationCounts = Record<OperationKind, number | null>;

export interface WorkloadGroup {
  key: OperationKind;
  label: string;
  actionLabel: string;
  path: string;
  color: string;
}

export const workloadGroups: WorkloadGroup[] = [
  { key: 'roleApplications', label: 'Duyệt vai trò', actionLabel: 'Xem đơn duyệt vai trò', path: '/admin/role-applications', color: '#0EA5E9' },
  { key: 'vendors', label: 'Đối tác', actionLabel: 'Xem hồ sơ đối tác', path: '/admin/vendor-approval', color: '#F59E0B' },
  { key: 'services', label: 'Dịch vụ', actionLabel: 'Xem kiểm duyệt dịch vụ', path: '/admin/service-approval', color: '#10B981' },
  { key: 'settlements', label: 'Quyết toán', actionLabel: 'Xem yêu cầu quyết toán', path: '/admin/payouts', color: '#64748B' },
  { key: 'disputes', label: 'Khiếu nại', actionLabel: 'Xem hồ sơ khiếu nại', path: '/admin/disputes', color: '#EF4444' },
];

export function formatWorkloadPercent(count: number, total: number): string {
  if (!Number.isFinite(count) || !Number.isFinite(total) || total <= 0 || count <= 0) {
    return '0';
  }
  const rounded = Math.round((count / total) * 1000) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export const operationGroups: { key: OperationKind; label: string; title: string; description: string; path: string; priority: number }[] = [
  { key: 'roleApplications', label: 'Vai trò', title: 'đơn đăng ký vai trò đối tác', description: 'Xét duyệt đơn đăng ký chuyển đổi vai trò sang VENDOR.', path: '/admin/role-applications', priority: 2 },
  { key: 'disputes', label: 'Khiếu nại', title: 'khiếu nại đang chờ giải quyết', description: 'Đối chiếu phản hồi và bằng chứng từ khách hàng, đối tác.', path: '/admin/disputes', priority: 1 },
  { key: 'refunds', label: 'Đơn hàng', title: 'yêu cầu hoàn tiền cần theo dõi', description: 'Kiểm tra tiến trình hoàn tiền và thông tin đơn liên quan.', path: '/admin/orders', priority: 1 },
  { key: 'vendors', label: 'Đối tác', title: 'hồ sơ đối tác chờ thẩm định', description: 'Rà soát hồ sơ pháp lý và chứng từ của đối tác.', path: '/admin/vendor-approval', priority: 2 },
  { key: 'services', label: 'Dịch vụ', title: 'dịch vụ đang chờ kiểm duyệt', description: 'Kiểm tra nội dung, điều kiện và hồ sơ an toàn trải nghiệm.', path: '/admin/service-approval', priority: 2 },
  { key: 'settlements', label: 'Quyết toán', title: 'kỳ quyết toán chưa chốt', description: 'Rà soát bảng kê và các khoản đối soát với đối tác.', path: '/admin/payouts', priority: 3 },
];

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
  collectedCash: number;
  totalRefunds: number;
  inProgressOrders: number;
  activeVendors: number;
  activeServices: number;
  pendingRefunds: number;
}

export interface DashboardData {
  bookings: BookingMetric[] | null;
  revenue: RevenueMetric[] | null;
  operations: OperationCounts;
  hotServices?: HotServiceItem[] | null;
  topServingVendors?: TopServingVendorItem[] | null;
  topVendors?: TopVendorItem[] | null;
  vendorBadgeDistribution?: VendorBadgeDistribution | null;
  badgeRiskAlerts?: BadgeRiskAlert[] | null;
  allAlerts?: BadgeRiskAlert[] | null;
  adminTotals?: AdminOverviewTotals | null;
  recentOrders: RecentOrder[] | null;
  errors: string[];
}

export function getDateRange(days: 7 | 30, now = new Date()): DateRange {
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
    points.push({
      date, bookings: total,
      completed,
      cancelled,
      inProgress,
      revenue: money ? numeric(money.collectedCash) : 0,
      commission: money ? numeric(money.platformCommission) : 0,
      gmv: money ? numeric(money.gmv) : 0,
      refunds: money ? numeric(money.refunds) : 0,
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
  }), { bookings: 0, completed: 0, cancelled: 0, revenue: 0, commission: 0, gmv: 0, refunds: 0 });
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
