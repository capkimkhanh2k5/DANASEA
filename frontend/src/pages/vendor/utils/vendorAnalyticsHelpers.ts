import type {
  BookingReportItemDto,
  HourlySlotItemDto,
  RevenueReportItemDto,
} from "../../../services/vendorReportService";
import {
  enumerateIsoDates,
  groupTopNWithOther,
  type IsoDateRange,
} from "../../../utils/analyticsDateRange";

export interface DailyTrendPoint {
  date: string;
  label: string;
  revenue: number;
  net: number;
  gmv: number;
  commission: number;
  refunds: number;
  paidOrders: number;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
}

export interface HourlyCapacitySlotInput {
  time?: string;
  booked: number;
  capacity: number;
}

export interface RatingBarBucket {
  star: 5 | 4 | 3 | 2 | 1;
  label: string;
  count: number;
  percentage: number;
}

export interface ServiceRevenueSlice {
  label: string;
  value: number;
  isOther: boolean;
  percentage: number;
}

export interface ServiceRevenueBarItem {
  label: string;
  value: number;
  percentage: number;
}

export interface ServiceRevenueChartModel {
  mode: "donut" | "horizontal_bar";
  donutSlices: ServiceRevenueSlice[];
  sortedBars: ServiceRevenueBarItem[];
  totalRevenue: number;
  positiveCount: number;
}

export interface CashflowWaterfallInput {
  gmv: number;
  discount: number;
  collectedCash: number;
  refunds: number;
  commission: number;
  inEscrow: number;
  available: number;
}

export interface CashflowWaterfallStep {
  key:
    | "gmv"
    | "discount"
    | "collectedCash"
    | "refunds"
    | "commission"
    | "inEscrow"
    | "available";
  label: string;
  base: number;
  barValue: number;
  signedAmount: number;
  kind: "total" | "subtotal" | "deduction" | "escrow" | "available";
}

export interface CashflowWaterfallSummary {
  steps: CashflowWaterfallStep[];
  netAfterDeductions: number;
}

export type CashflowAllocationTargetTab = "AVAILABLE" | "ESCROW" | "SETTLEMENTS";

export interface CashflowAllocationInput {
  gmv: number;
  discount: number;
  collectedCash: number;
  refunds: number;
  commission: number;
  netPayout?: number;
  inEscrow: number;
  available: number;
}

export interface CashflowAllocationSegment {
  key: "net" | "commission" | "discount" | "refunds" | "available" | "pendingSettlement" | "inEscrow";
  label: string;
  amount: number;
  signedAmount: number;
  pct: number;
  color: string;
  targetTab?: CashflowAllocationTargetTab;
}

export interface CashflowAllocationTier {
  total: number;
  segments: CashflowAllocationSegment[];
}

export interface CashflowAllocationModel {
  gmv: number;
  discount: number;
  vendorDiscount: number;
  platformSubsidy: number;
  collectedCash: number;
  refunds: number;
  commission: number;
  netPayout: number;
  inEscrow: number;
  available: number;
  pendingSettlement: number;
  netRetentionRate: number;
  gmvComposition: CashflowAllocationTier;
  settlementStatus: CashflowAllocationTier;
}

/**
 * Clamp occupancy percentage strictly within [0, 100], returning 0 when capacity <= 0.
 */
export function clampOccupancyRate(booked: number, capacity: number): number {
  if (!Number.isFinite(booked) || !Number.isFinite(capacity) || capacity <= 0 || booked <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((booked / capacity) * 100));
}

/**
 * Parse "HH:mm" or "HH:mm:ss" (including slot ranges like "08:30 - 10:00") into minutes from midnight.
 */
export function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

/**
 * Build a continuous day-by-day series covering every calendar date in `range`
 * (never skipping even days and never truncating 30d to 28 days).
 */
