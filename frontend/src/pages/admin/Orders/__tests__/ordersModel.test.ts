import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDisplayCode,
  waiverLabel, orderHistory, canMatchReceipt, receiptTime,
  filterMasterOrders,
  formatSubOrderCommissionRate,
  getOrderStatusMeta,
  getOrderPaymentMeta,
  selectOrderPayment,
  matchesOrderStatusTab,
  normalizeCommissionRatePercent,
  ordersToCsv,
  resolveEntityDisplayCode,
  type AdminDisplayOrder,
  type AdminOrderTabFilter,
} from '../ordersModel.ts';
import type { MasterOrder } from '../../../../types/index.ts';

describe('DAN-29 — payment and fulfillment are independent', () => {
  test('distinguishes unpaid, non-refundable, refunded and missing states', () => {
    assert.equal(getOrderPaymentMeta('UNPAID').label, 'Chưa thanh toán');
    assert.equal(getOrderPaymentMeta('NO_REFUND').label, 'Đã thanh toán, không hoàn tiền');
    assert.equal(getOrderPaymentMeta('REFUNDED').label, 'Đã hoàn tiền');
    assert.equal(getOrderPaymentMeta('PAID').label, 'Đã thanh toán');
    assert.equal(getOrderPaymentMeta().tone, 'neutral');
    assert.equal(getOrderPaymentMeta('UNKNOWN').tone, 'neutral');
  });

  test('matches the correct order and keeps failed attempts separate', () => {
    const order: AdminDisplayOrder = {
      id: 'a', customerId: 'c', status: 'CANCELLED', paymentStatus: 'NO_REFUND',
      totalAmount: 100, discountAmount: 0, discountCodeId: '',
    };
    const failed = { masterOrderId: 'a', status: 'FAILED' };
    const success = { masterOrderId: 'a', status: 'SUCCESS' };
    const refunded = { masterOrderId: 'a', status: 'REFUNDED' };
    assert.equal(selectOrderPayment([{ ...success, masterOrderId: 'b' }], order), undefined);
    assert.equal(selectOrderPayment([failed, success], order), success);
    assert.equal(selectOrderPayment([failed, success], { ...order, paymentStatus: 'UNPAID' }), failed);
    assert.equal(selectOrderPayment([failed, refunded], { ...order, paymentStatus: 'REFUNDED' }), refunded);
  });
});

describe('ordersModel — formatDisplayCode and SUB prefix', () => {
  test('formats MasterOrder and SubOrder seeds distinctly', () => {
    assert.equal(formatDisplayCode('99999999-9999-9999-9999-999999999991', 'ORD'), 'ORD-99999991');
    assert.equal(formatDisplayCode('99999999-9999-9999-9999-999999999992', 'SUB'), 'SUB-99999992');
    assert.equal(formatDisplayCode('99999999-9999-9999-9999-999999999993', 'DISP'), 'DISP-99999993');
  });

  test('preserves already formatted SUB and ORD codes', () => {
    assert.equal(formatDisplayCode('SUB-99999992'), 'SUB-99999992');
    assert.equal(formatDisplayCode('ORD-99999991'), 'ORD-99999991');
  });
});

