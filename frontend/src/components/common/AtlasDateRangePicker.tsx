import { useId } from "react";
import { ArrowRight } from "lucide-react";
import { AtlasDatePicker } from "./AtlasDatePicker";
import { formatVietnamIsoDate } from "../../utils/analyticsDateRange";

export interface AtlasDateRangePickerProps {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  maxDate?: string;
  minDate?: string;
  disabled?: boolean;
  className?: string;
  align?: "left" | "right";
  compact?: boolean;
}

/**
 * Date range selector composing two AtlasDatePicker controls with
 * automatic ordering guard (from <= to <= maxDate).
 */
export function AtlasDateRangePicker({
  from,
  to,
  onChange,
  maxDate,
  minDate,
  disabled = false,
  className = "",
  align = "right",
  compact = false,
}: AtlasDateRangePickerProps) {
  const fromId = useId();
  const toId = useId();
  const effectiveMaxDate = maxDate ?? formatVietnamIsoDate();
  const effectiveFromMax =
    to && to < effectiveMaxDate ? to : effectiveMaxDate;
  const effectiveToMin =
    from && (!minDate || from >= minDate) ? from : minDate;

  const pickerHeight = compact ? "h-8 min-w-[122px]" : "h-9 min-w-[132px]";

  const handleFromChange = (nextFrom: string) => {
    if (!nextFrom) return;
    const boundedFrom = nextFrom > effectiveMaxDate ? effectiveMaxDate : nextFrom;
    const nextTo = to && boundedFrom > to ? boundedFrom : to || boundedFrom;
    onChange({ from: boundedFrom, to: nextTo });
  };

  const handleToChange = (nextTo: string) => {
    if (!nextTo) return;
    const boundedTo = nextTo > effectiveMaxDate ? effectiveMaxDate : nextTo;
    const nextFrom = from && boundedTo < from ? boundedTo : from || boundedTo;
    onChange({ from: nextFrom, to: boundedTo });
  };

  return (
    <div
      role="group"
      aria-label="Chọn khoảng ngày thống kê"
      className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}
    >
      <label htmlFor={fromId} className="sr-only">
        Từ ngày
      </label>
      <AtlasDatePicker
        id={fromId}
        value={from}
        onChange={handleFromChange}
        minDate={minDate}
        maxDate={effectiveFromMax}
        placeholder="Từ ngày"
        disabled={disabled}
        align={align}
        className={pickerHeight}
      />
      <ArrowRight
        className="w-3.5 h-3.5 text-slate-400 shrink-0"
        aria-hidden="true"
      />
      <label htmlFor={toId} className="sr-only">
        Đến ngày
      </label>
      <AtlasDatePicker
        id={toId}
        value={to}
        onChange={handleToChange}
        minDate={effectiveToMin}
        maxDate={effectiveMaxDate}
        placeholder="Đến ngày"
        disabled={disabled}
        align={align}
        className={pickerHeight}
      />
    </div>
  );
}
