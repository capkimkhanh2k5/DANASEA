import type { DiscountCodeResponse } from '../../../types/adminDiscountCode';
import type { DiscountCode as BaseCode, DiscountType } from '../../../types';
import {
  getVietnamTodayString,
  toVietnamDateString,
  toVietnamEndOfDayIso,
  toVietnamStartOfDayIso,
} from '../../../utils/vietnamTime';

export {
  getVietnamTodayString,
  toVietnamDateString,
  toVietnamEndOfDayIso,
  toVietnamStartOfDayIso,
};

export type DiscountCode = Omit<BaseCode, 'maxUses' | 'usedCount'> & {
  maxUses: number | null;
  usedCount: number | null;
  serviceId?: string | null;
  sponsorType?: DiscountCodeResponse['sponsorType'];
  totalBudget?: number | null;
  spentBudget?: number | null;
  remainingBudget?: number | null;
};

export function mapDtoToDiscountCode(d: DiscountCodeResponse): DiscountCode {
  const totalBudget = d.totalBudget ?? null;
  const spentBudget = d.spentBudget ?? 0;
  const remainingBudget =
    d.remainingBudget ?? (totalBudget != null ? Math.max(0, totalBudget - spentBudget) : null);
  return {
    id: d.id,
    code: d.code,
    scope: d.scope === 'VENDOR' ? 'VENDOR' : 'GLOBAL',
    vendorId: d.vendorId || '',
    serviceId: d.serviceId ?? null,
    sponsorType: d.sponsorType,
    categoryId: d.categoryId ?? null,
    discountType: d.discountType,
    discountValue: d.discountValue,
    minOrderAmount: d.minOrderAmount ?? null,
    maxDiscountAmount: d.maxDiscountAmount ?? null,
    maxUses: d.maxUses ?? null,
    usedCount: d.usedCount ?? null,
    maxUsesPerUser: d.maxUsesPerUser ?? null,
    totalBudget,
    spentBudget,
    remainingBudget,
    validFrom: d.validFrom || '',
    validTo: d.validTo || '',
    isActive: d.isActive,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    recipientCustomerId: d.recipientCustomerId ?? null,
    replacementSubOrderId: d.replacementSubOrderId ?? null,
    compensationDisruptionId: d.compensationDisruptionId ?? null,
  };
}

export function usagePercent(promo: DiscountCode) {
  if (promo.usedCount == null || promo.maxUses == null || promo.maxUses <= 0) return null;
  return Math.min(100, Math.round(promo.usedCount / promo.maxUses * 100));
}

export function budgetPercent(promo: DiscountCode): number | null {
  if (promo.totalBudget == null || promo.totalBudget <= 0 || promo.spentBudget == null) return null;
  return Math.min(100, Math.round((promo.spentBudget / promo.totalBudget) * 100));
}

export function sponsorLabel(promo: DiscountCode) {
  if (promo.sponsorType === 'PLATFORM') return 'Sàn tài trợ';
  if (promo.sponsorType === 'VENDOR') return 'Đối tác tài trợ';
  return 'Chưa rõ bên tài trợ';
}

export type PromotionStatusFilter = 'all' | 'active' | 'upcoming' | 'inactive' | 'expired' | 'depleted';
export type PromotionTypeFilter = 'all' | DiscountType;
export type PromotionTargetScope = 'ALL' | 'CATEGORY';

export function isPromotionExpired(promo: DiscountCode): boolean {
  if (!promo.validTo) return false;
  return new Date(promo.validTo).getTime() < Date.now();
}

export function isPromotionBudgetDepleted(promo: DiscountCode): boolean {
  if (promo.totalBudget == null || promo.totalBudget <= 0) return false;
  const spent = promo.spentBudget ?? 0;
  const remaining = promo.remainingBudget ?? Math.max(0, promo.totalBudget - spent);
  if (promo.discountType === 'FIXED') {
    return remaining < promo.discountValue;
  }
  return remaining <= 0;
}

export function isPromotionDepleted(promo: DiscountCode): boolean {
  const usesDepleted =
    promo.maxUses != null &&
    promo.maxUses > 0 &&
    promo.usedCount != null &&
    promo.usedCount >= promo.maxUses;
  return usesDepleted || isPromotionBudgetDepleted(promo);
}

