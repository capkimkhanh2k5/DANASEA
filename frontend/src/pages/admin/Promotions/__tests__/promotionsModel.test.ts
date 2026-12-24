import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAdminEditPromotion,
  filterPromotions,
  isCompensationOrPersonalVoucher,
  parseOptionalMoneyAmount,
  savePromotion,
  validatePromotionForm,
  type PromotionFormData,
} from '../promotionsModel.ts';
import type { DiscountCode } from '../../../../types/index.ts';

function makePromo(overrides: Partial<DiscountCode> = {}): DiscountCode {
  return {
    id: overrides.id ?? 'promo-1',
    code: overrides.code ?? 'DANASEA10',
    scope: overrides.scope ?? 'GLOBAL',
    vendorId: overrides.vendorId ?? '',
    categoryId: overrides.categoryId ?? null,
    discountType: overrides.discountType ?? 'PERCENTAGE',
    discountValue: overrides.discountValue ?? 10,
    minOrderAmount: overrides.minOrderAmount ?? 0,
    maxDiscountAmount: overrides.maxDiscountAmount ?? 100000,
    maxUses: overrides.maxUses ?? 100,
    usedCount: overrides.usedCount ?? 0,
    validFrom: overrides.validFrom ?? '2026-01-01T00:00:00Z',
    validTo: overrides.validTo ?? '2027-12-31T23:59:59Z',
    isActive: overrides.isActive ?? true,
    recipientCustomerId: overrides.recipientCustomerId ?? null,
    replacementSubOrderId: overrides.replacementSubOrderId ?? null,
    compensationDisruptionId: overrides.compensationDisruptionId ?? null,
  };
}

function makeForm(overrides: Partial<PromotionFormData> = {}): PromotionFormData {
  return {
    code: 'BIENDAO10',
    targetScope: 'ALL',
    categoryId: '',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    minOrderAmount: '',
    maxDiscountAmount: '',
    maxUses: 100,
    validFrom: '2026-12-01',
    validTo: '2026-12-31',
    isActive: true,
    ...overrides,
  };
}

describe('promotionsModel — category scope & min/max caps', () => {
  test('filterPromotions filters by all, global, vendor, compensation, and specific categoryId', () => {
    const items = [
      makePromo({ id: 'p-global', code: 'TOANSAN10', scope: 'GLOBAL', categoryId: null }),
      makePromo({ id: 'p-air', code: 'BAYLUON15', scope: 'GLOBAL', categoryId: 'cat-air' }),
      makePromo({ id: 'p-sea', code: 'LANBIEN20', scope: 'GLOBAL', categoryId: 'cat-sea' }),
      makePromo({ id: 'p-vendor', code: 'DOITAC50K', scope: 'VENDOR', vendorId: 'ven-1', categoryId: null }),
      makePromo({
        id: 'p-comp',
        code: 'COMP-DISRUPT-63K',
        scope: 'GLOBAL',
        compensationDisruptionId: 'disrupt-1',
        recipientCustomerId: 'cust-1',
      }),
    ];

    assert.equal(filterPromotions(items, '', 'all', 'all', 'all').length, 5);

    const globals = filterPromotions(items, '', 'all', 'all', 'global');
    assert.deepEqual(
      globals.map(p => p.id),
      ['p-global']
    );

    const categoryGroup = filterPromotions(items, '', 'all', 'all', 'category');
    assert.deepEqual(
      categoryGroup.map(p => p.id),
      ['p-air', 'p-sea']
    );

    const vendors = filterPromotions(items, '', 'all', 'all', 'vendor');
    assert.deepEqual(
      vendors.map(p => p.id),
      ['p-vendor']
    );

    const comps = filterPromotions(items, '', 'all', 'all', 'compensation');
    assert.deepEqual(
      comps.map(p => p.id),
      ['p-comp']
    );

    const airOnly = filterPromotions(items, '', 'all', 'all', 'cat-air');
    assert.deepEqual(
      airOnly.map(p => p.id),
      ['p-air']
    );

    assert.equal(isCompensationOrPersonalVoucher(items[0]), false);
    assert.equal(isCompensationOrPersonalVoucher(items[4]), true);
    assert.equal(canAdminEditPromotion(items[0]), true);
    assert.equal(canAdminEditPromotion(items[1]), true);
    assert.equal(canAdminEditPromotion(items[3]), false);
    assert.equal(canAdminEditPromotion(items[4]), false);
  });

  test('validatePromotionForm enforces categoryId when targetScope is CATEGORY and validates minOrderAmount / maxDiscountAmount', () => {
    const missingCat = validatePromotionForm(makeForm({ targetScope: 'CATEGORY', categoryId: '' }));
    assert.equal(missingCat.valid, false);
    assert.ok(missingCat.error?.includes('danh mục'));

    const validCat = validatePromotionForm(
      makeForm({
        targetScope: 'CATEGORY',
        categoryId: 'cat-sea',
        minOrderAmount: '300000',
        maxDiscountAmount: '100000',
      })
    );
    assert.equal(validCat.valid, true);

    const negativeMin = validatePromotionForm(makeForm({ minOrderAmount: '-1000' }));
    assert.equal(negativeMin.valid, false);

    const lowCap = validatePromotionForm(
      makeForm({ discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: '500' })
    );
    assert.equal(lowCap.valid, false);

    assert.equal(parseOptionalMoneyAmount('  '), null);
    assert.equal(parseOptionalMoneyAmount('250000'), 250000);
  });

  test('savePromotion in demo mode preserves categoryId and threshold values', () => {
    const { updatedList, savedItem } = savePromotion(
      [],
      makeForm({
        code: 'SANHO15',
        targetScope: 'CATEGORY',
        categoryId: 'cat-diving',
        minOrderAmount: '400000',
        maxDiscountAmount: '120000',
      }),
      null,
      true
    );
    assert.equal(updatedList.length, 1);
    assert.equal(savedItem?.categoryId, 'cat-diving');
    assert.equal(savedItem?.minOrderAmount, 400000);
    assert.equal(savedItem?.maxDiscountAmount, 120000);
  });
});
