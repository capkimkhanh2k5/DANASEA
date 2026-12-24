import { useEffect, useState } from 'react';
import { apiClient } from '../../../services/apiClient';
import { useAuthStore } from '../../../store/useAuthStore';
import { loadAdminDashboard } from './dashboardData';
import type { DashboardData, DateRange } from './dashboardModel';

export function useAdminDashboard(range: DateRange) {
  const token = useAuthStore(state => state.accessToken);
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const userRole = useAuthStore(state => state.user?.role);
  const [revision, setRevision] = useState(0);

  const isRealAdmin = Boolean(isAuthenticated && token && !token.startsWith('mock_jwt_token_') && userRole === 'ADMIN');

  const key = `${range.from}/${range.to}/${revision}/${token}`;
  const [result, setResult] = useState<{ key: string; data?: DashboardData; error?: string; loadedAt?: Date }>({ key: '' });

  useEffect(() => {
    if (!isRealAdmin) return;
    const controller = new AbortController();
    async function load() {
      try {
        const data = await loadAdminDashboard((path, config) => apiClient.get(path, config), range, controller.signal);
        if (!controller.signal.aborted) setResult({ key, data, loadedAt: new Date() });
      } catch {
        if (!controller.signal.aborted) setResult({ key, error: 'Không thể tải bảng điều khiển. Vui lòng thử lại.' });
      }
    }
    void load();
    return () => controller.abort();
  }, [key, range, isRealAdmin]);

  const needsSession = !isRealAdmin;
  return {
    data: !needsSession && result.key === key ? result.data : undefined,
    loading: !needsSession && result.key !== key,
    error: needsSession ? 'Vui lòng đăng nhập bằng tài khoản Admin để xem dữ liệu hệ thống.' : result.key === key ? result.error : undefined,
    needsSession,
    loadedAt: result.key === key ? result.loadedAt : undefined,
    reload: () => setRevision(value => value + 1),
  };
}
