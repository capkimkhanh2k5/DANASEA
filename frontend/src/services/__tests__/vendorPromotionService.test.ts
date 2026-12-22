import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { apiClient } from '../apiClient';
import { vendorPromotionService } from '../vendorPromotionService';

const originalAdapter = apiClient.defaults.adapter;
afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
});

test('DAN-03: vendor edit sends the full discount and reads back its saved value', async () => {
  const payload = {
    discountValue: 9, minOrderAmount: 0, maxDiscountAmount: 25000,
    maxUses: 12, maxUsesPerUser: 2, isActive: false,
    validFrom: '2030-01-01T00:00:00Z', validTo: '2030-01-31T23:59:59Z',
  };
  const requests: string[] = [];
  apiClient.defaults.adapter = async config => {
    requests.push(`${config.method} ${config.url}`);
    if (config.method === 'patch') assert.deepEqual(JSON.parse(config.data), payload);
    return { data: { id: 'trial', ...payload }, status: 200, statusText: 'OK', headers: {}, config };
  };
  await vendorPromotionService.updatePromotion('trial', payload);
  const saved = await vendorPromotionService.getPromotion('trial');
  assert.equal(saved.discountValue, 9);
  assert.deepEqual(requests, ['patch /vendor/discount-codes/trial', 'get /vendor/discount-codes/trial']);
});

test('DAN-03: status toggle sends only isActive and propagates failures', async () => {
  apiClient.defaults.adapter = async config => {
    assert.equal(config.method, 'patch');
    assert.equal(config.url, '/vendor/discount-codes/trial');
    assert.deepEqual(JSON.parse(config.data), { isActive: false });
    throw new Error('Update rejected');
  };
  await assert.rejects(vendorPromotionService.updatePromotionStatus('trial', false), /Update rejected/);
});
