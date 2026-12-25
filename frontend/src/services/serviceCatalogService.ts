import { apiClient } from './apiClient';
import type { BadgeTier } from '../types';
import type { ServicePageResponse, ServiceDetailDto, StructuredSlotDto } from '../types/service';
import { flowLogger } from '../utils/flowLogger';

const GUEST_SESSION_STORAGE_KEY = 'danasea_guest_session_id';

export function getOrCreateGuestSessionId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return '';
  }
  const existing = window.localStorage.getItem(GUEST_SESSION_STORAGE_KEY);
  if (existing) return existing;
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(GUEST_SESSION_STORAGE_KEY, generated);
  return generated;
}

export interface RecentlyViewedItemDto {
  id: string;
  serviceId: string;
  serviceName: string;
  primaryImageUrl?: string | null;
  viewedAt?: string | null;
}

export interface PublicVendorProfileDto {
  id: string;
  businessName: string;
  address?: string | null;
  badgeTier?: BadgeTier | null;
  ratingAvg?: number | null;
  ratingCount?: number | null;
  activeServicesCount: number;
  vendorCode?: string | null;
}

export interface ServiceQueryParams {
  ids?: string[];
  page?: number;
  size?: number;
  categoryId?: string;
  keyword?: string;
  badgeTier?: BadgeTier;
  onSale?: boolean;
  sortBy?: 'recommended' | 'newest' | 'price_asc' | 'price_desc' | 'rating_desc' | 'views_desc';
  minPrice?: number;
  maxPrice?: number;
  date?: string;
  timeSlot?: string;
  guests?: number;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  dateTime?: string;
  participantCount?: number;
  vendorId?: string;
  minRating?: number;
}

interface RawSlotResponse {
  slotId: string;
  serviceId?: string;
  optionId?: string;
  date: string;
  startTime: string;
  endTime: string;
  price?: number;
  pricingUnit?: string;
  status?: string;
  availablePaxOrPackages?: number;
  capacity?: number;
  maxPaxPerPackage?: number;
  inventoryType?: string;
  bookable?: boolean;
}

