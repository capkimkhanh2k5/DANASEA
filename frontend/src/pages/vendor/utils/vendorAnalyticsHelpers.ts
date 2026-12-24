import type {
  BookingReportItemDto,
  HourlySlotItemDto,
  RevenueReportItemDto,
} from "../../../services/vendorReportService";
import {
  enumerateIsoDates,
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
