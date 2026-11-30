import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CalendarDatePickerProps {
  value?: string; // YYYY-MM-DD
  onChange: (dateStr: string) => void;
  minDate?: string; // YYYY-MM-DD
  maxDate?: string; // YYYY-MM-DD
  availableDates?: string[]; // If supplied, only these dates are selectable
  language?: 'vi' | 'en';
  onClose?: () => void;
  className?: string;
}

const pad = (n: number) => n.toString().padStart(2, '0');

function parseLocalDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const local = new Date(y, m - 1, d);
    if (!isNaN(local.getTime()) && local.getFullYear() === y && local.getMonth() === m - 1 && local.getDate() === d) {
      return local;
    }
    return null;
  }
  const fallback = new Date(dateStr);
  return isNaN(fallback.getTime()) ? null : fallback;
}

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  value,
  onChange,
  minDate,
  maxDate,
  availableDates,
  language = 'vi',
  onClose,
  className = '',
}) => {
  const [viewDate, setViewDate] = useState<Date>(() => {
    const parsedValue = parseLocalDate(value);
    if (parsedValue) return parsedValue;
    if (availableDates && availableDates.length > 0) {
      const first = parseLocalDate(availableDates[0]);
      if (first) return first;
    }
    return new Date();
  });

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0

  const handlePrevMonth = () => {
    setViewDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(year, month + 1, 1));
  };

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const effectiveMin = minDate || todayStr;

  const isDayDisabled = (day: number) => {
    const dStr = `${year}-${pad(month + 1)}-${pad(day)}`;
    if (effectiveMin && dStr < effectiveMin) return true;
    if (maxDate && dStr > maxDate) return true;
    if (availableDates && availableDates.length > 0) {
      return !availableDates.includes(dStr);
    }
    return false;
  };

  const isDaySelected = (day: number) => {
    if (!value) return false;
    const dStr = `${year}-${pad(month + 1)}-${pad(day)}`;
    return value === dStr;
  };

  const isDayToday = (day: number) => {
    return (
      today.getFullYear() === year &&
      today.getMonth() === month &&
      today.getDate() === day
    );
  };

  const handleSelectDay = (day: number) => {
    if (isDayDisabled(day)) return;
    const dStr = `${year}-${pad(month + 1)}-${pad(day)}`;
    onChange(dStr);
    if (onClose) onClose();
  };

  const daysHeader = language === 'en'
    ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
    : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  return (
    <div
      data-ui="calendar-date-picker"
      className={`bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xl select-none ${className}`}
    >
      {/* Month Navigation */}
      <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-100">
        <button
          type="button"
          onClick={handlePrevMonth}
          className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 rounded-lg transition-colors cursor-pointer text-slate-600 active:scale-95"
          aria-label={language === 'en' ? 'Previous month' : 'Tháng trước'}
        >
          <ChevronLeft className="w-4 h-4 shrink-0" />
        </button>
        <span className="text-sm font-bold text-slate-800">
          {language === 'en'
            ? viewDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
            : `Tháng ${month + 1}, ${year}`}
        </span>
        <button
          type="button"
          onClick={handleNextMonth}
          className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 rounded-lg transition-colors cursor-pointer text-slate-600 active:scale-95"
          aria-label={language === 'en' ? 'Next month' : 'Tháng sau'}
        >
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
      </div>

      {/* Weekday Header */}
      <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
        {daysHeader.map((d) => (
          <span key={d} className="text-[11px] font-bold text-slate-400 uppercase py-1">
            {d}
          </span>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: firstDayOfWeek }).map((_, i) => (
          <div key={`empty-${i}`} className="h-8 w-8" />
        ))}
        {Array.from({ length: daysInMonth }).map((_, i) => {
          const day = i + 1;
          const disabled = isDayDisabled(day);
          const selected = isDaySelected(day);
          const isCurrentToday = isDayToday(day);

          return (
            <button
              key={day}
              type="button"
              disabled={disabled}
              onClick={() => handleSelectDay(day)}
              className={`h-8 w-8 mx-auto rounded-lg text-xs font-semibold flex items-center justify-center transition-all tabular-nums ${
                selected
                  ? 'bg-sky-700 text-white shadow-xs font-bold'
                  : isCurrentToday
                  ? 'border border-sky-600 text-sky-700 hover:bg-sky-50 font-bold'
                  : disabled
                  ? 'text-slate-300 cursor-not-allowed line-through decoration-slate-200'
                  : 'text-slate-700 hover:bg-slate-100 cursor-pointer active:scale-95'
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
};
