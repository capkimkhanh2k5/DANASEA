import type { AdvanceBookingSafetyResponse } from '../types/weather';

export type AdvanceSafetyLevel = 'GREEN' | 'YELLOW' | 'RED' | 'UNKNOWN';

export interface ResolvedAdvanceSafety {
  level: AdvanceSafetyLevel;
  isBlocked: boolean;
  reason: string;
}

/**
 * Resolves Backend advance weather safety verdict without hardcoding any wave/wind thresholds.
 * UNKNOWN, provisional, stale, or unsafe-without-GREEN responses never default to safe.
 */
export function resolveAdvanceSafetyState(
  data: AdvanceBookingSafetyResponse | null | undefined
): ResolvedAdvanceSafety {
  if (!data) {
    return { level: 'UNKNOWN', isBlocked: false, reason: '' };
  }

  const rawLevel = (data.safetyStatus || data.alertLevel || '').toUpperCase();
  const isExplicitlyUnsafe = data.safe === false || data.isSafe === false;
  const isProvisionalOrStale = Boolean(data.provisional || data.isProvisional || data.stale);

  const advisoryJoined = Array.isArray(data.advisoryDetails)
    ? data.advisoryDetails.map((s) => (s ?? '').trim()).filter(Boolean).join(' ')
    : '';
  const detailsJoined = Array.isArray(data.details)
    ? data.details.map((s) => (s ?? '').trim()).filter(Boolean).join(' ')
    : '';

  const reason =
    data.warningMessage?.trim() ||
    data.summaryMessage?.trim() ||
    advisoryJoined ||
    detailsJoined ||
    data.dataCoverageNote?.trim() ||
    '';

  if (rawLevel === 'RED') {
    return { level: 'RED', isBlocked: true, reason };
  }

  if (rawLevel === 'YELLOW') {
    return { level: 'YELLOW', isBlocked: false, reason };
  }

  if (rawLevel === 'UNKNOWN' || isProvisionalOrStale || rawLevel !== 'GREEN' || isExplicitlyUnsafe) {
    return { level: 'UNKNOWN', isBlocked: false, reason };
  }

  return { level: 'GREEN', isBlocked: false, reason };
}
