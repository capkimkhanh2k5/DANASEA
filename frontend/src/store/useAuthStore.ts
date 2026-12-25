import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User } from '../types';
import { apiClient } from '../services/apiClient';
import { useVendorCopilotStore } from './useVendorCopilotStore';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  setAuth: (user: User, token: string) => void;
  setPendingToken: (token: string) => void;
  setAccessToken: (token: string) => void;
  updateUser: (patch: Partial<User>) => void;
  login: (userData: User, token?: string) => void;
  logout: () => void;
  switchRole: (roleKey: 'customer' | 'vendor' | 'admin') => Promise<User | null>;
}

// Authoritative demo accounts (dev-only; requires explicit VITE_DEV_SEED_PASSWORD env var)
const DEV_SEED_PASSWORD =
  import.meta.env?.DEV && typeof import.meta.env?.VITE_DEV_SEED_PASSWORD === 'string'
    ? import.meta.env.VITE_DEV_SEED_PASSWORD
    : '';

const OFFICIAL_SEED_ACCOUNTS: Record<'customer' | 'vendor' | 'admin', User & { password: string }> | null =
  import.meta.env?.DEV && DEV_SEED_PASSWORD
    ? {
        customer: {
          id: '46c8f2ea-2be5-5365-be80-31fd57d9e260',
          phone: '0912345678',
          email: 'customer_1@danasea.test',
          password: DEV_SEED_PASSWORD,
          passwordHash: '',
          avatarUrl: '',
          fullName: 'Nguyễn Hoàng Long',
          role: 'CUSTOMER',
          isEmailVerified: true,
          isLocked: false,
          locale: 'vi',
          createdAt: '2026-10-15T09:06:26.816505Z',
          updatedAt: '2026-10-15T09:06:26.816505Z',
        },
        vendor: {
          id: '865a115c-d7f9-5ebd-a36b-1834a590177a',
          phone: '0905123456',
          email: 'vender_1@danasea.test',
          password: DEV_SEED_PASSWORD,
          passwordHash: '',
          avatarUrl: '',
          fullName: 'Danabeach Club (Điểm dịch vụ thể thao biển)',
          role: 'VENDOR',
          isEmailVerified: true,
          isLocked: false,
          locale: 'vi',
          createdAt: '2026-10-15T09:06:26.816505Z',
          updatedAt: '2026-10-15T09:06:26.816505Z',
        },
        admin: {
          id: '3e3005a7-001a-5d9f-b4ee-993b52a01d61',
          phone: '0905000001',
          email: 'admin_demo@danasea.test',
          password: DEV_SEED_PASSWORD,
          passwordHash: '',
          avatarUrl: '',
          fullName: 'Quản trị viên Hệ thống DANASEA',
          role: 'ADMIN',
          isEmailVerified: true,
          isLocked: false,
          locale: 'vi',
          createdAt: '2026-10-15T09:06:26.816505Z',
          updatedAt: '2026-10-15T09:06:26.816505Z',
        },
      }
    : null;

let authEpoch = 0;

/** Monotonic counter bumped on login/logout/account-switch so in-flight refreshes never overwrite a newer session. */
export function getAuthEpoch() {
  return authEpoch;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      isAuthenticated: false,

      setAuth: (user, token) => {
        authEpoch += 1;
        if (import.meta.env?.DEV) {
          console.log('[useAuthStore] Setting authenticated user:', user.email, 'Role:', user.role);
        }
        set({ user, accessToken: token, isAuthenticated: true });
      },

      setPendingToken: (token) => {
        authEpoch += 1;
        if (import.meta.env?.DEV) {
          console.log('[useAuthStore] Setting temporary registration token (unauthenticated) for OTP flow');
        }
        set({ user: null, accessToken: token, isAuthenticated: false });
      },

      setAccessToken: (token) => {
        set({ accessToken: token });
      },

      updateUser: (patch) => {
        set((state) => (state.user ? { user: { ...state.user, ...patch } } : state));
      },

      login: (userData, token) => {
        authEpoch += 1;
        if (import.meta.env?.DEV) {
          console.log('[useAuthStore] login() invoked for:', userData.email);
        }
        set({
          user: userData,
          accessToken: token || null,
          isAuthenticated: true,
        });
      },

      logout: () => {
        authEpoch += 1;
        if (typeof window !== 'undefined') {
          window.sessionStorage?.removeItem('danabot_pinned_session');
          window.localStorage?.removeItem('danasea_customer_reviews');
        }
        useVendorCopilotStore.getState().resetStore();
        if (import.meta.env?.DEV) {
          console.log('[useAuthStore] logout() invoked. Clearing state.');
        }
        set({ user: null, accessToken: null, isAuthenticated: false });
      },

      switchRole: async (roleKey) => {
        if (!import.meta.env?.DEV || !OFFICIAL_SEED_ACCOUNTS) {
          return null;
        }
        const targetUser = OFFICIAL_SEED_ACCOUNTS[roleKey];
        console.log('[useAuthStore] switchRole() authenticating:', roleKey, targetUser.email);

        try {
          const res = await apiClient.post<{
            accessToken: string;
            userId?: string;
            email?: string;
            role?: User['role'];
          }>('/auth/login', {
            email: targetUser.email,
            password: targetUser.password,
          });
          if (!res.data?.accessToken) {
            return null;
          }
          const authenticatedUser: User = {
            ...targetUser,
            id: res.data.userId || targetUser.id,
            email: res.data.email || targetUser.email,
            role: res.data.role || targetUser.role,
          };
          authEpoch += 1;
          set({
            user: authenticatedUser,
            accessToken: res.data.accessToken,
            isAuthenticated: true,
          });
          return authenticatedUser;
        } catch (err) {
          console.warn('[useAuthStore] Could not authenticate demo account:', err);
          return null;
        }
      },
    }),
    {
      name: 'danasea_auth_storage',
      // Never persist unauthenticated pending OTP tokens to localStorage
      partialize: (state) => ({
        user: state.isAuthenticated ? state.user : null,
        isAuthenticated: state.isAuthenticated,
        accessToken: state.isAuthenticated ? state.accessToken : null,
      }),
    }
  )
);
