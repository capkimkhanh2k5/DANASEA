import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { disputeFields, disputedItem, draftFields, refundPreview, filterDisputes, type DisputeExtended } from '../disputesModel.ts';

describe('disputesModel — filterDisputes with display codes', () => {
  const sampleDisputes: DisputeExtended[] = [
    {
      id: '77777777-7777-7777-7777-777777777701',
      orderId: '00010000-0000-0000-0000-000000000001',
      subOrderId: '00020000-0000-0000-0000-000000000001',
      raisedBy: 'user-1',
      customerName: 'Nguyễn Hoàng Long',
      vendorName: 'DaNaFi – Tour Câu Cá Đà Nẵng',
      serviceName: 'Câu cá chuyên nghiệp Sơn Trà',
      category: 'SERVICE_QUALITY',
      description: 'Dịch vụ không đúng cam kết',
      status: 'OPEN' as unknown as DisputeExtended['status'],
      resolutionNote: '',
      orderAmount: 1000000,
      createdAt: '2026-10-25T10:00:00Z',
      updatedAt: '2026-10-25T10:00:00Z',
      resolvedBy: null as unknown as string,
      resolvedAt: null as unknown as string,
    },
    {
      id: '77777777-7777-7777-7777-777777777704',
      orderId: '00010000-0000-0000-0000-000000000004',
      subOrderId: '00020000-0000-0000-0000-000000000004',
      raisedBy: 'user-2',
      customerName: 'Trần Văn An',
      vendorName: 'Loca Travel Đà Nẵng',
      serviceName: 'Lặn ngắm san hô Sơn Trà',
      category: 'SAFETY_ISSUE',
      description: 'Thiếu trang thiết bị bảo hộ',
      status: 'RESOLVED' as unknown as DisputeExtended['status'],
      resolutionNote: '',
      orderAmount: 800000,
      createdAt: '2026-10-26T10:00:00Z',
      updatedAt: '2026-10-26T10:00:00Z',
      resolvedBy: 'admin-1',
      resolvedAt: '2026-10-26T12:00:00Z',
    },
  ];

  test('filters by display code DISP-77777701', () => {
    const res = filterDisputes(sampleDisputes, 'DISP-77777701', 'all');
    assert.equal(res.length, 1);
    assert.equal(res[0].id, '77777777-7777-7777-7777-777777777701');
  });

  test('filters by partial short code 7704', () => {
    const res = filterDisputes(sampleDisputes, '7704', 'all');
    assert.equal(res.length, 1);
    assert.equal(res[0].id, '77777777-7777-7777-7777-777777777704');
  });

  test('filters by raw UUID', () => {
    const res = filterDisputes(sampleDisputes, '77777777-7777-7777-7777-777777777704', 'all');
    assert.equal(res.length, 1);
  });

  test('filters by collision-suffixed server disputeCode and orderCode without losing suffix', () => {
    const withCollision: DisputeExtended[] = [
      {
        ...sampleDisputes[0],
        disputeCode: 'DISP-77777701-2',
        orderCode: 'ORD-00010001-2',
      },
    ];
    assert.equal(filterDisputes(withCollision, '#DISP-77777701-2', 'all').length, 1);
    assert.equal(filterDisputes(withCollision, 'ORD-00010001-2', 'all').length, 1);
  });

  test('filters by status OPEN and RESOLVED', () => {
    const open = filterDisputes(sampleDisputes, '', 'OPEN');
    assert.equal(open.length, 1);
    assert.equal(open[0].id, '77777777-7777-7777-7777-777777777701');

    const resolved = filterDisputes(sampleDisputes, '', 'RESOLVED');
    assert.equal(resolved.length, 1);
    assert.equal(resolved[0].id, '77777777-7777-7777-7777-777777777704');
  });
});

test('only the requested suborder supplies the amount, including zero', () => {
  const items = [{ id: 'a', finalAmount: 200 }, { id: 'b', finalAmount: 0 }];
  assert.equal(refundPreview(disputedItem(items, 'b')?.finalAmount, 50), 0);
  assert.equal(refundPreview(disputedItem(items, 'c')?.finalAmount, 50), undefined);
  assert.equal(disputedItem([{ id: 'a', subOrderId: 'b' }], 'a'), undefined);
  assert.equal(refundPreview(200, 30), 60);
});

test('retain API reason, outcome and explicit refund percentage', () => {
  for (const status of ['RESOLVED_REFUND', 'RESOLVED_PARTIAL', 'RESOLVED_REJECTED'] as const) {
    const d = disputeFields({ reason: 'PAYMENT_ISSUE', status, refundPercentage: 0 });
    assert.equal(d.category, 'PAYMENT_ISSUE');
    assert.equal(d.outcome, status);
    assert.equal(d.refundPercentage, 0);
  }
});

test('AI drafts target the matching confirmation only', () => {
  assert.deepEqual(draftFields('note', 'RESOLVED_REJECTED'), { resolutionNote: '', dismissReason: 'note' });
  assert.equal(draftFields('note', 'RESOLVED_REFUND').rate, 100);
  assert.equal(draftFields('note', 'RESOLVED_PARTIAL', 35).rate, 35);
  assert.equal(draftFields('note', 'MANUAL_REVIEW_REQUIRED').rate, undefined);
});