export const serviceCatalogService = {
  /**
   * Fetch paginated published services from Backend
   */
  async getServices(params: ServiceQueryParams = {}): Promise<ServicePageResponse> {
    const query = {
      ...(params.ids?.length ? { ids: params.ids.join(',') } : {}),
      page: params.page ?? 0,
      size: params.size ?? 12,
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.keyword ? { keyword: params.keyword } : {}),
      ...(params.badgeTier ? { badgeTier: params.badgeTier } : {}),
      ...(params.onSale ? { onSale: true } : {}),
      ...(params.sortBy ? { sortBy: params.sortBy } : {}),
      ...(params.minPrice !== undefined ? { minPrice: params.minPrice } : {}),
      ...(params.maxPrice !== undefined ? { maxPrice: params.maxPrice } : {}),
      ...(params.date ? { date: params.date } : {}),
      ...(params.timeSlot ? { timeSlot: params.timeSlot } : {}),
      ...(params.guests !== undefined && params.guests > 0 ? { guests: params.guests } : {}),
      ...(params.lat !== undefined ? { lat: params.lat } : {}),
      ...(params.lng !== undefined ? { lng: params.lng } : {}),
      ...(params.radiusKm !== undefined ? { radiusKm: params.radiusKm } : {}),
      ...(params.dateTime ? { dateTime: params.dateTime } : {}),
      ...(params.participantCount !== undefined ? { participantCount: params.participantCount } : {}),
      ...(params.vendorId ? { vendorId: params.vendorId } : {}),
      ...(params.minRating !== undefined ? { minRating: params.minRating } : {}),
    };

    flowLogger.start({
      step: '01_CATALOG',
      stepName: 'Tải danh mục dịch vụ',
      operation: 'GET /api/services',
      payload: query,
    });

    try {
      const response = await apiClient.get<ServicePageResponse>('/services', { params: query });
      flowLogger.success(
        {
          step: '01_CATALOG',
          stepName: 'Tải danh mục dịch vụ',
          operation: 'GET /api/services',
        },
        { total: response.data.total, count: response.data.content?.length ?? 0 }
      );
      return response.data;
    } catch (err) {
      flowLogger.error(
        {
          step: '01_CATALOG',
          stepName: 'Tải danh mục dịch vụ',
          operation: 'GET /api/services',
          payload: query,
        },
        err
      );
      throw err;
    }
  },

  /**
   * Fetch public service detail by ID or SEO Slug from Backend
   * Follows EPIC-03 Discovery R2 specification
   */
  async getServiceDetail(idOrSlug: string, options?: { silent?: boolean; sessionId?: string }): Promise<ServiceDetailDto> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    const endpoint = isUuid
      ? `/services/${encodeURIComponent(idOrSlug)}`
      : `/services/by-slug/${encodeURIComponent(idOrSlug)}`;

    if (!options?.silent) {
      flowLogger.start({
        step: '02_DETAIL',
        stepName: 'Chi tiết dịch vụ',
        operation: `GET /api${endpoint}`,
        payload: { idOrSlug },
      });
    }

    try {
      const response = await apiClient.get<ServiceDetailDto>(endpoint, {
        silent: options?.silent,
        ...(options?.sessionId ? { headers: { 'X-Session-Id': options.sessionId } } : {}),
      });
      if (!options?.silent) {
        flowLogger.success(
          {
            step: '02_DETAIL',
            stepName: 'Chi tiết dịch vụ',
            operation: `GET /api${endpoint}`,
          },
          {
            id: response.data.id,
            name: response.data.name,
            optionsCount: response.data.options?.length ?? 0,
          }
        );
      }
      return response.data;
    } catch (err) {
      if (!options?.silent) {
        flowLogger.error(
          {
            step: '02_DETAIL',
            stepName: 'Chi tiết dịch vụ',
            operation: `GET /api${endpoint}`,
            payload: { idOrSlug },
          },
          err
        );
      }
      throw err;
    }
  },

  /**
   * Fetch available service slots by service ID and option ID
   */
  async getServiceSlots(
    serviceId: string,
    params: { optionId?: string; from?: string; to?: string; quantity?: number; allowSplit?: boolean } = {}
  ): Promise<StructuredSlotDto[]> {
    const slotParams = {
      ...(params.optionId ? { optionId: params.optionId } : {}),
      ...(params.from ? { from: params.from } : {}),
      ...(params.to ? { to: params.to } : {}),
      ...(params.quantity !== undefined ? { quantity: params.quantity } : {}),
      ...(params.allowSplit !== undefined ? { allowSplit: params.allowSplit } : {}),
    };

    flowLogger.start({
      step: '02_DETAIL',
      stepName: 'Nạp danh sách ca giờ (Slots)',
      operation: `GET /api/services/${serviceId}/slots`,
      payload: { serviceId, ...slotParams },
    });

    try {
      const response = await apiClient.get<RawSlotResponse[]>(`/services/${encodeURIComponent(serviceId)}/slots`, {
        params: slotParams,
      });

      const slots: StructuredSlotDto[] = (response.data || []).map((slot) => {
        const available = slot.availablePaxOrPackages ?? slot.capacity ?? 0;
        return {
          slotId: slot.slotId,
          date: slot.date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          capacity: slot.capacity ?? available,
          availableCapacity: available,
          price: slot.price ?? 0,
          optionId: slot.optionId,
          pricingUnit: slot.pricingUnit,
          maxPaxPerPackage: slot.maxPaxPerPackage,
          inventoryType: slot.inventoryType,
          bookable: slot.bookable ?? slot.status === 'OPEN',
        };
      });

      flowLogger.success(
        {
          step: '02_DETAIL',
          stepName: 'Nạp danh sách ca giờ (Slots)',
          operation: `GET /api/services/${serviceId}/slots`,
        },
        { totalSlotsFound: slots.length, bookableSlots: slots.filter((s) => s.bookable).length }
      );

      return slots;
    } catch (err) {
      flowLogger.error(
        {
          step: '02_DETAIL',
          stepName: 'Nạp danh sách ca giờ (Slots)',
          operation: `GET /api/services/${serviceId}/slots`,
          payload: { serviceId, ...slotParams },
        },
        err
      );
      throw err;
    }
  },

  /**
   * Fetch recently viewed services for the current user or guest session
   * GET /api/recently-viewed
   */
  async getRecentlyViewed(): Promise<RecentlyViewedItemDto[]> {
    const sessionId = getOrCreateGuestSessionId();
    const response = await apiClient.get<RecentlyViewedItemDto[]>('/recently-viewed', {
      ...(sessionId ? { headers: { 'X-Session-Id': sessionId } } : {}),
    });
    return response.data || [];
  },

  /**
   * Fetch public vendor profile summary
   * GET /api/vendors/{id}
   */
  async getPublicVendorProfile(vendorId: string): Promise<PublicVendorProfileDto> {
    const response = await apiClient.get<PublicVendorProfileDto>(
      `/vendors/${encodeURIComponent(vendorId)}`
    );
    return response.data;
  },

  /**
   * Fetch public services owned by a vendor
   * GET /api/vendors/{id}/services
   */
  async getPublicVendorServices(
    vendorId: string,
    params: { sortBy?: string; page?: number; size?: number } = {}
  ): Promise<ServicePageResponse> {
    const response = await apiClient.get<ServicePageResponse>(
      `/vendors/${encodeURIComponent(vendorId)}/services`,
      { params }
    );
    return response.data;
  },
};
