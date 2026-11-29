/**
 * DANASEA — Canonical Display Code Formatter (synced 1:1 with Backend DisplayCodeFormatter.java)
 *
 * Canonical Prefixes:
 * - DB-persisted (13 tables):
 *   ORD  (Master Order)      | SUB  (Sub Order)        | DISP (Dispute)
 *   REF  (Refund)            | PAYV (Vendor Payout)    | PAYU (Customer Payment)
 *   STL  (Settlement)        | SRV  (Service)          | SLOT (Service Slot)
 *   ITIN (AI Itinerary)      | EQP  (Vendor Equipment) | REV  (Review)
 *   VEN  (Vendor)
 * - Display-only:
 *   USR  (User / Customer)   | CASE (AI Risk Case)     | APP  (Role Application)
 *   DOC  (Vendor Document)   | LOG  (Audit Log)
 */

export const DISPLAY_CODE_PREFIX = {
  ORDER: 'ORD',
  SUB_ORDER: 'SUB',
  DISPUTE: 'DISP',
  REFUND: 'REF',
  PAYOUT: 'PAYV',
  PAYMENT: 'PAYU',
  SETTLEMENT: 'STL',
  SERVICE: 'SRV',
  SLOT: 'SLOT',
  ITINERARY: 'ITIN',
  EQUIPMENT: 'EQP',
  REVIEW: 'REV',
  VENDOR: 'VEN',
  USER: 'USR',
  CASE: 'CASE',
  APPLICATION: 'APP',
  DOCUMENT: 'DOC',
  LOG: 'LOG',
} as const;

export type DisplayCodePrefix = (typeof DISPLAY_CODE_PREFIX)[keyof typeof DISPLAY_CODE_PREFIX];

const LEGACY_PREFIX_ALIASES: Record<string, string> = {
  CUST: 'USR',
  USER: 'USR',
  SVC: 'SRV',
  EQ: 'EQP',
  VND: 'VEN',
  DNS: 'ORD',
};

function canonicalizePrefix(prefix: string): string {
  const upper = (prefix || 'ORD').trim().toUpperCase();
  return LEGACY_PREFIX_ALIASES[upper] || upper;
}

const ALREADY_PREFIXED_REGEX = /^#?([A-Z]{2,6})-([0-9A-F]{6,12}(?:-\d+)?)$/i;

export function formatDisplayCode(id?: string | null, prefix = 'ORD'): string {
  if (!id) return '';
  const trimmed = id.trim();
  const prefixedMatch = trimmed.match(ALREADY_PREFIXED_REGEX);
  if (prefixedMatch) {
    const existingPrefix = prefixedMatch[1].toUpperCase();
    const hexPart = prefixedMatch[2].toUpperCase();
    const canonical = LEGACY_PREFIX_ALIASES[existingPrefix] || existingPrefix;
    return `${canonical}-${hexPart}`;
  }
  const effectivePrefix = canonicalizePrefix(prefix);
  const clean = trimmed.replace(/-/g, '');
  const isSeed =
    clean.startsWith('00010000') ||
    clean.startsWith('00020000') ||
    clean.startsWith('00040000') ||
    clean.startsWith('00050000') ||
    clean.startsWith('00060000') ||
    clean.startsWith('00080000') ||
    clean.startsWith('00090000') ||
    clean.startsWith('b0010000') ||
    clean.startsWith('b0020000') ||
    clean.startsWith('00000000') ||
    (clean.length >= 8 && new Set(clean.slice(0, 8).split('')).size <= 2);
  const code = isSeed && clean.length >= 8
    ? (clean.slice(0, 4) + clean.slice(-4))
    : clean.substring(0, 8);
  return `${effectivePrefix}-${code.toUpperCase()}`;
}

/**
 * Prefers server-authoritative display code (including collision suffix -2/-3) when present,
 * falling back to deterministic formatting of the raw UUID.
 */
