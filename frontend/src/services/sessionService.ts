import { useAuthStore } from '../store/useAuthStore';
import { authService } from './authService';
import { markManualLogout } from './sessionEvents';

/**
 * Sign out everywhere: revoke refresh token + clear the HttpOnly cookie on the server
 * (best effort), then always clear local state.
 */
export async function logoutSession(): Promise<void> {
  const { accessToken } = useAuthStore.getState();
  try {
    if (accessToken) {
      await authService.logout();
    }
  } finally {
    markManualLogout();
    useAuthStore.getState().logout();
  }
}

let profileSyncInFlight: Promise<void> | null = null;

/**
 * Pull the authoritative profile (/users/me) into the auth store so name, avatar,
 * role and verification status never drift from the database.
 */
export function syncProfile(): Promise<void> {
  const { isAuthenticated, accessToken } = useAuthStore.getState();
  if (!isAuthenticated || !accessToken) return Promise.resolve();

  if (!profileSyncInFlight) {
    profileSyncInFlight = authService
      .getMyProfile()
      .then((profile) => {
        const { user, updateUser } = useAuthStore.getState();
        if (!user || user.id !== profile.id) return; // account switched meanwhile
        updateUser({
          email: profile.email,
          role: profile.role,
          fullName: profile.fullName || user.fullName,
          phone: profile.phone ?? '',
          avatarUrl: profile.avatarUrl || user.avatarUrl || '',
          isEmailVerified: profile.isEmailVerified,
          locale: profile.locale || user.locale,
        });
      })
      .catch(() => {
        // Non-fatal: keep the cached user. 401s are handled by apiClient (refresh/expire).
      })
      .finally(() => {
        profileSyncInFlight = null;
      });
  }
  return profileSyncInFlight;
}
