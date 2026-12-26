import { useMemo } from 'react';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { MetricInfoTooltip } from '../../../components/common/MetricInfoTooltip';
import {
  buildCashflowAllocationModel,
  type CashflowAllocationInput,
  type CashflowAllocationSegment,
  type CashflowAllocationTargetTab,
} from '../utils/vendorAnalyticsHelpers';

interface CashflowAllocationCardProps {
  from: string;
  to: string;
  isLoading: boolean;
  metrics: CashflowAllocationInput;
  activeTab: string;
  onSelectTab: (tab: CashflowAllocationTargetTab) => void;
}

function buildHorizontalAllocationOption(
  segments: CashflowAllocationSegment[],
  tierLabel: string,
  tierTotal: number,
  barWidth: number,
): EChartsOption {
  const positive = segments.filter((s) => s.amount > 0);
  const positiveSum = positive.reduce((sum, s) => sum + s.amount, 0);
  const xAxisMax = Math.max(tierTotal, positiveSum, 1);

  return {
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: '#0f172a',
      borderWidth: 0,
      padding: [8, 12],
      textStyle: { color: '#f8fafc', fontSize: 12 },
      formatter: (params: unknown) => {
        const p = params as { seriesIndex?: number };
        const seg = p?.seriesIndex != null ? positive[p.seriesIndex] : undefined;
        if (!seg) return '';
        const sign = seg.signedAmount < 0 ? '-' : '';
        return [
          `<div style="font-weight:700;margin-bottom:3px">${seg.label}</div>`,
          `<div>Giá trị: <strong>${sign}${Math.abs(seg.signedAmount).toLocaleString('vi-VN')} đ</strong></div>`,
          `<div>Tỷ trọng: <strong>${seg.pct.toLocaleString('vi-VN')}%</strong></div>`,
        ].join('');
      },
    },
    grid: { top: 4, right: 0, bottom: 4, left: 0, containLabel: false },
    xAxis: { type: 'value', min: 0, max: xAxisMax, show: false },
    yAxis: { type: 'category', data: [tierLabel], show: false },
    series: positive.map((seg, idx) => {
      let borderRadius: number | [number, number, number, number] = 0;
      if (positive.length === 1) {
        borderRadius = [8, 8, 8, 8];
      } else if (idx === 0) {
        borderRadius = [8, 0, 0, 8];
      } else if (idx === positive.length - 1) {
        borderRadius = [0, 8, 8, 0];
      }

      return {
        name: seg.label,
        type: 'bar',
        stack: 'allocation',
        barWidth,
        data: [seg.amount],
        itemStyle: {
          color: seg.color,
          borderRadius,
          borderColor: '#ffffff',
          borderWidth: positive.length > 1 ? 1.5 : 0,
        },
        emphasis: { focus: 'series' },
      };
    }),
  };
}

function formatSignedVnd(amount: number): string {
  if (amount === 0) return '0 đ';
  const sign = amount < 0 ? '-' : '';
  return `${sign}${Math.abs(amount).toLocaleString('vi-VN')} đ`;
}

/**
 * 2-tier 100% stacked allocation bar card for Vendor Revenue:
 * Tier 1 reconciles GMV composition (Net, Commission, Discount, Refunds);
 * Tier 2 tracks Net payout liquidity status and jumps to matching ledger tabs.
 */
