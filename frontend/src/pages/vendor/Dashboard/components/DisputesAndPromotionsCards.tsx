import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronRight, Scale, Ticket } from "lucide-react";
import { EChartBox, type EChartsOption } from "../../../../components/common/EChartBox";
import { DANASEA_CHART_COLORS } from "../../../../components/common/chartTheme";
import type { PromotionResponse } from "../../../../services/vendorPromotionService";
import type { DisputeSummaryStats, PromotionSummaryStats } from "./dashboardTypes";

interface DisputesAndPromotionsCardsProps {
  disputeStats: DisputeSummaryStats;
  promotionStats: PromotionSummaryStats;
  promotionsList: PromotionResponse[];
}

export function DisputesAndPromotionsCards({
  disputeStats,
  promotionStats,
  promotionsList,
}: DisputesAndPromotionsCardsProps) {
  const navigate = useNavigate();

  const promoChartData = useMemo(
    () =>
      promotionsList.slice(0, 5).map((p) => ({
        label: p.code,
        count: p.usedCount || 0,
      })),
    [promotionsList],
  );

  const promoChartOption = useMemo<EChartsOption>(
    () => ({
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        axisPointer: { type: "shadow" },
      },
      grid: { top: 20, right: 12, bottom: 24, left: 32 },
      xAxis: {
        type: "category",
        data: promoChartData.map((p) => p.label),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisLabel: { color: "#475569", fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      series: [
        {
          name: "Lượt dùng",
          type: "bar",
          barMaxWidth: 30,
          data: promoChartData.map((p) => p.count),
          itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [4, 4, 0, 0] },
          label: { show: true, position: "top", color: "#1e293b", fontSize: 11, fontWeight: 600 },
        },
      ],
    }),
    [promoChartData],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Card 1: Open Disputes (Dedicated Card -> /vendor/disputes) */}
      <button
        type="button"
        onClick={() => navigate("/vendor/disputes")}
        className="text-left bg-white rounded-2xl border border-slate-200/80 hover:border-sky-300 shadow-2xs p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer group"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Khiếu nại đang mở</h3>
              <p className="text-xs text-slate-500">Theo dõi phản hồi & đối chiếu bằng chứng</p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border tabular-nums ${
              disputeStats.openCount > 0
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : "bg-emerald-50 text-emerald-700 border-emerald-200"
            }`}
          >
            {disputeStats.openCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {disputeStats.openCount} hồ sơ mở
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-slate-500 block">Tổng khiếu nại</span>
            <strong className="text-base font-mono text-slate-900 tabular-nums mt-0.5 block">
              {disputeStats.totalCount} hồ sơ
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-slate-500 block">Tỷ lệ đã xử lý</span>
            <strong className="text-base font-mono text-emerald-700 tabular-nums mt-0.5 block">
              {disputeStats.resolvedRate}%
            </strong>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-500">Phân xử tranh chấp khách hàng</span>
          <span className="text-sky-700 font-semibold inline-flex items-center gap-0.5 group-hover:underline">
            <span>Mở danh sách khiếu nại</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </div>
      </button>

      {/* Card 2: Promotions Effectiveness (Dedicated Card -> /vendor/promotions) */}
      <button
        type="button"
        onClick={() => navigate("/vendor/promotions")}
        className="text-left bg-white rounded-2xl border border-slate-200/80 hover:border-sky-300 shadow-2xs p-5 flex flex-col justify-between gap-3 transition-colors cursor-pointer group"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
              <Ticket className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Hiệu quả khuyến mãi</h3>
              <p className="text-xs text-slate-500">
                {promotionStats.activeCount}/{promotionStats.totalCount} mã kích hoạt ·{" "}
                {promotionStats.usedCount} lượt áp dụng
              </p>
            </div>
          </div>

          <span className="text-sky-700 font-semibold text-xs inline-flex items-center gap-0.5 group-hover:underline shrink-0">
            <span>Quản lý ưu đãi</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </div>

        <div>
          {promoChartData.length === 0 ? (
            <div className="h-[130px] flex flex-col items-center justify-center text-slate-400 text-xs">
              <Ticket className="w-6 h-6 text-slate-300 mb-1" aria-hidden="true" />
              <span>Chưa có mã khuyến mãi đang chạy</span>
            </div>
          ) : (
            <EChartBox
              option={promoChartOption}
              className="w-full h-[130px]"
              ariaLabel="Biểu đồ lượt sử dụng mã khuyến mãi"
            />
          )}
        </div>
      </button>
    </div>
  );
}
