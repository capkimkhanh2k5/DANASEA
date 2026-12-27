import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapDtoToDiscountCode, sponsorLabel, usagePercent, budgetPercent, isPromotionDepleted,
  isPromotionBudgetDepleted,
  computeVoucherBudgetSummary,
  estimateVoucherMaxExposure,
  canAdminEditPromotion,
  canAdminTogglePromotion,
  computeNextValidToOnStartChange,
  filterPromotions,
  isCompensationOrPersonalVoucher,
  parseOptionalMoneyAmount,
  toVietnamDateString,
  toVietnamEndOfDayIso,
  toVietnamStartOfDayIso,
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
    maxUsesPerUser: overrides.maxUsesPerUser ?? null,
    validFrom: overrides.validFrom ?? '2026-01-01T00:00:00+07:00',
    validTo: overrides.validTo ?? '2027-12-31T23:59:59+07:00',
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
    maxUsesPerUser: '1',
    validFrom: '2026-12-01',
    validTo: '2026-12-31',
    isActive: true,
    ...overrides,
  };
}

describe('promotionsModel — category scope, timezone +07:00 & limits', () => {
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
    assert.equal(canAdminTogglePromotion(items[0]), true);
    assert.equal(canAdminTogglePromotion(items[3]), true);
    assert.equal(canAdminTogglePromotion(items[4]), false);
  });

  test('timezone helpers convert UTC Z timestamps accurately to Asia/Ho_Chi_Minh (+07:00)', () => {
    // 2026-12-30T17:00:00Z is 2026-12-31 00:00:00 +07:00
    assert.equal(toVietnamDateString('2026-12-30T17:00:00Z'), '2026-12-31');
    assert.equal(toVietnamDateString('2026-12-31T00:00:00+07:00'), '2026-12-31');
    assert.equal(toVietnamStartOfDayIso('2026-12-31'), '2026-12-31T00:00:00+07:00');
    assert.equal(toVietnamEndOfDayIso('2026-12-31'), '2026-12-31T23:59:59+07:00');
  });

  test('validatePromotionForm supports short weekend promos and maxUsesPerUser validation', () => {
    const todayVn = '2026-12-01';
    const shortWeekend = validatePromotionForm(
      makeForm({ validFrom: '2026-12-26', validTo: '2026-12-28' }),
      todayVn
    );
    assert.equal(shortWeekend.valid, true);

    const sameDay = validatePromotionForm(
      makeForm({ validFrom: '2026-12-26', validTo: '2026-12-26' }),
      todayVn
    );
    assert.equal(sameDay.valid, true);

    const reversedDates = validatePromotionForm(
      makeForm({ validFrom: '2026-12-28', validTo: '2026-12-26' }),
      todayVn
    );
    assert.equal(reversedDates.valid, false);

    assert.equal(computeNextValidToOnStartChange('2026-12-20', '2026-12-15'), '2026-12-20');
    assert.equal(computeNextValidToOnStartChange('2026-12-20', '2026-12-25'), '2026-12-25');

    const badPerUser = validatePromotionForm(makeForm({ maxUsesPerUser: '0' }), todayVn);
    assert.equal(badPerUser.valid, false);

    const perUserExceedsMaxUses = validatePromotionForm(
      makeForm({ maxUses: 5, maxUsesPerUser: '6' }),
      todayVn
    );
    assert.equal(perUserExceedsMaxUses.valid, false);

    const perUserEqualsMaxUses = validatePromotionForm(
      makeForm({ maxUses: 5, maxUsesPerUser: '5' }),
      todayVn
    );
    assert.equal(perUserEqualsMaxUses.valid, true);

    const unlimitedPerUser = validatePromotionForm(makeForm({ maxUsesPerUser: '' }), todayVn);
    assert.equal(unlimitedPerUser.valid, true);

    const activePastEnd = validatePromotionForm(
      makeForm({ validFrom: '2026-11-01', validTo: '2026-11-30', isActive: true }),
      todayVn
    );
    assert.equal(activePastEnd.valid, false);

    const inactivePastEnd = validatePromotionForm(
      makeForm({ validFrom: '2026-11-01', validTo: '2026-11-30', isActive: false }),
      todayVn
    );
    assert.equal(inactivePastEnd.valid, true);
  });

  test('validatePromotionForm enforces Phuong an A caps, whole VND, FIXED rules, and categoryId', () => {
    const todayVn = '2026-12-01';
    const missingCat = validatePromotionForm(
      makeForm({ targetScope: 'CATEGORY', categoryId: '' }),
      todayVn
    );
    assert.equal(missingCat.valid, false);
    assert.ok(missingCat.error?.includes('danh mục'));

    const validCat = validatePromotionForm(
      makeForm({
        targetScope: 'CATEGORY',
        categoryId: 'cat-sea',
        minOrderAmount: '300000',
        maxDiscountAmount: '100000',
      }),
      todayVn
    );
    assert.equal(validCat.valid, true);

    const negativeMin = validatePromotionForm(makeForm({ minOrderAmount: '-1000' }), todayVn);
    assert.equal(negativeMin.valid, false);

    const lowCap = validatePromotionForm(
      makeForm({ discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: '500' }),
      todayVn
    );
    assert.equal(lowCap.valid, false);

    const fractionalCap = validatePromotionForm(
      makeForm({ discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: '15000.5' }),
      todayVn
    );
    assert.equal(fractionalCap.valid, false);

    const ninetyPercent = validatePromotionForm(
      makeForm({ discountType: 'PERCENTAGE', discountValue: 90, maxDiscountAmount: '' }),
      todayVn
    );
    assert.equal(ninetyPercent.valid, true);

    const ninetyOnePercent = validatePromotionForm(
      makeForm({ discountType: 'PERCENTAGE', discountValue: 91, maxDiscountAmount: '150000' }),
      todayVn
    );
    assert.equal(ninetyOnePercent.valid, false);

    const hundredPercentRejected = validatePromotionForm(
      makeForm({ discountType: 'PERCENTAGE', discountValue: 100, maxDiscountAmount: '150000' }),
      todayVn
    );
    assert.equal(hundredPercentRejected.valid, false);

    const fixedMissingMinOrder = validatePromotionForm(
      makeForm({ discountType: 'FIXED', discountValue: 50000, minOrderAmount: '' }),
      todayVn
    );
    assert.equal(fixedMissingMinOrder.valid, false);

    const fixedEqualMinOrder = validatePromotionForm(
      makeForm({ discountType: 'FIXED', discountValue: 50000, minOrderAmount: '50000' }),
      todayVn
    );
    assert.equal(fixedEqualMinOrder.valid, false);

    const fixedWithMaxCap = validatePromotionForm(
      makeForm({
        discountType: 'FIXED',
        discountValue: 50000,
        minOrderAmount: '100000',
        maxDiscountAmount: '50000',
      }),
      todayVn
    );
    assert.equal(fixedWithMaxCap.valid, false);

    const fixedFractional = validatePromotionForm(
      makeForm({ discountType: 'FIXED', discountValue: 50000.5, minOrderAmount: '100000' }),
      todayVn
    );
    assert.equal(fixedFractional.valid, false);

    const fixedValid = validatePromotionForm(
      makeForm({
        discountType: 'FIXED',
        discountValue: 50000,
        minOrderAmount: '51000',
        maxDiscountAmount: '',
      }),
      todayVn
    );
    assert.equal(fixedValid.valid, true);

    assert.equal(parseOptionalMoneyAmount('  '), null);
    assert.equal(parseOptionalMoneyAmount('250000'), 250000);
  });
});

