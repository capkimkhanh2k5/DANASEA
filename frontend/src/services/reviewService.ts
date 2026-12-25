import { apiClient } from './apiClient';

export interface CreateReviewRequest {
  rating: number;
  comment: string;
  images?: string[];
}

export interface UpdateReviewRequest {
  rating: number;
  comment: string;
  images?: string[];
}

export interface ReviewResponse {
  id: string;
  reviewCode?: string;
  subOrderId: string;
  customerId: string;
  customerName?: string;
  customerAvatar?: string;
  vendorId?: string;
  serviceId?: string;
  serviceName?: string;
  rating: number;
  comment: string;
  images?: string[];
  vendorReply?: string;
  vendorRepliedAt?: string;
  isFlagged?: boolean;
  isVisible?: boolean;
  flagReason?: string;
  moderationNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface FlagReviewResponse {
  id: string;
  isFlagged: boolean;
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

export const reviewService = {
  /**
   * Submit a review for a completed sub-order
   * POST /api/sub-orders/{id}/reviews
   */
  async createReview(subOrderId: string, request: CreateReviewRequest): Promise<ReviewResponse> {
    const response = await apiClient.post<ReviewResponse>(`/sub-orders/${subOrderId}/reviews`, request);
    return response.data;
  },

  /**
   * Update an existing review for a sub-order within 7 days
   * PUT /api/sub-orders/{id}/reviews
   */
  async updateReviewBySubOrder(subOrderId: string, request: UpdateReviewRequest): Promise<ReviewResponse> {
    const response = await apiClient.put<ReviewResponse>(`/sub-orders/${subOrderId}/reviews`, request);
    return response.data;
  },

  /**
   * Get public reviews for a specific service
   * GET /api/services/{id}/reviews
   */
  async getServiceReviews(serviceId: string, page = 0, size = 10): Promise<PageResponse<ReviewResponse>> {
    const response = await apiClient.get<PageResponse<ReviewResponse>>(`/services/${serviceId}/reviews`, {
      params: { page, size },
    });
    return response.data;
  },

  /**
   * Get reviews received by the authenticated vendor
   * GET /api/vendor/reviews
   */
  async getVendorReviews(page = 0, size = 10): Promise<PageResponse<ReviewResponse>> {
    const response = await apiClient.get<PageResponse<ReviewResponse>>('/vendor/reviews', {
      params: { page, size },
    });
    return response.data;
  },

  /**
   * Reply to a review as a vendor
   * POST /api/vendor/reviews/{id}/reply
   */
  async replyVendorReview(reviewId: string, reply: string): Promise<ReviewResponse> {
    const response = await apiClient.post<ReviewResponse>(`/vendor/reviews/${reviewId}/reply`, {
      reply,
    });
    return response.data;
  },

  /**
   * Get reviews submitted by the authenticated customer
   * GET /api/customer/reviews
   */
  async getCustomerReviews(page = 0, size = 50): Promise<PageResponse<ReviewResponse>> {
    const response = await apiClient.get<PageResponse<ReviewResponse>>('/customer/reviews', {
      params: { page, size },
    });
    return response.data;
  },

  /**
   * Get review for a specific sub-order
   * GET /api/sub-orders/{id}/reviews
   */
  async getReviewBySubOrder(subOrderId: string): Promise<ReviewResponse | null> {
    try {
      const response = await apiClient.get<ReviewResponse>(`/sub-orders/${subOrderId}/reviews`);
      return response.data;
    } catch {
      return null;
    }
  },

  /**
   * Flag an inappropriate review for moderation
   * POST /api/reviews/{id}/flag
   */
  async flagReview(reviewId: string, reason: string): Promise<FlagReviewResponse> {
    const response = await apiClient.post<FlagReviewResponse>(
      `/reviews/${encodeURIComponent(reviewId)}/flag`,
      { reason }
    );
    return response.data;
  },
};
