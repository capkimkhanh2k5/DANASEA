import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { useAuthStore } from '../useAuthStore.ts';
import { useCartStore } from '../useCartStore.ts';
import type { User } from '../../types/index.ts';

const USER_A: User = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@danasea.test',
  phone: '0900000001',
  passwordHash: '',
  fullName: 'User A',
  role: 'CUSTOMER',
  avatarUrl: '',
  isEmailVerified: true,
  isLocked: false,
  locale: 'vi',
};

const USER_B: User = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'b@danasea.test',
  phone: '0900000002',
  passwordHash: '',
  fullName: 'User B',
  role: 'CUSTOMER',
  avatarUrl: '',
  isEmailVerified: true,
  isLocked: false,
  locale: 'vi',
};

function makeItem(suffix: string, name: string) {
  return {
    serviceId: `10000000-0000-4000-8000-00000000000${suffix}`,
    slotId: `20000000-0000-4000-8000-00000000000${suffix}`,
    quantity: 1,
    unitPrice: 500000,
    serviceName: name,
    thumbnailUrl: '',
    date: '2027-02-10',
    timeSlot: '08:00 - 10:00',
  };
}

describe('useCartStore session/user scope isolation', () => {
  beforeEach(() => {
    useAuthStore.getState().logout();
    useCartStore.setState({ items: [], activeScope: 'guest', cartsByScope: {} });
  });

  it('clears visible cart on logout and restores user items on login again', () => {
    useAuthStore.getState().setAuth(USER_A, 'token-a');
    useCartStore.getState().addItem(makeItem('1', 'Tour 1'));
    useCartStore.getState().addItem(makeItem('2', 'Tour 2'));
    useCartStore.getState().addItem(makeItem('3', 'Tour 3'));
    assert.equal(useCartStore.getState().items.length, 3);

    const firstId = useCartStore.getState().items[0].id;
    useCartStore.getState().removeItem(firstId);
    assert.equal(useCartStore.getState().items.length, 2);

    useAuthStore.getState().logout();
    assert.equal(useCartStore.getState().activeScope, 'guest');
    assert.equal(useCartStore.getState().items.length, 0);

    useAuthStore.getState().setAuth(USER_A, 'token-a-2');
    assert.equal(useCartStore.getState().activeScope, `user:${USER_A.id}`);
    assert.equal(useCartStore.getState().items.length, 2);
  });

  it('never leaks User A cart into User B session', () => {
    useAuthStore.getState().setAuth(USER_A, 'token-a');
    useCartStore.getState().addItem(makeItem('1', 'Tour A'));
    assert.equal(useCartStore.getState().items.length, 1);

    useAuthStore.getState().logout();
    useAuthStore.getState().setAuth(USER_B, 'token-b');
    assert.equal(useCartStore.getState().activeScope, `user:${USER_B.id}`);
    assert.equal(useCartStore.getState().items.length, 0);
  });

  it('merges guest cart into user cart on login and clears guest cart', () => {
    useCartStore.getState().addItem(makeItem('1', 'Guest Tour'));
    assert.equal(useCartStore.getState().activeScope, 'guest');
    assert.equal(useCartStore.getState().items.length, 1);

    useAuthStore.getState().setAuth(USER_A, 'token-a');
    assert.equal(useCartStore.getState().activeScope, `user:${USER_A.id}`);
    assert.equal(useCartStore.getState().items.length, 1);
    assert.equal(useCartStore.getState().items[0].serviceName, 'Guest Tour');

    useAuthStore.getState().logout();
    assert.equal(useCartStore.getState().activeScope, 'guest');
    assert.equal(useCartStore.getState().items.length, 0);
  });

  it('merges duplicate guest item quantity into existing user item on login', () => {
    useAuthStore.getState().setAuth(USER_A, 'token-a');
    useCartStore.getState().addItem({ ...makeItem('1', 'Shared Tour'), quantity: 2, maxCapacity: 5 });
    useAuthStore.getState().logout();

    useCartStore.getState().addItem({ ...makeItem('1', 'Shared Tour'), quantity: 2, maxCapacity: 5 });
    assert.equal(useCartStore.getState().items.length, 1);
    assert.equal(useCartStore.getState().items[0].quantity, 2);

    useAuthStore.getState().setAuth(USER_A, 'token-a-2');
    assert.equal(useCartStore.getState().items.length, 1);
    assert.equal(useCartStore.getState().items[0].quantity, 4);
  });
});
