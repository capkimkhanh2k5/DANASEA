import { formatVnd } from "../../../../utils/formatVnd";
import { MoneyAmount } from "../../../../components/common/MoneyAmount";
import { useNavigate } from "react-router-dom";
import { BarChart3, CalendarDays, Plus, QrCode, Star, Users, Wallet } from "lucide-react";
import type { VendorDashboardResponse } from "../../../../services/vendorReportService";
import { formatPeriodDelta } from "../../../../utils/analyticsDateRange";
import { MetricInfoTooltip } from "../../../../components/common/MetricInfoTooltip";
import type {
  DisputeSummaryStats,
  FleetStats,
  ReviewSummaryStats,
  VendorCustomerMetrics,
  VendorDashboardDateRange,
  VendorFinancialSummary,
  VendorSlotSummary,
} from "./dashboardTypes";

interface VendorOverviewDeckProps {
  dateRange: VendorDashboardDateRange;
  onChangeDateRange: (next: VendorDashboardDateRange) => void;
  onOpenCheckin: () => void;
  isLoading: boolean;
  financialSummary: VendorFinancialSummary;
  customerMetrics: VendorCustomerMetrics;
  slotSummary: VendorSlotSummary;
  reviewStats: ReviewSummaryStats;
  fleetStats: FleetStats;
  disputeStats: DisputeSummaryStats;
  prevMetrics: VendorDashboardResponse | null;
}

