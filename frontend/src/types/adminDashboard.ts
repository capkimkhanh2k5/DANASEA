// DANASEA Admin Dashboard Type Definitions
// Mapping directly to Backend DTOs & Domain Models:
// - com.danasea.backend.modules.report.presentation.dtos.AdminDashboardResponse
// - com.danasea.backend.modules.report.presentation.dtos.ReportAlertDto
// - com.danasea.backend.modules.report.domain.models.RevenueReportItem
// - com.danasea.backend.modules.report.domain.models.BookingReportItem
// - com.danasea.backend.modules.report.domain.models.VendorPerformanceItem

import type { AdminServiceResult } from './adminServiceApproval';
import type { DisputeResponse } from './adminDispute';
import type { AdminVendorResponse } from './adminVendor';
import type { SettlementResponse } from './adminSettlement';
import type { AdminOrderSummaryResponse } from './adminOrder';

// --- Backend Contract Types ---

export type AdminReportGroupBy = 'day' | 'week' | 'quarter' | 'year';
export type AdminExportReportType = 'revenue' | 'bookings' | 'vendors';

export type AlertIssueType =
  | 'HIGH_CANCELLATION'
  | 'OVERLOADED'
  | 'BADGE_AT_RISK'
  | 'LOW_RATING'
  | 'UNDERPERFORMING'
  | string;
export type AlertSeverity = 'HEALTHY' | 'INFO' | 'WARNING' | 'CRITICAL' | string;

export interface ReportAlertDto {
  vendorId?: string | null;
  businessName?: string | null;
  issueType: AlertIssueType;
  severity: AlertSeverity;
  message: string;
  metricValue: number;
}

export interface AdminDashboardResponse {
  status: string;
  totalRevenue: number;     // Gross Merchandise Value (GMV) across all bookings
  netPayout: number;        // Platform Commission / Sàn thực thu (legacy field)
  grossPlatformCommission?: number;
  flashSaleSubsidy?: number;
  platformVoucherSubsidy?: number;
  compensationVoucherAmount?: number;
  platformSubsidy?: number;
  netPlatformRevenue?: number;
  collectedCash?: number;
  totalRefunds?: number;
  newOrders: number;        // Total bookings in the time period
  completedOrders: number;  // Completed bookings
  inProgressOrders?: number;
  activeVendors?: number;
  activeServices?: number;
  pendingRefunds?: number;
  completionRate: number;   // Completed rate (%)
  cancellationRate: number; // Cancellation rate (%)
  vendorBadgeDistribution?: Record<string, number>;
  paymentProviderCounts?: Record<string, number>;
  paymentProviderAmounts?: Record<string, number>;
  totalPaymentAttempts?: number;
  failedPaymentCount?: number;
  paymentFailureRate?: number;
  expiredHoldCount?: number;
  pendingRiskCasesCount?: number;
  alerts: ReportAlertDto[]; // Real-time anomaly alerts
}

export interface RevenueReportItem {
  periodKey: string;
  gmv: number;
  discountAmount: number;
  collectedCash: number;
  refunds: number;
  platformCommission: number;
  netVendorPayout: number;
  orderCount: number;
  vendorDiscountAmount?: number;
  flashSaleSubsidy?: number;
  platformVoucherSubsidy?: number;
  compensationVoucherAmount?: number;
  platformSubsidy?: number;
  netPlatformRevenue?: number;
}

export interface RevenueReportResponse {
  items: RevenueReportItem[];
  timeRange: {
    from: string;
    to: string;
  };
}

export interface BookingReportItem {
  periodKey: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  inProgressOrders?: number;
  unknownCancellationCount?: number;
  cancellationReasonBreakdown: Record<string, number>;
}

export interface BookingReportResponse {
  items: BookingReportItem[];
  timeRange: {
    from: string;
    to: string;
  };
}

export interface VendorPerformanceItem {
  vendorId: string;
  businessName: string;
  badgeTier?: 'NONE' | 'VERIFIED' | 'TOP_RATED';
  revenue: number;
  netPayout: number;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  cancellationRate: number;
  slotOccupancyRate: number;
  rating: number;
  ratingCount: number;
  severity: AlertSeverity;
  issues: AlertIssueType[];
}

export interface VendorPerformanceResponse {
  items: VendorPerformanceItem[];
  timeRange: {
    from: string;
    to: string;
  };
}

// --- Query Parameters ---

export interface AdminDashboardQueryParams {
  from?: string; // YYYY-MM-DD
  to?: string;   // YYYY-MM-DD
  vendorId?: string;
}

export interface ReportQueryParams {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
  groupBy?: AdminReportGroupBy;
  vendorId?: string;
}

// --- Normalized Models for UI Agent Coordination ---

export interface DashboardOperationalCounts {
  pendingServicesCount: number;
  openDisputesCount: number;
  pendingVendorsCount: number;
  pendingPayoutsCount: number;
  totalUrgentCount: number;  // pendingServicesCount + openDisputesCount
  totalPendingCount: number; // pendingServicesCount + openDisputesCount + pendingVendorsCount + pendingPayoutsCount
}

export type DashboardActionType = 'services' | 'disputes' | 'vendors' | 'payouts';

export interface DashboardActionItem {
  id: string;
  type: DashboardActionType;
  title: string;
  subtitle: string;
  tag: string;
  tagVariant: 'warning' | 'danger' | 'info' | 'neutral' | 'success';
  link: string;
  actionLabel: string;
  timestamp?: string;
  raw: AdminServiceResult | DisputeResponse | AdminVendorResponse | SettlementResponse;
}

export interface DashboardRecentOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  status: string;
  paymentStatus: string;
  totalAmount: number;
  discountAmount: number;
  createdAt: string;
  raw?: AdminOrderSummaryResponse;
}

export interface DashboardOverviewData {
  metrics: AdminDashboardResponse | null;
  counts: DashboardOperationalCounts;
  actionItems: DashboardActionItem[];
  recentOrders: DashboardRecentOrder[];
  lastUpdated: Date;
}
