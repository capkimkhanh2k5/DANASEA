import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle } from "lucide-react";
import type {
  BookingReportItemDto,
  RevenueReportItemDto,
  VendorBreakdownResponseDto,
  VendorDashboardResponse,
} from "../../../services/vendorReportService";
import { vendorOrderService } from "../../../services/vendorOrderService";
import type { PromotionResponse } from "../../../services/vendorPromotionService";
import { toast } from "../../../store/useToastStore";
import { extractErrorMessage } from "../../../utils/errorHandler";
import { formatVietnamIsoDate } from "../../../utils/analyticsDateRange";
import {
  bucketHourlyCapacity,
  buildContinuousDailyTrend,
  buildRatingDistribution5To1,
  clampOccupancyRate,
} from "../utils/vendorAnalyticsHelpers";
import { fetchVendorDashboardPayload, resolveVendorRangeDates } from "./dashboardLoader";
import { MarineOperationsBanner } from "./components/MarineOperationsBanner";
import { VendorOverviewDeck } from "./components/VendorOverviewDeck";
import { TodayDepartureManifest } from "./components/TodayDepartureManifest";
import { VendorOperationalCharts } from "./components/VendorOperationalCharts";
import { DisputesAndPromotionsCards } from "./components/DisputesAndPromotionsCards";
import { QrCheckinModal } from "./components/QrCheckinModal";
import type {
  CheckinModalResult,
  DisputeSummaryStats,
  FleetStats,
  OperationSlot,
  PromotionSummaryStats,
  ReviewSummaryStats,
  VendorCustomerMetrics,
  VendorDashboardDateRange,
  VendorFinancialSummary,
  VendorSlotSummary,
} from "./components/dashboardTypes";

