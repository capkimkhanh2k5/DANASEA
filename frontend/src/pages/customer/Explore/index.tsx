import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExploreCarouselDeck } from '../../../components/customer/ExploreCarouselDeck';
import {
  TOP_RATED_DESTINATIONS,
  TOP_VISITED_EXPERIENCES,
  WEATHER_RECOMMENDED_EXPERIENCES,
} from '../../../data/exploreCarouselData';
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
import { Star, ArrowRight, ChevronLeft, ChevronRight, MapPin, Clock, Zap, Tag } from 'lucide-react';
import { SEOHead } from '../../../components/common/SEOHead';
import { SmartPreviewVideo } from '../../../components/common/SmartPreviewVideo';
import { getTourUrl } from '../../../utils/seo';
import { resolveServicePromotion } from '../../../utils/servicePromotion';
import { buildSearchUrl } from '../../../utils/searchQuery';

interface HeroFeaturedSpot {
  id: string;
  targetServiceId?: string;
  name: string;
  nameEn: string;
  shortDesc: string;
  shortDescEn: string;
  rating: number;
  reviewCount: number;
  location: string;
  locationEn: string;
  category: string;
  price: string;
  imageUrl: string;
  bgImageUrl?: string;
  videoUrl?: string;
  fallbackVideoUrl?: string;
  searchFilter: string;
  link?: string;
}

interface CuratedItinerary {
  id: string;
  title: string;
  titleEn: string;
  duration: string;
  durationEn: string;
  imageUrl: string;
  highlights: string[];
  highlightsEn: string[];
  estimatedCost: string;
  targetCategory: string;
}

const HERO_FEATURED_SPOTS: HeroFeaturedSpot[] = [
  {
    id: 'hero-1',
    name: 'Lặn San Hô Tự Nhiên Hòn Sụp',
    nameEn: 'Hon Sup Pristine Coral Reef Snorkeling',
    shortDesc: 'Quần thể rạn san hô nguyên sinh quý hiếm cùng thợ lặn bản địa đạt chuẩn quốc tế.',
    shortDescEn: 'Pristine coral reefs with certified local instructors in crystal-clear morning waters.',
    rating: 5.0,
    reviewCount: 142,
    location: 'Bán đảo Sơn Trà',
    locationEn: 'Son Tra Peninsula',
    category: 'Lặn san hô',
    price: '450.000 ₫',
    imageUrl: '/images/hero/01-lan-ngam-san-ho-sontra.webp',
    videoUrl: 'https://res.cloudinary.com/xmxguqpi/video/upload/v1797920812/danasea/home/spotlights/son-tra-ocean.mp4',
    fallbackVideoUrl: '/videos/danasea_ocean_10s_720p.mp4',
    searchFilter: 'lan-ngam-san-ho',
  },
  {
    id: 'hero-2',
    name: 'Chèo Ván SUP Đón Bình Minh Mỹ Khê',
    nameEn: 'Sunrise SUP Paddleboarding at My Khe',
    shortDesc: 'Đón tia nắng sớm trên mặt biển phẳng lặng với huấn luyện viên chuyên nghiệp 1:1.',
    shortDescEn: 'Catch the golden sunrise over calm coastal waters with 1:1 instructor guidance.',
    rating: 4.9,
    reviewCount: 98,
    location: 'Bãi biển Mỹ Khê',
    locationEn: 'My Khe Beach',
    category: 'Chèo SUP',
    price: '200.000 ₫',
    imageUrl: '/images/hero/02-cheo-sup-binh-minh-my-khe.webp',
    searchFilter: 'cheo-sup-kayak',
  },
  {
    id: 'hero-3',
    name: 'Cano Cao Tốc Kéo Dù Bay Vịnh Đà Nẵng',
    nameEn: 'Tandem Parasailing Over Da Nang Bay',
    shortDesc: 'Thưởng ngoạn trọn vẹn toàn cảnh vịnh biển và bán đảo Sơn Trà từ độ cao trên không.',
    shortDescEn: 'Panoramic aerial views of the entire coastal bay and lush peninsula mountains.',
    rating: 4.9,
    reviewCount: 86,
    location: 'Vịnh Mỹ Khê',
    locationEn: 'My Khe Bay',
    category: 'Dù bay cano',
    price: '650.000 ₫',
    imageUrl: '/images/hero/03-du-bay-cano-vinh-da-nang.webp',
    videoUrl: 'https://res.cloudinary.com/xmxguqpi/video/upload/v1797920817/danasea/home/spotlights/my-khe-sunset.mp4',
    fallbackVideoUrl: '/videos/danasea_sunset_10s_720p.mp4',
    searchFilter: 'cano-du-bay',
  },
  {
    id: 'hero-4',
    name: 'Mô Tô Nước Jetski Yamaha 150HP',
    nameEn: 'Yamaha 150HP High-Speed Wave Rider',
    shortDesc: 'Chinh phục từng ngọn sóng biển với mô tô nước thế hệ mới và phao cứu hộ theo sát.',
    shortDescEn: 'Command the waves with modern high-speed jet skis and maritime safety escort.',
    rating: 4.8,
    reviewCount: 64,
    location: 'Bãi biển Non Nước',
    locationEn: 'Non Nuoc Beach',
    category: 'Mô tô nước',
    price: '550.000 ₫',
    imageUrl: '/images/hero/04-mo-to-nuoc-jetski-bien-non-nuoc.webp',
    videoUrl: 'https://res.cloudinary.com/xmxguqpi/video/upload/v1797920822/danasea/home/spotlights/bai-rang-banana-boat.mp4',
    fallbackVideoUrl: '/videos/danasea_banana_boat_10s_720p.mp4',
    searchFilter: 'mo-to-nuoc-jetski',
  },
];

