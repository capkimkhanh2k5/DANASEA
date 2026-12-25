import { canReviewService, serviceCoordinates, serviceRating } from '../serviceApprovalModel.ts';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  excludeDraftServices,
  filterServices,
  type ServiceRecord,
} from '../serviceApprovalModel.ts';

function makeService(
  overrides: Omit<Partial<ServiceRecord>, 'status'> & { id: string; name: string; status: string }
): ServiceRecord {
  return {
    id: overrides.id,
    vendorId: overrides.vendorId ?? 'ven-1',
    vendorName: overrides.vendorName ?? 'Danabeach Club',
    categoryId: overrides.categoryId ?? 'cat-1',
    categoryName: overrides.categoryName ?? 'Lặn biển',
    name: overrides.name,
    nameEn: overrides.nameEn ?? overrides.name,
    slug: overrides.slug ?? 'tour-slug',
    description: overrides.description ?? 'Mô tả dịch vụ',
    price: overrides.price ?? 500000,
    basePrice: overrides.basePrice ?? 500000,
    durationMinutes: overrides.durationMinutes ?? 120,
    capacityPerSlot: overrides.capacityPerSlot ?? 10,
    locationName: overrides.locationName ?? 'Bãi biển Mỹ Khê',
    address: overrides.address ?? 'Đà Nẵng',
    status: overrides.status as ServiceRecord['status'],
    rejectionReason: overrides.rejectionReason ?? '',
    waiverContent: overrides.waiverContent ?? '',
    weatherSensitive: false,
    minWindKmh: undefined,
    maxWaveM: undefined,
    avgRating: 4.8,
    ratingCount: 12,
    viewCount: 100,
    thumbnailUrl: '',
    createdAt: '2026-11-01T08:00:00Z',
    updatedAt: '2026-11-01T08:00:00Z',
    serviceCode: overrides.serviceCode ?? null,
  };
}

describe('serviceApprovalModel — DRAFT exclusion & filtering', () => {
  const sample: ServiceRecord[] = [
    makeService({ id: 'srv-draft-1', name: 'Tour Test Gating 1795338530271', status: 'DRAFT', categoryId: 'cat-tour' }),
    makeService({ id: 'srv-pending-1', name: 'Tour Chèo SUP Bán Đảo Sơn Trà', status: 'PENDING_REVIEW', categoryId: 'cat-tour' }),
    makeService({ id: 'srv-active-1', name: 'Lặn Ngắm San Hô Cù Lao Chàm', status: 'ACTIVE', categoryId: 'cat-dive' }),
    makeService({ id: 'srv-rejected-1', name: 'Jetski Vịnh Mân Thái', status: 'REJECTED', categoryId: 'cat-tour' }),
  ];

  test('excludeDraftServices strips all DRAFT rows while keeping non-draft statuses', () => {
    const visible = excludeDraftServices(sample);
    assert.equal(visible.length, 3);
    assert.equal(visible.some(s => String(s.status) === 'DRAFT'), false);
    assert.equal(visible.some(s => s.name.includes('Tour Test Gating')), false);
  });

  test('filterServices never leaks DRAFT rows in Tất cả, status tab, category, or search', () => {
    assert.equal(filterServices(sample, '', 'all', 'all').length, 3);
    assert.equal(filterServices(sample, 'Tour Test Gating', 'all', 'all').length, 0);
    assert.equal(filterServices(sample, '', 'DRAFT', 'all').length, 0);
    assert.equal(filterServices(sample, '', 'all', 'cat-tour').length, 2);
    assert.equal(filterServices(sample, '', 'PENDING_APPROVAL', 'all').length, 1);
  });
});

test('only pending review permits a service decision', () => {
  assert.equal(canReviewService('PENDING_REVIEW'), true);
  for (const status of ['PUBLISHED', 'REJECTED', 'PAUSED', 'DRAFT', 'PENDING_APPROVAL', undefined]) {
    assert.equal(canReviewService(status), false);
  }
});

test('no fabricated rating or coordinates', () => {
  assert.equal(serviceRating(0, 0), 'Chưa có đánh giá');
  assert.equal(serviceRating(0, 2), '0 / 5 (2 đánh giá)');
  assert.equal(serviceRating(undefined, 2), '—');
  assert.equal(serviceCoordinates(0, 0), '0° N, 0° E');
  assert.equal(serviceCoordinates(undefined, 1), '—');
});
