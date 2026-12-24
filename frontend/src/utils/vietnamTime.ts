const VN_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Lấy ngày hiện tại theo giờ Việt Nam (UTC+7) định dạng YYYY-MM-DD.
 */
export function getVietnamTodayString(): string {
  return VN_DATE_FORMATTER.format(new Date());
}

/**
 * Chuyển chuỗi ISO-8601 (Z hoặc +07:00) hoặc YYYY-MM-DD sang ngày YYYY-MM-DD theo giờ Việt Nam (+07:00).
 */
export function toVietnamDateString(isoOrDate?: string | null): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed.slice(0, 10);
  }
  return VN_DATE_FORMATTER.format(parsed);
}

/**
 * Tạo chuỗi ISO-8601 đầu ngày theo giờ Việt Nam (00:00:00+07:00).
 */
export function toVietnamStartOfDayIso(dateStr: string): string {
  const clean = dateStr.trim().slice(0, 10);
  return clean ? `${clean}T00:00:00+07:00` : '';
}

/**
 * Tạo chuỗi ISO-8601 cuối ngày theo giờ Việt Nam (23:59:59+07:00).
 */
export function toVietnamEndOfDayIso(dateStr: string): string {
  const clean = dateStr.trim().slice(0, 10);
  return clean ? `${clean}T23:59:59+07:00` : '';
}
