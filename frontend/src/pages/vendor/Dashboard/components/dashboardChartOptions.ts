import type { EChartsOption } from "../../../../components/common/EChartBox";
import { DANASEA_CHART_COLORS } from "../../../../components/common/chartTheme";
import type { HourlySlotItemDto } from "../../../../services/vendorReportService";
import type { RatingBarBucket } from "../../utils/vendorAnalyticsHelpers";

function formatAxisCompact(v: number): string {
  if (v === 0) return "0";
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M`;
  if (v >= 1_000) return `${Math.round(v / 1000)}k`;
  return String(v);
}

export function buildVendorTrendChartOption(
  trendMode: "REVENUE" | "VOLUME",
  revenueTrendData: readonly { label: string; amount: number; net: number }[],
  volumeTrendData: readonly { label: string; guestCount: number; orderCount: number }[],
  isHourlyMode = true,
): EChartsOption {
  if (trendMode === "REVENUE") {
    return {
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "#0f172a",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const d = revenueTrendData[first?.dataIndex ?? 0];
          if (!d) return "";
          return [
            `<div style="font-weight:700;margin-bottom:4px;">${d.label}</div>`,
            `<div>Thực thu: <b>${d.amount.toLocaleString("vi-VN")} đ</b></div>`,
            `<div>Thực nhận (Net): <b style="color:#34d399;">${d.net.toLocaleString("vi-VN")} đ</b></div>`,
          ].join("");
        },
      },
      legend: { top: 0, right: 0, textStyle: { color: "#475569", fontSize: 11.5 } },
      grid: { top: 32, right: 16, bottom: 26, left: 50 },
      xAxis: {
        type: "category",
        data: revenueTrendData.map((d) => d.label),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisLabel: { color: "#64748b", fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#f1f5f9" } },
        axisLabel: { color: "#64748b", fontSize: 11, formatter: (v: number) => formatAxisCompact(v) },
      },
      series: [
        {
          name: "Thực thu",
          type: "bar",
          barMaxWidth: 26,
          itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [5, 5, 0, 0] },
          data: revenueTrendData.map((d) => d.amount),
        },
        {
          name: "Thực nhận",
          type: "line",
          smooth: true,
          symbolSize: 6,
          lineStyle: { color: DANASEA_CHART_COLORS.emerald, width: 2.5 },
          itemStyle: { color: DANASEA_CHART_COLORS.emerald },
          data: revenueTrendData.map((d) => d.net),
        },
      ],
    };
  }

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
        const d = volumeTrendData[first?.dataIndex ?? 0];
        if (!d) return "";
        return isHourlyMode
          ? `<div style="font-weight:700;margin-bottom:4px;">${d.label}</div><div>Khách: <b>${d.guestCount}</b> · Đơn: <b>${d.orderCount}</b></div>`
          : `<div style="font-weight:700;margin-bottom:4px;">${d.label}</div><div>Đơn đã thanh toán: <b>${d.guestCount}</b> · Tổng đơn: <b>${d.orderCount}</b></div>`;
      },
    },
    grid: { top: 24, right: 16, bottom: 26, left: 40 },
    xAxis: {
      type: "category",
      data: volumeTrendData.map((d) => d.label),
      axisLine: { lineStyle: { color: "#cbd5e1" } },
      axisLabel: { color: "#64748b", fontSize: 11, hideOverlap: true },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#f1f5f9" } },
      axisLabel: { color: "#64748b", fontSize: 11 },
    },
    series: [
      {
        name: isHourlyMode ? "Lượt khách" : "Đơn đã thanh toán",
        type: "bar",
        barMaxWidth: 28,
        data: volumeTrendData.map((d) => d.guestCount),
        itemStyle: { color: DANASEA_CHART_COLORS.teal, borderRadius: [5, 5, 0, 0] },
      },
    ],
  };
}

export function buildVendorRightChartOption(
  rightMode: "HOURLY" | "REVIEWS",
  hourlyCapacityData: readonly HourlySlotItemDto[],
  buckets: readonly RatingBarBucket[],
): EChartsOption {
  if (rightMode === "HOURLY") {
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
          const slot = hourlyCapacityData[first?.dataIndex ?? 0];
          if (!slot) return "";
          return `<div style="font-weight:700;margin-bottom:4px;">${slot.label}</div><div>Lấp đầy: <b>${slot.occupancyRate}%</b> (${slot.bookedSeats}/${slot.capacity} chỗ)</div>`;
        },
      },
      grid: { top: 24, right: 16, bottom: 26, left: 42 },
      xAxis: {
        type: "category",
        data: hourlyCapacityData.map((s) => s.slotTime),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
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
          barMaxWidth: 32,
          data: hourlyCapacityData.map((s) => ({
            value: s.occupancyRate,
            itemStyle: {
              color: s.occupancyRate >= 95 ? DANASEA_CHART_COLORS.amber : DANASEA_CHART_COLORS.emerald,
              borderRadius: [5, 5, 0, 0],
            },
          })),
          label: { show: true, position: "top", formatter: "{c}%", color: "#334155", fontSize: 11 },
        },
      ],
    };
  }

  const ascBuckets = [...buckets].reverse();
  return {
    tooltip: {
      trigger: "axis",
      confine: true,
      backgroundColor: "#0f172a",
      borderWidth: 0,
      textStyle: { color: "#f8fafc", fontSize: 12 },
      axisPointer: { type: "shadow" },
    },
    grid: { top: 8, right: 76, bottom: 16, left: 56 },
    xAxis: {
      type: "value",
      min: 0,
      max: 100,
      splitLine: { lineStyle: { color: "#f1f5f9" } },
      axisLabel: { color: "#64748b", fontSize: 11, formatter: "{value}%" },
    },
    yAxis: {
      type: "category",
      data: ascBuckets.map((b) => b.label),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: "#334155", fontSize: 12, fontWeight: 600 },
    },
    series: [
      {
        name: "Tỷ trọng đánh giá",
        type: "bar",
        barMaxWidth: 18,
        data: ascBuckets.map((b) => ({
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
          fontSize: 11,
          fontWeight: 600,
          formatter: (params: { dataIndex: number }) => {
            const b = ascBuckets[params.dataIndex];
            return b ? `${b.percentage}% (${b.count})` : "";
          },
        },
      },
    ],
  };
}
