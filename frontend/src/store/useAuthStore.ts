import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User } from '../types';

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
}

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
          if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('danasea:auth-logout'));
          }
        }
        if (import.meta.env?.DEV) {
          console.log('[useAuthStore] logout() invoked. Clearing state.');
        }
        set({ user: null, accessToken: null, isAuthenticated: false });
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
