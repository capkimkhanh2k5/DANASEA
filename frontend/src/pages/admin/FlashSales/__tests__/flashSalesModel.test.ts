import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders } from 'axios';
import {
  buildBulkFlashSalePayloads,
  buildDefaultFlashSaleForm,
  buildEmptyGlobalPolicyForm,
  buildEmptyPolicyForm,
  buildFormFromDetail,
  computeOptionUnitSubsidy,
  countActionableMissingPolicyCampaigns,
  enrichEligibleOptions,
  evaluateBulkOptionCreateStatus,
  evaluateDraftSubmissionGate,
  filterCampaignDetails,
  filterEligibleOptionsByScope,
  filterFlashSaleItems,
  formatPackageLabel,
  formatPriceWithUnit,
  getCampaignDisplayCode,
  getCampaignScopeLabel,
  getEnabledTimeWindowStatus,
  getFinancialUnavailableReason,
  getLifecycleCapabilities,
  getOptionDisplayCode,
  getOptionTypeLabel,
  getPreviewFingerprint,
  getPricingUnitText,
  getSafeRemainingBudget,
  getSafeRemainingQuota,
  getServiceDisplayCode,
  getTimeWindowMeta,
  groupEligibleOptionsByService,
  hasEnabledTimeOverlap,
  isoToVnDateTimeLocal,
  parseGlobalRatioPercent,
  suggestCampaignName,
  toGlobalRatioPayload,
  validateCampaignName,
  validateFlashSaleForm,
  validateGlobalSubsidyPolicyForm,
  validatePolicyForm, platformRatePercent, draftTerms, sumUsage,
  vnDateTimeLocalToIso,
  type BulkOptionPreviewResult,
  type FlashSaleDisplayItem,
} from '../flashSalesModel.ts';
import {
  getAdminFlashSaleError,
  translateFlashSaleIssueCode,
} from '../../../../services/adminFlashSaleService.ts';
import type {
  AdminFlashSaleCampaignDetail,
  AdminFlashSaleDetail,
  FlashSaleEligibleOption,
  FlashSalePreviewResponse,
} from '../../../../types/adminFlashSale.ts';

function makeDetail(
  overrides: Partial<AdminFlashSaleDetail['flashSale']> = {},
  policyIssue: string | null = null
): AdminFlashSaleDetail {
  return {
    flashSale: {
      id: overrides.id ?? '33333333-3333-3333-3333-333333333302',
      serviceId: overrides.serviceId ?? '22222222-2222-2222-2222-222222222201',
      optionId: overrides.optionId ?? '44444444-4444-4444-4444-444444444401',
      status: overrides.status ?? 'DRAFT',
      unitSubsidy: overrides.unitSubsidy ?? 25000,
      startsAt: overrides.startsAt ?? '2026-12-01T01:00:00Z',
      endsAt: overrides.endsAt ?? '2026-12-10T10:00:00Z',
      quota: overrides.quota ?? 20,
      budget: overrides.budget ?? 500000,
      originalUnitPrice: overrides.originalUnitPrice ?? 650000,
      policyId: overrides.policyId ?? null,
      createdBy: overrides.createdBy ?? '11111111-1111-1111-1111-111111111101',
    },
    financialPreview: null,
    usage: {
      quantity: 3,
      budget: 75000,
      reservedQuantity: 1,
      consumedQuantity: 2,
      releasedQuantity: 0,
      reservedBudget: 25000,
      consumedBudget: 50000,
      releasedBudget: 0,
    },
    policyIssue,
  };
}

