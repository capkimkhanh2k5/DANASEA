import { useState, useEffect, useMemo, useCallback } from "react";
import {
  vendorReportService,
  type RevenueReportItemDto,
  type VendorDashboardResponse,
} from "../../../services/vendorReportService";
import { vendorService } from "../../../services/vendorService";
import type { VendorServiceDto } from "../../../types/vendorService";
import { vendorSettlementService, type SettlementResponse } from "../../../services/vendorSettlementService";
import { vendorOrderService } from "../../../services/vendorOrderService";
import type { VendorSubOrderDto } from "../../../types/vendorOrder";
import { toast } from "../../../store/useToastStore";
import { Download, BarChart3, AlertCircle } from "lucide-react";
import {
  AtlasPageHeader,
  AtlasMetricCard,
  AtlasBadge,
  AtlasButton,
} from "../../../components/vendor/atlas/AtlasDesignSystem";

type ReportRange = "7d" | "30d" | "90d" | "12m";

const COLLECTED_PAYMENT_STATUSES = new Set(["PAID", "NO_REFUND"]);

const PAID_ORDER_STATUSES = new Set([
  "CONFIRMED",
  "CHECKED_IN",
  "IN_PROGRESS",
  "COMPLETED",
  "NO_SHOW",
]);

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

export function BusinessReportDashboard() {
  const [timeRange, setTimeRange] = useState<ReportRange>("30d");
  const [metrics, setMetrics] = useState<VendorDashboardResponse | null>(null);
  const [revenueItems, setRevenueItems] = useState<RevenueReportItemDto[]>([]);
  const [services, setServices] = useState<VendorServiceDto[]>([]);
  const [settlements, setSettlements] = useState<SettlementResponse[]>([]);
  const [subOrders, setSubOrders] = useState<VendorSubOrderDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const getRangeDates = useCallback((range: ReportRange) => {
    const now = new Date();
    const todayStr = formatLocalIsoDate(now);
    const daysMap: Record<ReportRange, number> = {
      "7d": 6,
      "30d": 29,
      "90d": 89,
      "12m": 364,
    };

    const past = new Date(now);
    past.setDate(past.getDate() - daysMap[range]);
    return { from: formatLocalIsoDate(past), to: todayStr };
  }, []);

  useEffect(() => {
    let isMounted = true;
    const { from, to } = getRangeDates(timeRange);

    Promise.allSettled([
      vendorReportService.getVendorDashboard(from, to),
      vendorReportService.getRevenueReport(from, to, "day"),
      vendorService.getMyServices(),
      vendorSettlementService.getSettlements(),
      vendorOrderService.getVendorOrders(0, 100),
    ]).then(async ([dashRes, revRes, servRes, settleRes, ordersRes]) => {
      if (!isMounted) return;

      if (dashRes.status === "rejected" && revRes.status === "rejected") {
        setLoadError("Không thể tải dữ liệu báo cáo doanh thu. Vui lòng thử lại.");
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

      if (revRes.status === "fulfilled" && revRes.value?.items) {
        setRevenueItems(revRes.value.items);
      } else {
        setRevenueItems([]);
      }

      if (servRes.status === "fulfilled" && servRes.value) {
        setServices(servRes.value);
      } else {
        setServices([]);
      }

      if (settleRes.status === "fulfilled" && settleRes.value?.content) {
        setSettlements(settleRes.value.content);
      } else {
        setSettlements([]);
      }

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

  const handleExportReport = async () => {
    const { from, to } = getRangeDates(timeRange);
    setIsExporting(true);
    try {
      const blob = await vendorReportService.exportReport("revenue", from, to, "day");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download = `DANASEA_DOANH_THU_${from}_${to}.csv`;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        URL.revokeObjectURL(url);
      }
      toast.success("Đã tải báo cáo doanh thu thành công.");
    } catch {
      toast.error("Không thể xuất báo cáo doanh thu. Vui lòng thử lại.");
    } finally {
      setIsExporting(false);
    }
  };

  // Collected revenue sub-orders matching backend ReportFinancialLedger (includes PAID and NO_REFUND cancellations)
  const collectedSubOrdersInRange = useMemo(() => {
    const { from, to } = getRangeDates(timeRange);
    return subOrders.filter((so) => {
      const payStatus = (so.paymentStatus || "").toUpperCase();
      if (payStatus) {
        if (!COLLECTED_PAYMENT_STATUSES.has(payStatus)) return false;
      } else if (!PAID_ORDER_STATUSES.has(so.status)) {
        return false;
      }
      const dateStr = toVietnamIsoDate(so.createdAt) || toVietnamIsoDate(so.bookingDate);
      if (!dateStr) return true;
      return dateStr >= from && dateStr <= to;
    });
  }, [subOrders, timeRange, getRangeDates]);

  const settlementsInRangeCount = useMemo(() => {
    const { from, to } = getRangeDates(timeRange);
    return settlements.filter((s) => s.periodEnd >= from && s.periodStart <= to).length;
  }, [settlements, timeRange, getRangeDates]);

  // Real trend bars aggregated strictly from /api/vendor/reports/revenue
  const trendBars = useMemo(() => {
    const now = new Date();
    const byDay = new Map<string, RevenueReportItemDto>();
    revenueItems.forEach((item) => {
      byDay.set(item.periodKey.slice(0, 10), item);
    });

    const sumWindow = (startIso: string, endIso: string) => {
      let revenue = 0;
      let orders = 0;
      revenueItems.forEach((item) => {
        const key = item.periodKey.slice(0, 10);
        if (key >= startIso && key <= endIso) {
          revenue += Number(item.collectedCash) || 0;
          orders += Number(item.orderCount) || 0;
        }
      });
      return { revenue: Math.round(revenue), orders };
    };

    if (timeRange === "7d") {
      const days: { label: string; revenue: number; orders: number }[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const iso = formatLocalIsoDate(d);
        const item = byDay.get(iso);
        days.push({
          label: `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`,
          revenue: Math.round(Number(item?.collectedCash) || 0),
          orders: Number(item?.orderCount) || 0,
        });
      }
      return days;
    }

    if (timeRange === "30d") {
      const weeks: { label: string; revenue: number; orders: number }[] = [];
      for (let w = 3; w >= 0; w--) {
        const startD = new Date(now);
        startD.setDate(startD.getDate() - (w * 7 + 6));
        const endD = new Date(now);
        endD.setDate(endD.getDate() - w * 7);
        const { revenue, orders } = sumWindow(formatLocalIsoDate(startD), formatLocalIsoDate(endD));
        weeks.push({ label: `Tuần ${4 - w}`, revenue, orders });
      }
      return weeks;
    }

    const monthCount = timeRange === "90d" ? 3 : 12;
    const months: { label: string; revenue: number; orders: number }[] = [];
    for (let m = monthCount - 1; m >= 0; m--) {
      const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const monthNum = d.getMonth() + 1;
      const monthPrefix = `${d.getFullYear()}-${String(monthNum).padStart(2, "0")}`;
      let revenue = 0;
      let orders = 0;
      revenueItems.forEach((item) => {
        if (item.periodKey.startsWith(monthPrefix)) {
          revenue += Number(item.collectedCash) || 0;
          orders += Number(item.orderCount) || 0;
        }
      });
      months.push({
        label: `T${monthNum}`,
        revenue: Math.round(revenue),
        orders,
      });
    }
    return months;
  }, [timeRange, revenueItems]);

  const totalRevenueFromReport = useMemo(() => {
    return Math.round(
      revenueItems.reduce((sum, item) => sum + (Number(item.collectedCash) || 0), 0),
    );
  }, [revenueItems]);

  const totalRevenueCalc = useMemo(() => {
    if (revenueItems.length > 0) return totalRevenueFromReport;
    return Number(metrics?.totalRevenue) || 0;
  }, [revenueItems.length, totalRevenueFromReport, metrics]);

  const netPayoutCalc = Number(metrics?.netPayout) || 0;
  const completedOrdersCalc = Number(metrics?.completedOrders) || 0;
  const completionRateCalc = Number(metrics?.completionRate) || 0;

  const yAxisMax = useMemo(() => {
    const rawMax = Math.max(...trendBars.map((b) => b.revenue), 0);
    return computeNiceMax(rawMax);
  }, [trendBars]);

  const yTicks = useMemo(
    () => [yAxisMax, yAxisMax * 0.75, yAxisMax * 0.5, yAxisMax * 0.25, 0],
    [yAxisMax],
  );

  // Breakdown revenue per service reconciled with backend cash ledger (includes NO_REFUND cancellations)
  const serviceRevenueBreakdown = useMemo(() => {
    if (services.length === 0) return [];
    const totalCollectedServiceRev = collectedSubOrdersInRange.reduce(
      (sum, so) => sum + (Number(so.finalAmount ?? so.subtotalAmount) || 0),
      0,
    );

    return services
      .map((s) => {
        const sOrders = collectedSubOrdersInRange.filter((so) => so.serviceId === s.id);
        const rev = sOrders.reduce(
          (sum, so) => sum + (Number(so.finalAmount ?? so.subtotalAmount) || 0),
          0,
        );
        const guestCount = sOrders.reduce((sum, so) => sum + (so.quantity || 1), 0);
        const pct = totalCollectedServiceRev > 0 ? Math.round((rev / totalCollectedServiceRev) * 100) : 0;
        return {
          id: s.id,
          name: s.name,
          revenue: Math.round(rev),
          guestCount,
          percentage: pct,
          capacityPerSlot: s.capacityPerSlot,
          status: s.status,
          location: s.locationName || s.address || "Đà Nẵng",
        };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [services, collectedSubOrdersInRange]);

  const hasCapacityData = useMemo(
    () => serviceRevenueBreakdown.some((s) => Boolean(s.capacityPerSlot && s.capacityPerSlot > 0)),
    [serviceRevenueBreakdown],
  );

  const totalBreakdownRevenue = useMemo(
    () => serviceRevenueBreakdown.reduce((sum, s) => sum + s.revenue, 0),
    [serviceRevenueBreakdown],
  );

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

            <AtlasButton
              variant="outline"
              size="md"
              disabled={isExporting}
              onClick={handleExportReport}
              icon={<Download className="w-4 h-4 text-slate-500" />}
            >
              {isExporting ? "Đang xuất..." : "Xuất dữ liệu"}
            </AtlasButton>
          </div>
        }
      />

      {/* Error State (inline, never full-screen) */}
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

      {/* 2. 4 Distinct KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AtlasMetricCard
          label="Tổng doanh thu"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-32 rounded bg-slate-200/80 align-middle" />
            ) : (
              `${totalRevenueCalc.toLocaleString("vi-VN")} đ`
            )
          }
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
        />

        <AtlasMetricCard
          label="Tỷ lệ hoàn thành"
          value={
            isLoading ? (
              <span className="inline-block h-7 w-16 rounded bg-slate-200/80 align-middle" />
            ) : (
              `${completionRateCalc}%`
            )
          }
          accent="sky"
        />
      </div>

      {/* 3. Main Charts & Breakdown Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column (8 cols): Single-Series Revenue Trend Chart with Y-Axis & Honest Zeros */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Xu hướng doanh thu ({rangeLabel})
              </h3>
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
            ) : totalRevenueCalc === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-slate-600 text-xs gap-2 border border-dashed border-slate-200 rounded-xl">
                <BarChart3 className="w-7 h-7 text-slate-400 stroke-[1.5]" />
                <span>Chưa có doanh thu đã thanh toán trong kỳ này</span>
              </div>
            ) : (
              <div className="pt-4">
                <div className="relative h-56 flex">
                  {/* Y-axis ticks */}
                  <div className="w-12 shrink-0 flex flex-col justify-between pr-2 text-right text-[11px] tabular-nums text-slate-600">
                    {yTicks.map((tick, idx) => (
                      <span key={idx} className="leading-none">
                        {formatAxisTick(tick)}
                      </span>
                    ))}
                  </div>

                  {/* Plot area with horizontal gridlines */}
                  <div className="relative flex-1 flex flex-col justify-between">
                    {yTicks.map((_, idx) => (
                      <div
                        key={idx}
                        className={`w-full border-t ${
                          idx === yTicks.length - 1 ? "border-slate-300" : "border-slate-100"
                        }`}
                      />
                    ))}

                    {/* Bars overlay */}
                    <div className="absolute inset-0 flex items-end gap-1.5 sm:gap-2 px-1">
                      {trendBars.map((item, idx) => {
                        const heightPct =
                          item.revenue > 0 ? Math.min(100, (item.revenue / yAxisMax) * 100) : 0;
                        return (
                          <div
                            key={idx}
                            className="relative flex-1 h-full flex flex-col justify-end items-center group"
                          >
                            {item.revenue > 0 && (
                              <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 z-10 rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium tabular-nums text-white opacity-0 transition-opacity group-hover:opacity-100 whitespace-nowrap">
                                {item.revenue.toLocaleString("vi-VN")} đ ({item.orders} đơn)
                              </div>
                            )}
                            {item.revenue > 0 ? (
                              <div
                                style={{ height: `${heightPct}%` }}
                                className="w-full min-h-[3px] bg-[#0284C7] rounded-t-sm transition-colors hover:bg-sky-700"
                              />
                            ) : (
                              <div className="w-full h-0" aria-hidden="true" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* X-axis labels */}
                <div className="flex pl-12 pt-2 gap-1.5 sm:gap-2 px-1">
                  {trendBars.map((item, idx) => (
                    <span
                      key={idx}
                      className="flex-1 text-center text-[11px] font-medium tabular-nums text-slate-600"
                    >
                      {item.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 mt-4">
            <span>
              Tổng cộng:{" "}
              <strong className="text-slate-900 font-semibold tabular-nums">
                {totalRevenueCalc.toLocaleString("vi-VN")} đ
              </strong>
              {settlementsInRangeCount > 0 ? ` (${settlementsInRangeCount} kỳ đối soát)` : ""}
            </span>
          </div>
        </div>

        {/* Right Column (4 cols): Paid Revenue Breakdown per Service */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Cơ cấu doanh thu theo dịch vụ
              </h3>
            </div>

            <div className="space-y-4">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="space-y-2">
                    <div className="flex justify-between">
                      <div className="h-3.5 w-32 rounded bg-slate-200/80" />
                      <div className="h-3.5 w-16 rounded bg-slate-200/80" />
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100" />
                  </div>
                ))
              ) : serviceRevenueBreakdown.length > 0 ? (
                serviceRevenueBreakdown.map((s) => (
                  <div key={s.id}>
                    <div className="flex justify-between gap-2 text-xs font-medium text-slate-700 mb-1.5">
                      <span className="truncate">{s.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                        {s.revenue.toLocaleString("vi-VN")} đ{" "}
                        <span className="text-slate-600 font-normal">({s.percentage}%)</span>
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                      <div
                        className="h-2 rounded-full bg-[#0284C7] transition-[width]"
                        style={{ width: `${s.percentage}%` }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-slate-600 text-xs">
                  Chưa có dữ liệu danh mục dịch vụ
                </div>
              )}
            </div>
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
      </div>

      {/* 4. Top Performing Services Table */}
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
                <th className="py-3.5 px-4">Địa điểm</th>
                <th className="py-3.5 px-4 text-right">Lượt khách</th>
                <th className="py-3.5 px-4 text-right">Doanh thu</th>
                {hasCapacityData && <th className="py-3.5 px-4 text-right">Công suất</th>}
                <th className="py-3.5 px-4 text-center">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="py-3.5 px-4"><div className="h-4 w-44 rounded bg-slate-200/80" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-24 rounded bg-slate-200/80" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-16 rounded bg-slate-200/80 ml-auto" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-24 rounded bg-slate-200/80 ml-auto" /></td>
                    {hasCapacityData && <td className="py-3.5 px-4"><div className="h-4 w-20 rounded bg-slate-200/80 ml-auto" /></td>}
                    <td className="py-3.5 px-4"><div className="h-6 w-24 rounded-full bg-slate-200/80 mx-auto" /></td>
                  </tr>
                ))
              ) : serviceRevenueBreakdown.length > 0 ? (
                serviceRevenueBreakdown.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-medium text-slate-900 max-w-xs truncate">
                      {s.name}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">{s.location}</td>
                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {s.guestCount} khách
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                      {s.revenue.toLocaleString("vi-VN")} đ
                    </td>
                    {hasCapacityData && (
                      <td className="py-3.5 px-4 text-right tabular-nums text-slate-700">
                        {s.capacityPerSlot ? `${s.capacityPerSlot} khách/ca` : "—"}
                      </td>
                    )}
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
                  <td colSpan={hasCapacityData ? 6 : 5} className="py-8 text-center text-slate-600 text-sm">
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
