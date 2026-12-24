export interface VendorPromotionValidationInput {
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  validFrom?: string;
  validTo?: string;
  maxDiscountAmount?: number;
}

export function validateVendorPromotionInput({
  code,
  type,
  value,
  validFrom,
  validTo,
  maxDiscountAmount,
}: VendorPromotionValidationInput): string | null {
  if (!code.trim()) {
    return 'Vui lòng nhập mã khuyến mãi!';
  }
  if (!Number.isFinite(value) || value <= 0) {
    return 'Giá trị giảm giá phải lớn hơn 0!';
  }
  if (type === 'PERCENTAGE' && value > 100) {
    return 'Giảm giá theo phần trăm không được vượt quá 100%!';
  }
  if (type === 'PERCENTAGE' && value === 100 && maxDiscountAmount === undefined) {
    return 'Mã giảm 100% bắt buộc phải nhập mức giảm tối đa!';
  }
  if (
    maxDiscountAmount !== undefined &&
    (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount < 1000)
  ) {
    return 'Mức giảm tối đa phải từ 1.000 VNĐ trở lên!';
  }
  if (validFrom && validTo && validTo < validFrom) {
    return 'Ngày hết hạn phải từ ngày bắt đầu trở đi!';
  }
  return null;
}