export function promotionStatus(promo: DiscountCode): Exclude<PromotionStatusFilter, 'all'> {
  if (isPromotionExpired(promo)) return 'expired';
  if (isPromotionDepleted(promo)) return 'depleted';
  if (!promo.isActive) return 'inactive';
  return promo.validFrom && Date.parse(promo.validFrom) > Date.now() ? 'upcoming' : 'active';
}

export function isCompensationOrPersonalVoucher(promo: DiscountCode): boolean {
  return Boolean(
    promo.compensationDisruptionId || promo.replacementSubOrderId || promo.recipientCustomerId
  );
}

export function canAdminEditPromotion(promo: DiscountCode): boolean {
  return promo.scope !== 'VENDOR' && !isCompensationOrPersonalVoucher(promo);
}

export function canAdminTogglePromotion(promo: DiscountCode): boolean {
  return !isCompensationOrPersonalVoucher(promo);
}

export function filterPromotions(
  promotions: DiscountCode[],
  query: string,
  status: PromotionStatusFilter,
  type: PromotionTypeFilter,
  categoryFilter: string = 'all'
): DiscountCode[] {
  const search = query.trim().toUpperCase();
  return promotions.filter(promo => {
    const matchesSearch =
      !search ||
      promo.code.toUpperCase().includes(search) ||
      promo.id.toUpperCase().includes(search);

    const matchesType = type === 'all' || promo.discountType === type;

    let matchesScope = true;
    if (categoryFilter === 'global') {
      matchesScope = !promo.categoryId && !promo.serviceId && promo.scope !== 'VENDOR' && !isCompensationOrPersonalVoucher(promo);
    } else if (categoryFilter === 'category') {
      matchesScope = Boolean(promo.categoryId);
    } else if (categoryFilter === 'vendor') {
      matchesScope = promo.scope === 'VENDOR';
    } else if (categoryFilter === 'compensation') {
      matchesScope = isCompensationOrPersonalVoucher(promo);
    } else if (categoryFilter !== 'all') {
      matchesScope = promo.categoryId === categoryFilter;
    }

    const matchesStatus = status === 'all' || promotionStatus(promo) === status;
    return matchesSearch && matchesType && matchesScope && matchesStatus;
  });
}

export type PromotionFormData = {
  code: string;
  targetScope: PromotionTargetScope;
  categoryId: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: string;
  maxDiscountAmount: string;
  maxUses: number | null;
  maxUsesPerUser?: string;
  totalBudget?: string;
  validFrom: string;
  validTo: string;
  isActive: boolean;
};

export interface VoucherBudgetSummary {
  totalCount: number;
  activeCount: number;
  activePlatformCount: number;
  totalRedemptions: number;
  platformSpentBudget: number;
  cappedPlatformSpentBudget: number;
  platformAllocatedBudget: number;
  platformRemainingBudget: number;
  platformBudgetUtilizationPercent: number;
  cappedPlatformCount: number;
  uncappedActivePlatformCount: number;
}

export function computeVoucherBudgetSummary(promotions: DiscountCode[]): VoucherBudgetSummary {
  let activeCount = 0;
  let activePlatformCount = 0;
  let totalRedemptions = 0;
  let platformSpentBudget = 0;
  let cappedPlatformSpentBudget = 0;
  let platformAllocatedBudget = 0;
  let cappedPlatformCount = 0;
  let uncappedActivePlatformCount = 0;

  for (const promo of promotions) {
    const status = promotionStatus(promo);
    const isPlatformPromo =
      promo.scope !== 'VENDOR' &&
      promo.sponsorType !== 'VENDOR' &&
      !isCompensationOrPersonalVoucher(promo);

    if (status === 'active') {
      activeCount++;
      if (isPlatformPromo) activePlatformCount++;
    }
    totalRedemptions += promo.usedCount ?? 0;

    if (isPlatformPromo) {
      const spent = promo.spentBudget ?? 0;
      platformSpentBudget += spent;
      if (promo.totalBudget != null && promo.totalBudget > 0) {
        platformAllocatedBudget += promo.totalBudget;
        cappedPlatformSpentBudget += spent;
        cappedPlatformCount++;
      } else if (status === 'active' || status === 'upcoming') {
        uncappedActivePlatformCount++;
      }
    }
  }

  const platformRemainingBudget = Math.max(0, platformAllocatedBudget - cappedPlatformSpentBudget);
  const platformBudgetUtilizationPercent =
    platformAllocatedBudget > 0
      ? Math.min(100, Math.round((cappedPlatformSpentBudget / platformAllocatedBudget) * 100))
      : 0;

  return {
    totalCount: promotions.length,
    activeCount,
    activePlatformCount,
    totalRedemptions,
    platformSpentBudget,
    cappedPlatformSpentBudget,
    platformAllocatedBudget,
    platformRemainingBudget,
    platformBudgetUtilizationPercent,
    cappedPlatformCount,
    uncappedActivePlatformCount,
  };
}