function PillarFooter({
  rows,
}: {
  rows: { label: string; value: string; toneClass?: string }[];
}) {
  return (
    <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between text-slate-600">
          <span>{row.label}</span>
          <span className={`font-mono tabular-nums ${row.toneClass ?? "font-medium text-slate-700"}`}>
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function VendorOverviewDeck({
  dateRange,
  onChangeDateRange,
  onOpenCheckin,
  isLoading,
  financialSummary,
  customerMetrics,
  slotSummary,
  reviewStats,
  fleetStats,
  disputeStats,
  prevMetrics,
}: VendorOverviewDeckProps) {
  const navigate = useNavigate();

  const netDelta = formatPeriodDelta(financialSummary.net, prevMetrics?.netPayout ?? null);
  const completedDelta = formatPeriodDelta(
    financialSummary.completed,
    prevMetrics?.completedOrders ?? null,
  );
  const ordersDelta = formatPeriodDelta(customerMetrics.orderCount, prevMetrics?.newOrders ?? null);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden shrink-0">
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
        <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
          Điều hành bến bãi hôm nay
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl bg-white border border-slate-200/80 p-0.5 shadow-2xs"
            role="group"
            aria-label="Kỳ thống kê nhanh"
          >
            {(
              [
                { id: "TODAY", label: "Hôm nay" },
                { id: "WEEK", label: "7 ngày qua" },
                { id: "MONTH", label: "Tháng này" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={dateRange === opt.id}
                onClick={() => onChangeDateRange(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  dateRange === opt.id
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenCheckin}
            className="px-3.5 py-1.5 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Soát vé QR</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/vendor/schedule")}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200/90 shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarDays className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Điều phối ca</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/vendor/analytics")}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200/90 shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Báo cáo sâu</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/vendor/services/new")}
            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200/90 shadow-2xs transition-colors flex items-center gap-1 cursor-pointer"
            title="Thêm dịch vụ mới"
            aria-label="Thêm dịch vụ mới"
          >
            <Plus className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 p-2 sm:p-3">
        <div className="relative text-left p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors flex flex-col justify-between group">
          <button
            type="button"
            aria-label="Mở sổ dòng tiền Doanh thu thực nhận"
            onClick={() => navigate("/vendor/revenue")}
            className="absolute inset-0 z-[1] rounded-xl cursor-pointer bg-transparent border-0"
          />
          <div>
            <div className="relative z-[2] flex items-center justify-between pb-2">
              <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1">
                <span>Doanh thu thực nhận</span>
                <MetricInfoTooltip metricKey="NET_PAYOUT" align="left" />
              </span>
              <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center group-hover:bg-sky-100 transition-colors pointer-events-none">
                <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
            </div>
            {isLoading ? (
              <div className="h-8 w-36 rounded-lg bg-slate-200/80 animate-pulse" />
            ) : (
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight">
                <MoneyAmount amount={financialSummary.net} fit className="[--money-max-font:1.5rem]" />
              </div>
            )}
            {!isLoading && netDelta.label && (
              <p className={`text-xs font-semibold mt-1 tabular-nums ${netDelta.direction === "down" ? "text-rose-600" : "text-emerald-700"}`}>
                {netDelta.label}
              </p>
            )}
          </div>
          <PillarFooter
            rows={[
              { label: "Thực thu khách trả", value: `${formatVnd(financialSummary.gross)}`, toneClass: "font-semibold text-slate-900" },
              {
                label: financialSummary.commissionRatePct > 0 ? `Phí sàn (${financialSummary.commissionRatePct}%)` : "Phí sàn DANASEA",
                value: financialSummary.platformFee > 0 ? `-${formatVnd(financialSummary.platformFee)}` : formatVnd(0),
                toneClass: "text-slate-500",
              },
            ]}
          />
        </div>

        <div className="relative text-left p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors flex flex-col justify-between group">
          <button
            type="button"
            aria-label="Mở danh sách đơn hàng"
            onClick={() => navigate("/vendor/orders")}
            className="absolute inset-0 z-[1] rounded-xl cursor-pointer bg-transparent border-0"
          />
          <div>
            <div className="relative z-[2] flex items-center justify-between pb-2">
              <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1">
                <span>{customerMetrics.title}</span>
                <MetricInfoTooltip metricKey="LOAD_FACTOR" align="left" />
              </span>
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center group-hover:bg-emerald-100 transition-colors pointer-events-none">
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
            </div>
            {isLoading ? (
              <div className="h-8 w-36 rounded-lg bg-slate-200/80 animate-pulse" />
            ) : (
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1.5">
                <span>{customerMetrics.totalBooked}</span>
                <span className="text-xs font-sans font-normal text-slate-500">/ {customerMetrics.totalCapacity} chỗ</span>
                <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/80 ml-auto">
                  {customerMetrics.occupancyRate}%
                </span>
              </div>
            )}
            {!isLoading && ordersDelta.label && (
              <p className={`text-xs font-semibold mt-1 tabular-nums ${ordersDelta.direction === "down" ? "text-rose-600" : "text-emerald-700"}`}>
                {ordersDelta.label} ({customerMetrics.orderCount} đơn)
              </p>
            )}
          </div>
          <PillarFooter
            rows={[
              { label: "Đã check-in (lượt đơn)", value: `${customerMetrics.checkedIn} đơn`, toneClass: "font-bold text-emerald-700" },
              { label: "Chờ soát vé (lượt đơn)", value: `${customerMetrics.pending} đơn` },
            ]}
          />
        </div>

        <button
          type="button"
          onClick={() => navigate("/vendor/schedule")}
          className="text-left p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col justify-between group"
        >
          <div>
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-semibold text-slate-600">Ca khởi hành hôm nay</span>
              <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center group-hover:bg-slate-200 transition-colors">
                <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
            </div>
            {isLoading ? (
              <div className="h-8 w-28 rounded-lg bg-slate-200/80 animate-pulse" />
            ) : (
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1.5">
                <span>{slotSummary.total < 10 ? `0${slotSummary.total}` : slotSummary.total}</span>
                <span className="text-xs font-sans font-normal text-slate-500">ca vận hành</span>
                {slotSummary.running > 0 && (
                  <span className="text-[11px] font-mono font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200/80 ml-auto">
                    {slotSummary.running} đang chạy
                  </span>
                )}
              </div>
            )}
            {!isLoading && completedDelta.label && (
              <p className="text-xs font-semibold text-slate-600 mt-1 tabular-nums">
                Hoàn tất kỳ: {financialSummary.completed} đơn ({completedDelta.label})
              </p>
            )}
          </div>
          <PillarFooter
            rows={[
              { label: "Sắp xuất bến", value: `${slotSummary.upcoming} ca` },
              { label: "Ca kín 100% chỗ", value: `${slotSummary.full} ca`, toneClass: "font-semibold text-amber-700" },
            ]}
          />
        </button>

        <button
          type="button"
          onClick={() => navigate("/vendor/reviews")}
          className="text-left p-3.5 rounded-xl hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col justify-between group"
        >
          <div>
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-semibold text-slate-600">Chất lượng & Đội tàu</span>
              <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center group-hover:bg-amber-100 transition-colors">
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
              </div>
            </div>
            {isLoading ? (
              <div className="h-8 w-28 rounded-lg bg-slate-200/80 animate-pulse" />
            ) : (
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight flex items-baseline gap-1.5">
                <span>{reviewStats.avgRating}</span>
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 inline shrink-0 self-center" aria-hidden="true" />
                <span className="text-xs font-sans font-normal text-slate-500">({reviewStats.count} review)</span>
              </div>
            )}
          </div>
          <PillarFooter
            rows={[
              { label: "Phương tiện sẵn sàng", value: fleetStats.operational == null ? "Chưa có dữ liệu" : `${fleetStats.operational}/${fleetStats.total}`, toneClass: "font-bold text-emerald-700" },
              { label: "Phản hồi review / Khiếu nại", value: `${reviewStats.responseRate}% · ${disputeStats.openCount} mở`, toneClass: "font-semibold text-slate-900" },
            ]}
          />
        </button>
      </div>
    </div>
  );
}