describe('flashSalesModel — standardized #FS/#SRV/#OPT codes, package taxonomy & time windows', () => {
  test('formats #FS-, #SRV-, #OPT- consistently for seed UUIDs, real UUIDs, and backend suffix codes', () => {
    assert.equal(getServiceDisplayCode('22222222-2222-2222-2222-222222222201'), '#SRV-22222201');
    assert.equal(
      getServiceDisplayCode('088d874c-b411-4ca5-942c-7bf384b2d801'),
      '#SRV-088D874C'
    );
    assert.equal(
      getCampaignDisplayCode({ id: '33333333-3333-3333-3333-333333333302' }),
      '#FS-33333302'
    );
    assert.equal(
      getCampaignDisplayCode({ id: 'uuid-1', flashSaleCode: 'FS-AB12CD34-2' }),
      '#FS-AB12CD34-2'
    );
    assert.equal(
      getOptionDisplayCode('8c9b3d13-f73c-4f88-b4fc-9b5f3d160112'),
      '#OPT-8C9B3D13'
    );
    assert.equal(
      getServiceDisplayCode('uuid-2', '#SRV-088D874C-3'),
      '#SRV-088D874C-3'
    );
  });

  test('separates optionType (SHARED/PRIVATE) cleanly from pricingUnit (PER_PERSON/PER_PACKAGE) without inference', () => {
    assert.equal(getOptionTypeLabel('SHARED'), 'Gói ghép (SHARED)');
    assert.equal(getOptionTypeLabel('PRIVATE'), 'Gói riêng (PRIVATE)');
    assert.equal(getOptionTypeLabel(null), null);
    assert.equal(getPricingUnitText('PER_PERSON'), 'Giá theo khách');
    assert.equal(getPricingUnitText('PER_PACKAGE'), 'Giá theo gói');

    assert.equal(formatPackageLabel({ optionType: null, optionName: null, pricingUnit: 'PER_PERSON' }), 'Gói theo khách');
    assert.equal(formatPackageLabel({ optionType: null, optionName: null, pricingUnit: 'PER_PACKAGE' }), 'Gói trọn bộ');
    assert.equal(formatPackageLabel({ optionType: null, optionName: null, pricingUnit: null }), 'Gói dịch vụ');
    assert.equal(formatPackageLabel({ optionType: null, optionName: 'Bay đôi', pricingUnit: 'PER_PACKAGE' }), 'Bay đôi · Gói trọn bộ');
    assert.equal(formatPackageLabel({ optionType: 'SHARED', optionName: null, pricingUnit: 'PER_PERSON' }), 'Gói ghép (SHARED)');
    assert.equal(
      formatPackageLabel({ optionType: 'PRIVATE', optionName: 'Gói VIP 2 người', pricingUnit: 'PER_PACKAGE' }),
      'Gói VIP 2 người · Gói riêng (PRIVATE)'
    );
    assert.equal(formatPriceWithUnit(650000, 'PER_PACKAGE'), '650.000 đ/gói');
    assert.equal(formatPriceWithUnit(450000, 'PER_PERSON'), '450.000 đ/khách');
    assert.equal(formatPriceWithUnit(300000, ''), '300.000 đ');
  });

  test('gates lifecycle buttons strictly by campaign status', () => {
    assert.deepEqual(getLifecycleCapabilities('DRAFT'), {
      canEdit: true,
      canDelete: true,
      canActivate: true,
      canCancel: true,
    });
    assert.deepEqual(getLifecycleCapabilities('ENABLED'), {
      canEdit: false,
      canDelete: false,
      canActivate: false,
      canCancel: true,
    });
    assert.deepEqual(getLifecycleCapabilities('CANCELLED'), {
      canEdit: false,
      canDelete: false,
      canActivate: false,
      canCancel: false,
    });
  });

  test('distinguishes ENABLED time windows cleanly and ignores non-ENABLED rows', () => {
    const enabled = makeDetail({
      status: 'ENABLED',
      startsAt: '2026-12-01T10:00:00Z',
      endsAt: '2026-12-05T10:00:00Z',
    });
    assert.equal(getEnabledTimeWindowStatus(enabled, Date.parse('2026-11-30T10:00:00Z')), 'UPCOMING');
    assert.equal(getEnabledTimeWindowStatus(enabled, Date.parse('2026-12-02T10:00:00Z')), 'LIVE');
    assert.equal(getEnabledTimeWindowStatus(enabled, Date.parse('2026-12-05T10:00:00Z')), 'ENDED');
    assert.equal(getTimeWindowMeta('UPCOMING')?.label, 'Sắp diễn ra');

    const draft = makeDetail({ status: 'DRAFT' });
    assert.equal(getEnabledTimeWindowStatus(draft, Date.parse('2026-12-02T10:00:00Z')), null);
  });

  test('excludes CANCELLED and non-policy errors from missing-policy banner count', () => {
    const list: AdminFlashSaleDetail[] = [
      makeDetail({ id: 'a1', status: 'DRAFT' }, 'COMMISSION_POLICY_MISSING'),
      makeDetail({ id: 'a2', status: 'ENABLED' }, 'COMMISSION_POLICY_MISSING'),
      makeDetail({ id: 'a3', status: 'CANCELLED' }, 'COMMISSION_POLICY_MISSING'),
      makeDetail({ id: 'a4', status: 'DRAFT' }, 'SUBSIDY_EXCEEDS_POLICY'),
    ];
    assert.equal(countActionableMissingPolicyCampaigns(list), 2);
  });

  test('computes remaining quota & budget without going negative', () => {
    const d = makeDetail({ quota: 20, budget: 500000 });
    assert.equal(getSafeRemainingQuota(d), 17);
    assert.equal(getSafeRemainingBudget(d), 425000);

    const depleted = makeDetail({ quota: 2, budget: 50000 });
    assert.equal(getSafeRemainingQuota(depleted), 0);
    assert.equal(getSafeRemainingBudget(depleted), 0);
  });

  test('filters by status tab and search across service name, vendor, #SRV-', () => {
    const items: FlashSaleDisplayItem[] = [
      {
        detail: makeDetail({
          id: '33333333-3333-3333-3333-333333333301',
          serviceId: '22222222-2222-2222-2222-222222222201',
          optionId: '44444444-4444-4444-4444-444444444401',
          status: 'ENABLED',
        }),
        serviceName: 'Chèo SUP Bình Minh Mỹ Khê',
        campaignCode: '#FS-33333301',
        serviceCode: '#SRV-22222201',
        optionCode: '#OPT-44444401',
        optionType: 'SHARED',
        optionName: 'Gói ghép sáng',
        pricingUnit: 'PER_PERSON',
        vendorId: 'ven-1',
        vendorName: 'Danabeach Club',
        referencePrice: 450000,
      },
      {
        detail: makeDetail({
          id: '33333333-3333-3333-3333-333333333302',
          serviceId: '22222222-2222-2222-2222-222222222202',
          optionId: '44444444-4444-4444-4444-444444444402',
          status: 'DRAFT',
        }),
        serviceName: 'Lặn Ngắm San Hô Sơn Trà',
        campaignCode: '#FS-33333302',
        serviceCode: '#SRV-22222202',
        optionCode: '#OPT-44444402',
        optionType: null,
        optionName: null,
        pricingUnit: 'PER_PACKAGE',
        vendorId: 'ven-2',
        vendorName: 'Blue Sea Dive',
        referencePrice: 800000,
      },
    ];

    assert.equal(filterFlashSaleItems(items, '', 'all').length, 2);
    assert.equal(filterFlashSaleItems(items, '', 'ENABLED').length, 1);
    assert.equal(filterFlashSaleItems(items, '#SRV-22222202', 'all').length, 1);
    assert.equal(filterFlashSaleItems(items, '#FS-33333301', 'all').length, 1);
    assert.equal(filterFlashSaleItems(items, '#OPT-44444402', 'all').length, 1);
    assert.equal(filterFlashSaleItems(items, 'danabeach', 'all').length, 1);
    assert.equal(filterFlashSaleItems(items, 'sơn trà', 'DRAFT').length, 1);
  });
});

