import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPendingOrderStatus,
  doesHoldMatchCartItems,
  getPendingOrder,
  getSavedHoldId,
  saveHoldId,
  savePendingOrder,
} from '../checkoutPaymentSession';

describe('checkoutPaymentSession', () => {
  test('classifyPendingOrderStatus returns active for non-expired PENDING_PAYMENT order', () => {
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        isExpired: false,
      }),
      'active'
    );
  });

  test('classifyPendingOrderStatus returns expired when PENDING_PAYMENT is expired or order is CANCELLED', () => {
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        isExpired: true,
      }),
      'expired'
    );
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'CANCELLED',
        paymentStatus: 'UNPAID',
        isExpired: false,
      }),
      'expired'
    );
  });

  test('classifyPendingOrderStatus returns paid for PAID, PARTIALLY_COMPLETED, COMPLETED, or paymentStatus PAID', () => {
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'PAID',
        paymentStatus: 'PAID',
        isExpired: false,
      }),
      'paid'
    );
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'PARTIALLY_COMPLETED',
        paymentStatus: 'PAID',
        isExpired: false,
      }),
      'paid'
    );
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'COMPLETED',
        paymentStatus: 'PAID',
        isExpired: true,
      }),
      'paid'
    );
    assert.equal(
      classifyPendingOrderStatus({
        orderStatus: 'PENDING_PAYMENT',
        paymentStatus: 'PAID',
        isExpired: true,
      }),
      'paid'
    );
  });

  test('savePendingOrder persists and clears pending order with null', () => {
    const key = 'danasea_checkout_order:test_session';
    savePendingOrder(key, { id: 'order-123', provider: 'VNPAY' });
    assert.deepEqual(getPendingOrder(key), { id: 'order-123', provider: 'VNPAY' });

    savePendingOrder(key, null);
    assert.equal(getPendingOrder(key), null);
  });

  test('saveHoldId persists and clears checkout hold id with null', () => {
    const key = 'danasea_checkout_hold:test_session';
    saveHoldId(key, '8896b407-cc41-4bd7-a5f3-84fc51c14f93');
    assert.equal(getSavedHoldId(key), '8896b407-cc41-4bd7-a5f3-84fc51c14f93');

    saveHoldId(key, null);
    assert.equal(getSavedHoldId(key), null);
  });

  test('doesHoldMatchCartItems compares sorted slotId:quantity pairs accurately', () => {
    assert.equal(
      doesHoldMatchCartItems(
        [
          { slotId: 'slot-b', quantity: 2 },
          { slotId: 'slot-a', quantity: 1 },
        ],
        [
          { slotId: 'slot-a', quantity: 1 },
          { slotId: 'slot-b', quantity: 2 },
        ]
      ),
      true
    );
    assert.equal(
      doesHoldMatchCartItems(
        [{ slotId: 'slot-a', quantity: 2 }],
        [{ slotId: 'slot-a', quantity: 1 }]
      ),
      false
    );
    assert.equal(
      doesHoldMatchCartItems(
        [{ slotId: 'slot-a', quantity: 1 }],
        [{ slotId: 'slot-b', quantity: 1 }]
      ),
      false
    );
    assert.equal(doesHoldMatchCartItems([], []), false);
    assert.equal(
      doesHoldMatchCartItems(
        [{ slotId: 'slot-a', quantity: 1 }],
        [
          { slotId: 'slot-a', quantity: 1 },
          { slotId: 'slot-b', quantity: 1 },
        ]
      ),
      false
    );
  });
});
