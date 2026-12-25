import { apiClient } from './apiClient';

export interface ActiveFlashSaleBackendPayload {
  flashSaleId: string;
  serviceId: string;
  serviceOptionId: string;
  serviceName: string;
  serviceImage?: string;
  originalPrice: number;
  salePrice: number;
  actualDiscountAmount?: number;
  actualDiscountPercent?: number;
  startsAt: string;
  endsAt: string;
  remainingQuota: number;
  maxPerUser?: number | null;
  availability: string;
  currency: string;
}

export interface ActiveFlashSaleItem {
  id: string;
  flashSaleId: string;
  serviceId: string;
  serviceOptionId: string;
  serviceName: string;
  originalPrice: number;
  salePrice: number;
  discountPercentage: number;
  actualDiscountAmount?: number;
  remainingQuota: number;
  availability: string;
  currency: string;
  stockAllocated: number;
  stockSold: number;
  maxPerUser?: number | null;
  startTime: string;
  endTime: string;
  imageUrl?: string;
  location?: string;
}

export const flashSaleService = {
  getActiveFlashSales: async (): Promise<ActiveFlashSaleItem[]> => {
    const response = await apiClient.get<ActiveFlashSaleBackendPayload[]>('/flash-sales/active');
    const rawItems = response.data || [];
    return rawItems.map((item) => ({
      id: item.flashSaleId,
      flashSaleId: item.flashSaleId,
      serviceId: item.serviceId,
      serviceOptionId: item.serviceOptionId,
      serviceName: item.serviceName,
      originalPrice: item.originalPrice,
      salePrice: item.salePrice,
      discountPercentage: Math.round(item.actualDiscountPercent ?? 0),
      actualDiscountAmount: item.actualDiscountAmount,
      remainingQuota: item.remainingQuota ?? 0,
      availability: item.availability,
      currency: item.currency,
      stockAllocated: item.remainingQuota ?? 0,
      stockSold: 0,
      maxPerUser: item.maxPerUser ?? null,
      startTime: item.startsAt,
      endTime: item.endsAt,
      imageUrl: item.serviceImage,
    }));
  },
};
