import { apiClient } from './apiClient';
import type { ReviewResponse, PageResponse } from './reviewService';

export interface AdminReviewQueryParams {
  page?: number;
  size?: number;
  isFlagged?: boolean;
  isVisible?: boolean;
  serviceId?: string;
  vendorId?: string;
  sort?: string;
}

export interface UpdateReviewVisibilityPayload {
  isVisible: boolean;
  note?: string | null;
}

export const adminReviewService = {
  async getReviews(params?: AdminReviewQueryParams): Promise<PageResponse<ReviewResponse>> {
    const query: Record<string, string | number | boolean> = {
      page: params?.page ?? 0,
      size: params?.size ?? 20,
      sort: params?.sort ?? 'createdAt,DESC',
    };
    if (params?.isFlagged !== undefined) query.isFlagged = params.isFlagged;
    if (params?.isVisible !== undefined) query.isVisible = params.isVisible;
    if (params?.serviceId) query.serviceId = params.serviceId;
    if (params?.vendorId) query.vendorId = params.vendorId;

    const response = await apiClient.get<PageResponse<ReviewResponse>>('/admin/reviews', { params: query });
    return response.data;
  },

  async updateVisibility(id: string, payload: UpdateReviewVisibilityPayload): Promise<ReviewResponse> {
    const response = await apiClient.patch<ReviewResponse>(
      `/admin/reviews/${encodeURIComponent(id)}/visibility`,
      payload,
    );
    return response.data;
  },
};
