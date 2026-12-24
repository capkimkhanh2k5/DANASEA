import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError, AxiosHeaders } from 'axios';
import {
  buildDefaultFlashSaleForm,
  buildEmptyGlobalPolicyForm,
  buildEmptyPolicyForm,
  buildFormFromDetail,
  countActionableMissingPolicyCampaigns,
  evaluateDraftSubmissionGate,
  filterFlashSaleItems,
  formatPackageLabel,
  formatPriceWithUnit,
  getCampaignDisplayCode,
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
  isoToVnDateTimeLocal,
  parseGlobalRatioPercent,
  toGlobalRatioPayload,
  validateFlashSaleForm,
  validateGlobalSubsidyPolicyForm,
  validatePolicyForm,
  vnDateTimeLocalToIso,
  type FlashSaleDisplayItem,
} from '../flashSalesModel.ts';
import {
  getAdminFlashSaleError,
  translateFlashSaleIssueCode,
} from '../../../../services/adminFlashSaleService.ts';
import type { AdminFlashSaleDetail, FlashSaleEligibleOption } from '../../../../types/adminFlashSale.ts';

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
    assert.equal(emptyPolicy.unitCost, '');
    assert.equal(emptyPolicy.minimumMargin, '');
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
  });

  test('detects preview fingerprint changes and rejects blank subsidy', () => {
    const f1 = getPreviewFingerprint('srv-1', 'opt-1', '20000');
    const f2 = getPreviewFingerprint('srv-1', 'opt-1', '25000');
    assert.notEqual(f1, f2);
    assert.equal(getPreviewFingerprint('srv-1', 'opt-1', ''), null);
    assert.equal(getPreviewFingerprint('srv-1', 'opt-1', '0'), null);
  });

  test('validates vendor policy fields explicitly without hidden defaults', () => {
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
  });

  test('parses, formats as decimal fraction, and validates global subsidy policy config', () => {
    const emptyGlobal = buildEmptyGlobalPolicyForm();
    assert.equal(emptyGlobal.maxRatioPercent, '');
    assert.equal(validateGlobalSubsidyPolicyForm(emptyGlobal).valid, false);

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
});
