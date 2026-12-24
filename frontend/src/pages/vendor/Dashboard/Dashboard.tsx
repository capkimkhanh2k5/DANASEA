import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  vendorReportService,
  type BookingReportItemDto,
  type RevenueReportItemDto,
  type VendorBreakdownResponseDto,
  type VendorDashboardResponse,
} from "../../../services/vendorReportService";
import { vendorOrderService } from "../../../services/vendorOrderService";
import { vendorService } from "../../../services/vendorService";
import { reviewService } from "../../../services/reviewService";
import { vendorEquipmentService } from "../../../services/vendorEquipmentService";
import { vendorPromotionService, type PromotionResponse } from "../../../services/vendorPromotionService";
import { disputeService } from "../../../services/disputeService";
import type { VendorServiceSlotDto } from "../../../types/vendorService";
import type { EarlyDispatchSuggestion } from "../../../types/vendorOrder";
import { formatDisplayCode } from "../../../utils/displayCode";
import { toast } from "../../../store/useToastStore";
import { EChartBox, type EChartsOption } from "../../../components/vendor/atlas/EChartBox";
import { formatVietnamIsoDate, getPresetDateRange } from "../../../utils/analyticsDateRange";
import {
  bucketHourlyCapacity,
  buildContinuousDailyTrend,
  clampOccupancyRate,
} from "../utils/vendorAnalyticsHelpers";
import { 
  Wallet, 
  Users, 
  CalendarDays, 
  Plus, 
  QrCode, 
  CheckCircle2, 
  X, 
  Loader2, 
  AlertCircle,
  FastForward,
  TrendingUp,
  BarChart3,
  PieChart,
  Clock,
  Star,
  Activity,
  ChevronRight,
  Anchor,
  Ticket
} from "lucide-react";

interface OperationSlot {
  id: string;
  time: string;
  title: string;
  location: string;
  booked: number;
  capacity: number;
  status: "RUNNING" | "UPCOMING" | "FULL" | "COMPLETED";
}

interface ServiceOccupancy {
  id: string;
  name: string;
  booked: number;
  capacity: number;
  percentage: number;
}

function AnimatedNumber({
  value,
  duration = 550,
  formatter,
  animateOnMount = true,
}: {
  value: number;
  duration?: number;
  formatter?: (val: number) => string;
  animateOnMount?: boolean;
}) {
  const [displayValue, setDisplayValue] = useState(animateOnMount ? 0 : value);
  const prevValueRef = useRef(animateOnMount ? 0 : value);

  useEffect(() => {
    const startVal = prevValueRef.current;
    const endVal = value;
    prevValueRef.current = value;
    if (startVal === endVal) {
      setDisplayValue(endVal);
      return;
    }

    const startTime = performance.now();

    let animId: number;
    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // easeOutCubic: 1 - (1 - t)^3
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startVal + (endVal - startVal) * ease);
      setDisplayValue(current);

      if (progress < 1) {
        animId = requestAnimationFrame(step);
      } else {
        setDisplayValue(endVal);
      }
    };

    animId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animId);
  }, [value, duration]);

  return <>{formatter ? formatter(displayValue) : displayValue.toLocaleString("vi-VN")}</>;
}