const CURATED_ITINERARIES: CuratedItinerary[] = [
  {
    id: 'itin-1',
    title: 'Hải trình bình minh và lặn san hô nửa ngày',
    titleEn: 'Half-day Sunrise SUP & Coral Reef Tour',
    duration: '05:30 - 11:30 (6 giờ)',
    durationEn: '05:30 - 11:30 (6 hrs)',
    imageUrl: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=800&q=80',
    highlights: [
      'Chèo ván SUP đón bình minh biển Mỹ Khê',
      'Điểm tâm hải sản và giải khát ven bờ',
      'Cano cao tốc ra Hòn Sụp lặn ngắm san hô',
      'Cập bến Bãi Bụt và tắm tráng nước ngọt',
    ],
    highlightsEn: [
      'Sunrise SUP paddleboarding at My Khe Beach',
      'Coastal seafood breakfast & refreshments',
      'Speedboat to Hon Sup for coral snorkeling',
      'Dock at Bai But with freshwater rinse',
    ],
    estimatedCost: '750.000 ₫/khách',
    targetCategory: 'lan-ngam-san-ho',
  },
  {
    id: 'itin-2',
    title: 'Trọn ngày thể thao nước cảm giác mạnh và tốc độ',
    titleEn: 'Full-day Watersports & High-Speed Thrill',
    duration: '08:30 - 17:00 (8.5 giờ)',
    durationEn: '08:30 - 17:00 (8.5 hrs)',
    imageUrl: 'https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=800&q=80',
    highlights: [
      'Cano kéo dù bay ngắm vịnh biển từ trên cao',
      'Mô tô nước Jetski Yamaha 150HP lướt sóng',
      'Bữa trưa hải sản tươi tại nhà hàng ven vịnh',
      'Lướt ván cano Wakeboarding tại Bãi Rạng',
    ],
    highlightsEn: [
      'Tandem parasailing above Da Nang Bay',
      'High-speed Yamaha Jet Ski wave riding',
      'Fresh local coastal seafood lunch',
      'Wakeboarding session in calm Bai Rang waters',
    ],
    estimatedCost: '1.450.000 ₫/khách',
    targetCategory: 'cano-du-bay',
  },
  {
    id: 'itin-3',
    title: 'Hoàng hôn du thuyền và câu mực đêm ven bờ',
    titleEn: 'Sunset Cruise & Night Squid Angling',
    duration: '15:30 - 21:00 (5.5 giờ)',
    durationEn: '15:30 - 21:00 (5.5 hrs)',
    imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80',
    highlights: [
      'Chèo SUP thư giãn đón gió mát chiều Non Nước',
      'Lên du thuyền ngắm hoàng hôn & tiệc trà nhẹ',
      'Trải nghiệm câu mực đêm giải trí cùng ngư dân',
      'Thưởng thức hải sản tươi nướng trên tàu',
    ],
    highlightsEn: [
      'Gentle sunset paddleboarding on calm waters',
      'Board catamaran for golden-hour sunset tea',
      'Night squid angling experience with fishermen',
      'Fresh catch prepared and served on board',
    ],
    estimatedCost: '1.200.000 ₫/khách',
    targetCategory: 'du-thuyen-ngam-hoang-hon',
  },
];