export function CashflowAllocationCard({
  from,
  to,
  isLoading,
  metrics,
  activeTab,
  onSelectTab,
}: CashflowAllocationCardProps) {
  const model = useMemo(() => buildCashflowAllocationModel(metrics), [metrics]);

  const tier1PositiveCount = useMemo(
    () => model.gmvComposition.segments.filter((s) => s.amount > 0).length,
    [model.gmvComposition.segments],
  );
  const tier2PositiveCount = useMemo(
    () => model.settlementStatus.segments.filter((s) => s.amount > 0).length,
    [model.settlementStatus.segments],
  );

  const tier1Option = useMemo(
    () =>
      buildHorizontalAllocationOption(
        model.gmvComposition.segments,
        'Cơ cấu GMV',
        model.gmvComposition.total,
        20,
      ),
    [model.gmvComposition],
  );

  const tier2Option = useMemo(
    () =>
      buildHorizontalAllocationOption(
        model.settlementStatus.segments,
        'Trạng thái giải ngân',
        model.settlementStatus.total,
        16,
      ),
    [model.settlementStatus],
  );

  return (
    <section
      aria-label="Phân bổ cơ cấu GMV và trạng thái giải ngân dòng tiền"
      className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900">
              Phân bổ cơ cấu GMV &amp; Trạng thái giải ngân
            </h2>
            <MetricInfoTooltip metricKey="GMV" align="left" />
          </div>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Kỳ lọc {from} → {to} · GMV gốc{' '}
            <strong className="text-slate-800">{model.gmv.toLocaleString('vi-VN')} đ</strong> → Thực nhận Net{' '}
            <strong className={model.netPayout < 0 ? 'text-rose-700' : 'text-emerald-700'}>
              {formatSignedVnd(model.netPayout)}
            </strong>
          </p>
        </div>

        {model.gmv > 0 && model.netPayout >= 0 && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 tabular-nums">
            Giữ lại {model.netRetentionRate.toLocaleString('vi-VN')}% GMV
          </span>
        )}
        {model.netPayout < 0 && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200/80 tabular-nums">
            Âm ròng {formatSignedVnd(model.netPayout)}
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="w-full h-[196px] rounded-xl bg-slate-100 animate-pulse" />
      ) : (
        <div className="space-y-4">
          {/* Tier 1: GMV Composition (100%) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                1. Cơ cấu phân bổ GMV (100%)
              </span>
              <div className="text-xs text-slate-500 tabular-nums">
                GMV <strong className="text-slate-700">{model.gmv.toLocaleString('vi-VN')} đ</strong>
                {' − '}Giảm <strong className="text-slate-700">{model.discount.toLocaleString('vi-VN')} đ</strong>
                {' = '}Thực thu <strong className="text-slate-700">{model.collectedCash.toLocaleString('vi-VN')} đ</strong>
                {model.platformSubsidy > 0 && (
                  <>
                    {' + '}Sàn trợ giá{' '}
                    <strong className="text-teal-700">
                      {model.platformSubsidy.toLocaleString('vi-VN')} đ
                    </strong>
                  </>
                )}
                {' − '}Hoàn <strong className="text-rose-600">{model.refunds.toLocaleString('vi-VN')} đ</strong>
                {' − '}Hoa hồng <strong className="text-amber-700">{model.commission.toLocaleString('vi-VN')} đ</strong>
                {' = '}Thực nhận <strong className={model.netPayout < 0 ? 'text-rose-700' : 'text-emerald-700'}>{formatSignedVnd(model.netPayout)}</strong>
              </div>
            </div>

            {tier1PositiveCount > 0 ? (
              <EChartBox
                option={tier1Option}
                className="w-full h-[34px]"
                ariaLabel="Thanh tỷ trọng 100 phần trăm cơ cấu phân bổ GMV"
              />
            ) : (
              <div className="h-5 rounded-lg bg-slate-100 border border-slate-200/70 flex items-center justify-center text-[11px] text-slate-400">
                Chưa phát sinh giao dịch GMV trong kỳ lọc
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {model.gmvComposition.segments.map((seg) => (
                <div
                  key={seg.key}
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
                    seg.amount > 0
                      ? 'border-slate-200/80 bg-slate-50/60'
                      : 'border-slate-100 bg-slate-50/30 opacity-65'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-600 truncate">
                        {seg.label}
                      </div>
                      <div className="text-xs font-bold text-slate-900 tabular-nums">
                        {formatSignedVnd(seg.signedAmount)}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                    {seg.pct.toLocaleString('vi-VN')}%
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100" />

          {/* Tier 2: Disbursement Status */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                2. Trạng thái giải ngân dòng tiền
              </span>
              <span className="text-xs text-slate-500">
                {model.available > 0
                  ? 'Lưu ý: Số dư khả dụng là tổng ví đã chốt (toàn thời gian), tách biệt với dòng tiền trong kỳ lọc'
                  : 'Nhấn vào từng trạng thái để lọc bảng sao kê bên dưới'}
              </span>
            </div>

            {tier2PositiveCount > 0 ? (
              <EChartBox
                option={tier2Option}
                className="w-full h-[28px]"
                ariaLabel="Thanh tỷ trọng 100 phần trăm trạng thái giải ngân dòng tiền"
              />
            ) : (
              <div className="h-5 rounded-lg bg-slate-100 border border-slate-200/70 flex items-center justify-center text-[11px] text-slate-400">
                Chưa phát sinh dòng tiền chờ giải ngân
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {model.settlementStatus.segments.map((seg) => {
                const isSelected = activeTab === seg.targetTab;
                return (
                  <button
                    key={seg.key}
                    type="button"
                    onClick={() => {
                      if (seg.targetTab) onSelectTab(seg.targetTab);
                    }}
                    className={`text-left rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'border-sky-600 bg-sky-50/70 shadow-2xs'
                        : seg.amount > 0
                        ? 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50'
                        : 'border-slate-100 bg-slate-50/30 text-slate-500 hover:border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-600 truncate">
                          {seg.label}
                        </div>
                        <div className="text-xs font-bold text-slate-900 tabular-nums">
                          {seg.amount.toLocaleString('vi-VN')} đ
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-slate-600 tabular-nums shrink-0">
                      {seg.pct.toLocaleString('vi-VN')}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
