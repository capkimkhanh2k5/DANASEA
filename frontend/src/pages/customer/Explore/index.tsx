import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExploreCarouselDeck } from '../../../components/customer/ExploreCarouselDeck';
import { AiRecommendationsSection } from '../../../components/customer/AiRecommendationsSection';
import { useLanguageStore } from '../../../store/useLanguageStore';
import { serviceCatalogService } from '../../../services/serviceCatalogService';
import type { ServiceSummaryDto } from '../../../types/service';
import {
  getHeroImageUrl,
  getCardThumbnailUrl,
  getStageCardImageUrl,
  getCloudinarySrcSet,
  FALLBACK_HERO_IMAGE,
  FALLBACK_CARD_IMAGE,
} from '../../../utils/imageOptimizer';
import { Star, ArrowRight, ChevronLeft, ChevronRight, MapPin, Zap, Tag, RefreshCw } from 'lucide-react';
import { SEOHead } from '../../../components/common/SEOHead';
import { SmartPreviewVideo } from '../../../components/common/SmartPreviewVideo';
import { getTourUrl } from '../../../utils/seo';
import { resolveServicePromotion } from '../../../utils/servicePromotion';
import { buildSearchUrl } from '../../../utils/searchQuery';
import { isFlashSaleActive } from '../../../utils/flashSaleCountdown';
import { weatherService } from '../../../services/weatherService';
import type { MarineSafetySummary } from '../../../types/weather';

interface HeroFeaturedSpot {
  id: string;
  name: string;
  nameEn: string;
  shortDesc: string;
  shortDescEn: string;
  rating: number;
  reviewCount: number;
  location: string;
  locationEn: string;
  price?: string;
  imageUrl: string;
  bgImageUrl?: string;
  videoUrl?: string;
  fallbackVideoUrl?: string;
  link: string;
}

