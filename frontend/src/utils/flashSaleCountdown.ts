export type FlashSaleCountdownMode =
  | 'months_days'
  | 'days_only'
  | 'days_hours_minutes'
  | 'hours_minutes_seconds';

export interface FlashSaleCountdownState {
  mode: FlashSaleCountdownMode;
  months: number;
  remainingDays: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalSeconds: number;
}

export interface ServerClockSyncOptions {
  rttMs?: number;
  ageSeconds?: number;
  fromCache?: boolean;
}

const DAYS_PER_MONTH = 30;
const SECONDS_PER_DAY = 86400;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const MAX_CLOCK_SYNC_RTT_MS = 5000;
const CLOCK_SYNC_SHIFT_THRESHOLD_MS = 1000;

let serverClockOffsetMs = 0;
let hasSyncedServerClock = false;
const clockSyncListeners = new Set<() => void>();

function notifyClockSyncListeners(): void {
  for (const listener of Array.from(clockSyncListeners)) {
    listener();
  }
}

/**
 * Syncs client-server clock skew from an HTTP Date response header.
 * Ignores cached responses and high-latency responses, compensates half RTT,
 * and notifies active subscribers when the offset shifts meaningfully.
 */
export function syncServerClockFromHttpDate(
  httpDateHeader: string | null | undefined,
  clientNowMs: number = Date.now(),
  options: ServerClockSyncOptions = {},
): void {
  if (!httpDateHeader || options.fromCache === true) return;
  if (options.ageSeconds !== undefined && options.ageSeconds > 0) return;
  if (options.rttMs !== undefined && options.rttMs > MAX_CLOCK_SYNC_RTT_MS) return;
  const parsed = Date.parse(httpDateHeader);
  if (!Number.isFinite(parsed)) return;

  const clampedRtt = Math.max(0, Math.min(options.rttMs ?? 0, MAX_CLOCK_SYNC_RTT_MS));
  const halfRtt = clampedRtt / 2;
  const nextOffset = parsed + halfRtt - clientNowMs;
  const shifted =
    !hasSyncedServerClock ||
    Math.abs(nextOffset - serverClockOffsetMs) >= CLOCK_SYNC_SHIFT_THRESHOLD_MS;

  serverClockOffsetMs = nextOffset;
  hasSyncedServerClock = true;

  if (shifted) {
    notifyClockSyncListeners();
    notifyTickListeners();
  }
}

/**
 * Returns current time in ms adjusted by the latest known server clock offset.
 */
export function getServerNowMs(clientNowMs: number = Date.now()): number {
  return clientNowMs + serverClockOffsetMs;
}

/**
 * Resets the synchronized server clock offset back to zero.
 */
export function resetServerClockOffset(): void {
  serverClockOffsetMs = 0;
  hasSyncedServerClock = false;
}

/**
 * Subscribes to server clock offset changes so mounted timers re-sync immediately.
 */
export function subscribeServerClockSync(listener: () => void): () => void {
  clockSyncListeners.add(listener);
  return () => {
    clockSyncListeners.delete(listener);
  };
}

/**
 * Returns true if an ISO endTime parses to a valid timestamp strictly in the future.
 */
export function isFlashSaleActive(
  endTime: string | null | undefined,
  nowMs: number = getServerNowMs(),
): boolean {
  if (!endTime) return false;
  const parsed = Date.parse(endTime);
  return Number.isFinite(parsed) && parsed > nowMs;
}

/**
 * Returns the earliest timestamp strictly greater than nowMs from a sorted array of ms timestamps.
 */
export function resolveEarliestFutureEndTimeMs(
  sortedEndTimes: number[],
  nowMs: number = getServerNowMs(),
): number {
  return sortedEndTimes.find((ts) => ts > nowMs) ?? 0;
}

/**
 * Picks the earliest valid future end timestamp (in ms) from a list of ISO end strings.
 * Returns 0 if no valid future timestamp exists.
 */
export function resolveEarliestFlashSaleEndTime(
  endTimes: Array<string | null | undefined>,
  nowMs: number = getServerNowMs(),
): number {
  let earliest = 0;
  for (const raw of endTimes) {
    if (!raw) continue;
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed) || parsed <= nowMs) continue;
    if (earliest === 0 || parsed < earliest) {
      earliest = parsed;
    }
  }
  return earliest;
}

/**
 * Computes adaptive Flash Sale countdown breakdown based on remaining time:
 * - >= 30 days: months_days
 * - 7..29 days: days_only
 * - 1..6 days: days_hours_minutes
 * - < 24 hours: hours_minutes_seconds
 */