export function resolveEntityDisplayCode(
  storedCode: string | null | undefined,
  id: string | null | undefined,
  prefix = 'ORD'
): string {
  if (storedCode && storedCode.trim()) {
    return formatDisplayCode(storedCode, prefix);
  }
  return formatDisplayCode(id, prefix);
}

/**
 * Checks whether user input (with or without # prefix) matches a target ID or server code
 * either via raw UUID or via formatted display code (also accepting legacy PAY/CUST/EQ aliases).
 */
export function matchesDisplayCodeOrId(
  input: string,
  targetId: string,
  prefix = 'ORD',
  storedCode?: string | null
): boolean {
  if (!input || (!targetId && !storedCode)) return false;
  const cleanInput = input.trim().replace(/^#/, '').toUpperCase();
  const cleanTarget = (targetId || '').trim().toUpperCase();
  if (cleanTarget && cleanInput === cleanTarget) return true;
  if (storedCode && cleanInput === storedCode.trim().replace(/^#/, '').toUpperCase()) return true;
  const canonical = formatDisplayCode(storedCode || targetId, prefix).toUpperCase();
  if (cleanInput === canonical) return true;
  if (formatDisplayCode(targetId, 'ORD').toUpperCase() === cleanInput) return true;
  if (formatDisplayCode(targetId, 'SUB').toUpperCase() === cleanInput) return true;
  // Accept legacy PAY- alias for PAYV-/PAYU- searches
  if ((prefix === 'PAYV' || prefix === 'PAYU') && cleanInput === formatDisplayCode(targetId, 'PAY').toUpperCase()) {
    return true;
  }
  return false;
}

const UUID_REGEX = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;

function inferPrefixFromContext(text: string, offset: number): string {
  const before = text.slice(Math.max(0, offset - 56), offset).toLowerCase();
  if (/(?:mã\s*ca|ca\s*này|ca\s*khởi\s*hành|\bslot\b)/i.test(before)) return 'SLOT';
  if (/(?:lịch\s*trình|\bitinerary\b)/i.test(before)) return 'ITIN';
  if (/(?:đơn\s*phụ|đơn\s*con|sub[- ]?order)/i.test(before)) return 'SUB';
  if (/(?:khiếu\s*nại|tranh\s*chấp|\bdispute\b)/i.test(before)) return 'DISP';
  if (/(?:dịch\s*vụ|\btour\b|\bservice\b)/i.test(before)) return 'SRV';
  if (/(?:đánh\s*giá|\breview\b)/i.test(before)) return 'REV';
  if (/(?:hoàn\s*tiền|\brefund\b)/i.test(before)) return 'REF';
  if (/(?:thiết\s*bị|\bequipment\b)/i.test(before)) return 'EQP';
  if (/(?:rút\s*tiền|chi\s*trả|quyết\s*toán\s*ví|\bpayout\b)/i.test(before)) return 'PAYV';
  if (/(?:thanh\s*toán|giao\s*dịch|\bpayment\b)/i.test(before)) return 'PAYU';
  if (/(?:đối\s*soát|\bsettlement\b)/i.test(before)) return 'STL';
  if (/(?:đối\s*tác|nhà\s*cung\s*cấp|\bvendor\b)/i.test(before)) return 'VEN';
  if (/(?:khách\s*hàng|người\s*dùng|tài\s*khoản|\buser\b|\bcustomer\b)/i.test(before)) return 'USR';
  if (/(?:hồ\s*sơ\s*rủi\s*ro|\bcase\b)/i.test(before)) return 'CASE';
  if (/(?:đơn\s*đăng\s*ký|\bapplication\b)/i.test(before)) return 'APP';
  return 'ORD';
}

/**
 * Formats any raw 36-char UUIDs found in free text (like chat titles or messages)
 * into concise standardized display codes (e.g. #ORD-00010042, #SLOT-85E6BFFC, #ITIN-EEEE0001).
 */
export function formatTextWithDisplayCodes(text?: string | null): string {
  if (!text) return '';
  return text.replace(UUID_REGEX, (uuid, offset: number) => {
    const clean = uuid.replace(/-/g, '').toLowerCase();
    let prefix: string;
    if (clean.startsWith('0001') || clean.startsWith('b001')) prefix = 'ORD';
    else if (clean.startsWith('0002') || clean.startsWith('b002')) prefix = 'SUB';
    else if (clean.startsWith('0004')) prefix = 'REF';
    else if (clean.startsWith('0005') || clean.startsWith('77777777')) prefix = 'DISP';
    else if (clean.startsWith('0006')) prefix = 'STL';
    else if (clean.startsWith('0008') || clean.startsWith('0009')) prefix = 'PAYV';
    else if (clean.startsWith('66666666')) prefix = 'REV';
    else prefix = inferPrefixFromContext(text, offset);
    return `#${formatDisplayCode(uuid, prefix)}`;
  });
}

const ZERO_PAD_SEED_HEADS = new Set([
  '0001', '0002', '0004', '0005', '0006', '0008', '0009', 'b001', 'b002', '0000',
]);
const REPEAT_SEED_HEADS = new Set([
  '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  'aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff',
]);

function reconstructSeedUuidIfKnown(head: string, tail: string): string | null {
  const lowerHead = head.toLowerCase();
  const lowerTail = tail.toLowerCase();
  if (ZERO_PAD_SEED_HEADS.has(lowerHead)) {
    return `${lowerHead}0000-0000-0000-0000-00000000${lowerTail}`;
  }
  if (REPEAT_SEED_HEADS.has(lowerHead)) {
    const ch = lowerHead[0];
    return `${ch.repeat(8)}-${ch.repeat(4)}-${ch.repeat(4)}-${ch.repeat(4)}-${ch.repeat(8)}${lowerTail}`;
  }
  return null;
}

const KNOWN_CODE_PREFIX_GROUP =
  '(?:ORD|SUB|DNS|DISP|REF|PAYV|PAYU|PAY|STL|SRV|SVC|SLOT|ITIN|EQP|EQ|REV|VEN|VND|USR|CUST|USER|CASE|APP|DOC|LOG)';

const SINGLE_CODE_REGEX = new RegExp(`^${KNOWN_CODE_PREFIX_GROUP}-([0-9a-fA-F]{4})([0-9a-fA-F]{4})$`, 'i');
const INLINE_CODE_REGEX = new RegExp(`#?${KNOWN_CODE_PREFIX_GROUP}-([0-9a-fA-F]{4})([0-9a-fA-F]{4})\\b`, 'gi');

/**
 * Reconstructs a full 36-char seed UUID from a display code ONLY when its prefix
 * belongs to known deterministic seed patterns (e.g. ORD-00010042, DISP-77777704, SLOT-EEEE0401).
 * Non-seed codes (e.g. #ORD-7A2F1C4D) are returned unchanged so the backend resolves
 * them directly from PostgreSQL via UNIQUE INDEX without corrupting the UUID.
 */
export function resolveDisplayCodeToUuid(input: string): string {
  if (!input) return '';
  const clean = input.trim().replace(/^#/, '');
  const match = clean.match(SINGLE_CODE_REGEX);
  if (match) {
    const reconstructed = reconstructSeedUuidIfKnown(match[1], match[2]);
    if (reconstructed) return reconstructed;
  }
  return input;
}

/**
 * Translates known deterministic seed display codes into seed UUIDs while leaving
 * random UUIDv4 display codes (e.g. #ORD-7A2F1C4D) intact for backend DB lookup.
 */
export function translateDisplayCodesToUuids(text?: string | null): string {
  if (!text) return '';
  return text.replace(INLINE_CODE_REGEX, (full, head, tail) => {
    return reconstructSeedUuidIfKnown(head, tail) ?? full;
  });
}