describe('flashSalesModel — form grouping, validation & no invented defaults', () => {
  test('groups eligible options by serviceId for two-step service/package selection', () => {
    const options: FlashSaleEligibleOption[] = [
      {
        serviceId: 's1',
        optionId: 'o1',
        vendorId: 'v1',
        price: 500,
        pricingUnit: 'PER_PERSON',
        name: 'Mô tô nước – Danabeach',
        eligible: true,
      },
      {
        serviceId: 's1',
        optionId: 'o2',
        vendorId: 'v1',
        price: 650000,
        pricingUnit: 'PER_PACKAGE',
        name: 'Mô tô nước – Danabeach',
        eligible: true,
      },
    ];
    const groups = groupEligibleOptionsByService(options, new Map([['v1', 'Danabeach Club']]));
    assert.equal(groups.length, 1);
    assert.equal(groups[0].options.length, 2);
    assert.equal(groups[0].vendorName, 'Danabeach Club');
  });

  test('starts create forms without fabricated financial numbers or default policy ratios', () => {
    const createForm = buildDefaultFlashSaleForm();
    assert.equal(createForm.unitSubsidy, '');
    assert.equal(createForm.quota, '');
    assert.equal(createForm.budget, '');

    const emptyPolicy = buildEmptyPolicyForm('ven-1', null);
    assert.equal(emptyPolicy.ratePercent, '');
    assert.equal(emptyPolicy.maxRatioPercent, '');
    assert.equal(emptyPolicy.unitCost, '0');
    assert.equal(emptyPolicy.minimumMargin, '0');
    assert.equal(emptyPolicy.provenance, '');
  });

  test('converts UTC ISO <-> VN datetime-local cleanly (+07:00)', () => {
    const vnLocal = isoToVnDateTimeLocal('2026-12-01T01:30:00Z');
    assert.equal(vnLocal, '2026-12-01T08:30');
    assert.equal(vnDateTimeLocalToIso(vnLocal), '2026-12-01T08:30:00+07:00');
  });

  test('validates Flash Sale terms strictly against backend constraints', () => {
    const now = new Date('2026-11-29T10:00:00Z').getTime();
    const detail = makeDetail();
    const validForm = buildFormFromDetail(detail);
    const ok = validateFlashSaleForm(validForm, now);
    assert.equal(ok.valid, true);
    assert.ok(ok.payload);

    assert.equal(validateFlashSaleForm({ ...validForm, endsAtLocal: '2026-11-29T16:00' }, now).valid, false);
    assert.equal(validateFlashSaleForm({ ...validForm, startsAtLocal: '2026-12-12T10:00' }, now).valid, false);
    assert.equal(validateFlashSaleForm({ ...validForm, quota: '1.5' }, now).valid, false);
    assert.equal(validateFlashSaleForm({ ...validForm, unitSubsidy: '1000.123' }, now).valid, false);
    assert.equal(validateFlashSaleForm({ ...validForm, unitSubsidy: '10000.5' }, now).valid, false);
    assert.equal(validateFlashSaleForm({ ...validForm, budget: '500000.25' }, now).valid, false);
  });

  test('detects preview fingerprint changes and rejects blank subsidy', () => {
    const f1 = getPreviewFingerprint('srv-1', 'opt-1', '20000');
    const f2 = getPreviewFingerprint('srv-1', 'opt-1', '25000');
    assert.notEqual(f1, f2);
    assert.equal(getPreviewFingerprint('srv-1', 'opt-1', ''), null);
    assert.equal(getPreviewFingerprint('srv-1', 'opt-1', '0'), null);
  });

  test('validates vendor policy fields without requiring manual reference rate or advanced fields', () => {
    assert.equal(validatePolicyForm(buildEmptyPolicyForm('ven-1', '11.5')).valid, false);

    const res = validatePolicyForm({
      vendorId: 'ven-1',
      ratePercent: '11.5',
      maxRatioPercent: '80',
      unitCost: '0',
      minimumMargin: '5000',
      provenance: 'Thỏa thuận Q4/2026',
    });
    assert.equal(res.valid, true);
    assert.equal(res.payload?.rate, 0.115);
    assert.equal(res.payload?.maximumRatio, 0.8);

    const withoutOptional = validatePolicyForm({
      vendorId: 'ven-1',
      ratePercent: '0',
      maxRatioPercent: '75',
      unitCost: '',
      minimumMargin: '',
      provenance: 'Thỏa thuận đối tác mới',
    });
    assert.equal(withoutOptional.valid, true);
    assert.equal(withoutOptional.payload?.rate, 0);
    assert.equal(withoutOptional.payload?.maximumRatio, 0.75);
    assert.equal(withoutOptional.payload?.unitCost, 0);
    assert.equal(withoutOptional.payload?.minimumMargin, 0);

    assert.equal(
      validatePolicyForm({
        vendorId: 'ven-1',
        ratePercent: '',
        maxRatioPercent: '75',
        unitCost: '',
        minimumMargin: '',
        provenance: '',
      }).valid,
      false
    );
  });

  test('parses, formats as decimal fraction, and validates global subsidy policy config', () => {
    const emptyGlobal = buildEmptyGlobalPolicyForm();
    assert.equal(emptyGlobal.maxRatioPercent, '');
    assert.equal(emptyGlobal.unitCost, '0');
    assert.equal(emptyGlobal.minimumMargin, '0');
    assert.equal(validateGlobalSubsidyPolicyForm(emptyGlobal).valid, false);

    const globalDefaultAdvanced = validateGlobalSubsidyPolicyForm({
      maxRatioPercent: '80',
      unitCost: '',
      minimumMargin: '',
    });
    assert.equal(globalDefaultAdvanced.valid, true);
    assert.deepEqual(globalDefaultAdvanced.payload, {
      maxSubsidyRatio: '0.8000',
      unitCost: '0',
      minimumMargin: '0',
    });

    // parseGlobalRatioPercent handles decimal fraction [0, 1] and percent (1, 100]
    assert.equal(parseGlobalRatioPercent('0.80'), '80');
    assert.equal(parseGlobalRatioPercent('0.29'), '29');
    assert.equal(parseGlobalRatioPercent('1'), '100');
    assert.equal(parseGlobalRatioPercent('75'), '75');
    assert.equal(parseGlobalRatioPercent(''), '');
    assert.equal(parseGlobalRatioPercent('-5'), '');

    // toGlobalRatioPayload always sends decimal fraction so "1%" does not turn into 100% ("1")
    assert.equal(toGlobalRatioPayload('1'), '0.0100');
    assert.equal(toGlobalRatioPayload('80'), '0.8000');
    assert.equal(toGlobalRatioPayload('100'), '1.0000');

    const validGlobal = validateGlobalSubsidyPolicyForm({
      maxRatioPercent: '1',
      unitCost: '5000',
      minimumMargin: '10000',
    });
    assert.equal(validGlobal.valid, true);
    assert.deepEqual(validGlobal.payload, {
      maxSubsidyRatio: '0.0100',
      unitCost: '5000',
      minimumMargin: '10000',
    });

    assert.equal(
      validateGlobalSubsidyPolicyForm({
        maxRatioPercent: '101',
        unitCost: '0',
        minimumMargin: '0',
      }).valid,
      false
    );
    assert.equal(
      validateGlobalSubsidyPolicyForm({
        maxRatioPercent: '80',
        unitCost: '100.123',
        minimumMargin: '0',
      }).valid,
      false
    );
  });
});

