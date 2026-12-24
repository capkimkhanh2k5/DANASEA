import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { FlashSaleExperience } from '../../data/customerHomeData';
import { useWishlistStore } from '../../store/useWishlistStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { Clock, Star, MapPin } from 'lucide-react';
import { getTourUrl } from '../../utils/seo';
import { FALLBACK_CARD_IMAGE } from '../../utils/imageOptimizer';
import {
  computeFlashSaleCountdown,
  getServerNowMs,
  isSameFlashSaleCountdownDisplay,
  resolveEarliestFutureEndTimeMs,
  subscribeFlashSaleTick,
  subscribeServerClockSync,
} from '../../utils/flashSaleCountdown';
import { SmartPreviewVideo } from '../common/SmartPreviewVideo';

interface FlashSaleSectionProps {
  experiences?: FlashSaleExperience[];
  onExpired?: () => void;
}

export function FlashSaleSection({ experiences = [], onExpired }: FlashSaleSectionProps = {}) {
  const navigate = useNavigate();
  const { toggleWishlist, isInWishlist } = useWishlistStore();
  const { language, t } = useLanguageStore();

  const sectionRef = useRef<HTMLDivElement>(null);
  const [isRevealed, setIsRevealed] = useState(true);
  const [hoveredCardId, setHoveredCardId] = useState<string | number | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    if (sectionRef.current) observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);

  const parsedEndTimes = useMemo(
    () =>
      experiences
        .map((item) => (item.endTime ? Date.parse(item.endTime) : Number.NaN))
        .filter((ts) => Number.isFinite(ts))
        .sort((a, b) => a - b),
    [experiences],
  );

  const [expiredCutoffMs, setExpiredCutoffMs] = useState<number>(0);
  const [timeLeft, setTimeLeft] = useState(() => {
    const now = getServerNowMs();
    const target = resolveEarliestFutureEndTimeMs(parsedEndTimes, now);
    return computeFlashSaleCountdown(target, now);
  });
  const activeTargetMsRef = useRef<number>(0);
  const lastNotifiedTargetMsRef = useRef<number>(0);
  const lastExpiredCallAtRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    let unsubscribeTick: (() => void) | null = null;
    activeTargetMsRef.current = 0;
    setExpiredCutoffMs(0);

    const update = () => {
      if (!active) return;
      const now = getServerNowMs();
      if (activeTargetMsRef.current > 0 && now >= activeTargetMsRef.current) {
        setExpiredCutoffMs(now);
        if (
          lastNotifiedTargetMsRef.current !== activeTargetMsRef.current &&
          Date.now() - lastExpiredCallAtRef.current >= 3000
        ) {
          lastNotifiedTargetMsRef.current = activeTargetMsRef.current;
          lastExpiredCallAtRef.current = Date.now();
          onExpired?.();
        }
      } else {
        setExpiredCutoffMs(parsedEndTimes.some((ts) => ts <= now) ? now : 0);
      }

      const nextTarget = resolveEarliestFutureEndTimeMs(parsedEndTimes, now);
      activeTargetMsRef.current = nextTarget;

      const next = computeFlashSaleCountdown(nextTarget, now);
      setTimeLeft((prev) => (isSameFlashSaleCountdownDisplay(prev, next) ? prev : next));

      if (nextTarget > 0) {
        if (!unsubscribeTick) {
          unsubscribeTick = subscribeFlashSaleTick(update);
        }
      } else if (unsubscribeTick) {
        unsubscribeTick();
        unsubscribeTick = null;
      }
    };

    const unsubscribeClockSync = subscribeServerClockSync(update);
    update();

    return () => {
      active = false;
      unsubscribeClockSync();
      unsubscribeTick?.();
    };
  }, [parsedEndTimes, onExpired]);

  const visibleExperiences = useMemo(() => {
    if (expiredCutoffMs <= 0) return experiences;
    return experiences.filter((item) => {
      if (!item.endTime) return true;
      const ts = Date.parse(item.endTime);
      return !Number.isFinite(ts) || ts > expiredCutoffMs;
    });
  }, [experiences, expiredCutoffMs]);

  const formatNumber = (num: number) => String(num).padStart(2, '0');

  if (!experiences || experiences.length === 0) {
    return null;
  }

  return (
    <div ref={sectionRef} className="py-2">
      {/* Header with Title and Countdown */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
            {t.flashSale.title}
          </h2>
        </div>

        {/* Countdown Clock */}
        <div
          role="timer"
          aria-live="off"
          aria-label={t.flashSale.countdownAriaLabel}
          className="flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-slate-200/90 shrink-0 self-start sm:self-auto"
        >
          {timeLeft.totalSeconds === 0 ? (
            <div className="flex items-center gap-1.5 text-slate-600 font-semibold text-[13px]">
              <Clock className="w-4 h-4 text-slate-500 shrink-0" />
              <span>{t.flashSale.ended}</span>
            </div>
          ) : timeLeft.mode === 'months_days' || timeLeft.mode === 'days_only' ? (
            <div className="flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-amber-700 shrink-0" />
              <span className="font-bold text-[13px] text-slate-900 tabular-nums">
                {timeLeft.mode === 'months_days'
                  ? timeLeft.remainingDays > 0
                    ? t.flashSale.monthsDaysLeft
                        .replace('{months}', String(timeLeft.months))
                        .replace(
                          '{monthUnit}',
                          timeLeft.months === 1 ? t.flashSale.monthUnit : t.flashSale.monthUnitPlural,
                        )
                        .replace('{days}', String(timeLeft.remainingDays))
                        .replace(
                          '{dayUnit}',
                          timeLeft.remainingDays === 1 ? t.flashSale.dayUnit : t.flashSale.dayUnitPlural,
                        )
                    : t.flashSale.monthsLeft
                        .replace('{months}', String(timeLeft.months))
                        .replace(
                          '{monthUnit}',
                          timeLeft.months === 1 ? t.flashSale.monthUnit : t.flashSale.monthUnitPlural,
                        )
                  : t.flashSale.daysLeft.replace('{count}', String(timeLeft.days))}
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 text-amber-700 font-semibold text-[13px]">
                <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>{t.flashSale.endsIn}</span>
              </div>
              <div className="flex items-center gap-1 font-bold text-sm tabular-nums">
                {timeLeft.mode === 'days_hours_minutes' ? (
                  <>
                    <span className="bg-slate-900 text-white px-2.5 py-1 rounded-md text-[13px]">
                      {`${timeLeft.days} ${timeLeft.days === 1 ? t.flashSale.dayUnit : t.flashSale.dayUnitPlural}`}
                    </span>
                    <span className="bg-slate-900 text-white px-2.5 py-1 rounded-md text-[13px]">{formatNumber(timeLeft.hours)}h</span>
                    <span className="text-slate-400 font-bold">:</span>
                    <span className="bg-slate-900 text-white px-2.5 py-1 rounded-md text-[13px]">{formatNumber(timeLeft.minutes)}m</span>
                  </>
                ) : (
                  <>
                    <span className="bg-slate-900 text-white px-2.5 py-1 rounded-md text-[13px]">{formatNumber(timeLeft.hours)}h</span>
                    <span className="text-slate-400 font-bold">:</span>
                    <span className="bg-slate-900 text-white px-2.5 py-1 rounded-md text-[13px]">{formatNumber(timeLeft.minutes)}m</span>
                    <span className="text-slate-400 font-bold">:</span>
                    <span className="bg-slate-900 text-white px-2.5 py-1 rounded-md text-[13px]">{formatNumber(timeLeft.seconds)}s</span>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Flash Sale Cards Grid */}
      {visibleExperiences.length > 0 && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-6">
        {visibleExperiences.map((item, idx) => {
          const isSaved = isInWishlist(item.id);
          const title = language === 'en' ? item.titleEn : item.title;
          const category = language === 'en' ? item.categoryEn : item.category;
          const location = language === 'en' ? item.locationEn : item.location;
          const duration = language === 'en' ? item.durationEn : item.duration;

          const isThisHovered = hoveredCardId === item.id;

          return (
            <div
              key={`${item.id}-${idx}`}
              data-ui="flash-sale-card"
              onClick={() => navigate(getTourUrl(item))}
              onMouseEnter={() => setHoveredCardId(item.id)}
              onMouseLeave={() => setHoveredCardId(null)}
              style={{
                transitionDelay: isRevealed ? `${idx * 70}ms` : '0ms',
              }}
              className={`group bg-white rounded-2xl overflow-hidden border transition-all duration-300 ease-out flex flex-col cursor-pointer ${
                isThisHovered
                  ? 'border-slate-300 shadow-md -translate-y-0.5'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-md'
              }`}
            >
              {/* Image / Video Container with Badges */}
              <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                {item.videoUrl ? (
                  <SmartPreviewVideo
                    videoUrl={item.videoUrl}
                    posterUrl={item.imageUrl}
                    fallbackPosterUrl={FALLBACK_CARD_IMAGE}
                    posterCropOptions={{ aspectRatio: '3:2', crop: 'fill', gravity: 'auto' }}
                    alt={title}
                    mode="hover-or-tap"
                    showPreviewBadge
                    manualPlayLabel={language === 'en' ? `Preview ${title}` : `Xem trước ${title}`}
                    className="w-full h-full"
                  />
                ) : (
                  <img
                    src={item.imageUrl}
                    alt={title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    loading="lazy"
                  />
                )}

                {/* Discount Badge moved to Top-Left */}
                <div className="absolute top-2.5 left-2.5 z-10">
                  <span className="px-2 py-0.5 rounded-md bg-orange-700 text-white text-[12px] font-bold shadow-sm tracking-tight">
                    {language === 'en' ? `Save ${item.discountPercent}%` : `Giảm ${item.discountPercent}%`}
                  </span>
                </div>

                {/* Wishlist Button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    toggleWishlist(item.id, title);
                  }}
                  aria-label="Wishlist"
                  className="absolute top-2.5 right-2.5 w-8 h-8 rounded-xl bg-slate-900/60 hover:bg-slate-900/80 border border-white/30 flex items-center justify-center active:scale-95 transition-colors cursor-pointer z-10 group/heart"
                >
                  <svg className={`w-4 h-4 transition-all duration-200 drop-shadow-sm ${isSaved ? 'text-rose-500 fill-rose-500 scale-105' : 'text-white fill-none stroke-white stroke-[2.2] group-hover/heart:scale-110'}`} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill={isSaved ? 'currentColor' : 'none'} /></svg>
                </button>

                {/* Duration Tag */}
                <div className="absolute bottom-2 left-2 px-2.5 py-0.5 rounded-md bg-black/70 text-white text-[13px] font-medium flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-white" />
                  <span>{duration}</span>
                </div>
              </div>

              {/* Content Body */}
              <div className="p-3.5 flex flex-col flex-1 justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between text-[13px] text-slate-500 mb-1">
                    <span className="font-semibold text-cyan-700">{category}</span>
                    {item.reviewCount > 0 ? (
                      <span className="flex items-center gap-1 text-slate-700 font-medium">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
                        <span className="tabular-nums font-bold">{item.rating.toFixed(1)}</span>
                        <span className="text-slate-600 font-medium text-[13px]">({item.reviewCount})</span>
                      </span>
                    ) : (
                      <span className="text-slate-500 text-[12px] font-medium">
                        {language === 'vi' ? 'Chưa có đánh giá' : 'No reviews yet'}
                      </span>
                    )}
                  </div>

                  <h3 className="font-bold text-slate-900 text-sm sm:text-base line-clamp-2 leading-snug group-hover:text-cyan-700 transition-colors">
                    {title}
                  </h3>

                  <p className="text-[13px] text-slate-500 mt-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{location}</span>
                  </p>
                </div>

                {/* Price and CTA */}
                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="text-[13px] text-slate-500 line-through block tabular-nums">
                      {item.originalPrice.toLocaleString('vi-VN')}₫
                    </span>
                    <span className="text-base font-bold text-[#991b1b] tabular-nums">
                      {item.salePrice.toLocaleString('vi-VN')}₫
                      <span className="text-[13px] font-normal text-slate-600"> / {t.sections.perGuest}</span>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(getTourUrl(item));
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 active:bg-sky-900 text-white text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    {t.flashSale.bookNow}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}

export default FlashSaleSection;
