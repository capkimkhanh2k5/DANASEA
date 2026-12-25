import { getVietnamTodayString } from '../../../utils/vietnamTime';

export const VENDOR_MAX_PERCENTAGE = 80;

export interface VendorPromotionValidationInput {
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  validFrom?: string;
  validTo?: string;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  maxUses?: number | '';
  maxUsesPerUser?: number;
  isActive?: boolean;
  todayVn?: string;
}

export function validateVendorPromotionInput({
  code,
  type,
  value,
  validFrom,
  validTo,
  minOrderAmount,
  maxDiscountAmount,
  maxUses,
  maxUsesPerUser,
  isActive,
  todayVn,
}: VendorPromotionValidationInput): string | null {
  if (!code.trim()) {
    return 'Vui lòng nhập mã khuyến mãi!';
  }
  if (!Number.isFinite(value) || value <= 0) {
    return 'Giá trị giảm giá phải lớn hơn 0!';
  }
  if (type === 'PERCENTAGE' && value > VENDOR_MAX_PERCENTAGE) {
    return `Giảm giá theo phần trăm của đối tác không được vượt quá ${VENDOR_MAX_PERCENTAGE}%!`;
  }
  if (type === 'FIXED') {
    if (!Number.isInteger(value)) {
      return 'Mức giảm cố định phải là số nguyên đồng (VNĐ)!';
    }
    if (maxDiscountAmount !== undefined) {
      return 'Mã giảm cố định không sử dụng trường giảm tối đa!';
    }
    if (
      minOrderAmount === undefined ||
      !Number.isFinite(minOrderAmount) ||
      minOrderAmount <= value
    ) {
      return 'Mã giảm cố định bắt buộc nhập Đơn tối thiểu lớn hơn giá trị giảm!';
    }
  }
  if (minOrderAmount !== undefined && (!Number.isInteger(minOrderAmount) || minOrderAmount < 0)) {
    return 'Đơn tối thiểu phải là số nguyên đồng từ 0 trở lên!';
  }
  if (
    maxDiscountAmount !== undefined &&
    (!Number.isInteger(maxDiscountAmount) || maxDiscountAmount < 1000)
  ) {
    return 'Mức giảm tối đa phải là số nguyên đồng từ 1.000 VNĐ trở lên!';
  }
  if (
    maxUsesPerUser !== undefined &&
    (!Number.isInteger(maxUsesPerUser) || maxUsesPerUser < 1)
  ) {
    return 'Lượt mỗi khách phải là số nguyên từ 1 trở lên!';
  }
  if (
    maxUsesPerUser !== undefined &&
    maxUses !== undefined &&
    maxUses !== '' &&
    Number.isFinite(Number(maxUses)) &&
    Number(maxUses) > 0 &&
    maxUsesPerUser > Number(maxUses)
  ) {
    return 'Lượt mỗi khách không được vượt quá số lượng mã tối đa!';
  }
  if (validFrom && validTo && validTo < validFrom) {
    return 'Ngày hết hạn phải từ ngày bắt đầu trở đi!';
  }
  const effectiveToday = todayVn ?? getVietnamTodayString();
  if (isActive !== false && validTo && validTo < effectiveToday) {
    return 'Ngày hết hạn không được nằm ở quá khứ!';
  }
  return null;
}
