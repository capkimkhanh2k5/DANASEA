import { useEffect, useMemo, useState } from 'react';
import { Clock, Zap } from 'lucide-react';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  computeFlashSaleCountdown,
  formatFlashSaleCompactLabel,
  isSameFlashSaleCountdownDisplay,
  subscribeFlashSaleTick,
} from '../../utils/flashSaleCountdown';

interface FlashSaleThumbnailBadgeProps {
  discountPercent: number;
  endTime?: string | null;
  className?: string;
}

/**
 * Combined Flash Sale discount + adaptive live countdown badge overlaid on service thumbnails.
 */
export function FlashSaleThumbnailBadge({
  discountPercent,
  endTime,
  className = '',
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

  useEffect(() => {
    if (targetTimeMs <= 0) {
      setCountdown(computeFlashSaleCountdown(0));
      return;
    }

    let active = true;
    let unsubscribe: (() => void) | null = null;

    const sync = () => {
      if (!active) return;
      const next = computeFlashSaleCountdown(targetTimeMs);
      setCountdown((prev) =>
        isSameFlashSaleCountdownDisplay(prev, next) ? prev : next,
      );
      if (next.totalSeconds <= 0 && unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    };

    const initial = computeFlashSaleCountdown(targetTimeMs);
    setCountdown((prev) =>
      isSameFlashSaleCountdownDisplay(prev, initial) ? prev : initial,
    );

    if (initial.totalSeconds > 0) {
      unsubscribe = subscribeFlashSaleTick(sync);
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [targetTimeMs]);

  const compactTime = formatFlashSaleCompactLabel(
    countdown,
    language === 'en' ? 'en' : 'vi',
  );

  return (
    <div
      className={`inline-flex items-center max-w-full rounded-full overflow-hidden shadow-sm ring-1 ring-white/30 backdrop-blur-md ${className}`.trim()}
    >
      <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-gradient-to-r from-[#ee4d2d]/90 to-[#d73211]/88 text-white text-[11.5px] font-extrabold leading-none tracking-tight whitespace-nowrap">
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
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-950/45 text-white text-[11.5px] font-bold leading-none tabular-nums whitespace-nowrap [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]"
        >
          <Clock className="w-3 h-3 text-amber-300 shrink-0" />
          <span>{compactTime}</span>
        </span>
      )}
    </div>
  );
}

export default FlashSaleThumbnailBadge;