test('future vouchers are separate from active, paused and expired vouchers', () => {
  const future = makePromo({ validFrom: '2099-01-01T00:00:00+07:00', validTo: '2099-02-01T00:00:00+07:00' });
  const paused = { ...future, isActive: false };
  const expired = makePromo({ validFrom: '2020-01-01', validTo: '2020-02-01' });
  const items = [future, paused, expired];
  assert.deepEqual(filterPromotions(items, '', 'active', 'all'), []);
  assert.deepEqual(filterPromotions(items, '', 'upcoming', 'all'), [future]);
  assert.deepEqual(filterPromotions(items, '', 'inactive', 'all'), [paused]);
  assert.deepEqual(filterPromotions(items, '', 'expired', 'all'), [expired]);
});

test('unlimited voucher keeps null, allows per-user limit and has no progress ratio', () => {
  const promo = mapDtoToDiscountCode({ ...makePromo(), scope: 'PLATFORM', maxUses: null, usedCount: 25 });
  assert.equal(promo.maxUses, null);
  assert.equal(usagePercent(promo), null);
  assert.equal(isPromotionDepleted(promo), false);
  assert.equal(usagePercent({ ...promo, maxUses: 100 }), 25);
  assert.equal(usagePercent({ ...promo, maxUses: 100, usedCount: 0 }), 0);
  assert.equal(validatePromotionForm(makeForm({ maxUses: null, maxUsesPerUser: '2' }), '2026-01-01').valid, true);
  assert.equal(validatePromotionForm(makeForm({ maxUses: 0 }), '2026-01-01').valid, false);
});

