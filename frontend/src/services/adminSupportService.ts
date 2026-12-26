import { apiClient } from './apiClient';

export type AdminSupportStatus =
  | 'WAITING_REVIEW'
  | 'IN_REVIEW'
  | 'RESOLVED'
  | 'DECLINED'
  | 'CANCELLED';

export interface AdminSupportRequest {
  id: string;
  ownerId: string;
  orderId: string;
  kind: 'HANDOFF' | 'CHANGE_REQUEST' | string;
  message: string;
  desiredDate?: string | null;
  desiredSlotId?: string | null;
  status: AdminSupportStatus;
  version: number;
  idempotencyKey?: string;
  requestHash?: string;
  createdAt: string;
  updatedAt: string;
  processingMode?: string;
  financialActionPerformed?: boolean;
  inventoryReserved?: boolean;
  responseNote?: string | null;
  handledBy?: string | null;
  handledAt?: string | null;
}

export interface HandleSupportRequestPayload {
  expectedVersion: number;
  status: 'IN_REVIEW' | 'RESOLVED' | 'DECLINED';
  responseNote: string;
}

export const adminSupportService = {
  async listSupportRequests(
    status: AdminSupportStatus = 'WAITING_REVIEW',
    limit = 50,
  ): Promise<AdminSupportRequest[]> {
    const response = await apiClient.get<AdminSupportRequest[]>('/admin/support/requests', {
      params: { status, limit },
    });
    return response.data || [];
  },

  async getSupportRequest(id: string): Promise<AdminSupportRequest> {
    const response = await apiClient.get<AdminSupportRequest>(
      `/admin/support/requests/${encodeURIComponent(id)}`,
    );
    return response.data;
  },

  async handleSupportRequest(
    id: string,
    payload: HandleSupportRequestPayload,
  ): Promise<AdminSupportRequest> {
    const response = await apiClient.post<AdminSupportRequest>(
      `/admin/support/requests/${encodeURIComponent(id)}/handle`,
      payload,
    );
    return response.data;
  },
};