export function computeFlashSaleCountdown(
  targetTimeMs: number,
  nowMs: number = getServerNowMs(),
): FlashSaleCountdownState {
  if (!Number.isFinite(targetTimeMs) || targetTimeMs <= nowMs) {
    return {
      mode: 'hours_minutes_seconds',
      months: 0,
      remainingDays: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalSeconds: 0,
    };
  }

  const totalSeconds = Math.floor((targetTimeMs - nowMs) / 1000);
  const days = Math.floor(totalSeconds / SECONDS_PER_DAY);
  const months = Math.floor(days / DAYS_PER_MONTH);
  const remainingDays = days % DAYS_PER_MONTH;
  const hours = Math.floor((totalSeconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  const mode: FlashSaleCountdownMode =
    days >= DAYS_PER_MONTH
      ? 'months_days'
      : days >= 7
        ? 'days_only'
        : days >= 1
          ? 'days_hours_minutes'
          : 'hours_minutes_seconds';

  return { mode, months, remainingDays, days, hours, minutes, seconds, totalSeconds };
}

/**
 * Formats a compact remaining-time string suitable for thumbnail overlay badges.
 * Returns empty string when expired.
 */
export function formatFlashSaleCompactLabel(
  state: FlashSaleCountdownState,
  language: 'vi' | 'en' = 'vi',
): string {
  if (state.totalSeconds <= 0) return '';
  const hh = String(state.hours).padStart(2, '0');
  const mm = String(state.minutes).padStart(2, '0');
  const ss = String(state.seconds).padStart(2, '0');

  switch (state.mode) {
    case 'months_days':
      if (language === 'en') {
        if (state.remainingDays > 0) {
          return `${state.months}mo ${state.remainingDays}d left`;
        }
        return `${state.months} ${state.months === 1 ? 'month' : 'months'} left`;
      }
      return state.remainingDays > 0
        ? `${state.months} tháng ${state.remainingDays} ngày`
        : `Còn ${state.months} tháng`;
    case 'days_only':
      return language === 'en' ? `${state.days} days left` : `Còn ${state.days} ngày`;
    case 'days_hours_minutes':
      return language === 'en'
        ? `${state.days}d ${hh}h:${mm}m`
        : `${state.days} ngày ${hh}h:${mm}m`;
    case 'hours_minutes_seconds':
      return `${hh}:${mm}:${ss}`;
  }
}

/**
 * Compares only the fields visible in each mode so components skip unnecessary re-renders.
 */
export function isSameFlashSaleCountdownDisplay(
  a: FlashSaleCountdownState,
  b: FlashSaleCountdownState,
): boolean {
  if (a.mode !== b.mode) return false;
  switch (a.mode) {
    case 'months_days':
      return a.months === b.months && a.remainingDays === b.remainingDays;
    case 'days_only':
      return a.days === b.days;
    case 'days_hours_minutes':
      return a.days === b.days && a.hours === b.hours && a.minutes === b.minutes;
    case 'hours_minutes_seconds':
      return a.hours === b.hours && a.minutes === b.minutes && a.seconds === b.seconds;
  }
}

const tickListeners = new Set<() => void>();
let sharedTimerId: ReturnType<typeof setInterval> | null = null;
let visibilityBound = false;

function notifyTickListeners(): void {
  for (const listener of Array.from(tickListeners)) {
    listener();
  }
}

function handleVisibilityChange(): void {
  if (typeof document !== 'undefined' && !document.hidden) {
    notifyTickListeners();
  }
}

function startSharedTicker(): void {
  if (sharedTimerId === null) {
    sharedTimerId = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      notifyTickListeners();
    }, 1000);
  }
  if (typeof document !== 'undefined' && !visibilityBound) {
    document.addEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = true;
  }
}

function stopSharedTickerIfIdle(): void {
  if (tickListeners.size > 0) return;
  if (sharedTimerId !== null) {
    clearInterval(sharedTimerId);
    sharedTimerId = null;
  }
  if (typeof document !== 'undefined' && visibilityBound) {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  }
}

/**
 * Subscribes to a single shared 1-second ticker that pauses while the tab is hidden
 * and cleans itself up automatically when all subscribers unmount or expire.
 */
export function subscribeFlashSaleTick(listener: () => void): () => void {
  tickListeners.add(listener);
  startSharedTicker();
  return () => {
    tickListeners.delete(listener);
    stopSharedTickerIfIdle();
  };
}
