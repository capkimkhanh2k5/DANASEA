import { apiClient } from './apiClient';

export interface AdminWeatherAlert {
  id: string;
  serviceId: string | null;
  serviceName: string;
  slotId: string | null;
  slotDate: string;
  slotTime: string;
  isSafe: boolean | null;
  status: string;
  alertLevel: 'RED' | 'YELLOW' | 'GREEN' | string | null;
  warningMessage: string | null;
  evaluatedAt: string | null;
  affectedBookingsCount: number;
  peakWaveHeightM: number | null;
  peakWindSpeedKmh: number | null;
  peakWindGustKmh: number | null;
  peakOceanCurrentMs: number | null;
  minVisibilityM: number | null;
  severeWeatherCode: number | null;
}

export interface ResolveWeatherAlertPayload {
  action: 'CANCEL_AND_REFUND' | 'DISMISSED';
  resolutionNote?: string;
}

export interface ResolveWeatherAlertResponse {
  status: string;
  evaluationId: string;
  refundedOrdersCount?: number;
  refundRequestsCount?: number;
  message: string;
}

export const adminWeatherAlertService = {
  async listAlerts(includeResolved = false): Promise<AdminWeatherAlert[]> {
    const response = await apiClient.get<AdminWeatherAlert[]>('/admin/weather-alerts', {
      params: includeResolved ? { includeResolved: true } : undefined,
    });
    return response.data || [];
  },

  async resolveAlert(
    evaluationId: string,
    payload: ResolveWeatherAlertPayload,
  ): Promise<ResolveWeatherAlertResponse> {
    const response = await apiClient.post<ResolveWeatherAlertResponse>(
      `/admin/weather-alerts/${encodeURIComponent(evaluationId)}/resolve`,
      payload,
    );
    return response.data;
  },
};
