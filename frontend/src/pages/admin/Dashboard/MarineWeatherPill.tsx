import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldCheck, Waves, Wind } from 'lucide-react';
import { weatherService } from '../../../services/weatherService';
import type { MarineSafetySummary, WeatherInfoDto } from '../../../types/weather';

interface MarineWeatherPillProps {
  demo?: boolean;
}

interface WeatherPillState {
  loading: boolean;
  error: boolean;
  weather: WeatherInfoDto | null;
  safety: MarineSafetySummary | null;
}

export function MarineWeatherPill({ demo = false }: MarineWeatherPillProps) {
  const [state, setState] = useState<WeatherPillState>({
    loading: true,
    error: false,
    weather: null,
    safety: null,
  });
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    weatherService
      .getCurrentWeather(undefined, undefined, reloadTick > 0)
      .then((data) => {
        if (!active) return;
        setState({
          loading: false,
          error: false,
          weather: data,
          safety: weatherService.evaluateSafety(data),
        });
      })
      .catch(() => {
        if (!active) return;
        setState({
          loading: false,
          error: true,
          weather: null,
          safety: null,
        });
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  if (state.loading) {
    return (
      <div className="admin-weather-pill admin-weather-pill--neutral" aria-live="polite">
        <Waves size={14} aria-hidden="true" />
        <span>Đang đọc thời tiết biển Sơn Trà…</span>
      </div>
    );
  }

  if (state.error || !state.weather || !state.safety) {
    if (demo) {
      return (
        <div
          className="admin-weather-pill admin-weather-pill--green"
          title="Dữ liệu thời tiết mẫu khu vực biển Sơn Trà / Mỹ Khê"
        >
          <ShieldCheck size={14} aria-hidden="true" />
          <span>Biển êm (Mẫu)</span>
          <span className="admin-weather-sep" aria-hidden="true">·</span>
          <span>Sóng 0.5 m</span>
          <span className="admin-weather-sep" aria-hidden="true">·</span>
          <span className="admin-weather-metric">
            <Wind size={12} aria-hidden="true" />
            12 km/h
          </span>
        </div>
      );
    }

    return (
      <div className="admin-weather-pill admin-weather-pill--neutral" role="status">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>Chưa có tín hiệu thời tiết biển</span>
        <button
          type="button"
          className="admin-weather-retry"
          onClick={() => {
            setState(prev => ({ ...prev, loading: true, error: false }));
            setReloadTick(t => t + 1);
          }}
          aria-label="Tải lại thời tiết biển"
        >
          <RefreshCw size={12} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const wave = state.weather.marine?.waveHeight;
  const wind = state.weather.weather?.windSpeed;
  const temp = state.weather.weather?.temperature;
  const toneClass =
    state.safety.level === 'RED'
      ? 'admin-weather-pill--red'
      : state.safety.level === 'YELLOW'
        ? 'admin-weather-pill--yellow'
        : 'admin-weather-pill--green';

  const StatusIcon = state.safety.level === 'GREEN' ? ShieldCheck : AlertTriangle;

  return (
    <div
      className={`admin-weather-pill ${toneClass}`}
      role="status"
      title={`Khu vực biển Đà Nẵng · Nhiệt độ ${Math.round(temp ?? 0)}°C`}
    >
      <StatusIcon size={14} aria-hidden="true" />
      <strong>{state.safety.statusLabel}</strong>
      {wave != null && (
        <>
          <span className="admin-weather-sep" aria-hidden="true">·</span>
          <span className="admin-weather-metric">
            <Waves size={12} aria-hidden="true" />
            Sóng {wave.toFixed(1)} m
          </span>
        </>
      )}
      {wind != null && (
        <>
          <span className="admin-weather-sep" aria-hidden="true">·</span>
          <span className="admin-weather-metric">
            <Wind size={12} aria-hidden="true" />
            {Math.round(wind)} km/h
          </span>
        </>
      )}
      {temp != null && (
        <>
          <span className="admin-weather-sep" aria-hidden="true">·</span>
          <span>{Math.round(temp)}°C</span>
        </>
      )}
    </div>
  );
}
