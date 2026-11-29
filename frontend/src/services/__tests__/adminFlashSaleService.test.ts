import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '../apiClient';
import {
  adminFlashSaleService,
  getAdminFlashSaleError,
} from '../adminFlashSaleService';
import { useAuthStore } from '../../store/useAuthStore';
import type { AdminFlashSaleDetail, FlashSalePolicy, FlashSalePreviewResponse } from '../../types/adminFlashSale';

function makeJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub: 'admin@danasea.vn', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

const SAMPLE_DETAIL: AdminFlashSaleDetail = {
  flashSale: {
    id: '33333333-3333-3333-3333-333333333302',
    serviceId: '22222222-2222-2222-2222-222222222201',
    optionId: '44444444-4444-4444-4444-444444444401',
    status: 'DRAFT',
    unitSubsidy: 50000,
    startsAt: '2026-12-01T01:00:00Z',
    endsAt: '2026-12-10T10:00:00Z',
    quota: 20,
    budget: 1000000,
    originalUnitPrice: 650000,
    policyId: null,
    createdBy: '11111111-1111-1111-1111-111111111101',
  },
  financialPreview: null,
  usage: {
    quantity: 0,
    budget: 0,
    reservedQuantity: 0,
    consumedQuantity: 0,
    releasedQuantity: 0,
    reservedBudget: 0,
    consumedBudget: 0,
    releasedBudget: 0,
  },
  policyIssue: null,
};

