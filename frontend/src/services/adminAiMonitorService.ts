import axios from 'axios';
import { apiClient } from './apiClient';
import type {
  AiMonitorEventsResponse,
  AiMonitorOverview,
  AiMonitorProbeResponse,
  MonitorWindow,
} from '../types/adminAiMonitor';

export function getAdminAiMonitorError(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    const message = (err.response?.data as { message?: string } | undefined)?.message;
    if (status === 401 || status === 403) {
      return 'Bạn không có quyền truy cập bảng giám sát AI.';
    }
    if (status === 503) {
      return 'Dịch vụ giám sát AI tạm thời gián đoạn, vui lòng thử lại.';
    }
    if (message && message.trim().length > 0) {
      return message;
    }
  }
  return fallback;
}

export const adminAiMonitorService = {
  async getOverview(window: MonitorWindow = '24h'): Promise<AiMonitorOverview> {
    const response = await apiClient.get<AiMonitorOverview>('/admin/ai/monitor/overview', {
      params: { window },
      timeout: 12_000,
    });
    return response.data;
  },

  async getEvents(params: {
    limit?: number;
    status?: string;
    route?: string;
  } = {}): Promise<AiMonitorEventsResponse> {
    const query: Record<string, string | number> = {
      limit: params.limit ?? 50,
    };
    if (params.status && params.status.trim() !== '') {
      query.status = params.status.trim();
    }
    if (params.route && params.route.trim() !== '') {
      query.route = params.route.trim();
    }
    const response = await apiClient.get<AiMonitorEventsResponse>('/admin/ai/monitor/events', {
      params: query,
      timeout: 10_000,
    });
    return response.data;
  },

  async runProbe(includeCompletion = false): Promise<AiMonitorProbeResponse> {
    const response = await apiClient.post<AiMonitorProbeResponse>(
      '/admin/ai/monitor/probe',
      null,
      {
        params: { includeCompletion },
        timeout: 15_000,
      },
    );
    return response.data;
  },
};