describe('ordersModel — filterMasterOrders across all statuses', () => {
  const sampleOrders: AdminDisplayOrder[] = [
    { id: 'ord-1', customerId: 'c-1', status: 'COMPLETED' as unknown as MasterOrder['status'], paymentStatus: 'PAID', totalAmount: 100, discountAmount: 0, discountCodeId: '' },
    { id: 'ord-2', customerId: 'c-2', status: 'PAID' as unknown as MasterOrder['status'], paymentStatus: 'PAID', totalAmount: 200, discountAmount: 0, discountCodeId: '' },
    { id: 'ord-3', customerId: 'c-3', status: 'CANCELLED' as unknown as MasterOrder['status'], paymentStatus: 'REFUNDED', totalAmount: 300, discountAmount: 0, discountCodeId: '' },
    { id: 'ord-4', customerId: 'c-4', status: 'PENDING_PAYMENT' as unknown as MasterOrder['status'], paymentStatus: 'UNPAID', totalAmount: 400, discountAmount: 0, discountCodeId: '' },
    { id: 'ord-5', customerId: 'c-5', status: 'PARTIALLY_COMPLETED' as unknown as MasterOrder['status'], paymentStatus: 'PAID', totalAmount: 500, discountAmount: 0, discountCodeId: '' },
  ];

  test('filters by all returns all items', () => {
    assert.equal(filterMasterOrders(sampleOrders, '', 'all').length, 5);
  });

  test('filters by PENDING_PAYMENT status accurately', () => {
    const pendingPayment = filterMasterOrders(sampleOrders, '', 'PENDING_PAYMENT');
    assert.equal(pendingPayment.length, 1);
    assert.equal(pendingPayment[0].id, 'ord-4');
  });

  test('filters by PAID status without merging PARTIALLY_COMPLETED', () => {
    const paid = filterMasterOrders(sampleOrders, '', 'PAID');
    assert.equal(paid.length, 1);
    assert.equal(paid[0].id, 'ord-2');
  });

  test('filters by COMPLETED status accurately', () => {
    const completed = filterMasterOrders(sampleOrders, '', 'COMPLETED');
    assert.equal(completed.length, 1);
    assert.equal(completed[0].id, 'ord-1');
  });

  test('filters by CANCELLED status accurately', () => {
    const cancelled = filterMasterOrders(sampleOrders, '', 'CANCELLED');
    assert.equal(cancelled.length, 1);
    assert.equal(cancelled[0].id, 'ord-3');
  });

  test('filters REFUNDED tab by paymentStatus === REFUNDED', () => {
    const refunded = filterMasterOrders(sampleOrders, '', 'REFUNDED');
    assert.equal(refunded.length, 1);
    assert.equal(refunded[0].id, 'ord-3');
  });

  test('tab counter predicate matches filterMasterOrders for every tab', () => {
    const tabs: AdminOrderTabFilter[] = ['all', 'PENDING_PAYMENT', 'PAID', 'COMPLETED', 'CANCELLED', 'REFUNDED'];
    for (const tab of tabs) {
      const count = sampleOrders.filter(o => matchesOrderStatusTab(o, tab)).length;
      assert.equal(filterMasterOrders(sampleOrders, '', tab).length, count);
    }
  });
});

describe('ordersModel — ordersToCsv export', () => {
  test('exports CSV with readable display code and proper columns', () => {
    const sample: AdminDisplayOrder[] = [
      {
        id: '99999999-9999-9999-9999-999999999991',
        customerId: '00010000-0000-0000-0000-000000000001',
        customerName: 'Nguyễn Văn Test',
        status: 'PAID' as unknown as MasterOrder['status'],
        totalAmount: 650000,
        discountAmount: 0,
        discountCodeId: '',
        paymentStatus: 'COMPLETED',
        createdAt: '2026-11-13T10:00:00Z',
      },
    ];

    const csv = ordersToCsv(sample);
    assert.ok(csv.includes('Mã Hiển Thị'));
    assert.ok(csv.includes('Mã Đơn (UUID)'));
    assert.ok(csv.includes('ORD-99999991'));
    assert.ok(csv.includes('Nguyễn Văn Test'));
  });
});

describe('ordersModel — getOrderStatusMeta Vietnamese localization', () => {
  test('maps PARTIALLY_COMPLETED and extended statuses to Vietnamese labels', () => {
    assert.deepEqual(getOrderStatusMeta('PARTIALLY_COMPLETED'), {
      label: 'Hoàn thành một phần',
      tone: 'teal',
    });
    assert.deepEqual(getOrderStatusMeta('PARTIALLY_REFUNDED'), {
      label: 'Hoàn tiền một phần',
      tone: 'amber',
    });
    assert.deepEqual(getOrderStatusMeta('PENDING_PAYMENT'), {
      label: 'Chờ thanh toán',
      tone: 'amber',
    });
  });
});

describe('ordersModel — SubOrder commissionRate unit handling & missing snapshot safety', () => {
  test('renders 5%, 6.5%, 10%, 11.5%, 12% accurately for both ratio and percentage inputs', () => {
    const cases: Array<[number, number, string]> = [
      [0.05, 5, '5%'],
      [0.065, 6.5, '6.5%'],
      [0.10, 10, '10%'],
      [0.115, 11.5, '11.5%'],
      [0.12, 12, '12%'],
      [5, 5, '5%'],
      [6.5, 6.5, '6.5%'],
      [10, 10, '10%'],
      [11.5, 11.5, '11.5%'],
      [12, 12, '12%'],
      [0, 0, '0%'],
    ];

    for (const [input, expectedPct, expectedLabel] of cases) {
      assert.equal(normalizeCommissionRatePercent(input), expectedPct);
      assert.equal(formatSubOrderCommissionRate(input), expectedLabel);
    }
  });

  test('returns honest fallback instead of fabricating 10% when API omits commissionRate', () => {
    assert.equal(normalizeCommissionRatePercent(null), null);
    assert.equal(normalizeCommissionRatePercent(undefined), null);
    assert.equal(formatSubOrderCommissionRate(null), 'Chưa có dữ liệu');
    assert.equal(formatSubOrderCommissionRate(undefined), 'Chưa có dữ liệu');
  });
});

