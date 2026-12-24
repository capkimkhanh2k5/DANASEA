import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

interface AtlasDatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD or ""
  onChange: (nextValue: string) => void;
  minDate?: string; // YYYY-MM-DD
  maxDate?: string; // YYYY-MM-DD
  placeholder?: string;
  allowClear?: boolean;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
  align?: "left" | "right";
}

function parseIsoDate(iso?: string): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function AtlasDatePicker({
  id,
  value,
  onChange,
  minDate,
  maxDate,
  placeholder = "Chọn ngày",
  allowClear = false,
  clearLabel = "Xóa ngày",
  disabled = false,
  className = "",
  align = "left",
}: AtlasDatePickerProps) {
  const [open, setOpen] = useState(false);
  const initialDate = parseIsoDate(value) ?? parseIsoDate(minDate) ?? new Date();
  const [viewMonth, setViewMonth] = useState<Date>(
    () => new Date(initialDate.getFullYear(), initialDate.getMonth(), 1),
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popupWidth = 288;
    const popupHeight = allowClear ? 344 : 308;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= popupHeight + 8 || rect.top < popupHeight + 8
        ? rect.bottom + 6
        : rect.top - popupHeight - 6;
    const rawLeft = align === "right" ? rect.right - popupWidth : rect.left;
    const left = Math.max(8, Math.min(rawLeft, window.innerWidth - popupWidth - 8));
    setCoords({ top: Math.max(8, top), left });
  }, [align, allowClear]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onReposition = () => updatePosition();

    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, updatePosition]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      const anchor = parseIsoDate(value) ?? parseIsoDate(minDate) ?? new Date();
      setViewMonth(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    }
    setOpen((prev) => !prev);
  };

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
  const offset = (firstDayOfMonth + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const formattedDisplay = (() => {
    const parsed = parseIsoDate(value);
    if (!parsed) return placeholder;
    const dd = String(parsed.getDate()).padStart(2, "0");
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${parsed.getFullYear()}`;
  })();

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        aria-expanded={open}
        className={`inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      >
        <span className={`truncate tabular-nums ${value ? "text-slate-900" : "text-slate-400 font-normal"}`}>
          {formattedDisplay}
        </span>
        <CalendarDays className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popupRef}
            style={{ top: `${coords.top}px`, left: `${coords.left}px`, width: 288 }}
            className="fixed z-[120] p-4 bg-white border border-slate-200/90 rounded-2xl shadow-xl text-left"
          >
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() => setViewMonth(new Date(year, month - 1, 1))}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                aria-label="Tháng trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-bold text-slate-900">
                Tháng {month + 1}, {year}
              </span>
              <button
                type="button"
                onClick={() => setViewMonth(new Date(year, month + 1, 1))}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                aria-label="Tháng sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
              {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => (
                <span key={d} className="text-[11px] font-bold text-slate-400 py-1">
                  {d}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: offset }).map((_, i) => (
                <div key={`empty-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const dayNum = idx + 1;
                const iso = toIsoDate(new Date(year, month, dayNum));
                const isBeforeMin = Boolean(minDate && iso < minDate);
                const isAfterMax = Boolean(maxDate && iso > maxDate);
                const isDisabled = isBeforeMin || isAfterMax;
                const isSelected = value === iso;
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      onChange(iso);
                      setOpen(false);
                    }}
                    className={`h-8 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                      isDisabled
                        ? "text-slate-300 cursor-not-allowed"
                        : isSelected
                          ? "bg-[#0284C7] text-white shadow-xs cursor-pointer"
                          : "text-slate-800 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                    }`}
                  >
                    {dayNum}
                  </button>
                );
              })}
            </div>

            {allowClear && (
              <div className="mt-3 pt-2.5 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                >
                  {clearLabel}
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
