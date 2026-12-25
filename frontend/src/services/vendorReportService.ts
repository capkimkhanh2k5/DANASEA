import { apiClient } from './apiClient';

export interface ReportAlertDto {
  level?: string;
  severity?: string;
  issueType?: string;
  vendorId?: string;
  businessName?: string;
  message: string;
  count?: number;
  metricValue?: number;
}

export interface VendorDashboardResponse {
  totalRevenue: number;
  netPayout: number;
  newOrders: number;
  completedOrders: number;
  completionRate: number;
  cancellationRate: number;
  alerts: ReportAlertDto[];
}

export interface RevenueReportItemDto {
  periodKey: string;
  gmv: number;
  discountAmount: number;
  collectedCash: number;
  refunds: number;
  platformCommission: number;
  netVendorPayout: number;
  orderCount: number;
}

export interface RevenueReportResponseDto {
  items: RevenueReportItemDto[];
  timeRange: { from: string; to: string };
}

export interface BookingReportItemDto {
  periodKey: string;
  totalOrders: number;
  completedOrders: number;
  inProgressOrders?: number;
  cancelledOrders: number;
  cancellationReasonBreakdown: Record<string, number>;
  unknownCancellationCount?: number;
  cancellationRate?: number;
  completionRate?: number;
}

export interface BookingReportResponseDto {
  items: BookingReportItemDto[];
  timeRange: { from: string; to: string };
}

export interface VendorBreakdownSummaryDto {
  totalGmv: number;
  collectedCash: number;
  platformCommission: number;
  refunds: number;
  netPayout: number;
  totalBookedSeats: number;
  totalCapacity: number;
  overallOccupancyRate: number;
  checkedInCount: number;
  noShowCount: number;
  paidOrderCount: number;
  cancelledOrderCount: number;
  noShowRate?: number;
  earlyDispatchedCount?: number;
}

export interface ServiceBreakdownItemDto {
  serviceId: string;
  serviceName: string;
  status: string;
  revenue: number;
  netPayout: number;
  paidOrderCount: number;
  cancelledCount: number;
  cancellationRate: number;
  bookedSeats: number;
  totalCapacity: number;
  occupancyRate: number;
  viewCount: number;
  avgRating: number | null;
  ratingCount: number;
  conversionRate: number;
  noShowCount: number;
}

export interface ShiftBucketItemDto {
  id: string;
  shortLabel: string;
  rangeLabel: string;
  orders: number;
  revenue: number;
  sharePercent: number;
}

export interface HourlySlotItemDto {
  slotTime: string;
  label: string;
  bookedSeats: number;
  capacity: number;
  occupancyRate: number;
  orders: number;
  revenue: number;
}

export interface VendorBreakdownResponseDto {
  summary: VendorBreakdownSummaryDto;
  serviceBreakdown: ServiceBreakdownItemDto[];
  shiftBuckets: ShiftBucketItemDto[];
  hourlySlots: HourlySlotItemDto[];
  timeRange: { from: string; to: string };
}

export interface VendorCashflowItemDto {
  id: string;
  subOrderCode: string;
  serviceId: string | null;
  serviceName: string;
  bookingDate: string;
  createdAt: string | null;
  quantity: number;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
  cashStatus: 'AVAILABLE' | 'ESCROW' | 'REFUNDED';
  orderStatus: string;
}

export interface VendorCashflowResponseDto {
  items: VendorCashflowItemDto[];
  timeRange: { from: string; to: string };
}

export const vendorReportService = {
  /**
   * GET /api/vendor/dashboard?from=&to=
   */
  async getVendorDashboard(from?: string, to?: string): Promise<VendorDashboardResponse> {
    const params: Record<string, string> = {};
    if (from) params.from = from;
    if (to) params.to = to;
    const response = await apiClient.get<VendorDashboardResponse>('/vendor/dashboard', { params });
    return response.data;
  },

  /**
   * GET /api/vendor/reports/revenue
   */
  async getRevenueReport(from: string, to: string, groupBy = 'day'): Promise<RevenueReportResponseDto> {
    const response = await apiClient.get<RevenueReportResponseDto>('/vendor/reports/revenue', {
      params: { from, to, groupBy },
    });
    return response.data;
  },

  /**
   * GET /api/vendor/reports/bookings
   */
  async getBookingReport(from: string, to: string, groupBy = 'day'): Promise<BookingReportResponseDto> {
    const response = await apiClient.get<BookingReportResponseDto>('/vendor/reports/bookings', {
      params: { from, to, groupBy },
    });
    return response.data;
  },

  /**
   * GET /api/vendor/reports/breakdown
   */
  async getBreakdownReport(from: string, to: string): Promise<VendorBreakdownResponseDto> {
    const response = await apiClient.get<VendorBreakdownResponseDto>('/vendor/reports/breakdown', {
      params: { from, to },
    });
    return response.data;
  },

  /**
   * GET /api/vendor/reports/cashflow
   */
  async getCashflowLedger(from: string, to: string): Promise<VendorCashflowResponseDto> {
    const response = await apiClient.get<VendorCashflowResponseDto>('/vendor/reports/cashflow', {
      params: { from, to },
    });
    return response.data;
  },

  /**
   * GET /api/vendor/reports/export
   * Tải xuống file CSV/Excel báo cáo đối soát doanh thu hoặc đơn hàng
   */
  async exportReport(type: 'revenue' | 'bookings', from: string, to: string, groupBy = 'day'): Promise<Blob> {
    const response = await apiClient.get('/vendor/reports/export', {
      params: { type, from, to, groupBy },
      responseType: 'blob',
    });
    return response.data;
  },
};
