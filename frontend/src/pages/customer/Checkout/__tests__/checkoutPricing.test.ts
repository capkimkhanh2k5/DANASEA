import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCheckoutPricing,
  formatVndInt,
  isPlatformVoucherDisabled,
  unwrapPublicPlatformVouchers,
} from '../checkoutPricing';
import type { PublicDiscountCodeResponse } from '../../../../types/order';

function makePublicVoucher(
  overrides: Partial<PublicDiscountCodeResponse> = {}
): PublicDiscountCodeResponse {
  return {
    id: 'code-1',
    code: 'DANASEA10',
    scope: 'PLATFORM',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    minOrderAmount: 100000,
    maxDiscountAmount: 50000,
    maxUses: 100,
    usedCount: 5,
    maxUsesPerUser: 2,
    userUsedCount: 0,
    remainingUserUses: 2,
    ...overrides,
  };
}

describe('checkoutPricing helpers', () => {
  test('formatVndInt formats whole integers without ,00 decimals', () => {
    assert.equal(formatVndInt(10000), '10.000');
    assert.equal(formatVndInt(10000.4), '10.000');
    assert.equal(formatVndInt(10000.6), '10.001');
    assert.equal(formatVndInt(0), '0');
    assert.equal(formatVndInt(null), '0');
    assert.equal(formatVndInt(undefined), '0');
    assert.equal(formatVndInt(10000).includes(','), false);
  });

  test('unwrapPublicPlatformVouchers handles Spring Page, bare arrays, and empty payloads', () => {
    const sample = makePublicVoucher();
    assert.deepEqual(
      unwrapPublicPlatformVouchers({
        content: [sample],
        totalElements: 1,
        totalPages: 1,
        size: 50,
        number: 0,
      }),
      [sample]
    );
    assert.deepEqual(unwrapPublicPlatformVouchers([sample]), [sample]);
    assert.deepEqual(unwrapPublicPlatformVouchers({ content: [] }), []);
    assert.deepEqual(unwrapPublicPlatformVouchers(null), []);
    assert.deepEqual(unwrapPublicPlatformVouchers(undefined), []);
  });

  test('computeCheckoutPricing handles regular cart, Flash Sale cart, stacked Vendor voucher, mixed cart, and booking mode', () => {
    // 1. Regular cart without Flash Sale or voucher
    const regular = computeCheckoutPricing({
      rawTotal: 500000,
      isBookingMode: false,
      items: [{ unitPrice: 250000, quantity: 2 }],
      discountPreview: null,
    });
    assert.deepEqual(regular, {
      cartFlashSaleSaving: 0,
      allCartItemsAreFlashSale: false,
      discountAmount: 0,
      flashSaleDiscountAmount: 0,
      preFlashSaleTotal: 500000,
      finalTotal: 500000,
    });

    // 2. Flash Sale cart without voucher
    const flashOnly = computeCheckoutPricing({
      rawTotal: 600000,
      isBookingMode: false,
      items: [{ flashSaleId: 'fs-1', originalUnitPrice: 350000, unitPrice: 300000, quantity: 2 }],
      discountPreview: null,
    });
    assert.deepEqual(flashOnly, {
      cartFlashSaleSaving: 100000,
      allCartItemsAreFlashSale: true,
      discountAmount: 0,
      flashSaleDiscountAmount: 100000,
      preFlashSaleTotal: 700000,
      finalTotal: 600000,
    });

    // 3. Flash Sale cart + Vendor voucher preview breakdown
    const stackedVendor = computeCheckoutPricing({
      rawTotal: 600000,
      isBookingMode: false,
      items: [{ flashSaleId: 'fs-1', originalUnitPrice: 650000, unitPrice: 600000, quantity: 1 }],
      discountPreview: {
        valid: true,
        code: 'SHOP150K',
        originalTotalAmount: 600000,
        preFlashSaleTotalAmount: 650000,
        flashSaleDiscountAmount: 50000,
        voucherDiscountAmount: 150000,
        totalDiscountAmount: 150000,
        combinedDiscountAmount: 200000,
        finalPayableAmount: 450000,
      },
    });
    assert.deepEqual(stackedVendor, {
      cartFlashSaleSaving: 50000,
      allCartItemsAreFlashSale: true,
      discountAmount: 150000,
      flashSaleDiscountAmount: 50000,
      preFlashSaleTotal: 650000,
      finalTotal: 450000,
    });

    // 4. Mixed cart (1 Flash Sale + 1 normal item) + Platform voucher allowed
    const mixed = computeCheckoutPricing({
      rawTotal: 1000000,
      isBookingMode: false,
      items: [
        { flashSaleId: 'fs-1', originalUnitPrice: 650000, unitPrice: 600000, quantity: 1 },
        { unitPrice: 400000, quantity: 1 },
      ],
      discountPreview: {
        valid: true,
        code: 'DANASEA10',
        originalTotalAmount: 1000000,
        preFlashSaleTotalAmount: 1050000,
        flashSaleDiscountAmount: 50000,
        voucherDiscountAmount: 40000,
        totalDiscountAmount: 40000,
        combinedDiscountAmount: 90000,
        finalPayableAmount: 960000,
      },
    });
    assert.equal(mixed.allCartItemsAreFlashSale, false);
    assert.equal(mixed.preFlashSaleTotal, 1050000);
    assert.equal(mixed.flashSaleDiscountAmount, 50000);
    assert.equal(mixed.discountAmount, 40000);
    assert.equal(mixed.finalTotal, 960000);

    // 5. Booking hold resume mode ignores cart store items and uses preview breakdown
    const bookingMode = computeCheckoutPricing({
      rawTotal: 450000,
      isBookingMode: true,
      items: [{ flashSaleId: 'stale-cart', originalUnitPrice: 999000, unitPrice: 1000, quantity: 1 }],
      discountPreview: {
        valid: true,
        originalTotalAmount: 450000,
        preFlashSaleTotalAmount: 500000,
        flashSaleDiscountAmount: 50000,
        voucherDiscountAmount: 45000,
        totalDiscountAmount: 45000,
        finalPayableAmount: 405000,
      },
    });
    assert.deepEqual(bookingMode, {
      cartFlashSaleSaving: 0,
      allCartItemsAreFlashSale: false,
      discountAmount: 45000,
      flashSaleDiscountAmount: 50000,
      preFlashSaleTotal: 500000,
      finalTotal: 405000,
    });
  });

  test('isPlatformVoucherDisabled enforces per-user exhaustion and all-Flash-Sale cart guard', () => {
    assert.deepEqual(isPlatformVoucherDisabled({ remainingUserUses: 0 }, false), {
      exhausted: true,
      disabled: true,
    });
    assert.deepEqual(isPlatformVoucherDisabled({ remainingUserUses: 2 }, true), {
      exhausted: false,
      disabled: true,
    });
    assert.deepEqual(isPlatformVoucherDisabled({ remainingUserUses: 1 }, false), {
      exhausted: false,
      disabled: false,
    });
    assert.deepEqual(isPlatformVoucherDisabled({ remainingUserUses: null }, false), {
      exhausted: false,
      disabled: false,
    });
  });
});
