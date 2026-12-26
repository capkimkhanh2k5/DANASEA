import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPendingOrderStatus,
  doesHoldMatchCartItems,
  getPendingOrder,
  getSavedHoldId,
  matchHoldItemsToCart,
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

  test('doesHoldMatchCartItems compares slotId, optionId, quantity, and participantsCount accurately', () => {
    assert.equal(
      doesHoldMatchCartItems(
        [
          { slotId: 'slot-b', optionId: 'opt-2', quantity: 2, participantsCount: 2 },
          { slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 4 },
        ],
        [
          { slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 4 },
          { slotId: 'slot-b', optionId: 'opt-2', quantity: 2, participantsCount: 2 },
        ]
      ),
      true
    );
    assert.equal(
      doesHoldMatchCartItems(
        [{ slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 1 }],
        [{ slotId: 'slot-a', optionId: 'opt-2', quantity: 1, participantsCount: 1 }]
      ),
      false
    );
    assert.equal(
      doesHoldMatchCartItems(
        [{ slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 2 }],
        [{ slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 4 }]
      ),
      false
    );
    assert.equal(
      doesHoldMatchCartItems(
        [{ slotId: 'slot-a', optionId: null, quantity: 3, participantsCount: undefined }],
        [{ slotId: 'slot-a', quantity: 3, participantsCount: 3 }]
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

  test('matchHoldItemsToCart matches held items to cart items 1-to-1 and skips mismatched items', () => {
    const cartA = { id: 'cart-1', slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 2 };
    const cartB = { id: 'cart-2', slotId: 'slot-b', optionId: 'opt-2', quantity: 1, participantsCount: 1 };

    const partial = matchHoldItemsToCart(
      [{ id: 'h-1', slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 2 }],
      [cartA, cartB]
    );
    assert.equal(partial.entries[0].matchedCartItem?.id, 'cart-1');
    assert.deepEqual(Array.from(partial.matchedCartItemIds), ['cart-1']);

    const full = matchHoldItemsToCart(
      [
        { id: 'h-2', slotId: 'slot-b', optionId: 'opt-2', quantity: 1, participantsCount: 1 },
        { id: 'h-1', slotId: 'slot-a', optionId: 'opt-1', quantity: 1, participantsCount: 2 },
      ],
      [cartA, cartB]
    );
    assert.equal(full.entries[0].matchedCartItem?.id, 'cart-2');
    assert.equal(full.entries[1].matchedCartItem?.id, 'cart-1');
    assert.deepEqual(Array.from(full.matchedCartItemIds).sort(), ['cart-1', 'cart-2']);

    const qtyMismatch = matchHoldItemsToCart(
      [{ id: 'h-1', slotId: 'slot-a', optionId: 'opt-1', quantity: 2, participantsCount: 2 }],
      [cartA]
    );
    assert.equal(qtyMismatch.entries[0].matchedCartItem, null);

    const optMismatch = matchHoldItemsToCart(
      [{ id: 'h-1', slotId: 'slot-a', optionId: 'opt-other', quantity: 1, participantsCount: 2 }],
      [cartA]
    );
    assert.equal(optMismatch.entries[0].matchedCartItem, null);
  });
});
