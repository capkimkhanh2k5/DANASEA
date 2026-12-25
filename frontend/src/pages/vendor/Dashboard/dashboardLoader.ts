import {
  vendorReportService,
  type BookingReportItemDto,
  type RevenueReportItemDto,
  type VendorBreakdownResponseDto,
  type VendorDashboardResponse,
} from "../../../services/vendorReportService";
import { vendorService } from "../../../services/vendorService";
import { reviewService } from "../../../services/reviewService";
import { vendorEquipmentService } from "../../../services/vendorEquipmentService";
import { vendorPromotionService, type PromotionResponse } from "../../../services/vendorPromotionService";
import { disputeService } from "../../../services/disputeService";
import type { VendorServiceSlotDto } from "../../../types/vendorService";
import {
  computePreviousRange,
  formatVietnamIsoDate,
  getPresetDateRange,
} from "../../../utils/analyticsDateRange";
import {
  buildRatingDistribution5To1,
  clampOccupancyRate,
  parseTimeToMinutes,
} from "../utils/vendorAnalyticsHelpers";
import type {
  DisputeSummaryStats,
  FleetStats,
  OperationSlot,
  PromotionSummaryStats,
  ReviewSummaryStats,
  VendorDashboardDateRange,
} from "./components/dashboardTypes";

export interface LoadedVendorDashboardPayload {
  metrics: VendorDashboardResponse | null;
  prevMetrics: VendorDashboardResponse | null;
  breakdown: VendorBreakdownResponseDto | null;
  revenueItems: RevenueReportItemDto[];
  bookingItems: BookingReportItemDto[];
  slots: OperationSlot[];
  fleetStats: FleetStats;
  reviewStats: ReviewSummaryStats;
  promotionsList: PromotionResponse[];
  promotionStats: PromotionSummaryStats;
  disputeStats: DisputeSummaryStats;
  loadError: string | null;
  failedSections: string[];
}

