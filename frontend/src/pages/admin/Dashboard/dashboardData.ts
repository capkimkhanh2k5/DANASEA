import { computePreviousRange, diffDaysInclusive } from '../../../utils/analyticsDateRange.ts';
import {
  aggregateCancellationReasons,
  numeric,
  type AdminFlashSaleSummary,
  type AdminOverviewTotals,
  type AdminPaymentProviderItem,
  type AdminPaymentTelemetry,
  type BadgeRiskAlert,
  type BookingMetric,
  type DashboardData,
  type DateRange,
  type RecentOrder,
  type RevenueMetric,
  type TopServingVendorItem,
  type TopVendorItem,
  type VendorBadgeDistribution,
} from './dashboardModel.ts';

export type DashboardGet = (path: string, config: {
  params: Record<string, string | number>;
  signal: AbortSignal;
}) => Promise<{ data: unknown }>;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response');
  return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid list');
  return value;
}
function count(value: unknown): number {
  const page = record(value);
  list(page.content);
  const total = numeric(page.totalElements);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid total');
  return total;
}
function period(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid period');
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('Invalid calendar date');
  return value;
}
function reportRows(value: unknown, range: DateRange): Array<Record<string, unknown> & { periodKey: string }> {
  const seen = new Set<string>();
  return list(record(value).items).map(item => {
    const row = record(item);
    const key = period(row.periodKey);
    if (key < range.from || key > range.to || seen.has(key)) throw new Error('Invalid report period');
    seen.add(key);
    return { ...row, periodKey: key };
  });
}
function orderCount(value: unknown) {
  const result = numeric(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error('Invalid order count');
  return result;
}
function parseCancellationBreakdown(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) {
      result[k] = Math.trunc(n);
    }
  }
  return result;
}
function parseBookings(value: unknown, range: DateRange): BookingMetric[] {
  return reportRows(value, range).map(row => {
    const totalOrders = orderCount(row.totalOrders);
    const completedOrders = orderCount(row.completedOrders);
    const cancelledOrders = orderCount(row.cancelledOrders);
    const inProgressOrders = row.inProgressOrders != null
      ? orderCount(row.inProgressOrders)
      : Math.max(0, totalOrders - completedOrders - cancelledOrders);
    const cancellationReasonBreakdown = parseCancellationBreakdown(row.cancellationReasonBreakdown);
    const breakdownSum = cancellationReasonBreakdown
      ? Object.values(cancellationReasonBreakdown).reduce((sum, n) => sum + n, 0)
      : 0;
    const unknownCancellationCount = row.unknownCancellationCount != null
      ? orderCount(row.unknownCancellationCount)
      : Math.max(0, cancelledOrders - breakdownSum);

    return {
      periodKey: row.periodKey,
      totalOrders,
      completedOrders,
      cancelledOrders,
      inProgressOrders,
      cancellationReasonBreakdown,
      unknownCancellationCount,
    };
  });
}

function parseRevenue(value: unknown, range: DateRange): RevenueMetric[] {
  return reportRows(value, range).map(row => {
    const platformCommission = numeric(row.platformCommission);
    const vendorDiscountAmount = row.vendorDiscountAmount == null ? 0 : numeric(row.vendorDiscountAmount);
    const flashSaleSubsidy = row.flashSaleSubsidy == null ? 0 : numeric(row.flashSaleSubsidy);
    const platformVoucherSubsidy = row.platformVoucherSubsidy == null ? 0 : numeric(row.platformVoucherSubsidy);
    const compensationVoucherAmount = row.compensationVoucherAmount == null ? 0 : numeric(row.compensationVoucherAmount);
    const platformSubsidy = row.platformSubsidy == null
      ? flashSaleSubsidy + platformVoucherSubsidy
      : numeric(row.platformSubsidy);
    const netPlatformRevenue = row.netPlatformRevenue == null
      ? platformCommission - platformSubsidy
      : numeric(row.netPlatformRevenue);
    return {
      periodKey: row.periodKey,
      collectedCash: numeric(row.collectedCash),
      gmv: numeric(row.gmv),
      platformCommission,
      refunds: numeric(row.refunds),
      netVendorPayout: row.netVendorPayout == null ? undefined : numeric(row.netVendorPayout),
      discountAmount: row.discountAmount == null ? undefined : numeric(row.discountAmount),
      orderCount: row.orderCount == null ? undefined : orderCount(row.orderCount),
      vendorDiscountAmount,
      flashSaleSubsidy,
      platformVoucherSubsidy,
      compensationVoucherAmount,
      platformSubsidy,
      netPlatformRevenue,
    };
  });
}
function parseOrders(value: unknown): RecentOrder[] {
  count(value);
  return list(record(value).content).map(item => {
    const row = record(item);
    if (typeof row.id !== 'string' || typeof row.status !== 'string' || typeof row.paymentStatus !== 'string' || typeof row.createdAt !== 'string') throw new Error('Invalid order');
    if (!Number.isFinite(Date.parse(row.createdAt))) throw new Error('Invalid order timestamp');
    return { id: row.id, status: row.status, paymentStatus: row.paymentStatus, totalAmount: numeric(row.totalAmount), createdAt: row.createdAt };
  });
}
function parseTopServingVendors(value: unknown): TopServingVendorItem[] {
  const items = list(record(value).items);
  const parsed: TopServingVendorItem[] = items.map(item => {
    const row = record(item);
    return {
      vendorId: String(row.vendorId ?? ''),
      vendorName: String(row.businessName || 'Đối tác'),
      completedOrders: orderCount(row.completedOrders),
      totalOrders: orderCount(row.totalOrders),
      revenue: numeric(row.revenue),
      sharePercent: 0,
    };
  }).filter(v => v.completedOrders > 0);

  parsed.sort((a, b) => b.completedOrders - a.completedOrders || b.revenue - a.revenue);
  const max = Math.max(1, ...parsed.map(v => v.completedOrders));
  return parsed.slice(0, 5).map(v => ({
    ...v,
    sharePercent: Math.round((v.completedOrders / max) * 100),
  }));
}

function optionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function parseTopVendors(value: unknown): TopVendorItem[] {
  const items = list(record(value).items);
  const parsed: TopVendorItem[] = items.map(item => {
    const row = record(item);
    const rawBadge = typeof row.badgeTier === 'string' ? row.badgeTier.toUpperCase() : '';
    const badgeTier = rawBadge === 'TOP_RATED' || rawBadge === 'VERIFIED' || rawBadge === 'NONE'
      ? rawBadge
      : undefined;
    return {
      vendorId: String(row.vendorId ?? ''),
      vendorName: String(row.businessName || 'Đối tác'),
      badgeTier,
      revenue: numeric(row.revenue),
      completedOrders: orderCount(row.completedOrders),
      sharePercent: 0,
      slotOccupancyRate: optionalNumber(row.slotOccupancyRate),
      cancellationRate: optionalNumber(row.cancellationRate),
      rating: optionalNumber(row.rating),
      ratingCount: optionalNumber(row.ratingCount),
      severity: typeof row.severity === 'string' ? row.severity.toUpperCase() : undefined,
      issues: Array.isArray(row.issues) ? row.issues.map(String) : undefined,
      netPayout: optionalNumber(row.netPayout),
      totalOrders: optionalNumber(row.totalOrders),
      cancelledOrders: optionalNumber(row.cancelledOrders),
    };
  });
  const activeVendors = parsed.filter(v => v.revenue > 0);
  activeVendors.sort((a, b) => b.revenue - a.revenue);
  const totalRevenue = activeVendors.reduce((sum, v) => sum + v.revenue, 0);
  return activeVendors.slice(0, 5).map(v => ({
    ...v,
    sharePercent: totalRevenue > 0 ? Math.round((v.revenue / totalRevenue) * 1000) / 10 : 0,
  }));
}

