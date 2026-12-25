import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  Waves,
  Wind,
} from "lucide-react";
import { weatherService } from "../../../../services/weatherService";
import type { ReportAlertDto } from "../../../../services/vendorReportService";
import type { MarineSafetySummary, WeatherInfoDto } from "../../../../types/weather";

interface MarineOperationsBannerProps {
  alerts?: ReportAlertDto[];
  latitude?: number;
  longitude?: number;
  locationLabel?: string;
}

interface MarineState {
  loading: boolean;
  error: boolean;
  weather: WeatherInfoDto | null;
  safety: MarineSafetySummary | null;
}

function getAlertTarget(issueType?: string): { path: string; cta: string } {
  const key = String(issueType || "").toUpperCase();
  if (key.includes("OVERLOAD") || key.includes("SLOT")) {
    return { path: "/vendor/schedule", cta: "Điều phối ca" };
  }
  if (key.includes("CANCEL") || key.includes("RATING")) {
    return { path: "/vendor/analytics", cta: "Xem phân tích" };
  }
  return { path: "/vendor/schedule", cta: "Kiểm tra lịch" };
}

export function MarineOperationsBanner({
  alerts = [],
  latitude,
  longitude,
  locationLabel,
}: MarineOperationsBannerProps) {
  const navigate = useNavigate();
  const [reloadTick, setReloadTick] = useState(0);
  const [marine, setMarine] = useState<MarineState>({
    loading: true,
    error: false,
    weather: null,
    safety: null,
  });

  useEffect(() => {
    let active = true;
    weatherService
      .getCurrentWeather(latitude, longitude, reloadTick > 0)
      .then((data) => {
        if (!active) return;
        setMarine({
          loading: false,
          error: false,
          weather: data,
          safety: weatherService.evaluateSafety(data),
        });
      })
      .catch(() => {
        if (!active) return;
        setMarine({
          loading: false,
          error: true,
          weather: null,
          safety: null,
        });
      });
    return () => {
      active = false;
    };
  }, [reloadTick, latitude, longitude]);

  const wave = marine.weather?.marine?.waveHeight;
  const wind = marine.weather?.weather?.windSpeed;
  const temp = marine.weather?.weather?.temperature;

  const toneClasses =
    marine.safety?.level === "RED"
      ? "bg-rose-50 border-rose-200 text-rose-900"
      : marine.safety?.level === "YELLOW"
        ? "bg-amber-50 border-amber-200 text-amber-900"
        : marine.safety?.level === "GREEN"
          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
          : "bg-slate-50 border-slate-200 text-slate-700";

  return (
    <section aria-label="Thời tiết biển và cảnh báo vận hành" className="space-y-2.5">
      <div
        className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${toneClasses}`}
        role="status"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {marine.loading ? (
            <>
              <Waves className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">Đang cập nhật thời tiết biển{locationLabel ? ` (${locationLabel})` : ""}…</span>
            </>
          ) : marine.error || !marine.weather || !marine.safety ? (
            <>
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span className="font-medium">Không đọc được tín hiệu thời tiết biển từ hệ thống</span>
              <button
                type="button"
                onClick={() => {
                  setMarine((prev) => ({ ...prev, loading: true, error: false }));
                  setReloadTick((t) => t + 1);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                Tải lại
              </button>
            </>
          ) : (
            <>
              {marine.safety.level === "GREEN" ? (
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="font-bold">
                Điều kiện biển hôm nay: {marine.safety.statusLabel}
              </span>
              {wave != null && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Waves className="w-3.5 h-3.5" aria-hidden="true" />
                  Sóng {wave.toFixed(1)} m
                </span>
              )}
              {wind != null && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Wind className="w-3.5 h-3.5" aria-hidden="true" />
                  Gió {Math.round(wind)} km/h
                </span>
              )}
              {temp != null && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Thermometer className="w-3.5 h-3.5" aria-hidden="true" />
                  {Math.round(temp)}°C
                </span>
              )}
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate("/vendor/schedule")}
          className="inline-flex items-center gap-1 font-semibold text-xs underline-offset-2 hover:underline cursor-pointer"
        >
          <span>Quản lý lịch xuất bến</span>
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {alerts.length > 0 && (
        <div className="space-y-2" role="region" aria-label="Cảnh báo vận hành cần xử lý">
          {alerts.map((alert, idx) => {
            const sev = String(alert.severity || alert.level || "WARNING").toUpperCase();
            const isCritical = sev === "CRITICAL";
            const action = getAlertTarget(alert.issueType);
            return (
              <div
                key={`${alert.issueType || "alert"}-${idx}`}
                className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  isCritical
                    ? "bg-rose-50 border-rose-200 text-rose-900"
                    : "bg-amber-50 border-amber-200 text-amber-900"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="font-bold shrink-0">
                    {isCritical ? "Cảnh báo nghiêm trọng:" : "Lưu ý vận hành:"}
                  </span>
                  <span className="font-medium truncate">{alert.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(action.path)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold hover:bg-slate-50 cursor-pointer shrink-0"
                >
                  <span>{action.cta}</span>
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