export function buildContinuousDailyTrend(
  revenueItems: readonly RevenueReportItemDto[],
  bookingItems: readonly BookingReportItemDto[],
  range: IsoDateRange,
): DailyTrendPoint[] {
  const revByDay = new Map<string, RevenueReportItemDto>();
  revenueItems.forEach((item) => revByDay.set(item.periodKey.slice(0, 10), item));

  const bookByDay = new Map<string, BookingReportItemDto>();
  bookingItems.forEach((item) => bookByDay.set(item.periodKey.slice(0, 10), item));

  return enumerateIsoDates(range).map((iso) => {
    const rev = revByDay.get(iso);
    const book = bookByDay.get(iso);
    return {
      date: iso,
      label: `${iso.slice(8, 10)}/${iso.slice(5, 7)}`,
      revenue: Math.round(Number(rev?.collectedCash) || 0),
      net: Math.round(Number(rev?.netVendorPayout) || 0),
      gmv: Math.round(Number(rev?.gmv) || 0),
      commission: Math.round(Number(rev?.platformCommission) || 0),
      refunds: Math.round(Number(rev?.refunds) || 0),
      paidOrders: Number(rev?.orderCount) || 0,
      totalOrders: Number(book?.totalOrders) || 0,
      completedOrders: Number(book?.completedOrders) || 0,
      cancelledOrders: Number(book?.cancelledOrders) || 0,
    };
  });
}

/**
 * Aggregate slot capacity & utilization by real start time (minute precision, chronological order).
 * Falls back to standard morning/afternoon ranges only if no slots exist yet.
 */
export function bucketHourlyCapacity(
  slots: readonly HourlyCapacitySlotInput[],
): HourlySlotItemDto[] {
  const byStartTime = new Map<
    string,
    { minutes: number; label: string; booked: number; capacity: number }
  >();

  for (const slot of slots) {
    const minutes = parseTimeToMinutes(slot.time);
    if (minutes == null) continue;
    const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    const key = `${hh}:${mm}`;
    const existing = byStartTime.get(key) ?? {
      minutes,
      label: slot.time?.trim() || key,
      booked: 0,
      capacity: 0,
    };
    existing.booked += Math.max(0, Number(slot.booked) || 0);
    existing.capacity += Math.max(0, Number(slot.capacity) || 0);
    byStartTime.set(key, existing);
  }

  return Array.from(byStartTime.entries())
    .sort(([, a], [, b]) => a.minutes - b.minutes)
    .map(([slotTime, entry]) => ({
      slotTime,
      label: entry.label,
      bookedSeats: entry.booked,
      capacity: entry.capacity,
      occupancyRate: clampOccupancyRate(entry.booked, entry.capacity),
      orders: 0,
      revenue: 0,
    }));
}

/**
 * Build explicit 5-star down to 1-star rating distribution buckets
 * for Horizontal Bar charts (preserving every tier 5★ -> 1★ cleanly).
 */
export function buildRatingDistribution5To1(
  ratings: readonly number[],
): RatingBarBucket[] {
  const counts: Record<5 | 4 | 3 | 2 | 1, number> = {
    5: 0,
    4: 0,
    3: 0,
    2: 0,
    1: 0,
  };
  let validCount = 0;

  for (const raw of ratings) {
    if (!Number.isFinite(raw)) continue;
    const clamped = Math.min(5, Math.max(1, Math.round(raw))) as 5 | 4 | 3 | 2 | 1;
    counts[clamped] += 1;
    validCount += 1;
  }

  const stars: readonly (5 | 4 | 3 | 2 | 1)[] = [5, 4, 3, 2, 1];
  return stars.map((star) => ({
    star,
    label: `${star} sao`,
    count: counts[star],
    percentage: validCount > 0 ? Math.round((counts[star] / validCount) * 1000) / 10 : 0,
  }));
}

/**
 * Resolve service revenue distribution: Donut capped at <= 4 slices for <= 4 positive
 * services, automatically switching to horizontal bars when > 4 positive services exist.
 */
export function resolveServiceRevenueChart<T>(
  items: readonly T[],
  getLabel: (item: T) => string,
  getValue: (item: T) => number,
): ServiceRevenueChartModel {
  const positive = items
    .map((item) => ({
      label: getLabel(item),
      value: Math.round(Number(getValue(item)) || 0),
    }))
    .filter((entry) => Number.isFinite(entry.value) && entry.value > 0)
    .sort((a, b) => b.value - a.value);

  const totalRevenue = positive.reduce((sum, entry) => sum + entry.value, 0);
  const grouped = groupTopNWithOther(
    positive,
    (entry) => entry.label,
    (entry) => entry.value,
    3,
    "Các dịch vụ khác",
  );

  const donutSlices: ServiceRevenueSlice[] = grouped.map((slice) => ({
    label: slice.label,
    value: slice.value,
    isOther: slice.isOther,
    percentage: totalRevenue > 0 ? Math.round((slice.value / totalRevenue) * 1000) / 10 : 0,
  }));

  const sortedBars: ServiceRevenueBarItem[] = positive.map((entry) => ({
    label: entry.label,
    value: entry.value,
    percentage: totalRevenue > 0 ? Math.round((entry.value / totalRevenue) * 1000) / 10 : 0,
  }));

  return {
    mode: positive.length > 4 ? "horizontal_bar" : "donut",
    donutSlices,
    sortedBars,
    totalRevenue,
    positiveCount: positive.length,
  };
}