export function Dashboard() {
  const [dateRange, setDateRange] = useState<VendorDashboardDateRange>("TODAY");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedSections, setFailedSections] = useState<string[]>([]);

  const [metrics, setMetrics] = useState<VendorDashboardResponse | null>(null);
  const [prevMetrics, setPrevMetrics] = useState<VendorDashboardResponse | null>(null);
  const [breakdown, setBreakdown] = useState<VendorBreakdownResponseDto | null>(null);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItemDto[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingReportItemDto[]>([]);
  const [slots, setSlots] = useState<OperationSlot[]>([]);

  const [fleetStats, setFleetStats] = useState<FleetStats>({
    total: 0, operational: null, maintenance: null, inspection: null,
    jetskiReady: 0, jetskiTotal: 0, boatReady: 0, boatTotal: 0,
  });
  const [reviewStats, setReviewStats] = useState<ReviewSummaryStats>({
    avgRating: 0, count: 0, responseRate: 0, buckets: buildRatingDistribution5To1([]),
  });
  const [promotionsList, setPromotionsList] = useState<PromotionResponse[]>([]);
  const [promotionStats, setPromotionStats] = useState<PromotionSummaryStats>({
    activeCount: 0, totalCount: 0, usedCount: 0,
  });
  const [disputeStats, setDisputeStats] = useState<DisputeSummaryStats>({
    openCount: 0, totalCount: 0, resolvedRate: 100,
  });

  const [isCheckinModalOpen, setIsCheckinModalOpen] = useState(false);
  const [qrInput, setQrInput] = useState("");
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [isDispatchingEarly, setIsDispatchingEarly] = useState(false);
  const [checkinResult, setCheckinResult] = useState<CheckinModalResult | null>(null);

  const todayStr = useMemo(() => formatVietnamIsoDate(), []);

  const loadDashboardData = useCallback(
    async (selectedRange: VendorDashboardDateRange = dateRange) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const payload = await fetchVendorDashboardPayload(selectedRange, todayStr);
        setMetrics(payload.metrics);
        setPrevMetrics(payload.prevMetrics);
        setBreakdown(payload.breakdown);
        setRevenueItems(payload.revenueItems);
        setBookingItems(payload.bookingItems);
        setSlots(payload.slots);
        setFleetStats(payload.fleetStats);
        setReviewStats(payload.reviewStats);
        setPromotionsList(payload.promotionsList);
        setPromotionStats(payload.promotionStats);
        setDisputeStats(payload.disputeStats);
        setLoadError(payload.loadError);
        setFailedSections(payload.failedSections);
      } catch {
        setLoadError("Không thể tải dữ liệu tổng quan vận hành. Vui lòng thử lại.");
        setFailedSections([]);
      } finally {
        setIsLoading(false);
      }
    },
    [dateRange, todayStr],
  );

  useEffect(() => {
    void loadDashboardData(dateRange);
  }, [dateRange, loadDashboardData]);

  const handleVerifyCheckin = async (e: FormEvent) => {
    e.preventDefault();
    if (!qrInput.trim()) {
      toast.warning("Vui lòng nhập mã vé QR hoặc mã đơn.");
      return;
    }

    setIsCheckingIn(true);
    setCheckinResult(null);
    try {
      const res = await vendorOrderService.verifyCheckin(qrInput.trim());
      setCheckinResult({
        success: true,
        message: "Soát vé thành công! Khách đã đủ điều kiện lên tàu.",
        details: {
          subOrderId: res.subOrderId,
          serviceId: res.serviceId,
          verifiedAt: res.checkedInAt || new Date().toISOString(),
          earlyDispatchSuggestion: res.earlyDispatchSuggestion?.available ? res.earlyDispatchSuggestion : null,
        },
      });
      toast.success("Xác thực soát vé thành công!");
      setQrInput("");
      void loadDashboardData(dateRange);
    } catch (err: unknown) {
      const msg = extractErrorMessage(err, "Mã vé không hợp lệ, đã sử dụng hoặc quá hạn.");
      setCheckinResult({ success: false, message: msg });
      toast.error(msg);
    } finally {
      setIsCheckingIn(false);
    }
  };

  const handleConfirmEarlyDispatch = async (subOrderId: string, targetSlotId: string) => {
    setIsDispatchingEarly(true);
    try {
      const res = await vendorOrderService.earlyDispatch({
        subOrderId,
        targetSlotId,
        dispatchReason: "Du khách đến sớm, điều phối xuất bến sớm theo thuật toán FIFO",
      });
      toast.success(`Đã điều phối đơn sang ca sớm ${res.startTime.slice(0, 5)} thành công (FIFO)!`);
      setCheckinResult((prev) =>
        prev
          ? {
              ...prev,
              message: `Xác nhận & chuyển sang ca sớm ${res.startTime.slice(0, 5)} - ${res.endTime.slice(0, 5)} thành công (FIFO)!`,
              details: prev.details ? { ...prev.details, earlyDispatchSuggestion: null } : undefined,
            }
          : null,
      );
      void loadDashboardData(dateRange);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể điều phối sang ca sớm.");
    } finally {
      setIsDispatchingEarly(false);
    }
  };

  const customerMetrics: VendorCustomerMetrics = useMemo(() => {
    const title = dateRange === "TODAY" ? "Lượt khách hôm nay" : dateRange === "WEEK" ? "Lượt khách 7 ngày qua" : "Lượt khách tháng này";
    const totalBooked = breakdown?.summary.totalBookedSeats ?? (dateRange === "TODAY" ? slots.reduce((s, x) => s + x.booked, 0) : 0);
    const totalCapacity = breakdown?.summary.totalCapacity ?? (dateRange === "TODAY" ? slots.reduce((s, x) => s + x.capacity, 0) : 0);
    const checkedIn = breakdown?.summary.checkedInCount ?? 0;
    const paidOrActiveOrders = breakdown?.summary.paidOrderCount ?? metrics?.newOrders ?? 0;
    return {
      title,
      totalBooked,
      totalCapacity,
      occupancyRate: clampOccupancyRate(totalBooked, totalCapacity),
      checkedIn,
      pending: Math.max(0, paidOrActiveOrders - checkedIn),
      orderCount: paidOrActiveOrders,
    };
  }, [dateRange, breakdown, slots, metrics]);

  const financialSummary: VendorFinancialSummary = useMemo(() => {
    const revSum = revenueItems.reduce(
      (acc, r) => ({
        cash: acc.cash + (Number(r.collectedCash) || 0),
        net: acc.net + (Number(r.netVendorPayout) || 0),
        commission: acc.commission + (Number(r.platformCommission) || 0),
        paidOrders: acc.paidOrders + (Number(r.orderCount) || 0),
      }),
      { cash: 0, net: 0, commission: 0, paidOrders: 0 },
    );
    const gross = Math.round(breakdown?.summary.collectedCash ?? (revenueItems.length > 0 ? revSum.cash : Number(metrics?.totalRevenue) || 0));
    const net = Math.round(breakdown?.summary.netPayout ?? (revenueItems.length > 0 ? revSum.net : Number(metrics?.netPayout) || 0));
    const platformFee = Math.round(breakdown?.summary.platformCommission ?? (revenueItems.length > 0 ? revSum.commission : Math.max(0, gross - net)));
    const paidOrders = breakdown?.summary.paidOrderCount ?? revSum.paidOrders;
    const completed = Number(metrics?.completedOrders ?? paidOrders) || 0;
    return {
      net,
      gross,
      platformFee,
      commissionRatePct: gross > 0 && platformFee > 0 ? Math.round((platformFee / gross) * 1000) / 10 : 0,
      completed,
      completionRate: Number(metrics?.completionRate) || 0,
      aov: paidOrders > 0 ? Math.round(gross / paidOrders) : completed > 0 ? Math.round(gross / completed) : 0,
    };
  }, [breakdown, revenueItems, metrics]);

  const slotSummary: VendorSlotSummary = useMemo(
    () => ({
      total: slots.length,
      running: slots.filter((s) => s.status === "RUNNING").length,
      upcoming: slots.filter((s) => s.status === "UPCOMING").length,
      full: slots.filter((s) => s.status === "FULL").length,
    }),
    [slots],
  );

  const hourlyCapacityData = useMemo(() => {
    const source = breakdown?.hourlySlots?.length ? breakdown.hourlySlots : bucketHourlyCapacity(slots);
    return source.map((h) => ({
      slotTime: h.slotTime,
      label: h.label,
      bookedSeats: Number(h.bookedSeats) || 0,
      capacity: Number(h.capacity) || 0,
      occupancyRate: clampOccupancyRate(Number(h.bookedSeats) || 0, Number(h.capacity) || 0),
      orders: Number(h.orders) || 0,
      revenue: Math.round(Number(h.revenue) || 0),
    }));
  }, [breakdown, slots]);

  const continuousTrend = useMemo(
    () => (dateRange === "TODAY" ? [] : buildContinuousDailyTrend(revenueItems, bookingItems, resolveVendorRangeDates(dateRange))),
    [dateRange, revenueItems, bookingItems],
  );

  const revenueTrendData = useMemo(() => {
    if (dateRange !== "TODAY") {
      return continuousTrend.map((pt) => ({ label: pt.label, date: pt.date, amount: pt.revenue, net: pt.net }));
    }
    const netRatio = financialSummary.gross > 0 ? financialSummary.net / financialSummary.gross : 1;
    return hourlyCapacityData.map((h) => ({
      label: h.slotTime,
      date: todayStr,
      amount: h.revenue,
      net: Math.round(h.revenue * netRatio),
    }));
  }, [dateRange, hourlyCapacityData, continuousTrend, todayStr, financialSummary.gross, financialSummary.net]);

  const volumeTrendData = useMemo(
    () =>
      dateRange === "TODAY"
        ? hourlyCapacityData.map((h) => ({ label: h.slotTime, date: todayStr, guestCount: h.bookedSeats, orderCount: h.orders }))
        : continuousTrend.map((pt) => ({ label: pt.label, date: pt.date, guestCount: pt.paidOrders, orderCount: pt.totalOrders })),
    [dateRange, hourlyCapacityData, continuousTrend, todayStr],
  );

  const totalChartRevenue = useMemo(() => revenueTrendData.reduce((acc, d) => acc + d.amount, 0), [revenueTrendData]);

  const openCheckinModal = () => {
    setCheckinResult(null);
    setQrInput("");
    setIsCheckinModalOpen(true);
  };

  return (
    <div className="w-full max-w-[1440px] mx-auto px-5 sm:px-6 py-4 flex flex-col gap-4 text-slate-900">
      <MarineOperationsBanner alerts={metrics?.alerts ?? []} />

      {loadError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button type="button" onClick={() => void loadDashboardData(dateRange)} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0">
            Thử lại
          </button>
        </div>
      )}

      {!loadError && failedSections.length > 0 && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
          <span>Không tải được dữ liệu: {failedSections.join(", ")}.</span>
          <button type="button" onClick={() => void loadDashboardData(dateRange)} className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer shrink-0">
            Thử lại
          </button>
        </div>
      )}

      <VendorOverviewDeck
        dateRange={dateRange}
        onChangeDateRange={setDateRange}
        onOpenCheckin={openCheckinModal}
        isLoading={isLoading}
        financialSummary={financialSummary}
        customerMetrics={customerMetrics}
        slotSummary={slotSummary}
        reviewStats={reviewStats}
        fleetStats={fleetStats}
        disputeStats={disputeStats}
        prevMetrics={prevMetrics}
      />

      <TodayDepartureManifest
        slots={slots}
        isLoading={isLoading}
        checkedInTotal={dateRange === "TODAY" ? customerMetrics.checkedIn : undefined}
        totalBookedToday={slots.reduce((sum, s) => sum + s.booked, 0)}
        onQuickCheckin={openCheckinModal}
      />

      <VendorOperationalCharts
        isLoading={isLoading}
        revenueTrendData={revenueTrendData}
        volumeTrendData={volumeTrendData}
        hourlyCapacityData={hourlyCapacityData}
        reviewStats={reviewStats}
        fleetStats={fleetStats}
        totalChartRevenue={totalChartRevenue}
        totalBooked={customerMetrics.totalBooked}
        totalOrders={customerMetrics.orderCount}
        isHourlyMode={dateRange === "TODAY"}
      />

      <DisputesAndPromotionsCards
        disputeStats={disputeStats}
        promotionStats={promotionStats}
        promotionsList={promotionsList}
      />

      <QrCheckinModal
        open={isCheckinModalOpen}
        qrInput={qrInput}
        onChangeQrInput={setQrInput}
        isCheckingIn={isCheckingIn}
        isDispatchingEarly={isDispatchingEarly}
        checkinResult={checkinResult}
        onClose={() => setIsCheckinModalOpen(false)}
        onSubmit={handleVerifyCheckin}
        onConfirmEarlyDispatch={handleConfirmEarlyDispatch}
      />
    </div>
  );
}
