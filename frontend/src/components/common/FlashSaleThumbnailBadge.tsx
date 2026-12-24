import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Zap } from 'lucide-react';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  computeFlashSaleCountdown,
  formatFlashSaleCompactLabel,
  isSameFlashSaleCountdownDisplay,
  subscribeFlashSaleTick,
  subscribeServerClockSync,
} from '../../utils/flashSaleCountdown';

interface FlashSaleThumbnailBadgeProps {
  discountPercent: number;
  endTime?: string | null;
  className?: string;
  onExpired?: () => void;
  hideWhenExpired?: boolean;
}

/**
 * Combined Flash Sale discount + adaptive live countdown badge overlaid on service thumbnails.
 */
export function FlashSaleThumbnailBadge({
  discountPercent,
  endTime,
  className = '',
  onExpired,
  hideWhenExpired = true,
}: FlashSaleThumbnailBadgeProps) {
  const { language, t } = useLanguageStore();

  const targetTimeMs = useMemo(() => {
    if (!endTime) return 0;
    const parsed = Date.parse(endTime);
    return Number.isFinite(parsed) ? parsed : 0;
  }, [endTime]);

  const [countdown, setCountdown] = useState(() =>
    computeFlashSaleCountdown(targetTimeMs),
  );
  const hadActiveRef = useRef(countdown.totalSeconds > 0);
  const notifiedExpiredRef = useRef(false);

  useEffect(() => {
    if (targetTimeMs <= 0) {
      hadActiveRef.current = false;
      notifiedExpiredRef.current = false;
      setCountdown(computeFlashSaleCountdown(0));
      return;
    }

    let active = true;
    let unsubscribeTick: (() => void) | null = null;
    hadActiveRef.current = false;
    notifiedExpiredRef.current = false;

    const sync = () => {
      if (!active) return;
      const next = computeFlashSaleCountdown(targetTimeMs);
      setCountdown((prev) =>
        isSameFlashSaleCountdownDisplay(prev, next) ? prev : next,
      );
      if (next.totalSeconds > 0) {
        hadActiveRef.current = true;
        if (!unsubscribeTick) {
          unsubscribeTick = subscribeFlashSaleTick(sync);
        }
      } else {
        if (hadActiveRef.current && !notifiedExpiredRef.current) {
          notifiedExpiredRef.current = true;
          onExpired?.();
        }
        if (unsubscribeTick) {
          unsubscribeTick();
          unsubscribeTick = null;
        }
      }
    };

    const unsubscribeClockSync = subscribeServerClockSync(sync);
    sync();

    return () => {
      active = false;
      unsubscribeClockSync();
      unsubscribeTick?.();
    };
  }, [targetTimeMs, onExpired]);

  if (hideWhenExpired && targetTimeMs > 0 && countdown.totalSeconds <= 0) {
    return null;
  }

  const compactTime = formatFlashSaleCompactLabel(
    countdown,
    language === 'en' ? 'en' : 'vi',
  );
  const hasCustomMaxWidth = /\bmax-w-/.test(className);

  return (
    <div
      className={`inline-flex items-center ${hasCustomMaxWidth ? '' : 'max-w-full'} rounded-full overflow-hidden shadow-sm ring-1 ring-white/30 backdrop-blur-md ${className}`
        .replace(/\s+/g, ' ')
        .trim()}
    >
      <span className="inline-flex items-center gap-1 shrink-0 px-2 py-1 bg-gradient-to-r from-[#ee4d2d]/90 to-[#d73211]/88 text-white text-[11.5px] font-extrabold leading-none tracking-tight whitespace-nowrap">
        <Zap className="w-3 h-3 fill-amber-300 text-amber-300 shrink-0" />
        <span>
          {language === 'en'
            ? `Save ${discountPercent}%`
            : `Giảm ${discountPercent}%`}
        </span>
      </span>
      {compactTime && (
        <span
          role="timer"
          aria-live="off"
          aria-label={t.flashSale.countdownAriaLabel}
          className="inline-flex items-center gap-1 min-w-0 px-2 py-1 bg-slate-950/45 text-white text-[11.5px] font-bold leading-none tabular-nums whitespace-nowrap [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]"
        >
          <Clock className="w-3 h-3 text-amber-300 shrink-0" />
          <span className="truncate">{compactTime}</span>
        </span>
      )}
    </div>
  );
}

export default FlashSaleThumbnailBadge;
