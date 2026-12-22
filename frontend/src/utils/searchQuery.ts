export type CanonicalArea = 'Sơn Trà' | 'Mỹ Khê' | 'Bãi Rạng' | 'Non Nước';

export const SEARCH_TIME_OPTIONS = [
  { val: '05:30', label: '05:30' },
  { val: '08:00', label: '08:00' },
  { val: '08:30', label: '08:30' },
  { val: '14:00', label: '14:00' },
  { val: '14:30', label: '14:30' },
  { val: '15:00', label: '15:00' },
  { val: '16:30', label: '16:30' },
] as const;

const CATEGORY_SLUG_ALIASES: Record<string, string> = {
  'jetski-mo-to-nuoc': 'mo-to-nuoc-jetski',
  jetski: 'mo-to-nuoc-jetski',
  'du-thuyen-hoang-hon': 'du-thuyen-ngam-hoang-hon',
  sup: 'cheo-sup-kayak',
  kayak: 'cheo-sup-kayak',
  'lan-san-ho': 'lan-ngam-san-ho',
  'phao-chuoi': 'truot-phao-chuoi',
};

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

/**
 * Formats a Date as YYYY-MM-DD in local timezone to avoid UTC off-by-one shifts.
 */
export function formatLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes Vietnamese/English search text by removing diacritics and lowercasing.
 */
export function normalizeSearchText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/**
 * Maps Vietnamese/English coastal bay aliases to canonical area names used on /search.
 */
export function canonicalizeAreaName(input: string): CanonicalArea | null {
  const norm = normalizeSearchText(input);
  if (!norm) return null;
  if (
    norm.includes('son tra') ||
    norm.includes('ban dao') ||
    norm.includes('hon sup') ||
    norm.includes('bai but') ||
    norm.includes('bai nam')
  ) {
    return 'Sơn Trà';
  }
  if (norm.includes('my khe') || norm.includes('vo nguyen giap')) {
    return 'Mỹ Khê';
  }
  if (norm.includes('bai rang') || norm.includes('man thai')) {
    return 'Bãi Rạng';
  }
  if (norm.includes('non nuoc') || norm.includes('ngu hanh son')) {
    return 'Non Nước';
  }
  return null;
}

/**
 * Normalizes legacy/alias category slugs to canonical database category slugs.
 */
export function normalizeCategorySlug(rawSlug: string): string {
  const clean = rawSlug.trim().toLowerCase();
  if (!clean) return '';
  return CATEGORY_SLUG_ALIASES[clean] ?? clean;
}

/**
 * Validates and normalizes HH:mm or HH:mm:ss time strings to HH:mm, or returns ''.
 */
export function normalizeTimeSlotParam(raw: string | null | undefined): string {
  if (!raw) return '';
  const match = raw.trim().match(TIME_PATTERN);
  if (!match) return '';
  return `${match[1]}:${match[2]}`;
}

/**
 * Parses a comma-separated location param into deduplicated canonical area names.
 */
export function parseAreaListParam(raw: string | null | undefined): CanonicalArea[] {
  if (!raw) return [];
  const seen = new Set<CanonicalArea>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const canonical = canonicalizeAreaName(trimmed);
    if (canonical) {
      seen.add(canonical);
    }
  }
  return Array.from(seen);
}

/**
 * Parses a comma-separated category param into deduplicated normalized category slugs.
 */
export function parseCategoryListParam(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const normalized = normalizeCategorySlug(part);
    if (normalized) {
      seen.add(normalized);
    }
  }
  return Array.from(seen);
}

export interface SearchRouteParams {
  location?: string | string[] | null;
  q?: string | null;
  category?: string | string[] | null;
  date?: string | null;
  time?: string | null;
  guests?: number | null;
  onSale?: boolean;
  badgeTier?: string | null;
}

/**
 * Builds a canonical /search URL without conflating location with activity keyword (q).
 */
export function buildSearchUrl(params: SearchRouteParams = {}): string {
  const searchParams = new URLSearchParams();

  if (params.location) {
    const rawAreas = Array.isArray(params.location)
      ? params.location
      : [params.location];
    const areaSet = new Set<CanonicalArea>();
    for (const entry of rawAreas) {
      if (!entry) continue;
      for (const area of parseAreaListParam(entry)) {
        areaSet.add(area);
      }
    }
    if (areaSet.size > 0) {
      searchParams.set('location', Array.from(areaSet).join(','));
    }
  }

  const q = params.q?.trim();
  if (q) {
    searchParams.set('q', q);
  }

  if (params.category) {
    const rawCategories = Array.isArray(params.category)
      ? params.category
      : [params.category];
    const categorySet = new Set<string>();
    for (const entry of rawCategories) {
      if (!entry) continue;
      for (const slug of parseCategoryListParam(entry)) {
        categorySet.add(slug);
      }
    }
    if (categorySet.size > 0) {
      searchParams.set('category', Array.from(categorySet).join(','));
    }
  }

  const date = params.date?.trim();
  if (date) {
    searchParams.set('date', date);
  }

  const time = normalizeTimeSlotParam(params.time);
  if (time) {
    searchParams.set('time', time);
  }

  if (
    typeof params.guests === 'number' &&
    Number.isFinite(params.guests) &&
    params.guests > 0
  ) {
    searchParams.set('guests', String(Math.min(20, Math.round(params.guests))));
  }

  if (params.onSale) {
    searchParams.set('onSale', 'true');
  }

  const badgeTier = params.badgeTier?.trim();
  if (badgeTier) {
    searchParams.set('badgeTier', badgeTier);
  }

  const qs = searchParams.toString();
  return qs ? `/search?${qs}` : '/search';
}