/**
 * Build exact 7-step Cashflow Waterfall series for ECharts stacked bridge chart:
 * GMV -> Giảm giá -> Thực thu -> Hoàn tiền -> Hoa hồng -> Đang ký quỹ -> Khả dụng rút.
 */
export function buildCashflowWaterfallSummary(
  input: CashflowWaterfallInput,
): CashflowWaterfallSummary {
  const gmv = Math.max(0, Math.round(Number(input.gmv) || 0));
  const discount = Math.max(0, Math.round(Number(input.discount) || 0));
  const collectedCash = Math.max(0, Math.round(Number(input.collectedCash) || 0));
  const refunds = Math.max(0, Math.round(Number(input.refunds) || 0));
  const commission = Math.max(0, Math.round(Number(input.commission) || 0));
  const inEscrow = Math.max(0, Math.round(Number(input.inEscrow) || 0));
  const available = Math.max(0, Math.round(Number(input.available) || 0));

  const discountGap = gmv > collectedCash ? gmv - collectedCash : discount;
  const afterRefunds = collectedCash - refunds;
  const netAfterDeductions = afterRefunds - commission;

  const steps: CashflowWaterfallStep[] = [
    {
      key: "gmv",
      label: "GMV gốc",
      base: 0,
      barValue: gmv,
      signedAmount: gmv,
      kind: "total",
    },
    {
      key: "discount",
      label: "Giảm giá",
      base: Math.max(0, gmv - discountGap),
      barValue: discountGap,
      signedAmount: -discountGap,
      kind: "deduction",
    },
    {
      key: "collectedCash",
      label: "Thực thu",
      base: 0,
      barValue: collectedCash,
      signedAmount: collectedCash,
      kind: "subtotal",
    },
    {
      key: "refunds",
      label: "Hoàn tiền",
      base: Math.max(0, Math.min(collectedCash, afterRefunds)),
      barValue: refunds,
      signedAmount: -refunds,
      kind: "deduction",
    },
    {
      key: "commission",
      label: "Hoa hồng sàn",
      base: Math.max(0, Math.min(Math.max(0, afterRefunds), Math.max(0, netAfterDeductions))),
      barValue: commission,
      signedAmount: -commission,
      kind: "deduction",
    },
    {
      key: "inEscrow",
      label: "Đang ký quỹ",
      base: 0,
      barValue: inEscrow,
      signedAmount: inEscrow,
      kind: "escrow",
    },
    {
      key: "available",
      label: "Khả dụng rút",
      base: 0,
      barValue: available,
      signedAmount: available,
      kind: "available",
    },
  ];

  return {
    steps,
    netAfterDeductions,
  };
}

/**
 * Compute coastal tour No-Show rate (%) safely over check-in + no-show finalized departures.
 */
export function computeNoShowRate(checkedInCount: number, noShowCount: number): number {
  const checkedIn = Math.max(0, Number(checkedInCount) || 0);
  const noShow = Math.max(0, Number(noShowCount) || 0);
  const denom = checkedIn + noShow;
  if (denom <= 0 || noShow <= 0) return 0;
  return Math.min(100, Math.round((noShow / denom) * 1000) / 10);
}

/**
 * Verify 0 VND reconciliation diff across Dashboard, /vendor/analytics, and /vendor/revenue.
 */
export function reconcileCrossScreenRevenue(input: {
  revenueReportItems: readonly RevenueReportItemDto[];
  breakdownCollectedCash: number;
  breakdownNetPayout: number;
}): {
  reportCollectedCash: number;
  reportNetPayout: number;
  collectedDiff: number;
  netDiff: number;
  isReconciled: boolean;
} {
  const reportCollectedCash = Math.round(
    input.revenueReportItems.reduce((sum, item) => sum + (Number(item.collectedCash) || 0), 0),
  );
  const reportNetPayout = Math.round(
    input.revenueReportItems.reduce((sum, item) => sum + (Number(item.netVendorPayout) || 0), 0),
  );
  const collectedDiff = Math.abs(reportCollectedCash - Math.round(Number(input.breakdownCollectedCash) || 0));
  const netDiff = Math.abs(reportNetPayout - Math.round(Number(input.breakdownNetPayout) || 0));
  return {
    reportCollectedCash,
    reportNetPayout,
    collectedDiff,
    netDiff,
    isReconciled: collectedDiff === 0 && netDiff === 0,
  };
}

