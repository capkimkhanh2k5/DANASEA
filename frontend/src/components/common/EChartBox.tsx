import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  GraphicComponent,
} from "echarts/components";
import { CanvasRenderer, SVGRenderer } from "echarts/renderers";
import type { ComposeOption } from "echarts/core";
import type {
  BarSeriesOption,
  LineSeriesOption,
  PieSeriesOption,
} from "echarts/charts";
import type {
  GridComponentOption,
  TooltipComponentOption,
  LegendComponentOption,
  MarkLineComponentOption,
  GraphicComponentOption,
} from "echarts/components";

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  GraphicComponent,
  CanvasRenderer,
  SVGRenderer,
]);

export type EChartsOption = ComposeOption<
  | BarSeriesOption
  | LineSeriesOption
  | PieSeriesOption
  | GridComponentOption
  | TooltipComponentOption
  | LegendComponentOption
  | MarkLineComponentOption
  | GraphicComponentOption
>;

export interface EChartBoxProps {
  option: EChartsOption;
  renderer?: "canvas" | "svg";
  className?: string;
  ariaLabel?: string;
  onChartClick?: (params: unknown) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Shared ECharts container with ResizeObserver, reduced-motion support,
 * accessible role/label attributes, and safe lifecycle cleanup.
 */
export function EChartBox({
  option,
  renderer = "canvas",
  className = "w-full h-64",
  ariaLabel = "Biểu đồ thống kê",
  onChartClick,
}: EChartBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const clickHandlerRef = useRef<EChartBoxProps["onChartClick"]>(onChartClick);

  useEffect(() => {
    clickHandlerRef.current = onChartClick;
  }, [onChartClick]);

  const resolvedOption = useMemo<EChartsOption>(() => {
    if (!prefersReducedMotion()) {
      return option;
    }
    return {
      ...option,
      animation: false,
      animationDuration: 0,
    };
  }, [option]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer });
    chartRef.current = chart;

    const handleClick = (params: unknown) => {
      clickHandlerRef.current?.(params);
    };
    chart.on("click", handleClick);

    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        chartRef.current?.resize();
      });
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      chart.off("click", handleClick);
      chart.dispose();
      chartRef.current = null;
    };
  }, [renderer]);

  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.setOption(resolvedOption, { notMerge: true });
  }, [resolvedOption, renderer]);

  return (
    <div
      ref={containerRef}
      className={className}
      role="img"
      aria-label={ariaLabel}
    />
  );
}
