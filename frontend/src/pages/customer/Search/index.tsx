import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search as SearchIcon,
  MapPin,
  Star,
  Clock,
  Heart,
  RotateCcw,
  SlidersHorizontal,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Tag,
  Gift,
  Copy,
  Check,
  X,
  Scale,
  Compass,
} from 'lucide-react';
import { useWishlistStore } from '../../../store/useWishlistStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { useLanguageStore } from '../../../store/useLanguageStore';
import { TRANSLATIONS } from '../../../i18n/translations';
import { toast } from '../../../store/useToastStore';

import { serviceCatalogService, type ServiceQueryParams } from '../../../services/serviceCatalogService';
import { aiService, type AiDiscoveryResult } from '../../../services/aiService';
import { ServiceCompareModal } from '../../../components/customer/ServiceCompareModal';
import { customerDiscountService } from '../../../services/customerDiscountService';
import { categoryService } from '../../../services/categoryService';
import type { BadgeTier } from '../../../types';
import type { DiscountCodeResponse } from '../../../types/adminDiscountCode';
import type { CategoryDto } from '../../../types/category';
import { getBadgeTierLabel, isPublicBadgeVisible, normalizeBadgeTier } from '../../../utils/badgeTier';
import { getCardThumbnailUrl, FALLBACK_CARD_IMAGE, FALLBACK_HERO_IMAGE } from '../../../utils/imageOptimizer';
import { resolveServicePromotion, type ResolvedVendorVoucher } from '../../../utils/servicePromotion';
import { FlashSaleThumbnailBadge } from '../../../components/common/FlashSaleThumbnailBadge';
import { isFlashSaleActive } from '../../../utils/flashSaleCountdown';
import { SEOHead } from '../../../components/common/SEOHead';
import { SmartPreviewVideo } from '../../../components/common/SmartPreviewVideo';
import { CalendarDatePicker } from '../../../components/common/CalendarDatePicker';
import { getTourUrl } from '../../../utils/seo';
import {
  canonicalizeAreaName,
  formatLocalDateIso,
  normalizeCategorySlug,
  normalizeSearchText,
  normalizeTimeSlotParam,
  parseAreaListParam,
  parseCategoryListParam,
  SEARCH_TIME_OPTIONS,
} from '../../../utils/searchQuery';
import {
  formatServiceDuration,
  cleanServiceDescription,
} from '../../../data/serviceDurations';

// Normalized experience item interface for Traveloka-style display
interface DisplayExperience {
  id: string;
  name: string;
  nameEn?: string;
  slug?: string;
  description: string;
  price: number;
  effectivePrice: number;
  strikethroughPrice: number | null;
  hasFlashSale: boolean;
  flashSalePercent: number;
  flashSaleEndTime: string | null;
  bestVendorVoucher: ResolvedVendorVoucher | null;
  hasAnyPromotion: boolean;
  rating: number;
  reviewCount: number;
  location: string;
  area: 'Sơn Trà' | 'Mỹ Khê' | 'Bãi Rạng' | 'Non Nước' | 'Đà Nẵng';
  imageUrl: string;
  videoUrl?: string | null;
  duration?: string;
  badge?: string;
  vendorBadgeTier?: BadgeTier;
  categoryId?: string;
  categoryName?: string;
  hasPhotos?: boolean;
}

function flattenCategories(list: CategoryDto[]): CategoryDto[] {
  const result: CategoryDto[] = [];
  const visit = (nodes: CategoryDto[]) => {
    for (const node of nodes) {
      result.push(node);
      if (Array.isArray(node.children) && node.children.length > 0) {
        visit(node.children);
      }
    }
  };
  visit(list);
  return result;
}

function getRatingTierLabel(rating: number, isEn: boolean): string {
  if (rating >= 4.8) return isEn ? 'Excellent' : 'Tuyệt vời';
  if (rating >= 4.5) return isEn ? 'Very Good' : 'Rất tốt';
  if (rating >= 4.0) return isEn ? 'Good' : 'Tốt';
  if (rating >= 3.5) return isEn ? 'Pleasant' : 'Hài lòng';
  return isEn ? 'Fair' : 'Đạt chuẩn';
}

function formatAreaLocation(area: string, isEn: boolean): string {
  if (area === 'Sơn Trà') return isEn ? 'Son Tra Peninsula' : 'Bán đảo Sơn Trà';
  if (area === 'Bãi Rạng') return isEn ? 'Bai Rang Beach' : 'Bãi Rạng – Sơn Trà';
  if (area === 'Non Nước') return isEn ? 'Non Nuoc Beach' : 'Bãi biển Non Nước';
  if (area === 'Mỹ Khê') return isEn ? 'My Khe Beach' : 'Bãi biển Mỹ Khê';
  return isEn ? 'Da Nang' : 'Đà Nẵng';
}

const BEACH_OPTIONS = [
  {
    id: 'Mỹ Khê' as const,
    name: 'Mỹ Khê',
    nameEn: 'My Khe',
    tag: 'Trung tâm • Thể thao',
    tagEn: 'Central • Watersports',
    desc: 'Lướt ván SUP, dù lượn, cano sôi động',
    descEn: 'SUP paddleboard, parasailing, speedboats',
    img: '/images/scenes/mykhe-danang-1.webp',
  },
  {
    id: 'Sơn Trà' as const,
    name: 'Sơn Trà',
    nameEn: 'Son Tra',
    tag: 'Bán đảo • San hô',
    tagEn: 'Peninsula • Coral reef',
    desc: 'Lặn ngắm rạn san hô hoang sơ pha lê',
    descEn: 'Crystal waters, vibrant coral reefs',
    img: '/images/scenes/coral-dive.webp',
  },
  {
    id: 'Bãi Rạng' as const,
    name: 'Bãi Rạng',
    nameEn: 'Bai Rang',
    tag: 'Lặng sóng • Kayak',
    tagEn: 'Calm cove • Kayak',
    desc: 'Vịnh đá ngầm, nước biển trong vắt',
    descEn: 'Rocky lagoons, tranquil sea breeze',
    img: '/images/scenes/austin-neill-uHD0uyp79Dg-unsplash.webp',
  },
  {
    id: 'Non Nước' as const,
    name: 'Non Nước',
    nameEn: 'Non Nuoc',
    tag: 'Gia đình • Hoàng hôn',
    tagEn: 'Family • Sunset camping',
    desc: 'Bãi cát thoai thoải, cắm trại chiều tà',
    descEn: 'Soft white sand, sunset beach camp',
    img: '/images/scenes/danny-rienecker-19Dam2dFVC8-unsplash.webp',
  },
];

const SORT_OPTIONS: {
  value: 'popular' | 'newest' | 'rating_desc' | 'price_asc' | 'price_desc';
  labelEn: string;
  labelVi: string;
}[] = [
  { value: 'popular', labelEn: 'Recommended', labelVi: 'Đề xuất' },
  { value: 'newest', labelEn: 'Newest', labelVi: 'Mới nhất' },
  { value: 'rating_desc', labelEn: 'Top Rated', labelVi: 'Đánh giá cao' },
  { value: 'price_asc', labelEn: 'Price: Low to High', labelVi: 'Giá thấp nhất' },
  { value: 'price_desc', labelEn: 'Price: High to Low', labelVi: 'Giá cao nhất' },
];