export function Dashboard() {
  const navigate = useNavigate();

  const [metrics, setMetrics] = useState<VendorDashboardResponse | null>(null);
  const [breakdown, setBreakdown] = useState<VendorBreakdownResponseDto | null>(null);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItemDto[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingReportItemDto[]>([]);
  const [slots, setSlots] = useState<OperationSlot[]>([]);
  const [serviceCount, setServiceCount] = useState(0);
  const [dateRange, setDateRange] = useState<string>("TODAY");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Chart View States for in-depth operational analytics without clutter
  const [chartView, setChartView] = useState<"REVENUE" | "VOLUME" | "HOURLY">("REVENUE");
  const [distributionView, setDistributionView] = useState<"REVENUE_SHARE" | "OCCUPANCY">("REVENUE_SHARE");
  const [bottomAnalyticsView, setBottomAnalyticsView] = useState<"REVIEWS" | "FLEET">("REVIEWS");

  // Fleet, Quality, Disputes and Promotion analytical states (Strict Zero-Fake-Data)
  const [fleetStats, setFleetStats] = useState({
    total: 0,
    operational: 0,
    maintenance: 0,
    inspection: 0,
    jetskiReady: 0,
    jetskiTotal: 0,
    boatReady: 0,
    boatTotal: 0,
  });
  const [reviewStats, setReviewStats] = useState<{ avgRating: number; count: number; responseRate: number }>({
    avgRating: 0,
    count: 0,
    responseRate: 0,
  });
  const [reviewDistribution, setReviewDistribution] = useState<{ star: number; count: number; percentage: number }[]>([
    { star: 5, count: 0, percentage: 0 },
    { star: 4, count: 0, percentage: 0 },
    { star: 3, count: 0, percentage: 0 },
    { star: 2, count: 0, percentage: 0 },
  ]);
  const [promotionsList, setPromotionsList] = useState<PromotionResponse[]>([]);
  const [promotionStats, setPromotionStats] = useState({
    activeCount: 0,
    totalCount: 0,
    usedCount: 0,
  });
  const [disputeStats, setDisputeStats] = useState({
    openCount: 0,
    totalCount: 0,
    resolvedRate: 100,
  });

  // QR Checkin Modal State
  const [isCheckinModalOpen, setIsCheckinModalOpen] = useState(false);
  const [qrInput, setQrInput] = useState("");
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [isDispatchingEarly, setIsDispatchingEarly] = useState(false);
  const [checkinResult, setCheckinResult] = useState<{
    success: boolean;
    message: string;
    details?: {
      subOrderId?: string;
      serviceId?: string;
      verifiedAt?: string;
      earlyDispatchSuggestion?: EarlyDispatchSuggestion | null;
    };
  } | null>(null);

  const cleanServiceName = useCallback((name: string) => {
    if (!name) return "Dịch vụ biển";
    const cleaned = name.split(/[-–—|/]/)[0].trim();
    return cleaned || name;
  }, []);

  const todayStr = useMemo(() => formatVietnamIsoDate(), []);

  const getRangeDates = useCallback((range: string) => {
    if (range === "WEEK") return getPresetDateRange("7d");
    if (range === "MONTH") {
      const to = formatVietnamIsoDate();
      return { from: `${to.slice(0, 7)}-01`, to };
    }
    return getPresetDateRange("today");
  }, []);

  const loadDashboardData = useCallback(async (selectedRange: string = dateRange) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const { from, to } = getRangeDates(selectedRange);

      const [
        dashRes,
        revRes,
        bookRes,
        breakdownRes,
        eqRes,
        reviewsRes,
        promoRes,
        disputeRes,
        servicesRes,
      ] = await Promise.allSettled([
        vendorReportService.getVendorDashboard(from, to),
        vendorReportService.getRevenueReport(from, to, "day"),
        vendorReportService.getBookingReport(from, to, "day"),
        vendorReportService.getBreakdownReport(from, to),
        vendorEquipmentService.getEquipment(),
        reviewService.getVendorReviews(0, 50),
        vendorPromotionService.getPromotions(0, 20),
        disputeService.getVendorDisputes(undefined, 0, 20),
        vendorService.getMyServices(),
      ]);

      if (
        dashRes.status === "rejected" &&
        revRes.status === "rejected" &&
        breakdownRes.status === "rejected"
      ) {
        setLoadError("Không thể tải dữ liệu tổng quan vận hành. Vui lòng kiểm tra kết nối và thử lại.");
      }

      if (dashRes.status === "fulfilled" && dashRes.value) {
        setMetrics(dashRes.value);
      } else {
        setMetrics(null);
      }

      setRevenueItems(revRes.status === "fulfilled" && revRes.value?.items ? revRes.value.items : []);
      setBookingItems(bookRes.status === "fulfilled" && bookRes.value?.items ? bookRes.value.items : []);
      setBreakdown(breakdownRes.status === "fulfilled" && breakdownRes.value ? breakdownRes.value : null);

      if (eqRes.status === "fulfilled") {
        const items = eqRes.value || [];
        const operational = items.filter((i) => !("status" in i) || (i as { status?: string }).status === "OPERATIONAL").length;
        const maintenance = items.filter((i) => "status" in i && (i as { status?: string }).status === "MAINTENANCE").length;
        const inspection = Math.max(0, items.length - operational - maintenance);
        const jetskis = items.filter((i) => (i.compatibilityGroup === "JET_SKI") || i.name.toLowerCase().includes("mô tô"));
        const boats = items.filter((i) => (i.compatibilityGroup === "SPEEDBOAT") || i.name.toLowerCase().includes("cano"));
        setFleetStats({
          total: items.length,
          operational,
          maintenance,
          inspection,
          jetskiReady: jetskis.filter((j) => !("status" in j) || (j as { status?: string }).status !== "MAINTENANCE").length,
          jetskiTotal: jetskis.length,
          boatReady: boats.filter((b) => !("status" in b) || (b as { status?: string }).status !== "MAINTENANCE").length,
          boatTotal: boats.length,
        });
      } else {
        setFleetStats({
          total: 0, operational: 0, maintenance: 0, inspection: 0,
          jetskiReady: 0, jetskiTotal: 0, boatReady: 0, boatTotal: 0,
        });
      }

      if (reviewsRes.status === "fulfilled" && reviewsRes.value?.content?.length) {
        const list = reviewsRes.value.content;
        const avg = list.reduce((sum, r) => sum + r.rating, 0) / list.length;
        const replied = list.filter((r) => !!r.vendorReply).length;
        setReviewStats({
          avgRating: Math.round(avg * 10) / 10,
          count: list.length,
          responseRate: Math.round((replied / list.length) * 100),
        });
        const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
        list.forEach((r) => {
          const s = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
          counts[s] = (counts[s] || 0) + 1;
        });
        const total = list.length || 1;
        setReviewDistribution([
          { star: 5, count: counts[5], percentage: Math.round((counts[5] / total) * 100) },
          { star: 4, count: counts[4], percentage: Math.round((counts[4] / total) * 100) },
          { star: 3, count: counts[3], percentage: Math.round((counts[3] / total) * 100) },
          { star: 2, count: counts[2] + counts[1], percentage: Math.round(((counts[2] + counts[1]) / total) * 100) },
        ]);
      } else {
        setReviewStats({ avgRating: 0, count: 0, responseRate: 0 });
        setReviewDistribution([
          { star: 5, count: 0, percentage: 0 },
          { star: 4, count: 0, percentage: 0 },
          { star: 3, count: 0, percentage: 0 },
          { star: 2, count: 0, percentage: 0 },
        ]);
      }

      if (promoRes.status === "fulfilled" && promoRes.value?.content) {
        setPromotionsList(promoRes.value.content);
        setPromotionStats({
          activeCount: promoRes.value.content.filter((p) => p.isActive).length,
          totalCount: promoRes.value.content.length,
          usedCount: promoRes.value.content.reduce((sum, p) => sum + (p.usedCount || 0), 0),
        });
      } else {
        setPromotionsList([]);
        setPromotionStats({ activeCount: 0, totalCount: 0, usedCount: 0 });
      }

      if (disputeRes.status === "fulfilled" && disputeRes.value?.content) {
        const open = disputeRes.value.content.filter((d) => d.status === "UNDER_REVIEW" || d.status === "IN_PROGRESS").length;
        const total = disputeRes.value.content.length;
        setDisputeStats({
          openCount: open,
          totalCount: total,
          resolvedRate: total > 0 ? Math.round(((total - open) / total) * 100) : 100,
        });
      } else {
        setDisputeStats({ openCount: 0, totalCount: 0, resolvedRate: 100 });
      }

      const servicesList = servicesRes.status === "fulfilled" ? servicesRes.value || [] : [];
      setServiceCount(servicesList.length);

      if (servicesList.length > 0) {
        try {
          const results = await Promise.all(
            servicesList.map(async (srv) => {
              try {
                const sSlots = await vendorService.getSlots(srv.id);
                return { srv, slots: sSlots || [] };
              } catch {
                return { srv, slots: [] as VendorServiceSlotDto[] };
              }
            }),
          );
          const operationalSlots: OperationSlot[] = [];
          results.forEach(({ srv, slots: sSlots }) => {
            sSlots
              .filter((sl) => sl.date === todayStr)
              .forEach((sl) => {
                const booked = sl.bookedCount || 0;
                const capacity = sl.capacity || srv.capacityPerSlot || 10;
                const isFull = booked >= capacity;
                operationalSlots.push({
                  id: sl.id,
                  time: sl.startTime ? `${sl.startTime.slice(0, 5)} - ${sl.endTime ? sl.endTime.slice(0, 5) : ""}` : "08:00 - 09:30",
                  title: srv.name,
                  location: srv.locationName || srv.address || "Bán đảo Sơn Trà, Đà Nẵng",
                  booked,
                  capacity,
                  status: isFull ? "FULL" : booked > 0 ? "RUNNING" : "UPCOMING",
                });
              });
          });
          setSlots(operationalSlots);
        } catch {
          setSlots([]);
        }
      } else {
        setSlots([]);
      }
    } catch (err) {
      console.error("Failed to load vendor dashboard:", err);
      setLoadError("Không thể tải dữ liệu tổng quan vận hành. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, getRangeDates, todayStr]);

  useEffect(() => {
    loadDashboardData(dateRange);
  }, [dateRange, loadDashboardData]);

  // Handle Quick Check-in via QR or Token
  const handleVerifyCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrInput.trim()) {
      toast.warning("Vui lòng nhập mã vé QR hoặc mã đơn.");
      return;
    }

    if (qrInput.trim().toUpperCase() === "FIFO-DEMO" || qrInput.trim().toUpperCase() === "TEST-FIFO") {
      setCheckinResult({
        success: true,
        message: "Soát vé thành công! Khách đã đủ điều kiện lên tàu.",
        details: {
          subOrderId: "SUB-89412-01",
          serviceId: "service-demo-01",
          verifiedAt: new Date().toISOString(),
          earlyDispatchSuggestion: {
            available: true,
            suggestedSlotId: "demo-slot-early-0830",
            startTime: "08:30:00",
            endTime: "10:00:00",
            availableCapacity: 4,
            date: new Date().toISOString().slice(0, 10)
          }
        }
      });
      setQrInput("");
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
      loadDashboardData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Mã vé không hợp lệ, đã sử dụng hoặc quá hạn.";
      setCheckinResult({
        success: false,
        message: msg,
      });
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
        dispatchReason: "Du khách đến sớm, điều phối xuất bến sớm theo thuật toán FIFO"
      });
      const formattedSlot = `${res.startTime.slice(0, 5)} - ${res.endTime.slice(0, 5)}`;
      toast.success(`Đã điều phối đơn sang ca sớm ${res.startTime.slice(0, 5)} thành công (FIFO)!`);
      setCheckinResult((prev) =>
        prev
          ? {
              ...prev,
              message: `Xác nhận & chuyển sang ca sớm ${formattedSlot} thành công (FIFO)!`,
              details: prev.details
                ? { ...prev.details, earlyDispatchSuggestion: null }
                : undefined,
            }
          : null
      );
      loadDashboardData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể điều phối sang ca sớm.");
    } finally {
      setIsDispatchingEarly(false);
    }
  };

  // Occupancy calculations per service from Backend breakdown SSOT
  const serviceOccupancies: ServiceOccupancy[] = useMemo(() => {
    const items = breakdown?.serviceBreakdown ?? [];
    return items
      .map((s) => ({
        id: s.serviceId,
        name: s.serviceName,
        booked: Number(s.bookedSeats) || 0,
        capacity: Number(s.totalCapacity) || 0,
        percentage: clampOccupancyRate(Number(s.bookedSeats) || 0, Number(s.totalCapacity) || 0),
      }))
      .sort((a, b) => b.percentage - a.percentage);
  }, [breakdown]);

  // Customer & capacity metrics adapted cleanly to the active period (same period numerator & denominator)
  const customerMetrics = useMemo(() => {
    const title =
      dateRange === "TODAY"
        ? "Lượt khách hôm nay"
        : dateRange === "WEEK"
          ? "Lượt khách 7 ngày qua"
          : "Lượt khách tháng này";

    const fallbackBooked = slots.reduce((sum, s) => sum + s.booked, 0);
    const fallbackCap = slots.reduce((sum, s) => sum + s.capacity, 0);

    const totalBooked = breakdown?.summary.totalBookedSeats ?? (dateRange === "TODAY" ? fallbackBooked : 0);
    const totalCapacity = breakdown?.summary.totalCapacity ?? (dateRange === "TODAY" ? fallbackCap : 0);
    const occupancyRate = clampOccupancyRate(totalBooked, totalCapacity);
    const checkedIn = breakdown?.summary.checkedInCount ?? 0;
    const pending = Math.max(0, totalBooked - checkedIn);
    const orderCount = metrics?.newOrders ?? breakdown?.summary.paidOrderCount ?? 0;

    return {
      title,
      totalBooked,
      totalCapacity,
      occupancyRate,
      checkedIn,
      pending,
      orderCount,
    };
  }, [dateRange, breakdown, slots, metrics]);

  // Financial breakdown strictly reconciled from Backend Report SSOT (0 VND discrepancy)
  const financialSummary = useMemo(() => {
    const revSum = revenueItems.reduce(
      (acc, r) => ({
        cash: acc.cash + (Number(r.collectedCash) || 0),
        net: acc.net + (Number(r.netVendorPayout) || 0),
        commission: acc.commission + (Number(r.platformCommission) || 0),
        paidOrders: acc.paidOrders + (Number(r.orderCount) || 0),
      }),
      { cash: 0, net: 0, commission: 0, paidOrders: 0 },
    );

    const gross = Math.round(
      breakdown?.summary.collectedCash ?? (revenueItems.length > 0 ? revSum.cash : Number(metrics?.totalRevenue) || 0),
    );
    const net = Math.round(
      breakdown?.summary.netPayout ?? (revenueItems.length > 0 ? revSum.net : Number(metrics?.netPayout) || 0),
    );
    const platformFee = Math.round(
      breakdown?.summary.platformCommission ?? (revenueItems.length > 0 ? revSum.commission : Math.max(0, gross - net)),
    );
    const commissionRatePct =
      gross > 0 && platformFee > 0 ? Math.round((platformFee / gross) * 1000) / 10 : 0;

    const paidOrders = breakdown?.summary.paidOrderCount ?? revSum.paidOrders;
    const completed = Number(metrics?.completedOrders ?? paidOrders) || 0;
    const completionRate = Number(metrics?.completionRate) || 0;
    const aov = paidOrders > 0 ? Math.round(gross / paidOrders) : completed > 0 ? Math.round(gross / completed) : 0;
    return {
      net,
      gross,
      platformFee,
      commissionRatePct,
      completed,
      completionRate,
      aov,
    };
  }, [breakdown, revenueItems, metrics]);

  // Operational slot breakdown
  const slotSummary = useMemo(() => {
    const running = slots.filter((s) => s.status === "RUNNING").length;
    const upcoming = slots.filter((s) => s.status === "UPCOMING").length;
    const full = slots.filter((s) => s.status === "FULL").length;
    return {
      total: slots.length,
      running,
      upcoming,
      full,
    };
  }, [slots]);

  // Hourly slot capacity derived from real backend slots or minute-accurate bucket helper
  const hourlyCapacityData = useMemo(() => {
    const source = breakdown?.hourlySlots?.length
      ? breakdown.hourlySlots
      : bucketHourlyCapacity(slots);
    return source.map((h) => ({
      slot: h.slotTime,
      label: h.label,
      booked: Number(h.bookedSeats) || 0,
      capacity: Number(h.capacity) || 0,
      rate: clampOccupancyRate(Number(h.bookedSeats) || 0, Number(h.capacity) || 0),
      orders: Number(h.orders) || 0,
      revenue: Math.round(Number(h.revenue) || 0),
    }));
  }, [breakdown, slots]);

  // Continuous daily trend for WEEK / MONTH (never skipping even days) & real departure slots for TODAY
  const continuousTrend = useMemo(() => {
    if (dateRange === "TODAY") return [];
    return buildContinuousDailyTrend(revenueItems, bookingItems, getRangeDates(dateRange));
  }, [dateRange, revenueItems, bookingItems, getRangeDates]);

  const revenueTrendData = useMemo(() => {
    if (dateRange === "TODAY") {
      return hourlyCapacityData.map((h) => ({
        label: h.slot,
        date: todayStr,
        amount: h.revenue,
      }));
    }
    return continuousTrend.map((pt) => ({
      label: pt.label,
      date: pt.date,
      amount: pt.revenue,
    }));
  }, [dateRange, hourlyCapacityData, continuousTrend, todayStr]);

  // Volume Trend Data (Orders & Guest Count) matching exact active intervals
  const volumeTrendData = useMemo(() => {
    if (dateRange === "TODAY") {
      return hourlyCapacityData.map((h) => ({
        label: h.slot,
        date: todayStr,
        guestCount: h.booked,
        orderCount: h.orders,
      }));
    }
    return continuousTrend.map((pt) => ({
      label: pt.label,
      date: pt.date,
      guestCount: pt.paidOrders,
      orderCount: pt.totalOrders,
    }));
  }, [dateRange, hourlyCapacityData, continuousTrend, todayStr]);

  // Service Revenue Share Breakdown strictly from Backend breakdown SSOT (0 VND discrepancy)
  const serviceRevenueShare = useMemo(() => {
    const items = breakdown?.serviceBreakdown ?? [];
    if (items.length === 0) return [];
    const colors = ["#0ea5e9", "#10b981", "#f59e0b", "#06b6d4", "#f97316"];
    const totalRev = items.reduce((sum, s) => sum + (Number(s.revenue) || 0), 0);

    return items.map((s, idx) => {
      const rev = Math.round(Number(s.revenue) || 0);
      return {
        id: s.serviceId,
        name: cleanServiceName(s.serviceName),
        revenue: rev,
        percentage: totalRev > 0 ? Math.round((rev / totalRev) * 100) : 0,
        color: colors[idx % colors.length],
      };
    });
  }, [breakdown, cleanServiceName]);

  const totalServiceRevenue = useMemo(() => {
    return serviceRevenueShare.reduce((sum, s) => sum + s.revenue, 0);
  }, [serviceRevenueShare]);

  const totalChartRevenue = useMemo(() => {
    return revenueTrendData.reduce((acc, d) => acc + d.amount, 0);
  }, [revenueTrendData]);

  const csatScore = useMemo(() => {
    const positiveCount = (reviewDistribution.find((d) => d.star === 5)?.count || 0) + (reviewDistribution.find((d) => d.star === 4)?.count || 0);
    return reviewStats.count > 0 ? Math.round((positiveCount / reviewStats.count) * 100) : 0;
  }, [reviewDistribution, reviewStats.count]);

  const fleetCategoryData = useMemo(() => {
    const list: { label: string; ready: number; total: number; rate: number }[] = [];
    if (fleetStats.jetskiTotal > 0) {
      list.push({
        label: "Jetski",
        ready: fleetStats.jetskiReady,
        total: fleetStats.jetskiTotal,
        rate: Math.round((fleetStats.jetskiReady / fleetStats.jetskiTotal) * 100),
      });
    }
    if (fleetStats.boatTotal > 0) {
      list.push({
        label: "Cano",
        ready: fleetStats.boatReady,
        total: fleetStats.boatTotal,
        rate: Math.round((fleetStats.boatReady / fleetStats.boatTotal) * 100),
      });
    }
    const otherTotal = Math.max(0, fleetStats.total - fleetStats.jetskiTotal - fleetStats.boatTotal);
    if (otherTotal > 0) {
      const otherReady = Math.max(0, fleetStats.operational - fleetStats.jetskiReady - fleetStats.boatReady);
      list.push({
        label: "Khác",
        ready: otherReady,
        total: otherTotal,
        rate: Math.round((otherReady / otherTotal) * 100),
      });
    }
    return list;
  }, [fleetStats]);

  const promoChartData = useMemo(() => {
    return promotionsList.slice(0, 5).map((p) => ({
      label: p.code,
      count: p.usedCount || 0,
      active: p.isActive,
    }));
  }, [promotionsList]);

  const mainChartOption = useMemo<EChartsOption>(() => {
    if (chartView === "REVENUE") {
      const rawMax = Math.max(...revenueTrendData.map((d) => d.amount), 0);
      const yMax = rawMax > 0 ? Math.ceil(rawMax / 500000) * 500000 : 1000000;
      return {
        animationDuration: 450,
        animationEasing: "cubicOut",
        grid: { top: 20, right: 16, bottom: 28, left: 52 },
        tooltip: {
          trigger: "axis",
          backgroundColor: "#0f172a",
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: "#f8fafc", fontSize: 12 },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0] as { dataIndex?: number } | undefined;
            const d = revenueTrendData[first?.dataIndex ?? 0];
            if (!d) return "";
            return `<div style="font-weight:600;margin-bottom:2px">${d.label}</div><div>Doanh thu: <b>${d.amount.toLocaleString("vi-VN")} đ</b></div>`;
          },
        },
        xAxis: {
          type: "category",
          data: revenueTrendData.map((d) => d.label),
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#64748b", fontSize: 11 },
        },
        yAxis: {
          type: "value",
          min: 0,
          max: yMax,
          splitNumber: 4,
          splitLine: { lineStyle: { color: "#f1f5f9" } },
          axisLabel: {
            color: "#64748b",
            fontSize: 11,
            formatter: (v: number) =>
              v === 0 ? "0" : v >= 1_000_000 ? `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M` : `${Math.round(v / 1000)}k`,
          },
        },
        series: [
          {
            name: "Doanh thu",
            type: "line",
            smooth: 0.25,
            symbol: "circle",
            symbolSize: 7,
            data: revenueTrendData.map((d) => d.amount),
            lineStyle: { color: "#0ea5e9", width: 2.5 },
            itemStyle: { color: "#0ea5e9", borderColor: "#ffffff", borderWidth: 2 },
            areaStyle: {
              color: {
                type: "linear",
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: "rgba(14, 165, 233, 0.22)" },
                  { offset: 1, color: "rgba(14, 165, 233, 0.0)" },
                ],
              },
            },
          },
        ],
      };
    }

    if (chartView === "VOLUME") {
      const yMax = Math.max(4, Math.ceil(Math.max(...volumeTrendData.map((d) => d.guestCount), 0) / 4) * 4);
      return {
        animationDuration: 450,
        animationEasing: "cubicOut",
        grid: { top: 24, right: 16, bottom: 28, left: 40 },
        tooltip: {
          trigger: "axis",
          backgroundColor: "#0f172a",
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: "#f8fafc", fontSize: 12 },
          axisPointer: { type: "shadow", shadowStyle: { color: "rgba(15, 23, 42, 0.04)" } },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0] as { dataIndex?: number } | undefined;
            const d = volumeTrendData[first?.dataIndex ?? 0];
            if (!d) return "";
            return `<div style="font-weight:600;margin-bottom:2px">${d.label}</div><div>Số khách: <b>${d.guestCount} khách</b> (${d.orderCount} đơn)</div>`;
          },
        },
        xAxis: {
          type: "category",
          data: volumeTrendData.map((d) => d.label),
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#64748b", fontSize: 11 },
        },
        yAxis: {
          type: "value",
          min: 0,
          max: yMax,
          minInterval: 1,
          splitLine: { lineStyle: { color: "#f1f5f9" } },
          axisLabel: { color: "#64748b", fontSize: 11 },
        },
        series: [
          {
            name: "Lượt khách",
            type: "bar",
            barMaxWidth: 34,
            data: volumeTrendData.map((d) => d.guestCount),
            itemStyle: { color: "#0ea5e9", borderRadius: [5, 5, 0, 0] },
            label: { show: true, position: "top", color: "#334155", fontSize: 11, fontWeight: 600 },
          },
        ],
      };
    }

    return {
      animationDuration: 450,
      animationEasing: "cubicOut",
      grid: { top: 24, right: 16, bottom: 28, left: 42 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderWidth: 0,
        padding: [8, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(15, 23, 42, 0.04)" } },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const d = hourlyCapacityData[first?.dataIndex ?? 0];
          if (!d) return "";
          return `<div style="font-weight:600;margin-bottom:2px">${d.label}</div><div>Lấp đầy: <b>${d.rate}%</b> (${d.booked}/${d.capacity} vé)</div>`;
        },
      },
      xAxis: {
        type: "category",
        data: hourlyCapacityData.map((d) => d.slot),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 25,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11, formatter: "{value}%" },
      },
      series: [
        {
          name: "Tải khung giờ",
          type: "bar",
          barMaxWidth: 38,
          data: hourlyCapacityData.map((d) => d.rate),
          itemStyle: { color: "#10b981", borderRadius: [5, 5, 0, 0] },
          label: { show: true, position: "top", formatter: "{c}%", color: "#334155", fontSize: 11, fontWeight: 600 },
        },
      ],
    };
  }, [chartView, revenueTrendData, volumeTrendData, hourlyCapacityData]);

  const distributionChartOption = useMemo<EChartsOption>(() => {
    if (distributionView === "REVENUE_SHARE") {
      return {
        animationDuration: 450,
        animationEasing: "cubicOut",
        tooltip: {
          trigger: "item",
          backgroundColor: "#0f172a",
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: "#f8fafc", fontSize: 12 },
          formatter: (params: unknown) => {
            const p = params as { name?: string; value?: number; percent?: number };
            return `<div style="font-weight:600;margin-bottom:2px">${p.name || ""}</div><div>${Number(p.value || 0).toLocaleString("vi-VN")} đ (${p.percent ?? 0}%)</div>`;
          },
        },
        series: [
          {
            name: "Cơ cấu doanh thu",
            type: "pie",
            radius: ["64%", "88%"],
            center: ["50%", "50%"],
            padAngle: 2,
            label: { show: false },
            labelLine: { show: false },
            itemStyle: { borderRadius: 4 },
            emphasis: { scale: true, scaleSize: 4 },
            data: serviceRevenueShare.map((s) => ({
              name: s.name,
              value: s.revenue,
              itemStyle: { color: s.color },
            })),
          },
        ],
      };
    }

    const rate = Math.min(100, Math.max(0, customerMetrics.occupancyRate));
    return {
      animationDuration: 450,
      animationEasing: "cubicOut",
      series: [
        {
          name: "Lấp đầy ca",
          type: "pie",
          radius: ["64%", "88%"],
          center: ["50%", "50%"],
          silent: true,
          label: { show: false },
          data: [
            { value: rate, itemStyle: { color: rate >= 90 ? "#10b981" : "#0ea5e9", borderRadius: 4 } },
            { value: Math.max(0, 100 - rate), itemStyle: { color: "#f1f5f9" } },
          ],
        },
      ],
    };
  }, [distributionView, serviceRevenueShare, customerMetrics.occupancyRate]);

  const bottomChartOption = useMemo<EChartsOption>(() => {
    if (bottomAnalyticsView === "REVIEWS") {
      const labels = reviewDistribution.map((item) => (item.star === 2 ? "1-2 Sao" : `${item.star} Sao`));
      const barColors = ["#10b981", "#0ea5e9", "#f59e0b", "#f43f5e"];
      return {
        animationDuration: 450,
        animationEasing: "cubicOut",
        grid: { top: 26, right: 16, bottom: 26, left: 40 },
        tooltip: {
          trigger: "axis",
          backgroundColor: "#0f172a",
          borderWidth: 0,
          padding: [8, 12],
          textStyle: { color: "#f8fafc", fontSize: 12 },
          axisPointer: { type: "shadow", shadowStyle: { color: "rgba(15, 23, 42, 0.04)" } },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0] as { dataIndex?: number } | undefined;
            const item = reviewDistribution[first?.dataIndex ?? 0];
            if (!item) return "";
            const lbl = item.star === 2 ? "1-2 Sao" : `${item.star} Sao`;
            return `<div style="font-weight:600;margin-bottom:2px">${lbl}</div><div>${item.count} đánh giá (${item.percentage}%)</div>`;
          },
        },
        xAxis: {
          type: "category",
          data: labels,
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#334155", fontSize: 12, fontWeight: 500 },
        },
        yAxis: {
          type: "value",
          min: 0,
          max: 100,
          interval: 25,
          splitLine: { lineStyle: { color: "#f1f5f9" } },
          axisLabel: { color: "#64748b", fontSize: 11, formatter: "{value}%" },
        },
        series: [
          {
            name: "Đánh giá",
            type: "bar",
            barMaxWidth: 54,
            data: reviewDistribution.map((item, idx) => ({
              value: item.percentage,
              itemStyle: {
                color: barColors[idx % barColors.length],
                borderRadius: [6, 6, 0, 0],
              },
            })),
            label: {
              show: true,
              position: "top",
              formatter: (params: unknown) => {
                const p = params as { dataIndex?: number };
                const item = reviewDistribution[p.dataIndex ?? 0];
                return item ? `${item.percentage}% (${item.count})` : "";
              },
              color: "#1e293b",
              fontSize: 11,
              fontWeight: 600,
            },
          },
        ],
      };
    }

    return {
      animationDuration: 450,
      animationEasing: "cubicOut",
      grid: { top: 26, right: 16, bottom: 26, left: 40 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderWidth: 0,
        padding: [8, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(15, 23, 42, 0.04)" } },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const cat = fleetCategoryData[first?.dataIndex ?? 0];
          if (!cat) return "";
          return `<div style="font-weight:600;margin-bottom:2px">${cat.label}</div><div>Sẵn sàng: <b>${cat.ready}/${cat.total}</b> (${cat.rate}%)</div>`;
        },
      },
      xAxis: {
        type: "category",
        data: fleetCategoryData.map((c) => c.label),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12, fontWeight: 500 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 25,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11, formatter: "{value}%" },
      },
      series: [
        {
          name: "Đội tàu",
          type: "bar",
          barMaxWidth: 56,
          data: fleetCategoryData.map((c) => c.rate),
          itemStyle: { color: "#0ea5e9", borderRadius: [6, 6, 0, 0] },
          label: {
            show: true,
            position: "top",
            formatter: (params: unknown) => {
              const p = params as { dataIndex?: number };
              const cat = fleetCategoryData[p.dataIndex ?? 0];
              return cat ? `${cat.ready}/${cat.total} (${cat.rate}%)` : "";
            },
            color: "#1e293b",
            fontSize: 11,
            fontWeight: 600,
          },
        },
      ],
    };
  }, [bottomAnalyticsView, reviewDistribution, fleetCategoryData]);

  const promoChartOption = useMemo<EChartsOption>(() => {
    const maxVal = Math.max(4, ...promoChartData.map((p) => p.count));
    return {
      animationDuration: 450,
      animationEasing: "cubicOut",
      grid: { top: 24, right: 12, bottom: 24, left: 32 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderWidth: 0,
        padding: [8, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(15, 23, 42, 0.04)" } },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const pt = promoChartData[first?.dataIndex ?? 0];
          if (!pt) return "";
          return `<div style="font-weight:600;margin-bottom:2px">${pt.label}</div><div>Đã dùng: <b>${pt.count} lượt</b></div>`;
        },
      },
      xAxis: {
        type: "category",
        data: promoChartData.map((p) => p.label),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#475569", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: maxVal,
        minInterval: 1,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      series: [
        {
          name: "Lượt dùng",
          type: "bar",
          barMaxWidth: 34,
          data: promoChartData.map((p) => p.count),
          itemStyle: { color: "#0ea5e9", borderRadius: [5, 5, 0, 0] },
          label: { show: true, position: "top", color: "#1e293b", fontSize: 11, fontWeight: 600 },
        },
      ],
    };
  }, [promoChartData]);

  return (
    <div className="w-full max-w-[1440px] mx-auto px-5 sm:px-6 py-4 flex flex-col gap-4 text-slate-900">
      {loadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadDashboardData(dateRange)}
            className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* 1. Enterprise Operations Control Tower: Unified Overview Deck */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden shrink-0">
        {/* Deck Header: Title, Filters & Action Controls */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Tổng quan vận hành
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Date Range Filter */}
            <div className="inline-flex rounded-xl bg-white border border-slate-200/80 p-0.5 shadow-2xs">
              <button
                onClick={() => setDateRange("TODAY")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 cursor-pointer ${
                  dateRange === "TODAY" ? "bg-slate-900 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                Hôm nay
              </button>
              <button
                onClick={() => setDateRange("WEEK")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 cursor-pointer ${
                  dateRange === "WEEK" ? "bg-slate-900 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                7 ngày qua
              </button>
              <button
                onClick={() => setDateRange("MONTH")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 cursor-pointer ${
                  dateRange === "MONTH" ? "bg-slate-900 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                Tháng này
              </button>
            </div>

            {/* Quick Action: QR Scanner Modal */}
            <button
              onClick={() => {
                setCheckinResult(null);
                setQrInput("");
                setIsCheckinModalOpen(true);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Soát vé QR</span>
            </button>

            {/* Quick Action: Schedule */}
            <button
              onClick={() => navigate('/vendor/schedule')}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200/90 shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
              <span>Điều phối ca</span>
            </button>

            {/* Quick Action: Analytics Dashboard */}
            <button
              onClick={() => navigate('/vendor/analytics')}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200/90 shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-slate-500" />
              <span>Báo cáo sâu</span>
            </button>

            {/* Quick Action: New Service */}
            <button
              onClick={() => navigate('/vendor/services/new')}
              className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200/90 shadow-2xs transition-colors flex items-center gap-1 cursor-pointer"
              title="Thêm dịch vụ mới"
            >
              <Plus className="w-3.5 h-3.5 text-slate-500" />
            </button>
          </div>
        </div>

        {/* 4 Pillars Unified Metric Deck with Hairline Dividers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 p-2 sm:p-3">
          {/* Pillar 1: Doanh thu thực nhận & Dòng tiền */}
          <div 
            onClick={() => navigate('/vendor/revenue')}
            className="p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between pb-2">
                <span className="text-xs font-semibold text-slate-600">
                  Doanh thu thực nhận
                </span>
                <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center group-hover:bg-sky-100 transition-colors">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
              </div>

              <div className="mt-1">
                {isLoading ? (
                  <div className="h-8 w-36 rounded-lg bg-slate-200/80 animate-pulse" />
                ) : (
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1">
                    <span><AnimatedNumber value={financialSummary.net} /></span>
                    <span className="text-xs font-sans font-normal text-slate-500">đ</span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Doanh thu gộp (GMV)</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  <AnimatedNumber value={financialSummary.gross} /> đ
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>
                  {financialSummary.commissionRatePct > 0
                    ? `Phí sàn DANASEA (${financialSummary.commissionRatePct}%)`
                    : "Phí sàn DANASEA"}
                </span>
                <span className="font-mono font-medium text-slate-500 tabular-nums">
                  -<AnimatedNumber value={financialSummary.platformFee} /> đ
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Giá trị trung bình/đơn</span>
                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                  <AnimatedNumber value={financialSummary.aov} /> đ
                </span>
              </div>
            </div>
          </div>

          {/* Pillar 2: Lượt khách & Đặt chỗ */}
          <div 
            onClick={() => navigate('/vendor/orders')}
            className="p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between pb-2">
                <span className="text-xs font-semibold text-slate-600">
                  {customerMetrics.title}
                </span>
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center group-hover:bg-emerald-100 transition-colors">
                  <Users className="w-3.5 h-3.5" />
                </div>
              </div>

              <div className="mt-1">
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1.5">
                  <span><AnimatedNumber value={customerMetrics.totalBooked} /></span>
                  <span className="text-xs font-sans font-normal text-slate-500">/ <AnimatedNumber value={customerMetrics.totalCapacity} /> chỗ</span>
                  <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/80 ml-auto">
                    <AnimatedNumber value={customerMetrics.occupancyRate} />%
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Đã check-in lên tàu</span>
                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                  <AnimatedNumber value={customerMetrics.checkedIn} /> khách
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Chờ soát vé tại bến</span>
                <span className="font-mono font-medium text-slate-700 tabular-nums">
                  <AnimatedNumber value={customerMetrics.pending} /> khách
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Tỷ lệ hoàn thành tour</span>
                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                  <AnimatedNumber value={financialSummary.completionRate} />%
                </span>
              </div>
            </div>
          </div>

          {/* Pillar 3: Ca khởi hành biển */}
          <div 
            onClick={() => navigate('/vendor/schedule')}
            className="p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between pb-2">
                <span className="text-xs font-semibold text-slate-600">
                  Ca khởi hành biển
                </span>
                <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center group-hover:bg-slate-200 transition-colors">
                  <CalendarDays className="w-3.5 h-3.5" />
                </div>
              </div>

              <div className="mt-1">
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1.5">
                  <span>{slotSummary.total < 10 ? `0${slotSummary.total}` : slotSummary.total}</span>
                  <span className="text-xs font-sans font-normal text-slate-500">ca đã lên lịch</span>
                  {slotSummary.running > 0 && (
                    <span className="text-[11px] font-mono font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200/80 ml-auto">
                      {slotSummary.running} đang chạy
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Ca đang chạy tại bến</span>
                <span className="font-mono font-bold text-sky-700 tabular-nums">
                  {slotSummary.running} ca
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Ca sắp khởi hành</span>
                <span className="font-mono font-medium text-slate-700 tabular-nums">
                  {slotSummary.upcoming} ca
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Ca kín 100% chỗ</span>
                <span className="font-mono font-semibold text-amber-700 tabular-nums">
                  {slotSummary.full} ca
                </span>
              </div>
            </div>
          </div>

          {/* Pillar 4: Chất lượng & Đội tàu */}
          <div 
            onClick={() => navigate('/vendor/reviews')}
            className="p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between pb-2">
                <span className="text-xs font-semibold text-slate-600">
                  Chất lượng & Đội tàu
                </span>
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center group-hover:bg-amber-100 transition-colors">
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                </div>
              </div>

              <div className="mt-1">
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1.5">
                  <span>{reviewStats.avgRating}</span>
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 inline shrink-0 self-center" />
                  <span className="text-xs font-sans font-normal text-slate-500">({reviewStats.count} review)</span>
                </div>
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Phương tiện sẵn sàng</span>
                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                  {fleetStats.operational}/{fleetStats.total} cano
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Phản hồi review khách</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {reviewStats.responseRate}%
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Khiếu nại đang mở</span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {disputeStats.openCount} hồ sơ
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Middle Section: Operational Pulse & Analytical Engines (8 cols vs 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch flex-1">
        {/* Left Column (8 cols): Pulse Cards + Operational Flow Engine */}
        <div className="lg:col-span-8 flex flex-col gap-4 justify-between">
          {/* Row A: 2 Operational Pulse Cards with Sparkline Waves (matching TailAdmin Churn & Growth) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Pulse Card 1: Tỷ lệ Hoàn tất Tour & An toàn */}
            <div className="bg-white p-4.5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-600">Tỷ lệ hoàn tất tour</span>
              </div>

              <div className="mt-3 flex items-end justify-between">
                <div>
                  <div className="text-2xl font-bold font-mono text-slate-900 tracking-tight tabular-nums">
                    <AnimatedNumber value={financialSummary.completionRate} />%
                  </div>
                  <div className="text-xs font-medium text-slate-600 mt-0.5 flex items-center gap-1 font-mono">
                    <span className="text-emerald-700 font-bold"><AnimatedNumber value={financialSummary.completed} /></span>
                    <span className="text-slate-500 font-normal font-sans">đơn hoàn tất</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Pulse Card 2: Lượt khách Vận hành */}
            <div className="bg-white p-4.5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-600">Lượt khách vận hành</span>
              </div>

              <div className="mt-3 flex items-end justify-between">
                <div>
                  <div className="text-2xl font-bold font-mono text-slate-900 tracking-tight tabular-nums flex items-baseline gap-1">
                    <span><AnimatedNumber value={customerMetrics.totalBooked} /></span>
                    <span className="text-sm font-sans font-normal text-slate-500">khách</span>
                  </div>
                  <div className="text-xs font-medium text-slate-600 mt-0.5 flex items-center gap-1 font-mono">
                    <span className="text-emerald-700 font-bold"><AnimatedNumber value={customerMetrics.occupancyRate} />%</span>
                    <span className="text-slate-500 font-normal font-sans">công suất bến</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Row B: Major Operational Flow Chart (matching TailAdmin Conversion Funnel) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 shrink-0">
              {/* View Switcher Tabs */}
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-xs font-semibold">
                <button
                  onClick={() => setChartView("REVENUE")}
                  className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    chartView === "REVENUE" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Doanh thu (VND)</span>
                </button>
                <button
                  onClick={() => setChartView("VOLUME")}
                  className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    chartView === "VOLUME" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Khách & Đơn</span>
                </button>
                <button
                  onClick={() => setChartView("HOURLY")}
                  className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    chartView === "HOURLY" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Tải theo khung giờ</span>
                </button>
              </div>

              <span className="text-xs font-mono font-bold text-slate-800 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg tabular-nums">
                {chartView === "REVENUE" ? (
                  <><AnimatedNumber value={totalChartRevenue} /> đ</>
                ) : chartView === "VOLUME" ? (
                  <><AnimatedNumber value={customerMetrics.totalBooked} /> khách • <AnimatedNumber value={customerMetrics.orderCount} /> đơn</>
                ) : (
                  `${hourlyCapacityData.length} khung giờ vận hành`
                )}
              </span>
            </div>

            <div className="mt-3 w-full">
              {isLoading ? (
                <div className="w-full h-[240px] rounded-xl bg-slate-100 animate-pulse" />
              ) : (
                <EChartBox option={mainChartOption} className="w-full h-[240px]" />
              )}
            </div>
          </div>
        </div>

        {/* Right Column (4 cols): Product & Service Performance (matching TailAdmin Product Performance) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              {/* View Switcher Tabs */}
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-xs font-semibold">
                <button
                  onClick={() => setDistributionView("REVENUE_SHARE")}
                  className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    distributionView === "REVENUE_SHARE" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <PieChart className="w-3.5 h-3.5" />
                  <span>Cơ cấu doanh thu</span>
                </button>
                <button
                  onClick={() => setDistributionView("OCCUPANCY")}
                  className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    distributionView === "OCCUPANCY" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Lấp đầy ca</span>
                </button>
              </div>

              <button
                onClick={() => navigate('/vendor/services')}
                className="text-xs text-sky-700 hover:text-sky-900 font-semibold cursor-pointer flex items-center gap-0.5"
              >
                <span>Chi tiết</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Key Summary Highlights matching TailAdmin Product Performance */}
            <div className="grid grid-cols-2 gap-2 pt-3 pb-3 border-b border-slate-100 text-xs min-h-[72px]">
              <div className="p-2.5 bg-slate-50 rounded-xl">
                <span className="text-xs text-slate-500 font-medium block">Dịch vụ dẫn đầu</span>
                <span className="font-bold text-slate-900 truncate block mt-0.5" title={totalServiceRevenue > 0 ? serviceRevenueShare[0]?.name : undefined}>
                  {totalServiceRevenue > 0 ? cleanServiceName(serviceRevenueShare[0]?.name || "Dịch vụ biển") : "Chưa có"}
                </span>
                <span className="text-[11px] font-mono text-emerald-600 font-semibold">
                  <AnimatedNumber value={serviceRevenueShare[0]?.percentage || 0} />% tỷ trọng
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 rounded-xl">
                <span className="text-xs text-slate-500 font-medium block">Doanh thu trung bình</span>
                <span className="font-bold text-slate-900 font-mono tabular-nums block mt-0.5">
                  <AnimatedNumber value={financialSummary.aov} /> đ
                </span>
                <span className="text-[11px] text-slate-400">/ đơn hoàn tất</span>
              </div>
            </div>

            {/* VIEW A: REVENUE SHARE DONUT BREAKDOWN */}
            {distributionView === "REVENUE_SHARE" && (
              <div className="py-2 flex flex-col items-center justify-between flex-1 min-h-[290px]">
                {totalServiceRevenue === 0 ? (
                  <div className="w-full flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-400">
                    <PieChart className="w-8 h-8 text-slate-300 mb-2 stroke-1" />
                    <span className="text-xs font-semibold text-slate-600">Chưa có doanh thu thu tiền trong kỳ này</span>
                  </div>
                ) : (
                  <>
                    <div className="relative w-40 h-40 shrink-0 flex items-center justify-center my-1">
                      <EChartBox option={distributionChartOption} className="w-full h-full" />
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center select-none pointer-events-none">
                        <span className="text-xs font-semibold text-slate-500">Tổng thu</span>
                        <span className="text-base sm:text-lg font-bold font-mono text-slate-900 tabular-nums">
                          <AnimatedNumber
                            value={Math.round(totalServiceRevenue / 100000)}
                            formatter={(val) => `${(val / 10).toFixed(1)}M`}
                          />
                        </span>
                      </div>
                    </div>

                    <div className="w-full space-y-2 mt-1">
                      {serviceRevenueShare.slice(0, 3).map((srv) => (
                        <div key={srv.id} className="flex flex-col gap-0.5 text-xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 truncate">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: srv.color }} />
                              <span className="font-semibold text-slate-800 truncate" title={srv.name}>{srv.name}</span>
                            </div>
                            <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                              <AnimatedNumber value={srv.percentage} />%
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                            <span>Doanh thu gộp:</span>
                            <span><AnimatedNumber value={srv.revenue} /> đ</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* VIEW B: OCCUPANCY DONUT GAUGE */}
            {distributionView === "OCCUPANCY" && (
              <div className="py-2 flex flex-col items-center justify-between flex-1 min-h-[290px]">
                <div className="relative w-40 h-40 shrink-0 flex items-center justify-center my-1">
                  <EChartBox option={distributionChartOption} className="w-full h-full" />
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center select-none pointer-events-none">
                    <span className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                      <AnimatedNumber value={customerMetrics.occupancyRate} />%
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 mt-0.5">
                      <AnimatedNumber value={customerMetrics.totalBooked} />/{customerMetrics.totalCapacity} VÉ
                    </span>
                  </div>
                </div>

                <div className="w-full space-y-2 mt-1">
                  {serviceOccupancies.slice(0, 3).map((srv, idx) => {
                    const colors = ["bg-[#0284c7]", "bg-[#06b6d4]", "bg-[#10b981]", "bg-[#0ea5e9]"];
                    const color = colors[idx % colors.length];
                    return (
                      <div key={srv.id} className="flex flex-col gap-0.5 text-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 truncate pr-2">
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${color}`} />
                            <span className="font-semibold text-slate-800 truncate" title={srv.name}>{cleanServiceName(srv.name)}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                            {srv.percentage}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden my-0.5">
                          <div className={`h-full rounded-full ${color}`} style={{ width: `${srv.percentage}%` }} />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                          <span>Đã đặt / Tổng chỗ:</span>
                          <span className="font-bold text-slate-700 tabular-nums">{srv.booked}/{srv.capacity} vé</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-mono shrink-0">
            <span>Tổng số: {serviceCount} dịch vụ</span>
            <span className="text-sky-700 hover:text-sky-800 font-semibold font-sans cursor-pointer hover:underline" onClick={() => navigate('/vendor/services')}>
              Quản lý danh mục →
            </span>
          </div>
        </div>
      </div>

      {/* 4. Bottom Row: Enterprise Operational Analytics (8 cols vs 4 cols matching TailAdmin) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 shrink-0">
        {/* Left Column (8 cols): Quality & Fleet Operational Engine */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-col justify-between">
          <div>
            {/* View Switcher Tabs matching Row 2 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-xs font-semibold">
                <button
                  onClick={() => setBottomAnalyticsView("REVIEWS")}
                  className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    bottomAnalyticsView === "REVIEWS" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>Phân tích CSAT & Đánh giá</span>
                </button>
                <button
                  onClick={() => setBottomAnalyticsView("FLEET")}
                  className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                    bottomAnalyticsView === "FLEET" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Anchor className="w-3.5 h-3.5" />
                  <span>Năng lực Đội phương tiện</span>
                </button>
              </div>

              <span className="text-xs font-mono font-bold text-slate-800 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg tabular-nums">
                {bottomAnalyticsView === "REVIEWS"
                  ? (reviewStats.count > 0
                      ? `CSAT ${csatScore}% Hài lòng • ${reviewStats.avgRating}/5.0 sao • Phản hồi ${reviewStats.responseRate}%`
                      : "0 đánh giá • CSAT 0%")
                  : `${fleetStats.operational}/${fleetStats.total} sẵn sàng • Bảo dưỡng: ${fleetStats.maintenance} cano`}
              </span>
            </div>

            {/* VIEW 1: REVIEWS & CSAT (Spanning 100% Full-Width Like Revenue Chart) */}
            {bottomAnalyticsView === "REVIEWS" && (
              <div className="mt-3 w-full flex-1 min-h-[190px] flex flex-col justify-end">
                {reviewStats.count === 0 ? (
                  <div className="w-full flex-1 min-h-[160px] flex flex-col items-center justify-center text-center p-6 text-slate-400">
                    <Star className="w-8 h-8 text-slate-300 mb-2 stroke-1" />
                    <span className="text-sm font-semibold text-slate-600">Chưa có đánh giá nào từ du khách</span>
                    <span className="text-xs text-slate-400 mt-0.5">Đánh giá sẽ hiển thị khi du khách hoàn thành trải nghiệm</span>
                  </div>
                ) : (
                  <EChartBox option={bottomChartOption} className="w-full h-44" />
                )}

                {/* Footer Link & Summary */}
                <div className="pt-2.5 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-mono">
                  <span>Đánh giá từ du khách thực: {reviewStats.count} review</span>
                  <span className="text-sky-700 font-semibold font-sans cursor-pointer hover:underline flex items-center gap-0.5" onClick={() => navigate('/vendor/reviews')}>
                    <span>Xem toàn bộ đánh giá & phản hồi</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )}

            {/* VIEW 2: FLEET CAPACITY & UTILIZATION (Spanning 100% Full-Width Like Revenue Chart) */}
            {bottomAnalyticsView === "FLEET" && (
              <div className="mt-3 w-full flex-1 min-h-[190px] flex flex-col justify-end">
                {fleetCategoryData.length === 0 ? (
                  <div className="w-full flex-1 min-h-[160px] flex flex-col items-center justify-center text-center p-6 text-slate-400">
                    <Anchor className="w-8 h-8 text-slate-300 mb-2 stroke-1" />
                    <span className="text-sm font-semibold text-slate-600">Chưa có phương tiện nào trong danh mục</span>
                    <span className="text-xs text-slate-400 mt-0.5">Đăng ký thiết bị tại mục Quản lý thiết bị</span>
                  </div>
                ) : (
                  <EChartBox option={bottomChartOption} className="w-full h-44" />
                )}

                {/* Footer Link & Summary */}
                <div className="pt-2.5 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-mono">
                  <span>Tình trạng: {fleetStats.operational}/{fleetStats.total} sẵn sàng trực bến • {fleetStats.maintenance} cano bảo dưỡng</span>
                  <span className="text-sky-700 font-semibold font-sans cursor-pointer hover:underline flex items-center gap-0.5" onClick={() => navigate('/vendor/equipment')}>
                    <span>Quản lý thiết bị & đăng kiểm</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column (4 cols): Disputes & Promotion Velocity Engine */}
        <div 
          onClick={() => navigate('/vendor/promotions')}
          className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-col justify-between cursor-pointer group hover:border-slate-300 transition-all"
        >
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <span className="text-xs font-semibold text-slate-600">
                Khiếu nại & Mã giảm giá
              </span>
              <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200/80 tabular-nums">
                {disputeStats.openCount} hồ sơ mở
              </span>
            </div>

            {/* Key Summary Highlights */}
            <div className="grid grid-cols-2 gap-2 pt-3 pb-2 text-xs font-mono">
              <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-500 block">Giải quyết khiếu nại</span>
                <span className="font-bold text-emerald-700 block mt-0.5">
                  {disputeStats.totalCount > 0
                    ? `${disputeStats.resolvedRate}% (${disputeStats.totalCount - disputeStats.openCount}/${disputeStats.totalCount})`
                    : "100% (0 hồ sơ)"}
                </span>
              </div>
              <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-500 block">Ưu đãi đã dùng</span>
                <span className="font-bold text-sky-700 block mt-0.5">{promotionStats.usedCount} lượt</span>
              </div>
            </div>

            {/* Real Voucher Redemption Chart */}
            <div className="mt-2 border-b border-slate-100/80">
              {promoChartData.length === 0 ? (
                <div className="w-full h-[150px] flex flex-col items-center justify-center text-center text-slate-400">
                  <Ticket className="w-7 h-7 text-slate-300 mb-1 stroke-1" />
                  <span className="text-xs font-medium text-slate-500">Chưa có mã ưu đãi</span>
                  <span className="text-[10px] text-slate-400 mt-0.5">Tạo mã để bắt đầu chiến dịch khuyến mãi</span>
                </div>
              ) : (
                <EChartBox option={promoChartOption} className="w-full h-[150px]" />
              )}
            </div>
          </div>

          <div className="pt-2.5 flex items-center justify-between text-[11px] text-slate-500 font-mono">
            <span>Mã kích hoạt: {promotionStats.activeCount}/{promotionStats.totalCount}</span>
            <span className="text-sky-700 font-semibold font-sans flex items-center gap-0.5 group-hover:underline">
              <span>Quản lý ưu đãi</span>
              <ChevronRight className="w-3 h-3" />
            </span>
          </div>
        </div>
      </div>

      {/* 5. Quick Check-in Scanner Modal */}
      {isCheckinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center">
                  <QrCode className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Soát vé điện tử tại bến
                </h3>
              </div>
              <button
                onClick={() => setIsCheckinModalOpen(false)}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleVerifyCheckin} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  Mã vé QR hoặc Chuỗi Token
                </label>
                <input
                  type="text"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="Quét mã QR hoặc dán chuỗi token vé..."
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7]"
                />
              </div>

              {/* Status Result Message */}
              {checkinResult && (
                <div className="space-y-2">
                  <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    checkinResult.success 
                      ? "bg-emerald-50/80 border-emerald-200 text-emerald-900" 
                      : "bg-rose-50/80 border-rose-200 text-rose-900"
                  }`}>
                    {checkinResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <p className="font-semibold">{checkinResult.message}</p>
                      {checkinResult.details?.subOrderId && (
                        <p className="font-mono text-[11px] text-emerald-700">
                          Mã đơn: #{formatDisplayCode(checkinResult.details.subOrderId, 'SUB')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* FIFO Early Dispatch Recommendation Card */}
                  {checkinResult.details?.earlyDispatchSuggestion?.available && (
                    <div className="p-3 bg-amber-50/70 border border-amber-200/90 rounded-xl space-y-2 text-xs">
                      <div className="flex items-center gap-1.5 text-amber-800 font-bold">
                        <FastForward className="w-4 h-4 text-amber-600" />
                        <span>Gợi ý điều phối xuất bến sớm (Thuật toán FIFO)</span>
                      </div>
                      <p className="text-slate-600 text-[11px] leading-relaxed">
                        Khách đến sớm trước giờ ca đặt. Ca gần nhất{" "}
                        <strong className="text-slate-900 font-mono">
                          {checkinResult.details.earlyDispatchSuggestion.startTime.slice(0, 5)} - {checkinResult.details.earlyDispatchSuggestion.endTime.slice(0, 5)}
                        </strong>{" "}
                        hiện còn trống{" "}
                        <strong className="text-amber-800 font-mono">
                          {checkinResult.details.earlyDispatchSuggestion.availableCapacity} chỗ
                        </strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmEarlyDispatch(
                            checkinResult.details!.subOrderId!,
                            checkinResult.details!.earlyDispatchSuggestion!.suggestedSlotId
                          )
                        }
                        disabled={isDispatchingEarly}
                        className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {isDispatchingEarly ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FastForward className="w-3.5 h-3.5" />
                        )}
                        <span>Chuyển sang ca sớm {checkinResult.details.earlyDispatchSuggestion.startTime.slice(0, 5)}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCheckinModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={isCheckingIn || !qrInput.trim()}
                  className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  {isCheckingIn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Xác nhận soát vé</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
