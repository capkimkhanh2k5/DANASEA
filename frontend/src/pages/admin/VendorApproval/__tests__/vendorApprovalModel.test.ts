import test from 'node:test';
import assert from 'node:assert/strict';
import { documentBlockReason, canApproveVendor, vendorRating } from '../vendorApprovalModel.ts';

test('only pending vendors with latest approved documents can be approved', () => {
  const license = { docType: 'BUSINESS_LICENSE', status: 'APPROVED' as const, createdAt: '2026-01-01' };
  const safety = { ...license, docType: 'SAFETY_CERT' };
  const pending = { ...safety, createdAt: '2026-01-02', status: 'PENDING' as const };
  assert.equal(canApproveVendor('PENDING', [license, safety]), true);
  assert.equal(canApproveVendor('PENDING', [license]), false);
  assert.equal(documentBlockReason([license]), 'Thiếu chứng nhận an toàn.');
  assert.equal(documentBlockReason([license, pending, safety]), 'Chứng nhận an toàn đang chờ kiểm tra.');
  assert.equal(documentBlockReason([license, { ...pending, status: 'REJECTED' }]), 'Chứng nhận an toàn đã bị từ chối.');
  assert.equal(documentBlockReason([license, safety]), '');
  assert.equal(canApproveVendor('PENDING', [license, pending, safety]), false);
  for (const status of ['APPROVED', 'VERIFIED', 'REJECTED', undefined] as const) {
    assert.equal(canApproveVendor(status, [license, safety]), false);
  }
});

test('vendor rating preserves actual zero and indicates missing reviews', () => {
  assert.equal(vendorRating({ ratingAvg: 0, ratingCount: 0 }), 'Chưa có đánh giá');
  assert.equal(vendorRating({ ratingAvg: 0, ratingCount: 2 }), '0 / 5 · 2 đánh giá');
});
