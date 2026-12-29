import { formatVnd } from "../../../utils/formatVnd";
import { MoneyAmount } from "../../../components/common/MoneyAmount";
import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import {
  vendorReportService,
  type BookingReportItemDto,
  type RevenueReportItemDto,
  type VendorBreakdownResponseDto,
  type VendorDashboardResponse,
} from "../../../services/vendorReportService";
import {
  vendorSettlementService,
  type SettlementResponse,
} from "../../../services/vendorSettlementService";
import { reviewService, type ReviewResponse } from "../../../services/reviewService";
import { toast } from "../../../store/useToastStore";
import {
  computePreviousRange,
  diffDaysInclusive,
  formatPeriodDelta,
  getPresetDateRange,
  type IsoDateRange,
} from "../../../utils/analyticsDateRange";
import {
  buildContinuousDailyTrend,
  buildRatingDistribution5To1,
  clampOccupancyRate,
  computeNoShowRate,
  resolveServiceRevenueChart,
} from "../utils/vendorAnalyticsHelpers";
import {
  Download,
  BarChart3,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Star,
  ArrowUpRight,
} from "lucide-react";
import {
  AtlasPageHeader,
  AtlasFinancialGrid,
  AtlasMetricCard,
  AtlasBadge,
  AtlasButton,
} from "../../../components/vendor/atlas/AtlasDesignSystem";
import { AtlasDateRangePicker } from "../../../components/common/AtlasDateRangePicker";
import { EChartBox, type EChartsOption } from "../../../components/common/EChartBox";
import { DANASEA_CHART_COLORS } from "../../../components/common/chartTheme";
import { MetricInfoTooltip } from "../../../components/common/MetricInfoTooltip";
import { ReviewCoachingView } from "../Reviews/ReviewCoachingView";

type ReportPreset = "7d" | "30d" | "90d" | "12m" | "custom";
type ChartMode = "revenue" | "orders";

const CANCEL_REASON_LABELS: Record<string, string> = {
  CUSTOMER_CANCEL: "Khách hàng hủy",
  CUSTOMER_REQUEST: "Khách yêu cầu hủy",
  WEATHER: "Thời tiết xấu",
  BAD_WEATHER: "Thời tiết xấu",
  VENDOR_FAULT: "Lỗi từ đối tác",
  SYSTEM_FAULT: "Sự cố hệ thống",
  PAYMENT_TIMEOUT: "Quá hạn thanh toán",
  EXPIRED: "Quá hạn thanh toán",
  HOLD_EXPIRED: "Quá hạn giữ chỗ",
  VENDOR_CANCEL: "Đối tác hủy",
  VENDOR_REJECT: "Đối tác từ chối",
  ADMIN_CANCEL: "Quản trị viên hủy",
  ADMIN_OVERRIDE: "Quản trị viên xử lý",
  DISPUTE: "Tranh chấp / Khiếu nại",
  COMPENSATION: "Bồi hoàn dịch vụ",
  FORCE_MAJEURE: "Bất khả kháng",
  UNKNOWN: "Chưa phân loại lý do",
};

const DONUT_COLORS = [
  DANASEA_CHART_COLORS.primary,
  DANASEA_CHART_COLORS.emerald,
  DANASEA_CHART_COLORS.amber,
  DANASEA_CHART_COLORS.slate,
];
const CANCEL_BAR_COLORS = ["#f43f5e", "#f59e0b", "#0ea5e9", "#64748b"];
const SHIFT_BAR_COLORS = ["#0ea5e9", "#10b981", "#f59e0b"];

function formatAxisTick(value: number): string {
  if (value === 0) return "0";
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(value);
}

