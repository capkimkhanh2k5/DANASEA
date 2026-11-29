import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnauthenticatedAuthState,
  clearAuthTransitionState,
  expireSession,
  getTokenExpiryMs,
  isProtectedPath,
  markManualLogout,
  registerSessionNavigator,
  resolveSafeReturnTo,
} from '../sessionEvents.ts';
import { useAuthStore } from '../../store/useAuthStore.ts';
import type { User } from '../../types/index.ts';

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

const VENDOR_USER: User = {
  id: 'vendor-user-1',
  email: 'vender_1@danasea.test',
  fullName: 'Danabeach Club',
  avatarUrl: '',
  role: 'VENDOR',
  isEmailVerified: true,
  isLocked: false,
  phone: '',
  passwordHash: '',
  locale: 'vi',
};

describe('sessionEvents helpers', () => {
  afterEach(() => {
    clearAuthTransitionState();
    registerSessionNavigator(null);
    useAuthStore.getState().logout();
  });

  it('decodes JWT exp claim into epoch milliseconds', () => {
    const expSec = Math.floor(Date.now() / 1000) + 3600;
    const token = makeJwt({ sub: 'user@danasea.vn', exp: expSec });
    assert.equal(getTokenExpiryMs(token), expSec * 1000);
  });

  it('returns null for mock, malformed, or missing tokens', () => {
    assert.equal(getTokenExpiryMs(null), null);
    assert.equal(getTokenExpiryMs(undefined), null);
    assert.equal(getTokenExpiryMs('mock_jwt_token_demo'), null);
    assert.equal(getTokenExpiryMs('not.a.valid.jwt.token'), null);
    assert.equal(getTokenExpiryMs('bad.!!!.sig'), null);
  });

  it('identifies protected customer, vendor, and admin paths accurately', () => {
    assert.equal(isProtectedPath('/profile'), true);
    assert.equal(isProtectedPath('/profile/orders'), true);
    assert.equal(isProtectedPath('/vendor'), true);
    assert.equal(isProtectedPath('/vendor/orders'), true);
    assert.equal(isProtectedPath('/admin/users'), true);
    assert.equal(isProtectedPath('/checkout'), true);
    assert.equal(isProtectedPath('/inbox'), true);
    assert.equal(isProtectedPath('/'), false);
    assert.equal(isProtectedPath('/search'), false);
    assert.equal(isProtectedPath('/auth'), false);
    assert.equal(isProtectedPath('/profiles-public'), false);
  });

  it('enforces strict role-portal isolation and rejects open redirects, auth loops, and bypasses', () => {
    // Open redirects, control chars, traversal, case bypasses, auth loops
    assert.equal(resolveSafeReturnTo('https://evil.com/phish', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('//evil.com/phish', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/\\evil.com', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/auth', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/Auth/forgot-password', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/Vendor/orders', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/Admin/users', 'VENDOR'), null);
    assert.equal(resolveSafeReturnTo('/profile/../admin/users', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/%76endor/orders', 'ADMIN'), null);
    assert.equal(resolveSafeReturnTo('/vendor%2forders', 'VENDOR'), null);
    assert.equal(resolveSafeReturnTo('/admin\r\n/users', 'ADMIN'), null);

    // ADMIN: strictly /admin or /admin/* only (never /vendor/* or customer paths)
    assert.equal(resolveSafeReturnTo('/admin', 'ADMIN'), '/admin');
    assert.equal(resolveSafeReturnTo('/admin/users?page=2', 'ADMIN'), '/admin/users?page=2');
    assert.equal(resolveSafeReturnTo('/vendor', 'ADMIN'), null);
    assert.equal(resolveSafeReturnTo('/vendor/orders', 'ADMIN'), null);
    assert.equal(resolveSafeReturnTo('/profile/orders', 'ADMIN'), null);
    assert.equal(resolveSafeReturnTo('/checkout', 'ADMIN'), null);
    assert.equal(resolveSafeReturnTo('/', 'ADMIN'), null);

    // VENDOR: strictly /vendor or /vendor/* only (never /admin/* or customer paths)
    assert.equal(resolveSafeReturnTo('/vendor', 'VENDOR'), '/vendor');
    assert.equal(resolveSafeReturnTo('/vendor/orders?tab=pending', 'VENDOR'), '/vendor/orders?tab=pending');
    assert.equal(resolveSafeReturnTo('/admin/users', 'VENDOR'), null);
    assert.equal(resolveSafeReturnTo('/profile/orders', 'VENDOR'), null);
    assert.equal(resolveSafeReturnTo('/search?q=sup', 'VENDOR'), null);
    assert.equal(resolveSafeReturnTo('/', 'VENDOR'), null);

    // CUSTOMER: only non-/admin* and non-/vendor* internal paths
    assert.equal(resolveSafeReturnTo('/admin/users', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/vendor/orders', 'CUSTOMER'), null);
    assert.equal(resolveSafeReturnTo('/profile/orders?tab=upcoming', 'CUSTOMER'), '/profile/orders?tab=upcoming');
    assert.equal(resolveSafeReturnTo('/tour/123?date=2026-12-01', 'CUSTOMER'), '/tour/123?date=2026-12-01');

    // Unknown role
    assert.equal(resolveSafeReturnTo('/vendor/orders', 'GUEST'), null);
  });

  it('rejects returnTo when expectedUserId belongs to a different account even with the same role', () => {
    assert.equal(
      resolveSafeReturnTo('/vendor/services/svc-1/edit', 'VENDOR', {
        expectedUserId: 'vendor-user-1',
        currentUserId: 'vendor-user-2',
      }),
      null
    );
    assert.equal(
      resolveSafeReturnTo('/vendor/services/svc-1/edit', 'VENDOR', {
        expectedUserId: 'vendor-user-1',
        currentUserId: 'vendor-user-1',
      }),
      '/vendor/services/svc-1/edit'
    );
  });

  it('suppresses returnTo capture on manual logout without breaking later unauthenticated deep-links', () => {
    markManualLogout('/vendor/orders');
    assert.equal(
      buildUnauthenticatedAuthState({ pathname: '/vendor/orders', search: '?page=2' }),
      undefined
    );

    // Different route navigated to later as an unauthenticated guest still captures deep-link returnTo
    assert.deepEqual(
      buildUnauthenticatedAuthState({ pathname: '/profile/orders', search: '?tab=upcoming' }),
      { returnTo: '/profile/orders?tab=upcoming' }
    );

    clearAuthTransitionState();
    assert.deepEqual(
      buildUnauthenticatedAuthState({ pathname: '/vendor/orders', search: '' }),
      { returnTo: '/vendor/orders' }
    );
  });

  it('binds returnToUserId on expireSession and keeps racing route guards consistent', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const navCalls: Array<{ to: string; options?: { replace?: boolean; state?: unknown } }> = [];
    (globalThis as { window?: unknown }).window = {
      location: { pathname: '/vendor/orders', search: '?status=PAID', hash: '' },
      sessionStorage: { removeItem: () => {} },
    };

    try {
      useAuthStore.getState().setAuth(VENDOR_USER, makeJwt({ sub: VENDOR_USER.email, exp: 9999999999 }));
      registerSessionNavigator((to, options) => navCalls.push({ to, options }));

      expireSession();

      assert.equal(navCalls.length, 1);
      assert.equal(navCalls[0].to, '/auth');
      assert.deepEqual(navCalls[0].options, {
        replace: true,
        state: { returnTo: '/vendor/orders?status=PAID', returnToUserId: 'vendor-user-1' },
      });

      // A layout guard firing right after logout during expiry gets the exact same user-bound state
      assert.deepEqual(
        buildUnauthenticatedAuthState({ pathname: '/vendor/orders', search: '?status=PAID', hash: '' }),
        { returnTo: '/vendor/orders?status=PAID', returnToUserId: 'vendor-user-1' }
      );
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
