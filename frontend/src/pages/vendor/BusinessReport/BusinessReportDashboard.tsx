import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  vendorReportService,
  type BookingReportItemDto,
  type RevenueReportItemDto,
  type VendorDashboardResponse,
} from "../../../services/vendorReportService";
import { vendorService } from "../../../services/vendorService";
import type { VendorServiceDto } from "../../../types/vendorService";
import {
  vendorSettlementService,
  type SettlementResponse,
} from "../../../services/vendorSettlementService";
import { vendorOrderService } from "../../../services/vendorOrderService";
import type { VendorSubOrderDto } from "../../../types/vendorOrder";
import { toast } from "../../../store/useToastStore";
import {
  Download,
  BarChart3,
  AlertCircle,
  ChevronDown,
  Star,
} from "lucide-react";
import {
  AtlasPageHeader,
  AtlasMetricCard,
  AtlasBadge,
  AtlasButton,
} from "../../../components/vendor/atlas/AtlasDesignSystem";
import { EChartBox, type EChartsOption } from "../../../components/vendor/atlas/EChartBox";

type ReportRange = "7d" | "30d" | "90d" | "12m";
type ChartMode = "revenue" | "orders";

const COLLECTED_PAYMENT_STATUSES = new Set(["PAID", "NO_REFUND"]);
const PAID_ORDER_STATUSES = new Set([
  "CONFIRMED",
  "CHECKED_IN",
  "IN_PROGRESS",
  "COMPLETED",
  "NO_SHOW",
]);

const CANCEL_REASON_LABELS: Record<string, string> = {
  CUSTOMER_CANCEL: "Khách hàng hủy",
  CUSTOMER_REQUEST: "Khách yêu cầu hủy",
  WEATHER: "Thời tiết xấu",
  BAD_WEATHER: "Thời tiết xấu",
  PAYMENT_TIMEOUT: "Quá hạn thanh toán",
  EXPIRED: "Quá hạn thanh toán",
  HOLD_EXPIRED: "Quá hạn giữ chỗ",
  VENDOR_CANCEL: "Đối tác hủy",
  VENDOR_REJECT: "Đối tác từ chối",
  ADMIN_CANCEL: "Quản trị viên hủy",
  FORCE_MAJEURE: "Bất khả kháng",
  UNKNOWN: "Chưa phân loại lý do",
};

const DONUT_COLORS = ["#0ea5e9", "#10b981", "#f59e0b", "#06b6d4", "#f97316"];
const CANCEL_BAR_COLORS = ["#f43f5e", "#f59e0b", "#0ea5e9", "#64748b"];
const SHIFT_BAR_COLORS = ["#0ea5e9", "#10b981", "#f59e0b"];

function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function computeNiceMax(rawMax: number): number {
  if (rawMax <= 0) return 1_000_000;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  if (normalized <= 1) return magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 2.5) return 2.5 * magnitude;
  if (normalized <= 4) return 4 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  if (normalized <= 8) return 8 * magnitude;
  return 10 * magnitude;
}

function computeNiceIntegerMax(rawMax: number): number {
  if (rawMax <= 4) return 4;
  return Math.ceil(rawMax / 4) * 4;
}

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

function toVietnamIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function formatDeltaText(current: number, previous: number | null): string | undefined {
  if (previous == null || previous <= 0) return undefined;
  const pct = Math.round(((current - previous) / previous) * 100);
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct}% so với kỳ trước`;
}

function getRangeWindow(range: ReportRange) {
  const now = new Date();
  const daysSpanMap: Record<ReportRange, number> = {
    "7d": 7,
    "30d": 30,
    "90d": 90,
    "12m": 365,
  };
  const span = daysSpanMap[range];
  const past = new Date(now);
  past.setDate(past.getDate() - (span - 1));

  const prevEnd = new Date(past);
  prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevStart.getDate() - (span - 1));

  return {
    from: formatLocalIsoDate(past),
    to: formatLocalIsoDate(now),
    prevFrom: formatLocalIsoDate(prevStart),
    prevTo: formatLocalIsoDate(prevEnd),
  };
}

export function BusinessReportDashboard() {
  const [timeRange, setTimeRange] = useState<ReportRange>("12m");
  const [chartMode, setChartMode] = useState<ChartMode>("revenue");
  const [hoveredServiceId, setHoveredServiceId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<VendorDashboardResponse | null>(null);
  const [prevMetrics, setPrevMetrics] = useState<VendorDashboardResponse | null>(null);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItemDto[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingReportItemDto[]>([]);
  const [services, setServices] = useState<VendorServiceDto[]>([]);
  const [settlements, setSettlements] = useState<SettlementResponse[]>([]);
  const [subOrders, setSubOrders] = useState<VendorSubOrderDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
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

  const getRangeDates = useCallback((range: ReportRange) => getRangeWindow(range), []);

  useEffect(() => {
    let isMounted = true;
    const { from, to, prevFrom, prevTo } = getRangeDates(timeRange);

    Promise.allSettled([
      vendorReportService.getVendorDashboard(from, to),
      vendorReportService.getVendorDashboard(prevFrom, prevTo),
      vendorReportService.getRevenueReport(from, to, "day"),
      vendorReportService.getBookingReport(from, to, "day"),
      vendorService.getMyServices(),
      vendorSettlementService.getSettlements(),
      vendorOrderService.getVendorOrders(0, 100),
    ]).then(async ([dashRes, prevDashRes, revRes, bookRes, servRes, settleRes, ordersRes]) => {
      if (!isMounted) return;

      if (dashRes.status === "rejected" && revRes.status === "rejected") {
        setLoadError("Không thể tải dữ liệu báo cáo kinh doanh. Vui lòng thử lại.");
      } else {
        setLoadError(null);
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

      if (prevDashRes.status === "fulfilled" && prevDashRes.value) {
        setPrevMetrics(prevDashRes.value);
      } else {
        setPrevMetrics(null);
      }

      setRevenueItems(revRes.status === "fulfilled" && revRes.value?.items ? revRes.value.items : []);
      setBookingItems(bookRes.status === "fulfilled" && bookRes.value?.items ? bookRes.value.items : []);
      setServices(servRes.status === "fulfilled" && servRes.value ? servRes.value : []);
      setSettlements(
        settleRes.status === "fulfilled" && settleRes.value?.content ? settleRes.value.content : [],
      );

      if (ordersRes.status === "fulfilled" && ordersRes.value?.content?.length) {
        const rawOrders = ordersRes.value.content;
        const details = await Promise.allSettled(
          rawOrders.map((so) => vendorOrderService.getSubOrder(so.id)),
        );
        if (!isMounted) return;
        const enriched = rawOrders.map((so, idx) => {
          const detail = details[idx];
          return detail?.status === "fulfilled" && detail.value ? { ...so, ...detail.value } : so;
        });
        setSubOrders(enriched);
      } else {
        setSubOrders([]);
      }

      setIsLoading(false);
    });

    return () => {
      isMounted = false;
    };
  }, [timeRange, getRangeDates, reloadTick]);

  const handleChangeRange = (nextRange: ReportRange) => {
    if (nextRange === timeRange) return;
    setIsLoading(true);
    setTimeRange(nextRange);
  };

  const handleRetry = () => {
    setIsLoading(true);
    setReloadTick((t) => t + 1);
  };

  const handleExportReport = async (type: "revenue" | "bookings") => {
    const { from, to } = getRangeDates(timeRange);
    setExportMenuOpen(false);
    setIsExporting(true);
    try {
      const blob = await vendorReportService.exportReport(type, from, to, "day");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download =
          type === "revenue"
            ? `DANASEA_DOANH_THU_${from}_${to}.csv`
            : `DANASEA_DON_HANG_${from}_${to}.csv`;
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

  // All sub-orders inside active window
  const subOrdersInRange = useMemo(() => {
    const { from, to } = getRangeDates(timeRange);
    return subOrders.filter((so) => {
      const dateStr = toVietnamIsoDate(so.createdAt) || toVietnamIsoDate(so.bookingDate);
      if (!dateStr) return true;
      return dateStr >= from && dateStr <= to;
    });
  }, [subOrders, timeRange, getRangeDates]);

  // Collected revenue sub-orders matching backend ReportFinancialLedger (includes PAID and NO_REFUND)
  const collectedSubOrdersInRange = useMemo(() => {
    return subOrdersInRange.filter((so) => {
      const payStatus = (so.paymentStatus || "").toUpperCase();
      if (payStatus) return COLLECTED_PAYMENT_STATUSES.has(payStatus);
      return PAID_ORDER_STATUSES.has(so.status);
    });
  }, [subOrdersInRange]);

  const settlementsInRangeCount = useMemo(() => {
    const { from, to } = getRangeDates(timeRange);
    return settlements.filter((s) => s.periodEnd >= from && s.periodStart <= to).length;
  }, [settlements, timeRange, getRangeDates]);

  // Financial totals aggregated strictly from /api/vendor/reports/revenue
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

  // Trend series for both Revenue and Orders
  const trendBars = useMemo(() => {
    const now = new Date();
    const revByDay = new Map<string, RevenueReportItemDto>();
    revenueItems.forEach((item) => revByDay.set(item.periodKey.slice(0, 10), item));
    const bookByDay = new Map<string, BookingReportItemDto>();
    bookingItems.forEach((item) => bookByDay.set(item.periodKey.slice(0, 10), item));

    const sumRange = (startIso: string, endIso: string) => {
      let revenue = 0;
      let net = 0;
      let paidOrders = 0;
      let totalOrders = 0;
      let completedOrders = 0;
      let cancelledOrders = 0;
      revenueItems.forEach((item) => {
        const key = item.periodKey.slice(0, 10);
        if (key >= startIso && key <= endIso) {
          revenue += Number(item.collectedCash) || 0;
          net += Number(item.netVendorPayout) || 0;
          paidOrders += Number(item.orderCount) || 0;
        }
      });
      bookingItems.forEach((item) => {
        const key = item.periodKey.slice(0, 10);
        if (key >= startIso && key <= endIso) {
          totalOrders += Number(item.totalOrders) || 0;
          completedOrders += Number(item.completedOrders) || 0;
          cancelledOrders += Number(item.cancelledOrders) || 0;
        }
      });
      return {
        revenue: Math.round(revenue),
        net: Math.round(net),
        paidOrders,
        totalOrders,
        completedOrders,
        cancelledOrders,
      };
    };

    if (timeRange === "7d") {
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(now);
        d.setDate(d.getDate() - (6 - i));
        const iso = formatLocalIsoDate(d);
        const r = revByDay.get(iso);
        const b = bookByDay.get(iso);
        return {
          label: `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`,
          revenue: Math.round(Number(r?.collectedCash) || 0),
          net: Math.round(Number(r?.netVendorPayout) || 0),
          paidOrders: Number(r?.orderCount) || 0,
          totalOrders: Number(b?.totalOrders) || 0,
          completedOrders: Number(b?.completedOrders) || 0,
          cancelledOrders: Number(b?.cancelledOrders) || 0,
        };
      });
    }

    if (timeRange === "30d") {
      return Array.from({ length: 4 }, (_, i) => {
        const w = 3 - i;
        const startD = new Date(now);
        startD.setDate(startD.getDate() - (w * 7 + 6));
        const endD = new Date(now);
        endD.setDate(endD.getDate() - w * 7);
        return {
          label: `Tuần ${i + 1}`,
          ...sumRange(formatLocalIsoDate(startD), formatLocalIsoDate(endD)),
        };
      });
    }

    const monthCount = timeRange === "90d" ? 3 : 12;
    return Array.from({ length: monthCount }, (_, i) => {
      const m = monthCount - 1 - i;
      const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const monthNum = d.getMonth() + 1;
      const prefix = `${d.getFullYear()}-${String(monthNum).padStart(2, "0")}`;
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
        label: `T${monthNum}`,
        revenue: Math.round(revenue),
        net: Math.round(net),
        paidOrders,
        totalOrders,
        completedOrders,
        cancelledOrders,
      };
    });
  }, [timeRange, revenueItems, bookingItems]);

  const totalBookingOrders = useMemo(
    () => trendBars.reduce((sum, b) => sum + b.totalOrders, 0),
    [trendBars],
  );
  const totalCancelledOrders = useMemo(
    () => trendBars.reduce((sum, b) => sum + b.cancelledOrders, 0),
    [trendBars],
  );

  const revenueYMax = useMemo(
    () => computeNiceMax(Math.max(...trendBars.map((b) => b.revenue), 0)),
    [trendBars],
  );
  const orderYMax = useMemo(
    () =>
      computeNiceIntegerMax(
        Math.max(...trendBars.map((b) => Math.max(b.completedOrders, b.cancelledOrders)), 0),
      ),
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

  // Peak booking time buckets from real collected sub-orders
  const timeSlotBuckets = useMemo(() => {
    const defs = [
      { id: "morning", shortLabel: "Sáng", rangeLabel: "05:00–11:59", min: 0, max: 11 },
      { id: "noon", shortLabel: "Trưa", rangeLabel: "12:00–14:59", min: 12, max: 14 },
      { id: "afternoon", shortLabel: "Chiều / Tối", rangeLabel: "15:00–21:00", min: 15, max: 23 },
    ];
    const counts = defs.map((d) => ({ ...d, orders: 0, revenue: 0 }));
    collectedSubOrdersInRange.forEach((so) => {
      const timeStr = so.bookingTime || "";
      const hour = Number.parseInt(timeStr.slice(0, 2), 10);
      if (Number.isNaN(hour)) return;
      const bucket = counts.find((b) => hour >= b.min && hour <= b.max);
      if (!bucket) return;
      bucket.orders += 1;
      bucket.revenue += Number(so.finalAmount ?? so.subtotalAmount) || 0;
    });
    const totalOrders = counts.reduce((sum, b) => sum + b.orders, 0);
    return counts.map((b) => ({
      ...b,
      pct: totalOrders > 0 ? Math.round((b.orders / totalOrders) * 100) : 0,
    }));
  }, [collectedSubOrdersInRange]);

  const maxShiftOrders = useMemo(
    () => Math.max(...timeSlotBuckets.map((b) => b.orders), 1),
    [timeSlotBuckets],
  );

  const shiftYMax = useMemo(
    () => Math.max(2, Math.ceil(maxShiftOrders / 2) * 2),
    [maxShiftOrders],
  );

  const totalTimeBucketOrders = useMemo(
    () => timeSlotBuckets.reduce((sum, b) => sum + b.orders, 0),
    [timeSlotBuckets],
  );

  // Service performance breakdown reconciled with cash ledger & real cancellation stats
  const serviceRevenueBreakdown = useMemo(() => {
    if (services.length === 0) return [];
    const totalCollectedServiceRev = collectedSubOrdersInRange.reduce(
      (sum, so) => sum + (Number(so.finalAmount ?? so.subtotalAmount) || 0),
      0,
    );

    return services
      .map((s) => {
        const paidOrders = collectedSubOrdersInRange.filter((so) => so.serviceId === s.id);
        const allOrders = subOrdersInRange.filter((so) => so.serviceId === s.id);
        const cancelledCount = allOrders.filter((so) => so.status === "CANCELLED").length;
        const cancelRate =
          allOrders.length > 0 ? Math.round((cancelledCount / allOrders.length) * 100) : 0;
        const rev = paidOrders.reduce(
          (sum, so) => sum + (Number(so.finalAmount ?? so.subtotalAmount) || 0),
          0,
        );
        const pct =
          totalCollectedServiceRev > 0 ? Math.round((rev / totalCollectedServiceRev) * 100) : 0;
        return {
          id: s.id,
          name: s.name,
          revenue: Math.round(rev),
          paidOrderCount: paidOrders.length,
          cancelledCount,
          cancelRate,
          viewCount: Number(s.viewCount) || 0,
          avgRating: s.avgRating,
          ratingCount: Number(s.ratingCount) || 0,
          percentage: pct,
          status: s.status,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [services, collectedSubOrdersInRange, subOrdersInRange]);

  const totalBreakdownRevenue = useMemo(
    () => serviceRevenueBreakdown.reduce((sum, s) => sum + s.revenue, 0),
    [serviceRevenueBreakdown],
  );

  const trendChartOption = useMemo<EChartsOption>(() => {
    const isRevenue = chartMode === "revenue";
    return {
      animationDuration: 450,
      animationEasing: "cubicOut",
      grid: { top: 14, right: 12, bottom: 26, left: 48 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderWidth: 0,
        padding: [8, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: {
          type: "shadow",
          shadowStyle: { color: "rgba(15, 23, 42, 0.04)" },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const idx = first?.dataIndex ?? 0;
          const item = trendBars[idx];
          if (!item) return "";
          if (isRevenue) {
            return [
              `<div style="font-weight:600;margin-bottom:4px">${item.label}</div>`,
              `<div>Thực thu: <b>${item.revenue.toLocaleString("vi-VN")} đ</b></div>`,
              `<div>Thực nhận: <b style="color:#34d399">${item.net.toLocaleString("vi-VN")} đ</b></div>`,
              `<div style="color:#94a3b8;margin-top:2px">${item.paidOrders} đơn thu tiền</div>`,
            ].join("");
          }
          return [
            `<div style="font-weight:600;margin-bottom:4px">${item.label}</div>`,
            `<div>Hoàn thành: <b>${item.completedOrders} đơn</b></div>`,
            `<div>Đã hủy: <b style="color:#fb7185">${item.cancelledOrders} đơn</b></div>`,
            `<div style="color:#94a3b8;margin-top:2px">Tổng phát sinh: ${item.totalOrders} đơn</div>`,
          ].join("");
        },
      },
      xAxis: {
        type: "category",
        data: trendBars.map((b) => b.label),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#475569", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: isRevenue ? revenueYMax : orderYMax,
        splitNumber: 4,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: {
          color: "#64748b",
          fontSize: 11,
          formatter: (val: number) =>
            isRevenue ? formatAxisTick(val) : String(Math.round(val)),
        },
      },
      series: isRevenue
        ? [
            {
              name: "Thực thu",
              type: "bar",
              data: trendBars.map((b) => b.revenue),
              barMaxWidth: 36,
              itemStyle: { color: "#0ea5e9", borderRadius: [5, 5, 0, 0] },
              emphasis: { itemStyle: { color: "#0284c7" } },
            },
          ]
        : [
            {
              name: "Hoàn thành",
              type: "bar",
              data: trendBars.map((b) => b.completedOrders),
              barMaxWidth: 20,
              barGap: "20%",
              itemStyle: { color: "#0284C7", borderRadius: [4, 4, 0, 0] },
            },
            {
              name: "Đã hủy",
              type: "bar",
              data: trendBars.map((b) => b.cancelledOrders),
              barMaxWidth: 20,
              itemStyle: { color: "#f43f5e", borderRadius: [4, 4, 0, 0] },
            },
          ],
    };
  }, [chartMode, trendBars, revenueYMax, orderYMax]);

  const donutChartOption = useMemo<EChartsOption>(
    () => ({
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
          const val = Number(p.value || 0).toLocaleString("vi-VN");
          return `<div style="font-weight:600;margin-bottom:2px">${p.name || ""}</div><div>${val} đ (${p.percent ?? 0}%)</div>`;
        },
      },
      series: [
        {
          name: "Doanh thu dịch vụ",
          type: "pie",
          radius: ["64%", "88%"],
          center: ["50%", "50%"],
          padAngle: 2,
          avoidLabelOverlap: false,
          label: { show: false },
          labelLine: { show: false },
          itemStyle: { borderRadius: 4 },
          emphasis: { scale: true, scaleSize: 5 },
          data: serviceRevenueBreakdown.map((s, idx) => ({
            name: s.name,
            value: s.revenue,
            itemStyle: {
              color: DONUT_COLORS[idx % DONUT_COLORS.length],
              opacity:
                hoveredServiceId != null && hoveredServiceId !== s.id ? 0.35 : 1,
            },
          })),
        },
      ],
    }),
    [serviceRevenueBreakdown, hoveredServiceId],
  );

  const timeSlotChartOption = useMemo<EChartsOption>(
    () => ({
      animationDuration: 450,
      animationEasing: "cubicOut",
      grid: { top: 28, right: 16, bottom: 10, left: 36 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderWidth: 0,
        padding: [8, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: {
          type: "shadow",
          shadowStyle: { color: "rgba(15, 23, 42, 0.04)" },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const bucket = timeSlotBuckets[first?.dataIndex ?? 0];
          if (!bucket) return "";
          return [
            `<div style="font-weight:600;margin-bottom:4px">${bucket.shortLabel} (${bucket.rangeLabel})</div>`,
            `<div>Số lượng: <b>${bucket.orders} đơn</b> (${bucket.pct}%)</div>`,
            `<div>Doanh thu: <b>${Math.round(bucket.revenue).toLocaleString("vi-VN")} đ</b></div>`,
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
              color:
                b.orders > 0
                  ? SHIFT_BAR_COLORS[idx % SHIFT_BAR_COLORS.length]
                  : "#e2e8f0",
              borderRadius: [6, 6, 0, 0],
            },
          })),
        },
      ],
    }),
    [timeSlotBuckets, shiftYMax],
  );

  const cancelReasonChartOption = useMemo<EChartsOption>(() => {
    const ordered = [...cancelReasonRows].reverse();
    const maxCount = Math.max(2, ...ordered.map((r) => r.count));
    return {
      animationDuration: 450,
      animationEasing: "cubicOut",
      grid: { top: 8, right: 92, bottom: 20, left: 150 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderWidth: 0,
        padding: [8, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: {
          type: "shadow",
          shadowStyle: { color: "rgba(15, 23, 42, 0.04)" },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const row = ordered[first?.dataIndex ?? 0];
          if (!row) return "";
          return `<div style="font-weight:600;margin-bottom:2px">${row.label}</div><div>${row.count} đơn (${row.pct}%)</div>`;
        },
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
    timeRange === "7d"
      ? "7 ngày qua"
      : timeRange === "30d"
        ? "30 ngày qua"
        : timeRange === "90d"
          ? "3 tháng gần nhất"
          : "12 tháng gần nhất";

  return (
    <div className="flex-1 w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      {/* 1. Header Toolbar */}
      <AtlasPageHeader
        title="Báo cáo phân tích kinh doanh"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 text-sm font-medium text-slate-600">
              {(["7d", "30d", "90d", "12m"] as const).map((r) => {
                const labels: Record<ReportRange, string> = {
                  "7d": "7 ngày",
                  "30d": "30 ngày",
                  "90d": "Quý này",
                  "12m": "12 tháng",
                };
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleChangeRange(r)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      timeRange === r
                        ? "bg-white text-slate-900 shadow-xs font-semibold"
                        : "hover:text-slate-900"
                    }`}
                  >
                    {labels[r]}
                  </button>
                );
              })}
            </div>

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
                    onClick={() => handleExportReport("revenue")}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                  >
                    Báo cáo doanh thu (CSV)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportReport("bookings")}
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

      {/* Error State (inline) */}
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

      {/* 2. Tier 1: 5 Core KPI Cards with Period Delta */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <AtlasMetricCard
          label="Tổng doanh thu"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-32 rounded bg-slate-200/80 align-middle" />
            ) : (
              `${totalRevenueCalc.toLocaleString("vi-VN")} đ`
            )
          }
          subtext={isLoading ? undefined : formatDeltaText(totalRevenueCalc, prevMetrics?.totalRevenue ?? null)}
        />

        <AtlasMetricCard
          label="Thực nhận (Net)"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-32 rounded bg-slate-200/80 align-middle" />
            ) : (
              `${netPayoutCalc.toLocaleString("vi-VN")} đ`
            )
          }
          accent="emerald"
          subtext={isLoading ? undefined : formatDeltaText(netPayoutCalc, prevMetrics?.netPayout ?? null)}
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
              : formatDeltaText(completedOrdersCalc, prevMetrics?.completedOrders ?? null)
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
              `${avgOrderValue.toLocaleString("vi-VN")} đ`
            )
          }
        />
      </div>

      {/* 3. Tier 2: Trend Chart (with mode toggle) + Financial Bridge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {chartMode === "revenue"
                  ? `Xu hướng doanh thu (${rangeLabel})`
                  : `Xu hướng đơn hàng (${rangeLabel})`}
              </h3>

              <div className="flex items-center gap-3">
                {chartMode === "revenue" ? (
                  <div className="hidden sm:flex items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />
                      Thực thu
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#0284C7]" />
                      Hoàn thành
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                      Đã hủy
                    </span>
                  </div>
                )}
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
            </div>

            {isLoading ? (
              <div className="h-64 flex items-end gap-2 pt-4 pb-6 px-2">
                {Array.from({ length: timeRange === "12m" ? 12 : timeRange === "7d" ? 7 : 4 }).map(
                  (_, idx) => (
                    <div key={idx} className="flex-1 flex flex-col items-center justify-end h-full">
                      <div className="w-full h-16 bg-slate-100 rounded-t-sm" />
                    </div>
                  ),
                )}
              </div>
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
              <div className="pt-2">
                <EChartBox option={trendChartOption} className="w-full h-64" />
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 mt-4">
            {chartMode === "revenue" ? (
              <span>
                Tổng cộng:{" "}
                <strong className="text-slate-900 font-semibold tabular-nums">
                  {totalRevenueCalc.toLocaleString("vi-VN")} đ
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

        {/* Right Column (4 cols): Financial Bridge */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">Phân rã tài chính kỳ này</h3>
            </div>

            {isLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="flex justify-between">
                    <div className="h-4 w-32 rounded bg-slate-100" />
                    <div className="h-4 w-20 rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : (
              <dl className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Giá trị đơn gốc (GMV)</dt>
                  <dd className="font-medium tabular-nums text-slate-900">
                    {Math.round(financialTotals.gmv).toLocaleString("vi-VN")} đ
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Giảm giá / Khuyến mãi</dt>
                  <dd className="font-medium tabular-nums text-slate-700">
                    {financialTotals.discount > 0
                      ? `-${Math.round(financialTotals.discount).toLocaleString("vi-VN")} đ`
                      : "0 đ"}
                  </dd>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <dt className="font-medium text-slate-800">Thực thu</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {Math.round(financialTotals.collectedCash).toLocaleString("vi-VN")} đ
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Hoàn tiền khách hàng</dt>
                  <dd className="font-medium tabular-nums text-rose-600">
                    {financialTotals.refunds > 0
                      ? `-${Math.round(financialTotals.refunds).toLocaleString("vi-VN")} đ`
                      : "0 đ"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Hoa hồng sàn</dt>
                  <dd className="font-medium tabular-nums text-rose-600">
                    {financialTotals.commission > 0
                      ? `-${Math.round(financialTotals.commission).toLocaleString("vi-VN")} đ`
                      : "0 đ"}
                  </dd>
                </div>
              </dl>
            )}
          </div>

          <div className="pt-3.5 border-t border-slate-200 mt-4 flex items-baseline justify-between">
            <span className="text-sm font-semibold text-slate-900">Thực nhận (Net)</span>
            <span className="text-lg font-bold tabular-nums text-emerald-700">
              {netPayoutCalc.toLocaleString("vi-VN")} đ
            </span>
          </div>
        </div>
      </div>

      {/* 4. Tier 3: Spacious 2-Column Row (Donut + Vertical Columns) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Left Card: Horizontal Interactive SVG Donut Chart — Revenue Breakdown by Service */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Cơ cấu doanh thu theo dịch vụ
              </h3>
            </div>

            {isLoading ? (
              <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
                <div className="w-[180px] h-[180px] rounded-full border-[22px] border-slate-100 shrink-0" />
                <div className="flex-1 w-full space-y-2.5">
                  <div className="h-4 w-full rounded bg-slate-100" />
                  <div className="h-4 w-5/6 rounded bg-slate-100" />
                  <div className="h-4 w-4/5 rounded bg-slate-100" />
                </div>
              </div>
            ) : serviceRevenueBreakdown.length > 0 && totalBreakdownRevenue > 0 ? (
              (() => {
                const activeSlice =
                  hoveredServiceId != null
                    ? serviceRevenueBreakdown.find((s) => s.id === hoveredServiceId) ?? null
                    : null;

                return (
                  <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
                    <div className="relative w-[196px] h-[196px] shrink-0">
                      <EChartBox option={donutChartOption} className="w-full h-full" />
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                        <span className="text-xl font-bold tabular-nums text-slate-900 leading-tight">
                          {activeSlice
                            ? `${activeSlice.percentage}%`
                            : formatAxisTick(totalBreakdownRevenue)}
                        </span>
                        <span className="text-xs text-slate-500 leading-tight mt-0.5 truncate max-w-[104px]">
                          {activeSlice ? formatAxisTick(activeSlice.revenue) : "Tổng thu"}
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 w-full space-y-2.5">
                      {serviceRevenueBreakdown.map((s, idx) => {
                        const color = DONUT_COLORS[idx % DONUT_COLORS.length];
                        const isActive = hoveredServiceId === s.id;
                        return (
                          <div
                            key={s.id}
                            onMouseEnter={() => setHoveredServiceId(s.id)}
                            onMouseLeave={() => setHoveredServiceId(null)}
                            className={`flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer ${
                              isActive ? "bg-slate-100" : "hover:bg-slate-50"
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: color }}
                              />
                              <span className="truncate font-medium text-slate-700">{s.name}</span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                              {s.revenue.toLocaleString("vi-VN")} đ{" "}
                              <span className="text-slate-500 font-normal">({s.percentage}%)</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="py-16 text-center text-slate-600 text-xs">
                Chưa có doanh thu theo dịch vụ trong kỳ này
              </div>
            )}
          </div>

          {!isLoading && serviceRevenueBreakdown.length > 0 && (
            <div className="pt-3 border-t border-slate-100 mt-4 flex items-center justify-between text-xs text-slate-600">
              <span>Tổng doanh thu theo dịch vụ:</span>
              <strong className="font-semibold tabular-nums text-slate-900">
                {totalBreakdownRevenue.toLocaleString("vi-VN")} đ
              </strong>
            </div>
          )}
        </div>

        {/* Right Card: Spacious Vertical Column Chart — Peak Booking Time Slots */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">Khung giờ đặt nhiều nhất</h3>
            </div>

            {isLoading ? (
              <div className="h-56 flex items-end gap-6 px-12 pt-6 pb-8">
                <div className="flex-1 h-32 rounded-t-md bg-slate-100" />
                <div className="flex-1 h-20 rounded-t-md bg-slate-100" />
                <div className="flex-1 h-12 rounded-t-md bg-slate-100" />
              </div>
            ) : totalTimeBucketOrders > 0 ? (
              <div className="pt-1">
                <EChartBox option={timeSlotChartOption} className="w-full h-48" />
                <div className="flex items-start justify-around pl-9 pr-4 pt-1 text-center">
                  {timeSlotBuckets.map((bucket) => (
                    <div key={bucket.id} className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-800">
                        {bucket.shortLabel}
                      </div>
                      <div className="text-[11px] tabular-nums text-slate-500 mt-0.5">
                        {bucket.rangeLabel}
                      </div>
                      <div className="text-[11px] font-medium tabular-nums text-slate-600 mt-0.5 whitespace-nowrap">
                        {bucket.pct}% · {Math.round(bucket.revenue).toLocaleString("vi-VN")} đ
                      </div>
                    </div>
                  ))}
                </div>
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

      {/* 5. Tier 4: Full-Width Cancellation Breakdown Row */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-4">
          <h3 className="text-sm font-semibold text-slate-900">Phân rã lý do hủy đơn</h3>
          {!isLoading && totalReasonCancels > 0 && (
            <span className="text-xs text-slate-600">
              Tổng đơn hủy:{" "}
              <strong className="font-semibold tabular-nums text-rose-700">
                {totalReasonCancels} đơn
              </strong>
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center py-2">
            <div className="md:col-span-3 space-y-2">
              <div className="h-8 w-24 rounded bg-slate-100" />
              <div className="h-3.5 w-32 rounded bg-slate-100" />
            </div>
            <div className="md:col-span-9 space-y-4">
              <div className="h-6 w-full rounded-lg bg-slate-100" />
              <div className="flex gap-6">
                <div className="h-4 w-40 rounded bg-slate-100" />
                <div className="h-4 w-40 rounded bg-slate-100" />
              </div>
            </div>
          </div>
        ) : cancelReasonRows.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-3 md:border-r md:border-slate-100 md:pr-6">
              <div className="text-3xl font-bold tabular-nums text-slate-900">
                {cancellationRateCalc}%
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {totalReasonCancels} / {totalBookingOrders} đơn phát sinh
              </div>
            </div>

            <div className="md:col-span-9">
              <EChartBox
                option={cancelReasonChartOption}
                className="w-full h-36"
              />
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-slate-600 text-xs">
            Không có đơn hủy trong kỳ này
          </div>
        )}
      </div>

      {/* 6. Tier 5: Service Performance Ranking Table */}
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
                    <td className="py-3.5 px-4"><div className="h-4 w-44 rounded bg-slate-200/80" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-14 rounded bg-slate-200/80 ml-auto" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-14 rounded bg-slate-200/80 ml-auto" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-12 rounded bg-slate-200/80 ml-auto" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-16 rounded bg-slate-200/80 ml-auto" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-24 rounded bg-slate-200/80 ml-auto" /></td>
                    <td className="py-3.5 px-4"><div className="h-6 w-24 rounded-full bg-slate-200/80 mx-auto" /></td>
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
                      {s.revenue.toLocaleString("vi-VN")} đ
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
                  <td colSpan={7} className="py-8 text-center text-slate-600 text-sm">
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