export interface VoucherExposureEstimate {
  hardBudgetCap: number | null;
  estimatedMaxExposure: number | null;
  isUnbounded: boolean;
}

export function estimateVoucherMaxExposure(data: PromotionFormData): VoucherExposureEstimate {
  const budget = parseOptionalMoneyAmount(data.totalBudget ?? '');
  const hardBudgetCap = budget !== null && Number.isInteger(budget) && budget >= 1000 ? budget : null;

  let estimatedByUses: number | null = null;
  if (data.maxUses != null && Number.isInteger(data.maxUses) && data.maxUses > 0) {
    if (data.discountType === 'FIXED' && Number.isFinite(data.discountValue) && data.discountValue > 0) {
      estimatedByUses = data.discountValue * data.maxUses;
    } else if (data.discountType === 'PERCENTAGE') {
      const cap = parseOptionalMoneyAmount(data.maxDiscountAmount);
      if (cap !== null && Number.isFinite(cap) && cap > 0) {
        estimatedByUses = cap * data.maxUses;
      }
    }
  }

  const estimatedMaxExposure =
    hardBudgetCap != null && estimatedByUses != null
      ? Math.min(hardBudgetCap, estimatedByUses)
      : hardBudgetCap ?? estimatedByUses;

  return {
    hardBudgetCap,
    estimatedMaxExposure,
    isUnbounded: estimatedMaxExposure === null,
  };
}

export function parseOptionalMoneyAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

export function parseOptionalPositiveInt(raw?: string | null): number | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : NaN;
}

/**
 * Trả về ngày cuối cùng của tháng cho một ngày YYYY-MM-DD bất kỳ.
 * Dùng làm gợi ý mặc định hợp lý khi tạo mới, không khóa chọn ngày ngắn hơn.
 */
export function getLastDayOfMonth(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return '';
  const parts = dateStr.slice(0, 10).split('-');
  if (parts.length < 2) return '';
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) return '';

  const lastDate = new Date(Date.UTC(year, month, 0));
  const lastDay = lastDate.getUTCDate();
  const monthPadded = String(month).padStart(2, '0');
  const dayPadded = String(lastDay).padStart(2, '0');
  return `${year}-${monthPadded}-${dayPadded}`;
}

/**
 * Khi người dùng thay đổi ngày bắt đầu:
 * - Nếu ngày kết thúc hiện tại chưa đặt hoặc nhỏ hơn ngày bắt đầu mới, cập nhật bằng ngày bắt đầu mới.
 * - Cho phép chọn chương trình ngắn ngày (kể cả trong ngày hoặc cuối tuần 2-3 ngày).
 */
export function computeNextValidToOnStartChange(newValidFrom: string, currentValidTo: string): string {
  if (!newValidFrom) return currentValidTo;
  if (!currentValidTo || currentValidTo < newValidFrom) {
    return newValidFrom;
  }
  return currentValidTo;
}

