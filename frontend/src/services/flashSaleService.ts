import { apiClient } from './apiClient';
import { getFlashSaleQuantityLimit } from '../utils/servicePromotion';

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
  totalQuota?: number;
  maxPerUser?: number | null;
  userUsed?: number | null;
  userRemaining?: number | null;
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
  userUsed?: number | null;
  userRemaining?: number | null;
  startTime: string;
  endTime: string;
  imageUrl?: string;
  location?: string;
}

export const flashSaleService = {
  getActiveFlashSales: async (): Promise<ActiveFlashSaleItem[]> => {
    const response = await apiClient.get<ActiveFlashSaleBackendPayload[]>('/flash-sales/active');
    const rawItems = response.data || [];
    return rawItems.filter((item) => getFlashSaleQuantityLimit(item) > 0).map((item) => {
      const remainingQuota = Math.max(0, item.remainingQuota ?? 0);
      const totalQuota = Math.max(remainingQuota, item.totalQuota ?? remainingQuota);
      const stockSold = Math.max(0, totalQuota - remainingQuota);
      return {
        id: item.flashSaleId,
        flashSaleId: item.flashSaleId,
        serviceId: item.serviceId,
        serviceOptionId: item.serviceOptionId,
        serviceName: item.serviceName,
        originalPrice: item.originalPrice,
        salePrice: item.salePrice,
        discountPercentage: Math.round(item.actualDiscountPercent ?? 0),
        actualDiscountAmount: item.actualDiscountAmount,
        remainingQuota,
        availability: item.availability,
        currency: item.currency,
        stockAllocated: totalQuota,
        stockSold,
        maxPerUser: item.maxPerUser ?? null,
        userUsed: item.userUsed ?? null,
        userRemaining: item.userRemaining ?? null,
        startTime: item.startsAt,
        endTime: item.endsAt,
        imageUrl: item.serviceImage,
      };
    });
  },
};
