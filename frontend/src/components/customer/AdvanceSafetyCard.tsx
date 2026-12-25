import { useEffect, useState, useCallback } from 'react';
import { Waves, Wind, AlertTriangle, RefreshCw } from 'lucide-react';
import { weatherService } from '../../services/weatherService';
import type { AdvanceBookingSafetyResponse } from '../../types/weather';

interface AdvanceSafetyCardProps {
  slotId?: string;
  bookingDate?: string;
  latitude?: number | null;
  longitude?: number | null;
  categoryId?: string | null;
  categorySlug?: string | null;
  language: 'vi' | 'en';
}

export function AdvanceSafetyCard({
  slotId,
  bookingDate,
  latitude,
  longitude,
  categoryId,
  categorySlug,
  language,
}: AdvanceSafetyCardProps) {
  const isEn = language === 'en';
  const [data, setData] = useState<AdvanceBookingSafetyResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState<boolean>(false);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const handleRetry = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!slotId && !bookingDate) {
      setData(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    let active = true;
    setIsLoading(true);
    setError(null);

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
        setData(res);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const status =
          err && typeof err === 'object' && 'response' in err
            ? (err as { response?: { status?: number } }).response?.status
            : undefined;
        setData(null);
        setCanRetry(status !== 400 && status !== 404);
        setError(
          isEn
            ? 'Forecast unavailable'
            : 'Chưa có dự báo'
        );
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
        <div className="h-3.5 w-20 rounded bg-slate-200/70" />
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
        <span className="text-slate-500">{error}</span>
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

  const rawLevel = (data.safetyStatus || data.alertLevel || '').toUpperCase();
  const isExplicitlyUnsafe = data.safe === false || data.isSafe === false;
  const isProvisionalOrUnknown =
    rawLevel === 'UNKNOWN' ||
    Boolean(data.provisional || data.isProvisional) ||
    Boolean((data as { stale?: boolean }).stale) ||
    (rawLevel !== 'RED' && rawLevel !== 'YELLOW' && rawLevel !== 'GREEN' && isExplicitlyUnsafe);
  const isRed = rawLevel === 'RED';
  const isYellow = rawLevel === 'YELLOW';

  const statusTextClass = isRed
    ? 'text-rose-700'
    : isYellow
    ? 'text-amber-700'
    : isProvisionalOrUnknown || isExplicitlyUnsafe
    ? 'text-slate-600'
    : 'text-slate-700';

  const statusLabel = isRed
    ? isEn
      ? 'Rough sea'
      : 'Biển động'
    : isYellow
    ? isEn
      ? 'Moderate sea'
      : 'Biển có sóng'
    : isProvisionalOrUnknown || isExplicitlyUnsafe
    ? isEn
      ? 'Safety data provisional'
      : 'Chưa đủ dữ liệu an toàn'
    : isEn
    ? 'Calm sea'
    : 'Biển êm';

  const StatusIcon = isRed || isProvisionalOrUnknown ? AlertTriangle : Waves;
  const iconColor = isRed
    ? 'text-rose-600'
    : isYellow
    ? 'text-amber-600'
    : isProvisionalOrUnknown || isExplicitlyUnsafe
    ? 'text-slate-500'
    : 'text-emerald-600';

  const hasWind = typeof data.peakWindSpeedKmh === 'number' && Number.isFinite(data.peakWindSpeedKmh);
  const hasWave = typeof data.peakWaveHeightM === 'number' && Number.isFinite(data.peakWaveHeightM);
  const summary = data.summaryMessage || data.warningMessage || data.dataCoverageNote || '';

  return (
    <div
      data-ui="advance-safety-card"
      title={summary || undefined}
      aria-label={`${isEn ? 'Forecast marine conditions' : 'Dự báo biển theo ca'}: ${statusLabel}`}
      className="pt-1 px-0.5 flex items-center justify-between gap-2 text-xs"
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
  );
}