export function validatePromotionForm(
  data: PromotionFormData,
  todayVn: string = getVietnamTodayString(),
  currentSpentBudget?: number | null
): { valid: boolean; error?: string } {
  if (!data.code.trim()) {
    return { valid: false, error: 'Mã ưu đãi không được để trống' };
  }
  if (!/^[A-Z0-9_-]+$/.test(data.code.trim().toUpperCase())) {
    return { valid: false, error: 'Mã ưu đãi chỉ được chứa chữ hoa, số, dấu gạch ngang hoặc gạch dưới' };
  }
  if (data.targetScope === 'CATEGORY' && !data.categoryId.trim()) {
    return { valid: false, error: 'Vui lòng chọn danh mục dịch vụ áp dụng mã ưu đãi' };
  }
  if (data.discountType === 'PERCENTAGE' && (data.discountValue < 1 || data.discountValue > 90)) {
    return { valid: false, error: 'Mức giảm theo phần trăm toàn sàn phải nằm trong khoảng từ 1% đến 90%' };
  }
  if (data.discountType === 'FIXED') {
    if (!Number.isInteger(data.discountValue) || data.discountValue < 1000) {
      return { valid: false, error: 'Mức giảm cố định phải là số nguyên từ 1.000 VNĐ trở lên' };
    }
  }
  const minOrder = parseOptionalMoneyAmount(data.minOrderAmount);
  if (minOrder !== null && (!Number.isInteger(minOrder) || minOrder < 0)) {
    return { valid: false, error: 'Đơn tối thiểu không hợp lệ (phải là số nguyên từ 0 VNĐ trở lên)' };
  }
  if (data.discountType === 'FIXED') {
    if (minOrder === null || minOrder <= data.discountValue) {
      return {
        valid: false,
        error: 'Mã giảm cố định (VNĐ) bắt buộc nhập đơn tối thiểu lớn hơn mức giảm',
      };
    }
    if (data.maxDiscountAmount.trim()) {
      return { valid: false, error: 'Mã giảm cố định không sử dụng trường mức giảm tối đa' };
    }
  }
  if (data.discountType === 'PERCENTAGE') {
    const maxCap = parseOptionalMoneyAmount(data.maxDiscountAmount);
    if (maxCap !== null && (!Number.isInteger(maxCap) || maxCap < 1000)) {
      return { valid: false, error: 'Mức giảm tối đa phải là số nguyên từ 1.000 VNĐ trở lên' };
    }
  }
  if (data.maxUses !== null && (!Number.isInteger(data.maxUses) || data.maxUses < 1)) {
    return { valid: false, error: 'Số lượt sử dụng tối đa phải từ 1 lượt trở lên' };
  }
  const perUser = parseOptionalPositiveInt(data.maxUsesPerUser);
  if (perUser !== null && (!Number.isInteger(perUser) || perUser < 1)) {
    return { valid: false, error: 'Giới hạn lượt mỗi khách phải là số nguyên từ 1 trở lên' };
  }
  if (perUser !== null && data.maxUses !== null && perUser > data.maxUses) {
    return { valid: false, error: 'Giới hạn lượt mỗi khách không được vượt quá tổng số lượt dùng' };
  }
  const budget = parseOptionalMoneyAmount(data.totalBudget ?? '');
  if (budget !== null && (!Number.isInteger(budget) || budget < 1000)) {
    return { valid: false, error: 'Ngân sách tối đa phải là số nguyên từ 1.000 VNĐ trở lên' };
  }
  if (budget !== null) {
    if (data.discountType === 'FIXED' && budget < data.discountValue) {
      return { valid: false, error: 'Ngân sách tối đa phải lớn hơn hoặc bằng mức giảm cố định' };
    }
    if (data.discountType === 'PERCENTAGE') {
      const maxCap = parseOptionalMoneyAmount(data.maxDiscountAmount);
      if (maxCap !== null && Number.isFinite(maxCap) && budget < maxCap) {
        return { valid: false, error: 'Ngân sách tối đa phải lớn hơn hoặc bằng mức giảm tối đa mỗi đơn' };
      }
    }
    if (currentSpentBudget != null && Number.isFinite(currentSpentBudget) && budget < currentSpentBudget) {
      return { valid: false, error: 'Ngân sách tối đa không được nhỏ hơn số tiền đã chi của mã' };
    }
  }
  if (data.validFrom && data.validTo && data.validTo < data.validFrom) {
    return { valid: false, error: 'Ngày kết thúc phải từ ngày bắt đầu trở đi' };
  }
  if (data.isActive && data.validTo && data.validTo < todayVn) {
    return { valid: false, error: 'Ngày kết thúc không được nằm ở quá khứ khi mã đang kích hoạt' };
  }
  return { valid: true };
}
