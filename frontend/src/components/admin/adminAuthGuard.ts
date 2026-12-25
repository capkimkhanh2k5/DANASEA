export type AdminAuthAccessResult =
  | { allowed: true; reason: 'admin' }
  | { allowed: false; reason: 'unauthenticated' }
  | { allowed: false; reason: 'forbidden'; role: string };

export interface AdminAuthContext {
  user: { role?: string; fullName?: string; email?: string } | null;
  isAuthenticated: boolean;
  token?: string | null;
}

/**
 * Đánh giá quyền truy cập phân hệ Quản trị viên (/admin/*).
 */
export function evaluateAdminAccess({
  user,
  isAuthenticated,
  token,
}: AdminAuthContext): AdminAuthAccessResult {
  if (!user || !isAuthenticated || !token) {
    return { allowed: false, reason: 'unauthenticated' };
  }

  if (user.role === 'ADMIN') {
    return { allowed: true, reason: 'admin' };
  }

  return {
    allowed: false,
    reason: 'forbidden',
    role: user.role || 'CUSTOMER',
  };
}