describe('adminFlashSaleService — plain Vietnamese errors without code leak', () => {
  test('maps policy issues and error codes clearly without raw enum leaks', () => {
    const msg = translateFlashSaleIssueCode('COMMISSION_POLICY_MISSING');
    assert.equal(msg, 'Chưa thiết lập đầy đủ chính sách trợ giá.');
    assert.equal(translateFlashSaleIssueCode(null), null);

    const err422 = new AxiosError('Unprocessable', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 422,
      statusText: 'Unprocessable Entity',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { code: 'SUBSIDY_EXCEEDS_POLICY', message: 'SUBSIDY_EXCEEDS_POLICY' },
    });
    const mapped = getAdminFlashSaleError(err422);
    assert.equal(mapped.code, 'SUBSIDY_EXCEEDS_POLICY');
    assert.equal(mapped.outcomeUnknown, false);
    assert.ok(mapped.message.includes('vượt giới hạn tối đa'));

    const timeoutErr = new AxiosError('Network Error', 'ERR_NETWORK');
    const mutationErr = getAdminFlashSaleError(timeoutErr, 'Lỗi', true);
    assert.equal(mutationErr.outcomeUnknown, true);
  });

  test('allows saving/editing DRAFT when COMMISSION_POLICY_MISSING while enforcing future endsAt & blocking subsidy violations', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const expiredDraft = buildFormFromDetail(
      makeDetail({
        startsAt: '2026-11-20T01:00:00Z',
        endsAt: '2026-11-25T16:59:00Z',
      })
    );
    const fp = getPreviewFingerprint(expiredDraft.serviceId, expiredDraft.optionId, expiredDraft.unitSubsidy);

    // 1. Expired endsAt is always blocked even when preview only reports COMMISSION_POLICY_MISSING
    const blockedExpired = evaluateDraftSubmissionGate({
      form: expiredDraft,
      previewLoading: false,
      desiredFingerprint: fp,
      settledFingerprint: fp,
      previewResponse: null,
      previewErrorCode: 'COMMISSION_POLICY_MISSING',
      nowMs: now,
    });
    assert.equal(blockedExpired.canSubmit, false);
    assert.ok(blockedExpired.reason?.includes('quá khứ'));

    // 2. Updating endsAt into the future allows DRAFT save despite COMMISSION_POLICY_MISSING
    const extendedDraft = { ...expiredDraft, endsAtLocal: '2026-12-05T17:00' };
    const allowedMissingPolicy = evaluateDraftSubmissionGate({
      form: extendedDraft,
      previewLoading: false,
      desiredFingerprint: fp,
      settledFingerprint: fp,
      previewResponse: null,
      previewErrorCode: 'COMMISSION_POLICY_MISSING',
      nowMs: now,
    });
    assert.equal(allowedMissingPolicy.canSubmit, true);
    assert.equal(allowedMissingPolicy.requiresPolicyToActivate, true);

    // 3. Stale or in-flight preview waits cleanly before allowing save
    const blockedStale = evaluateDraftSubmissionGate({
      form: extendedDraft,
      previewLoading: true,
      desiredFingerprint: fp,
      settledFingerprint: null,
      previewResponse: null,
      previewErrorCode: null,
      nowMs: now,
    });
    assert.equal(blockedStale.canSubmit, false);

    // 4. Policy rule violations (SUBSIDY_EXCEEDS_POLICY / FLASH_SALE_INELIGIBLE_OPTION) remain blocked
    const blockedPolicyRule = evaluateDraftSubmissionGate({
      form: extendedDraft,
      previewLoading: false,
      desiredFingerprint: fp,
      settledFingerprint: fp,
      previewResponse: null,
      previewErrorCode: 'SUBSIDY_EXCEEDS_POLICY',
      nowMs: now,
    });
    assert.equal(blockedPolicyRule.canSubmit, false);

    assert.ok(getFinancialUnavailableReason('COMMISSION_POLICY_MISSING').includes('chính sách trợ giá'));
  });

  test('enriches eligible options and filters cleanly across SPECIFIC, CATEGORY, and VENDOR scopes', () => {
    const rawOptions: FlashSaleEligibleOption[] = [
      {
        serviceId: 'srv-1',
        optionId: 'opt-1',
        vendorId: 'ven-1',
        price: 500000,
        pricingUnit: 'PER_PACKAGE',
        name: 'Dù lượn Sơn Trà',
        eligible: true,
        optionType: 'PRIVATE',
        optionName: 'Gói tiêu chuẩn',
      },
      {
        serviceId: 'srv-2',
        optionId: 'opt-2',
        vendorId: 'ven-2',
        price: 1200000,
        pricingUnit: 'PER_PERSON',
        name: 'Lặn biển Cù Lao Chàm',
        eligible: true,
        optionType: 'SHARED',
        optionName: 'Tour nửa ngày',
      },
    ];
    const serviceInfoMap = new Map([
      ['srv-1', { name: 'Dù lượn Sơn Trà', vendorId: 'ven-1', categoryId: 'cat-air' }],
      ['srv-2', { name: 'Lặn biển Cù Lao Chàm', vendorId: 'ven-2', categoryId: 'cat-sea' }],
    ]);
    const vendorMap = new Map([
      ['ven-1', 'Sơn Trà Adventure'],
      ['ven-2', 'Đà NẵngSea'],
    ]);
    const categoryMap = new Map([
      ['cat-air', 'Trải nghiệm bay'],
      ['cat-sea', 'Tour biển đảo'],
    ]);

    const enriched = enrichEligibleOptions(rawOptions, serviceInfoMap, vendorMap, categoryMap);
    assert.equal(enriched.length, 2);
    assert.equal(enriched[0].vendorName, 'Sơn Trà Adventure');
    assert.equal(enriched[0].categoryId, 'cat-air');
    assert.equal(enriched[0].categoryName, 'Trải nghiệm bay');

    const bySpecific = filterEligibleOptionsByScope(enriched, {
      scopeMode: 'SPECIFIC',
      categoryId: '',
      vendorId: '',
      query: 'sơn trà',
    });
    assert.equal(bySpecific.length, 1);
    assert.equal(bySpecific[0].optionId, 'opt-1');

    const byCategoryEmpty = filterEligibleOptionsByScope(enriched, {
      scopeMode: 'CATEGORY',
      categoryId: '',
      vendorId: '',
      query: '',
    });
    assert.equal(byCategoryEmpty.length, 0);

    const byCategory = filterEligibleOptionsByScope(enriched, {
      scopeMode: 'CATEGORY',
      categoryId: 'cat-sea',
      vendorId: '',
      query: '',
    });
    assert.equal(byCategory.length, 1);
    assert.equal(byCategory[0].optionId, 'opt-2');

    const byVendor = filterEligibleOptionsByScope(enriched, {
      scopeMode: 'VENDOR',
      categoryId: '',
      vendorId: 'ven-1',
      query: '',
    });
    assert.equal(byVendor.length, 1);
    assert.equal(byVendor[0].optionId, 'opt-1');
  });

  test('computes unit subsidy, detects enabled time overlap, evaluates statuses, and builds bulk payloads', () => {
    assert.equal(computeOptionUnitSubsidy(500000, 'FIXED', '100000'), 100000);
    assert.equal(computeOptionUnitSubsidy(500000, 'FIXED', '500000'), null);
    assert.equal(computeOptionUnitSubsidy(500000, 'PERCENT', '10'), 50000);
    assert.equal(computeOptionUnitSubsidy(500000, 'PERCENT', '100'), null);
    assert.equal(computeOptionUnitSubsidy(500000, 'PERCENT', '0'), null);

    const enabledCampaign = makeDetail({
      id: 'fs-enabled',
      optionId: 'opt-overlap',
      status: 'ENABLED',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-05T00:00:00Z',
    });
    const draftCampaign = makeDetail({
      id: 'fs-draft',
      optionId: 'opt-draft-only',
      status: 'DRAFT',
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-05T00:00:00Z',
    });

    assert.equal(
      hasEnabledTimeOverlap('opt-overlap', '2026-12-04T12:00:00Z', '2026-12-06T00:00:00Z', [enabledCampaign]),
      true
    );
    assert.equal(
      hasEnabledTimeOverlap('opt-overlap', '2026-12-05T00:00:00Z', '2026-12-06T00:00:00Z', [enabledCampaign]),
      false
    );
    assert.equal(
      hasEnabledTimeOverlap('opt-draft-only', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z', [draftCampaign]),
      false
    );

    const enriched = enrichEligibleOptions(
      [
        {
          serviceId: 'srv-1',
          optionId: 'opt-1',
          vendorId: 'ven-1',
          price: 500000,
          pricingUnit: 'PER_PACKAGE',
          name: 'Dù lượn Sơn Trà',
          eligible: true,
        },
        {
          serviceId: 'srv-2',
          optionId: 'opt-2',
          vendorId: 'ven-2',
          price: 1000000,
          pricingUnit: 'PER_PERSON',
          name: 'Lặn biển',
          eligible: true,
        },
      ],
      new Map([
        ['srv-1', { name: 'Dù lượn Sơn Trà', vendorId: 'ven-1', categoryId: 'cat-1' }],
        ['srv-2', { name: 'Lặn biển', vendorId: 'ven-2', categoryId: 'cat-1' }],
      ]),
      new Map([
        ['ven-1', 'V1'],
        ['ven-2', 'V2'],
      ]),
      new Map([['cat-1', 'Tour']])
    );

    const validResponse: FlashSalePreviewResponse = {
      option: enriched[0],
      estimatedPlatformCost: 0,
      minimumRetainedMargin: 0,
      eligible: true,
      policyProvenance: 'V1',
      warnings: [],
      financial: {
        originalUnitPrice: 500000,
        quantity: 1,
        originalAmount: 500000,
        policyId: 'pol-1',
        policyVersion: 1,
        commissionRate: 0.15,
        commissionAmount: 75000,
        unitSubsidy: 50000,
        subsidyAmount: 50000,
        customerPayable: 450000,
        vendorReceivable: 425000,
        platformContribution: 50000,
        maximumUnitSubsidy: 60000,
      },
    };

    const okPreview: BulkOptionPreviewResult = {
      optionKey: enriched[0].optionKey,
      unitSubsidy: 50000,
      budget: 500000,
      response: validResponse,
      hasTimeOverlap: false,
    };
    const missingPolicyPreview: BulkOptionPreviewResult = {
      optionKey: enriched[1].optionKey,
      unitSubsidy: 100000,
      budget: 1000000,
      response: null,
      errorCode: 'COMMISSION_POLICY_MISSING',
      hasTimeOverlap: false,
    };
    const overlapPreview: BulkOptionPreviewResult = {
      ...okPreview,
      hasTimeOverlap: true,
    };

    assert.equal(evaluateBulkOptionCreateStatus(okPreview).canCreate, true);
    assert.equal(evaluateBulkOptionCreateStatus(okPreview).tone, 'teal');
    assert.equal(evaluateBulkOptionCreateStatus(missingPolicyPreview).canCreate, true);
    assert.equal(evaluateBulkOptionCreateStatus(missingPolicyPreview).tone, 'amber');
    assert.equal(evaluateBulkOptionCreateStatus(overlapPreview).canCreate, false);
    assert.equal(evaluateBulkOptionCreateStatus(overlapPreview).tone, 'rose');

    const previewMap = new Map<string, BulkOptionPreviewResult>([
      [enriched[0].optionKey, okPreview],
      [enriched[1].optionKey, missingPolicyPreview],
    ]);

    const bulkValid = buildBulkFlashSalePayloads({
      selectedOptions: enriched,
      previewsByKey: previewMap,
      discountMode: 'PERCENT',
      discountValue: '10',
      quotaRaw: '10',
      startsAtLocal: '2026-12-01T08:00',
      endsAtLocal: '2026-12-05T17:00',
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });
    assert.equal(bulkValid.valid, true);
    assert.equal(bulkValid.items.length, 2);
    assert.equal(bulkValid.items[0].payload.unitSubsidy, 50000);
    assert.equal(bulkValid.items[0].payload.budget, 500000);
    assert.equal(bulkValid.items[1].payload.unitSubsidy, 100000);
    assert.equal(bulkValid.items[1].payload.budget, 1000000);

    const mixed = buildBulkFlashSalePayloads({
      selectedOptions: enriched,
      previewsByKey: new Map([...previewMap, [enriched[0].optionKey, overlapPreview]]),
      discountMode: 'PERCENT', discountValue: '10', quotaRaw: '10',
      startsAtLocal: '2026-12-01T08:00', endsAtLocal: '2026-12-05T17:00',
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });
    assert.equal(mixed.items.length, 1);
    assert.equal(mixed.items[0].option.optionKey, enriched[1].optionKey);

    const singleOverride = buildBulkFlashSalePayloads({
      selectedOptions: [enriched[0]],
      previewsByKey: previewMap,
      discountMode: 'PERCENT',
      discountValue: '10',
      quotaRaw: '10',
      startsAtLocal: '2026-12-01T08:00',
      endsAtLocal: '2026-12-05T17:00',
      singleBudgetOverrideRaw: '700000',
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });
    assert.equal(singleOverride.valid, true);
    assert.equal(singleOverride.items[0].payload.budget, 700000);

    const blockedOverlap = buildBulkFlashSalePayloads({
      selectedOptions: [enriched[0]],
      previewsByKey: new Map([[enriched[0].optionKey, overlapPreview]]),
      discountMode: 'PERCENT',
      discountValue: '10',
      quotaRaw: '10',
      startsAtLocal: '2026-12-01T08:00',
      endsAtLocal: '2026-12-05T17:00',
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });
    assert.equal(blockedOverlap.valid, false);
  });

  test('validates, suggests, labels, and filters 2-tier Flash Sale campaigns cleanly', () => {
    assert.equal(suggestCampaignName('CATEGORY', 'Lặn ngắm san hô', ''), 'Flash Sale Lặn ngắm san hô');
    assert.equal(suggestCampaignName('VENDOR', '', 'Loca Travel'), 'Flash Sale Loca Travel');
    assert.equal(suggestCampaignName('SPECIFIC'), 'Flash Sale Đặc Biệt');

    assert.equal(validateCampaignName('   ').valid, false);
    assert.equal(validateCampaignName('A'.repeat(161)).valid, false);
    assert.equal(validateCampaignName('Flash Sale Lễ 30/4').valid, true);

    const catMap = new Map([['cat-1', 'Thể thao nước']]);
    const venMap = new Map([['ven-1', 'Kajin Vina']]);

    const c1: AdminFlashSaleCampaignDetail = {
      campaign: {
        id: 'camp-1',
        name: 'Siêu Sale Cuối Tuần',
        scopeType: 'CATEGORY',
        scopeTargetId: 'cat-1',
        startsAt: '2026-12-26T02:00:00Z',
        endsAt: '2026-12-29T14:00:00Z',
        createdBy: 'admin-1',
        createdAt: '2026-12-24T00:00:00Z',
      },
      status: 'DRAFT',
      itemCount: 1,
      enabledCount: 0,
      draftCount: 1,
      cancelledCount: 0,
      totalQuota: 10,
      usedQuota: 0,
      totalBudget: 250000,
      consumedBudget: 0,
      items: [makeDetail({ id: 'fs-1', serviceId: 'srv-1', campaignId: 'camp-1', status: 'DRAFT' })],
    };
    const c2: AdminFlashSaleCampaignDetail = {
      ...c1,
      campaign: {
        ...c1.campaign,
        id: 'camp-2',
        name: 'Ưu đãi Đối tác Kajin',
        scopeType: 'VENDOR',
        scopeTargetId: 'ven-1',
      },
      status: 'ENABLED',
      enabledCount: 1,
      draftCount: 0,
      items: [makeDetail({ id: 'fs-2', serviceId: 'srv-2', campaignId: 'camp-2', status: 'ENABLED' })],
    };

    assert.equal(getCampaignScopeLabel(c1.campaign, catMap, venMap), 'Danh mục: Thể thao nước');
    assert.equal(getCampaignScopeLabel(c2.campaign, catMap, venMap), 'Đối tác: Kajin Vina');

    assert.equal(filterCampaignDetails([c1, c2], '', 'all', catMap, venMap).length, 2);
    assert.deepEqual(
      filterCampaignDetails([c1, c2], '', 'ENABLED', catMap, venMap).map(c => c.campaign.id),
      ['camp-2']
    );
    assert.deepEqual(
      filterCampaignDetails([c1, c2], 'Thể thao nước', 'all', catMap, venMap).map(c => c.campaign.id),
      ['camp-1']
    );
  });

  test('validates optional maxPerUser across single and bulk Flash Sale forms', () => {
    const nowMs = Date.parse('2026-12-24T00:00:00Z');
    const validUnlimited = validateFlashSaleForm({
      serviceId: 'srv-1',
      optionId: 'opt-1',
      unitSubsidy: '50000',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      quota: '10',
      maxPerUser: '',
      budget: '500000',
    }, nowMs);
    assert.equal(validUnlimited.valid, true);
    assert.equal(validUnlimited.payload?.maxPerUser, null);

    const validLimited = validateFlashSaleForm({
      serviceId: 'srv-1',
      optionId: 'opt-1',
      unitSubsidy: '50000',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      quota: '10',
      maxPerUser: '2',
      budget: '500000',
    }, nowMs);
    assert.equal(validLimited.valid, true);
    assert.equal(validLimited.payload?.maxPerUser, 2);

    const zeroLimit = validateFlashSaleForm({
      serviceId: 'srv-1',
      optionId: 'opt-1',
      unitSubsidy: '50000',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      quota: '10',
      maxPerUser: '0',
      budget: '500000',
    }, nowMs);
    assert.equal(zeroLimit.valid, false);

    const exceedingQuota = validateFlashSaleForm({
      serviceId: 'srv-1',
      optionId: 'opt-1',
      unitSubsidy: '50000',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      quota: '5',
      maxPerUser: '6',
      budget: '250000',
    }, nowMs);
    assert.equal(exceedingQuota.valid, false);

    const opt = enrichEligibleOptions([
      {
        serviceId: 'srv-1',
        optionId: 'opt-1',
        vendorId: 'ven-1',
        price: 200000,
        pricingUnit: 'PER_PERSON',
        name: 'Tour Lặn Biển',
        eligible: true,
      },
    ], new Map(), new Map(), new Map())[0];
    const previewMap = new Map([
      [
        opt.optionKey,
        {
          optionKey: opt.optionKey,
          unitSubsidy: 50000,
          budget: 250000,
          response: null,
          errorCode: 'COMMISSION_POLICY_MISSING',
          hasTimeOverlap: false,
        },
      ],
    ]);
    const bulkBad = buildBulkFlashSalePayloads({
      selectedOptions: [opt],
      previewsByKey: previewMap,
      discountMode: 'FIXED',
      discountValue: '50000',
      quotaRaw: '5',
      maxPerUserRaw: '8',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      nowMs,
    });
    assert.equal(bulkBad.valid, false);

    const bulkGood = buildBulkFlashSalePayloads({
      selectedOptions: [opt],
      previewsByKey: previewMap,
      discountMode: 'FIXED',
      discountValue: '50000',
      quotaRaw: '5',
      maxPerUserRaw: '2',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      nowMs,
    });
    assert.equal(bulkGood.valid, true);
    assert.equal(bulkGood.items[0]?.payload.maxPerUser, 2);

    const fractionalBulkSubsidy = buildBulkFlashSalePayloads({
      selectedOptions: [opt],
      previewsByKey: previewMap,
      discountMode: 'FIXED',
      discountValue: '10000.5',
      quotaRaw: '5',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      nowMs,
    });
    assert.equal(fractionalBulkSubsidy.valid, false);

    const fractionalBulkBudget = buildBulkFlashSalePayloads({
      selectedOptions: [opt],
      previewsByKey: previewMap,
      discountMode: 'FIXED',
      discountValue: '50000',
      quotaRaw: '5',
      singleBudgetOverrideRaw: '250000.5',
      startsAtLocal: '2026-12-26T09:00',
      endsAtLocal: '2026-12-29T21:00',
      nowMs,
    });
    assert.equal(fractionalBulkBudget.valid, false);
  });
});

