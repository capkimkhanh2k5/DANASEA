import { useAuthStore } from '../store/useAuthStore';
import { useLanguageStore } from '../store/useLanguageStore';
import { toast } from '../store/useToastStore';

/**
 * Lightweight session-lifecycle helpers shared by apiClient, layouts and SessionBridge.
 * Kept free of any service import so it can be used from apiClient without circular deps.
 */

type SessionNavigate = (to: string, options?: { replace?: boolean; state?: unknown }) => void;

let sessionNavigate: SessionNavigate | null = null;

/** Registered by <SessionBridge /> so expiry can use React Router (no hard reload). */
export function registerSessionNavigator(fn: SessionNavigate | null) {
  sessionNavigate = fn;
}

const PROTECTED_PREFIXES = ['/vendor', '/admin', '/profile', '/checkout', '/inbox'];

export interface ReturnToValidationOptions {
  expectedUserId?: string | null;
  currentUserId?: string | null;
}

export interface AuthRedirectState {
  returnTo: string;
  returnToUserId?: string | null;
}

let manualLogoutOriginPath: string | null = null;
let expiredSessionContext: { pathname: string; userId: string | null } | null = null;

/** Mark an intentional user-initiated logout so protected route guards don't inject returnTo. */
export function markManualLogout(pathname?: string) {
  expiredSessionContext = null;
  if (typeof pathname === 'string') {
    manualLogoutOriginPath = pathname;
    return;
  }
  manualLogoutOriginPath = typeof window !== 'undefined' ? window.location.pathname : null;
}

/** Clear transient logout/expiry transition markers once navigation or login settles. */
export function clearAuthTransitionState() {
  manualLogoutOriginPath = null;
  expiredSessionContext = null;
}

export function isManualLogoutAt(pathname: string): boolean {
  return manualLogoutOriginPath !== null && manualLogoutOriginPath === pathname;
}

/**
 * Build React Router state when an unauthenticated guard redirects to /auth.
 * - Returns undefined during an intentional manual logout (clean login, no stale returnTo).
 * - Preserves expected user ownership if the redirect raced with expireSession().
 * - Otherwise preserves the deep-link returnTo for unauthenticated visits.
 */
export function buildUnauthenticatedAuthState(location: {
  pathname: string;
  search?: string;
  hash?: string;
}): AuthRedirectState | undefined {
  if (isManualLogoutAt(location.pathname)) {
    return undefined;
  }
  const returnTo = `${location.pathname}${location.search ?? ''}${location.hash ?? ''}`;
  if (expiredSessionContext && expiredSessionContext.pathname === location.pathname) {
    return { returnTo, returnToUserId: expiredSessionContext.userId };
  }
  return { returnTo };
}

export function isProtectedPath(pathname: string) {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Validate a post-login destination:
 * - Internal absolute path only (no open redirects, traversal, or control chars)
 * - Never the auth page itself
 * - If bound to a specific expired-session user, only valid when the exact same user logs back in
 * - Strictly isolated by role portal:
 *   ADMIN -> /admin or /admin/*
 *   VENDOR -> /vendor or /vendor/*
 *   CUSTOMER -> non-/admin*, non-/vendor*, non-/auth* routes
 */
export function resolveSafeReturnTo(
  returnTo: unknown,
  role: string,
  options?: ReturnToValidationOptions
): string | null {
  if (typeof returnTo !== 'string' || returnTo.length === 0) return null;
  if (!returnTo.startsWith('/') || returnTo.startsWith('//') || returnTo.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(returnTo)) return null;

  const rawPath = returnTo.split(/[?#]/)[0];
  if (/%2f|%5c|%2e%2e/i.test(rawPath)) return null;
  if (rawPath.split('/').some((seg) => seg === '..')) return null;

  let parsed: URL;
  try {
    parsed = new URL(returnTo, 'https://danasea.local');
  } catch {
    return null;
  }
  if (parsed.origin !== 'https://danasea.local') return null;

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(parsed.pathname).toLowerCase();
  } catch {
    return null;
  }
  if (decodedPath.includes('\\') || decodedPath.split('/').some((seg) => seg === '..')) return null;

  if (decodedPath === '/auth' || decodedPath.startsWith('/auth/')) return null;

  if (options?.expectedUserId && options.expectedUserId !== options.currentUserId) {
    return null;
  }

  const normalizedRole = role.toUpperCase();
  const isAdminPath = decodedPath === '/admin' || decodedPath.startsWith('/admin/');
  const isVendorPath = decodedPath === '/vendor' || decodedPath.startsWith('/vendor/');
  const canonicalTarget = `${parsed.pathname}${parsed.search}${parsed.hash}`;

  if (normalizedRole === 'ADMIN') {
    return isAdminPath ? canonicalTarget : null;
  }
  if (normalizedRole === 'VENDOR') {
    return isVendorPath ? canonicalTarget : null;
  }
  if (normalizedRole === 'CUSTOMER') {
    return !isAdminPath && !isVendorPath ? canonicalTarget : null;
  }
  return null;
}

/**
 * Terminal session end (refresh token expired/revoked, account locked...).
 * Idempotent: concurrent failing requests only trigger it once.
 */
export function expireSession() {
  const { isAuthenticated, accessToken, user } = useAuthStore.getState();
  if (!isAuthenticated && !accessToken) return;

  const expiredUserId = user?.id ?? null;
  const locationSnapshot =
    typeof window !== 'undefined'
      ? {
          pathname: window.location.pathname,
          search: window.location.search,
          hash: window.location.hash,
        }
      : null;

  manualLogoutOriginPath = null;
  expiredSessionContext =
    locationSnapshot && isProtectedPath(locationSnapshot.pathname)
      ? { pathname: locationSnapshot.pathname, userId: expiredUserId }
      : null;

  useAuthStore.getState().logout();
  const isEn = useLanguageStore.getState().language === 'en';
  toast.warning(isEn ? 'Session expired, please sign in again.' : 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');

  if (!locationSnapshot || !isProtectedPath(locationSnapshot.pathname)) return;

  const returnTo = `${locationSnapshot.pathname}${locationSnapshot.search}${locationSnapshot.hash}`;
  if (sessionNavigate) {
    sessionNavigate('/auth', {
      replace: true,
      state: { returnTo, returnToUserId: expiredUserId },
    });
  } else {
    window.location.assign('/auth');
  }
}

/** Decode JWT `exp` (ms epoch). Returns null for opaque/mock/invalid tokens. */
export function getTokenExpiryMs(token: string | null | undefined): number | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))
        .split('')
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join('')
    );
    const exp = (JSON.parse(json) as { exp?: number }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}