// Priority IDs of high-resolution, landscape-ratio (4:3 / 3:2) marine activities
const HIGH_RES_STAGE_SERVICE_IDS = [
  '5943ecd7-6480-5b4a-b42b-43abc0988776', // Học lướt sóng – Surf Shack (2560x1920, 2K 4:3)
  '1dd26db5-f863-5b03-b562-ac46f43df9d2', // Lớp học lướt sóng Mỹ Khê – DNOA (1920x1436, Full HD 4:3)
  '3758c297-54ff-5887-89bd-62220227570b', // Dù bay trên biển – Danabeach (1375x867, 16:10)
  'a6f4ab9c-4794-542b-a443-e3013e6bbe47', // Câu cá biển Sơn Trà – DaNaFi (1280x960, 4:3)
  '9f4eb04d-9ec6-5295-8de6-475b728e5cfc', // Surf tour tìm điểm sóng – Surf Shack (1235x824, 3:2)
  '2cdfabcf-13a2-550a-8f9e-283aad7053c9', // Mô tô nước – Kajin Vina (1200x800, 3:2)
  '5536f743-3b6d-518e-af2b-05634a218195', // Câu cá chuyên nghiệp Sơn Trà – DaNaFi (1200x900, 4:3)
  'c4c56ae2-5f9b-555c-81f1-f0d4c8dd7c1b', // Dù bay trên biển – DNOA (1170x879, 4:3)
  '088d874c-a61e-5b58-a7a9-497f32a56901', // Mô tô nước – Danabeach (910x607, 3:2)
  '4190046d-112a-5b93-beb2-bcc8b1cd16d4', // Dù bay trên biển – Kajin Vina (900x600, 3:2)
];

