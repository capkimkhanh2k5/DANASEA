import { useEffect, useState, useCallback, useRef } from 'react';
import { Waves, Wind, AlertTriangle, RefreshCw } from 'lucide-react';
import { weatherService } from '../../services/weatherService';
import type { AdvanceBookingSafetyResponse } from '../../types/weather';
import { resolveAdvanceSafetyState, type AdvanceSafetyLevel } from '../../utils/weatherSafety';

export interface AdvanceSafetyState {
  loading: boolean;
  level: AdvanceSafetyLevel | null;
  isBlocked: boolean;
  reason: string;
  error: string | null;
}

interface AdvanceSafetyCardProps {
  slotId?: string;
  bookingDate?: string;
  latitude?: number | null;
  longitude?: number | null;
  categoryId?: string | null;
  categorySlug?: string | null;
  language: 'vi' | 'en';
  onSafetyChange?: (state: AdvanceSafetyState) => void;
}

export function AdvanceSafetyCard({
  slotId,
  bookingDate,
  latitude,
  longitude,
  categoryId,
  categorySlug,
  language,
  onSafetyChange,
}: AdvanceSafetyCardProps) {
  const isEn = language === 'en';
  const [data, setData] = useState<AdvanceBookingSafetyResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState<boolean>(false);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const onSafetyChangeRef = useRef(onSafetyChange);
  useEffect(() => {
    onSafetyChangeRef.current = onSafetyChange;
  }, [onSafetyChange]);

  const handleRetry = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!slotId && !bookingDate) {
      setData(null);
      setError(null);
      setIsLoading(false);
      onSafetyChangeRef.current?.({
        loading: false,
        level: null,
        isBlocked: false,
        reason: '',
        error: null,
      });
      return;
    }

    let active = true;
    setIsLoading(true);
    setError(null);
    onSafetyChangeRef.current?.({
      loading: true,
      level: null,
      isBlocked: false,
      reason: '',
      error: null,
    });

    const params = slotId
      ? { slotId }
      : {
          bookingDate,
          ...(typeof latitude === 'number' ? { latitude } : {}),
          ...(typeof longitude === 'number' ? { longitude } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(categorySlug ? { categorySlug } : {}),
        };

    weatherService
      .checkAdvanceSafety(params)
      .then((res) => {
        if (!active) return;
        const resolved = resolveAdvanceSafetyState(res);
        setData(res);
        onSafetyChangeRef.current?.({
          loading: false,
          level: resolved.level,
          isBlocked: resolved.isBlocked,
          reason: resolved.reason,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        const status =
          err && typeof err === 'object' && 'response' in err
            ? (err as { response?: { status?: number } }).response?.status
            : undefined;
        const errMsg = isEn ? 'Insufficient safety data' : 'Chưa đủ dữ liệu an toàn';
        setData(null);
        setCanRetry(status !== 400 && status !== 404);
        setError(errMsg);
        onSafetyChangeRef.current?.({
          loading: false,
          level: 'UNKNOWN',
          isBlocked: false,
          reason: '',
          error: errMsg,
        });
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slotId, bookingDate, latitude, longitude, categoryId, categorySlug, isEn, retryNonce]);

  if (!slotId && !bookingDate) return null;

  if (isLoading) {
    return (
      <div
        data-ui="advance-safety-skeleton"
        className="pt-1 px-0.5 flex items-center justify-between gap-2 text-xs"
      >
        <div className="h-3.5 w-24 rounded bg-slate-200/70" />
        <div className="flex items-center gap-3">
          <div className="h-3.5 w-14 rounded bg-slate-200/60" />
          <div className="h-3.5 w-10 rounded bg-slate-200/60" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        data-ui="advance-safety-error"
        className="pt-1 px-0.5 flex items-center justify-between gap-2 text-xs"
      >
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <AlertTriangle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>{error}</span>
        </span>
        {canRetry && (
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-800 font-medium transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{isEn ? 'Retry' : 'Thử lại'}</span>
          </button>
        )}
      </div>
    );
  }

  if (!data) return null;

  const { level, reason } = resolveAdvanceSafetyState(data);
  const isRed = level === 'RED';
  const isYellow = level === 'YELLOW';
  const isUnknown = level === 'UNKNOWN';

  const statusTextClass = isRed
    ? 'text-rose-700'
    : isYellow
    ? 'text-amber-700'
    : isUnknown
    ? 'text-slate-600'
    : 'text-slate-700';

  const statusLabel = isRed
    ? isEn
      ? 'Rough sea'
      : 'Biển động'
    : isYellow
    ? isEn
      ? 'Weather caution'
      : 'Cảnh báo thời tiết'
    : isUnknown
    ? isEn
      ? 'Insufficient safety data'
      : 'Chưa đủ dữ liệu an toàn'
    : isEn
    ? 'Calm sea'
    : 'Biển êm';

  const StatusIcon = isRed || isYellow || isUnknown ? AlertTriangle : Waves;
  const iconColor = isRed
    ? 'text-rose-600'
    : isYellow
    ? 'text-amber-600'
    : isUnknown
    ? 'text-slate-500'
    : 'text-emerald-600';

  const hasWind = typeof data.peakWindSpeedKmh === 'number' && Number.isFinite(data.peakWindSpeedKmh);
  const hasWave = typeof data.peakWaveHeightM === 'number' && Number.isFinite(data.peakWaveHeightM);

  return (
    <div data-ui="advance-safety-card" className="pt-1 space-y-2 text-xs">
      <div
        aria-label={`${isEn ? 'Forecast marine conditions' : 'Dự báo biển theo ca'}: ${statusLabel}`}
        className="px-0.5 flex items-center justify-between gap-2"
      >
        <span className={`inline-flex items-center gap-1.5 font-medium min-w-0 ${statusTextClass}`}>
          <StatusIcon className={`w-3.5 h-3.5 shrink-0 ${iconColor}`} />
          <span className="truncate">{statusLabel}</span>
        </span>

        {(hasWind || hasWave) && (
          <div className="flex items-center gap-3 text-slate-500 tabular-nums shrink-0">
            {hasWind && (
              <span className="inline-flex items-center gap-1" title={isEn ? 'Wind speed' : 'Tốc độ gió'}>
                <Wind className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{data.peakWindSpeedKmh!.toFixed(1)} km/h</span>
              </span>
            )}
            {hasWave && (
              <span className="inline-flex items-center gap-1" title={isEn ? 'Wave height' : 'Độ cao sóng'}>
                <Waves className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{data.peakWaveHeightM!.toFixed(1)} m</span>
              </span>
            )}
          </div>
        )}
      </div>

      {isRed && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 leading-relaxed"
        >
          {reason ||
            (isEn
              ? 'Booking is temporarily unavailable due to unsafe marine weather conditions.'
              : 'Suất này tạm khóa đặt do điều kiện thời tiết biển không an toàn.')}
        </div>
      )}

      {isYellow && reason && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 leading-relaxed"
        >
          {reason}
        </div>
      )}

      {isUnknown && (
        <p className="px-0.5 text-xs text-slate-600 leading-relaxed">
          {reason ||
            (isEn
              ? 'Insufficient safety forecast data for this slot.'
              : 'Chưa đủ dữ liệu dự báo an toàn cho suất này.')}
        </p>
      )}
    </div>
  );
}
