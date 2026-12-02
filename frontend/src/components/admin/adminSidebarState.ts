export const ADMIN_SIDEBAR_STORAGE_KEY = 'danasea_admin_sidebar_pinned';

export interface SidebarStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Reads persisted desktop sidebar expanded state from storage.
 */
export function readAdminSidebarExpanded(storage?: SidebarStorageLike | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(ADMIN_SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Persists desktop sidebar expanded state cleanly without throwing in restricted contexts.
 */
export function writeAdminSidebarExpanded(expanded: boolean, storage?: SidebarStorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(ADMIN_SIDEBAR_STORAGE_KEY, String(expanded));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function resolveDesktopSidebarWidth(expanded: boolean): 260 | 68 {
  return expanded ? 260 : 68;
}

export function resolveAdminSidebarExpanded(mobileOpen: boolean, desktopExpanded: boolean): boolean {
  return mobileOpen || desktopExpanded;
}
