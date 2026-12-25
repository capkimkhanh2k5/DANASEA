import { apiClient } from './apiClient';
import type { BadgeTier } from '../types';
import type { SettlementStatus } from './vendorSettlementService';

export interface EligibleSettlementPayout {
  settlementId: string;
  periodStart: string;
  periodEnd: string;
  grossAmount: number;
  commissionAmount: number;
  netPayableAmount: number;
  alreadyRequestedAmount: number;
  alreadyPaidAmount: number;
  remainingEligibleBalance: number;
  status: SettlementStatus;
}

export interface PayoutRequestItem {
  id: string;
  payoutCode?: string | null;
  vendorId: string;
  settlementId: string;
  amount: number;
  status: 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';
  processedBy?: string | null;
  processedAt?: string | null;
  rejectionReason?: string | null;
  bankReference?: string | null;
  adminNote?: string | null;
  note?: string | null;
  vendorNote?: string | null;
  vendorBadgeTier?: BadgeTier | null;
  createdAt: string;
  updatedAt: string;
}

export interface PayoutRequestDetailResponse extends Omit<PayoutRequestItem, 'vendorBadgeTier'> {
  vendorName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
  periodStart?: string;
  periodEnd?: string;
  settlementNetPayableAmount?: number;
  settlementStatus?: SettlementStatus;
}

export interface SpringPage<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

export interface CreatePayoutRequestPayload {
  settlementId: string;
  amount: number;
  note?: string;
}

export const vendorPayoutService = {
  /**
   * Get settlements with remaining eligible balance for withdrawal
   */
  async getEligibleSettlements(): Promise<EligibleSettlementPayout[]> {
    const res = await apiClient.get<EligibleSettlementPayout[]>('/vendor/payout-requests/eligible-settlements');
    return res.data || [];
  },

  /**
   * Get vendor payout requests with pagination
   */
  async getPayoutRequests(
    status?: string,
    page = 0,
    size = 20,
    settlementId?: string
  ): Promise<SpringPage<PayoutRequestItem>> {
    const params: Record<string, string | number> = { page, size };
    if (status && status !== 'ALL') params.status = status;
    if (settlementId) params.settlementId = settlementId;
    const res = await apiClient.get<SpringPage<PayoutRequestItem>>('/vendor/payout-requests', { params });
    return res.data;
  },

  /**
   * Create a new payout request
   */
  async createPayoutRequest(payload: CreatePayoutRequestPayload): Promise<PayoutRequestItem> {
    const res = await apiClient.post<PayoutRequestItem>('/vendor/payout-requests', payload);
    return res.data;
  },

  /**
   * Get payout request detail
   */
  async getPayoutRequestDetail(id: string): Promise<PayoutRequestDetailResponse> {
    const res = await apiClient.get<PayoutRequestDetailResponse>(`/vendor/payout-requests/${encodeURIComponent(id)}`);
    return res.data;
  },
};