export function Explore() {
  const { language } = useLanguageStore();
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [liveServices, setLiveServices] = useState<ServiceSummaryDto[]>([]);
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

  useEffect(() => {
    let isMounted = true;
    serviceCatalogService
      .getServices({ size: 50 })
      .then((res) => {
        if (isMounted && res.content && res.content.length > 0) {
          setLiveServices(res.content);
        }
      })
      .catch((err) => {
        console.warn('[Explore] Không thể nạp live services từ BE:', err);
      });
    return () => {
      isMounted = false;
    };
  }, [language]);

  const formatPrice = (price?: number | null, fallback = '350.000 ₫') => {
    if (price === undefined || price === null || isNaN(Number(price))) return fallback;
    return new Intl.NumberFormat('vi-VN').format(Number(price)) + ' ₫';
  };

  const formatRating = (rating?: number | null, fallback = 4.9) => {
    if (rating === undefined || rating === null || isNaN(Number(rating))) return fallback;
    return Number(rating);
  };

  const heroSpots = useMemo(() => {
    return HERO_FEATURED_SPOTS.map((spot) => {
      const matchedService = liveServices.find((s) => {
        const name = s.name.toLowerCase();
        if (spot.id === 'hero-1') return name.includes('lặn') || name.includes('san hô');
        if (spot.id === 'hero-2') return name.includes('sup') || name.includes('bình minh');
        if (spot.id === 'hero-3') return name.includes('dù') || name.includes('parasail');
        if (spot.id === 'hero-4') return name.includes('mô tô') || name.includes('jetski') || name.includes('cano');
        return false;
      });
      const promo = matchedService
        ? resolveServicePromotion({
            price: Number(matchedService.price) || 0,
            flashSales: matchedService.flashSales,
            vendorPromotions: matchedService.vendorPromotions,
          })
        : null;

      return {
        ...spot,
        targetServiceId: matchedService ? matchedService.id : spot.id,
        imageUrl: spot.imageUrl,
        videoUrl: matchedService?.videoUrl || spot.videoUrl,
        price: promo ? formatPrice(promo.effectivePrice, spot.price) : spot.price,
        originalPrice: promo?.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
        flashSalePercent: promo?.flashSalePercent || 0,
        rating: matchedService ? formatRating(matchedService.averageRating, spot.rating) : spot.rating,
        reviewCount: matchedService?.reviewCount || spot.reviewCount,
        link: matchedService ? getTourUrl(matchedService) : buildSearchUrl({ category: spot.searchFilter }),
      };
    });
  }, [liveServices]);

  const allExperiences = useMemo(() => {
    if (!liveServices || liveServices.length === 0) {
      return HERO_FEATURED_SPOTS.map((s) => ({
        id: s.id,
        name: s.name,
        nameEn: s.nameEn,
        location: s.location,
        rating: s.rating,
        reviewCount: s.reviewCount,
        price: s.price,
        originalPrice: null as string | null,
        flashSalePercent: 0,
        voucherLabelVi: null as string | null,
        voucherLabelEn: null as string | null,
        imageUrl: s.imageUrl,
        link: '/search',
      }));
    }

    // Curate sharpest high-resolution activities with consistent landscape 4:3 / 3:2 ratio
    const featuredServices = [...liveServices].sort((a, b) => {
      const aRank = HIGH_RES_STAGE_SERVICE_IDS.indexOf(a.id);
      const bRank = HIGH_RES_STAGE_SERVICE_IDS.indexOf(b.id);
      if (aRank !== -1 && bRank !== -1) return aRank - bRank;
      if (aRank !== -1) return -1;
      if (bRank !== -1) return 1;
      return 0;
    }).slice(0, 10);

    return featuredServices.map((svc) => {
      const promo = resolveServicePromotion({
        price: Number(svc.price) || 0,
        flashSales: svc.flashSales,
        vendorPromotions: svc.vendorPromotions,
      });
      return {
        id: svc.id,
        name: svc.name,
        nameEn: svc.nameEn || svc.name,
        location: svc.address || 'Đà Nẵng',
        rating: formatRating(svc.averageRating, 4.9),
        reviewCount: svc.reviewCount || 24,
        price: formatPrice(promo.effectivePrice, '400.000 ₫'),
        originalPrice: promo.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
        flashSalePercent: promo.flashSalePercent,
        voucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
        voucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
        imageUrl: getStageCardImageUrl(svc.primaryImageUrl || FALLBACK_HERO_IMAGE),
        link: getTourUrl(svc),
      };
    });
  }, [liveServices]);

  // Derived curated lists for section decks
  const topVisitedList = useMemo(() => {
    if (liveServices.length === 0) {
      return TOP_VISITED_EXPERIENCES.map((item) => ({
        ...item,
        originalPrice: null as string | null,
        flashSalePercent: 0,
        voucherLabelVi: null as string | null,
        voucherLabelEn: null as string | null,
      }));
    }
    return [...liveServices]
      .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
      .slice(0, 8)
      .map((s, idx) => {
        const fallback = TOP_VISITED_EXPERIENCES[idx % TOP_VISITED_EXPERIENCES.length];
        const views = s.viewCount && s.viewCount > 0 ? s.viewCount : 450 + idx * 170;
        const promo = resolveServicePromotion({
          price: Number(s.price) || 0,
          flashSales: s.flashSales,
          vendorPromotions: s.vendorPromotions,
        });
        return {
          id: s.id,
          name: s.name,
          nameEn: s.nameEn || s.name,
          location: s.address || fallback.location,
          visitorsText: `${views}+ du khách quan tâm`,
          visitorsTextEn: `${views}+ travelers viewed`,
          rating: formatRating(s.averageRating, fallback.rating),
          price: formatPrice(promo.effectivePrice, fallback.price),
          originalPrice: promo.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
          flashSalePercent: promo.flashSalePercent,
          voucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
          voucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
          imageUrl: getCardThumbnailUrl(s.primaryImageUrl || fallback.imageUrl),
          searchFilter: fallback.searchFilter,
          link: getTourUrl(s),
        };
      });
  }, [liveServices]);

  const weatherRecommendedList = useMemo(() => {
    if (liveServices.length === 0) {
      return WEATHER_RECOMMENDED_EXPERIENCES.map((item) => ({
        ...item,
        originalPrice: null as string | null,
        flashSalePercent: 0,
        voucherLabelVi: null as string | null,
        voucherLabelEn: null as string | null,
      }));
    }
    const filtered = liveServices.filter((s) => {
      const n = s.name.toLowerCase();
      return n.includes('san hô') || n.includes('sup') || n.includes('kayak') || n.includes('lặn') || n.includes('biển');
    });
    const pool = filtered.length > 0 ? filtered : liveServices;
    return pool.slice(0, 8).map((s, idx) => {
      const fallback = WEATHER_RECOMMENDED_EXPERIENCES[idx % WEATHER_RECOMMENDED_EXPERIENCES.length];
      const promo = resolveServicePromotion({
        price: Number(s.price) || 0,
        flashSales: s.flashSales,
        vendorPromotions: s.vendorPromotions,
      });
      return {
        id: s.id,
        name: s.name,
        nameEn: s.nameEn || s.name,
        location: s.address || fallback.location,
        rating: formatRating(s.averageRating, fallback.rating),
        price: formatPrice(promo.effectivePrice, fallback.price),
        originalPrice: promo.strikethroughPrice ? formatPrice(promo.strikethroughPrice) : null,
        flashSalePercent: promo.flashSalePercent,
        voucherLabelVi: promo.bestVendorVoucher?.shortLabelVi ?? null,
        voucherLabelEn: promo.bestVendorVoucher?.shortLabelEn ?? null,
        imageUrl: getCardThumbnailUrl(s.primaryImageUrl || fallback.imageUrl),
        searchFilter: fallback.searchFilter,
        link: getTourUrl(s),
      };
    });
  }, [liveServices]);

  // Auto-advance hero carousel
  useEffect(() => {
    if (isHeroPaused || heroSpots.length === 0) return;
    const timer = setInterval(() => {
      setActiveHeroIndex((prev) => (prev + 1) % heroSpots.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [isHeroPaused, heroSpots.length]);

  const currentHero = heroSpots[activeHeroIndex] || heroSpots[0];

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

      {/* 1. Cinematic Split Hero Carousel */}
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
              <div className="flex items-center gap-1">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                ))}
              </div>
              <span className="font-extrabold text-white text-[13px]">{currentHero.rating.toFixed(1)}</span>
              <span className="text-white/90 text-[13px]">({currentHero.reviewCount} {language === 'en' ? 'reviews' : 'đánh giá'})</span>
              <span className="text-white/70 text-[13px]">•</span>
              <span className="text-sky-300 text-[13px] font-semibold">{language === 'en' ? currentHero.locationEn : currentHero.location}</span>
              <span className="text-white/70 text-[13px]">•</span>
              <span className="text-amber-300 font-extrabold text-[14px]">{currentHero.price}</span>
            </div>

            <div>
              <Link
                to={currentHero.link || buildSearchUrl({ category: currentHero.searchFilter })}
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

      {/* 2. Single-Row 3D Stage Coverflow Carousel */}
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

      {/* 3. Đánh Giá Cao (Top-Rated Destinations) */}
      <ExploreCarouselDeck
        title={language === 'en' ? 'Top-Rated Coastal Bays' : 'Vùng Vịnh Đánh Giá Cao'}
        viewAllLink="/search"
        items={TOP_RATED_DESTINATIONS}
        renderItem={(dest) => (
          <Link
            to={dest.link}
            className="group flex-1 flex flex-col bg-slate-50 hover:bg-slate-100 rounded-2xl overflow-hidden transition-colors justify-between"
          >
            <div className="relative aspect-[16/11] overflow-hidden bg-slate-100">
              <img
                src={dest.imageUrl}
                alt={dest.name}
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_CARD_IMAGE;
                }}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
              />
            </div>
            <div className="p-3.5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-[13px] sm:text-sm text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-1 leading-snug text-balance">
                  {language === 'en' ? dest.nameEn : dest.name}
                </h3>
                <p className="text-[13px] text-slate-500 mt-1 line-clamp-1">
                  {language === 'en' ? dest.activityCountEn : dest.activityCount}
                </p>
              </div>
              <div className="mt-auto pt-3 flex items-center justify-between">
                <div className="flex items-center gap-1 text-[13px] font-bold text-slate-800 min-w-0">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                  <span>{dest.rating.toFixed(2)}</span>
                  <span className="text-slate-600 font-medium ml-0.5 truncate text-[13px]">
                    ({dest.reviewCount >= 1000 ? `${(dest.reviewCount / 1000).toFixed(1).replace('.0', '')}k` : dest.reviewCount} {language === 'en' ? 'reviews' : 'đánh giá'})
                  </span>
                </div>
                <span className="text-[13px] font-bold text-sky-700 flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform shrink-0 ml-2">
                  <span>{language === 'en' ? 'Explore' : 'Khám phá'}</span>
                  <span>→</span>
                </span>
              </div>
            </div>
          </Link>
        )}
      />

      {/* 4. Ghé Thăm Nhiều Nhất (Most Visited) */}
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
                  {item.location} • <span className="text-emerald-700 font-semibold">{language === 'en' ? item.visitorsTextEn : item.visitorsText}</span>
                </p>
                {(item.voucherLabelVi || item.voucherLabelEn) && (
                  <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                    <Tag className="w-3 h-3 text-amber-600 shrink-0" />
                    <span className="truncate">{language === 'en' ? item.voucherLabelEn : item.voucherLabelVi}</span>
                  </span>
                )}
              </div>
              <div className="mt-auto pt-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-[13px] font-bold text-slate-800">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span>{item.rating.toFixed(1)}</span>
                </div>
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

      {/* 5. Đề Xuất Theo Điều Kiện Sóng Biển (Weather & Marine Recommended) */}
      <ExploreCarouselDeck
        title={language === 'en' ? 'Weather Recommended' : 'Đề Xuất Theo Thời Tiết Biển'}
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
                <div className="flex items-center gap-1 text-[13px] font-bold text-slate-800">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span>{item.rating.toFixed(1)}</span>
                </div>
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

      {/* 6. Curated Sample Itineraries Section */}
      <section className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 mb-20 animate-fadeInUp">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
            {language === 'en' ? 'Suggested Itineraries' : 'Lộ Trình Gợi Ý Tuyển Chọn'}
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
          {CURATED_ITINERARIES.map((itin) => {
            const highlights = language === 'en' ? itin.highlightsEn : itin.highlights;
            return (
              <div
                key={itin.id}
                className="flex flex-col justify-between bg-slate-50 hover:bg-slate-100 rounded-2xl overflow-hidden transition-colors group"
              >
                <div>
                  <div className="relative aspect-[16/9] overflow-hidden bg-slate-100">
                    <img
                      src={itin.imageUrl}
                      alt={itin.title}
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_CARD_IMAGE;
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                    />
                  </div>

                  <div className="p-5">
                    <h3 className="text-lg font-bold text-slate-900 leading-snug mb-2 text-balance">
                      {language === 'en' ? itin.titleEn : itin.title}
                    </h3>

                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500 mb-4">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{language === 'en' ? itin.durationEn : itin.duration}</span>
                    </div>

                    <div className="space-y-2.5 mb-2">
                      {highlights.map((step, sIdx) => (
                        <div key={sIdx} className="flex items-center gap-2.5 text-[13px] text-slate-700">
                          <span className="w-5 h-5 rounded-full bg-slate-200 text-sky-800 font-bold text-[13px] flex items-center justify-center shrink-0">
                            {sIdx + 1}
                          </span>
                          <span className="font-medium truncate">{step}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="p-5 pt-0">
                  <div className="mt-auto pt-4 flex items-center justify-between">
                    <div>
                      <span className="text-[13px] text-slate-600 block font-medium">Chi phí ước tính</span>
                      <span className="text-base font-bold text-sky-700 tabular-nums">{itin.estimatedCost}</span>
                    </div>

                    <Link
                      to={buildSearchUrl({ category: itin.targetCategory })}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[13px] sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      <span>{language === 'en' ? 'Book Route →' : 'Đặt theo lộ trình →'}</span>
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}

export default Explore;
