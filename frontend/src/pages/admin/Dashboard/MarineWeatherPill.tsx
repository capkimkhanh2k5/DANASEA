import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldCheck, Waves, Wind } from 'lucide-react';
import { weatherService } from '../../../services/weatherService';
import type { MarineSafetySummary, WeatherInfoDto } from '../../../types/weather';

interface WeatherPillState {
  loading: boolean;
  error: boolean;
  weather: WeatherInfoDto | null;
  safety: MarineSafetySummary | null;
}

export function MarineWeatherPill() {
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
      title={temp != null && Number.isFinite(temp) ? `Khu vực biển Đà Nẵng · Nhiệt độ ${Math.round(temp)}°C` : 'Khu vực biển Đà Nẵng'}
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
      {temp != null && Number.isFinite(temp) && (
        <>
          <span className="admin-weather-sep" aria-hidden="true">·</span>
          <span>{Math.round(temp)}°C</span>
        </>
      )}
    </div>
  );
}
