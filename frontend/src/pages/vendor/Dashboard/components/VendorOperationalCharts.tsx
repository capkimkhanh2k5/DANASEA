import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Anchor, BarChart3, ChevronRight, Clock, Star, TrendingUp } from "lucide-react";
import { EChartBox } from "../../../../components/common/EChartBox";
import type { HourlySlotItemDto } from "../../../../services/vendorReportService";
import {
  buildVendorRightChartOption,
  buildVendorTrendChartOption,
} from "./dashboardChartOptions";
import type { FleetStats, ReviewSummaryStats } from "./dashboardTypes";

interface VendorOperationalChartsProps {
  isLoading: boolean;
  revenueTrendData: { label: string; date: string; amount: number; net: number }[];
  volumeTrendData: { label: string; date: string; guestCount: number; orderCount: number }[];
  hourlyCapacityData: HourlySlotItemDto[];
  reviewStats: ReviewSummaryStats;
  fleetStats: FleetStats;
  totalChartRevenue: number;
  totalBooked: number;
  totalOrders: number;
  isHourlyMode?: boolean;
}

export function VendorOperationalCharts({
  isLoading,
  revenueTrendData,
  volumeTrendData,
  hourlyCapacityData,
  reviewStats,
  fleetStats,
  totalChartRevenue,
  totalBooked,
  totalOrders,
  isHourlyMode = true,
}: VendorOperationalChartsProps) {
  const navigate = useNavigate();
  const [trendMode, setTrendMode] = useState<"REVENUE" | "VOLUME">("REVENUE");
  const [rightMode, setRightMode] = useState<"HOURLY" | "REVIEWS">("HOURLY");

  const trendOption = useMemo(
    () => buildVendorTrendChartOption(trendMode, revenueTrendData, volumeTrendData, isHourlyMode),
    [trendMode, revenueTrendData, volumeTrendData, isHourlyMode],
  );

  const rightOption = useMemo(
    () => buildVendorRightChartOption(rightMode, hourlyCapacityData, reviewStats.buckets),
    [rightMode, hourlyCapacityData, reviewStats.buckets],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-xs font-semibold">
              <button
                type="button"
                aria-pressed={trendMode === "REVENUE"}
                onClick={() => setTrendMode("REVENUE")}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  trendMode === "REVENUE" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Doanh thu</span>
              </button>
              <button
                type="button"
                aria-pressed={trendMode === "VOLUME"}
                onClick={() => setTrendMode("VOLUME")}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  trendMode === "VOLUME" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Khách & Đơn</span>
              </button>
            </div>

            <span className="text-xs font-mono font-bold text-slate-800 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg tabular-nums">
              {trendMode === "REVENUE"
                ? `${totalChartRevenue.toLocaleString("vi-VN")} đ`
                : isHourlyMode || totalBooked > 0
                  ? `${totalBooked} khách · ${totalOrders} đơn`
                  : `${totalOrders} đơn`}
            </span>
          </div>

          <div className="mt-3">
            {isLoading ? (
              <div className="w-full h-[240px] rounded-xl bg-slate-100 animate-pulse" />
            ) : (
              <EChartBox
                option={trendOption}
                className="w-full h-[240px]"
                ariaLabel="Biểu đồ xu hướng doanh thu và lượt khách"
              />
            )}
          </div>
        </div>
      </div>

      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-xs font-semibold">
              <button
                type="button"
                aria-pressed={rightMode === "HOURLY"}
                onClick={() => setRightMode("HOURLY")}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  rightMode === "HOURLY" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tải khung giờ</span>
              </button>
              <button
                type="button"
                aria-pressed={rightMode === "REVIEWS"}
                onClick={() => setRightMode("REVIEWS")}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  rightMode === "REVIEWS" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Star className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đánh giá 5-1 sao</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => navigate(rightMode === "HOURLY" ? "/vendor/equipment" : "/vendor/reviews")}
              className="text-xs font-semibold text-sky-700 hover:text-sky-900 inline-flex items-center gap-1 cursor-pointer"
            >
              {rightMode === "HOURLY" ? (
                <>
                  <Anchor className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{fleetStats.operational == null ? "Chưa có dữ liệu" : `${fleetStats.operational}/${fleetStats.total} phương tiện`}</span>
                </>
              ) : (
                <>
                  <span>Chi tiết đánh giá</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>

          <div className="mt-3">
            {isLoading ? (
              <div className="w-full h-[240px] rounded-xl bg-slate-100 animate-pulse" />
            ) : rightMode === "HOURLY" && hourlyCapacityData.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-slate-500">
                Chưa có khung giờ hoạt động hôm nay
              </div>
            ) : rightMode === "REVIEWS" && reviewStats.count === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-slate-500">
                Chưa có đánh giá từ du khách
              </div>
            ) : (
              <EChartBox
                option={rightOption}
                className="w-full h-[240px]"
                ariaLabel={
                  rightMode === "HOURLY"
                    ? "Biểu đồ tải theo khung giờ xuất bến"
                    : "Biểu đồ thanh ngang phân bố đánh giá 5 sao đến 1 sao"
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