function enumerateMonthKeys(from: string, to: string): { prefix: string; label: string }[] {
  const start = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
  const keys: { prefix: string; label: string }[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth() + 1;
    keys.push({
      prefix: `${y}-${String(m).padStart(2, "0")}`,
      label: `T${m}/${String(y).slice(2)}`,
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
}

export function BusinessReportDashboard() {
  const [preset, setPreset] = useState<ReportPreset>("30d");
  const [range, setRange] = useState<IsoDateRange>(() => getPresetDateRange("30d"));
  const [chartMode, setChartMode] = useState<ChartMode>("revenue");
  const [showCoaching, setShowCoaching] = useState<boolean>(false);

  const [metrics, setMetrics] = useState<VendorDashboardResponse | null>(null);
  const [prevMetrics, setPrevMetrics] = useState<VendorDashboardResponse | null>(null);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItemDto[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingReportItemDto[]>([]);
  const [breakdown, setBreakdown] = useState<VendorBreakdownResponseDto | null>(null);
  const [settlements, setSettlements] = useState<SettlementResponse[]>([]);
  const [reviews, setReviews] = useState<ReviewResponse[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [partialErrors, setPartialErrors] = useState<string[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExportMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [exportMenuOpen]);

  useEffect(() => {
    let isMounted = true;
    const { from, to } = range;
    const prevRange = diffDaysInclusive(from, to) > 0 ? computePreviousRange(range) : range;

    Promise.allSettled([
      vendorReportService.getVendorDashboard(from, to),
      vendorReportService.getVendorDashboard(prevRange.from, prevRange.to),
      vendorReportService.getRevenueReport(from, to, "day"),
      vendorReportService.getBookingReport(from, to, "day"),
      vendorReportService.getBreakdownReport(from, to),
      vendorSettlementService.getSettlements(),
      reviewService.getVendorReviews(0, 100),
    ]).then(([dashRes, prevDashRes, revRes, bookRes, breakdownRes, settleRes, reviewsRes]) => {
      if (!isMounted) return;

      if (dashRes.status === "rejected" && revRes.status === "rejected") {
        setLoadError("Không thể tải dữ liệu báo cáo kinh doanh. Vui lòng thử lại.");
        setPartialErrors([]);
      } else {
        setLoadError(null);
        const failedSections: string[] = [];
        if (dashRes.status === "rejected") failedSections.push("tổng quan KPI");
        if (revRes.status === "rejected") failedSections.push("doanh thu");
        if (bookRes.status === "rejected") failedSections.push("đơn hàng");
        if (breakdownRes.status === "rejected") failedSections.push("phân tích dịch vụ");
        if (settleRes.status === "rejected") failedSections.push("đối soát");
        if (reviewsRes.status === "rejected") failedSections.push("đánh giá");
        setPartialErrors(failedSections);
      }

      if (dashRes.status === "fulfilled" && dashRes.value) {
        setMetrics(dashRes.value);
      } else {
        setMetrics({
          totalRevenue: 0,
          netPayout: 0,
          newOrders: 0,
          completedOrders: 0,
          completionRate: 0,
          cancellationRate: 0,
          alerts: [],
        });
      }

      setPrevMetrics(prevDashRes.status === "fulfilled" && prevDashRes.value ? prevDashRes.value : null);
      setRevenueItems(revRes.status === "fulfilled" && revRes.value?.items ? revRes.value.items : []);
      setBookingItems(bookRes.status === "fulfilled" && bookRes.value?.items ? bookRes.value.items : []);
      setBreakdown(breakdownRes.status === "fulfilled" && breakdownRes.value ? breakdownRes.value : null);
      setSettlements(
        settleRes.status === "fulfilled" && settleRes.value?.content ? settleRes.value.content : [],
      );
      setReviews(
        reviewsRes.status === "fulfilled" && reviewsRes.value?.content ? reviewsRes.value.content : [],
      );

      setIsLoading(false);
    });

    return () => {
      isMounted = false;
    };
  }, [range, reloadTick]);

  const handleChangePreset = (nextPreset: Exclude<ReportPreset, "custom">) => {
    setIsLoading(true);
    setPreset(nextPreset);
    setRange(getPresetDateRange(nextPreset));
  };

  const handleCustomRangeChange = (nextRange: IsoDateRange) => {
    const span = diffDaysInclusive(nextRange.from, nextRange.to);
    if (span > 3660) {
      toast.error("Khoảng thời gian báo cáo tối đa là 10 năm (3.660 ngày).");
      return;
    }
    setIsLoading(true);
    setPreset("custom");
    setRange(nextRange);
  };

  const handleRetry = () => {
    setIsLoading(true);
    setReloadTick((t) => t + 1);
  };

  const handleExportReport = async (type: "revenue" | "bookings") => {
    setExportMenuOpen(false);
    setIsExporting(true);
    const activeGroupBy = diffDaysInclusive(range.from, range.to) > 90 ? "month" : "day";
    try {
      const blob = await vendorReportService.exportReport(type, range.from, range.to, activeGroupBy);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download =
          type === "revenue"
            ? `DANASEA_DOANH_THU_${range.from}_${range.to}.csv`
            : `DANASEA_DON_HANG_${range.from}_${range.to}.csv`;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        URL.revokeObjectURL(url);
      }
      toast.success(
        type === "revenue"
          ? "Đã tải báo cáo doanh thu thành công."
          : "Đã tải báo cáo đơn hàng thành công.",
      );
    } catch {
      toast.error("Không thể xuất báo cáo. Vui lòng thử lại.");
    } finally {
      setIsExporting(false);
    }
  };

  const settlementsInRangeCount = useMemo(
    () => settlements.filter((s) => s.periodEnd >= range.from && s.periodStart <= range.to).length,
    [settlements, range],
  );

  const financialTotals = useMemo(() => {
    return revenueItems.reduce(
      (acc, item) => ({
        gmv: acc.gmv + (Number(item.gmv) || 0),
        discount: acc.discount + (Number(item.discountAmount) || 0),
        collectedCash: acc.collectedCash + (Number(item.collectedCash) || 0),
        refunds: acc.refunds + (Number(item.refunds) || 0),
        commission: acc.commission + (Number(item.platformCommission) || 0),
        netPayout: acc.netPayout + (Number(item.netVendorPayout) || 0),
        paidOrders: acc.paidOrders + (Number(item.orderCount) || 0),
      }),
      {
        gmv: 0,
        discount: 0,
        collectedCash: 0,
        refunds: 0,
        commission: 0,
        netPayout: 0,
        paidOrders: 0,
      },
    );
  }, [revenueItems]);

  const totalRevenueCalc =
    revenueItems.length > 0
      ? Math.round(financialTotals.collectedCash)
      : Number(metrics?.totalRevenue) || 0;
  const netPayoutCalc =
    revenueItems.length > 0
      ? Math.round(financialTotals.netPayout)
      : Number(metrics?.netPayout) || 0;
  const completedOrdersCalc = Number(metrics?.completedOrders) || 0;
  const cancellationRateCalc = Number(metrics?.cancellationRate) || 0;
  const avgOrderValue =
    financialTotals.paidOrders > 0
      ? Math.round(totalRevenueCalc / financialTotals.paidOrders)
      : 0;

  const coastalOps = useMemo(() => {
    const s = breakdown?.summary;
    const checkedInCount = Math.max(0, Number(s?.checkedInCount) || 0);
    const noShowCount = Math.max(0, Number(s?.noShowCount) || 0);
    const paidOrderCount = Math.max(0, Number(s?.paidOrderCount) || 0);
    const bookedSeats = Math.max(0, Number(s?.totalBookedSeats) || 0);
    const totalCapacity = Math.max(0, Number(s?.totalCapacity) || 0);
    const occupancyRate = clampOccupancyRate(bookedSeats, totalCapacity);
    const noShowRate =
      s?.noShowRate != null && Number.isFinite(Number(s.noShowRate))
        ? Math.min(100, Math.max(0, Number(s.noShowRate)))
        : computeNoShowRate(checkedInCount, noShowCount);
    const earlyDispatchedCount = Math.max(0, Number(s?.earlyDispatchedCount) || 0);
    return {
      occupancyRate,
      bookedSeats,
      totalCapacity,
      checkedInCount,
      noShowCount,
      noShowRate,
      paidOrderCount,
      earlyDispatchedCount,
    };
  }, [breakdown]);

  // Continuous daily trend up to 60 days; monthly aggregation for 90d / 12m / long custom windows
  const trendBars = useMemo(() => {
    const spanDays = diffDaysInclusive(range.from, range.to);
    if (spanDays > 0 && spanDays <= 60) {
      return buildContinuousDailyTrend(revenueItems, bookingItems, range);
    }

    const months = enumerateMonthKeys(range.from, range.to);
    return months.map(({ prefix, label }) => {
      let revenue = 0;
      let net = 0;
      let paidOrders = 0;
      let totalOrders = 0;
      let completedOrders = 0;
      let cancelledOrders = 0;
      revenueItems.forEach((item) => {
        if (item.periodKey.startsWith(prefix)) {
          revenue += Number(item.collectedCash) || 0;
          net += Number(item.netVendorPayout) || 0;
          paidOrders += Number(item.orderCount) || 0;
        }
      });
      bookingItems.forEach((item) => {
        if (item.periodKey.startsWith(prefix)) {
          totalOrders += Number(item.totalOrders) || 0;
          completedOrders += Number(item.completedOrders) || 0;
          cancelledOrders += Number(item.cancelledOrders) || 0;
        }
      });
      return {
        label,
        revenue: Math.round(revenue),
        net: Math.round(net),
        paidOrders,
        totalOrders,
        completedOrders,
        cancelledOrders,
      };
    });
  }, [range, revenueItems, bookingItems]);

  const totalBookingOrders = useMemo(
    () => trendBars.reduce((sum, b) => sum + b.totalOrders, 0),
    [trendBars],
  );
  const totalCancelledOrders = useMemo(
    () => trendBars.reduce((sum, b) => sum + b.cancelledOrders, 0),
    [trendBars],
  );

  // Cancellation reasons aggregated from /api/vendor/reports/bookings
  const cancelReasonRows = useMemo(() => {
    const counts = new Map<string, number>();
    bookingItems.forEach((item) => {
      Object.entries(item.cancellationReasonBreakdown || {}).forEach(([code, cnt]) => {
        const n = Number(cnt) || 0;
        if (n > 0) counts.set(code, (counts.get(code) || 0) + n);
      });
      const unknown = Number(item.unknownCancellationCount) || 0;
      if (unknown > 0) {
        counts.set("UNKNOWN", (counts.get("UNKNOWN") || 0) + unknown);
      }
    });
    const total = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);
    return Array.from(counts.entries())
      .map(([code, count]) => ({
        code,
        label: CANCEL_REASON_LABELS[code] || code,
        count,
        pct: total > 0 ? Math.round((count / total) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [bookingItems]);

  const totalReasonCancels = useMemo(
    () => cancelReasonRows.reduce((sum, r) => sum + r.count, 0),
    [cancelReasonRows],
  );

  // Peak booking time buckets strictly from Backend breakdown SSOT
  const timeSlotBuckets = useMemo(() => {
    const defaults = [
      { id: "morning", shortLabel: "Sáng", rangeLabel: "05:00–11:59", orders: 0, revenue: 0, pct: 0 },
      { id: "noon", shortLabel: "Trưa", rangeLabel: "12:00–14:59", orders: 0, revenue: 0, pct: 0 },
      { id: "afternoon", shortLabel: "Chiều / Tối", rangeLabel: "15:00–21:00", orders: 0, revenue: 0, pct: 0 },
    ];
    if (!breakdown?.shiftBuckets?.length) return defaults;
    return breakdown.shiftBuckets.map((b) => ({
      id: b.id,
      shortLabel: b.shortLabel,
      rangeLabel: b.rangeLabel,
      orders: Number(b.orders) || 0,
      revenue: Math.round(Number(b.revenue) || 0),
      pct: Math.round(Number(b.sharePercent) || 0),
    }));
  }, [breakdown]);

  const shiftYMax = useMemo(
    () => Math.max(2, Math.ceil(Math.max(...timeSlotBuckets.map((b) => b.orders), 1) / 2) * 2),
    [timeSlotBuckets],
  );

  const totalTimeBucketOrders = useMemo(
    () => timeSlotBuckets.reduce((sum, b) => sum + b.orders, 0),
    [timeSlotBuckets],
  );

  // Service breakdown strictly from Backend breakdown SSOT (including occupancyRate & conversionRate)
  const serviceRevenueBreakdown = useMemo(() => {
    const items = breakdown?.serviceBreakdown ?? [];
    if (items.length === 0) return [];
    return items.map((s) => {
      const rev = Math.round(Number(s.revenue) || 0);
      const bookedSeats = Number(s.bookedSeats) || 0;
      const totalCapacity = Number(s.totalCapacity) || 0;
      const viewCount = Number(s.viewCount) || 0;
      const paidOrderCount = Number(s.paidOrderCount) || 0;
      const occupancyRate = clampOccupancyRate(bookedSeats, totalCapacity);
      const conversionRate =
        Number.isFinite(Number(s.conversionRate)) && Number(s.conversionRate) > 0
          ? Math.round(Number(s.conversionRate) * 10) / 10
          : viewCount > 0
            ? Math.round((paidOrderCount / viewCount) * 1000) / 10
            : 0;

      return {
        id: s.serviceId,
        name: s.serviceName,
        revenue: rev,
        paidOrderCount,
        cancelledCount: Number(s.cancelledCount) || 0,
        cancelRate: Math.round(Number(s.cancellationRate) || 0),
        bookedSeats,
        totalCapacity,
        occupancyRate,
        viewCount,
        conversionRate,
        avgRating: s.avgRating,
        ratingCount: Number(s.ratingCount) || 0,
        status: s.status,
      };
    });
  }, [breakdown]);

  // Donut <= 4 slices OR Horizontal Bar when > 4 services with positive revenue
  const serviceChartModel = useMemo(
    () =>
      resolveServiceRevenueChart(
        serviceRevenueBreakdown,
        (s) => s.name,
        (s) => s.revenue,
      ),
    [serviceRevenueBreakdown],
  );

  // Filter reviews to match the selected reporting date range
  const periodReviews = useMemo(() => {
    return reviews.filter((r) => {
      if (!r.createdAt) return false;
      const dateIso = r.createdAt.slice(0, 10);
      return dateIso >= range.from && dateIso <= range.to;
    });
  }, [reviews, range.from, range.to]);

  // Rating 5★ -> 1★ Horizontal Bar data
  const ratingBuckets = useMemo(
    () => buildRatingDistribution5To1(periodReviews.map((r) => r.rating)),
    [periodReviews],
  );

  const avgReviewScore = useMemo(() => {
    if (periodReviews.length === 0) return 0;
    return Math.round((periodReviews.reduce((sum, r) => sum + r.rating, 0) / periodReviews.length) * 10) / 10;
  }, [periodReviews]);

  // Combo Trend Chart Option:
  // - revenue mode: Thực thu (Bar) + Thực nhận Net (Line)
  // - orders mode: Hoàn thành + Đã hủy (Bar) + Tỷ lệ hủy % (Line on secondary axis)
  const trendChartOption = useMemo<EChartsOption>(() => {
    const isRevenue = chartMode === "revenue";
    const labels = trendBars.map((b) => b.label);

    if (isRevenue) {
      return {
        tooltip: {
          trigger: "axis",
          confine: true,
          backgroundColor: "#0f172a",
          borderWidth: 0,
          textStyle: { color: "#f8fafc", fontSize: 12 },
          axisPointer: { type: "cross" },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params];
            const first = list[0] as { dataIndex?: number } | undefined;
            const item = trendBars[first?.dataIndex ?? 0];
            if (!item) return "";
            return [
              `<div style="font-weight:600;margin-bottom:4px">${item.label}</div>`,
              `<div>Thực thu: <b>${formatVnd(item.revenue)}</b></div>`,
              `<div>Thực nhận (Net): <b style="color:#34d399">${formatVnd(item.net)}</b></div>`,
              `<div style="color:#94a3b8;margin-top:2px">${item.paidOrders} đơn thu tiền</div>`,
            ].join("");
          },
        },
        legend: { top: 0, right: 0, textStyle: { color: "#475569", fontSize: 11.5 } },
        grid: { top: 32, right: 16, bottom: 26, left: 48 },
        xAxis: {
          type: "category",
          data: labels,
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisLabel: { color: "#475569", fontSize: 11, hideOverlap: true },
        },
        yAxis: {
          type: "value",
          splitLine: { lineStyle: { color: "#f1f5f9" } },
          axisLabel: { color: "#64748b", fontSize: 11, formatter: (v: number) => formatAxisTick(v) },
        },
        series: [
          {
            name: "Thực thu",
            type: "bar",
            barMaxWidth: 28,
            itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [5, 5, 0, 0] },
            data: trendBars.map((b) => b.revenue),
          },
          {
            name: "Thực nhận (Net)",
            type: "line",
            smooth: true,
            symbolSize: 6,
            lineStyle: { width: 2.5, color: DANASEA_CHART_COLORS.emerald },
            itemStyle: { color: DANASEA_CHART_COLORS.emerald },
            data: trendBars.map((b) => b.net),
          },
        ],
      };
    }

    const cancelRates = trendBars.map((b) =>
      b.totalOrders > 0 ? Math.round((b.cancelledOrders / b.totalOrders) * 1000) / 10 : 0,
    );

    return {
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? 0;
          const item = trendBars[idx];
          if (!item) return "";
          return [
            `<div style="font-weight:600;margin-bottom:4px">${item.label}</div>`,
            `<div>Hoàn thành: <b>${item.completedOrders} đơn</b></div>`,
            `<div>Đã hủy: <b style="color:#fb7185">${item.cancelledOrders} đơn</b> (${cancelRates[idx]}%)</div>`,
            `<div style="color:#94a3b8;margin-top:2px">Tổng phát sinh: ${item.totalOrders} đơn</div>`,
          ].join("");
        },
      },
      legend: { top: 0, right: 0, textStyle: { color: "#475569", fontSize: 11.5 } },
      grid: { top: 34, right: 44, bottom: 26, left: 42 },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisLabel: { color: "#475569", fontSize: 11, hideOverlap: true },
      },
      yAxis: [
        {
          type: "value",
          minInterval: 1,
          splitLine: { lineStyle: { color: "#f1f5f9" } },
          axisLabel: { color: "#64748b", fontSize: 11 },
        },
        {
          type: "value",
          min: 0,
          max: 100,
          splitLine: { show: false },
          axisLabel: { color: "#d97706", fontSize: 11, formatter: "{value}%" },
        },
      ],
      series: [
        {
          name: "Hoàn thành",
          type: "bar",
          barMaxWidth: 18,
          itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [4, 4, 0, 0] },
          data: trendBars.map((b) => b.completedOrders),
        },
        {
          name: "Đã hủy",
          type: "bar",
          barMaxWidth: 18,
          itemStyle: { color: DANASEA_CHART_COLORS.rose, borderRadius: [4, 4, 0, 0] },
          data: trendBars.map((b) => b.cancelledOrders),
        },
        {
          name: "Tỷ lệ hủy (%)",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          lineStyle: { width: 2, type: "dashed", color: DANASEA_CHART_COLORS.amber },
          itemStyle: { color: DANASEA_CHART_COLORS.amber },
          data: cancelRates,
        },
      ],
    };
  }, [chartMode, trendBars]);

  const serviceBreakdownOption = useMemo<EChartsOption>(() => {
    if (serviceChartModel.mode === "donut") {
      return {
        tooltip: {
          trigger: "item",
          confine: true,
          backgroundColor: "#0f172a",
          borderWidth: 0,
          textStyle: { color: "#f8fafc", fontSize: 12 },
          formatter: (params: unknown) => {
            const p = params as { name?: string; value?: number; percent?: number };
            return `<div style="font-weight:600;margin-bottom:2px">${p.name || ""}</div><div>${formatVnd(Number(p.value || 0))} (${p.percent ?? 0}%)</div>`;
          },
        },
        series: [
          {
            name: "Cơ cấu doanh thu",
            type: "pie",
            radius: ["62%", "88%"],
            center: ["50%", "50%"],
            padAngle: 2,
            label: { show: false },
            data: serviceChartModel.donutSlices.map((s, idx) => ({
              name: s.label,
              value: s.value,
              itemStyle: { color: DONUT_COLORS[idx % DONUT_COLORS.length] },
            })),
          },
        ],
      };
    }

    const asc = [...serviceChartModel.sortedBars].reverse();
    return {
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow" },
      },
      grid: { top: 8, right: 86, bottom: 16, left: 150 },
      xAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11, formatter: (v: number) => formatAxisTick(v) },
      },
      yAxis: {
        type: "category",
        data: asc.map((b) => b.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 11.5, width: 140, overflow: "truncate" },
      },
      series: [
        {
          name: "Doanh thu",
          type: "bar",
          barMaxWidth: 18,
          data: asc.map((b) => ({
            value: b.value,
            itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [0, 5, 5, 0] },
          })),
          label: {
            show: true,
            position: "right",
            color: "#334155",
            fontSize: 11,
            fontWeight: 600,
            formatter: (params: { dataIndex: number }) => {
              const b = asc[params.dataIndex];
              return b ? `${formatAxisTick(b.value)} (${b.percentage}%)` : "";
            },
          },
        },
      ],
    };
  }, [serviceChartModel]);

  const timeSlotChartOption = useMemo<EChartsOption>(
    () => ({
      grid: { top: 28, right: 16, bottom: 10, left: 36 },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const bucket = timeSlotBuckets[first?.dataIndex ?? 0];
          if (!bucket) return "";
          return [
            `<div style="font-weight:600;margin-bottom:4px">${bucket.shortLabel} (${bucket.rangeLabel})</div>`,
            `<div>Số lượng: <b>${bucket.orders} đơn</b> (${bucket.pct}%)</div>`,
            `<div>Doanh thu: <b>${formatVnd(Math.round(bucket.revenue))}</b></div>`,
          ].join("");
        },
      },
      xAxis: {
        type: "category",
        data: timeSlotBuckets.map((b) => b.shortLabel),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { show: false },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: shiftYMax,
        interval: shiftYMax / 2,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      series: [
        {
          name: "Đơn thu tiền",
          type: "bar",
          barMaxWidth: 88,
          label: {
            show: true,
            position: "top",
            formatter: "{c} đơn",
            color: "#1e293b",
            fontWeight: 600,
            fontSize: 12,
          },
          data: timeSlotBuckets.map((b, idx) => ({
            value: b.orders,
            itemStyle: {
              color: b.orders > 0 ? SHIFT_BAR_COLORS[idx % SHIFT_BAR_COLORS.length] : "#e2e8f0",
              borderRadius: [6, 6, 0, 0],
            },
          })),
        },
      ],
    }),
    [timeSlotBuckets, shiftYMax],
  );

  const ratingChartOption = useMemo<EChartsOption>(() => {
    const asc = [...ratingBuckets].reverse();
    return {
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow" },
      },
      grid: { top: 8, right: 78, bottom: 16, left: 56 },
      xAxis: {
        type: "value",
        min: 0,
        max: 100,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11, formatter: "{value}%" },
      },
      yAxis: {
        type: "category",
        data: asc.map((b) => b.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12, fontWeight: 600 },
      },
      series: [
        {
          name: "Đánh giá",
          type: "bar",
          barMaxWidth: 18,
          data: asc.map((b) => ({
            value: b.percentage,
            itemStyle: {
              color:
                b.star >= 4
                  ? DANASEA_CHART_COLORS.emerald
                  : b.star === 3
                    ? DANASEA_CHART_COLORS.amber
                    : DANASEA_CHART_COLORS.rose,
              borderRadius: [0, 5, 5, 0],
            },
          })),
          label: {
            show: true,
            position: "right",
            color: "#334155",
            fontSize: 11.5,
            fontWeight: 600,
            formatter: (params: { dataIndex: number }) => {
              const row = asc[params.dataIndex];
              return row ? `${row.percentage}% (${row.count})` : "";
            },
          },
        },
      ],
    };
  }, [ratingBuckets]);

  const cancelReasonChartOption = useMemo<EChartsOption>(() => {
    const ordered = [...cancelReasonRows].reverse();
    const maxCount = Math.max(2, ...ordered.map((r) => r.count));
    return {
      grid: { top: 8, right: 92, bottom: 20, left: 150 },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow" },
      },
      xAxis: {
        type: "value",
        min: 0,
        max: maxCount,
        minInterval: 1,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      yAxis: {
        type: "category",
        data: ordered.map((r) => r.label),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12, fontWeight: 500 },
      },
      series: [
        {
          name: "Đơn hủy",
          type: "bar",
          barMaxWidth: 22,
          data: ordered.map((row, idx) => {
            const origIdx = ordered.length - 1 - idx;
            return {
              value: row.count,
              itemStyle: {
                color: CANCEL_BAR_COLORS[origIdx % CANCEL_BAR_COLORS.length],
                borderRadius: [0, 5, 5, 0],
              },
            };
          }),
          label: {
            show: true,
            position: "right",
            formatter: (params: unknown) => {
              const p = params as { dataIndex?: number };
              const row = ordered[p.dataIndex ?? 0];
              return row ? `${row.count} đơn (${row.pct}%)` : "";
            },
            color: "#1e293b",
            fontWeight: 600,
            fontSize: 12,
          },
        },
      ],
    };
  }, [cancelReasonRows]);

  const rangeLabel =
    preset === "custom"
      ? `${range.from} → ${range.to}`
      : preset === "7d"
        ? "7 ngày qua"
        : preset === "30d"
          ? "30 ngày qua"
          : preset === "90d"
            ? "90 ngày qua"
            : "12 tháng qua";

  return (
    <div className="flex-1 w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      {/* 1. Header Toolbar */}
      <AtlasPageHeader
        title="Báo cáo phân tích kinh doanh"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 text-sm font-medium text-slate-600">
              {(["7d", "30d", "90d", "12m"] as const).map((r) => {
                const labels: Record<"7d" | "30d" | "90d" | "12m", string> = {
                  "7d": "7 ngày",
                  "30d": "30 ngày",
                  "90d": "90 ngày",
                  "12m": "12 tháng",
                };
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleChangePreset(r)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      preset === r
                        ? "bg-white text-slate-900 shadow-xs font-semibold"
                        : "hover:text-slate-900"
                    }`}
                  >
                    {labels[r]}
                  </button>
                );
              })}
            </div>

            <AtlasDateRangePicker
              from={range.from}
              to={range.to}
              onChange={handleCustomRangeChange}
              compact
            />

            <div ref={exportMenuRef} className="relative">
              <AtlasButton
                variant="outline"
                size="md"
                disabled={isExporting}
                onClick={() => setExportMenuOpen((prev) => !prev)}
                icon={<Download className="w-4 h-4 text-slate-500" />}
              >
                <span className="inline-flex items-center gap-1.5">
                  {isExporting ? "Đang xuất..." : "Xuất dữ liệu"}
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                </span>
              </AtlasButton>

              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-52 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => void handleExportReport("revenue")}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                  >
                    Báo cáo doanh thu (CSV)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportReport("bookings")}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                  >
                    Báo cáo đơn hàng (CSV)
                  </button>
                </div>
              )}
            </div>
          </div>
        }
      />

      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{loadError}</span>
          </div>
          <AtlasButton variant="outline" size="sm" onClick={handleRetry}>
            Thử lại
          </AtlasButton>
        </div>
      )}

      {!loadError && partialErrors.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>Không tải được dữ liệu: {partialErrors.join(", ")}. Số liệu liên quan có thể chưa đầy đủ.</span>
          </div>
          <AtlasButton variant="outline" size="sm" onClick={handleRetry}>
            Tải lại
          </AtlasButton>
        </div>
      )}

      {/* 2. Tier 1: 5 Core KPI Cards */}
      <AtlasFinancialGrid columns={5}>
        <AtlasMetricCard
          label="Tổng doanh thu"
          labelAction={<MetricInfoTooltip metricKey="COLLECTED_CASH" align="left" />}
          value={
            isLoading ? (
              <span className="inline-block h-7 w-32 rounded bg-slate-200/80 align-middle" />
            ) : (
              <MoneyAmount amount={totalRevenueCalc} fit />
            )
          }
          subtext={isLoading ? undefined : formatPeriodDelta(totalRevenueCalc, prevMetrics?.totalRevenue ?? null).label}
        />

        <AtlasMetricCard
          label="Thực nhận (Net)"
          labelAction={<MetricInfoTooltip metricKey="NET_PAYOUT" align="left" />}
          value={
            isLoading ? (
              <span className="inline-block h-7 w-32 rounded bg-slate-200/80 align-middle" />
            ) : (
              <MoneyAmount amount={netPayoutCalc} fit />
            )
          }
          accent="emerald"
          subtext={isLoading ? undefined : formatPeriodDelta(netPayoutCalc, prevMetrics?.netPayout ?? null).label}
        />

        <AtlasMetricCard
          label="Đơn hoàn thành"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-20 rounded bg-slate-200/80 align-middle" />
            ) : (
              `${completedOrdersCalc} đơn`
            )
          }
          subtext={
            isLoading
              ? undefined
              : formatPeriodDelta(completedOrdersCalc, prevMetrics?.completedOrders ?? null).label
          }
        />

        <AtlasMetricCard
          label="Tỷ lệ hủy đơn"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-16 rounded bg-slate-200/80 align-middle" />
            ) : (
              `${cancellationRateCalc}%`
            )
          }
          accent={!isLoading && cancellationRateCalc >= 20 ? "rose" : "slate"}
        />

        <AtlasMetricCard
          label="Giá trị TB / đơn"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-28 rounded bg-slate-200/80 align-middle" />
            ) : (
              <MoneyAmount amount={avgOrderValue} fit />
            )
          }
        />
      </AtlasFinancialGrid>

      {/* Coastal Dock Telemetry Strip: Load Factor, Check-in, No-Show Rate & FIFO Early Dispatch */}
      <div
        aria-label="Chỉ số vận hành bến biển và điều phối FIFO"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
            <span>Lấp đầy bến (Load Factor)</span>
            <MetricInfoTooltip metricKey="LOAD_FACTOR" align="left" />
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums text-slate-900">
            {isLoading ? "—" : `${coastalOps.occupancyRate}%`}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {coastalOps.bookedSeats}/{coastalOps.totalCapacity} chỗ đã đặt
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-600">Check-in hoàn tất tại bến</div>
          <div className="mt-1.5 text-xl font-bold tabular-nums text-emerald-700">
            {isLoading ? "—" : `${coastalOps.checkedInCount} lượt`}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            Trong {coastalOps.paidOrderCount} đơn thu tiền
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
            <span>Tỷ lệ vắng mặt (No-Show)</span>
            <MetricInfoTooltip metricKey="NO_SHOW_RATE" align="right" />
          </div>
          <div
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              coastalOps.noShowRate >= 10 ? "text-rose-600" : "text-slate-900"
            }`}
          >
            {isLoading ? "—" : `${coastalOps.noShowRate}%`}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {coastalOps.noShowCount} đơn khách không tới
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
            <span>Điều phối đi sớm (FIFO)</span>
            <MetricInfoTooltip metricKey="FIFO_DISPATCH" align="right" />
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums text-[#0B5D6F]">
            {isLoading ? "—" : `${coastalOps.earlyDispatchedCount} đơn`}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Đơn chuyển sang ca khởi hành sớm hơn
          </p>
        </div>
      </div>

      {/* 3. Tier 2: Combo Trend Chart + Financial Bridge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {chartMode === "revenue"
                  ? `Combo Doanh thu & Thực nhận (${rangeLabel})`
                  : `Đơn hàng & Tỷ lệ hủy (${rangeLabel})`}
              </h3>

              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => setChartMode("revenue")}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    chartMode === "revenue"
                      ? "bg-white text-slate-900 shadow-xs font-semibold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Doanh thu
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode("orders")}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    chartMode === "orders"
                      ? "bg-white text-slate-900 shadow-xs font-semibold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Đơn hàng
                </button>
              </div>
            </div>

            {isLoading ? (
              <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
            ) : (chartMode === "revenue" ? totalRevenueCalc : totalBookingOrders) === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-slate-600 text-xs gap-2 border border-dashed border-slate-200 rounded-xl">
                <BarChart3 className="w-7 h-7 text-slate-400 stroke-[1.5]" />
                <span>
                  {chartMode === "revenue"
                    ? "Chưa có doanh thu đã thanh toán trong kỳ này"
                    : "Chưa có đơn hàng phát sinh trong kỳ này"}
                </span>
              </div>
            ) : (
              <EChartBox
                option={trendChartOption}
                className="w-full h-64"
                ariaLabel="Biểu đồ kết hợp xu hướng doanh thu và đơn hàng"
              />
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 mt-4">
            {chartMode === "revenue" ? (
              <span>
                Thực thu:{" "}
                <strong className="text-slate-900 font-semibold tabular-nums">
                  {formatVnd(totalRevenueCalc)}
                </strong>{" "}
                · Thực nhận:{" "}
                <strong className="text-emerald-700 font-semibold tabular-nums">
                  {formatVnd(netPayoutCalc)}
                </strong>
                {settlementsInRangeCount > 0 ? ` (${settlementsInRangeCount} kỳ đối soát)` : ""}
              </span>
            ) : (
              <span>
                Tổng phát sinh:{" "}
                <strong className="text-slate-900 font-semibold tabular-nums">
                  {totalBookingOrders} đơn
                </strong>{" "}
                ({completedOrdersCalc} hoàn thành · {totalCancelledOrders} đã hủy)
              </span>
            )}
          </div>
        </div>

        {/* Financial Bridge */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">Phân rã tài chính kỳ này</h3>
            </div>

            {isLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="h-4 rounded bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : (
              <dl className="space-y-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <dt className="text-slate-600 inline-flex items-center gap-1">
                    <span>Giá trị đơn gốc (GMV)</span>
                    <MetricInfoTooltip metricKey="GMV" align="left" />
                  </dt>
                  <dd className="font-medium tabular-nums text-slate-900">
                    {formatVnd(Math.round(financialTotals.gmv))}
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <dt className="text-slate-600">Giảm giá / Khuyến mãi</dt>
                  <dd className="font-medium tabular-nums text-slate-700">
                    {financialTotals.discount > 0
                      ? `-${formatVnd(Math.round(financialTotals.discount))}`
                      : formatVnd(0)}
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-3 border-t border-slate-100">
                  <dt className="font-medium text-slate-800 inline-flex items-center gap-1">
                    <span>Thực thu</span>
                    <MetricInfoTooltip metricKey="COLLECTED_CASH" align="left" />
                  </dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {formatVnd(Math.round(financialTotals.collectedCash))}
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <dt className="text-slate-600">Hoàn tiền khách hàng</dt>
                  <dd className="font-medium tabular-nums text-rose-600">
                    {financialTotals.refunds > 0
                      ? `-${formatVnd(Math.round(financialTotals.refunds))}`
                      : formatVnd(0)}
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <dt className="text-slate-600 inline-flex items-center gap-1">
                    <span>Hoa hồng sàn</span>
                    <MetricInfoTooltip metricKey="COMMISSION" align="left" />
                  </dt>
                  <dd className="font-medium tabular-nums text-rose-600">
                    {financialTotals.commission > 0
                      ? `-${formatVnd(Math.round(financialTotals.commission))}`
                      : formatVnd(0)}
                  </dd>
                </div>
              </dl>
            )}
          </div>

          <div className="pt-3.5 border-t border-slate-200 mt-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1">
              <span>Thực nhận (Net)</span>
              <MetricInfoTooltip metricKey="NET_PAYOUT" align="left" />
            </span>
            <span className="text-lg font-bold tabular-nums text-emerald-700">
              {formatVnd(netPayoutCalc)}
            </span>
          </div>
        </div>
      </div>

      {/* 4. Tier 3: Service Breakdown (<=4 Donut or >4 Horizontal Bar) + Peak Booking Slots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Cơ cấu doanh thu theo dịch vụ</h3>
              <span className="text-xs text-slate-500">
                {serviceChartModel.mode === "donut"
                  ? "Tối đa 4 nhóm tỷ trọng"
                  : `${serviceChartModel.positiveCount} dịch vụ · Bar ngang`}
              </span>
            </div>

            {isLoading ? (
              <div className="h-52 rounded-xl bg-slate-100 animate-pulse" />
            ) : serviceChartModel.totalRevenue <= 0 ? (
              <div className="py-16 text-center text-slate-600 text-xs">
                Chưa có doanh thu theo dịch vụ trong kỳ này
              </div>
            ) : serviceChartModel.mode === "donut" ? (
              <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
                <div className="relative w-[196px] h-[196px] shrink-0">
                  <EChartBox
                    option={serviceBreakdownOption}
                    className="w-full h-full"
                    ariaLabel="Biểu đồ tròn cơ cấu doanh thu theo dịch vụ"
                  />
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span className="text-xl font-bold tabular-nums text-slate-900 leading-tight">
                      {formatAxisTick(serviceChartModel.totalRevenue)}
                    </span>
                    <span className="text-xs text-slate-500 mt-0.5">Tổng thu</span>
                  </div>
                </div>

                <div className="flex-1 w-full space-y-2.5">
                  {serviceChartModel.donutSlices.map((s, idx) => (
                    <div
                      key={s.label}
                      className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs bg-slate-50/70"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                        />
                        <span className="truncate font-medium text-slate-700">{s.label}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                        {formatVnd(s.value)}{" "}
                        <span className="text-slate-500 font-normal">({s.percentage}%)</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EChartBox
                option={serviceBreakdownOption}
                className="w-full h-[230px]"
                ariaLabel="Biểu đồ thanh ngang doanh thu theo dịch vụ"
              />
            )}
          </div>

          {!isLoading && serviceChartModel.totalRevenue > 0 && (
            <div className="pt-3 border-t border-slate-100 mt-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>Tổng doanh thu theo dịch vụ:</span>
              <strong className="font-semibold tabular-nums text-slate-900">
                {formatVnd(serviceChartModel.totalRevenue)}
              </strong>
            </div>
          )}
        </div>

        {/* Peak Booking Time Slots */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">Khung giờ đặt nhiều nhất</h3>
            </div>

            {isLoading ? (
              <div className="h-52 rounded-xl bg-slate-100 animate-pulse" />
            ) : totalTimeBucketOrders > 0 ? (
              <div className="pt-1">
                <EChartBox
                  option={timeSlotChartOption}
                  className="w-full h-48"
                  ariaLabel="Biểu đồ đơn đặt theo khung giờ trong ngày"
                />
                <div className="flex items-start justify-around gap-1 pl-9 pr-4 pt-1 text-center">
                  {timeSlotBuckets.map((bucket) => (
                    <div key={bucket.id} className="flex-1 min-w-0 text-[11px] font-medium tabular-nums text-slate-600">
                      {bucket.pct}%
                    </div>
                  ))}
                </div>
                <details className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600">
                  <summary className="cursor-pointer font-semibold text-slate-800">Doanh thu theo khung giờ</summary>
                  <dl className="mt-2 space-y-2">
                    {timeSlotBuckets.map((bucket) => (
                      <div key={bucket.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <dt>{bucket.shortLabel} · {bucket.rangeLabel}</dt>
                        <dd className="font-semibold text-slate-900"><MoneyAmount amount={bucket.revenue} /></dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </div>
            ) : (
              <div className="py-16 text-center text-slate-600 text-xs">
                Chưa có dữ liệu khung giờ trong kỳ này
              </div>
            )}
          </div>

          {!isLoading && totalTimeBucketOrders > 0 && (
            <div className="pt-3 border-t border-slate-100 mt-4 flex items-center justify-between text-xs text-slate-600">
              <span>Tổng đơn thu tiền:</span>
              <strong className="font-semibold tabular-nums text-slate-900">
                {totalTimeBucketOrders} đơn
              </strong>
            </div>
          )}
        </div>
      </div>

      {/* 5. Tier 4: Ratings 5 -> 1 Horizontal Bar + Cancellation Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Phân bố đánh giá (5 sao → 1 sao)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Trung bình {avgReviewScore} / 5.0 sao · {periodReviews.length} đánh giá
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCoaching((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <span>Phân tích 4 trụ cột</span>
                  {showCoaching ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                <Link
                  to="/vendor/reviews"
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-sky-700 hover:underline"
                >
                  <span>Đánh giá</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            {isLoading ? (
              <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
            ) : periodReviews.length === 0 ? (
              <div className="py-12 text-center text-slate-600 text-xs">
                Chưa có đánh giá nào trong khoảng thời gian này
              </div>
            ) : (
              <EChartBox
                option={ratingChartOption}
                className="w-full h-44"
                ariaLabel="Biểu đồ thanh ngang phân bố đánh giá từ 5 sao đến 1 sao"
              />
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">Phân rã lý do hủy đơn</h3>
              {!isLoading && totalReasonCancels > 0 && (
                <span className="text-xs text-slate-600">
                  Tổng đơn hủy:{" "}
                  <strong className="font-semibold tabular-nums text-rose-700">
                    {totalReasonCancels} đơn ({cancellationRateCalc}%)
                  </strong>
                </span>
              )}
            </div>

            {isLoading ? (
              <div className="h-44 rounded-xl bg-slate-100 animate-pulse" />
            ) : cancelReasonRows.length > 0 ? (
              <EChartBox
                option={cancelReasonChartOption}
                className="w-full h-44"
                ariaLabel="Biểu đồ thanh ngang lý do hủy đơn"
              />
            ) : (
              <div className="py-12 text-center text-slate-600 text-xs">
                Không có đơn hủy trong kỳ này
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expandable 4-Pillar Coaching Section (GUIDE / SAFETY / PUNCTUALITY / VALUE) */}
      {showCoaching && (
        <section
          aria-label="Phân tích chuyên sâu 4 trụ cột chất lượng"
          className="bg-slate-50/70 rounded-2xl border border-slate-200/80 p-4"
        >
          <ReviewCoachingView />
        </section>
      )}

      {/* 6. Tier 5: Service Performance Ranking Table (with Load Factor % & Conversion Rate %) */}
      <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Bảng xếp hạng hiệu suất dịch vụ
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f8f9fa] border-b border-slate-200/80 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3.5 px-4">Tên tour / Dịch vụ</th>
                <th className="py-3.5 px-4 text-right">Lượt xem</th>
                <th className="py-3.5 px-4 text-right">Đơn thu tiền</th>
                <th className="py-3.5 px-4 text-right">Chuyển đổi</th>
                <th className="py-3.5 px-4 text-right">
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>Lấp đầy (Load Factor)</span>
                    <MetricInfoTooltip metricKey="LOAD_FACTOR" align="right" />
                  </span>
                </th>
                <th className="py-3.5 px-4 text-right">Tỷ lệ hủy</th>
                <th className="py-3.5 px-4 text-right">Đánh giá</th>
                <th className="py-3.5 px-4 text-right">Doanh thu</th>
                <th className="py-3.5 px-4 text-center">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    {Array.from({ length: 9 }).map((__, colIdx) => (
                      <td key={colIdx} className="py-3.5 px-4">
                        <div className="h-4 w-16 rounded bg-slate-200/80" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : serviceRevenueBreakdown.length > 0 ? (
                serviceRevenueBreakdown.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-medium text-slate-900 max-w-xs truncate">
                      {s.name}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-slate-600">
                      {s.viewCount.toLocaleString("vi-VN")}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {s.paidOrderCount} đơn
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {s.viewCount > 0 ? `${s.conversionRate}%` : "—"}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      <div className="inline-flex flex-col items-end">
                        <span
                          className={
                            s.occupancyRate >= 95
                              ? "font-semibold text-amber-700"
                              : "font-medium text-slate-900"
                          }
                        >
                          {s.occupancyRate}%
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {s.bookedSeats}/{s.totalCapacity} chỗ
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      <span className={s.cancelRate >= 20 ? "font-semibold text-rose-600" : "text-slate-600"}>
                        {s.cancelRate}%
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {s.ratingCount > 0 && s.avgRating != null ? (
                        <span className="inline-flex items-center justify-end gap-1 text-slate-800 font-medium">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                          {Number(s.avgRating).toFixed(2)}
                          <span className="text-slate-500 font-normal">({s.ratingCount})</span>
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                      {formatVnd(s.revenue)}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <AtlasBadge
                        label={s.status === "PUBLISHED" ? "Đang hoạt động" : s.status}
                        variant={s.status === "PUBLISHED" ? "success" : "neutral"}
                      />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-600 text-sm">
                    Chưa có dữ liệu dịch vụ trong hệ thống
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