export function parseAdminDashboardOverview(value: unknown): {
  vendorBadgeDistribution: VendorBadgeDistribution | null;
  badgeRiskAlerts: BadgeRiskAlert[];
  allAlerts: BadgeRiskAlert[];
  adminTotals: AdminOverviewTotals;
  paymentTelemetry: AdminPaymentTelemetry | null;
} {
  const payload = record(value);
  let vendorBadgeDistribution: VendorBadgeDistribution | null = null;
  if (payload.vendorBadgeDistribution && typeof payload.vendorBadgeDistribution === 'object' && !Array.isArray(payload.vendorBadgeDistribution)) {
    const raw = payload.vendorBadgeDistribution as Record<string, unknown>;
    if ([raw.TOP_RATED, raw.VERIFIED, raw.NONE].every(v => v != null)) {
      vendorBadgeDistribution = {
        TOP_RATED: orderCount(raw.TOP_RATED),
        VERIFIED: orderCount(raw.VERIFIED),
        NONE: orderCount(raw.NONE),
      };
    }
  }

  const rawAlerts = Array.isArray(payload.alerts) ? payload.alerts : [];
  const allAlerts: BadgeRiskAlert[] = rawAlerts
    .filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .map(item => item as Record<string, unknown>)
    .map(row => ({
      vendorId: String(row.vendorId ?? ''),
      businessName: String(row.businessName || 'Đối tác'),
      issueType: String(row.issueType || 'UNKNOWN').toUpperCase(),
      severity: String(row.severity || 'WARNING').toUpperCase(),
      message: String(row.message || ''),
      metricValue: Number.isFinite(Number(row.metricValue)) ? Number(row.metricValue) : 0,
    }));

  const badgeRiskAlerts: BadgeRiskAlert[] = allAlerts
    .filter(row => row.issueType === 'BADGE_AT_RISK')
    .map(row => ({
      ...row,
      message: row.message || 'Đối tác TOP_RATED có nguy cơ rớt hạng.',
    }));

  const optionalNumber = (v: unknown) => v == null ? null : numeric(v);
  const adminTotals: AdminOverviewTotals = {
    collectedCash: optionalNumber(payload.collectedCash),
    totalRefunds: optionalNumber(payload.totalRefunds),
    inProgressOrders: optionalNumber(payload.inProgressOrders),
    activeVendors: optionalNumber(payload.activeVendors),
    activeServices: optionalNumber(payload.activeServices),
    pendingRefunds: optionalNumber(payload.pendingRefunds),
  };

  const rawCounts =
    payload.paymentProviderCounts && typeof payload.paymentProviderCounts === 'object' && !Array.isArray(payload.paymentProviderCounts)
      ? (payload.paymentProviderCounts as Record<string, unknown>)
      : {};
  const rawAmounts =
    payload.paymentProviderAmounts && typeof payload.paymentProviderAmounts === 'object' && !Array.isArray(payload.paymentProviderAmounts)
      ? (payload.paymentProviderAmounts as Record<string, unknown>)
      : {};
  const providers = Array.from(new Set([...Object.keys(rawAmounts), ...Object.keys(rawCounts)]));
  const unsortedProviders = providers
    .map((provider) => ({
      provider: provider.toUpperCase(),
      count: Math.max(0, Math.trunc(numeric(rawCounts[provider]))),
      amount: Math.max(0, numeric(rawAmounts[provider])),
    }))
    .filter((item) => item.count > 0 || item.amount > 0)
    .sort((a, b) => b.amount - a.amount || b.count - a.count);

  const totalProviderAmount = unsortedProviders.reduce((sum, p) => sum + p.amount, 0);
  const providerBreakdown: AdminPaymentProviderItem[] = unsortedProviders.map((p) => ({
    ...p,
    sharePercent:
      totalProviderAmount > 0 ? Math.round((p.amount / totalProviderAmount) * 1000) / 10 : 0,
  }));

  const hasTelemetry = [payload.totalPaymentAttempts, payload.failedPaymentCount, payload.paymentFailureRate,
    payload.expiredHoldCount, payload.pendingRiskCasesCount].every(value => value != null);
  const paymentTelemetry = hasTelemetry ? {
    providerBreakdown,
    totalAttempts: Math.max(0, Math.trunc(numeric(payload.totalPaymentAttempts))),
    failedCount: Math.max(0, Math.trunc(numeric(payload.failedPaymentCount))),
    failureRate: Math.max(0, Math.min(100, numeric(payload.paymentFailureRate))),
    expiredHoldCount: Math.max(0, Math.trunc(numeric(payload.expiredHoldCount))),
    pendingRiskCasesCount: Math.max(0, Math.trunc(numeric(payload.pendingRiskCasesCount))),
  } : null;

  return { vendorBadgeDistribution, badgeRiskAlerts, allAlerts, adminTotals, paymentTelemetry };
}

export function parseFlashSaleSummary(value: unknown): AdminFlashSaleSummary {
  const rows = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as { content?: unknown }).content)
      ? (value as { content: unknown[] }).content
      : [];

  let activeCount = 0;
  let draftCount = 0;
  let activeQuota = 0;
  let consumedQuantity = 0;
  let reservedQuantity = 0;
  let activeBudget = 0;
  let consumedBudget = 0;

  const toNum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  for (const item of rows) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const flashSale =
      obj.flashSale && typeof obj.flashSale === 'object'
        ? (obj.flashSale as Record<string, unknown>)
        : {};
    const usage =
      obj.usage && typeof obj.usage === 'object'
        ? (obj.usage as Record<string, unknown>)
        : {};
    const status = String(flashSale.status ?? '').toUpperCase();
    if (status === 'DRAFT') {
      draftCount += 1;
      continue;
    }
    if (status !== 'ENABLED') continue;

    activeCount += 1;
    activeQuota += toNum(flashSale.quota);
    activeBudget += toNum(flashSale.budget);
    consumedQuantity += toNum(usage.consumedQuantity ?? usage.quantity);
    reservedQuantity += toNum(usage.reservedQuantity);
    consumedBudget += toNum(usage.consumedBudget ?? usage.budget);
  }

  return {
    activeCount,
    draftCount,
    activeQuota,
    consumedQuantity,
    reservedQuantity,
    activeBudget,
    consumedBudget,
    sellThroughRate:
      activeQuota > 0
        ? Math.min(100, Math.round((consumedQuantity / activeQuota) * 1000) / 10)
        : 0,
    budgetUtilizationRate:
      activeBudget > 0
        ? Math.min(100, Math.round((consumedBudget / activeBudget) * 1000) / 10)
        : 0,
  };
}

