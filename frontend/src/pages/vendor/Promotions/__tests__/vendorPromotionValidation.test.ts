import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateVendorPromotionInput } from '../vendorPromotionValidation';

describe('vendorPromotionValidation', () => {
  const todayVn = '2026-12-01';

  test('validates empty code, value <= 0, 80% vendor cap, whole VND, FIXED rules, usage limits, and date range', () => {
    assert.equal(
      validateVendorPromotionInput({ code: '   ', type: 'FIXED', value: 10000, minOrderAmount: 50000, todayVn }),
      'Vui lòng nhập mã khuyến mãi!'
    );

    assert.equal(
      validateVendorPromotionInput({ code: 'SALE', type: 'FIXED', value: 0, minOrderAmount: 50000, todayVn }),
      'Giá trị giảm giá phải lớn hơn 0!'
    );

    assert.equal(
      validateVendorPromotionInput({ code: 'SALE', type: 'PERCENTAGE', value: 81, todayVn }),
      'Giảm giá theo phần trăm của đối tác không được vượt quá 80%!'
    );

    assert.equal(
      validateVendorPromotionInput({ code: 'SALE', type: 'PERCENTAGE', value: 100, maxDiscountAmount: 50000, todayVn }),
      'Giảm giá theo phần trăm của đối tác không được vượt quá 80%!'
    );

    assert.equal(
      validateVendorPromotionInput({ code: 'MAX80', type: 'PERCENTAGE', value: 80, todayVn }),
      null
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'CAP500',
        type: 'PERCENTAGE',
        value: 20,
        maxDiscountAmount: 500,
        todayVn,
      }),
      'Mức giảm tối đa phải là số nguyên đồng từ 1.000 VNĐ trở lên!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'CAPDEC',
        type: 'PERCENTAGE',
        value: 20,
        maxDiscountAmount: 15000.5,
        todayVn,
      }),
      'Mức giảm tối đa phải là số nguyên đồng từ 1.000 VNĐ trở lên!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FIXEDDEC',
        type: 'FIXED',
        value: 50000.5,
        minOrderAmount: 100000,
        todayVn,
      }),
      'Mức giảm cố định phải là số nguyên đồng (VNĐ)!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FIXEDCAP',
        type: 'FIXED',
        value: 50000,
        minOrderAmount: 100000,
        maxDiscountAmount: 50000,
        todayVn,
      }),
      'Mã giảm cố định không sử dụng trường giảm tối đa!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FIXEDNOMIN',
        type: 'FIXED',
        value: 50000,
        minOrderAmount: 50000,
        todayVn,
      }),
      'Mã giảm cố định bắt buộc nhập Đơn tối thiểu lớn hơn giá trị giảm!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'FIXED50K',
        type: 'FIXED',
        value: 50000,
        minOrderAmount: 100000,
        todayVn,
      }),
      null
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'LIMIT',
        type: 'PERCENTAGE',
        value: 15,
        maxUses: 5,
        maxUsesPerUser: 6,
        todayVn,
      }),
      'Lượt mỗi khách không được vượt quá số lượng mã tối đa!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'DATES',
        type: 'FIXED',
        value: 20000,
        minOrderAmount: 50000,
        validFrom: '2026-12-28',
        validTo: '2026-12-25',
        todayVn,
      }),
      'Ngày hết hạn phải từ ngày bắt đầu trở đi!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'PAST',
        type: 'PERCENTAGE',
        value: 15,
        validFrom: '2026-11-01',
        validTo: '2026-11-30',
        isActive: true,
        todayVn,
      }),
      'Ngày hết hạn không được nằm ở quá khứ!'
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'INACTIVE_PAST',
        type: 'PERCENTAGE',
        value: 15,
        validFrom: '2026-11-01',
        validTo: '2026-11-30',
        isActive: false,
        todayVn,
      }),
      null
    );

    assert.equal(
      validateVendorPromotionInput({
        code: 'VALID15',
        type: 'PERCENTAGE',
        value: 15,
        validFrom: '2026-12-25',
        validTo: '2026-12-28',
        todayVn,
      }),
      null
    );
  });
});
