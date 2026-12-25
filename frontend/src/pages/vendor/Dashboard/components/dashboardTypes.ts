import type { EarlyDispatchSuggestion } from "../../../../types/vendorOrder";
import type { RatingBarBucket } from "../../utils/vendorAnalyticsHelpers";

export type VendorDashboardDateRange = "TODAY" | "WEEK" | "MONTH";

export interface OperationSlot {
  id: string;
  time: string;
  startMinutes: number;
  title: string;
  location: string;
  booked: number;
  capacity: number;
  status: "RUNNING" | "UPCOMING" | "FULL" | "COMPLETED";
}

export interface VendorFinancialSummary {
  net: number;
  gross: number;
  platformFee: number;
  commissionRatePct: number;
  completed: number;
  completionRate: number;
  aov: number;
}

export interface VendorCustomerMetrics {
  title: string;
  totalBooked: number;
  totalCapacity: number;
  occupancyRate: number;
  checkedIn: number;
  pending: number;
  orderCount: number;
}

export interface VendorSlotSummary {
  total: number;
  running: number;
  upcoming: number;
  full: number;
}

export interface FleetStats {
  total: number;
  operational: number | null;
  maintenance: number | null;
  inspection: number | null;
  jetskiReady: number;
  jetskiTotal: number;
  boatReady: number;
  boatTotal: number;
}

export interface ReviewSummaryStats {
  avgRating: number;
  count: number;
  responseRate: number;
  buckets: RatingBarBucket[];
}

export interface PromotionSummaryStats {
  activeCount: number;
  totalCount: number;
  usedCount: number;
}

export interface DisputeSummaryStats {
  openCount: number;
  totalCount: number;
  resolvedRate: number;
}

export interface CheckinModalResult {
  success: boolean;
  message: string;
  details?: {
    subOrderId?: string;
    serviceId?: string;
    verifiedAt?: string;
    earlyDispatchSuggestion?: EarlyDispatchSuggestion | null;
  };
}