export async function loadAdminDashboard(get: DashboardGet, range: DateRange, signal: AbortSignal): Promise<DashboardData> {
  const errors: string[] = [];
  async function read<T>(path: string, params: Record<string, string | number>, parse: (data: unknown) => T, label: string): Promise<T | null> {
    try {
      const response = await get(path, { params, signal });
      return parse(response.data);
    } catch {
      errors.push(label);
      return null;
    }
  }
  async function readOptional<T>(path: string, params: Record<string, string | number>, parse: (data: unknown) => T): Promise<T | null> {
    try {
      const response = await get(path, { params, signal });
      return parse(response.data);
    } catch {
      return null;
    }
  }

  const prevRange = diffDaysInclusive(range.from, range.to) > 0 ? computePreviousRange(range) : null;
  const page = { page: 0, size: 1 };
  const [
    bookings, revenue, previousRevenue, vendors, services, refunds,
    disputesOpen, disputesReview, settlementDraft, settlementPending, payoutRequested,
    recentOrders, topVendors, roleApplications, adminOverview, flashSaleSummary
  ] = await Promise.all([
    read('/admin/reports/bookings', { ...range, groupBy: 'day' }, data => parseBookings(data, range), 'kết quả đơn hàng'),
    read('/admin/reports/revenue', { ...range, groupBy: 'day' }, data => parseRevenue(data, range), 'báo cáo tiền thu'),
    prevRange
      ? readOptional('/admin/reports/revenue', { ...prevRange, groupBy: 'day' }, data => parseRevenue(data, prevRange))
      : Promise.resolve(null),
    read('/admin/vendors', { ...page, status: 'PENDING' }, count, 'hồ sơ đối tác'),
    read('/admin/services', { status: 'PENDING_REVIEW' }, data => list(data).length, 'dịch vụ chờ duyệt'),
    read('/admin/refunds', { ...page, status: 'PENDING' }, count, 'yêu cầu hoàn tiền'),
    read('/admin/disputes', { ...page, status: 'OPEN' }, count, 'khiếu nại mới'),
    read('/admin/disputes', { ...page, status: 'UNDER_REVIEW' }, count, 'khiếu nại đang xem xét'),
    read('/admin/settlements', { ...page, status: 'DRAFT' }, count, 'kỳ quyết toán nháp'),
    read('/admin/settlements', { ...page, status: 'PENDING' }, count, 'kỳ quyết toán chờ xử lý'),
    readOptional('/admin/payout-requests', { ...page, status: 'REQUESTED' }, count),
    read('/admin/orders', { page: 0, size: 5, sort: 'createdAt,desc' }, parseOrders, 'đơn hàng gần đây'),
    read('/admin/reports/vendors', { from: range.from, to: range.to }, data => ({
      topVendors: parseTopVendors(data),
      topServingVendors: parseTopServingVendors(data),
    }), 'báo cáo đối tác'),
    read('/admin/partner-applications', { ...page, status: 'PENDING' }, count, 'đơn xét duyệt vai trò'),
    read('/admin/dashboard', { from: range.from, to: range.to }, parseAdminDashboardOverview, 'tổng quan hệ thống'),
    readOptional('/admin/flash-sales', { page: 0, size: 50 }, parseFlashSaleSummary),
  ]);
  // Khi API payout hoặc settlement trả về null (lỗi mạng hoặc 404), dữ liệu chưa đầy đủ:
  // tuyệt đối không kết luận 0 payout chờ duyệt mà để settlements = null (unknown).
  const settlements = (settlementDraft === null || settlementPending === null || payoutRequested === null)
    ? null
    : settlementDraft + settlementPending + payoutRequested;

  return {
    bookings,
    revenue,
    previousRevenue,
    cancellationReasons: bookings ? aggregateCancellationReasons(bookings) : null,
    recentOrders,
    errors,
    hotServices: null,
    topVendors: topVendors?.topVendors ?? null,
    topServingVendors: topVendors?.topServingVendors ?? null,
    vendorBadgeDistribution: adminOverview?.vendorBadgeDistribution ?? null,
    badgeRiskAlerts: adminOverview ? adminOverview.badgeRiskAlerts : null,
    allAlerts: adminOverview ? adminOverview.allAlerts : null,
    adminTotals: adminOverview ? adminOverview.adminTotals : null,
    paymentTelemetry: adminOverview ? adminOverview.paymentTelemetry : null,
    flashSaleSummary,
    operations: {
      vendors, services, refunds,
      disputes: disputesOpen === null || disputesReview === null ? null : disputesOpen + disputesReview,
      settlements,
      roleApplications,
    },
  };
}