describe('ordersModel — server displayCode suffix preservation & PAYU/PAYV/seed/new UUID rules', () => {
  test('prefers authoritative server orderCode with -2/-3 collision suffix in display, search, and CSV', () => {
    const orders: AdminDisplayOrder[] = [
      {
        id: '7a2f1c4d-9999-4000-8000-111111111111',
        orderCode: 'ORD-7A2F1C4D-2',
        customerId: '00010000-0000-0000-0000-000000000001',
        customerName: 'Trần Thị Mai Anh',
        status: 'PAID' as unknown as MasterOrder['status'],
        totalAmount: 950000,
        discountAmount: 0,
        discountCodeId: '',
      },
      {
        id: '00010000-0000-0000-0000-000000000036',
        customerId: '1a5e9f3e-cbae-5840-8c20-1f7d8abeb2b0',
        customerName: 'Khách vãng lai',
        status: 'PAID' as unknown as MasterOrder['status'],
        totalAmount: 500000,
        discountAmount: 0,
        discountCodeId: '',
      },
    ];

    assert.equal(resolveEntityDisplayCode(orders[0].orderCode, orders[0].id, 'ORD'), 'ORD-7A2F1C4D-2');
    assert.equal(resolveEntityDisplayCode(orders[1].orderCode, orders[1].id, 'ORD'), 'ORD-00010036');
    assert.equal(filterMasterOrders(orders, '#ORD-7A2F1C4D-2', 'all').length, 1);
    assert.equal(filterMasterOrders(orders, 'USR-1A5E9F3E', 'all').length, 1);
    const csv = ordersToCsv(orders);
    assert.ok(csv.includes('ORD-7A2F1C4D-2'));
    assert.ok(!csv.includes('##ORD-'));
  });

  test('distinguishes PAYU customer payment and PAYV vendor payout without prefixing double #', () => {
    const payu = resolveEntityDisplayCode('PAYU-00040036-3', '00040000-0000-0000-0000-000000000036', 'PAYU');
    const payv = resolveEntityDisplayCode(null, '00080000-0000-0000-0000-000000000001', 'PAYV');
    const newUuid = resolveEntityDisplayCode(undefined, 'a8c312ff-1234-4abc-9def-000000000099', 'PAYU');
    assert.equal(payu, 'PAYU-00040036-3');
    assert.equal(payv, 'PAYV-00080001');
    assert.equal(newUuid, 'PAYU-A8C312FF');
    assert.ok(!payu.startsWith('#'));
  });
});

test('waiver distinguishes missing consent from explicit true or false', () => {
  assert.equal(waiverLabel(true), 'Đã chấp thuận');
  assert.equal(waiverLabel(false), 'Chưa chấp thuận');
  assert.equal(waiverLabel(null), 'Chưa có dữ liệu');
});

test('history keeps every page and propagates an incomplete request', async () => {
  assert.deepEqual(await orderHistory(async page => ({ content: [page], totalPages: 2 })), [0, 1]);
  assert.deepEqual(await orderHistory(async () => ({ content: [], totalPages: 0 })), []);
  await assert.rejects(orderHistory(async page => {
    if (page) throw new Error('page failed');
    return { content: [page], totalPages: 2 };
  }), /page failed/);
});

test('receipt requires one eligible transaction for the same order and provider', () => {
  const payment = { masterOrderId: 'a', provider: 'VNPAY', status: 'SUCCESS' };
  const retry = { ...payment, status: 'FAILED' };
  assert.equal(canMatchReceipt(payment, [payment, retry]), true);
  assert.equal(canMatchReceipt(retry, [retry]), false);
  assert.equal(canMatchReceipt(payment, [payment, { ...payment, status: 'REFUNDED' }]), false);
});

test('only a matching receipt with a valid confirmation time supplies paidAt', () => {
  const payment = { masterOrderId: 'a', provider: 'VNPAY', status: 'REFUNDED' };
  const receipt = { orderId: 'a', paymentProvider: 'VNPAY', paidAt: '2026-12-25T09:12:00+07:00' };
  assert.equal(receiptTime(payment, receipt), receipt.paidAt);
  for (const change of [{ orderId: 'b' }, { paymentProvider: 'PAYOS' }, { paidAt: undefined }, { paidAt: 'invalid' }]) {
    assert.equal(receiptTime(payment, { ...receipt, ...change }), undefined);
  }
});
