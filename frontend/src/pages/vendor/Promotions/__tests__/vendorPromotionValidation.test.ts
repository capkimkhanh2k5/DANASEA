import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateVendorPromotionInput } from '../vendorPromotionValidation';

describe('vendorPromotionValidation', () => {
  test('validates empty code, value <= 0, percentage bounds, 100% cap rule, and date range', () => {
    assert.equal(
      validateVendorPromotionInput({ code: '   ', type: 'FIXED', value: 10000 }),
      'Vui lòng nhập mã khuyến mãi!'
    );

    assert.equal(
      validateVendorPromotionInput({ code: 'SALE', type: 'FIXED', value: 0 }),
      'Giá trị giảm giá phải lớn hơn 0!'
    );

    assert.equal(
      validateVendorPromotionInput({ code: 'SALE', type: 'PERCENTAGE', value: 101 }),
      'Giảm giá theo phần trăm không được vượt quá 100%!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FREE100',
        type: 'PERCENTAGE',
        value: 100,
        maxDiscountAmount: undefined,
      }),
      'Mã giảm 100% bắt buộc phải nhập mức giảm tối đa!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FREE100',
        type: 'PERCENTAGE',
        value: 100,
        maxDiscountAmount: 500,
      }),
      'Mức giảm tối đa phải từ 1.000 VNĐ trở lên!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FREE100',
        type: 'PERCENTAGE',
        value: 100,
        maxDiscountAmount: 50000,
      }),
      null
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'DATES',
        type: 'FIXED',
        value: 20000,
        validFrom: '2026-12-28',
        validTo: '2026-12-25',
      }),
      'Ngày hết hạn phải từ ngày bắt đầu trở đi!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'VALID15',
        type: 'PERCENTAGE',
        value: 15,
        validFrom: '2026-12-25',
        validTo: '2026-12-28',
      }),
      null
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FIXED50K',
        type: 'FIXED',
        value: 50000,
      }),
      null
    );
  });
});