test('vendor policy refuses missing configuration and preserves actual zero', () => {
  const form = { ...buildEmptyPolicyForm('ven-1'), maxRatioPercent: '60', provenance: 'Phê duyệt' };
  assert.equal(validatePolicyForm(form).valid, false);
  assert.equal(platformRatePercent(' '), null);
  assert.equal(platformRatePercent('invalid'), null);
  assert.equal(platformRatePercent('0'), '0');
  assert.equal(platformRatePercent('0.075'), '0.075');
  assert.equal(platformRatePercent('1'), '1');
  assert.equal(platformRatePercent('7.5'), '7.5');
  assert.equal(validatePolicyForm({ ...form, ratePercent: '0' }).payload?.rate, 0);
});

test('campaign edit preserves original timestamps and IDs, standalone draft is editable', () => {
  const sale = { ...makeDetail().flashSale, startsAt: '2026-12-01T08:00:12.456Z', campaignId: 'campaign' };
  const input = { ...sale, optionId: 'changed', serviceId: 'changed', startsAt: 'changed', endsAt: 'changed', quota: 22 };
  const result = draftTerms(sale, input);
  assert.deepEqual(result, { ...sale, quota: 22 });
  assert.equal(draftTerms({ ...sale, campaignId: null }, input), input);
});

test('reservation and consumption remain separate and both reduce remaining budget', () => {
  const d = makeDetail({ budget: 500000 });
  const row = { ...d, usage: { ...d.usage, budget: 70000, reservedBudget: 20000, consumedBudget: 50000 } };
  assert.equal(sumUsage([row], 'consumedBudget'), 50000);
  assert.equal(sumUsage([row], 'reservedBudget'), 20000);
  assert.equal(getSafeRemainingBudget(row), 430000);
});