function roundPct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/**
 * Build 2-tier 100% Cashflow Allocation & Settlement Status model for Vendor Revenue:
 * Tier 1: GMV breakdown into Net Payout, Platform Commission, Discounts, and Refunds.
 * Tier 2: Net cash disbursement status across Available Balance, Pending Settlement, and Escrow.
 */
export function buildCashflowAllocationModel(
  input: CashflowAllocationInput,
): CashflowAllocationModel {
  const gmv = Math.max(0, Math.round(Number(input.gmv) || 0));
  const discount = Math.max(0, Math.round(Number(input.discount) || 0));
  const collectedCash = Math.max(0, Math.round(Number(input.collectedCash) || 0));
  const refunds = Math.max(0, Math.round(Number(input.refunds) || 0));
  const commission = Math.max(0, Math.round(Number(input.commission) || 0));
  const inEscrow = Math.max(0, Math.round(Number(input.inEscrow) || 0));
  const available = Math.max(0, Math.round(Number(input.available) || 0));

  const discountGap = gmv > collectedCash ? gmv - collectedCash : discount;
  const netAfterDeductions = collectedCash - refunds - commission;
  const resolvedNet =
    input.netPayout != null && Number.isFinite(Number(input.netPayout))
      ? Math.round(Number(input.netPayout))
      : netAfterDeductions;
  const rawCashGap = resolvedNet - netAfterDeductions;
  const platformSubsidy = discountGap > 0 && rawCashGap > 0 ? Math.min(discountGap, rawCashGap) : 0;
  const vendorDiscount = Math.max(0, discountGap - platformSubsidy);

  const positiveNet = Math.max(0, resolvedNet);
  const gmvTotal = gmv;

  const gmvSegments: CashflowAllocationSegment[] = [
    {
      key: "net",
      label: "Thực nhận Net",
      amount: positiveNet,
      signedAmount: resolvedNet,
      pct: roundPct(positiveNet, gmvTotal),
      color: "#059669",
    },
    {
      key: "commission",
      label: "Hoa hồng sàn",
      amount: commission,
      signedAmount: -commission,
      pct: roundPct(commission, gmvTotal),
      color: "#F59E0B",
    },
    {
      key: "discount",
      label: "Giảm giá / Voucher",
      amount: vendorDiscount,
      signedAmount: -vendorDiscount,
      pct: roundPct(vendorDiscount, gmvTotal),
      color: "#64748B",
    },
    {
      key: "refunds",
      label: "Hoàn tiền",
      amount: refunds,
      signedAmount: -refunds,
      pct: roundPct(refunds, gmvTotal),
      color: "#F43F5E",
    },
  ];

  const pendingSettlement = Math.max(0, positiveNet - inEscrow);
  const statusTotal = available + pendingSettlement + inEscrow;

  const settlementSegments: CashflowAllocationSegment[] = [
    {
      key: "available",
      label: "Khả dụng rút ngay (toàn ví)",
      amount: available,
      signedAmount: available,
      pct: roundPct(available, statusTotal),
      color: "#0284C7",
      targetTab: "SETTLEMENTS",
    },
    {
      key: "pendingSettlement",
      label: "Chờ đối soát (kỳ chọn)",
      amount: pendingSettlement,
      signedAmount: pendingSettlement,
      pct: roundPct(pendingSettlement, statusTotal),
      color: "#10B981",
      targetTab: "AVAILABLE",
    },
    {
      key: "inEscrow",
      label: "Đang ký quỹ / Chờ chạy",
      amount: inEscrow,
      signedAmount: inEscrow,
      pct: roundPct(inEscrow, statusTotal),
      color: "#F59E0B",
      targetTab: "ESCROW",
    },
  ];

  return {
    gmv,
    discount: discountGap,
    vendorDiscount,
    platformSubsidy,
    collectedCash,
    refunds,
    commission,
    netPayout: resolvedNet,
    inEscrow,
    available,
    pendingSettlement,
    netRetentionRate: roundPct(positiveNet, gmvTotal),
    gmvComposition: {
      total: gmvTotal,
      segments: gmvSegments,
    },
    settlementStatus: {
      total: statusTotal,
      segments: settlementSegments,
    },
  };
}
