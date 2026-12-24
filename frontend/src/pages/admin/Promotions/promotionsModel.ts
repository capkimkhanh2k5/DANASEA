import type { DiscountCode, DiscountType } from '../../../types';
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

export type PromotionStatusFilter = 'all' | 'active' | 'inactive' | 'expired' | 'depleted';
export type PromotionTypeFilter = 'all' | DiscountType;
export type PromotionTargetScope = 'ALL' | 'CATEGORY';

export function isPromotionExpired(promo: DiscountCode): boolean {
  if (!promo.validTo) return false;
  return new Date(promo.validTo).getTime() < Date.now();
}

export function isPromotionDepleted(promo: DiscountCode): boolean {
  return promo.maxUses > 0 && promo.usedCount >= promo.maxUses;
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
      matchesScope = !promo.categoryId && promo.scope !== 'VENDOR' && !isCompensationOrPersonalVoucher(promo);
    } else if (categoryFilter === 'category') {
      matchesScope = Boolean(promo.categoryId);
    } else if (categoryFilter === 'vendor') {
      matchesScope = promo.scope === 'VENDOR';
    } else if (categoryFilter === 'compensation') {
      matchesScope = isCompensationOrPersonalVoucher(promo);
    } else if (categoryFilter !== 'all') {
      matchesScope = promo.categoryId === categoryFilter;
    }

    let matchesStatus = true;
    if (status === 'active') {
      matchesStatus = promo.isActive && !isPromotionExpired(promo) && !isPromotionDepleted(promo);
    } else if (status === 'inactive') {
      matchesStatus = !promo.isActive && !isPromotionExpired(promo) && !isPromotionDepleted(promo);
    } else if (status === 'expired') {
      matchesStatus = isPromotionExpired(promo);
    } else if (status === 'depleted') {
      matchesStatus = isPromotionDepleted(promo);
    }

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
  maxUses: number;
  maxUsesPerUser?: string;
  validFrom: string;
  validTo: string;
  isActive: boolean;
};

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
  todayVn: string = getVietnamTodayString()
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
  if (data.maxUses < 1) {
    return { valid: false, error: 'Số lượt sử dụng tối đa phải từ 1 lượt trở lên' };
  }
  const perUser = parseOptionalPositiveInt(data.maxUsesPerUser);
  if (perUser !== null && (!Number.isInteger(perUser) || perUser < 1)) {
    return { valid: false, error: 'Giới hạn lượt mỗi khách phải là số nguyên từ 1 trở lên' };
  }
  if (perUser !== null && perUser > data.maxUses) {
    return { valid: false, error: 'Giới hạn lượt mỗi khách không được vượt quá tổng số lượt dùng' };
  }
  if (data.validFrom && data.validTo && data.validTo < data.validFrom) {
    return { valid: false, error: 'Ngày kết thúc phải từ ngày bắt đầu trở đi' };
  }
  if (data.isActive && data.validTo && data.validTo < todayVn) {
    return { valid: false, error: 'Ngày kết thúc không được nằm ở quá khứ khi mã đang kích hoạt' };
  }
  return { valid: true };
}

export function savePromotion(
  promotions: DiscountCode[],
  data: PromotionFormData,
  editingId: string | null,
  demo: boolean
): { updatedList: DiscountCode[]; savedItem: DiscountCode | null } {
  if (!demo) return { updatedList: promotions, savedItem: null };

  const minOrderAmount = parseOptionalMoneyAmount(data.minOrderAmount);
  const maxDiscountAmount =
    data.discountType === 'PERCENTAGE' ? parseOptionalMoneyAmount(data.maxDiscountAmount) : null;
  const maxUsesPerUser = parseOptionalPositiveInt(data.maxUsesPerUser);
  const resolvedCategoryId = data.targetScope === 'CATEGORY' && data.categoryId.trim() ? data.categoryId.trim() : null;

  const now = new Date().toISOString();
  if (editingId) {
    const existing = promotions.find(p => p.id === editingId);
    if (!existing) return { updatedList: promotions, savedItem: null };

    const updatedItem: DiscountCode = {
      ...existing,
      code: data.code.trim().toUpperCase(),
      discountType: data.discountType,
      discountValue: Number(data.discountValue),
      minOrderAmount: minOrderAmount !== null && Number.isFinite(minOrderAmount) ? minOrderAmount : null,
      maxDiscountAmount: maxDiscountAmount !== null && Number.isFinite(maxDiscountAmount) ? maxDiscountAmount : null,
      maxUses: Number(data.maxUses),
      maxUsesPerUser: maxUsesPerUser !== null && Number.isInteger(maxUsesPerUser) ? maxUsesPerUser : null,
      validFrom: data.validFrom ? toVietnamStartOfDayIso(data.validFrom) : existing.validFrom,
      validTo: data.validTo ? toVietnamEndOfDayIso(data.validTo) : existing.validTo,
      isActive: data.isActive,
      updatedAt: now,
    };

    return {
      updatedList: promotions.map(p => (p.id === editingId ? updatedItem : p)),
      savedItem: updatedItem,
    };
  }

  const newItem: DiscountCode = {
    id: `promo-${Date.now()}`,
    code: data.code.trim().toUpperCase(),
    scope: 'GLOBAL',
    vendorId: '',
    categoryId: resolvedCategoryId,
    discountType: data.discountType,
    discountValue: Number(data.discountValue),
    minOrderAmount: minOrderAmount !== null && Number.isFinite(minOrderAmount) ? minOrderAmount : null,
    maxDiscountAmount: maxDiscountAmount !== null && Number.isFinite(maxDiscountAmount) ? maxDiscountAmount : null,
    maxUses: Number(data.maxUses),
    usedCount: 0,
    maxUsesPerUser: maxUsesPerUser !== null && Number.isInteger(maxUsesPerUser) ? maxUsesPerUser : null,
    validFrom: data.validFrom ? toVietnamStartOfDayIso(data.validFrom) : now,
    validTo: data.validTo ? toVietnamEndOfDayIso(data.validTo) : now,
    isActive: data.isActive,
    createdAt: now,
    updatedAt: now,
  };

  return {
    updatedList: [newItem, ...promotions],
    savedItem: newItem,
  };
}

export function togglePromotionActive(
  promotions: DiscountCode[],
  id: string,
  demo: boolean
): { updatedList: DiscountCode[]; targetPromo: DiscountCode | null; nextState: boolean } {
  const target = promotions.find(p => p.id === id);
  if (!demo || !target) {
    return { updatedList: promotions, targetPromo: target || null, nextState: target ? !target.isActive : false };
  }

  const nextActive = !target.isActive;
  const updatedList = promotions.map(p =>
    p.id === id
      ? { ...p, isActive: nextActive, updatedAt: new Date().toISOString() }
      : p
  );

  return {
    updatedList,
    targetPromo: { ...target, isActive: nextActive },
    nextState: nextActive,
  };
}