test('funding is independent from service and category restrictions', () => {
  const dto = { ...makePromo(), sponsorType: 'PLATFORM' as const, scope: 'PLATFORM' as const };
  const service = mapDtoToDiscountCode({ ...dto, serviceId: 'srv' });
  assert.equal(service.serviceId, 'srv');
  assert.equal(filterPromotions([service], '', 'all', 'all', 'global').length, 0);
  assert.equal(sponsorLabel(mapDtoToDiscountCode({ ...dto, categoryId: 'cat' })), 'Sàn tài trợ');
  assert.equal(sponsorLabel(mapDtoToDiscountCode({ ...dto, scope: 'VENDOR', vendorId: 'ven' })), 'Sàn tài trợ');
  assert.equal(sponsorLabel(mapDtoToDiscountCode({ ...dto, scope: 'VENDOR', sponsorType: 'VENDOR', vendorId: 'ven' })), 'Đối tác tài trợ');
});

test('budget helpers validate, track depletion, summarize platform spend, and estimate exposure', () => {
  const fixedPromo = mapDtoToDiscountCode({
    ...makePromo({ discountType: 'FIXED', discountValue: 50000, minOrderAmount: 100000 }),
    scope: 'PLATFORM',
    sponsorType: 'PLATFORM',
    totalBudget: 200000,
    spentBudget: 160000,
  });
  // Remaining 40,000 < fixed 50,000 -> depleted even if usedCount < maxUses
  assert.equal(budgetPercent(fixedPromo), 80);
  assert.equal(isPromotionBudgetDepleted(fixedPromo), true);
  assert.equal(isPromotionDepleted(fixedPromo), true);

  const pctPromo = mapDtoToDiscountCode({
    ...makePromo({ discountType: 'PERCENTAGE', discountValue: 10, maxDiscountAmount: 100000 }),
    scope: 'PLATFORM',
    sponsorType: 'PLATFORM',
    totalBudget: 500000,
    spentBudget: 250000,
  });
  assert.equal(budgetPercent(pctPromo), 50);
  assert.equal(isPromotionBudgetDepleted(pctPromo), false);
  assert.equal(isPromotionDepleted(pctPromo), false);

  const vendorPromo = mapDtoToDiscountCode({
    ...makePromo({ scope: 'VENDOR', vendorId: 'ven-1', usedCount: 3 }),
    scope: 'VENDOR',
    sponsorType: 'VENDOR',
    totalBudget: 1000000,
    spentBudget: 150000,
  });
  const uncappedActivePlatform = mapDtoToDiscountCode({
    ...makePromo({ id: 'p-uncapped', usedCount: 2 }),
    scope: 'PLATFORM',
    sponsorType: 'PLATFORM',
    totalBudget: null,
    spentBudget: 40000,
  });

  const summary = computeVoucherBudgetSummary([fixedPromo, pctPromo, vendorPromo, uncappedActivePlatform]);
  assert.equal(summary.totalCount, 4);
  assert.equal(summary.platformSpentBudget, 450000);
  assert.equal(summary.cappedPlatformSpentBudget, 410000);
  assert.equal(summary.platformAllocatedBudget, 700000);
  assert.equal(summary.platformRemainingBudget, 290000);
  assert.equal(summary.platformBudgetUtilizationPercent, 59);
  assert.equal(summary.cappedPlatformCount, 2);
  assert.equal(summary.uncappedActivePlatformCount, 1);

  const fourUncappedPlusOneCapped = computeVoucherBudgetSummary([
    mapDtoToDiscountCode({ ...makePromo({ id: 'u1', usedCount: 12 }), scope: 'PLATFORM', sponsorType: 'PLATFORM', totalBudget: null, spentBudget: 995000 }),
    mapDtoToDiscountCode({ ...makePromo({ id: 'u2', usedCount: 5 }), scope: 'PLATFORM', sponsorType: 'PLATFORM', totalBudget: null, spentBudget: 250000 }),
    mapDtoToDiscountCode({ ...makePromo({ id: 'u3', usedCount: 0 }), scope: 'PLATFORM', sponsorType: 'PLATFORM', totalBudget: null, spentBudget: 0 }),
    mapDtoToDiscountCode({ ...makePromo({ id: 'u4', usedCount: 0 }), scope: 'PLATFORM', sponsorType: 'PLATFORM', totalBudget: null, spentBudget: 0 }),
    mapDtoToDiscountCode({ ...makePromo({ id: 'c1', usedCount: 0 }), scope: 'PLATFORM', sponsorType: 'PLATFORM', totalBudget: 5000000, spentBudget: 0 }),
  ]);
  assert.equal(fourUncappedPlusOneCapped.platformSpentBudget, 1245000);
  assert.equal(fourUncappedPlusOneCapped.cappedPlatformSpentBudget, 0);
  assert.equal(fourUncappedPlusOneCapped.platformAllocatedBudget, 5000000);
  assert.equal(fourUncappedPlusOneCapped.platformRemainingBudget, 5000000);
  assert.equal(fourUncappedPlusOneCapped.platformBudgetUtilizationPercent, 0);
  assert.equal(fourUncappedPlusOneCapped.uncappedActivePlatformCount, 4);

  assert.equal(validatePromotionForm(makeForm({ totalBudget: '500' }), '2026-12-01').valid, false);
  assert.equal(validatePromotionForm(makeForm({
    discountType: 'FIXED', discountValue: 50000, minOrderAmount: '100000', totalBudget: '40000',
  }), '2026-12-01').valid, false);
  assert.equal(validatePromotionForm(makeForm({
    discountType: 'PERCENTAGE', discountValue: 20, maxDiscountAmount: '100000', totalBudget: '90000',
  }), '2026-12-01').valid, false);
  assert.equal(validatePromotionForm(makeForm({ totalBudget: '150000' }), '2026-12-01', 200000).valid, false);
  assert.equal(validatePromotionForm(makeForm({ totalBudget: '500000' }), '2026-12-01', 200000).valid, true);

  const cappedExposure = estimateVoucherMaxExposure(makeForm({
    discountType: 'FIXED', discountValue: 50000, maxUses: 100, totalBudget: '2000000',
  }));
  assert.equal(cappedExposure.hardBudgetCap, 2000000);
  assert.equal(cappedExposure.estimatedMaxExposure, 2000000);
  assert.equal(cappedExposure.isUnbounded, false);

  const unboundedExposure = estimateVoucherMaxExposure(makeForm({
    discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: '', maxUses: null, totalBudget: '',
  }));
  assert.equal(unboundedExposure.estimatedMaxExposure, null);
  assert.equal(unboundedExposure.isUnbounded, true);
});