describe('adminFlashSaleService — mocked API contract integration', () => {
  let originalAdapter: AxiosAdapter | typeof apiClient.defaults.adapter;
  let capturedRequests: Array<{ method?: string; url?: string; params?: unknown; data?: unknown; auth?: string }> = [];

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
    capturedRequests = [];
    useAuthStore.setState({
      user: {
        id: 'adm-1',
        email: 'admin@danasea.vn',
        fullName: 'Quản trị viên',
        avatarUrl: '',
        role: 'ADMIN',
        isEmailVerified: true,
        isLocked: false,
        phone: '',
        passwordHash: '',
        locale: 'vi',
      },
      accessToken: makeJwt(),
      isAuthenticated: true,
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    useAuthStore.setState({ user: null, accessToken: null, isAuthenticated: false });
  });

  function installMockAdapter(responder: (config: InternalAxiosRequestConfig) => { status?: number; data: unknown }) {
    apiClient.defaults.adapter = async (config) => {
      const parsedBody =
        typeof config.data === 'string' && config.data.length > 0 ? JSON.parse(config.data) : config.data;
      capturedRequests.push({
        method: (config.method || 'get').toUpperCase(),
        url: config.url,
        params: config.params,
        data: parsedBody,
        auth: String(config.headers?.Authorization ?? ''),
      });
      const res = responder(config);
      const status = res.status ?? 200;
      return {
        data: res.data,
        status,
        statusText: String(status),
        headers: {},
        config,
      };
    };
  }

  it('sends List, Detail, and Eligible Services GET requests with ADMIN Bearer token', async () => {
    installMockAdapter((cfg) => {
      if (cfg.url === '/admin/flash-sales') return { data: [SAMPLE_DETAIL] };
      if (cfg.url === `/admin/flash-sales/${SAMPLE_DETAIL.flashSale.id}`) return { data: SAMPLE_DETAIL };
      if (cfg.url === '/admin/flash-sales/eligible-services') {
        return {
          data: [
            {
              serviceId: SAMPLE_DETAIL.flashSale.serviceId,
              optionId: SAMPLE_DETAIL.flashSale.optionId,
              vendorId: 'ven-1',
              price: 650000,
              pricingUnit: 'PER_PACKAGE',
              name: 'Mô tô nước – Danabeach',
              eligible: true,
            },
          ],
        };
      }
      throw new Error(`Unexpected URL: ${cfg.url}`);
    });

    const all = await adminFlashSaleService.listAllFlashSales();
    assert.equal(all.items.length, 1);
    assert.equal(all.isTruncated, false);

    const detail = await adminFlashSaleService.getFlashSaleDetail(SAMPLE_DETAIL.flashSale.id);
    assert.equal(detail.flashSale.id, SAMPLE_DETAIL.flashSale.id);

    const options = await adminFlashSaleService.listAllEligibleServices();
    assert.equal(options.length, 1);
    assert.equal(options[0].price, 650000);

    assert.equal(capturedRequests[0].method, 'GET');
    assert.deepEqual(capturedRequests[0].params, { page: 0, size: 100 });
    assert.ok(capturedRequests[0].auth?.startsWith('Bearer '));
  });

  it('sends Preview POST payload and parses successful 200 financial breakdown', async () => {
    const previewRes: FlashSalePreviewResponse = {
      option: {
        serviceId: SAMPLE_DETAIL.flashSale.serviceId,
        optionId: SAMPLE_DETAIL.flashSale.optionId,
        vendorId: 'ven-1',
        price: 650000,
        pricingUnit: 'PER_PACKAGE',
        name: 'Mô tô nước – Danabeach',
        eligible: true,
      },
      financial: {
        originalUnitPrice: 650000,
        quantity: 1,
        originalAmount: 650000,
        policyId: 'pol-1',
        policyVersion: 1,
        commissionRate: 0.115,
        commissionAmount: 74750,
        unitSubsidy: 50000,
        subsidyAmount: 50000,
        customerPayable: 600000,
        vendorReceivable: 575250,
        platformContribution: 24750,
        maximumUnitSubsidy: 59800,
      },
      estimatedPlatformCost: 0,
      minimumRetainedMargin: 0,
      policyProvenance: 'PLATFORM_CONFIG',
      eligible: true,
      warnings: [],
    };
    installMockAdapter(() => ({ data: previewRes }));

    const result = await adminFlashSaleService.previewFlashSale({
      serviceId: SAMPLE_DETAIL.flashSale.serviceId,
      optionId: SAMPLE_DETAIL.flashSale.optionId,
      unitSubsidy: 50000,
    });
    assert.equal(capturedRequests[0].method, 'POST');
    assert.equal(capturedRequests[0].url, '/admin/flash-sales/preview');
    assert.equal(result.financial.customerPayable, 600000);
    assert.equal(result.financial.platformContribution, 24750);
  });

  it('sends Create, Update, Activate, Cancel, and Delete lifecycle endpoints accurately', async () => {
    const terms = {
      serviceId: SAMPLE_DETAIL.flashSale.serviceId,
      optionId: SAMPLE_DETAIL.flashSale.optionId,
      unitSubsidy: 50000,
      startsAt: '2026-12-01T08:00:00+07:00',
      endsAt: '2026-12-10T17:00:00+07:00',
      quota: 20,
      budget: 1000000,
    };

    installMockAdapter((cfg) => {
      if (cfg.method === 'post' && cfg.url === '/admin/flash-sales') {
        return { status: 201, data: SAMPLE_DETAIL };
      }
      if (cfg.method === 'patch') {
        return {
          data: {
            ...SAMPLE_DETAIL,
            flashSale: { ...SAMPLE_DETAIL.flashSale, quota: 25 },
          },
        };
      }
      if (cfg.method === 'post' && cfg.url?.endsWith('/activate')) {
        return {
          data: {
            ...SAMPLE_DETAIL,
            flashSale: { ...SAMPLE_DETAIL.flashSale, status: 'ENABLED' },
          },
        };
      }
      if (cfg.method === 'post' && cfg.url?.endsWith('/cancel')) {
        return {
          data: {
            ...SAMPLE_DETAIL,
            flashSale: { ...SAMPLE_DETAIL.flashSale, status: 'CANCELLED' },
          },
        };
      }
      if (cfg.method === 'delete') {
        return { status: 204, data: undefined };
      }
      throw new Error(`Unexpected request: ${cfg.method} ${cfg.url}`);
    });

    const created = await adminFlashSaleService.createFlashSale(terms);
    assert.equal(created.flashSale.status, 'DRAFT');

    const updated = await adminFlashSaleService.updateFlashSale(SAMPLE_DETAIL.flashSale.id, {
      ...terms,
      quota: 25,
    });
    assert.equal(updated.flashSale.quota, 25);

    const activated = await adminFlashSaleService.activateFlashSale(SAMPLE_DETAIL.flashSale.id);
    assert.equal(activated.flashSale.status, 'ENABLED');

    const cancelled = await adminFlashSaleService.cancelFlashSale(SAMPLE_DETAIL.flashSale.id);
    assert.equal(cancelled.flashSale.status, 'CANCELLED');

    await adminFlashSaleService.deleteFlashSale(SAMPLE_DETAIL.flashSale.id);

    assert.deepEqual(
      capturedRequests.map((r) => `${r.method} ${r.url}`),
      [
        'POST /admin/flash-sales',
        `PATCH /admin/flash-sales/${SAMPLE_DETAIL.flashSale.id}`,
        `POST /admin/flash-sales/${SAMPLE_DETAIL.flashSale.id}/activate`,
        `POST /admin/flash-sales/${SAMPLE_DETAIL.flashSale.id}/cancel`,
        `DELETE /admin/flash-sales/${SAMPLE_DETAIL.flashSale.id}`,
      ]
    );
  });

  it('sends Commission Policy GET & POST with vendorId and validates response mapping', async () => {
    const vendorId = '77777777-7777-7777-7777-777777777701';
    const policyRecord: FlashSalePolicy = {
      id: 'pol-new-1',
      vendorId,
      version: 1,
      rate: 0.115,
      maximumRatio: 0.8,
      unitCost: 0,
      minimumMargin: 0,
      provenance: 'Thỏa thuận Q4/2026',
    };

    installMockAdapter((cfg) => {
      if (cfg.method === 'get') return { data: [policyRecord] };
      if (cfg.method === 'post') return { data: policyRecord };
      throw new Error(`Unexpected request: ${cfg.method} ${cfg.url}`);
    });

    const list = await adminFlashSaleService.listCommissionPolicies(vendorId);
    assert.equal(list.length, 1);
    assert.deepEqual(capturedRequests[0].params, { vendorId });

    const created = await adminFlashSaleService.createCommissionPolicy({
      vendorId,
      rate: 0.115,
      maximumRatio: 0.8,
      unitCost: 0,
      minimumMargin: 0,
      provenance: 'Thỏa thuận Q4/2026',
    });
    assert.equal(created.vendorId, vendorId);
    assert.equal(created.maximumRatio, 0.8);
  });

  it('preserves conflict error mapping without masking backend validation', () => {
    const conflict = {
      isAxiosError: true,
      response: { status: 409, data: { code: 'FLASH_SALE_CONFLICT', message: 'Duplicate' } },
    };
    const mapped = getAdminFlashSaleError(conflict, 'Fallback', true);
    assert.equal(mapped.code, 'FLASH_SALE_CONFLICT');
    assert.equal(mapped.outcomeUnknown, false);
    assert.ok(mapped.message.includes('xung đột'));
  });
});