export function resolveVendorRangeDates(range: VendorDashboardDateRange) {
  if (range === "WEEK") return getPresetDateRange("7d");
  if (range === "MONTH") {
    const to = formatVietnamIsoDate();
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  return getPresetDateRange("today");
}

export async function fetchVendorDashboardPayload(
  selectedRange: VendorDashboardDateRange,
  todayStr: string,
): Promise<LoadedVendorDashboardPayload> {
  const currentRange = resolveVendorRangeDates(selectedRange);
  const prevRange = computePreviousRange(currentRange);

  const [
    dashRes,
    prevDashRes,
    revRes,
    bookRes,
    breakdownRes,
    eqRes,
    reviewsRes,
    promoRes,
    disputeRes,
    servicesRes,
  ] = await Promise.allSettled([
    vendorReportService.getVendorDashboard(currentRange.from, currentRange.to),
    vendorReportService.getVendorDashboard(prevRange.from, prevRange.to),
    vendorReportService.getRevenueReport(currentRange.from, currentRange.to, "day"),
    vendorReportService.getBookingReport(currentRange.from, currentRange.to, "day"),
    vendorReportService.getBreakdownReport(currentRange.from, currentRange.to),
    vendorEquipmentService.getEquipment(),
    reviewService.getVendorReviews(0, 100),
    vendorPromotionService.getPromotions(0, 20),
    disputeService.getVendorDisputes(undefined, 0, 20),
    vendorService.getMyServices(),
  ]);

  const loadError =
    dashRes.status === "rejected" &&
    revRes.status === "rejected" &&
    breakdownRes.status === "rejected"
      ? "Không thể tải dữ liệu tổng quan vận hành. Vui lòng kiểm tra kết nối và thử lại."
      : null;

  const sectionChecks: Array<[PromiseSettledResult<unknown>, string]> = [
    [dashRes, "Tổng quan"],
    [revRes, "Doanh thu"],
    [bookRes, "Đơn đặt chỗ"],
    [breakdownRes, "Phân tích ca"],
    [eqRes, "Thiết bị"],
    [reviewsRes, "Đánh giá"],
    [promoRes, "Khuyến mãi"],
    [disputeRes, "Khiếu nại"],
    [servicesRes, "Dịch vụ"],
  ];
  const failedSections = sectionChecks
    .filter(([res]) => res.status === "rejected")
    .map(([, label]) => label);

  const equipment = eqRes.status === "fulfilled" ? eqRes.value || [] : [];
  const operational = equipment.filter(
    (i) => !("status" in i) || (i as { status?: string }).status === "OPERATIONAL",
  ).length;
  const maintenance = equipment.filter(
    (i) => "status" in i && (i as { status?: string }).status === "MAINTENANCE",
  ).length;
  const jetskis = equipment.filter(
    (i) => i.compatibilityGroup === "JET_SKI" || i.name.toLowerCase().includes("mô tô"),
  );
  const boats = equipment.filter(
    (i) => i.compatibilityGroup === "SPEEDBOAT" || i.name.toLowerCase().includes("cano"),
  );
  const fleetStats: FleetStats = {
    total: equipment.length,
    operational,
    maintenance,
    inspection: Math.max(0, equipment.length - operational - maintenance),
    jetskiReady: jetskis.filter(
      (j) => !("status" in j) || (j as { status?: string }).status !== "MAINTENANCE",
    ).length,
    jetskiTotal: jetskis.length,
    boatReady: boats.filter(
      (b) => !("status" in b) || (b as { status?: string }).status !== "MAINTENANCE",
    ).length,
    boatTotal: boats.length,
  };

  const reviews = reviewsRes.status === "fulfilled" && reviewsRes.value?.content ? reviewsRes.value.content : [];
  const avg = reviews.length > 0 ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;
  const replied = reviews.filter((r) => Boolean(r.vendorReply)).length;
  const reviewStats: ReviewSummaryStats = {
    avgRating: Math.round(avg * 10) / 10,
    count: reviews.length,
    responseRate: reviews.length > 0 ? Math.round((replied / reviews.length) * 100) : 0,
    buckets: buildRatingDistribution5To1(reviews.map((r) => r.rating)),
  };

  const promotionsList = promoRes.status === "fulfilled" && promoRes.value?.content ? promoRes.value.content : [];
  const promotionStats: PromotionSummaryStats = {
    activeCount: promotionsList.filter((p) => p.isActive).length,
    totalCount: promotionsList.length,
    usedCount: promotionsList.reduce((sum, p) => sum + (p.usedCount || 0), 0),
  };

  const disputes = disputeRes.status === "fulfilled" && disputeRes.value?.content ? disputeRes.value.content : [];
  const openCount = disputes.filter((d) => d.status === "OPEN" || d.status === "UNDER_REVIEW").length;
  const disputeStats: DisputeSummaryStats = {
    openCount,
    totalCount: disputes.length,
    resolvedRate: disputes.length > 0 ? Math.round(((disputes.length - openCount) / disputes.length) * 100) : 100,
  };

  const servicesList = servicesRes.status === "fulfilled" ? servicesRes.value || [] : [];
  const slots: OperationSlot[] = [];
  if (servicesList.length > 0) {
    let failedSlotServices = 0;
    const slotResults = await Promise.all(
      servicesList.map(async (srv) => {
        try {
          const list = await vendorService.getSlots(srv.id);
          return { srv, list: list || [] };
        } catch {
          failedSlotServices += 1;
          return { srv, list: [] as VendorServiceSlotDto[] };
        }
      }),
    );
    if (failedSlotServices > 0) {
      failedSections.push(`Lịch ca (${failedSlotServices} dịch vụ)`);
    }
    const vnNow = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());
    const [nowH, nowM] = vnNow.split(":").map(Number);
    const nowMinutes = (nowH || 0) * 60 + (nowM || 0);

    slotResults.forEach(({ srv, list }) => {
      list
        .filter((sl) => sl.date === todayStr && sl.status !== "CANCELLED" && sl.status !== "CLOSED" && sl.status !== "BLOCKED")
        .forEach((sl) => {
          const booked = sl.bookedCount || 0;
          const capacity = sl.capacity || srv.capacityPerSlot || 0;
          const startMin = parseTimeToMinutes(sl.startTime);
          const endMin = parseTimeToMinutes(sl.endTime);
          const timeStr = sl.startTime
            ? `${sl.startTime.slice(0, 5)} - ${sl.endTime ? sl.endTime.slice(0, 5) : ""}`
            : "Chưa cập nhật";
          let slotStatus: OperationSlot["status"];
          if (endMin !== null && nowMinutes >= endMin) {
            slotStatus = "COMPLETED";
          } else if (capacity > 0 && booked >= capacity) {
            slotStatus = "FULL";
          } else if (startMin !== null && nowMinutes >= startMin && booked > 0) {
            slotStatus = "RUNNING";
          } else {
            slotStatus = "UPCOMING";
          }
          slots.push({
            id: sl.id,
            time: timeStr,
            startMinutes: startMin ?? 0,
            title: srv.name,
            location: srv.locationName || srv.address || "Chưa cập nhật",
            booked,
            capacity,
            status: slotStatus,
          });
        });
    });
  }

  return {
    metrics: dashRes.status === "fulfilled" && dashRes.value ? dashRes.value : null,
    prevMetrics: prevDashRes.status === "fulfilled" && prevDashRes.value ? prevDashRes.value : null,
    breakdown: breakdownRes.status === "fulfilled" && breakdownRes.value ? breakdownRes.value : null,
    revenueItems: revRes.status === "fulfilled" && revRes.value?.items ? revRes.value.items : [],
    bookingItems: bookRes.status === "fulfilled" && bookRes.value?.items ? bookRes.value.items : [],
    slots,
    fleetStats,
    reviewStats,
    promotionsList,
    promotionStats,
    disputeStats,
    loadError,
    failedSections,
  };
}

export function clampSlotPercent(booked: number, capacity: number): number {
  return clampOccupancyRate(booked, capacity);
}