export function Search() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const priceSlider = useRef<HTMLInputElement>(null);

  const revealResults = () => {
    requestAnimationFrame(() => {
      const heading = resultsHeading.current;
      if (!heading) return;
      const { top, bottom } = heading.getBoundingClientRect();
      const headerBottom = document.querySelector('[data-ui="navbar"]')?.getBoundingClientRect().bottom ?? 0;
      if (top >= headerBottom && bottom <= window.innerHeight) return;
      window.scrollBy({ top: top - headerBottom - 16, behavior: 'smooth' });
    });
  };

  const applyFilters = (next: Parameters<typeof setSearchParams>[0]) => {
    setSearchParams(next, { state: { revealSearchResults: true } });
    revealResults();
  };

  const { toggleWishlist, isInWishlist } = useWishlistStore();
  const { isAuthenticated, user } = useAuthStore();
  const { language } = useLanguageStore();
  const t = TRANSLATIONS[language].searchPage;
  const heroSearch = TRANSLATIONS[language].hero.search;
  const isEn = language === 'en';

  const categoryParam = searchParams.get('category') || '';
  const locationParam = searchParams.get('location') || searchParams.get('area') || '';
  const keywordParam = searchParams.get('q') || '';
  const dateParam = searchParams.get('date') || '';
  const timeParam = normalizeTimeSlotParam(searchParams.get('time') || searchParams.get('timeSlot'));
  const rawGuestsParam = searchParams.get('guests') || searchParams.get('adults');
  const parsedGuestsParam = rawGuestsParam ? parseInt(rawGuestsParam, 10) : NaN;
  const normalizedGuestsParam =
    !isNaN(parsedGuestsParam) && parsedGuestsParam > 0 ? Math.min(20, parsedGuestsParam) : null;
  const badgeTierParam = searchParams.get('badgeTier');
  const onSaleParam = searchParams.get('onSale');
  const normalizedOnSaleParam = onSaleParam === 'true' || onSaleParam === '1';

  // Data states
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [services, setServices] = useState<DisplayExperience[]>([]);
  const [personalVouchers, setPersonalVouchers] = useState<DiscountCodeResponse[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  // Customer AI Search / Nearby / Compare states
  const [aiResult, setAiResult] = useState<AiDiscoveryResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiModeLabel, setAiModeLabel] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  // Search input state (keyword & initial default date are buffered until submit/pick; URL params drive API filtering)
  const [keyword, setKeyword] = useState<string>(keywordParam);
  const [draftDate, setDraftDate] = useState<string>(() => dateParam);
  const selectedDate = dateParam;
  const selectedTime = timeParam;
  const guests = normalizedGuestsParam;

  const toggleCompare = (serviceId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCompareIds((prev) => {
      if (prev.includes(serviceId)) return prev.filter((id) => id !== serviceId);
      if (prev.length >= 4) {
        toast.info(isEn ? 'Select up to 4 services to compare.' : 'Chỉ chọn tối đa 4 dịch vụ để so sánh.');
        return prev;
      }
      return [...prev, serviceId];
    });
  };

  const handleAiSearch = async () => {
    const q = (keyword || keywordParam || '').trim();
    if (!q) {
      toast.info(isEn ? 'Enter a keyword for AI search.' : 'Hãy nhập từ khóa để tìm thông minh.');
      return;
    }
    setAiLoading(true);
    try {
      const res = await aiService.search({
        query: q,
        partySize: guests ?? 1,
        from: selectedDate || undefined,
        useSavedPreferences: true,
        limit: 12,
      });
      setAiResult(res);
      setAiModeLabel(isEn ? `AI search: "${q}"` : `Kết quả AI: "${q}"`);
    } catch {
      toast.error(isEn ? 'AI search failed.' : 'Không thể tìm kiếm thông minh lúc này.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleNearbySearch = () => {
    if (!navigator.geolocation) {
      toast.error(isEn ? 'Geolocation is not supported.' : 'Trình duyệt không hỗ trợ định vị.');
      return;
    }
    setAiLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await aiService.nearby({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            radiusKm: 15,
            partySize: guests ?? 1,
            limit: 12,
          });
          setAiResult(res);
          setAiModeLabel(isEn ? 'Nearby experiences (15 km)' : 'Trải nghiệm gần bạn (15 km)');
        } catch {
          toast.error(isEn ? 'Nearby search failed.' : 'Không thể tìm trải nghiệm gần bạn.');
        } finally {
          setAiLoading(false);
        }
      },
      () => {
        setAiLoading(false);
        toast.error(isEn ? 'Location permission denied.' : 'Bạn chưa cấp quyền truy cập vị trí.');
      },
      { timeout: 10000 }
    );
  };

  useEffect(() => {
    if (dateParam) setDraftDate(dateParam);
  }, [dateParam]);

  // Active Filter States (derived cleanly from URL search params)
  const onlyTopRatedVendors = badgeTierParam?.toUpperCase() === 'TOP_RATED';
  const onlyOnSale = normalizedOnSaleParam;

  const selectedAreas = useMemo(() => parseAreaListParam(locationParam), [locationParam]);
  const selectedCategorySlugs = useMemo(() => parseCategoryListParam(categoryParam), [categoryParam]);

  const handleSearchSubmit = () => {
    applyFilters((current) => {
      const nextParams = new URLSearchParams(current);
      if (keyword.trim()) nextParams.set('q', keyword.trim());
      else nextParams.delete('q');

      if (draftDate) nextParams.set('date', draftDate);
      else nextParams.delete('date');

      const normalizedTime = normalizeTimeSlotParam(selectedTime);
      if (normalizedTime) nextParams.set('time', normalizedTime);
      else nextParams.delete('time');
      nextParams.delete('timeSlot');

      if (guests !== null && guests > 0) nextParams.set('guests', String(guests));
      else nextParams.delete('guests');
      nextParams.delete('adults');
      nextParams.delete('children');

      if (selectedCategorySlugs.length > 0) nextParams.set('category', selectedCategorySlugs.join(','));
      else nextParams.delete('category');

      if (selectedAreas.length > 0) nextParams.set('location', selectedAreas.join(','));
      else nextParams.delete('location');
      nextParams.delete('area');

      return nextParams;
    });
  };

  const handleDateChange = (nextDate: string) => {
    applyFilters((current) => {
      const nextParams = new URLSearchParams(current);
      if (nextDate) nextParams.set('date', nextDate);
      else nextParams.delete('date');
      return nextParams;
    });
  };

  const handleTimeChange = (nextTime: string) => {
    const normalized = normalizeTimeSlotParam(nextTime);
    applyFilters((current) => {
      const nextParams = new URLSearchParams(current);
      if (normalized) nextParams.set('time', normalized);
      else nextParams.delete('time');
      nextParams.delete('timeSlot');
      return nextParams;
    });
  };

  const handleGuestsChange = (nextGuests: number | null) => {
    const clamped = nextGuests !== null && nextGuests > 0 ? Math.min(20, nextGuests) : null;
    applyFilters((current) => {
      const nextParams = new URLSearchParams(current);
      if (clamped !== null) nextParams.set('guests', String(clamped));
      else nextParams.delete('guests');
      nextParams.delete('adults');
      nextParams.delete('children');
      return nextParams;
    });
  };

  // Price Slider (null = unlimited / all prices)
  const [priceMax, setPriceMax] = useState<number | null>(null);

  // Min Rating
  const [minRating, setMinRating] = useState<number>(0);

  // Sort by
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'rating_desc' | 'price_asc' | 'price_desc'>('popular');
  const [isSortOpen, setIsSortOpen] = useState(false);
  const sortDropdownRef = useRef<HTMLDivElement>(null);

  // Hero Search Capsule Dropdowns
  const [activeHeroDropdown, setActiveHeroDropdown] = useState<'region' | 'date' | 'time' | 'guests' | null>(null);
  const heroSearchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(target)) {
        setIsSortOpen(false);
      }
      if (heroSearchRef.current && !heroSearchRef.current.contains(target)) {
        setActiveHeroDropdown(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsSortOpen(false);
        setActiveHeroDropdown(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
  // Accordion toggle states for sidebar
  const [collapseArea, setCollapseArea] = useState(false);
  const [collapsePrice, setCollapsePrice] = useState(false);
  const [collapseCat, setCollapseCat] = useState(false);
  const [collapseRating, setCollapseRating] = useState(false);

  // Mobile filter drawer state
  const [mobileFilterOpen, setMobileFilterOpen] = useState<boolean>(false);

  // Pagination state (strictly 10 items per page)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 10;

  useEffect(() => {
    // Native change fires when the slider value is committed, not on every drag step.
    const slider = priceSlider.current;
    slider?.addEventListener('change', revealResults);
    return () => slider?.removeEventListener('change', revealResults);
  }, [collapsePrice]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    keyword,
    selectedDate,
    selectedTime,
    guests,
    locationParam,
    categoryParam,
    categories,
    priceMax,
    minRating,
    onlyTopRatedVendors,
    onlyOnSale,
  ]);

  // 1. Fetch categories
  useEffect(() => {
    let isMounted = true;
    async function loadCategories() {
      try {
        const remoteCats = await categoryService.getCategories();
        if (isMounted) {
          setCategories(remoteCats || []);
        }
      } catch (err) {
        console.warn('[Search] Lỗi nạp danh mục:', err);
        if (isMounted) setCategories([]);
      }
    }
    loadCategories();
    return () => { isMounted = false; };
  }, []);

  // 1b. Fetch logged-in customer's active personal/compensation vouchers for subtle reminder strip
  useEffect(() => {
    if (!isAuthenticated || user?.role?.toUpperCase() !== 'CUSTOMER') {
      setPersonalVouchers([]);
      return;
    }
    let isMounted = true;
    const nowMs = Date.now();
    customerDiscountService
      .getMyDiscountCodes({ size: 20 })
      .then((res) => {
        if (!isMounted) return;
        const usable = (res.content || []).filter((v) => {
          if (v.isActive === false) return false;
          if (v.maxUses != null && (v.usedCount ?? 0) >= v.maxUses) return false;
          if (v.validTo && new Date(v.validTo).getTime() <= nowMs) return false;
          if (v.validFrom && new Date(v.validFrom).getTime() > nowMs) return false;
          return true;
        });
        setPersonalVouchers(usable);
      })
      .catch(() => {
        if (isMounted) setPersonalVouchers([]);
      });
    return () => { isMounted = false; };
  }, [isAuthenticated, user?.role]);

  const handleCopyCode = (code: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
    setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 2200);
  };

  // Synchronize keyword input when URL q param changes via navigation (Home, Header, Explore).
  const [previousKeywordParam, setPreviousKeywordParam] = useState(keywordParam);
  if (previousKeywordParam !== keywordParam) {
    setPreviousKeywordParam(keywordParam);
    setKeyword(keywordParam);
  }

  const flatCategories = useMemo(() => flattenCategories(categories), [categories]);

  const sliderMaxPrice = useMemo(() => {
    const maxServicePrice = services.reduce(
      (acc, s) => Math.max(acc, Number(s.effectivePrice) || 0),
      0
    );
    return Math.max(2500000, Math.ceil(maxServicePrice / 50000) * 50000);
  }, [services]);

  // Active human-readable category name (avoids dumping raw slugs into UI/SEO)
  const activeCategoryName = useMemo(() => {
    if (selectedCategorySlugs.length === 0) return null;
    const firstSlug = selectedCategorySlugs[0];
    const matched = flatCategories.find((c) => c.slug === firstSlug || c.id === firstSlug);
    if (matched) return (isEn && matched.nameEn) ? matched.nameEn : matched.name;
    const fallbackMap: Record<string, string> = {
      'lan-ngam-san-ho': isEn ? 'Coral Snorkeling & Scuba Diving' : 'Lặn ngắm san hô',
      'cheo-sup-kayak': isEn ? 'SUP & Kayak' : 'Chèo SUP & Kayak',
      'cano-du-bay': isEn ? 'Speedboat & Parasailing' : 'Cano lướt sóng & Dù bay',
      'mo-to-nuoc-jetski': isEn ? 'Jetski Rental' : 'Mô tô nước Jetski',
      'truot-phao-chuoi': isEn ? 'Banana Boat Ride' : 'Phao chuối cảm giác mạnh',
      'du-thuyen-ngam-hoang-hon': isEn ? 'Sunset Yacht Cruise' : 'Du thuyền ngắm hoàng hôn',
    };
    return fallbackMap[firstSlug] || firstSlug;
  }, [selectedCategorySlugs, flatCategories, isEn]);

  // 3. Fetch services from live API
  useEffect(() => {
    let isMounted = true;
    async function fetchServices() {
      setIsLoading(true);
      setLoadError(null);

      try {
        const matchedSingleCategory =
          selectedCategorySlugs.length === 1
            ? flatCategories.find(
                (c) => c.slug === selectedCategorySlugs[0] || c.id === selectedCategorySlugs[0]
              )
            : undefined;
        // Only send leaf categoryId to BE; parent categories are expanded on the client
        // because BE matches categoryId strictly without child expansion.
        const singleCategoryId =
          matchedSingleCategory &&
          (!matchedSingleCategory.children || matchedSingleCategory.children.length === 0)
            ? matchedSingleCategory.id
            : undefined;
        // Keyword (accent-insensitive + address) and priceMax (preserve slider ceiling)
        // are filtered client-side to avoid BE accent-sensitive misses and slider storms.
        const queryParams: ServiceQueryParams = {
          size: 50,
          ...(singleCategoryId ? { categoryId: singleCategoryId } : {}),
          ...(minRating > 0 ? { minRating } : {}),
          ...(onlyTopRatedVendors ? { badgeTier: 'TOP_RATED' } : {}),
          ...(onlyOnSale ? { onSale: true } : {}),
          ...(sortBy === 'newest' || sortBy === 'price_asc' || sortBy === 'price_desc' || sortBy === 'rating_desc' ? { sortBy } : {}),
          ...(selectedDate ? { date: selectedDate } : {}),
          ...(selectedTime ? { timeSlot: selectedTime } : {}),
          ...(guests !== null && guests > 0 ? { guests } : {}),
        };

        const response = await serviceCatalogService.getServices(queryParams);
        const allServices = [...(response?.content ?? [])];
        const totalCount = response?.totalElements ?? response?.total ?? allServices.length;
        const pageSize = response?.size || 50;
        const totalPages = pageSize > 0 ? Math.ceil(totalCount / pageSize) : 1;
        if (totalPages > 1) {
          const extraPages = Math.min(totalPages - 1, 9);
          const extraResults = await Promise.allSettled(
            Array.from({ length: extraPages }, (_, idx) =>
              serviceCatalogService.getServices({ ...queryParams, page: idx + 1 }),
            ),
          );
          extraResults.forEach((res) => {
            if (res.status === 'fulfilled' && res.value?.content?.length) {
              allServices.push(...res.value.content);
            }
          });
        }

        if (isMounted) {
          if (allServices.length > 0) {
            const mapped: DisplayExperience[] = allServices.map((item) => {
              const textToMatch = `${item.address || ''} ${item.name || ''}`.toLowerCase();
              let determinedArea: 'Sơn Trà' | 'Mỹ Khê' | 'Bãi Rạng' | 'Non Nước' | 'Đà Nẵng';
              if (textToMatch.includes('sơn trà') || textToMatch.includes('bãi nam') || textToMatch.includes('bãi bụt') || textToMatch.includes('hòn sụp')) {
                determinedArea = 'Sơn Trà';
              } else if (textToMatch.includes('bãi rạng') || textToMatch.includes('mân thái')) {
                determinedArea = 'Bãi Rạng';
              } else if (textToMatch.includes('non nước') || textToMatch.includes('ngũ hành sơn')) {
                determinedArea = 'Non Nước';
              } else if (textToMatch.includes('mỹ khê') || textToMatch.includes('võ nguyên giáp')) {
                determinedArea = 'Mỹ Khê';
              } else {
                determinedArea = 'Đà Nẵng';
              }

              const activeServiceFlashSales = (item.flashSales ?? []).filter((fs) =>
                isFlashSaleActive(fs.endsAt),
              );
              const promo = resolveServicePromotion({
                price: Number(item.price) || 0,
                flashSales: activeServiceFlashSales,
                vendorPromotions: item.vendorPromotions,
              });

              const hasPhotos = textToMatch.includes('chụp ảnh') || textToMatch.includes('quay video') || textToMatch.includes('gopro');

              return {
                id: item.id,
                name: item.name,
                nameEn: item.nameEn,
                slug: item.slug,
                description: cleanServiceDescription(
                  (language === 'en' && 'shortDescriptionEn' in item && typeof item.shortDescriptionEn === 'string')
                    ? (item.shortDescriptionEn as string)
                    : item.shortDescription || ''
                ),
                price: promo.basePrice,
                effectivePrice: promo.effectivePrice,
                strikethroughPrice: promo.strikethroughPrice,
                hasFlashSale: promo.hasFlashSale,
                flashSalePercent: promo.flashSalePercent,
                flashSaleEndTime: promo.flashSale?.endsAt ?? null,
                bestVendorVoucher: promo.bestVendorVoucher,
                hasAnyPromotion: promo.hasAnyPromotion,
                rating: item.averageRating || 0,
                reviewCount: item.reviewCount || 0,
                location: item.address ? item.address.split(',')[0].trim() : formatAreaLocation(determinedArea, language === 'en'),
                area: determinedArea,
                imageUrl: getCardThumbnailUrl(item.primaryImageUrl || FALLBACK_CARD_IMAGE),
                videoUrl: item.videoUrl || undefined,
                duration: typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0
                  ? formatServiceDuration(item.duration, language === 'en') : undefined,
                vendorBadgeTier: item.vendorBadgeTier ? normalizeBadgeTier(item.vendorBadgeTier) : undefined,
                categoryId: ('categoryId' in item && typeof item.categoryId === 'string') ? item.categoryId : '',
                hasPhotos,
              };
            });
            setServices(mapped);
          } else {
            setServices([]);
          }
        }
      } catch (err) {
        console.warn('[Search] Lỗi nạp dịch vụ:', err);
        if (isMounted) {
          setServices([]);
          setLoadError(
            language === 'en'
              ? 'Could not load experiences. Please try again.'
              : 'Không thể tải danh sách trải nghiệm. Vui lòng thử lại.'
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    fetchServices();
    return () => { isMounted = false; };
  }, [sortBy, onlyTopRatedVendors, onlyOnSale, language, selectedDate, selectedTime, guests, selectedCategorySlugs, flatCategories, minRating, retryNonce]);

  // Toggle helpers for Traveloka Multi-Checkboxes
  const toggleArea = (area: string) => {
    const canonical = canonicalizeAreaName(area) || area;
    const next = selectedAreas.some((a) => a === canonical)
      ? selectedAreas.filter((a) => a !== canonical)
      : [...selectedAreas, canonical];
    applyFilters((current) => {
      const nextParams = new URLSearchParams(current);
      if (next.length > 0) nextParams.set('location', next.join(','));
      else nextParams.delete('location');
      nextParams.delete('area');
      return nextParams;
    });
  };

  const toggleCategorySlug = (slug: string) => {
    const normalized = normalizeCategorySlug(slug);
    const next = selectedCategorySlugs.includes(normalized)
      ? selectedCategorySlugs.filter((s) => s !== normalized)
      : [...selectedCategorySlugs, normalized];
    applyFilters((current) => {
      const nextParams = new URLSearchParams(current);
      if (next.length > 0) nextParams.set('category', next.join(','));
      else nextParams.delete('category');
      return nextParams;
    });
  };

  // Comprehensive Client-side Filtering
  const filteredServices = useMemo(() => {
    let result = [...services];

    // Keyword search (Bilingual & accent-insensitive)
    if (keyword.trim()) {
      const kw = keyword.toLowerCase().trim();
      const normKw = normalizeSearchText(keyword);
      result = result.filter((s) => {
        const nameVi = s.name.toLowerCase();
        const nameEn = (s.nameEn || '').toLowerCase();
        const desc = s.description.toLowerCase();
        const loc = s.location.toLowerCase();
        const area = s.area.toLowerCase();
        return (
          nameVi.includes(kw) ||
          nameEn.includes(kw) ||
          desc.includes(kw) ||
          loc.includes(kw) ||
          area.includes(kw) ||
          normalizeSearchText(s.name).includes(normKw) ||
          normalizeSearchText(s.nameEn || '').includes(normKw) ||
          normalizeSearchText(s.description).includes(normKw) ||
          normalizeSearchText(s.location).includes(normKw) ||
          normalizeSearchText(s.area).includes(normKw)
        );
      });
    }

    // Area filter (Multi-selection: Canonical Vietnamese & English alias matching)
    if (selectedAreas.length > 0) {
      result = result.filter((s) => {
        const sAreaNorm = normalizeSearchText(s.area);
        const sLocNorm = normalizeSearchText(s.location);
        return selectedAreas.some((a) => {
          const canonicalA = canonicalizeAreaName(a);
          if (canonicalA && canonicalA === s.area) return true;
          const aNorm = normalizeSearchText(a);
          return (
            sAreaNorm.includes(aNorm) ||
            sLocNorm.includes(aNorm) ||
            aNorm.includes(sAreaNorm) ||
            s.area.toLowerCase().includes(a.toLowerCase()) ||
            s.location.toLowerCase().includes(a.toLowerCase())
          );
        });
      });
    }

    // Category filter (Multi-selection, including child categories)
    if (selectedCategorySlugs.length > 0) {
      result = result.filter((s) => {
        if (!s.categoryId) return false;
        return selectedCategorySlugs.some((slug) => {
          if (s.categoryId === slug) return true;
          const matchedCategory = flatCategories.find((c) => c.slug === slug || c.id === slug);
          if (matchedCategory && (matchedCategory.id === s.categoryId || matchedCategory.slug === s.categoryId)) {
            return true;
          }
          if (
            matchedCategory?.children?.some(
              (child) => child.id === s.categoryId || child.slug === s.categoryId
            )
          ) {
            return true;
          }
          return false;
        });
      });
    }

    // Price Max filter (effectivePrice = Flash Sale price when active)
    if (priceMax !== null) {
      result = result.filter((s) => s.effectivePrice <= priceMax);
    }

    // Min Rating filter
    if (minRating > 0) {
      result = result.filter((s) => s.rating >= minRating);
    }

    // Deals & Flash Sale filter (matches Backend ServiceRankingEngine.isOnSale: Flash Sale OR Vendor Voucher)
    if (onlyOnSale) {
      result = result.filter((s) => s.hasAnyPromotion);
    }

    // Sorting: preserve Backend order for 'popular' (ServiceRankingEngine composite score) and 'newest'.
    if (sortBy === 'price_asc') {
      result.sort((a, b) => a.effectivePrice - b.effectivePrice);
    } else if (sortBy === 'price_desc') {
      result.sort((a, b) => b.effectivePrice - a.effectivePrice);
    } else if (sortBy === 'rating_desc') {
      result.sort((a, b) => b.rating - a.rating);
    }
    return result;
  }, [
    services,
    keyword,
    selectedAreas,
    selectedCategorySlugs,
    flatCategories,
    priceMax,
    minRating,
    onlyOnSale,
    sortBy,
  ]);

  const totalPages = Math.ceil(filteredServices.length / pageSize);
  const paginatedServices = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredServices.slice(start, start + pageSize);
  }, [filteredServices, currentPage, pageSize]);

  const handleResetFilters = () => {
    setSortBy('popular');
    setKeyword('');
    setPriceMax(null);
    setMinRating(0);
    applyFilters({});
  };

  const currentSortOption = SORT_OPTIONS.find((opt) => opt.value === sortBy) || SORT_OPTIONS[0];
  const currentSortLabel = isEn ? currentSortOption.labelEn : currentSortOption.labelVi;

  const hasActiveFilters = Boolean(
    sortBy !== 'popular' ||
    onlyTopRatedVendors ||
    onlyOnSale ||
    selectedAreas.length > 0 ||
    selectedCategorySlugs.length > 0 ||
    keyword ||
    selectedDate ||
    selectedTime ||
    guests !== null ||
    priceMax !== null ||
    minRating > 0
  );

  return (
    <div className="w-full bg-[#f8fafc] min-h-screen text-slate-900 pb-10">
      <SEOHead
        title={
          language === 'en'
            ? keyword
              ? `Search: "${keyword}"`
              : activeCategoryName
                ? `${activeCategoryName} Experiences`
                : 'Search Marine Tours & Ocean Experiences'
            : keyword
              ? `Tìm kiếm: "${keyword}"`
              : activeCategoryName
                ? `${activeCategoryName} tại Đà Nẵng`
                : 'Tìm Kiếm Tour & Trải Nghiệm Biển'
        }
        description={
          language === 'en'
            ? 'Search and book water sports, SUP paddleboarding, coral snorkeling, and speedboats in Da Nang at the best prices on DANASEA.'
            : 'Tìm kiếm và đặt tour thể thao biển, chèo SUP, lặn ngắm san hô, cano lướt sóng tại Đà Nẵng với giá tốt nhất trên DANASEA.'
        }
        canonicalUrl="/search"
      />

      {/* =========================================================================
          HERO SEARCH SECTION (Ocean Background + Floating Horizontal Capsule Bar)
         ========================================================================= */}
      <section className="relative z-30 w-full min-h-[260px] md:min-h-[300px] pt-28 md:pt-32 pb-0 flex items-end justify-center">
        {/* Ocean Background Image + Light Neutral Scrim */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          <img
            src={FALLBACK_HERO_IMAGE}
            alt="Danang Ocean Watersports"
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-slate-900/15" />
        </div>

        <div className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 text-center translate-y-1/2">
          {/* DESKTOP CAPSULE SEARCH BAR (Solid White Standard Deck) */}
          <div
            ref={heroSearchRef}
            className="hidden md:block w-full max-w-4xl mx-auto bg-white rounded-2xl p-2 pl-3 sm:pl-4 pr-2 sm:pr-2.5 shadow-2xl border border-slate-200/90 transition-all relative z-30"
          >
            <div className="flex items-center relative">
              {/* 1. Destination / Area Popover */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveHeroDropdown(activeHeroDropdown === 'region' ? null : 'region')}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-all text-left cursor-pointer ${
                    activeHeroDropdown === 'region'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {heroSearch.destination}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5">
                    {selectedAreas.length > 0
                      ? selectedAreas.join(', ')
                      : heroSearch.destinationEmpty}
                  </span>
                </button>

                {activeHeroDropdown === 'region' && (
                  <div className="animate-in fade-in zoom-in-95 duration-150 absolute top-full left-0 mt-3 w-[420px] p-3.5 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-800">
                        {isEn ? 'Coastal Bays & Beaches' : 'Vịnh biển & Bãi tắm Đà Nẵng'}
                      </span>
                      <span className="text-[11px] text-slate-400 font-medium">
                        {selectedAreas.length} {isEn ? 'selected' : 'đã chọn'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {BEACH_OPTIONS.map((bay) => {
                        const isSelected = selectedAreas.includes(bay.id);
                        return (
                          <div
                            key={bay.id}
                            onClick={() => toggleArea(bay.id)}
                            className={`flex items-center gap-2.5 p-2 rounded-xl cursor-pointer transition-all border ${
                              isSelected
                                ? 'bg-sky-50/80 border-sky-300 ring-1 ring-sky-500/20'
                                : 'bg-white border-slate-100 hover:bg-slate-50 hover:border-slate-200'
                            }`}
                          >
                            <img
                              src={bay.img}
                              alt={bay.name}
                              className="w-10 h-10 rounded-lg object-cover shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <span className="text-xs font-bold text-slate-900 truncate block">
                                {isEn ? bay.nameEn : bay.name}
                              </span>
                              <p className="text-[10px] text-sky-700 font-medium truncate mt-0.5">
                                {isEn ? bay.tagEn : bay.tag}
                              </p>
                            </div>
                            <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected ? 'bg-sky-600 border-sky-600 text-white' : 'border-slate-300 bg-white'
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

              {/* Divider */}
              <div className="h-8 w-px bg-slate-200" />

              {/* 2. Experience Date Popover */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveHeroDropdown(activeHeroDropdown === 'date' ? null : 'date')}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-all text-left cursor-pointer ${
                    activeHeroDropdown === 'date'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {heroSearch.date}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5 tabular-nums">
                    {draftDate || heroSearch.dateEmpty}
                  </span>
                </button>

                {activeHeroDropdown === 'date' && (
                  <div className="animate-in fade-in zoom-in-95 duration-150 absolute top-full left-0 mt-3 w-[340px] z-50">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200/90 overflow-hidden">
                      <CalendarDatePicker
                        value={draftDate || undefined}
                        language={isEn ? 'en' : 'vi'}
                        onChange={(d) => {
                          setDraftDate(d);
                          handleDateChange(d);
                          setActiveHeroDropdown(null);
                        }}
                        onClose={() => setActiveHeroDropdown(null)}
                        className="w-full border-0 shadow-none rounded-none"
                      />
                      {draftDate && (
                        <div className="px-3 pb-3 pt-1 border-t border-slate-100 flex justify-end bg-white">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftDate('');
                              handleDateChange('');
                              setActiveHeroDropdown(null);
                            }}
                            className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer px-2 py-1"
                          >
                            {isEn ? 'Clear date (Any date)' : 'Xóa ngày (Bất kỳ ngày nào)'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Divider */}
              <div className="h-8 w-px bg-slate-200" />

              {/* 3. Time Window / Khung giờ */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveHeroDropdown(activeHeroDropdown === 'time' ? null : 'time')}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-all text-left cursor-pointer ${
                    activeHeroDropdown === 'time'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {heroSearch.time}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5 tabular-nums">
                    {selectedTime || heroSearch.timeEmpty}
                  </span>
                </button>

                {activeHeroDropdown === 'time' && (
                  <div className="animate-in fade-in zoom-in-95 duration-150 absolute top-full left-1/2 -translate-x-1/2 mt-3 w-56 p-3 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <span className="text-xs font-bold text-slate-800 block mb-2 pb-1.5 border-b border-slate-100">
                      {isEn ? 'Select Time' : 'Chọn khung giờ'}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          handleTimeChange('');
                          setActiveHeroDropdown(null);
                        }}
                        className={`col-span-2 flex items-center justify-center py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                          selectedTime === ''
                            ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300'
                            : 'text-slate-700 hover:bg-slate-50 border border-slate-100'
                        }`}
                      >
                        <span>{heroSearch.timeEmpty}</span>
                      </button>
                      {SEARCH_TIME_OPTIONS.map((slot) => {
                        const isSelected = selectedTime === slot.val;
                        return (
                          <button
                            key={slot.val}
                            type="button"
                            onClick={() => {
                              handleTimeChange(slot.val);
                              setActiveHeroDropdown(null);
                            }}
                            className={`flex items-center justify-center py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300'
                                : 'text-slate-700 hover:bg-slate-50 border border-slate-100'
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

              {/* Divider */}
              <div className="h-8 w-px bg-slate-200" />

              {/* 4. Guests Selector */}
              <div className="relative flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveHeroDropdown(activeHeroDropdown === 'guests' ? null : 'guests')}
                  className={`w-full flex flex-col justify-center px-4 py-2 rounded-xl transition-all text-left cursor-pointer ${
                    activeHeroDropdown === 'guests'
                      ? 'bg-slate-100 ring-1 ring-slate-300 text-slate-900'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[11px] font-bold text-slate-500 block truncate">
                    {heroSearch.guests}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 truncate block mt-0.5 tabular-nums">
                    {guests !== null ? `${guests} ${isEn ? (guests === 1 ? 'guest' : 'guests') : 'khách'}` : heroSearch.guestsEmpty}
                  </span>
                </button>

                {activeHeroDropdown === 'guests' && (
                  <div className="animate-in fade-in zoom-in-95 duration-150 absolute top-full right-0 mt-3 w-56 p-4 bg-white border border-slate-200/90 rounded-2xl shadow-xl z-50 text-left">
                    <span className="text-xs font-bold text-slate-800 block mb-3">
                      {isEn ? 'Number of guests' : 'Số lượng khách'}
                    </span>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleGuestsChange(guests === null ? null : guests <= 1 ? null : guests - 1)}
                        disabled={guests === null}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold text-sm ${
                          guests === null ? 'border-slate-200 text-slate-300' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer'
                        }`}
                      >
                        -
                      </button>
                      <span className="text-sm font-bold text-slate-800 tabular-nums">
                        {guests !== null ? guests : (isEn ? 'Any' : 'Bất kỳ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleGuestsChange(guests === null ? 1 : guests + 1)}
                        disabled={guests !== null && guests >= 20}
                        className="w-8 h-8 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-bold text-sm cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Search Button */}
              <button
                type="button"
                onClick={() => handleSearchSubmit()}
                className="px-6 py-3 rounded-xl bg-sky-700 hover:bg-sky-800 active:bg-sky-900 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ml-2"
              >
                <SearchIcon className="w-4 h-4" />
                <span>{isEn ? 'Search' : 'Tìm kiếm'}</span>
              </button>
            </div>
          </div>

          {/* MOBILE SEARCH BAR */}
          <div className="md:hidden w-full flex items-center gap-2 bg-white rounded-2xl p-2 border border-slate-200/90 shadow-lg">
            <SearchIcon className="w-4 h-4 text-slate-400 ml-2 shrink-0" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearchSubmit();
              }}
              placeholder={isEn ? 'Search experiences...' : 'Tìm kiếm trải nghiệm biển...'}
              className="flex-1 bg-transparent text-slate-900 text-xs font-semibold focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleSearchSubmit()}
              className="px-3.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 active:bg-sky-900 text-white text-xs font-bold"
            >
              {isEn ? 'Search' : 'Tìm'}
            </button>
          </div>

          {/* MOBILE QUICK SCHEDULE / GUESTS PILLS (< md) */}
          <div className="md:hidden mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            <div className="inline-flex items-center rounded-full bg-white/95 border border-white/70 shadow-sm text-xs font-semibold text-slate-800">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(true)}
                className="px-3 py-1.5 cursor-pointer tabular-nums"
              >
                {selectedDate || heroSearch.dateEmpty}
              </button>
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => handleDateChange('')}
                  aria-label={isEn ? 'Clear date filter' : 'Xóa lọc ngày'}
                  className="pr-2.5 pl-0.5 py-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center rounded-full bg-white/95 border border-white/70 shadow-sm text-xs font-semibold text-slate-800">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(true)}
                className="px-3 py-1.5 cursor-pointer tabular-nums"
              >
                {selectedTime || heroSearch.timeEmpty}
              </button>
              {selectedTime && (
                <button
                  type="button"
                  onClick={() => handleTimeChange('')}
                  aria-label={isEn ? 'Clear time filter' : 'Xóa lọc khung giờ'}
                  className="pr-2.5 pl-0.5 py-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center rounded-full bg-white/95 border border-white/70 shadow-sm text-xs font-semibold text-slate-800">
              <button
                type="button"
                onClick={() => setMobileFilterOpen(true)}
                className="px-3 py-1.5 cursor-pointer tabular-nums"
              >
                {guests !== null
                  ? `${guests} ${isEn ? (guests === 1 ? 'guest' : 'guests') : 'khách'}`
                  : heroSearch.guestsEmpty}
              </button>
              {guests !== null && (
                <button
                  type="button"
                  onClick={() => handleGuestsChange(null)}
                  aria-label={isEn ? 'Clear guests filter' : 'Xóa lọc số khách'}
                  className="pr-2.5 pl-0.5 py-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          MAIN 2-COLUMN SEARCH LAYOUT (Airbnb-Inspired: Clean Canvas + Minimalist Sidebar)
         ========================================================================= */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-16 md:pt-18 pb-6 relative z-10">
        
        {/* Mobile Filter Toggle Button */}
        <div className="lg:hidden mb-4 flex justify-end">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(!mobileFilterOpen)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[13px] font-bold text-slate-700 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-700" />
            <span>{mobileFilterOpen ? t.closeFilter : t.filterTitle}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* =====================================================================
              LEFT COLUMN: FILTER SIDEBAR (Airbnb Standard: Clean, No Slop)
             ===================================================================== */}
          <aside className={`lg:col-span-4 xl:col-span-3 ${mobileFilterOpen ? 'block' : 'hidden lg:block'} space-y-4`}>
            
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 sticky top-24 space-y-5">
              
              {/* Header: Title & Reset Button */}
              <div className="flex items-center justify-between pb-1">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-sky-700" />
                  <h2 className="font-bold text-sm text-slate-900">{t.filterTitle}</h2>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="text-[13px] font-semibold text-sky-700 hover:text-sky-800 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t.resetBtn}</span>
                  </button>
                )}
              </div>

              {/* KEYWORD SEARCH INPUT (Sidebar) */}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 focus-within:bg-white focus-within:border-sky-400 transition-colors">
                <SearchIcon className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  id="search-sidebar-keyword"
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearchSubmit();
                  }}
                  placeholder={isEn ? 'Search tour or provider...' : 'Tìm tên tour, nhà cung cấp...'}
                  className="w-full bg-transparent text-[13px] font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => {
                      setKeyword('');
                      applyFilters((current) => {
                        const next = new URLSearchParams(current);
                        next.delete('q');
                        return next;
                      });
                    }}
                    aria-label={isEn ? 'Clear search' : 'Xóa từ khóa'}
                    className="p-0.5 rounded-full text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* MOBILE SCHEDULE & GUESTS FILTERS (< md) */}
              <div className="md:hidden space-y-4 pb-4 border-b border-slate-100">
                <div className="text-[13px] sm:text-sm font-bold text-slate-900">
                  {isEn ? 'Schedule & Guests' : 'Lịch trình & Số khách'}
                </div>

                {/* Experience Date */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <label htmlFor="search-mobile-date" className="font-bold text-slate-800">
                      {heroSearch.date}
                    </label>
                    {selectedDate && (
                      <button
                        type="button"
                        onClick={() => handleDateChange('')}
                        className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                      >
                        {isEn ? 'Any date' : 'Bất kỳ ngày nào'}
                      </button>
                    )}
                  </div>
                  <input
                    id="search-mobile-date"
                    type="date"
                    min={formatLocalDateIso()}
                    value={selectedDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px] font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-sky-400 focus:outline-none"
                  />
                </div>

                {/* Time Window */}
                <div className="space-y-1.5">
                  <span className="block text-[13px] font-bold text-slate-800">
                    {heroSearch.time}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTimeChange('')}
                      className={`col-span-2 py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        selectedTime === ''
                          ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300'
                          : 'text-slate-700 hover:bg-slate-50 border border-slate-200/80'
                      }`}
                    >
                      {heroSearch.timeEmpty}
                    </button>
                    {SEARCH_TIME_OPTIONS.map((slot) => {
                      const isSelected = selectedTime === slot.val;
                      return (
                        <button
                          key={slot.val}
                          type="button"
                          onClick={() => handleTimeChange(slot.val)}
                          className={`py-2 px-3 rounded-xl text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-sky-50 text-sky-800 font-bold border border-sky-300'
                              : 'text-slate-700 hover:bg-slate-50 border border-slate-200/80'
                          }`}
                        >
                          {slot.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Guests Stepper */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div>
                    <span className="block text-[13px] font-bold text-slate-800">
                      {heroSearch.guests}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {guests !== null
                        ? `${guests} ${isEn ? (guests === 1 ? 'guest' : 'guests') : 'khách'}`
                        : heroSearch.guestsEmpty}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {guests !== null && (
                      <button
                        type="button"
                        onClick={() => handleGuestsChange(null)}
                        className="text-xs font-semibold text-sky-700 hover:text-sky-900 px-1.5 py-1 cursor-pointer"
                      >
                        {heroSearch.guestsEmpty}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleGuestsChange(guests !== null && guests > 1 ? guests - 1 : null)}
                      disabled={guests === null}
                      aria-label={isEn ? 'Decrease guests' : 'Giảm số khách'}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold text-sm transition-colors ${
                        guests === null
                          ? 'border-slate-200 text-slate-300 cursor-not-allowed'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer'
                      }`}
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-xs font-bold text-slate-900 tabular-nums">
                      {guests ?? '—'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleGuestsChange(guests === null ? 1 : Math.min(20, guests + 1))}
                      disabled={guests !== null && guests >= 20}
                      aria-label={isEn ? 'Increase guests' : 'Tăng số khách'}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold text-sm transition-colors ${
                        guests !== null && guests >= 20
                          ? 'border-slate-200 text-slate-300 cursor-not-allowed'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer'
                      }`}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* SPECIAL FILTER: DEALS & FLASH SALE (Standout filter row with orange accent & commercial tag icon) */}
              <label
                className={`flex items-center justify-between p-2.5 rounded-xl border transition-colors duration-150 cursor-pointer select-none ${
                  onlyOnSale
                    ? 'bg-orange-50/80 border-orange-300'
                    : 'bg-white border-slate-200/80 hover:border-orange-300 hover:bg-orange-50/40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={onlyOnSale}
                    onChange={(e) => {
                      const next = e.target.checked;
                      applyFilters((current) => {
                        const nextParams = new URLSearchParams(current);
                        if (next) nextParams.set('onSale', 'true');
                        else nextParams.delete('onSale');
                        return nextParams;
                      });
                    }}
                    className="w-4 h-4 rounded text-orange-600 accent-orange-600 focus:ring-orange-500 border-slate-300 cursor-pointer"
                  />
                  <span className={`text-[13px] font-bold flex items-center gap-1.5 ${onlyOnSale ? 'text-orange-800' : 'text-slate-800'}`}>
                    <span>{isEn ? 'Deals & Flash Sale' : 'Ưu đãi & Flash Sale'}</span>
                    <Tag className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  </span>
                </div>
              </label>

              {/* SECTION 1: AREA / KHU VỰC BIỂN (Traveloka Area Filter) */}
              <div className="space-y-3">
                <div 
                  className="flex items-center justify-between cursor-pointer select-none"
                  onClick={() => setCollapseArea(!collapseArea)}
                >
                  <span className="font-bold text-[13px] sm:text-sm text-slate-900 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-sky-700" />
                    <span>{t.areaTitle}</span>
                  </span>
                  {collapseArea ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
                </div>

                {!collapseArea && (
                  <div className="space-y-2.5 pt-1 text-[13px] text-slate-700">
                    {[
                      { id: 'Sơn Trà', label: t.areas.sonTra },
                      { id: 'Mỹ Khê', label: t.areas.myKhe },
                      { id: 'Bãi Rạng', label: t.areas.baiRang },
                      { id: 'Non Nước', label: t.areas.nonNuoc },
                    ].map((areaItem) => {
                      const isChecked = selectedAreas.includes(areaItem.id);
                      return (
                        <label 
                          key={areaItem.id}
                          className="flex items-center justify-between gap-2 cursor-pointer hover:text-slate-900 transition-colors"
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleArea(areaItem.id)}
                              className="w-4 h-4 rounded text-sky-600 accent-sky-600 cursor-pointer"
                            />
                            <span className="font-semibold text-slate-800 text-[13px]">{areaItem.label}</span>
                          </div>
                          {isChecked && <CheckCircle2 className="w-4 h-4 text-sky-700" />}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION 3: MỨC GIÁ / KISARAN HARGA (Price Range) */}
              <div className="space-y-3">
                <div 
                  className="flex items-center justify-between cursor-pointer select-none"
                  onClick={() => setCollapsePrice(!collapsePrice)}
                >
                  <span className="font-bold text-[13px] sm:text-sm text-slate-900">{t.priceTitle}</span>
                  {collapsePrice ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
                </div>

                {!collapsePrice && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-slate-500 font-medium">{t.priceCeiling}</span>
                      <span className="font-bold text-[#991b1b] tabular-nums">
                        {priceMax === null ? t.allPrices : `${(priceMax / 1000).toLocaleString(isEn ? 'en-US' : 'vi-VN')}k ₫ ${t.perGuest}`}
                      </span>
                    </div>
                    <input
                      ref={priceSlider}
                      type="range"
                      min="200000"
                      max={sliderMaxPrice}
                      step="50000"
                      value={priceMax ?? sliderMaxPrice}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setPriceMax(val >= sliderMaxPrice ? null : val);
                      }}
                      className="w-full accent-sky-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                    />
                    <div className="flex justify-between text-[13px] text-slate-500 font-medium">
                      <span>200k ₫</span>
                      <span>{`${Math.round(sliderMaxPrice / 2 / 1000).toLocaleString(isEn ? 'en-US' : 'vi-VN')}k ₫`}</span>
                      <span>{`${Math.round(sliderMaxPrice / 1000).toLocaleString(isEn ? 'en-US' : 'vi-VN')}k+ ₫`}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 4: THỂ LOẠI HOẠT ĐỘNG (Categories) */}
              <div className="space-y-3">
                <div 
                  className="flex items-center justify-between cursor-pointer select-none"
                  onClick={() => setCollapseCat(!collapseCat)}
                >
                  <span className="font-bold text-[13px] sm:text-sm text-slate-900">{t.categoriesTitle}</span>
                  {collapseCat ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
                </div>

                {!collapseCat && (
                  <div className="space-y-2.5 pt-1 text-[13px] text-slate-700">
                    {flatCategories.map((cat) => {
                      const slug = cat.slug || cat.id;
                      const isChecked = selectedCategorySlugs.includes(slug);
                      const catName = (isEn && cat.nameEn) ? cat.nameEn : cat.name;
                      const isChild = Boolean(cat.parentId);

                      return (
                        <label 
                          key={cat.id}
                          className={`flex items-center justify-between gap-2 cursor-pointer hover:text-slate-900 transition-colors ${isChild ? 'pl-5' : ''}`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCategorySlug(slug)}
                              className="w-4 h-4 rounded text-sky-600 accent-sky-600 cursor-pointer"
                            />
                            <span className={`text-slate-800 ${isChild ? 'font-normal text-xs' : 'font-medium'}`}>{catName}</span>
                          </div>
                          {isChecked && <CheckCircle2 className="w-4 h-4 text-sky-700" />}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION 5: ĐÁNH GIÁ CỦA KHÁCH (Rating) */}
              <div className="space-y-3">
                <div 
                  className="flex items-center justify-between cursor-pointer select-none"
                  onClick={() => setCollapseRating(!collapseRating)}
                >
                  <span className="font-bold text-[13px] sm:text-sm text-slate-900">{t.ratingTitle}</span>
                  {collapseRating ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
                </div>

                {!collapseRating && (
                  <div className="grid grid-cols-3 gap-1.5 text-[13px] pt-1">
                    {[
                      { label: '4.8+', val: 4.8 },
                      { label: '4.5+', val: 4.5 },
                      { label: t.allRatings, val: 0 },
                    ].map((r) => (
                      <button
                        key={r.label}
                        type="button"
                        onClick={() => { setMinRating(r.val); revealResults(); }}
                        className={`py-1.5 px-2 rounded-lg font-bold border transition-colors cursor-pointer ${
                          minRating === r.val
                            ? 'bg-sky-700 text-white border-sky-700'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

            </div>

          </aside>

          {/* =====================================================================
              RIGHT COLUMN: TRAVELOKA-STYLE RESULTS CARDS
             ===================================================================== */}
          <main className="lg:col-span-8 xl:col-span-9 space-y-4">

            {/* Personal Compensation / Reward Voucher Reminder Strip (logged-in customers only) */}
            {personalVouchers.length > 0 && (
              <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl px-4 py-3 space-y-2">
                <div className="flex items-center gap-2 text-[13px] text-emerald-950 font-bold">
                  <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Gift className="w-4 h-4" />
                  </div>
                  <span>
                    {isEn
                      ? `You have ${personalVouchers.length} personal voucher${personalVouchers.length > 1 ? 's' : ''}`
                      : `Bạn đang có ${personalVouchers.length} voucher cá nhân`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {personalVouchers.map((voucher) => (
                    <div
                      key={voucher.id || voucher.code}
                      className="inline-flex items-center gap-2 rounded-xl bg-white border border-emerald-200 px-3 py-1.5 text-xs text-emerald-950"
                    >
                      <span className="font-mono font-bold text-emerald-800">{voucher.code}</span>
                      <span className="text-slate-600">
                        {voucher.discountType === 'PERCENTAGE'
                          ? isEn ? `Save ${voucher.discountValue}%` : `Giảm ${voucher.discountValue}%`
                          : isEn
                            ? `Save ${Number(voucher.discountValue).toLocaleString('vi-VN')}₫`
                            : `Giảm ${Number(voucher.discountValue).toLocaleString('vi-VN')}₫`}
                        {voucher.validTo
                          ? ` • ${isEn ? 'Exp' : 'HSD'} ${new Date(voucher.validTo).toLocaleDateString('vi-VN')}`
                          : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(voucher.code)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold transition-colors cursor-pointer"
                      >
                        {copiedCode === voucher.code ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>{isEn ? 'Copied' : 'Đã sao chép'}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>{isEn ? 'Copy' : 'Sao chép'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Header: Kết quả tìm kiếm & Điều khiển bên phải */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 ref={resultsHeading} className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                    {selectedAreas.length > 0
                      ? `${t.pageTitleAreaPrefix} ${selectedAreas.map((a) => ({
                          'Sơn Trà': t.areas.sonTra,
                          'Mỹ Khê': t.areas.myKhe,
                          'Bãi Rạng': t.areas.baiRang,
                          'Non Nước': t.areas.nonNuoc,
                        }[a] || a)).join(', ')}`
                      : t.pageTitle}
                  </h1>
                </div>

                {/* Top-Right Controls: Clean Sort Dropdown without prefix */}
                <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                  <div className="relative" ref={sortDropdownRef}>
                    <button
                      type="button"
                      onClick={() => setIsSortOpen((prev) => !prev)}
                      aria-haspopup="listbox"
                      aria-expanded={isSortOpen}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 cursor-pointer border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-colors focus:outline-hidden min-h-[32px]"
                    >
                      <span className="text-slate-900 font-semibold">{currentSortLabel}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isSortOpen ? 'rotate-180 text-slate-600' : ''}`} />
                    </button>

                    {isSortOpen && (
                      <div
                        role="listbox"
                        className="absolute right-0 top-full mt-1.5 w-44 bg-white rounded-xl border border-slate-200/90 shadow-lg py-1.5 z-30 animate-in fade-in zoom-in-95 duration-100" /* taste-skill-ignore */
                      >
                        {SORT_OPTIONS.map((opt) => {
                          const isSelected = opt.value === sortBy;
                          const label = isEn ? opt.labelEn : opt.labelVi;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                if (sortBy !== opt.value) revealResults();
                                setSortBy(opt.value);
                                setIsSortOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3.5 py-2 text-xs text-left transition-colors cursor-pointer min-h-[32px] ${
                                isSelected
                                  ? 'font-bold text-sky-900 bg-sky-50/70'
                                  : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                              }`}
                            >
                              <span>{label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-sky-700 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>


            {/* AI Search / Nearby quick bar (signed-in customers) */}
            {isAuthenticated && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void handleAiSearch()}
                    className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <SearchIcon className="w-3.5 h-3.5" />
                    <span>{aiLoading ? (isEn ? 'Searching...' : 'Đang tìm...') : (isEn ? 'AI Smart Search' : 'Tìm thông minh AI')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={handleNearbySearch}
                    className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-sky-700" />
                    <span>{isEn ? 'Near me' : 'Gần tôi'}</span>
                  </button>
                </div>

                {aiResult && aiModeLabel && (
                  <div className="flex items-center gap-2 text-xs text-slate-700">
                    <span className="font-semibold">{aiModeLabel}</span>
                    <span className="text-slate-500 tabular-nums">({aiResult.candidates.length})</span>
                    <button
                      type="button"
                      onClick={() => { setAiResult(null); setAiModeLabel(null); }}
                      className="text-sky-700 font-semibold hover:underline cursor-pointer"
                    >
                      {isEn ? 'Clear' : 'Quay lại lọc thường'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* AI Search / Nearby Results Override */}
            {aiResult && (
              <div className="mb-5 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 space-y-3">
                {aiResult.candidates.length === 0 ? (
                  <p className="text-sm text-slate-600 text-center py-4">
                    {isEn ? 'No matching AI results found.' : 'Không tìm thấy trải nghiệm phù hợp với yêu cầu này.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {aiResult.candidates.map((cand) => {
                      const s = cand.service;
                      const checked = compareIds.includes(s.id);
                      const price = cand.minimumPartyTotal ?? s.options?.[0]?.partyTotal ?? s.options?.[0]?.unitPrice;
                      return (
                        <div
                          key={s.id}
                          onClick={() => navigate(`/tour/${s.id}`)}
                          className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-2.5 cursor-pointer hover:border-sky-400 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900 line-clamp-1">{s.name}</span>
                            {cand.distanceKm != null && (
                              <span className="text-xs font-mono text-sky-700 shrink-0 tabular-nums">
                                {cand.distanceKm.toFixed(1)} km
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                              {price != null ? `${Number(price).toLocaleString('vi-VN')} ₫` : '—'}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => toggleCompare(s.id, e)}
                              className={`h-7 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                checked
                                  ? 'bg-sky-700 border-sky-700 text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <Scale className="w-3 h-3" />
                              <span>{checked ? (isEn ? 'Added' : 'Đã chọn') : (isEn ? 'Compare' : 'So sánh')}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* List of Traveloka-Style Horizontal Cards */}
            {isLoading ? (
              <div className="space-y-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col sm:flex-row gap-4 h-56">
                    <div className="w-full sm:w-64 bg-slate-200/80 rounded-xl"></div>
                    <div className="flex-1 space-y-3 py-2">
                      <div className="h-5 bg-slate-200/80 rounded-md w-3/4"></div>
                      <div className="h-4 bg-slate-200/80 rounded-md w-1/2"></div>
                      <div className="h-4 bg-slate-200/80 rounded-md w-full"></div>
                    </div>
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="bg-white rounded-2xl border border-rose-200/80 p-10 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900">{loadError}</p>
                <button
                  type="button"
                  onClick={() => setRetryNonce((n) => n + 1)}
                  className="inline-flex items-center justify-center px-4 h-10 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  {isEn ? 'Retry' : 'Thử lại'}
                </button>
              </div>
            ) : filteredServices.length > 0 ? (
              <div className="space-y-4">
                {paginatedServices.map((service) => {
                  const isSaved = isInWishlist(service.id);

                  return (
                    <article
                      key={service.id}
                      data-ui="traveloka-experience-card"
                      onClick={() => navigate(getTourUrl(service))}
                      className="group bg-white rounded-2xl border border-slate-200/90 hover:border-sky-400 transition-colors duration-150 flex flex-col sm:flex-row overflow-hidden cursor-pointer"
                    >
                      {/* Left: Image / Video Preview Box (~280px) */}
                      <div className="relative w-full sm:w-64 md:w-72 h-48 sm:h-auto shrink-0 overflow-hidden bg-slate-100">
                        {service.videoUrl ? (
                          <SmartPreviewVideo
                            videoUrl={service.videoUrl}
                            posterUrl={service.imageUrl}
                            fallbackPosterUrl={FALLBACK_CARD_IMAGE}
                            posterCropOptions={{ aspectRatio: '3:2', crop: 'fill', gravity: 'auto' }}
                            alt={(language === 'en' && service.nameEn) ? service.nameEn : service.name}
                            mode="hover-or-tap"
                            showPreviewBadge
                            manualPlayLabel={isEn ? 'Preview service video' : 'Xem trước video dịch vụ'}
                            className="w-full h-full"
                          />
                        ) : (
                          <img
                            src={service.imageUrl}
                            alt={(language === 'en' && service.nameEn) ? service.nameEn : service.name}
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_CARD_IMAGE;
                            }}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                          />
                        )}
                        
                        {/* Flash Sale discount + countdown badge */}
                        {service.hasFlashSale && (
                          <FlashSaleThumbnailBadge
                            discountPercent={service.flashSalePercent}
                            endTime={service.flashSaleEndTime}
                            className="absolute top-2.5 left-2.5 z-10 max-w-[calc(100%-3.25rem)]"
                          />
                        )}
                        {/* Wishlist Heart */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            toggleWishlist(service.id, (language === 'en' && service.nameEn) ? service.nameEn : service.name);
                          }}
                          className="absolute top-2.5 right-2.5 p-1.5 rounded-full text-white hover:scale-110 active:scale-95 transition-transform cursor-pointer z-10"
                          aria-label={isEn ? "Save to wishlist" : "Yêu thích trải nghiệm"}
                        >
                          <Heart className={`w-5 h-5 transition-colors ${isSaved ? 'text-rose-500 fill-rose-500' : 'text-white stroke-[2.2]'}`} />
                        </button>
                      </div>

                      {/* Middle: Details & Features */}
                      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
                        <div>
                          
                          {/* Title */}
                          <h2 className="text-base sm:text-lg font-bold text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-2 leading-snug">
                            {(language === 'en' && service.nameEn) ? service.nameEn : service.name}
                          </h2>

                          {/* Rating & Review Count (Honest state: hides fake 5.0 when 0 reviews) */}
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            {service.reviewCount > 0 ? (
                              <>
                                <div className="inline-flex items-center gap-1 bg-sky-50 text-sky-800 px-2 py-0.5 rounded-md font-bold text-[13px] tabular-nums">
                                  <Star className="w-3.5 h-3.5 fill-sky-700 text-sky-700" />
                                  <span>{service.rating.toFixed(1)} / 5</span>
                                </div>
                                <span className="text-[13px] font-semibold text-slate-700">{getRatingTierLabel(service.rating, isEn)}</span>
                                <span className="text-[13px] text-slate-600 tabular-nums font-medium">({service.reviewCount} {t.reviewsCount})</span>
                              </>
                            ) : (
                              <span className="text-slate-500 text-[12px] font-medium">
                                {isEn ? 'No reviews yet' : 'Chưa có đánh giá'}
                              </span>
                            )}
                            {isPublicBadgeVisible(service.vendorBadgeTier) && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-semibold border ${
                                  normalizeBadgeTier(service.vendorBadgeTier) === 'TOP_RATED'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                              >
                                {isEn
                                  ? (normalizeBadgeTier(service.vendorBadgeTier) === 'TOP_RATED' ? 'Top Partner' : 'Verified')
                                  : getBadgeTierLabel(service.vendorBadgeTier)}
                              </span>
                            )}
                          </div>

                          {/* Location & Duration */}
                          <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600 mt-2 font-medium">
                            <span className="flex items-center gap-1 font-semibold text-slate-800">
                              <MapPin className="w-3.5 h-3.5 text-sky-700" />
                              <span>{service.location}</span>
                            </span>
                            {service.duration && <>
                              <span>•</span>
                              <span className="flex items-center gap-1 text-slate-500">
                                <Clock className="w-3.5 h-3.5 text-slate-500" />
                                {service.duration}
                              </span>
                            </>}
                          </div>

                          {/* Short Description (Cleaned of internal dev audit notes) */}
                          {service.description && (
                            <p className="text-[13px] text-slate-600 line-clamp-2 leading-relaxed mt-2">
                              {cleanServiceDescription(service.description)}
                            </p>
                          )}

                          {service.hasPhotos && (
                            <div className="flex flex-wrap items-center gap-3 mt-3">
                              <span className="inline-flex items-center gap-1.5 text-slate-600 text-[13px] font-medium">
                                <Camera className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                {t.freePhotos}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Commercial Pricing & Action Box (Traveloka Style) */}
                      <div className="p-4 sm:p-5 sm:border-l sm:border-slate-100 flex flex-col justify-between items-start w-full sm:w-60 shrink-0 bg-slate-50/50 sm:bg-transparent">
                        
                        {/* Price Display (Honest Primary Flash Sale Price + Tasteful Shop Voucher Pill) */}
                        <div className="text-left w-full">
                          {service.strikethroughPrice && service.strikethroughPrice > service.effectivePrice && (
                            <p className="text-[13px] text-slate-500 line-through tabular-nums font-medium">
                              {service.strikethroughPrice.toLocaleString('vi-VN')} ₫
                            </p>
                          )}
                          <p className="text-xl sm:text-2xl font-black text-[#991b1b] tabular-nums tracking-tight">
                            {service.effectivePrice.toLocaleString('vi-VN')} ₫
                          </p>
                          <p className="text-[12px] text-slate-600 mt-0.5">
                            {t.perGuest} <span className="text-emerald-700 font-medium">{t.insuranceIncluded}</span>
                          </p>

                          {/* Second Badge: Compact Shop Voucher Pill + Estimated Price when eligible */}
                          {service.bestVendorVoucher && (
                            <div className="mt-2.5 pt-2 border-t border-slate-200/70 space-y-1">
                              <button
                                type="button"
                                onClick={(e) => handleCopyCode(service.bestVendorVoucher!.code, e)}
                                aria-label={isEn ? 'Click to copy shop code' : 'Nhấn để sao chép mã giảm giá'}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-300/80 text-amber-900 text-[11px] font-bold transition-colors max-w-full cursor-pointer"
                              >
                                <Tag className="w-3 h-3 text-amber-600 shrink-0" />
                                <span className="truncate">
                                  {copiedCode === service.bestVendorVoucher.code
                                    ? (isEn ? `Copied ${service.bestVendorVoucher.code}` : `Đã chép ${service.bestVendorVoucher.code}`)
                                    : (isEn ? service.bestVendorVoucher.shortLabelEn : service.bestVendorVoucher.shortLabelVi)}
                                </span>
                              </button>
                              {service.bestVendorVoucher.estimatedAfterVoucherPrice != null ? (
                                <p className="text-xs text-emerald-700 font-semibold tabular-nums leading-snug">
                                  {isEn
                                    ? `Est. ${service.bestVendorVoucher.estimatedAfterVoucherPrice.toLocaleString('vi-VN')} ₫ w/ code`
                                    : `Còn ~${service.bestVendorVoucher.estimatedAfterVoucherPrice.toLocaleString('vi-VN')} ₫ khi áp mã`}
                                </p>
                              ) : (service.bestVendorVoucher.conditionLabelVi || service.bestVendorVoucher.conditionLabelEn) ? (
                                <p className="text-[11px] text-slate-500 font-medium leading-snug">
                                  {isEn
                                    ? `Applies on orders ${service.bestVendorVoucher.conditionLabelEn}`
                                    : `Áp dụng cho ${service.bestVendorVoucher.conditionLabelVi}`}
                                </p>
                              ) : null}
                            </div>
                          )}
                        </div>

                        {/* CTA Button */}
                        <div className="w-full mt-3 sm:mt-0 space-y-2">
                          <button
                            type="button"
                            className="w-full py-2.5 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold text-[13px] sm:text-sm flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] cursor-pointer relative z-10"
                          >
                            <span>{t.selectBtn}</span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                          {isAuthenticated && (
                            <button
                              type="button"
                              onClick={(e) => toggleCompare(service.id, e)}
                              className={`w-full h-8 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer relative z-10 ${
                                compareIds.includes(service.id)
                                  ? 'bg-sky-50 border-sky-400 text-sky-900'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                              }`}
                            >
                              <Scale className="w-3.5 h-3.5" />
                              <span>
                                {compareIds.includes(service.id)
                                  ? (isEn ? 'Selected to compare' : 'Đã chọn so sánh')
                                  : (isEn ? 'Compare' : 'So sánh')}
                              </span>
                            </button>
                          )}
                        </div>

                      </div>

                    </article>
                  );
                })}

                {/* Pagination Controls (Clean whitespace separation, no fake hairline) */}
                {totalPages > 1 && (
                  <div className="mt-8 pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <span className="text-[13px] text-slate-500 font-medium">
                      {t.showing} <strong className="text-slate-800 font-semibold tabular-nums">{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredServices.length)}</strong> {t.outOf} <strong className="text-slate-800 font-semibold tabular-nums">{filteredServices.length}</strong> {t.experiencesUnit}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={currentPage === 1}
                        onClick={() => {
                          setCurrentPage((p) => Math.max(1, p - 1));
                          window.scrollTo({ top: 120, behavior: 'smooth' });
                        }}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>{t.prev}</span>
                      </button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => {
                            setCurrentPage(p);
                            window.scrollTo({ top: 120, behavior: 'smooth' });
                          }}
                          className={`w-8 h-8 rounded-xl text-[13px] font-bold tabular-nums transition-colors cursor-pointer ${
                            currentPage === p
                              ? 'bg-sky-700 text-white'
                              : 'text-slate-700 hover:bg-slate-100 border border-slate-200'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={currentPage === totalPages}
                        onClick={() => {
                          setCurrentPage((p) => Math.min(totalPages, p + 1));
                          window.scrollTo({ top: 120, behavior: 'smooth' });
                        }}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <span>{t.next}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Empty state */
              <div className="bg-white rounded-2xl border border-slate-200/90 p-12 text-center">
                <div className="flex items-center justify-center mx-auto mb-3 text-slate-400">
                  <SearchIcon className="w-10 h-10" />
                </div>
                <h3 className="font-bold text-base text-slate-900 mb-1">
                  {t.emptyTitle}
                </h3>
                <p className="text-[13px] text-slate-500 max-w-sm mx-auto mb-4">
                  {t.emptyDesc}
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 rounded-xl bg-sky-700 text-white text-[13px] font-bold hover:bg-sky-800 transition-colors cursor-pointer"
                >
                  {t.clearFiltersBtn}
                </button>
              </div>
            )}

          </main>

        </div>

      </div>

      {/* Floating Compare Bar */}
      {isAuthenticated && compareIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl border border-slate-700 flex items-center gap-3 text-xs">
          <Scale className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-semibold tabular-nums">
            {isEn
              ? `${compareIds.length}/4 selected`
              : `Đã chọn ${compareIds.length}/4 dịch vụ`}
          </span>
          <button
            type="button"
            disabled={compareIds.length < 2}
            onClick={() => setShowCompareModal(true)}
            className="h-8 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
          >
            {isEn ? 'Compare now' : 'So sánh ngay'}
          </button>
          <button
            type="button"
            onClick={() => setCompareIds([])}
            aria-label={isEn ? 'Clear selection' : 'Xóa chọn'}
            className="w-8 h-8 rounded-xl hover:bg-slate-800 inline-flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showCompareModal && compareIds.length >= 2 && (
        <ServiceCompareModal
          serviceIds={compareIds}
          partySize={guests ?? 1}
          language={language}
          onClose={() => setShowCompareModal(false)}
        />
      )}

    </div>
  );
}
