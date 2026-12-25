import React from 'react';
import type { AttachedContext } from '../../../store/useVendorCopilotStore';
import { formatDisplayCode } from '../../../utils/displayCode';

interface ContextPreviewCardProps {
  context: AttachedContext;
  className?: string;
}

const CONTEXT_TYPE_LABELS: Record<string, string> = {
  SERVICE: 'Dịch vụ',
  ORDER: 'Đơn hàng',
  REVIEW: 'Đánh giá',
  DISPUTE: 'Khiếu nại',
  SLOT: 'Ca khởi hành',
  EQUIPMENT: 'Thiết bị / Cano',
  REFUND: 'Hoàn tiền',
  PAYOUT: 'Quyết toán ví',
};

const CONTEXT_CODE_PREFIX: Record<string, string> = {
  SERVICE: 'SRV',
  ORDER: 'SUB',
  REVIEW: 'REV',
  DISPUTE: 'DISP',
  SLOT: 'SLOT',
  EQUIPMENT: 'EQP',
  REFUND: 'REF',
  PAYOUT: 'PAYV',
  PAYMENT: 'PAYU',
  SETTLEMENT: 'STL',
  ITINERARY: 'ITIN',
  VENDOR: 'VEN',
};

export const ContextPreviewCard: React.FC<ContextPreviewCardProps> = ({ context, className = '' }) => {
  const title = (context.meta?.title as string) || context.label;
  const subtitle = (context.meta?.subtitle as string) || undefined;
  const badge = (context.meta?.badge as string) || 'Đã ghim';
  const typeLabel = (context.meta?.categoryLabel as string) || CONTEXT_TYPE_LABELS[context.type] || 'Đối tượng';
  const codePrefix = CONTEXT_CODE_PREFIX[context.type] || 'SRV';

  // Build full, honest technical specs list without truncation
  let specs: Array<{ label: string; value: string }> = [];
  if (context.meta?.detailSpecs && Array.isArray(context.meta.detailSpecs) && context.meta.detailSpecs.length > 0) {
    specs = context.meta.detailSpecs as Array<{ label: string; value: string }>;
  } else if (subtitle) {
    specs = [
      { label: 'Thông tin', value: subtitle },
    ];
  }

  return (
    <div
      className={`rounded-2xl border border-slate-200/90 bg-white p-3.5 max-w-sm sm:max-w-md w-full text-slate-800 shadow-2xs select-none ${className}`}
    >
      {/* Header bar: Title & Status badge */}
      <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100">
        <div className="min-w-0 flex-1">
          <span className="text-xs font-semibold text-sky-700 block mb-0.5">
            Ngữ cảnh đính kèm • {typeLabel}
          </span>
          <h4 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug break-words">
            {title}
          </h4>
        </div>

        {badge && (
          <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md shrink-0">
            {badge}
          </span>
        )}
      </div>

      {/* Full Specifications Grid (All fields displayed, zero truncation) */}
      {specs.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 py-2.5 text-xs border-b border-slate-100">
          {specs.map((spec, idx) => (
            <div key={idx} className="min-w-0">
              <span className="text-[10px] text-slate-400 block mb-0.5">{spec.label}</span>
              <span className="font-semibold text-slate-800 text-[11px] leading-tight block break-words">
                {spec.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Footer bar: Clean Display Code */}
      <div className="pt-2 flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
        <span>Mã hệ thống</span>
        <span className="text-slate-600 font-medium">
          #{formatDisplayCode(context.id, codePrefix)}
        </span>
      </div>
    </div>
  );
};
