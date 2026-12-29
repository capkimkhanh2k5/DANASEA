import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLanguageStore } from "../../../store/useLanguageStore";
import { useAuthStore } from "../../../store/useAuthStore";

import type { ActivityCardData, FlashSaleExperience } from "../../../data/customerHomeData";

// Customer Home Subcomponents
import { FlashSaleSection } from "../../../components/customer/FlashSaleSection";
import { CategoryExperienceCarousel } from "../../../components/customer/CategoryExperienceCarousel";
import { RecentlyViewedStrip } from "../../../components/customer/RecentlyViewedStrip";
import { DanaseaAppShowcase } from "../../../components/customer/DanaseaAppShowcase";
import { GuestGalleryMarquee } from "../../../components/customer/GuestGalleryMarquee";
import { CoastalVideoSpotlights } from "../../../components/customer/CoastalVideoSpotlights";
import { CinematicSceneBackdrop } from "../../../components/customer/CinematicSceneBackdrop";
import { flashSaleService } from "../../../services/flashSaleService";
import type { ActiveFlashSaleItem } from "../../../services/flashSaleService";

import { Search, ArrowRight, Check, CheckCircle2, ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { serviceCatalogService } from "../../../services/serviceCatalogService";
import type { ServiceSummaryDto } from "../../../types/service";
import { getFlashSaleQuantityLimit, resolveServicePromotion } from "../../../utils/servicePromotion";
import { getCardThumbnailUrl, FALLBACK_CARD_IMAGE } from "../../../utils/imageOptimizer";
import { SEOHead } from "../../../components/common/SEOHead";
import { getServiceDurationMinutes, formatServiceDuration } from "../../../data/serviceDurations";
import { isFlashSaleActive } from "../../../utils/flashSaleCountdown";
import { buildSearchUrl, getDefaultSearchDateIso, isSearchTimeSlotPast, SEARCH_TIME_OPTIONS } from "../../../utils/searchQuery";

export function Home() {
  const { language, t } = useLanguageStore();
  const customerId = useAuthStore((state) => state.user?.id);
  const navigate = useNavigate();

  // Search Capsule State
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(() => getDefaultSearchDateIso());
  const [calendarViewDate, setCalendarViewDate] = useState<Date>(() => new Date());
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [guests, setGuests] = useState<number>(2);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [mobileSearchTab, setMobileSearchTab] = useState<'region' | 'date' | 'time' | 'guests'>('region');
  const searchRef = useRef<HTMLDivElement>(null);

  // Lock body scroll when mobile search modal is active
  useEffect(() => {
    if (isMobileSearchOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileSearchOpen]);

  // Live Services & Active Flash Sales loaded from Backend (Zero Mock Data)
  const [liveServices, setLiveServices] = useState<ServiceSummaryDto[]>([]);
  const [liveServicesTotal, setLiveServicesTotal] = useState<number>(0);
  const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);
  const [activeFlashSales, setActiveFlashSales] = useState<ActiveFlashSaleItem[]>([]);
  const isMountedRef = useRef(true);
  const requestEpochRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refreshActiveFlashSales = useCallback(async () => {
    const epoch = ++requestEpochRef.current;
    setCatalogLoadError(null);
    const [flashRes, servicesRes] = await Promise.allSettled([
      flashSaleService.getActiveFlashSales(),
      serviceCatalogService.getServices({ size: 100 }),
    ]);
    if (!isMountedRef.current || epoch !== requestEpochRef.current || customerId !== useAuthStore.getState().user?.id) {
      return;
    }
    if (flashRes.status === 'fulfilled') {
      setActiveFlashSales(flashRes.value.filter((offer) => getFlashSaleQuantityLimit(offer) > 0));
    } else {
      setActiveFlashSales([]);
    }
    if (servicesRes.status === 'fulfilled') {
      const content = servicesRes.value.content || [];
      setLiveServices(content);
      setLiveServicesTotal(servicesRes.value.totalElements ?? servicesRes.value.total ?? content.length);
    } else {
      setCatalogLoadError(
        language === 'en'
          ? 'Could not load marine experiences. Please try again.'
          : 'Không thể tải danh sách trải nghiệm biển. Vui lòng thử lại.'
      );
    }
  }, [language, customerId]);

  useEffect(() => {
    void refreshActiveFlashSales();
  }, [refreshActiveFlashSales]);

  // Curated Featured Activities exclusively from Live Backend Catalog (Zero Mock Data)
  const featuredActivities: ActivityCardData[] = useMemo(() => {
    return liveServices.slice(0, 8).map((s) => {
      const durationMin = getServiceDurationMinutes(s.duration);
      const matchedFs = activeFlashSales.find(
        (fs) => String(fs.serviceId) === String(s.id)
      );
      const activeServiceFlashSales = (s.flashSales ?? []).filter((fs) =>
        isFlashSaleActive(fs.endsAt),
      );
      const activeMatchedFs =
        matchedFs && isFlashSaleActive(matchedFs.endTime) ? matchedFs : undefined;
      const flashSalesToResolve =
        activeServiceFlashSales.length > 0
          ? activeServiceFlashSales
          : activeMatchedFs
          ? [{
              flashSaleId: activeMatchedFs.flashSaleId || activeMatchedFs.id,
              serviceId: String(s.id),
              serviceOptionId: '',
              serviceName: s.name,
              originalPrice: activeMatchedFs.originalPrice,
              salePrice: activeMatchedFs.salePrice,
              actualDiscountAmount: activeMatchedFs.originalPrice - activeMatchedFs.salePrice,
              actualDiscountPercent: activeMatchedFs.discountPercentage,
              startsAt: activeMatchedFs.startTime,
              endsAt: activeMatchedFs.endTime,
              remainingQuota: activeMatchedFs.remainingQuota,
              maxPerUser: activeMatchedFs.maxPerUser ?? null,
              userUsed: activeMatchedFs.userUsed ?? null,
              userRemaining: activeMatchedFs.userRemaining ?? null,
              availability: 'AVAILABLE' as const,
              currency: 'VND',
            }]
          : undefined;

      const promo = resolveServicePromotion({
        price: Number(s.price) || 0,
        flashSales: flashSalesToResolve,
        vendorPromotions: s.vendorPromotions,
      });
      const realCategory =
        'categoryName' in s && typeof s.categoryName === 'string' && s.categoryName.trim()
          ? s.categoryName.trim()
          : '';
      return {
        id: s.id,
        slug: s.slug,
        title: s.name,
        titleEn: s.nameEn || s.name,
        category: realCategory,
        categoryEn: realCategory,
        location: s.address || (language === 'en' ? 'Da Nang' : 'Đà Nẵng'),
        duration: durationMin !== null ? formatServiceDuration(durationMin, false) : '',
        durationEn: durationMin !== null ? formatServiceDuration(durationMin, true) : '',
        price: promo.effectivePrice,
        originalPrice: promo.strikethroughPrice,
        flashSalePercent: promo.flashSalePercent || undefined,
        flashSaleEndTime: promo.flashSale?.endsAt ?? null,
        vendorVoucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
        vendorVoucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
        estimatedAfterVoucherPrice: promo.bestVendorVoucher?.estimatedAfterVoucherPrice ?? null,
        rating: Number(s.averageRating) || 0,
        reviewCount: s.reviewCount || 0,
        imageUrl: getCardThumbnailUrl(s.primaryImageUrl || FALLBACK_CARD_IMAGE),
        videoUrl: s.videoUrl || undefined,
      };
    });
  }, [liveServices, activeFlashSales, language]);

  const flashSaleList: FlashSaleExperience[] = useMemo(() => {
    const fallbackCity = language === 'en' ? 'Da Nang' : 'Đà Nẵng';
    return activeFlashSales.map((fs) => {
      const matchedSvc = liveServices.find((s) => s.id === fs.serviceId);
      const rating = matchedSvc ? Number(matchedSvc.averageRating) || 0 : 0;
      const reviewCount = matchedSvc ? (matchedSvc.reviewCount ?? 0) : 0;
      const durationMin = matchedSvc ? getServiceDurationMinutes(matchedSvc.duration) : null;
      const location = matchedSvc?.address || fs.location || fallbackCity;

      const matchedCategory =
        matchedSvc && 'categoryName' in matchedSvc && typeof matchedSvc.categoryName === 'string' && matchedSvc.categoryName.trim()
          ? matchedSvc.categoryName.trim()
          : '';

      const resolvedTitle = fs.serviceName || matchedSvc?.name || '';

      return {
        id: fs.serviceId || fs.id,
        title: resolvedTitle,
        titleEn: matchedSvc?.nameEn || resolvedTitle,
        category: matchedCategory,
        categoryEn: matchedCategory,
        location,
        locationEn: location,
        duration: durationMin !== null ? formatServiceDuration(durationMin, false) : '',
        durationEn: durationMin !== null ? formatServiceDuration(durationMin, true) : '',
        originalPrice: fs.originalPrice,
        salePrice: fs.salePrice,
        discountPercent: fs.discountPercentage,
        rating,
        reviewCount,
        slotsLeft: Math.max(0, fs.stockAllocated - fs.stockSold),
        totalSlots: fs.stockAllocated ?? 0,
        imageUrl: getCardThumbnailUrl(fs.imageUrl || matchedSvc?.primaryImageUrl || FALLBACK_CARD_IMAGE),
        videoUrl: matchedSvc?.videoUrl || undefined,
        endTime: fs.endTime,
      };
    });
  }, [activeFlashSales, liveServices, language]);

  // Click outside and Escape key to close search dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setActiveDropdown(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setActiveDropdown(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const toggleDropdown = (dropdown: string) => {
    setActiveDropdown(activeDropdown === dropdown ? null : dropdown);
  };

  const handleRegionChange = (region: string) => {
    if (selectedRegions.includes(region)) {
      setSelectedRegions(selectedRegions.filter(r => r !== region));
    } else {
      setSelectedRegions([...selectedRegions, region]);
    }
  };

  const handleSearchExecute = () => {
    setIsMobileSearchOpen(false);
    navigate(
      buildSearchUrl({
        location: selectedRegions,
        date: selectedDate,
        time: selectedTime,
        guests,
      }),
    );
  };

  const BEACH_OPTIONS = [
    {
      name: 'Mỹ Khê',
      nameEn: 'My Khe',
      tag: 'Trung tâm • Thể thao',
      tagEn: 'Central • Watersports',
      desc: 'Lướt ván SUP, dù lượn, cano sôi động',
      descEn: 'SUP paddleboard, parasailing, speedboats',
      img: '/images/scenes/mykhe-danang-1.webp',
    },
    {
      name: 'Sơn Trà',
      nameEn: 'Son Tra',
      tag: 'Bán đảo • San hô',
      tagEn: 'Peninsula • Coral reef',
      desc: 'Lặn ngắm rạn san hô hoang sơ pha lê',
      descEn: 'Crystal waters, vibrant coral reefs',
      img: '/images/scenes/coral-dive.webp',
    },
    {
      name: 'Bãi Rạng',
      nameEn: 'Bai Rang',
      tag: 'Lặng sóng • Kayak',
      tagEn: 'Calm cove • Kayak',
      desc: 'Vịnh đá ngầm, nước biển trong vắt',
      descEn: 'Rocky lagoons, tranquil sea breeze',
      img: '/images/scenes/danny-rienecker-19Dam2dFVC8-unsplash.webp',
    },
    {
      name: 'Non Nước',
      nameEn: 'Non Nuoc',
      tag: 'Gia đình • Hoàng hôn',
      tagEn: 'Family • Sunset camping',
      desc: 'Bãi cát thoai thoải, cắm trại chiều tà',
      descEn: 'Soft white sand, sunset beach camp',
      img: '/images/scenes/austin-neill-uHD0uyp79Dg-unsplash.webp',
    },
  ];

  const calendarYear = calendarViewDate.getFullYear();
  const calendarMonth = calendarViewDate.getMonth();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const firstDayOfWeek = (new Date(calendarYear, calendarMonth, 1).getDay() + 6) % 7; // Monday is 0

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCalendarViewDate(new Date(calendarYear, calendarMonth - 1, 1));
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCalendarViewDate(new Date(calendarYear, calendarMonth + 1, 1));
  };

  const handleSelectDay = (day: number) => {
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const dateStr = `${calendarYear}-${pad(calendarMonth + 1)}-${pad(day)}`;
    setSelectedDate(dateStr);
    if (selectedTime && isSearchTimeSlotPast(dateStr, selectedTime)) {
      setSelectedTime('');
    }
    setActiveDropdown(null);
  };

  const isPastDay = (day: number) => {
    const d = new Date(calendarYear, calendarMonth, day);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return d < today;
  };

  const isSelectedDay = (day: number) => {
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const dateStr = `${calendarYear}-${pad(calendarMonth + 1)}-${pad(day)}`;
    return selectedDate === dateStr;
  };

  const isTodayDay = (day: number) => {
    const today = new Date();
    return today.getFullYear() === calendarYear && today.getMonth() === calendarMonth && today.getDate() === day;
  };


  return (
    <main className="w-full text-slate-900 min-h-screen relative overflow-x-clip bg-transparent">
      <SEOHead
        title={language === 'en' ? 'Top Marine Tours & Ocean Experiences in Da Nang' : 'Đặt Tour & Trải Nghiệm Biển Đà Nẵng Hàng Đầu'}
        description={
          language === 'en'
            ? 'Book ocean adventures, scuba diving, SUP paddleboarding, and coastal boat tours in Da Nang with DANASEA. Instant booking, transparent pricing, verified operators.'
            : 'Khám phá và đặt vé các hoạt động thể thao biển, lặn ngắm san hô Sơn Trà, chèo SUP Mỹ Khê, cano dù bay tại Đà Nẵng cùng DANASEA. An toàn, uy tín và giá tốt nhất.'
        }
        canonicalUrl="/"
        ogType="website"
      />
      {/* =========================================================================
          FULL-PAGE DYNAMIC CINEMATIC SCENE BACKDROP
         ========================================================================= */}
      <CinematicSceneBackdrop />

      {/* =========================================================================
          BACKDROP SCRIM OVERLAY (AIRBNB / BOOKING OTA GOLD STANDARD)
          Dims & softens the background when search dropdown is active to focus attention
         ========================================================================= */}
      {activeDropdown !== null && (
        <div
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] z-30 transition-opacity duration-200"
          onClick={() => setActiveDropdown(null)}
          aria-hidden="true"
        />
      )}

      {/* =========================================================================
          HERO: BÃI BIỂN TOÀN MÀN HÌNH & THANH TÌM KIẾM TINH GỌN
         ========================================================================= */}
      <section
        id="scene-hero"
        data-scene="hero"
        className={`relative ${activeDropdown !== null ? 'z-40' : 'z-20'} w-full min-h-[480px] sm:min-h-[540px] flex flex-col justify-center items-center pt-28 sm:pt-32 pb-16 sm:pb-20 overflow-visible`}
      >
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 text-center flex flex-col items-center overflow-visible">
          {/* Large Headline */}
          <h1 className="animate-hero-2 text-3xl sm:text-5xl lg:text-6xl font-extrabold text-white tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] drop-shadow-[0_8px_24px_rgba(0,0,0,0.7)] mb-2.5">
            {language === 'en' ? 'Ocean Tours & Watersports Da Nang' : 'Tour Biển & Thể Thao Nước Đà Nẵng'}
          </h1>

          {/* Subtitle */}
          <p className="animate-hero-3 text-base sm:text-lg text-slate-100 max-w-2xl mb-6 drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.95)] drop-shadow-[0_4px_12px_rgba(0,0,0,0.6)] font-medium leading-relaxed">
            {language === 'en'
              ? 'Direct booking for sunrise SUP, Son Tra coral scuba diving, Yamaha jetskis, and sunset catamarans.'
              : 'Đặt chỗ trực tuyến chèo SUP bình minh Mỹ Khê, lặn ngắm san hô Sơn Trà, mô tô nước Jetski và du thuyền hoàng hôn.'}
          </p>

          {/* =========================================================================
              SEARCH EXPERIENCE (PRO-GRADE FE & DESIGNER CALIBER)
              - Desktop (sm+): Precision architectural capsule, 8pt spacing, solid brand blue
              - Mobile (<sm): Compact 56px trigger pill + Dedicated ergonomic bottom sheet
              - Quick Discovery: Subtle frosted trending tags
             ========================================================================= */}

          {/* DESKTOP SEARCH CONTAINER - CAPSULE PILL DESIGN (md:block) */}
          <div
            ref={searchRef}
            data-ui="search-deck"
            className="hidden md:block animate-hero-4 w-full max-w-4xl bg-white rounded-2xl p-2 pl-3 sm:pl-4 pr-2 sm:pr-2.5 shadow-2xl border border-slate-200/90 transition-colors relative z-30"
          >
            <div className="flex items-center relative">
              {/* 1. Destination / Điểm đến */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => toggleDropdown('region')}
                  aria-expanded={activeDropdown === 'region'}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-colors text-left cursor-pointer ${
                    activeDropdown === 'region'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {t.hero.search.destination}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5">
                    {selectedRegions.length > 0
                      ? selectedRegions.join(', ')
                      : t.hero.search.destinationEmpty}
                  </span>
                </button>

                {/* Popover: Rich Bay Cards (2x2 Grid) */}
                {activeDropdown === 'region' && (
                  <div className="animate-popover-in absolute top-full left-0 mt-3 w-[440px] p-3.5 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-800">
                        {language === 'en' ? 'Explore Coastal Bays' : 'Khám phá các vịnh biển'}
                      </span>
                      <span className="text-[11px] text-slate-400 font-medium">
                        {selectedRegions.length} {language === 'en' ? 'selected' : 'đã chọn'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {BEACH_OPTIONS.map((bay) => {
                        const isSelected = selectedRegions.includes(bay.name);
                        return (
                          <div
                            key={bay.name}
                            onClick={() => handleRegionChange(bay.name)}
                            className={`flex items-center gap-2.5 p-2 rounded-xl cursor-pointer transition-all border ${
                              isSelected
                                ? 'bg-sky-50/80 border-sky-300 ring-1 ring-sky-500/20 '
                                : 'bg-white border-slate-100 hover:bg-slate-50 hover:border-slate-200'
                            }`}
                          >
                            <img
                              src={bay.img}
                              alt={bay.name}
                              className="w-11 h-11 rounded-lg object-cover shrink-0 "
                            />
                            <div className="flex-1 min-w-0">
                              <span className="text-xs font-bold text-slate-900 truncate block">
                                {language === 'en' ? bay.nameEn : bay.name}
                              </span>
                              <p className="text-[10px] text-sky-700 font-medium truncate mt-0.5">
                                {language === 'en' ? bay.tagEn : bay.tag}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">
                                {language === 'en' ? bay.descEn : bay.desc}
                              </p>
                            </div>
                            <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-sky-600 border-sky-600 text-white'
                                : 'border-slate-300 bg-white'
                            }`}>
                              {isSelected && <Check className="w-3 h-3 text-white shrink-0" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Inset Divider */}
              <div className="h-8 w-px bg-slate-200 shrink-0 mx-0.5" />

              {/* 2. Date / Ngày trải nghiệm */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => toggleDropdown('date')}
                  aria-expanded={activeDropdown === 'date'}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-colors text-left cursor-pointer ${
                    activeDropdown === 'date'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {t.hero.search.date}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5 tabular-nums">
                    {selectedDate || t.hero.search.dateEmpty}
                  </span>
                </button>

                {/* Popover: Interactive Calendar */}
                {activeDropdown === 'date' && (
                  <div className="animate-popover-in absolute top-full left-1/2 -translate-x-1/2 mt-3 w-80 p-4 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                      <button
                        type="button"
                        onClick={handlePrevMonth}
                        className="p-1 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer text-slate-600"
                        aria-label="Previous month"
                      >
                        <ChevronLeft className="w-4 h-4 text-slate-600 shrink-0" />
                      </button>
                      <span className="text-xs font-bold text-slate-800">
                        {language === 'en'
                          ? calendarViewDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
                          : `Tháng ${calendarMonth + 1}, ${calendarYear}`}
                      </span>
                      <button
                        type="button"
                        onClick={handleNextMonth}
                        className="p-1 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer text-slate-600"
                        aria-label="Next month"
                      >
                        <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 text-center mb-1">
                      {(language === 'en' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']).map((day) => (
                        <span key={day} className="text-[10px] font-bold text-slate-400 uppercase py-1">
                          {day}
                        </span>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                        <div key={`empty-${i}`} className="h-8" />
                      ))}
                      {Array.from({ length: daysInMonth }).map((_, i) => {
                        const day = i + 1;
                        const isPast = isPastDay(day);
                        const isSelected = isSelectedDay(day);
                        const isToday = isTodayDay(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            disabled={isPast}
                            onClick={() => handleSelectDay(day)}
                            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center transition-all ${
                              isSelected
                                ? 'bg-sky-600 text-white '
                                : isToday
                                ? 'border border-sky-600 text-sky-600 hover:bg-sky-50'
                                : isPast
                                ? 'text-slate-300 cursor-not-allowed'
                                : 'text-slate-700 hover:bg-slate-100 cursor-pointer'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>

                    {selectedDate && (
                      <div className="pt-2.5 mt-2.5 border-t border-slate-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDate('');
                            setActiveDropdown(null);
                          }}
                          className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer px-2 py-1"
                        >
                          {language === 'en' ? 'Clear date (Any date)' : 'Xóa ngày (Bất kỳ ngày nào)'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Inset Divider */}
              <div className="h-8 w-px bg-slate-200 shrink-0 mx-0.5" />

              {/* 3. Time Window / Khung giờ */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => toggleDropdown('time')}
                  aria-expanded={activeDropdown === 'time'}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-colors text-left cursor-pointer ${
                    activeDropdown === 'time'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {t.hero.search.time}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5 tabular-nums">
                    {selectedTime || t.hero.search.timeEmpty}
                  </span>
                </button>

                {/* Popover: Functional Time Slots */}
                {activeDropdown === 'time' && (
                  <div className="animate-popover-in absolute top-full left-1/2 -translate-x-1/2 mt-3 w-56 p-3 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <p className="text-xs font-bold text-slate-800 mb-2 pb-1.5 border-b border-slate-100">
                      {language === 'en' ? 'Select Time' : 'Chọn khung giờ'}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTime('');
                          setActiveDropdown(null);
                        }}
                        className={`col-span-2 flex items-center justify-center py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                          selectedTime === ''
                            ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300'
                            : 'text-slate-700 hover:bg-slate-50 border border-slate-100'
                        }`}
                      >
                        <span>{t.hero.search.timeEmpty}</span>
                      </button>
                      {SEARCH_TIME_OPTIONS.map((slot) => {
                        const isSelected = selectedTime === slot.val;
                        const isPast = isSearchTimeSlotPast(selectedDate, slot.val);
                        return (
                          <button
                            key={slot.val}
                            type="button"
                            disabled={isPast}
                            aria-disabled={isPast}
                            aria-label={isPast ? `${slot.label} - ${language === 'en' ? 'Time slot has passed' : 'Khung giờ đã qua'}` : undefined}
                            onClick={() => {
                              if (isPast) return;
                              setSelectedTime(slot.val);
                              setActiveDropdown(null);
                            }}
                            className={`flex items-center justify-center py-2 px-3 rounded-xl text-xs font-semibold transition-colors ${
                              isPast
                                ? 'bg-slate-50 text-slate-400 border border-slate-100 opacity-50 cursor-not-allowed line-through'
                                : isSelected
                                  ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300 cursor-pointer'
                                  : 'text-slate-700 hover:bg-slate-50 border border-slate-100 cursor-pointer'
                            }`}
                          >
                            <span className="tabular-nums font-semibold">{slot.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Inset Divider */}
              <div className="h-8 w-px bg-slate-200 shrink-0 mx-0.5" />

              {/* 4. Guests / Số khách */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => toggleDropdown('guests')}
                  aria-expanded={activeDropdown === 'guests'}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-colors text-left cursor-pointer ${
                    activeDropdown === 'guests'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {t.hero.search.guests}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5">
                    {guests}{' '}
                    {language === 'en' ? (guests === 1 ? 'guest' : 'guests') : 'khách'}
                  </span>
                </button>

                {/* Popover: Guests Stepper */}
                {activeDropdown === 'guests' && (
                  <div className="animate-popover-in absolute top-full right-0 mt-3 w-64 p-3 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <div className="pb-2 mb-3 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-800 block">
                        {language === 'en' ? 'Number of Guests' : 'Số lượng khách'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between mb-3 py-1">
                      <span className="text-xs font-bold text-slate-800">
                        {language === 'en' ? 'Guests' : 'Số khách'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setGuests((g) => Math.max(1, g - 1))}
                          disabled={guests <= 1}
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                            guests <= 1
                              ? 'border-slate-200 text-slate-300 cursor-not-allowed'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer'
                          }`}
                        >
                          -
                        </button>
                        <span className="text-xs font-bold text-slate-800 w-5 text-center tabular-nums">
                          {guests}
                        </span>
                        <button
                          type="button"
                          onClick={() => setGuests((g) => Math.min(20, g + 1))}
                          disabled={guests >= 20}
                          className={`w-7 h-7 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer ${
                            guests >= 20 ? 'border-slate-200 text-slate-300 cursor-not-allowed' : ''
                          }`}
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setActiveDropdown(null)}
                        className="px-3 py-1 rounded-lg bg-sky-700 text-white text-xs font-bold hover:bg-sky-800 transition-colors cursor-pointer"
                      >
                        {language === 'en' ? 'Done' : 'Xong'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Search CTA: Action Button */}
              <div className="pr-0.5 flex justify-end shrink-0 pl-2">
                <button
                  type="button"
                  onClick={handleSearchExecute}
                  aria-label="Search"
                  className="h-12 px-6 rounded-xl bg-sky-700 hover:bg-sky-600 active:bg-sky-800 text-white flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer font-bold text-sm tracking-wide"
                >
                  <Search className="w-4 h-4 shrink-0" />
                  <span>{language === 'en' ? 'Search' : 'Tìm kiếm'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* MOBILE SEARCH TRIGGER BAR (block md:hidden) */}
          <div data-ui="search-mobile-bar" className="block md:hidden animate-hero-4 w-full max-w-md mx-auto relative z-30">
            <button
              type="button"
              onClick={() => setIsMobileSearchOpen(true)}
              className="w-full h-14 bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/90 px-3.5 flex items-center justify-between gap-3 text-left transition-transform active:scale-[0.98] cursor-pointer shadow-lg"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Search className="w-5 h-5 shrink-0" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {language === 'en' ? 'Where on Da Nang Coast?' : 'Khám phá biển Đà Nẵng ở đâu?'}
                  </div>
                  <div className="text-[11px] text-slate-600 truncate flex items-center gap-1.5 mt-0.5">
                    <span className="font-semibold text-slate-800">
                      {selectedRegions.join(', ') || t.hero.search.destinationEmpty}
                    </span>
                    <span>•</span>
                    <span>
                      {selectedDate
                        ? selectedDate.split('-').reverse().slice(0, 2).join('/')
                        : t.hero.search.dateEmpty}
                    </span>
                    {selectedTime && (
                      <>
                        <span>•</span>
                        <span>{selectedTime}</span>
                      </>
                    )}
                    <span>•</span>
                    <span>{guests} {language === 'en' ? (guests === 1 ? 'guest' : 'guests') : 'khách'}</span>
                  </div>
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 bg-slate-100">
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
              </div>
            </button>
          </div>

          {/* MOBILE SEARCH SHEET MODAL */}
          {isMobileSearchOpen && (
            <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex flex-col justify-end md:hidden animate-in fade-in duration-200">
              <div
                className="w-full max-h-[90vh] bg-white rounded-t-3xl  flex flex-col overflow-hidden animate-in slide-in-from-bottom duration-300"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Sheet Header */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm bg-sky-600"></span>
                    <span className="text-sm font-bold text-slate-900">
                      {language === 'en' ? 'Search Marine Activities' : 'Tìm kiếm hoạt động biển'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMobileSearchOpen(false)}
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    <X className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                {/* Horizontal Tab Switcher */}
                <div className="grid grid-cols-4 border-b border-slate-100 bg-slate-50/80 p-1 gap-1 text-center">
                  <button
                    type="button"
                    onClick={() => setMobileSearchTab('region')}
                    className={`py-2 rounded-xl text-xs font-bold transition-all ${
                      mobileSearchTab === 'region'
                        ? 'bg-white text-sky-700 '
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.hero.search.destination}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSearchTab('date')}
                    className={`py-2 rounded-xl text-xs font-bold transition-all ${
                      mobileSearchTab === 'date'
                        ? 'bg-white text-sky-700 '
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {language === 'en' ? 'Date' : 'Ngày'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSearchTab('time')}
                    className={`py-2 rounded-xl text-xs font-bold transition-all ${
                      mobileSearchTab === 'time'
                        ? 'bg-white text-sky-700 '
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.hero.search.time}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSearchTab('guests')}
                    className={`py-2 rounded-xl text-xs font-bold transition-all ${
                      mobileSearchTab === 'guests'
                        ? 'bg-white text-sky-700 '
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.hero.search.guests}
                  </button>
                </div>

                {/* Tab Content Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {mobileSearchTab === 'region' && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-500 px-1">
                        {language === 'en' ? 'Select Da Nang Coastal Bays' : 'Chọn một hoặc nhiều vịnh biển:'}
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        {BEACH_OPTIONS.map((bay) => {
                          const isSelected = selectedRegions.includes(bay.name);
                          return (
                            <div
                              key={bay.name}
                              onClick={() => handleRegionChange(bay.name)}
                              className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-50/90 border-sky-300 ring-1 ring-sky-500/20'
                                  : 'bg-white border-slate-100 hover:bg-slate-50'
                              }`}
                            >
                              <img
                                src={bay.img}
                                alt={bay.name}
                                className="w-12 h-12 rounded-lg object-cover shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <span className="text-xs font-bold text-slate-900 block truncate">
                                  {language === 'en' ? bay.nameEn : bay.name}
                                </span>
                                <span className="text-[11px] text-sky-700 font-medium block truncate">
                                  {language === 'en' ? bay.tagEn : bay.tag}
                                </span>
                                <span className="text-[10px] text-slate-400 block truncate">
                                  {language === 'en' ? bay.descEn : bay.desc}
                                </span>
                              </div>
                              <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                isSelected ? 'bg-sky-600 border-sky-600 text-white' : 'border-slate-300 bg-white'
                              }`}>
                                {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {mobileSearchTab === 'date' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-500">{t.hero.search.date}</span>
                        {selectedDate && (
                          <button
                            type="button"
                            onClick={() => setSelectedDate('')}
                            className="font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                          >
                            {language === 'en' ? 'Clear date' : 'Xóa ngày'}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <button
                          type="button"
                          onClick={handlePrevMonth}
                          className="p-1 hover:bg-slate-100 rounded-lg text-slate-600 cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4 text-slate-600 shrink-0" />
                        </button>
                        <span className="text-xs font-bold text-slate-800">
                          {language === 'en'
                            ? calendarViewDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
                            : `Tháng ${calendarMonth + 1}, ${calendarYear}`}
                        </span>
                        <button
                          type="button"
                          onClick={handleNextMonth}
                          className="p-1 hover:bg-slate-100 rounded-lg text-slate-600 cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
                        </button>
                      </div>

                      <div className="grid grid-cols-7 gap-1 text-center mb-1">
                        {(language === 'en' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']).map((d) => (
                          <span key={d} className="text-[10px] font-bold text-slate-400 uppercase py-1">
                            {d}
                          </span>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-1">
                        {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                          <div key={`m-empty-${i}`} className="h-9" />
                        ))}
                        {Array.from({ length: daysInMonth }).map((_, i) => {
                          const day = i + 1;
                          const isPast = isPastDay(day);
                          const isSelected = isSelectedDay(day);
                          const isToday = isTodayDay(day);
                          return (
                            <button
                              key={`m-day-${day}`}
                              type="button"
                              disabled={isPast}
                              onClick={() => handleSelectDay(day)}
                              className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center transition-all ${
                                isSelected
                                  ? 'bg-sky-600 text-white '
                                  : isToday
                                  ? 'border border-sky-600 text-sky-600 hover:bg-sky-50'
                                  : isPast
                                  ? 'text-slate-300 cursor-not-allowed'
                                  : 'text-slate-700 hover:bg-slate-100 cursor-pointer'
                              }`}
                            >
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {mobileSearchTab === 'time' && (
                    <div className="space-y-1.5 p-1">
                      <div className="text-xs font-semibold text-slate-500 mb-2">
                        {language === 'en' ? 'Select Time' : 'Chọn khung giờ'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedTime('')}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                          selectedTime === ''
                            ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300'
                            : 'text-slate-700 hover:bg-slate-50 border border-slate-100'
                        }`}
                      >
                        <span className="font-semibold">{t.hero.search.timeEmpty}</span>
                        {selectedTime === '' && (
                          <CheckCircle2 className="w-4 h-4 text-sky-700 shrink-0" />
                        )}
                      </button>
                      {SEARCH_TIME_OPTIONS.map((slot) => {
                        const isSelected = selectedTime === slot.val;
                        const isPast = isSearchTimeSlotPast(selectedDate, slot.val);
                        return (
                          <button
                            key={slot.val}
                            type="button"
                            disabled={isPast}
                            aria-disabled={isPast}
                            aria-label={isPast ? `${slot.label} - ${language === 'en' ? 'Time slot has passed' : 'Khung giờ đã qua'}` : undefined}
                            onClick={() => {
                              if (isPast) return;
                              setSelectedTime(slot.val);
                            }}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                              isPast
                                ? 'bg-slate-50 text-slate-400 border border-slate-100 opacity-50 cursor-not-allowed line-through'
                                : isSelected
                                  ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300 cursor-pointer'
                                  : 'text-slate-700 hover:bg-slate-50 border border-slate-100 cursor-pointer'
                            }`}
                          >
                            <span className="tabular-nums font-semibold">{slot.label}</span>
                            {!isPast && isSelected && (
                              <CheckCircle2 className="w-4 h-4 text-sky-700 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {mobileSearchTab === 'guests' && (
                    <div className="p-2 space-y-4">
                      <div className="flex items-center justify-between py-2 border-b border-slate-100">
                        <div>
                          <span className="text-sm font-bold text-slate-800 block">
                            {language === 'en' ? 'Guests' : 'Số khách'}
                          </span>
                          <span className="text-xs text-slate-400">
                            {language === 'en' ? 'Total participants' : 'Số lượng người tham gia'}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setGuests((g) => Math.max(1, g - 1))}
                            disabled={guests <= 1}
                            className={`w-9 h-9 rounded-lg border flex items-center justify-center font-bold text-base transition-colors ${
                              guests <= 1
                                ? 'border-slate-200 text-slate-300 cursor-not-allowed'
                                : 'border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer'
                            }`}
                          >
                            -
                          </button>
                          <span className="text-sm font-bold text-slate-800 w-5 text-center tabular-nums">
                            {guests}
                          </span>
                          <button
                            type="button"
                            onClick={() => setGuests((g) => Math.min(20, g + 1))}
                            disabled={guests >= 20}
                            className={`w-9 h-9 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center font-bold text-base transition-colors cursor-pointer ${
                              guests >= 20 ? 'border-slate-200 text-slate-300 cursor-not-allowed' : ''
                            }`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Sticky Bottom Actions */}
                <div className="p-3.5 border-t border-slate-100 bg-white flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRegions([]);
                      setSelectedDate(getDefaultSearchDateIso());
                      setSelectedTime('');
                      setGuests(2);
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline px-2 cursor-pointer"
                  >
                    {language === 'en' ? 'Reset' : 'Đặt lại'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSearchExecute}
                    className="flex-1 h-12 rounded-xl bg-sky-700 hover:bg-sky-600 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Search className="w-4 h-4 shrink-0" />
                    <span>
                      {language === 'en'
                        ? `Search (${guests} ${guests === 1 ? 'guest' : 'guests'})`
                        : `Tìm kiếm (${guests} khách)`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* =========================================================================
          CONTENT CANVAS: GROUNDED SOLID LIGHT SURFACE (BG-SLATE-50 / BG-WHITE)
          - High information density, WCAG AAA text contrast (> 12:1)
          - 0 fake poetry chapters
         ========================================================================= */}
      <div className="relative z-20 bg-white border-t border-slate-200/80 pt-10 pb-20 text-slate-900">
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 lg:px-8 space-y-14 sm:space-y-16">
          
          {catalogLoadError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-rose-900">
              <span>{catalogLoadError}</span>
              <button
                type="button"
                onClick={() => void refreshActiveFlashSales()}
                className="px-3.5 h-8 rounded-lg bg-white border border-rose-200 hover:bg-rose-100 text-rose-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                {language === 'en' ? 'Retry' : 'Thử lại'}
              </button>
            </div>
          )}

          {/* 1. Flash Sale Section (Ưu đãi giờ vàng giới hạn) */}
          <FlashSaleSection experiences={flashSaleList} onExpired={refreshActiveFlashSales} />


          {/* Signature Alternating Video Spotlights with Curving Dashed Connectors */}
          <CoastalVideoSpotlights />

          {/* 2. Hoạt Động Biển Nổi Bật (Dải card hoạt động nổi bật duy nhất) */}
          <CategoryExperienceCarousel
            title={language === 'en' ? 'Featured Marine Activities' : 'Hoạt Động Biển Nổi Bật'}
            categorySlug=""
            categoryLink="/search"
            experiences={featuredActivities}
            onFlashSaleExpired={refreshActiveFlashSales}
          />

          {/* Recently Viewed Strip (from live BE /api/recently-viewed) */}
          <RecentlyViewedStrip />



          {/* 9. DANASEA Official Mobile App Showcase */}
          <DanaseaAppShowcase />

          {/* 10. Guest Gallery Marquee */}
          <GuestGalleryMarquee />

          {/* 12. 3 Bước Đặt Tour Đơn Giản */}
          <div data-ui="booking-steps" className="py-6 sm:py-8">
            <div className="text-center max-w-xl mx-auto mb-8">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 text-balance">
                {language === 'en' ? 'How to Book on DANASEA' : 'Cách đặt trải nghiệm cùng DANASEA'}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Step 1 */}
              <div className="flex flex-col items-start bg-slate-50 hover:bg-slate-100/90 border border-slate-200/80 rounded-2xl p-6 sm:p-7 transition-all duration-300 hover:-translate-y-0.5 shadow-xs">
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-xl font-black text-sky-700 tabular-nums">1</span>
                  <div className="h-px w-10 bg-sky-200" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  {language === 'en' ? 'Explore & Pick Activity' : 'Khám phá & Chọn hoạt động'}
                </h3>
                <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
                  {language === 'en'
                    ? 'Filter by preferred bay, fitness level, or consult our AI marine radar planner.'
                    : 'Tìm theo vùng biển yêu thích, lọc theo thể loại hoặc tham khảo gợi ý thời tiết từ AI.'}
                </p>
              </div>

              {/* Step 2 */}
              <div className="flex flex-col items-start bg-slate-50 hover:bg-slate-100/90 border border-slate-200/80 rounded-2xl p-6 sm:p-7 transition-all duration-300 hover:-translate-y-0.5 shadow-xs">
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-xl font-black text-sky-700 tabular-nums">2</span>
                  <div className="h-px w-10 bg-sky-200" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  {language === 'en' ? 'Select Slot & Instant Pay' : 'Đặt lịch & Giữ chỗ tức thì'}
                </h3>
                <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
                  {language === 'en'
                    ? 'Pick the best wave hour, guest count, and receive instant confirmation.'
                    : 'Chọn ngày, khung giờ sóng đẹp và số lượng khách. Xác nhận giữ chỗ an toàn qua thẻ & ví điện tử.'}
                </p>
              </div>

              {/* Step 3 */}
              <div className="flex flex-col items-start bg-slate-50 hover:bg-slate-100/90 border border-slate-200/80 rounded-2xl p-6 sm:p-7 transition-all duration-300 hover:-translate-y-0.5 shadow-xs">
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-xl font-black text-sky-700 tabular-nums">3</span>
                  <div className="h-px w-10 bg-sky-200" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  {language === 'en' ? 'Receive QR Pass & Boarding Pass' : 'Nhận vé QR & Xuất bến an toàn'}
                </h3>
                <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
                  {language === 'en'
                    ? 'Check-in on mobile at the beach harbor station and enjoy your certified marine tour.'
                    : 'Vé điện tử gửi thẳng qua ứng dụng. Quét mã check-in trực tiếp tại bến tập kết và bắt đầu hành trình.'}
                </p>
              </div>
            </div>
          </div>

          {/* 13. Final Call to Action with Ocean Backdrop */}
          <div className="relative rounded-2xl overflow-hidden shadow-xl border border-sky-900/40 my-6">
            <img
              src="/images/hero/08-cano-cao-toc-luot-vinh-da-nang.webp"
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{ background: 'linear-gradient(to right, rgba(2, 6, 23, 0.9) 0%, rgba(2, 6, 23, 0.75) 50%, rgba(2, 6, 23, 0.5) 100%)' }} /* taste-skill-ignore */
            />
            <div className="relative z-10 p-7 sm:p-10 flex flex-col sm:flex-row items-center justify-between gap-6 text-white">
              <div>
                <h3 className="text-xl sm:text-2xl font-bold mb-2 text-white drop-shadow-sm">
                  {language === 'en' ? 'Ready to Explore Da Nang Waters?' : 'Sẵn sàng trải nghiệm biển Đà Nẵng ngay hôm nay?'}
                </h3>
                <p className="text-sm sm:text-base text-slate-200 max-w-xl font-normal drop-shadow-sm leading-relaxed">
                  {liveServicesTotal > 0
                    ? language === 'en'
                      ? `Browse ${liveServicesTotal} active marine experiences from verified operators in Da Nang.`
                      : `Khám phá ${liveServicesTotal} trải nghiệm thể thao biển đang mở bán từ các đơn vị đã xác minh tại Đà Nẵng.`
                    : language === 'en'
                      ? 'Browse active marine experiences from verified operators in Da Nang.'
                      : 'Khám phá các trải nghiệm thể thao biển đang mở bán từ các đơn vị đã xác minh tại Đà Nẵng.'}
                </p>
              </div>

              <Link
                to="/search"
                className="px-6 py-3.5 rounded-xl bg-sky-700 hover:bg-sky-600 active:bg-sky-800 text-white font-semibold text-xs sm:text-sm transition-colors shrink-0 flex items-center gap-2 cursor-pointer"
              >
                <span>{language === 'en' ? 'Explore All Tours' : 'Xem toàn bộ tour'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            </div>
          </div>

        </div>
      </div>

    </main>
  );
}

export default Home;
