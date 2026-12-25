import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  QrCode,
  Ship,
  Users,
} from "lucide-react";
import { clampOccupancyRate } from "../../utils/vendorAnalyticsHelpers";
import type { OperationSlot } from "./dashboardTypes";

interface TodayDepartureManifestProps {
  slots: OperationSlot[];
  isLoading: boolean;
  checkedInTotal?: number;
  totalBookedToday: number;
  onQuickCheckin: () => void;
}

function getSlotStatusMeta(status: OperationSlot["status"]) {
  switch (status) {
    case "FULL":
      return {
        label: "Kín chỗ",
        classes: "bg-amber-50 text-amber-800 border-amber-200",
        Icon: Users,
      };
    case "RUNNING":
      return {
        label: "Đang có khách",
        classes: "bg-sky-50 text-sky-800 border-sky-200",
        Icon: Ship,
      };
    case "COMPLETED":
      return {
        label: "Đã hoàn tất",
        classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
        Icon: CheckCircle2,
      };
    default:
      return {
        label: "Sắp chạy",
        classes: "bg-slate-100 text-slate-700 border-slate-200",
        Icon: Clock,
      };
  }
}

export function TodayDepartureManifest({
  slots,
  isLoading,
  checkedInTotal,
  totalBookedToday,
  onQuickCheckin,
}: TodayDepartureManifestProps) {
  const navigate = useNavigate();

  const sortedSlots = [...slots].sort((a, b) => a.startMinutes - b.startMinutes);

  return (
    <section
      aria-label="Danh sách ca khởi hành hôm nay"
      className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Ship className="w-4 h-4 text-sky-700" aria-hidden="true" />
            <span>Ca khởi hành hôm nay tại bến</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Tiến độ hôm nay:{' '}
            {checkedInTotal !== undefined ? `${checkedInTotal} lượt đơn đã check-in · ` : ''}
            {totalBookedToday} chỗ đã đặt · {sortedSlots.length} ca
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/vendor/schedule")}
          className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
        >
          Mở lịch trình đầy đủ
        </button>
      </div>

      {isLoading ? (
        <div className="p-5 space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : sortedSlots.length === 0 ? (
        <div className="p-8 text-center flex flex-col items-center gap-2">
          <CalendarDays className="w-7 h-7 text-slate-300" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-700">Chưa có ca khởi hành nào trong hôm nay</p>
          <p className="text-xs text-slate-500">
            Tạo khung giờ xuất bến mới trong mục Điều phối ca để mở bán vé trực tuyến.
          </p>
          <button
            type="button"
            onClick={() => navigate("/vendor/schedule")}
            className="mt-1 px-3.5 py-1.5 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold cursor-pointer"
          >
            Tạo ca khởi hành ngay
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {sortedSlots.map((slot) => {
            const pct = clampOccupancyRate(slot.booked, slot.capacity);
            const statusMeta = getSlotStatusMeta(slot.status);
            const StatusIcon = statusMeta.Icon;

            return (
              <div
                key={slot.id}
                className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                  <div className="px-2.5 py-1.5 rounded-xl bg-sky-50 border border-sky-200/80 text-sky-800 font-mono text-xs font-bold shrink-0 tabular-nums">
                    {slot.time}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 truncate" title={slot.title}>
                        {slot.title}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${statusMeta.classes}`}
                      >
                        <StatusIcon className="w-3 h-3" aria-hidden="true" />
                        {statusMeta.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 truncate">
                      <MapPin className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate">{slot.location}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
                  <div className="w-40 space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-600">Chỗ đặt</span>
                      <strong className="text-slate-900">
                        {slot.booked}/{slot.capacity} ({pct}%)
                      </strong>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 95 ? "bg-amber-500" : pct > 0 ? "bg-emerald-500" : "bg-slate-300"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onQuickCheckin}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-xs font-semibold text-sky-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Soát vé</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
