export const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";

export type AnalyticsPresetRange = "today" | "7d" | "30d" | "90d" | "12m" | "custom";

export interface IsoDateRange {
  from: string;
  to: string;
}

export interface PeriodDelta {
  current: number;
  previous: number;
  percentChange: number | null;
  direction: "up" | "down" | "flat" | "none";
  label: string | undefined;
}

export interface GroupedSlice<T> {
  label: string;
  value: number;
  isOther: boolean;
  items: T[];
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseStrictUtcDate(isoDate: string): Date | null {
  if (!ISO_DATE_PATTERN.test(isoDate)) return null;
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== isoDate) {
    return null;
  }
  return parsed;
}

/** Format a Date into YYYY-MM-DD in Asia/Ho_Chi_Minh timezone. */
export function formatVietnamIsoDate(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

/** Add or subtract days using calendar-safe UTC arithmetic. */
export function addDaysIso(isoDate: string, deltaDays: number): string {
  const parsed = parseStrictUtcDate(isoDate);
  if (!parsed) {
    throw new Error(`Invalid ISO calendar date: ${isoDate}`);
  }
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  return parsed.toISOString().slice(0, 10);
}

/** Count inclusive calendar days between from and to (0 if invalid or from > to). */
export function diffDaysInclusive(from: string, to: string): number {
  const start = parseStrictUtcDate(from);
  const end = parseStrictUtcDate(to);
  if (!start || !end) return 0;
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return 0;
  return Math.floor(diffMs / 86_400_000) + 1;
}

const PRESET_DAY_SPANS: Record<Exclude<AnalyticsPresetRange, "custom">, number> = {
  today: 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
};

/** Resolve an inclusive ISO date range anchored to Asia/Ho_Chi_Minh today. */
export function getPresetDateRange(
  preset: Exclude<AnalyticsPresetRange, "custom">,
  now: Date = new Date(),
): IsoDateRange {
  const to = formatVietnamIsoDate(now);
  const span = PRESET_DAY_SPANS[preset];
  const from = addDaysIso(to, -(span - 1));
  return { from, to };
}

/** Compute the immediately preceding period with the exact same inclusive day span. */
export function computePreviousRange(range: IsoDateRange): IsoDateRange {
  const span = diffDaysInclusive(range.from, range.to);
  if (span <= 0) {
    throw new Error(`Invalid date range: ${range.from}..${range.to}`);
  }
  const prevTo = addDaysIso(range.from, -1);
  const prevFrom = addDaysIso(prevTo, -(span - 1));
  return { from: prevFrom, to: prevTo };
}

/** Validate ISO calendar strings, ordering (from <= to), and optional upper bound. */
export function isValidIsoDateRange(from: string, to: string, maxDate?: string): boolean {
  const start = parseStrictUtcDate(from);
  const end = parseStrictUtcDate(to);
  if (!start || !end) return false;
  if (from > to) return false;
  if (maxDate) {
    const cap = parseStrictUtcDate(maxDate);
    if (!cap || to > maxDate) return false;
  }
  return true;
}

/** Calculate relative period-over-period percentage change and Vietnamese label. */
export function formatPeriodDelta(
  current: number,
  previous: number | null | undefined,
  suffix = "so với kỳ trước",
): PeriodDelta {
  if (
    previous == null ||
    !Number.isFinite(previous) ||
    !Number.isFinite(current) ||
    previous <= 0
  ) {
    return {
      current: Number.isFinite(current) ? current : 0,
      previous: previous != null && Number.isFinite(previous) ? previous : 0,
      percentChange: null,
      direction: "none",
      label: undefined,
    };
  }

  const percentChange = Math.round(((current - previous) / previous) * 100);
  const direction = percentChange > 0 ? "up" : percentChange < 0 ? "down" : "flat";
  const sign = percentChange > 0 ? "+" : "";
  return {
    current,
    previous,
    percentChange,
    direction,
    label: `${sign}${percentChange}% ${suffix}`,
  };
}

/**
 * Group donut/pie items to at most `maxTopSlices + 1` slices (default <= 4 slices)
 * while preserving the exact total sum across all positive items.
 */
export function groupTopNWithOther<T>(
  items: readonly T[],
  getLabel: (item: T) => string,
  getValue: (item: T) => number,
  maxTopSlices = 3,
  otherLabel = "Các dịch vụ khác",
): GroupedSlice<T>[] {
  const positiveItems = items
    .map((item) => ({ item, value: getValue(item) }))
    .filter((entry) => Number.isFinite(entry.value) && entry.value > 0)
    .sort((a, b) => b.value - a.value);

  if (positiveItems.length === 0) return [];

  if (positiveItems.length <= maxTopSlices + 1) {
    return positiveItems.map(({ item, value }) => ({
      label: getLabel(item),
      value,
      isOther: false,
      items: [item],
    }));
  }

  const head = positiveItems.slice(0, maxTopSlices).map(({ item, value }) => ({
    label: getLabel(item),
    value,
    isOther: false,
    items: [item],
  }));

  const tail = positiveItems.slice(maxTopSlices);
  const otherValue = tail.reduce((sum, entry) => sum + entry.value, 0);

  return [
    ...head,
    {
      label: otherLabel,
      value: otherValue,
      isOther: true,
      items: tail.map((entry) => entry.item),
    },
  ];
}

/** Enumerate all continuous ISO dates (inclusive) within a valid range. */
export function enumerateIsoDates(range: IsoDateRange): string[] {
  const span = diffDaysInclusive(range.from, range.to);
  if (span <= 0) return [];
  const dates: string[] = [];
  for (let i = 0; i < span; i++) {
    dates.push(addDaysIso(range.from, i));
  }
  return dates;
}
