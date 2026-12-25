import { apiClient } from './apiClient';

export interface CreatePromotionRequest {
  code: string;
  scope: 'PLATFORM' | 'VENDOR';
  sponsorType?: string;
  vendorId?: string;
  categoryId?: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  maxUses?: number;
  maxUsesPerUser?: number;
  validFrom?: string;
  validTo?: string;
  isActive?: boolean;
  serviceId?: string;
}

export interface UpdatePromotionRequest extends Pick<CreatePromotionRequest,
  'discountValue' | 'minOrderAmount' | 'maxDiscountAmount' | 'maxUses' |
  'maxUsesPerUser' | 'validFrom' | 'validTo' | 'isActive'
> {
  clearMinOrderAmount?: boolean;
  clearMaxDiscountAmount?: boolean;
  clearMaxUsesPerUser?: boolean;
}

export interface PromotionResponse {
  id: string;
  code: string;
  scope: 'PLATFORM' | 'VENDOR';
  sponsorType?: string | null;
  vendorId?: string | null;
  serviceId?: string | null;
  categoryId?: string | null;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  maxUses?: number;
  usedCount?: number;
  maxUsesPerUser?: number;
  validFrom?: string;
  validTo?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  recipientCustomerId?: string | null;
  replacementSubOrderId?: string | null;
  compensationDisruptionId?: string | null;
}

export interface PromotionPageResponse {
  content: PromotionResponse[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

async function patchPromotion(id: string, payload: Partial<UpdatePromotionRequest>): Promise<PromotionResponse> {
  const { data } = await apiClient.patch<PromotionResponse>(`/vendor/discount-codes/${encodeURIComponent(id)}`, payload);
  return data;
}

export const vendorPromotionService = {
  async getPromotion(id: string): Promise<PromotionResponse> {
    const { data } = await apiClient.get<PromotionResponse>(`/vendor/discount-codes/${encodeURIComponent(id)}`);
    return data;
  },

  updatePromotion(id: string, payload: UpdatePromotionRequest) {
    return patchPromotion(id, payload);
  },

  /**
   * GET /api/vendor/discount-codes
   */
  async getPromotions(page = 0, size = 20): Promise<PromotionPageResponse> {
    const response = await apiClient.get<PromotionPageResponse>('/vendor/discount-codes', {
      params: { page, size },
    });
    return response.data;
  },

  /**
   * POST /api/vendor/discount-codes
   */
  async createPromotion(req: CreatePromotionRequest): Promise<PromotionResponse> {
    const response = await apiClient.post<PromotionResponse>('/vendor/discount-codes', req);
    return response.data;
  },

  /**
   * PATCH /api/vendor/discount-codes/{id}
   */
  updatePromotionStatus(id: string, isActive: boolean) {
    return patchPromotion(id, { isActive });
  },
};