export function Explore() {
  const { language } = useLanguageStore();
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [liveServices, setLiveServices] = useState<ServiceSummaryDto[]>([]);
  const [marineSafety, setMarineSafety] = useState<MarineSafetySummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [carouselPhase, setCarouselPhase] = useState(0);
  const phaseRef = useRef(0);
  const snapTargetRef = useRef<number | null>(null);
  const [isCarouselPaused, setIsCarouselPaused] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 640 : false));

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const fetchLiveServices = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await serviceCatalogService.getServices({ size: 50 });
      setLiveServices(res.content ?? []);
    } catch (err) {
      console.warn('[Explore] Không thể nạp live services từ BE:', err);
      setLiveServices([]);
      setLoadError(
        language === 'en'
          ? 'Could not load experiences right now. Please try again.'
          : 'Không thể tải danh sách trải nghiệm lúc này. Vui lòng thử lại.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [language]);

  useEffect(() => {
    void fetchLiveServices();
  }, [fetchLiveServices]);

  useEffect(() => {
    let active = true;
    weatherService
      .getCurrentWeather()
      .then((data) => {
        if (active) setMarineSafety(weatherService.evaluateSafety(data));
      })
      .catch(() => {
        if (active) setMarineSafety(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const formatPrice = useCallback((price?: number | null) => {
    if (price === undefined || price === null || isNaN(Number(price)) || Number(price) <= 0) {
      return language === 'en' ? 'Contact' : 'Liên hệ';
    }
    return new Intl.NumberFormat('vi-VN').format(Number(price)) + ' ₫';
  }, [language]);

  const formatRating = (rating?: number | null) => {
    if (rating === undefined || rating === null || isNaN(Number(rating))) return 0;
    return Number(rating);
  };

  const filterActiveFlashSales = (flashSales?: ServiceSummaryDto['flashSales']) =>
    (flashSales ?? []).filter((fs) => isFlashSaleActive(fs.endsAt));

  const heroSpots: HeroFeaturedSpot[] = useMemo(() => {
    return liveServices.slice(0, 4).map((svc) => {
      const promo = resolveServicePromotion({
        price: Number(svc.price) || 0,
        flashSales: filterActiveFlashSales(svc.flashSales),
        vendorPromotions: svc.vendorPromotions,
      });
      const loc = svc.address || (language === 'en' ? 'Da Nang' : 'Đà Nẵng');

      return {
        id: svc.id,
        name: svc.name,
        nameEn: svc.nameEn || svc.name,
        shortDesc: svc.shortDescription || '',
        shortDescEn: svc.descriptionEn || svc.shortDescription || '',
        location: loc,
        locationEn: loc,
        imageUrl: svc.primaryImageUrl || FALLBACK_HERO_IMAGE,
        videoUrl: svc.videoUrl || undefined,
        price: promo ? formatPrice(promo.effectivePrice) : undefined,
        rating: formatRating(svc.averageRating),
        reviewCount: svc.reviewCount ?? 0,
        link: getTourUrl(svc),
      };
    });
  }, [liveServices, formatPrice, language]);

  const allExperiences = useMemo(() => {
    if (!liveServices || liveServices.length === 0) {
      return [];
    }

    return liveServices.slice(0, 10).map((svc) => {
      const promo = resolveServicePromotion({
        price: Number(svc.price) || 0,
        flashSales: filterActiveFlashSales(svc.flashSales),
        vendorPromotions: svc.vendorPromotions,
      });
      return {
        id: svc.id,
        name: svc.name,
        nameEn: svc.nameEn || svc.name,
        location: svc.address || 'Đà Nẵng',
        rating: formatRating(svc.averageRating),
        reviewCount: svc.reviewCount ?? 0,
        price: formatPrice(promo.effectivePrice),
        originalPrice: promo.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
        flashSalePercent: promo.flashSalePercent,
        voucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
        voucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
        imageUrl: getStageCardImageUrl(svc.primaryImageUrl || FALLBACK_HERO_IMAGE),
        link: getTourUrl(svc),
      };
    });
  }, [liveServices, formatPrice]);

  // Derived curated lists for section decks (live data only — no mock fallback)
  const topVisitedList = useMemo(() => {
    if (liveServices.length === 0) return [];
    return [...liveServices]
      .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
      .slice(0, 8)
      .map((s) => {
        const views = s.viewCount && s.viewCount > 0 ? s.viewCount : 0;
        const promo = resolveServicePromotion({
          price: Number(s.price) || 0,
          flashSales: filterActiveFlashSales(s.flashSales),
          vendorPromotions: s.vendorPromotions,
        });
        return {
          id: s.id,
          name: s.name,
          nameEn: s.nameEn || s.name,
          location: s.address || 'Đà Nẵng',
          visitorsText: views > 0 ? `${views}+ lượt xem` : '',
          visitorsTextEn: views > 0 ? `${views}+ views` : '',
          rating: formatRating(s.averageRating),
          reviewCount: s.reviewCount ?? 0,
          price: formatPrice(promo.effectivePrice),
          originalPrice: promo.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
          flashSalePercent: promo.flashSalePercent,
          voucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
          voucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
          imageUrl: getCardThumbnailUrl(s.primaryImageUrl || FALLBACK_CARD_IMAGE),
          searchFilter: '',
          link: getTourUrl(s),
        };
      });
  }, [liveServices, formatPrice]);

  const weatherRecommendedList = useMemo(() => {
    if (liveServices.length === 0) return [];
    const pool = [...liveServices];
    if (marineSafety?.level === 'GREEN') {
      // Calm sea: prioritize water-surface & reef activities by rating and views
      pool.sort((a, b) => (b.averageRating || 0) - (a.averageRating || 0) || (b.viewCount || 0) - (a.viewCount || 0));
    } else if (marineSafety?.level === 'RED') {
      // Rough sea: surface highest-reviewed indoor/coastal alternatives first, without pretending calm conditions
      pool.sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0) || (b.averageRating || 0) - (a.averageRating || 0));
    } else {
      pool.sort((a, b) => (b.averageRating || 0) - (a.averageRating || 0));
    }
    return pool.slice(0, 8).map((s) => {
      const promo = resolveServicePromotion({
        price: Number(s.price) || 0,
        flashSales: filterActiveFlashSales(s.flashSales),
        vendorPromotions: s.vendorPromotions,
      });
      return {
        id: s.id,
        name: s.name,
        nameEn: s.nameEn || s.name,
        location: s.address || 'Đà Nẵng',
        rating: formatRating(s.averageRating),
        reviewCount: s.reviewCount ?? 0,
        price: formatPrice(promo.effectivePrice),
        originalPrice: promo.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
        flashSalePercent: promo.flashSalePercent,
        voucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
        voucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
        imageUrl: getCardThumbnailUrl(s.primaryImageUrl || FALLBACK_CARD_IMAGE),
        searchFilter: '',
        link: getTourUrl(s),
      };
    });
  }, [liveServices, formatPrice, marineSafety]);

  // Clamp active index when live hero list length changes
  useEffect(() => {
    if (heroSpots.length > 0 && activeHeroIndex >= heroSpots.length) {
      setActiveHeroIndex(0);
    }
  }, [heroSpots.length, activeHeroIndex]);

  // Auto-advance hero carousel
  useEffect(() => {
    if (isHeroPaused || heroSpots.length <= 1) return;
    const timer = setInterval(() => {
      setActiveHeroIndex((prev) => (prev + 1) % heroSpots.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [isHeroPaused, heroSpots.length]);

  const currentHero = heroSpots[activeHeroIndex] ?? heroSpots[0] ?? null;

  // Continuous slow glide for coverflow carousel; pauses on hover, eases on manual navigation
  useEffect(() => {
    const total = allExperiences.length;
    if (total === 0) return;
    if (isCarouselPaused && snapTargetRef.current === null) return;

    let rafId = 0;
    let lastTime = performance.now();
    const DRIFT_SPEED = 0.22; // ~4.5s per card, smooth continuous drift

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      let next = phaseRef.current;
      if (snapTargetRef.current !== null) {
        const delta = snapTargetRef.current - next;
        if (Math.abs(delta) < 0.002) {
          next = snapTargetRef.current;
          snapTargetRef.current = null;
        } else {
          next += delta * Math.min(1, dt * 10);
        }
      } else if (!isCarouselPaused) {
        next += dt * DRIFT_SPEED;
      }

      if (next >= total) {
        const shift = Math.floor(next / total) * total;
        next -= shift;
        if (snapTargetRef.current !== null) snapTargetRef.current -= shift;
      } else if (next < 0) {
        const shift = Math.ceil(-next / total) * total;
        next += shift;
        if (snapTargetRef.current !== null) snapTargetRef.current += shift;
      }

      phaseRef.current = next;
      setCarouselPhase(next);

      if (!isCarouselPaused || snapTargetRef.current !== null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isCarouselPaused, allExperiences.length]);

  const handlePrevExperience = () => {
    if (allExperiences.length === 0) return;
    const base = snapTargetRef.current ?? phaseRef.current;
    snapTargetRef.current = Math.round(base) - 1;
    setCarouselPhase((p) => p + 1e-6); // trigger effect if paused
  };

  const handleNextExperience = () => {
    if (allExperiences.length === 0) return;
    const base = snapTargetRef.current ?? phaseRef.current;
    snapTargetRef.current = Math.round(base) + 1;
    setCarouselPhase((p) => p + 1e-6); // trigger effect if paused
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    if (deltaX > 45) {
      handlePrevExperience();
    } else if (deltaX < -45) {
      handleNextExperience();
    }
    setTouchStartX(null);
  };

  const getOffset = (index: number, current: number, total: number) => {
    if (total === 0) return 0;
    let diff = index - current;
    while (diff > total / 2) diff -= total;
    while (diff < -total / 2) diff += total;
    return diff;
  };

  return (
    <main className="w-full min-h-[100dvh] bg-white text-slate-900 pb-20">
      <SEOHead
        title={
          language === 'en'
            ? 'Explore Marine Experiences & Coastal Watersports | DANASEA'
            : 'Khám Phá Trải Nghiệm Biển & Thể Thao Nước Tuyển Chọn | DANASEA'
        }
        description={
          language === 'en'
            ? 'Discover certified coral reef snorkeling, sunrise SUP, parasailing and high-speed water sports across Da Nang coastal bays.'
            : 'Khám phá tour lặn ngắm san hô Sơn Trà, chèo SUP đón bình minh Mỹ Khê, dù bay cano và trải nghiệm thể thao nước tiêu chuẩn quốc tế tại Đà Nẵng.'
        }
        canonicalUrl="/explore"
        ogType="website"
      />

      {/* 1. Cinematic Split Hero Carousel (live data only) */}
      {isLoading ? (
        <section className="relative w-full min-h-[560px] sm:min-h-[620px] lg:min-h-[680px] max-h-[740px] flex flex-col justify-end mb-14 bg-slate-100">
          <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end">
            <div className="lg:col-span-5 space-y-4">
              <div className="h-10 sm:h-12 w-4/5 rounded-xl bg-slate-200 animate-pulse" />
              <div className="h-5 w-full rounded-lg bg-slate-200 animate-pulse" />
              <div className="h-5 w-2/3 rounded-lg bg-slate-200 animate-pulse" />
              <div className="h-11 w-48 rounded-xl bg-slate-300 animate-pulse" />
            </div>
            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="rounded-2xl p-3 bg-white border border-slate-200/80 space-y-2.5">
                  <div className="w-full h-24 sm:h-28 md:h-32 rounded-xl bg-slate-200 animate-pulse" />
                  <div className="h-4 w-3/4 rounded bg-slate-200 animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : !currentHero ? (
        <section className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-28 pb-16 mb-10">
          <div className="rounded-2xl border border-slate-200/80 bg-white px-6 py-14 text-center space-y-4">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {loadError
                ? (language === 'en' ? 'Unable to load experiences' : 'Không thể tải trải nghiệm')
                : (language === 'en' ? 'No experiences available yet' : 'Chưa có trải nghiệm nào mở bán')}
            </h1>
            {loadError && <p className="text-sm text-rose-700">{loadError}</p>}
            <div className="flex items-center justify-center gap-3">
              {loadError ? (
                <button
                  type="button"
                  onClick={() => void fetchLiveServices()}
                  className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{language === 'en' ? 'Retry' : 'Thử lại'}</span>
                </button>
              ) : (
                <Link
                  to="/search"
                  className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
                >
                  <span>{language === 'en' ? 'Browse catalog' : 'Xem danh sách dịch vụ'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}
            </div>
          </div>
        </section>
      ) : (
      <section
        className="relative w-full overflow-hidden min-h-[560px] sm:min-h-[620px] lg:min-h-[680px] max-h-[740px] flex flex-col justify-end mb-14 select-none"
        onMouseEnter={() => setIsHeroPaused(true)}
        onMouseLeave={() => setIsHeroPaused(false)}
      >
        <div className="absolute inset-0 w-full h-full pointer-events-none overflow-hidden">
          {heroSpots.map((spot, idx) => {
            const isCurrent = activeHeroIndex === idx;
            return (
              <div
                key={spot.id}
                className={`absolute inset-0 w-full h-full transition-opacity duration-700 ease-in-out ${
                  isCurrent ? 'opacity-100 z-1' : 'opacity-0 z-0 pointer-events-none'
                }`}
              >
                {spot.videoUrl ? (
                  <SmartPreviewVideo
                    videoUrl={spot.videoUrl}
                    fallbackVideoUrl={spot.fallbackVideoUrl}
                    posterUrl={getHeroImageUrl(spot.bgImageUrl || spot.imageUrl)}
                    fallbackPosterUrl={FALLBACK_HERO_IMAGE}
                    posterSizes="100vw"
                    posterCropOptions={{ aspectRatio: '16:9', crop: 'fill', gravity: 'auto' }}
                    alt={spot.name}
                    mode="viewport"
                    isActive={isCurrent}
                    preloadRootMargin="200px 0px"
                    posterFetchPriority={idx === 0 ? 'high' : 'low'}
                    posterLoading={idx === 0 ? 'eager' : 'lazy'}
                    manualPlayLabel={language === 'en' ? `Play ${spot.nameEn}` : `Phát video ${spot.name}`}
                    className="w-full h-full"
                    mediaClassName={`w-full h-full object-cover object-center transition-transform duration-[7000ms] ease-out ${
                      isCurrent ? 'scale-[1.02]' : 'scale-100'
                    }`}
                  />
                ) : (
                  <img
                    src={getHeroImageUrl(spot.bgImageUrl || spot.imageUrl)}
                    srcSet={getCloudinarySrcSet(spot.bgImageUrl || spot.imageUrl, [480, 768, 1200, 1920], {
                      aspectRatio: '16:9',
                      crop: 'fill',
                      gravity: 'auto',
                      quality: 'auto:good',
                    })}
                    sizes="100vw"
                    alt={spot.name}
                    loading={idx === 0 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : 'low'}
                    decoding="async"
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_HERO_IMAGE;
                    }}
                    className={`w-full h-full object-cover object-center transition-transform duration-[7000ms] ease-out ${
                      isCurrent ? 'scale-[1.02]' : 'scale-100'
                    }`}
                  />
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ background: 'linear-gradient(to top, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.45) 55%, rgba(0, 0, 0, 0.2) 100%)' }} /* taste-skill-ignore */
                />
              </div>
            );
          })}
        </div>

        {/* Hero Content */}
        <div className="relative z-10 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          {/* Left Column: Title & Metadata */}
          <div className="lg:col-span-5 flex flex-col justify-end text-white pb-2 lg:pb-3 animate-fadeInUp">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-tight mb-3 text-balance">
              {language === 'en' ? currentHero.nameEn : currentHero.name}
            </h1>

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed font-medium mb-3 max-w-xl line-clamp-2 text-pretty">
              {language === 'en' ? currentHero.shortDescEn : currentHero.shortDesc}
            </p>

            <div className="flex items-center gap-2.5 mb-6 flex-wrap">
              {(currentHero.reviewCount ?? 0) > 0 && (currentHero.rating ?? 0) > 0 && (
                <>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: 5 }).map((_, i) => {
                      const filled = i < Math.round(currentHero.rating ?? 0);
                      return (
                        <Star
                          key={i}
                          className={`w-4 h-4 shrink-0 ${filled ? 'fill-amber-400 text-amber-400' : 'text-white/40'}`}
                        />
                      );
                    })}
                  </div>
                  <span className="font-extrabold text-white text-[13px]">{(currentHero.rating ?? 0).toFixed(1)}</span>
                  <span className="text-white/90 text-[13px]">({currentHero.reviewCount} {language === 'en' ? 'reviews' : 'đánh giá'})</span>
                  <span className="text-white/70 text-[13px]">•</span>
                </>
              )}
              <span className="text-sky-300 text-[13px] font-semibold">{language === 'en' ? currentHero.locationEn : currentHero.location}</span>
              {currentHero.price && (
                <>
                  <span className="text-white/70 text-[13px]">•</span>
                  <span className="text-amber-300 font-extrabold text-[14px]">{currentHero.price}</span>
                </>
              )}
            </div>

            <div>
              <Link
                to={currentHero.link}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-sky-700 hover:bg-sky-600 text-white font-bold text-sm transition-colors w-fit active:scale-95 cursor-pointer"
              >
                <span>{language === 'en' ? 'Explore This Experience' : 'Khám phá trải nghiệm này'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {/* Right Column: 4-Card Horizontal Row */}
          <div
            className="lg:col-span-7 flex flex-col justify-end pb-1"
            onMouseEnter={() => setIsHeroPaused(true)}
            onMouseLeave={() => setIsHeroPaused(false)}
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              {heroSpots.map((spot, idx) => {
                const isActive = activeHeroIndex === idx;

                return (
                  <div
                    key={spot.id}
                    onClick={() => setActiveHeroIndex(idx)}
                    className={`rounded-2xl p-3 sm:p-3.5 transition-colors duration-200 cursor-pointer flex flex-col justify-between ${
                      isActive
                        ? 'z-10 bg-slate-900/95 border-2 border-sky-400 opacity-100'
                        : 'scale-100 opacity-80 hover:opacity-100 bg-slate-900/70 border-2 border-transparent'
                    }`}
                  >
                    <div>
                      <div className="relative w-full h-24 sm:h-28 md:h-32 rounded-xl overflow-hidden mb-2.5 bg-slate-800">
                        <img
                          src={getCardThumbnailUrl(spot.imageUrl)}
                          alt={spot.name}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_CARD_IMAGE;
                          }}
                          className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                        />
                      </div>
                      <p className="text-[13px] sm:text-sm font-bold text-white line-clamp-2 leading-snug">
                        {language === 'en' ? spot.nameEn : spot.name}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* AI Personalized Recommendations (signed-in customers) */}
      <AiRecommendationsSection language={language} />

      {/* 2. Single-Row 3D Stage Coverflow Carousel */}
      {!isLoading && !loadError && allExperiences.length > 0 && (
      <section className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 mb-20 select-none">
        {/* Section Header */}
        <div className="mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 text-balance">
            {language === 'en' ? 'Featured marine catalog' : 'Danh mục trải nghiệm biển'}
          </h2>
        </div>

        {/* 3D Coverflow Stage with 50% Overlap */}
        <div
          className="relative w-full h-[390px] sm:h-[450px] md:h-[480px] lg:h-[510px] overflow-hidden flex items-center justify-center"
          onMouseEnter={() => setIsCarouselPaused(true)}
          onMouseLeave={() => setIsCarouselPaused(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* Extreme Left Navigation Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePrevExperience();
            }}
            aria-label="Trải nghiệm trước"
            className="absolute left-2 sm:left-4 lg:left-6 top-1/2 -translate-y-1/2 z-30 w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white text-slate-900 border border-slate-300 flex items-center justify-center transition-colors hover:bg-slate-100 active:scale-95 cursor-pointer group"
          >
            <ChevronLeft className="w-5 h-5 text-slate-800 group-hover:text-sky-700 transition-colors" />
          </button>

          {/* Extreme Right Navigation Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleNextExperience();
            }}
            aria-label="Trải nghiệm tiếp theo"
            className="absolute right-2 sm:right-4 lg:right-6 top-1/2 -translate-y-1/2 z-30 w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white text-slate-900 border border-slate-300 flex items-center justify-center transition-colors hover:bg-slate-100 active:scale-95 cursor-pointer group"
          >
            <ChevronRight className="w-5 h-5 text-slate-800 group-hover:text-sky-700 transition-colors" />
          </button>

          {/* Cards Stage */}
          {allExperiences.map((item, index) => {
            const diff = getOffset(index, carouselPhase, allExperiences.length);
            const abs = Math.abs(diff);
            const isCenter = abs < 0.45;
            const isLeft = diff <= -0.45 && diff > -1.5;
            const isRight = diff >= 0.45 && diff < 1.5;

            const xOffset = -50 + diff * (isMobile ? 36 : 46);
            const scale = Math.max(0.7, 1 - Math.min(1.5, abs) * 0.12);
            const transform = `translate(${xOffset.toFixed(2)}%, -50%) scale(${scale.toFixed(4)})`;
            const zIndex = Math.max(0, Math.round(20 - abs * 10));
            const opacity =
              abs <= 1 ? 1 - abs * 0.15 : Math.max(0, 0.85 - (abs - 1) * 1.1);
            const pointerEvents: 'auto' | 'none' = abs < 1.45 ? 'auto' : 'none';

            return (
              <div
                key={item.id}
                onClick={(e) => {
                  if (isLeft) {
                    e.preventDefault();
                    handlePrevExperience();
                  } else if (isRight) {
                    e.preventDefault();
                    handleNextExperience();
                  } else if (isCenter) {
                    const target = e.target as HTMLElement | null;
                    if (target && !target.closest('a')) {
                      navigate(item.link);
                    }
                  }
                }}
                style={{
                  transform,
                  zIndex,
                  opacity,
                  pointerEvents,
                }}
                className="absolute top-1/2 left-1/2 w-[86%] sm:w-[56%] md:w-[50%] lg:w-[46%] max-w-[580px] aspect-[4/3] rounded-3xl overflow-hidden will-change-transform group bg-slate-900"
              >
                {/* Full-bleed Background Image */}
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  loading={isCenter ? 'eager' : 'lazy'}
                  onError={(e) => {
                    e.currentTarget.src = FALLBACK_CARD_IMAGE;
                  }}
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                />

                {/* Neutral Scrim Overlay for Legibility */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ background: 'linear-gradient(to top, rgba(0, 0, 0, 0.9) 0%, rgba(0, 0, 0, 0.35) 60%, rgba(0, 0, 0, 0) 100%)' }} /* taste-skill-ignore */
                />

                {/* Top Rating Pill */}
                <div className="absolute top-4 left-4 sm:top-5 sm:left-5 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-white/20 flex items-center gap-1.5 text-white text-[13px] font-bold">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span>{item.rating.toFixed(1)}</span>
                  <span className="text-white/70 font-normal">({item.reviewCount})</span>
                </div>

                {/* Top Right Tag */}
                {item.flashSalePercent > 0 ? (
                  <div className="absolute top-4 right-4 sm:top-5 sm:right-5 px-3 py-1.5 rounded-xl bg-rose-600/95 border border-rose-300/40 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shadow-xs">
                    <Zap className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                    <span>Flash Sale -{item.flashSalePercent}%</span>
                  </div>
                ) : (
                  <div className="absolute top-4 right-4 sm:top-5 sm:right-5 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-sky-400/30 text-sky-200 text-[13px] font-semibold">
                    <span>Đà Nẵng</span>
                  </div>
                )}

                {/* Center Card Information Box - Only rendered when center to prevent covered-text violations */}
                {isCenter && (
                  <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 z-10 text-white flex flex-col justify-end">
                    <div className="flex items-center gap-1.5 text-[13px] text-sky-300 mb-1.5 font-medium">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.location}</span>
                    </div>

                    <h3 className="text-base sm:text-xl md:text-2xl font-black text-white leading-snug mb-2 sm:mb-2.5 group-hover:text-sky-200 transition-colors line-clamp-1 sm:line-clamp-2 text-balance">
                      {language === 'en' ? item.nameEn : item.name}
                    </h3>

                    <div className="flex items-center justify-between pt-1">
                      <div>
                        <span className="text-[13px] text-white/80 block font-medium">
                          {language === 'en' ? 'Starting From' : 'Chi phí từ'}
                        </span>
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="text-lg sm:text-2xl font-black text-amber-300 tabular-nums">
                            {item.price}
                          </span>
                          {item.originalPrice && (
                            <span className="text-xs text-white/60 line-through tabular-nums">
                              {item.originalPrice}
                            </span>
                          )}
                        </div>
                      </div>

                      <Link
                        to={item.link}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-600 text-white text-[13px] sm:text-sm font-bold active:scale-95 transition-colors cursor-pointer"
                      >
                        <span>{language === 'en' ? 'Explore Now' : 'Khám phá ngay'}</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Indicator Dots Below Stage with 32px Target */}
        <div className="flex items-center justify-center gap-1 mt-6 select-none">
          {allExperiences.map((_, idx) => {
            const total = allExperiences.length;
            const activeDotIndex =
              total > 0 ? ((Math.round(carouselPhase) % total) + total) % total : 0;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  snapTargetRef.current =
                    phaseRef.current + getOffset(idx, phaseRef.current, total);
                  setCarouselPhase((p) => p + 1e-6);
                }}
                aria-label={`Chuyển đến hoạt động ${idx + 1}`}
                className="w-8 h-8 flex items-center justify-center cursor-pointer p-1"
              >
                <span
                  className={`h-2 transition-[width,background-color] duration-300 rounded-full ${
                    idx === activeDotIndex
                      ? 'w-8 bg-[#0284C7]'
                      : 'w-2 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </section>
      )}

      {/* 4. Ghé Thăm Nhiều Nhất (Most Visited) */}
      {topVisitedList.length > 0 && (
      <ExploreCarouselDeck
        title={language === 'en' ? 'Most Visited Tours' : 'Hoạt Động Ghé Thăm Nhiều Nhất'}
        viewAllLink="/search"
        items={topVisitedList}
        renderItem={(item) => (
          <Link
            to={item.link || buildSearchUrl({ category: item.searchFilter })}
            className="group flex-1 flex flex-col bg-slate-50 hover:bg-slate-100 rounded-2xl overflow-hidden transition-colors justify-between"
          >
            <div className="relative aspect-[16/11] overflow-hidden bg-slate-100">
              <img
                src={item.imageUrl}
                alt={item.name}
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_CARD_IMAGE;
                }}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
              />
              {item.flashSalePercent > 0 && (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600/95 text-white text-[11px] font-extrabold shadow-xs">
                  <Zap className="w-3 h-3 fill-amber-300 text-amber-300" />
                  -{item.flashSalePercent}%
                </span>
              )}
            </div>
            <div className="p-3.5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-[13px] sm:text-sm text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-2 leading-snug text-balance">
                  {language === 'en' ? item.nameEn : item.name}
                </h3>
                <p className="text-[13px] text-slate-500 mt-1 line-clamp-1">
                  {item.location}{(item.visitorsText || item.visitorsTextEn) && (<> • <span className="text-emerald-700 font-semibold">{language === 'en' ? item.visitorsTextEn : item.visitorsText}</span></>)}
                </p>
                {(item.voucherLabelVi || item.voucherLabelEn) && (
                  <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                    <Tag className="w-3 h-3 text-amber-600 shrink-0" />
                    <span className="truncate">{language === 'en' ? item.voucherLabelEn : item.voucherLabelVi}</span>
                  </span>
                )}
              </div>
              <div className="mt-auto pt-3 flex items-center justify-between gap-2">
                {item.reviewCount > 0 && item.rating > 0 ? (
                  <div className="flex items-center gap-1 text-[13px] font-bold text-slate-800">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>{item.rating.toFixed(1)}</span>
                    <span className="text-slate-500 font-normal">({item.reviewCount})</span>
                  </div>
                ) : (
                  <span className="text-[12px] text-slate-400">{language === 'en' ? 'New' : 'Mới'}</span>
                )}
                <div className="text-right">
                  {item.originalPrice && (
                    <span className="block text-[11px] text-slate-500 line-through tabular-nums leading-none">
                      {item.originalPrice}
                    </span>
                  )}
                  <span className="text-[13px] font-bold text-[#991b1b] tabular-nums">{item.price}</span>
                </div>
              </div>
            </div>
          </Link>
        )}
      />
      )}

      {/* 5. Đề Xuất Theo Điều Kiện Sóng Biển (Weather & Marine Recommended) */}
      {weatherRecommendedList.length > 0 && (
      <ExploreCarouselDeck
        title={
          marineSafety
            ? language === 'en'
              ? `Picks for ${marineSafety.statusLabelEn}`
              : `Gợi Ý Theo Thời Tiết (${marineSafety.statusLabel})`
            : language === 'en'
              ? 'Featured Picks'
              : 'Gợi Ý Nổi Bật'
        }
        viewAllLink="/search"
        items={weatherRecommendedList}
        renderItem={(item) => (
          <Link
            to={item.link || buildSearchUrl({ category: item.searchFilter })}
            className="group flex-1 flex flex-col bg-slate-50 hover:bg-slate-100 rounded-2xl overflow-hidden transition-colors justify-between"
          >
            <div className="relative aspect-[16/11] overflow-hidden bg-slate-100">
              <img
                src={item.imageUrl}
                alt={item.name}
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_CARD_IMAGE;
                }}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
              />
              {item.flashSalePercent > 0 && (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600/95 text-white text-[11px] font-extrabold shadow-xs">
                  <Zap className="w-3 h-3 fill-amber-300 text-amber-300" />
                  -{item.flashSalePercent}%
                </span>
              )}
            </div>
            <div className="p-3.5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-[13px] sm:text-sm text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-2 leading-snug text-balance">
                  {language === 'en' ? item.nameEn : item.name}
                </h3>
                <p className="text-[13px] text-slate-500 mt-1 line-clamp-1">
                  {item.location}
                </p>
                {(item.voucherLabelVi || item.voucherLabelEn) && (
                  <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                    <Tag className="w-3 h-3 text-amber-600 shrink-0" />
                    <span className="truncate">{language === 'en' ? item.voucherLabelEn : item.voucherLabelVi}</span>
                  </span>
                )}
              </div>
              <div className="mt-auto pt-3 flex items-center justify-between gap-2">
                {item.reviewCount > 0 && item.rating > 0 ? (
                  <div className="flex items-center gap-1 text-[13px] font-bold text-slate-800">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>{item.rating.toFixed(1)}</span>
                    <span className="text-slate-500 font-normal">({item.reviewCount})</span>
                  </div>
                ) : (
                  <span className="text-[12px] text-slate-400">{language === 'en' ? 'New' : 'Mới'}</span>
                )}
                <div className="text-right">
                  {item.originalPrice && (
                    <span className="block text-[11px] text-slate-500 line-through tabular-nums leading-none">
                      {item.originalPrice}
                    </span>
                  )}
                  <span className="text-[13px] font-bold text-[#991b1b] tabular-nums">{item.price}</span>
                </div>
              </div>
            </div>
          </Link>
        )}
      />
      )}
    </main>
  );
}

export default Explore;
