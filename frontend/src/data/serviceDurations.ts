/**
 * Service Duration & Description Utilities
 */

/**
 * Resolves duration in minutes strictly from the live API field (no hardcoded fallback).
 */
export function getServiceDurationMinutes(rawDuration?: number | null): number | null {
  if (typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0) {
    return rawDuration;
  }
  return null;
}

/**
 * Formats duration with localized unit
 */
export function formatServiceDuration(minutes: number, isEn = false): string {
  return `${minutes} ${isEn ? 'mins' : 'phút'}`;
}

/**
 * Purges internal dev/survey audit notes from public descriptions
 */
export function cleanServiceDescription(desc?: string | null): string {
  if (!desc) return '';
  return desc
    .replace(/(?:Giá|Địa điểm|Lịch|Khung giờ|Dịch vụ)[^.?!]*cần đối chiếu[^.?!]*[.?!]?/gi, '')
    .replace(/Các khung giờ tối và qua đêm được giữ riêng để đối chiếu[^.?!]*[.?!]?/gi, '')
    .replace(/Hiện có hai mô tả nguồn cần đối chiếu[^.?!]*[.?!]?/gi, '')
    .replace(/Price and duration currently reference two source descriptions requiring verification[^.?!]*[.?!]?/gi, '')
    .replace(/Giữ riêng với[^.?!]*[.?!]?/gi, '')
    .replace(/Địa chỉ văn phòng[^.?!]*không được dùng thay[^.?!]*[.?!]?/gi, '')
    .replace(/Các cấu hình nhóm[^.?!]*chưa áp dụng[^.?!]*[.?!]?/gi, '')
    .replace(/Bữa tối và chương trình cần xác nhận[^.?!]*[.?!]?/gi, '')
    .replace(/Gói có vận chuyển cano[^.?!]*hồ sơ nguồn[^.?!]*[.?!]?/gi, '')
    .replace(/Maintained separately from[^.?!]*[.?!]?/gi, '')
    .replace(/Office address in survey records[^.?!]*[.?!]?/gi, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
