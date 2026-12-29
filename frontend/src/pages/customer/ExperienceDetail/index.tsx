import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { isAxiosError } from 'axios';
import { Link, useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import {
  Clock,
  MapPin,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  X,
  SearchX,
  Heart,
  Star,
  Minus,
  Plus,
  ShoppingCart,
  MessageSquare,
  MessageCircle,
  User,
  Zap,
  Tag,
  Calendar,
  CloudSun,
  Sun,
  Cloud,
  CloudFog,
  CloudDrizzle,
  CloudRain,
  CloudSnow,
  CloudLightning,
  Layers,
  Play,
  Flag,
} from 'lucide-react';
import { useCartStore } from '../../../store/useCartStore';
import { useWishlistStore } from '../../../store/useWishlistStore';
import { useLanguageStore } from '../../../store/useLanguageStore';
import { NotFoundPage } from '../../shared/NotFoundPage';
import { useAuthStore } from '../../../store/useAuthStore';
import { toast } from '../../../store/useToastStore';
import { buildUnauthenticatedAuthState } from '../../../services/sessionEvents';
import {
  serviceCatalogService,
  getOrCreateGuestSessionId,
} from '../../../services/serviceCatalogService';
import { AdvanceSafetyCard, type AdvanceSafetyState } from '../../../components/customer/AdvanceSafetyCard';
import { apiClient } from '../../../services/apiClient';
import type { WeatherInfoDto } from '../../../types/weather';
import { reviewService, type ReviewResponse } from '../../../services/reviewService';
import { SEOHead } from '../../../components/common/SEOHead';
import { CalendarDatePicker } from '../../../components/common/CalendarDatePicker';
import { getSiteOrigin } from '../../../utils/seo';
import { resolveBestFlashSale, resolveServicePromotion } from '../../../utils/servicePromotion';
import {
  getDetailMainImageUrl,
  getDetailTileImageUrl,
  getLightboxImageUrl,
  getCloudinarySrcSet,
  FALLBACK_CARD_IMAGE,
  FALLBACK_HERO_IMAGE,
} from '../../../utils/imageOptimizer';
import {
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryVideoUrl,
} from '../../../utils/videoOptimizer';
import type { ServiceDetailDto, ServiceOptionDto, StructuredSlotDto } from '../../../types/service';
import { cleanServiceDescription, getServiceDurationMinutes } from '../../../data/serviceDurations';

const weatherConditions = [
  { codes: [0], icon: Sun, vi: 'Trời nắng', en: 'Clear' },
  { codes: [1, 2], icon: CloudSun, vi: 'Có mây', en: 'Partly cloudy' },
  { codes: [3], icon: Cloud, vi: 'Nhiều mây', en: 'Overcast' },
  { codes: [45, 48], icon: CloudFog, vi: 'Có sương mù', en: 'Foggy' },
  { codes: [51, 53, 55, 56, 57], icon: CloudDrizzle, vi: 'Mưa phùn', en: 'Drizzle' },
  { codes: [61, 63, 65, 66, 67, 80, 81, 82], icon: CloudRain, vi: 'Có mưa', en: 'Rainy' },
  { codes: [71, 73, 75, 77, 85, 86], icon: CloudSnow, vi: 'Có tuyết', en: 'Snowy' },
  { codes: [95, 96, 99], icon: CloudLightning, vi: 'Mưa dông', en: 'Thunderstorms' },
];

function CurrentWeather({ lat, lng }: { lat?: number; lng?: number }) {
  const language = useLanguageStore(state => state.language);
  const [code, setCode] = useState<number>();

  useEffect(() => {
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)
      || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;

    const controller = new AbortController();
    const { signal } = controller;
    apiClient.get<WeatherInfoDto>('/weather/current', { params: { lat, lng }, signal })
      .then(({ data }) => {
        if (!signal.aborted && data && !data.stale) setCode(data.weather?.weatherCode);
      })
      .catch(() => {
        if (!signal.aborted) setCode(undefined);
      });
    return () => controller.abort();
  }, [lat, lng]);

  const condition = code == null ? undefined : weatherConditions.find(item => item.codes.includes(code));
  if (!condition) return <span>{language === 'en' ? 'Not available' : 'Chưa cập nhật'}</span>;
  const Icon = condition.icon;
  return (
    <span className="inline-flex items-center gap-1.5 text-slate-500">
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      {language === 'en' ? condition.en : condition.vi}
    </span>
  );
}

export function ExperienceDetail() {
  const { id } = useParams<{ id: string }>();
  return <ExperienceDetailPage key={id} id={id} />;
}

function ExperienceDetailPage({ id }: { id: string | undefined }) {
  const { language } = useLanguageStore();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const editCartItemId = searchParams.get('editCartItemId');

  const [service, setService] = useState<ServiceDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(id));
  const [loadError, setLoadError] = useState<'not-found' | 'unavailable' | null>(id ? null : 'not-found');
  const [detailRetry, setDetailRetry] = useState(0);

  // Booking selections
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [detailEpoch, setDetailEpoch] = useState<number>(0);
  const [isOptionPickerOpen, setIsOptionPickerOpen] = useState<boolean>(false);
  const optionPickerRef = useRef<HTMLDivElement>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [isDatePickerOpen, setIsDatePickerOpen] = useState<boolean>(false);
  const datePickerRef = useRef<HTMLDivElement>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [qty, setQty] = useState<number>(1);
  const [participantsCount, setParticipantsCount] = useState<number>(1);
  const [isWaiverChecked, setIsWaiverChecked] = useState<boolean>(false);
  const [isAdding, setIsAdding] = useState<boolean>(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (optionPickerRef.current && !optionPickerRef.current.contains(e.target as Node)) {
        setIsOptionPickerOpen(false);
      }
      if (datePickerRef.current && !datePickerRef.current.contains(e.target as Node)) {
        setIsDatePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const addItem = useCartStore((state) => state.addItem);
  const updateCartItem = useCartStore((state) => state.updateCartItem);
  const cartItems = useCartStore((state) => state.items);

  const editingCartItem = useMemo(() => {
    return editCartItemId ? cartItems.find((i) => i.id === editCartItemId) || null : null;
  }, [editCartItemId, cartItems]);

  useEffect(() => {
    if (editingCartItem) {
      if (editingCartItem.quantity > 0) setQty(editingCartItem.quantity);
      if (editingCartItem.participantsCount && editingCartItem.participantsCount > 0) {
        setParticipantsCount(editingCartItem.participantsCount);
      } else if (editingCartItem.quantity > 0) {
        setParticipantsCount(editingCartItem.quantity);
      }
      if (editingCartItem.optionId) setSelectedOptionId(editingCartItem.optionId);
      if (editingCartItem.selectedDate || editingCartItem.date) {
        setSelectedDate(editingCartItem.selectedDate || editingCartItem.date);
      }
      if (editingCartItem.slotId) {
        setSelectedSlotId(editingCartItem.slotId);
      }
    }
  }, [editingCartItem]);

  const { toggleWishlist, isInWishlist } = useWishlistStore();

  // Gallery slider state for the large main image (Seamless Infinite Carousel)
  const [trackIndex, setTrackIndex] = useState<number>(1);
  const [isTransitioning, setIsTransitioning] = useState<boolean>(true);
  const [isHoveringGallery] = useState<boolean>(false);

  // Lightbox Modal state for full-screen image or video preview
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [lightboxIndex, setLightboxIndex] = useState<number>(0);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState<boolean>(false);
  const [videoModalError, setVideoModalError] = useState<boolean>(false);
  const [videoRetryNonce, setVideoRetryNonce] = useState<number>(0);
  const [reviewPreviewUrl, setReviewPreviewUrl] = useState<string | null>(null);

  const handleOpenLightbox = (index: number) => {
    setIsVideoModalOpen(false);
    setLightboxIndex(index);
    setIsLightboxOpen(true);
  };

  // Fetch Service Detail from Backend API (Zero Mock Data)
  useEffect(() => {
    if (!id) return;

    let isMounted = true;
    setIsLoading(true);
    setLoadError(null);

    serviceCatalogService
      .getServiceDetail(id, { sessionId: getOrCreateGuestSessionId() })
      .then((data) => {
        if (!isMounted) return;

        setService(data);

        // Preserve current or editing cart item's option if still valid across locale changes
        setSelectedOptionId((prev) => {
          if (prev && data.options?.some((o) => o.id === prev)) {
            return prev;
          }
          return editingCartItem?.optionId && data.options?.some((o) => o.id === editingCartItem.optionId)
            ? editingCartItem.optionId
            : (data.options && data.options.length > 0 ? data.options[0].id : null);
        });
        setDetailEpoch((n) => n + 1);
      })
      .catch((err) => {
        console.warn('[ExperienceDetail] Lỗi nạp dịch vụ từ BE:', err);
        if (!isMounted) return;
        setService(null);
        setLoadError(isAxiosError(err) && err.response?.status === 404 ? 'not-found' : 'unavailable');
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [id, language, editingCartItem?.optionId, detailRetry]);

  // Fetch slots once when service resolves or user changes selected option
  useEffect(() => {
    const targetServiceId = service?.id;
    if (!targetServiceId) return;

    let isMounted = true;
    serviceCatalogService
      .getServiceSlots(targetServiceId, { optionId: selectedOptionId || undefined })
      .then((slots) => {
        if (!isMounted) return;
        setService((prev) => (prev ? { ...prev, slots } : prev));
        if (slots && slots.length > 0) {
          const editMatchedSlot = editingCartItem?.slotId
            ? slots.find((s) => s.slotId === editingCartItem.slotId)
            : undefined;
          const chosenSlot =
            editMatchedSlot ||
            slots.find((s) => s.bookable && s.availableCapacity > 0) ||
            slots[0];
          setSelectedDate(chosenSlot.date);
          setSelectedSlotId(chosenSlot.slotId);
        } else {
          setSelectedDate('');
          setSelectedSlotId(null);
        }
      })
      .catch((err) => {
        console.warn('[ExperienceDetail] Lỗi cập nhật slot theo option:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [service?.id, selectedOptionId, editingCartItem?.slotId, detailEpoch]);

  // Customer Reviews state & fetch effect using resolved service.id (UUID)
  const [reviews, setReviews] = useState<ReviewResponse[]>([]);
  const reviewTargetId = service?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(service.id) ? service.id : null;
  const [isLoadingReviews, setIsLoadingReviews] = useState<boolean>(Boolean(reviewTargetId));
  const [isLoadingMoreReviews, setIsLoadingMoreReviews] = useState<boolean>(false);
  const [reviewPage, setReviewPage] = useState<number>(0);
  const [reviewsTotal, setReviewsTotal] = useState<number>(0);
  const [slotSafety, setSlotSafety] = useState<AdvanceSafetyState>({
    loading: false,
    level: null,
    isBlocked: false,
    reason: '',
    error: null,
  });
  const isWeatherBlocked = slotSafety.isBlocked;
  const [reviewStarFilter, setReviewStarFilter] = useState<number | null>(null);
  const [reviewSortOrder, setReviewSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [reviewVisibleCount, setReviewVisibleCount] = useState<number>(10);

  // Flag review modal state
  const [flaggingReviewId, setFlaggingReviewId] = useState<string | null>(null);
  const [flagReasonPreset, setFlagReasonPreset] = useState<string>('Ngôn từ không phù hợp');
  const [flagCustomReason, setFlagCustomReason] = useState<string>('');
  const [isSubmittingFlag, setIsSubmittingFlag] = useState<boolean>(false);

  const FLAG_REASON_PRESETS = [
    { vi: 'Ngôn từ không phù hợp', en: 'Inappropriate language' },
    { vi: 'Nội dung spam / quảng cáo', en: 'Spam or advertising' },
    { vi: 'Thông tin sai sự thật', en: 'False or misleading information' },
    { vi: 'Lý do khác', en: 'Other reason' },
  ];

  const handleOpenFlagModal = (reviewId: string) => {
    if (!isAuthenticated) {
      navigate('/auth', { state: buildUnauthenticatedAuthState(location) });
      return;
    }
    setFlagReasonPreset('Ngôn từ không phù hợp');
    setFlagCustomReason('');
    setFlaggingReviewId(reviewId);
  };

  const handleSubmitFlag = async () => {
    if (!flaggingReviewId) return;
    const isOther = flagReasonPreset === 'Lý do khác';
    const finalReason = (isOther ? flagCustomReason.trim() : flagReasonPreset).slice(0, 255);
    if (!finalReason) {
      toast.error(language === 'en' ? 'Please enter a reason.' : 'Vui lòng nhập lý do báo cáo.');
      return;
    }
    setIsSubmittingFlag(true);
    try {
      await reviewService.flagReview(flaggingReviewId, finalReason);
      setReviews((prev) =>
        prev.map((r) => (r.id === flaggingReviewId ? { ...r, isFlagged: true } : r))
      );
      setFlaggingReviewId(null);
      toast.success(
        language === 'en'
          ? 'Review reported for moderation.'
          : 'Đã gửi báo cáo đánh giá để kiểm duyệt.'
      );
    } catch {
      toast.error(
        language === 'en'
          ? 'Could not report this review. Please try again.'
          : 'Không thể gửi báo cáo đánh giá. Vui lòng thử lại.'
      );
    } finally {
      setIsSubmittingFlag(false);
    }
  };

  useEffect(() => {
    if (!reviewTargetId) return;

    let isMounted = true;
    setReviewPage(0);
    setReviewStarFilter(null);
    setReviewSortOrder('newest');
    setReviewVisibleCount(10);
    setIsLoadingReviews(true);
    reviewService.getServiceReviews(reviewTargetId, 0, 100)
      .then((res) => {
        if (isMounted) {
          setReviews(res.content || []);
          setReviewsTotal(res.totalElements || (res.content ? res.content.length : 0));
        }
      })
      .catch((err) => {
        console.warn('[ExperienceDetail] Không thể tải đánh giá từ server:', err);
        if (isMounted) {
          setReviews([]);
          setReviewsTotal(0);
        }
      })
      .finally(() => {
        if (isMounted) setIsLoadingReviews(false);
      });

    return () => {
      isMounted = false;
    };
  }, [reviewTargetId]);

  const reviewStarCounts = useMemo(() => {
    const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviews.forEach((r) => {
      const star = Math.round(Number(r.rating) || 0);
      if (star >= 1 && star <= 5) counts[star] += 1;
    });
    return counts;
  }, [reviews]);

  const filteredAndSortedReviews = useMemo(() => {
    const base = reviewStarFilter === null
      ? [...reviews]
      : reviews.filter((r) => Math.round(Number(r.rating) || 0) === reviewStarFilter);
    base.sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return reviewSortOrder === 'newest' ? tb - ta : ta - tb;
    });
    return base;
  }, [reviews, reviewStarFilter, reviewSortOrder]);

  const visibleReviews = useMemo(
    () => filteredAndSortedReviews.slice(0, reviewVisibleCount),
    [filteredAndSortedReviews, reviewVisibleCount]
  );

  const handleLoadMoreReviews = async () => {
    if (!reviewTargetId || isLoadingMoreReviews || reviews.length >= reviewsTotal) return;
    const nextPage = reviewPage + 1;
    setIsLoadingMoreReviews(true);
    try {
      const res = await reviewService.getServiceReviews(reviewTargetId, nextPage, 10);
      const nextItems = res.content || [];
      setReviews((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...nextItems.filter((r) => !seen.has(r.id))];
      });
      setReviewPage(nextPage);
      if (typeof res.totalElements === 'number') {
        setReviewsTotal(res.totalElements);
      }
    } catch {
      toast.error(
        language === 'en'
          ? 'Could not load more reviews.'
          : 'Không thể tải thêm đánh giá.'
      );
    } finally {
      setIsLoadingMoreReviews(false);
    }
  };

  // Auto-normalize Canonical URL: redirect /experience/* or /tour/<uuid> to /tour/<slug>
  useEffect(() => {
    if (!service) return;
    const currentPath = window.location.pathname;
    const targetSlug = service.slug || service.id;
    if (targetSlug && (currentPath.startsWith('/experience/') || currentPath !== `/tour/${targetSlug}`)) {
      navigate(`/tour/${targetSlug}`, { replace: true });
    }
  }, [service, navigate]);

  // Schema.org JSON-LD Structured Data
  const jsonLd = useMemo(() => {
    if (!service) return undefined;
    const siteOrigin = getSiteOrigin();
    const primaryImg = service.imageUrls?.[0] || `${siteOrigin}/logo192.png`;
    const tourSlug = service.slug || service.id;
    const tourUrl = `${siteOrigin}/tour/${encodeURIComponent(tourSlug)}`;
    const promo = resolveServicePromotion({
      price: Number(service.price) || 0,
      flashSales: service.flashSales,
      vendorPromotions: service.vendorPromotions,
    });
    const hasBookableSlot =
      Array.isArray(service.slots) && service.slots.length > 0
        ? service.slots.some((s) => s.bookable && s.availableCapacity > 0)
        : false;
    const vnParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const vnToday = `${vnParts.find((p) => p.type === 'year')?.value ?? ''}-${vnParts.find((p) => p.type === 'month')?.value ?? ''}-${vnParts.find((p) => p.type === 'day')?.value ?? ''}`;

    return [
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        '@id': `${tourUrl}#product`,
        name: service.name,
        description: service.description || service.name,
        image: service.imageUrls?.length ? service.imageUrls : [primaryImg],
        offers: {
          '@type': 'Offer',
          url: tourUrl,
          priceCurrency: 'VND',
          price: promo.effectivePrice,
          availability: hasBookableSlot ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          validFrom: vnToday,
        },
        ...((service.reviewCount ?? 0) > 0 && (service.averageRating ?? 0) > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: service.averageRating,
                reviewCount: service.reviewCount,
                bestRating: '5',
                worstRating: '1',
              },
            }
          : {}),
        brand: {
          '@type': 'Brand',
          name: service.businessName || 'DANASEA',
        },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'TouristTrip',
        '@id': `${tourUrl}#touristtrip`,
        name: service.name,
        description: service.description || service.name,
        touristType: ['Sports Enthusiast', 'Nature Lover', 'Adventure Seeker'],
        provider: {
          '@type': 'Organization',
          name: service.businessName || 'DANASEA',
          url: siteOrigin,
        },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: language === 'en' ? 'Home' : 'Trang chủ',
            item: `${siteOrigin}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: language === 'en' ? 'Explore' : 'Khám phá',
            item: `${siteOrigin}/explore`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: service.name,
            item: tourUrl,
          },
        ],
      },
    ];
  }, [service, language]);

  // Derived selected option
  const selectedOption: ServiceOptionDto | undefined = useMemo(() => {
    if (!service || !service.options) return undefined;
    return service.options.find((opt) => opt.id === selectedOptionId) || service.options[0];
  }, [service, selectedOptionId]);

  // Unique dates from slots
  const availableDates: string[] = useMemo(() => {
    if (!service || !service.slots || service.slots.length === 0) return [];
    const dateSet = new Set<string>();
    service.slots.forEach((s) => dateSet.add(s.date));
    return Array.from(dateSet).sort();
  }, [service]);

  // Slots for the currently chosen date, deduplicated strictly by slotId (preserve concurrent slots)
  const slotsForSelectedDate: StructuredSlotDto[] = useMemo(() => {
    if (!service || !service.slots || !selectedDate) return [];
    const seenSlotIds = new Set<string>();
    const uniqueSlots: StructuredSlotDto[] = [];

    for (const slot of service.slots) {
      if (slot.date !== selectedDate) continue;
      if (seenSlotIds.has(slot.slotId)) continue;
      seenSlotIds.add(slot.slotId);
      uniqueSlots.push(slot);
    }

    return uniqueSlots;
  }, [service, selectedDate]);

  // Active slot object
  const activeSlot: StructuredSlotDto | undefined = useMemo(() => {
    if (!slotsForSelectedDate) return undefined;
    return slotsForSelectedDate.find((s) => s.slotId === selectedSlotId) || slotsForSelectedDate[0];
  }, [slotsForSelectedDate, selectedSlotId]);

  // Activity duration in minutes: strictly from live service.duration or active slot
  const activeSlotDuration = useMemo(() => {
    if (service?.duration && service.duration > 0) {
      return service.duration;
    }
    if (activeSlot?.startTime && activeSlot?.endTime) {
      const [startH, startM] = activeSlot.startTime.split(':').map(Number);
      const [endH, endM] = activeSlot.endTime.split(':').map(Number);
      const diff = (endH * 60 + endM) - (startH * 60 + startM);
      if (diff > 0) return diff;
    }
    return getServiceDurationMinutes(service?.duration);
  }, [activeSlot, service]);

  // Pricing & promotion calculation (supports option-specific Flash Sale + stackable Shop Voucher)
  const baseUnitPrice = selectedOption ? selectedOption.price : (service?.price || 0);
  const activePromotion = useMemo(
    () =>
      resolveServicePromotion({
        price: baseUnitPrice,
        flashSales: service?.flashSales,
        vendorPromotions: service?.vendorPromotions,
        optionId: selectedOption?.id ?? null,
      }),
    [baseUnitPrice, service?.flashSales, service?.vendorPromotions, selectedOption?.id]
  );
  const unitPrice = activePromotion.effectivePrice;
  const totalPrice = qty * unitPrice;
  const isPerPackage = selectedOption?.pricingUnit === 'PER_PACKAGE';
  const maxPaxPerPackage = isPerPackage ? Math.max(1, selectedOption?.maxPaxPerPackage || 1) : 1;
  const activeSlotCapacity = useMemo(() => {
    if (activeSlot && activeSlot.capacity > 0) return activeSlot.capacity;
    if (service?.capacity && service.capacity > 0) return service.capacity;
    const maxFromSlots = Math.max(
      0,
      ...(service?.slots ?? []).map((s) => Number(s.capacity) || 0)
    );
    return maxFromSlots > 0 ? maxFromSlots : null;
  }, [activeSlot, service?.capacity, service?.slots]);
  const maxPackageGuests = Math.max(1, qty * maxPaxPerPackage);
  const effectiveParticipants = isPerPackage
    ? Math.min(maxPackageGuests, Math.max(1, participantsCount))
    : qty;

  // Capacity validation & In-Cart Tracking
  const existingCartItem = useMemo(() => {
    if (editingCartItem) return null;
    if (!service || !activeSlot) return null;
    return cartItems.find(
      (item) => item.serviceId === service.id && item.slotId === activeSlot.slotId
    ) || null;
  }, [cartItems, service, activeSlot, editingCartItem]);

  const inCartQuantity = existingCartItem ? existingCartItem.quantity : 0;
  const slotCapacity = activeSlot ? activeSlot.availableCapacity : 0;
  const isSoldOut = activeSlot ? activeSlot.availableCapacity <= 0 : false;
  const remainingAddableCapacity = Math.max(0, slotCapacity - inCartQuantity);
  const isSlotFullInCart = inCartQuantity > 0 && remainingAddableCapacity <= 0;
  const maxSelectableQty = Math.max(1, remainingAddableCapacity);

  // Clamp qty and participantsCount when switching option, date, or slot
  useEffect(() => {
    if (remainingAddableCapacity > 0 && qty > remainingAddableCapacity) {
      setQty(remainingAddableCapacity);
    }
    const maxPax = isPerPackage ? Math.max(1, Math.min(qty, Math.max(1, remainingAddableCapacity)) * maxPaxPerPackage) : qty;
    if (participantsCount > maxPax) {
      setParticipantsCount(Math.max(1, maxPax));
    }
  }, [selectedOptionId, selectedDate, selectedSlotId, remainingAddableCapacity, isPerPackage, maxPaxPerPackage, qty, participantsCount]);

  // Vietnam timezone (+07:00) today string YYYY-MM-DD
  const todayVnIso = useMemo(() => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '';
    const m = parts.find((p) => p.type === 'month')?.value ?? '';
    const d = parts.find((p) => p.type === 'day')?.value ?? '';
    return `${y}-${m}-${d}`;
  }, []);

  const imageUrls = service?.imageUrls;
  const allImages: string[] = useMemo(() => {
    if (imageUrls && imageUrls.length > 0) {
      return imageUrls;
    }
    return [FALLBACK_HERO_IMAGE];
  }, [imageUrls]);

  // Infinite Carousel Slides Track: [cloneLast, ...allImages, cloneFirst]
  const slides = useMemo(() => {
    if (allImages.length <= 1) return allImages;
    return [allImages[allImages.length - 1], ...allImages, allImages[0]];
  }, [allImages]);

  // Sync track position when images list changes
  useEffect(() => {
    let enableFrame = 0;
    const resetFrame = requestAnimationFrame(() => {
      setTrackIndex(allImages.length > 1 ? 1 : 0);
      setIsTransitioning(false);
      enableFrame = requestAnimationFrame(() => setIsTransitioning(true));
    });
    return () => { cancelAnimationFrame(resetFrame); cancelAnimationFrame(enableFrame); };
  }, [allImages.length]);

  // Active Real Image Index (0..N-1) for dots, badge counter and thumbnail strip
  const activeRealIndex = useMemo(() => {
    if (allImages.length <= 1) return 0;
    return (trackIndex - 1 + allImages.length) % allImages.length;
  }, [trackIndex, allImages.length]);

  // Handle transition end for seamless infinite wrap-around
  const handleTransitionEnd = () => {
    if (allImages.length <= 1) return;
    if (trackIndex === slides.length - 1) {
      setIsTransitioning(false);
      setTrackIndex(1);
    } else if (trackIndex === 0) {
      setIsTransitioning(false);
      setTrackIndex(allImages.length);
    }
  };

  useEffect(() => {
    if (!isTransitioning) {
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsTransitioning(true);
        });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isTransitioning]);

  useEffect(() => {
    if (allImages.length <= 1 || isHoveringGallery) return;

    const timer = setInterval(() => {
      setTrackIndex((prev) => prev + 1);
    }, 4000);

    return () => clearInterval(timer);
  }, [allImages.length, isHoveringGallery]);

  // Keyboard navigation & body scroll lock for Image / Video Lightbox Modal
  useEffect(() => {
    if (!isLightboxOpen && !isVideoModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsLightboxOpen(false);
        setIsVideoModalOpen(false);
      }
      if (isLightboxOpen && e.key === 'ArrowLeft') {
        setLightboxIndex((prev) => (prev - 1 + allImages.length) % allImages.length);
      }
      if (isLightboxOpen && e.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev + 1) % allImages.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isLightboxOpen, isVideoModalOpen, allImages.length]);

  const handleAddToCart = () => {
    if (!service) return;
    if (!activeSlot) {
      toast.warning(language === 'en' ? 'Please select a departure time slot.' : 'Vui lòng chọn khung giờ khởi hành.');
      return;
    }
    if (isWeatherBlocked) {
      toast.error(
        slotSafety.reason ||
          (language === 'en'
            ? 'Booking is temporarily unavailable due to unsafe marine weather.'
            : 'Không thể đặt suất này do điều kiện thời tiết biển không an toàn.')
      );
      return;
    }
    if (isSlotFullInCart) {
      toast.warning(language === 'en' ? 'You have already added the maximum available spots for this slot to your cart.' : 'Bạn đã thêm tối đa số chỗ còn lại của ca này vào giỏ hàng.');
      return;
    }
    if (qty > remainingAddableCapacity) {
      toast.warning(language === 'en' ? `You can only add up to ${remainingAddableCapacity} ticket(s) for this slot.` : `Ca này chỉ còn có thể thêm tối đa ${remainingAddableCapacity} vé.`);
      return;
    }
    if (service.waiverRequired && !isWaiverChecked) {
      toast.warning(language === 'en' ? 'Please agree to the Safety Terms & Waiver before booking.' : 'Vui lòng đồng ý với Điều khoản an toàn & miễn trừ trách nhiệm trước khi đặt vé.');
      return;
    }

    setIsAdding(true);
    setTimeout(() => {
      if (editingCartItem) {
        updateCartItem(editingCartItem.id, {
          vendorId: service.vendorId,
          slotId: activeSlot.slotId,
          optionId: selectedOption?.id || activeSlot.optionId,
          optionName: selectedOption?.name,
          flashSaleId: activePromotion.flashSale?.flashSaleId,
          originalUnitPrice: activePromotion.strikethroughPrice ?? undefined,
          quantity: qty,
          participantsCount: effectiveParticipants,
          pricingUnit: selectedOption?.pricingUnit,
          maxPaxPerPackage: selectedOption?.maxPaxPerPackage,
          unitPrice: unitPrice,
          serviceName: `${service.name}${selectedOption ? ` (${selectedOption.name})` : ''}`,
          serviceNameEn: `${service.nameEn || service.name}${selectedOption ? ` (${selectedOption.name})` : ''}`,
          thumbnailUrl: (service.imageUrls && service.imageUrls.length > 0) ? service.imageUrls[0] : FALLBACK_CARD_IMAGE,
          date: activeSlot.date,
          timeSlot: `${activeSlot.startTime} - ${activeSlot.endTime}`,
          selectedDate: activeSlot.date,
        });
        setIsAdding(false);
        navigate('/cart');
        return;
      }

      addItem({
        serviceId: service.id,
        vendorId: service.vendorId,
        slotId: activeSlot.slotId,
        optionId: selectedOption?.id || activeSlot.optionId,
        optionName: selectedOption?.name,
        flashSaleId: activePromotion.flashSale?.flashSaleId,
        originalUnitPrice: activePromotion.strikethroughPrice ?? undefined,
        locationName: service.address || '',
        vendorName: service.businessName || '',
        quantity: qty,
        participantsCount: effectiveParticipants,
        pricingUnit: selectedOption?.pricingUnit,
        maxPaxPerPackage: selectedOption?.maxPaxPerPackage,
        unitPrice: unitPrice,
        serviceName: `${service.name}${selectedOption ? ` (${selectedOption.name})` : ''}`,
        serviceNameEn: `${service.nameEn || service.name}${selectedOption ? ` (${selectedOption.name})` : ''}`,
        thumbnailUrl: (service.imageUrls && service.imageUrls.length > 0) ? service.imageUrls[0] : FALLBACK_CARD_IMAGE,
        date: activeSlot.date,
        timeSlot: `${activeSlot.startTime} - ${activeSlot.endTime}`,
        selectedDate: activeSlot.date,
      });
      setIsAdding(false);
      setQty(1);
      setParticipantsCount(1);
    }, 400);
  };

  // 1. Loading State
  if (isLoading) {
    return (
      <main className="w-full pt-28 pb-20 bg-slate-900/10 min-h-screen flex flex-col items-center">
        <div className="max-w-[1440px] w-full px-4 sm:px-8 lg:px-12 animate-pulse space-y-8">
          <div className="h-6 bg-slate-200/70 rounded-md w-1/4"></div>
          <div className="h-10 bg-slate-200/70 rounded-xl w-3/4"></div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[420px]">
            <div className="lg:col-span-7 bg-slate-200/70 rounded-2xl"></div>
            <div className="lg:col-span-5 grid grid-cols-2 gap-4">
              <div className="bg-slate-200/70 rounded-2xl"></div>
              <div className="bg-slate-200/70 rounded-2xl"></div>
              <div className="bg-slate-200/70 rounded-2xl"></div>
              <div className="bg-slate-200/70 rounded-2xl"></div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (loadError === 'unavailable') {
    const isEn = language === 'en';
    return (
      <main className="flex min-h-[70vh] w-full flex-1 flex-col items-center justify-center bg-slate-50 px-4 pt-32 pb-20">
        <SEOHead title={isEn ? 'Experience unavailable' : 'Chưa tải được trải nghiệm'} noIndex />
        <div className="w-16 h-16 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-600 mb-4">
          <SearchX className="w-8 h-8 text-sky-600" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          {isEn ? 'Could not load this experience' : 'Chưa tải được trải nghiệm'}
        </h1>
        <p className="text-slate-600 mt-2 text-center max-w-md text-sm sm:text-base">
          {isEn ? 'Please try again in a moment.' : 'Vui lòng thử lại sau ít phút.'}
        </p>
        <button
          type="button"
          onClick={() => setDetailRetry((count) => count + 1)}
          className="mt-6 min-h-11 cursor-pointer rounded-xl bg-sky-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-sky-800"
        >
          {isEn ? 'Try again' : 'Thử lại'}
        </button>
      </main>
    );
  }

  if (!service) return <NotFoundPage resource="experience" />;

  const isSaved = isInWishlist(service.id);
  const displayTitle = (language === 'en' && service.nameEn) ? service.nameEn : service.name;
  const rawDesc = (language === 'en' && service.descriptionEn) ? service.descriptionEn : (service.description || '');
  const displayDesc = cleanServiceDescription(rawDesc);

  return (
    <main className="w-full pt-20 bg-slate-50/60 flex-1">
      <SEOHead
        title={displayTitle}
        description={displayDesc ? displayDesc.slice(0, 160) : undefined}
        canonicalUrl={`/tour/${service.slug || service.id}`}
        ogImage={service.imageUrls?.[0]}
        ogType="product"
        jsonLd={jsonLd}
      />
      <div className="flex flex-col w-full">
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-12 flex flex-col gap-6">
          
          {/* Title & Quick Actions Header */}
          <section className="animate-hero-2 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex flex-col gap-2 flex-1 min-w-0 pr-4">
              <h1 className="text-2xl sm:text-[28px] font-bold text-slate-900 tracking-tight leading-tight">
                {displayTitle}
              </h1>
              <div className="flex flex-wrap items-center gap-y-2 gap-x-4 text-sm text-slate-700">
                {service.averageRating != null && service.reviewCount && service.reviewCount > 0 ? (
                  <div className="flex items-center gap-1.5 text-slate-900 font-bold">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                    <span className="tabular-nums">{service.averageRating.toFixed(1)}</span>
                    <span className="text-slate-500 font-normal tabular-nums">({service.reviewCount})</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-slate-600 font-medium text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">
                      {language === 'en' ? 'No reviews yet' : 'Chưa có đánh giá'}
                    </span>
                  </div>
                )}
                <span className="text-slate-300">•</span>
                <div className="flex items-center gap-1.5 text-slate-700 font-medium shrink-0">
                  <Clock className="w-4 h-4 text-sky-600" />
                  <span className="tabular-nums">
                    {activeSlotDuration !== null
                      ? `${activeSlotDuration} ${language === 'en' ? 'mins' : 'phút'}`
                      : (language === 'en' ? 'Not specified' : 'Chưa cập nhật')}
                  </span>
                </div>
                {service.address && (
                  <>
                    <span className="text-slate-300">•</span>
                    <div className="flex items-center gap-1.5 text-slate-700 font-medium truncate max-w-xs sm:max-w-md">
                      <MapPin className="w-4 h-4 text-sky-600 shrink-0" />
                      <span className="truncate">{service.address}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Wishlist Quick Action */}
            <div className="flex items-center gap-3 self-start lg:self-center shrink-0">
              <button
                type="button"
                onClick={() => toggleWishlist(service.id, service.name)}
                className={`px-4 py-2.5 rounded-xl text-[13px] sm:text-sm font-semibold flex items-center gap-2 border transition-all cursor-pointer active:scale-95 ${
                  isSaved
                    ? 'bg-rose-50 border-rose-300 text-rose-600'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-rose-300 hover:text-rose-600'
                }`}
              >
                <Heart className={`w-4 h-4 ${isSaved ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
                <span>
                  {isSaved
                    ? (language === 'en' ? 'Saved' : 'Đã lưu yêu thích')
                    : (language === 'en' ? 'Save' : 'Lưu vào yêu thích')}
                </span>
              </button>
            </div>
          </section>

          {/* =========================================================================
              AIRBNB SIGNATURE PHOTO GALLERY: Mosaic 5-Photo Grid (Desktop) & Carousel (Mobile)
             ========================================================================= */}
          <section data-ui="gallery" className="w-full relative">
            {/* Desktop / Tablet: Adaptive Real Photo Grid */}
            {allImages.length <= 1 ? (
              <div
                onClick={() => handleOpenLightbox(0)}
                className="hidden md:block h-[420px] rounded-2xl overflow-hidden relative shadow-xs border border-slate-200/80 bg-slate-100 cursor-pointer group select-none"
              >
                <img
                  src={getDetailMainImageUrl(allImages[0])}
                  srcSet={getCloudinarySrcSet(allImages[0], [480, 768, 1200], { crop: 'limit', quality: 'auto:good' })}
                  sizes="(max-width: 768px) 100vw, 66vw"
                  alt={`${service.name} - Ảnh chính`}
                  fetchPriority="high"
                  decoding="async"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                />
              </div>
            ) : allImages.length === 2 ? (
              <div className="hidden md:grid grid-cols-2 gap-2.5 h-[420px] rounded-2xl overflow-hidden relative shadow-xs border border-slate-200/80 bg-slate-100 select-none">
                {allImages.slice(0, 2).map((img, idx) => (
                  <div
                    key={idx}
                    onClick={() => handleOpenLightbox(idx)}
                    className="relative group overflow-hidden cursor-pointer"
                  >
                    <img
                      src={idx === 0 ? getDetailMainImageUrl(img) : getDetailTileImageUrl(img)}
                      srcSet={
                        idx === 0
                          ? getCloudinarySrcSet(img, [480, 768, 1200], { crop: 'limit', quality: 'auto:good' })
                          : getCloudinarySrcSet(img, [320, 480, 600, 900], { aspectRatio: '4:3', crop: 'fill', gravity: 'auto', quality: 'auto:good' })
                      }
                      sizes="(max-width: 768px) 100vw, 50vw"
                      alt={`${service.name} - Ảnh ${idx + 1}`}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      fetchPriority={idx === 0 ? 'high' : 'auto'}
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                  </div>
                ))}
              </div>
            ) : allImages.length === 3 ? (
              <div className="hidden md:grid grid-cols-4 grid-rows-2 gap-2.5 h-[420px] rounded-2xl overflow-hidden relative shadow-xs border border-slate-200/80 bg-slate-100 select-none">
                <div
                  onClick={() => handleOpenLightbox(0)}
                  className="col-span-2 row-span-2 relative group overflow-hidden cursor-pointer"
                >
                  <img
                    src={getDetailMainImageUrl(allImages[0])}
                    srcSet={getCloudinarySrcSet(allImages[0], [480, 768, 1200], { crop: 'limit', quality: 'auto:good' })}
                    sizes="(max-width: 768px) 100vw, 66vw"
                    alt={`${service.name} - Ảnh chính`}
                    fetchPriority="high"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                </div>
                {allImages.slice(1, 3).map((img, idx) => (
                  <div
                    key={idx + 1}
                    onClick={() => handleOpenLightbox(idx + 1)}
                    className="col-span-2 row-span-1 relative group overflow-hidden cursor-pointer"
                  >
                    <img
                      src={getDetailTileImageUrl(img)}
                      srcSet={getCloudinarySrcSet(img, [320, 480, 600, 900], { aspectRatio: '4:3', crop: 'fill', gravity: 'auto', quality: 'auto:good' })}
                      sizes="(max-width: 768px) 100vw, 50vw"
                      alt={`${service.name} - Ảnh ${idx + 2}`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                  </div>
                ))}
                
              </div>
            ) : (
              <div className="hidden md:grid grid-cols-4 grid-rows-2 gap-2.5 h-[420px] rounded-2xl overflow-hidden relative shadow-xs border border-slate-200/80 bg-slate-100 select-none">
                <div
                  onClick={() => handleOpenLightbox(0)}
                  className="col-span-2 row-span-2 relative group overflow-hidden cursor-pointer select-none"
                >
                  <img
                    src={getDetailMainImageUrl(allImages[0])}
                    srcSet={getCloudinarySrcSet(allImages[0], [480, 768, 1200], { crop: 'limit', quality: 'auto:good' })}
                    sizes="(max-width: 768px) 100vw, 66vw"
                    alt={`${service.name} - Ảnh chính`}
                    fetchPriority="high"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                </div>
                {allImages.slice(1, 5).map((img, idx) => (
                  <div
                    key={idx + 1}
                    onClick={() => handleOpenLightbox(idx + 1)}
                    className="relative group overflow-hidden cursor-pointer select-none"
                  >
                    <img
                      src={getDetailTileImageUrl(img)}
                      srcSet={getCloudinarySrcSet(img, [320, 480, 600, 900], { aspectRatio: '4:3', crop: 'fill', gravity: 'auto', quality: 'auto:good' })}
                      sizes="(max-width: 768px) 100vw, 25vw"
                      alt={`${service.name} - Ảnh ${idx + 2}`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                  </div>
                ))}
                
              </div>
            )}

            {/* Mobile: Swiper Carousel */}
            <div className="block md:hidden">
              <div
                onClick={() => handleOpenLightbox(activeRealIndex)}
                className="relative overflow-hidden rounded-2xl h-[280px] bg-black select-none cursor-pointer"
              >
                <div
                  onTransitionEnd={handleTransitionEnd}
                  className={`flex w-full h-full ${
                    isTransitioning ? 'transition-transform duration-500 ease-out' : ''
                  }`}
                  style={{ transform: `translateX(-${trackIndex * 100}%)` }}
                >
                  {slides.map((imgUrl, sIdx) => (
                    <div key={sIdx} className="w-full h-full shrink-0 relative overflow-hidden flex items-center justify-center bg-slate-900">
                      <img
                        src={sIdx === 1 ? getDetailMainImageUrl(imgUrl) : getDetailTileImageUrl(imgUrl)}
                        srcSet={
                          sIdx === 1
                            ? getCloudinarySrcSet(imgUrl, [480, 768, 1200], { crop: 'limit', quality: 'auto:good' })
                            : getCloudinarySrcSet(imgUrl, [320, 480, 600, 900], { aspectRatio: '4:3', crop: 'fill', gravity: 'auto', quality: 'auto:good' })
                        }
                        sizes="100vw"
                        alt={`${service.name} - slide ${sIdx + 1}`}
                        className="w-full h-full object-cover select-none"
                        loading={sIdx <= 2 ? 'eager' : 'lazy'}
                        decoding="async"
                      />
                    </div>
                  ))}
                </div>

                <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/75 text-white text-xs font-semibold tabular-nums tracking-wide z-10 pointer-events-none">
                  {activeRealIndex + 1} / {allImages.length}
                </div>
              </div>
            </div>

            {/* Facade Video Trigger Button (loads heavy video player only on explicit click) */}
            {service.videoUrl && (
              <button
                type="button"
                onClick={() => {
                  setIsLightboxOpen(false);
                  setVideoModalError(false);
                  setIsVideoModalOpen(true);
                }}
                aria-label={language === 'en' ? 'Watch experience video' : 'Xem video trải nghiệm'}
                className="absolute bottom-3.5 left-3.5 z-20 inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-slate-950/85 hover:bg-slate-950 text-white text-xs sm:text-sm font-bold border border-white/25 shadow-md backdrop-blur-xs transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white shrink-0" />
                <span>{language === 'en' ? 'Watch video' : 'Xem video'}</span>
              </button>
            )}
          </section>

          {/* Lưu ý an toàn & chính sách từ BE */}
          {(service.safetyRules || service.cancellationPolicy || service.refundPolicy) && (
            <div data-ui="safety-banner" className="animate-hero-3 flex items-start gap-2.5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
              <ShieldCheck className="mt-0.5 w-4 h-4 text-amber-700 shrink-0" />
              <div className="space-y-1 text-[13px] sm:text-sm">
                {service.safetyRules && <p><strong>{language === 'en' ? 'Safety rules' : 'Quy tắc an toàn'}:</strong> {service.safetyRules}</p>}
                {service.cancellationPolicy && <p><strong>{language === 'en' ? 'Cancellation policy' : 'Chính sách hủy'}:</strong> {service.cancellationPolicy}</p>}
                {service.refundPolicy && <p><strong>{language === 'en' ? 'Refund policy' : 'Chính sách hoàn tiền'}:</strong> {service.refundPolicy}</p>}
              </div>
            </div>
          )}

          {/* Main Content Layout: Left (Detailed Experience Intel), Right (Sticky Reservation Rail) */}
          <div className="animate-hero-4 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            
            {/* LEFT COLUMN: Detailed Experience Intel (64% Width) */}
            <div className="lg:col-span-8 flex flex-col gap-6">
              
              {/* Host / Organizer Information Card */}
              <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-sky-50 text-sky-700 font-bold text-base flex items-center justify-center shrink-0 border border-sky-200/80 select-none">
                    {(service.businessName || 'DP')
                      .trim()
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase())
                      .join('') || 'DP'}
                  </div>
                  <div>
                    <h2 className="font-bold text-base text-slate-900">
                      {language === 'en'
                        ? `Hosted by ${service.businessName || "DANASEA Partner Team"}`
                        : `Tổ chức bởi ${service.businessName || "Đội ngũ DANASEA Partner"}`}
                    </h2>
                  </div>
                </div>
                {service.vendorId && (
                  <Link
                    to={`/vendors/${service.vendorId}`}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl border border-slate-200 hover:border-sky-500 hover:text-sky-700 text-xs sm:text-sm font-semibold text-slate-700 transition-colors shrink-0"
                  >
                    {language === 'en' ? 'View all services' : 'Xem tất cả dịch vụ'}
                  </Link>
                )}
              </div>

              {/* Mô tả trải nghiệm & Thông tin vận hành */}
              <section data-ui="experience-info" className="animate-hero-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 transition-transform duration-300">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 mb-2">
                    {language === 'en' ? 'Experience Description' : 'Mô tả trải nghiệm'}
                  </h2>
                  <p className="text-slate-800 leading-relaxed text-base whitespace-pre-line break-words">
                    {displayDesc}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    {language === 'en' ? 'Operational Info & Safety Standards' : 'Thông tin vận hành & Tiêu chuẩn an toàn'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5 text-sm">
                    <div className="flex items-baseline gap-2 text-slate-700">
                      <span className="text-slate-500 whitespace-nowrap shrink-0">
                        {language === 'en' ? 'Duration:' : 'Thời lượng:'}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {activeSlotDuration !== null
                          ? `${activeSlotDuration} ${language === 'en' ? 'mins / session' : 'phút / ca'}`
                          : (language === 'en' ? 'Not specified' : 'Chưa cập nhật')}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 text-slate-700">
                      <span className="text-slate-500 whitespace-nowrap shrink-0">
                        {language === 'en' ? 'Capacity:' : 'Sức chứa:'}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {activeSlotCapacity !== null
                          ? isPerPackage
                            ? language === 'en'
                              ? `Up to ${activeSlotCapacity} packages / session (${maxPaxPerPackage} ${maxPaxPerPackage === 1 ? 'guest' : 'guests'}/package)`
                              : `Tối đa ${activeSlotCapacity} gói / ca (${maxPaxPerPackage} người/gói)`
                            : language === 'en'
                              ? `Up to ${activeSlotCapacity} guests / session`
                              : `Tối đa ${activeSlotCapacity} người / ca`
                          : (language === 'en' ? 'Not specified' : 'Chưa cập nhật')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-700 sm:col-span-2">
                      <span className="text-slate-500 whitespace-nowrap shrink-0">
                        {language === 'en' ? 'Weather:' : 'Thời tiết:'}
                      </span>
                      <CurrentWeather
                        key={`${service.latitude},${service.longitude}`}
                        lat={service.latitude}
                        lng={service.longitude}
                      />
                    </div>
                    {service.address && (
                      <div className="flex items-baseline gap-2 text-slate-700 sm:col-span-2 min-w-0">
                        <span className="text-slate-500 whitespace-nowrap shrink-0">
                          {language === 'en' ? 'Meeting point:' : 'Địa điểm tập trung:'}
                        </span>
                        <span className="font-semibold text-slate-900">{service.address}</span>
                      </div>
                    )}
                  </div>
                </div>

                {(service.participantConditions || service.safetyRules || service.cancellationPolicy || service.refundPolicy || service.waiverContent) && (
                  <div className="pt-4 border-t border-slate-100 space-y-3 text-sm text-slate-700">
                    {service.participantConditions && (
                      <div>
                        <h4 className="font-bold text-slate-900 mb-1">
                          {language === 'en' ? 'Participant Conditions' : 'Điều kiện tham gia'}
                        </h4>
                        <p className="whitespace-pre-line leading-relaxed">{service.participantConditions}</p>
                      </div>
                    )}
                    {service.safetyRules && (
                      <div>
                        <h4 className="font-bold text-slate-900 mb-1">
                          {language === 'en' ? 'Safety Rules' : 'Quy tắc an toàn'}
                        </h4>
                        <p className="whitespace-pre-line leading-relaxed">{service.safetyRules}</p>
                      </div>
                    )}
                    {service.cancellationPolicy && (
                      <div>
                        <h4 className="font-bold text-slate-900 mb-1">
                          {language === 'en' ? 'Cancellation Policy' : 'Chính sách hủy'}
                        </h4>
                        <p className="whitespace-pre-line leading-relaxed">{service.cancellationPolicy}</p>
                      </div>
                    )}
                    {service.refundPolicy && (
                      <div>
                        <h4 className="font-bold text-slate-900 mb-1">
                          {language === 'en' ? 'Refund Policy' : 'Chính sách hoàn tiền'}
                        </h4>
                        <p className="whitespace-pre-line leading-relaxed">{service.refundPolicy}</p>
                      </div>
                    )}
                    {service.waiverContent && (
                      <div>
                        <h4 className="font-bold text-slate-900 mb-1">
                          {language === 'en' ? 'Safety Waiver' : 'Cam kết miễn trừ trách nhiệm'}
                        </h4>
                        <p className="whitespace-pre-line leading-relaxed text-slate-600 text-xs">{service.waiverContent}</p>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Customer Reviews Section (Đánh giá từ khách hàng - Đặt trong cột chính bên trái để lấp đầy không gian) */}
              <section data-ui="experience-reviews" className="space-y-4 pt-4 border-t border-slate-200/80">
                {/* Header: Star rating & Total review count & Verification badge */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3 flex-wrap">
                    {reviewsTotal > 0 ? (
                      <>
                        <div className="flex items-center gap-1.5 text-2xl font-black text-slate-900 tracking-tight">
                          <Star className="w-6 h-6 fill-amber-400 text-amber-400" />
                          <span className="tabular-nums">
                            {(service.averageRating ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <span className="text-slate-300 text-xl font-light">·</span>
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                          {reviewsTotal} {language === 'en' ? 'reviews' : 'đánh giá'}
                        </h2>
                      </>
                    ) : (
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                        {language === 'en' ? 'Reviews' : 'Đánh giá'}
                      </h2>
                    )}
                  </div>
                </div>

                {/* Star Filter & Time Sort Bar */}
                {!isLoadingReviews && reviews.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewStarFilter(null);
                          setReviewVisibleCount(10);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[32px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                          reviewStarFilter === null
                            ? 'bg-sky-700 border-sky-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{language === 'en' ? `All (${reviews.length})` : `Tất cả (${reviews.length})`}</span>
                      </button>
                      {[5, 4, 3, 2, 1].map((star) => {
                        const isActive = reviewStarFilter === star;
                        const count = reviewStarCounts[star] ?? 0;
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => {
                              setReviewStarFilter(isActive ? null : star);
                              setReviewVisibleCount(10);
                            }}
                            className={`inline-flex items-center gap-1 px-3 min-h-[32px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                              isActive
                                ? 'bg-sky-700 border-sky-700 text-white'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <Star
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? 'fill-amber-300 text-amber-300' : 'fill-amber-400 text-amber-400'
                              }`}
                            />
                            <span>{language === 'en' ? `${star} (${count})` : `${star} sao (${count})`}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewSortOrder('newest');
                          setReviewVisibleCount(10);
                        }}
                        className={`px-3 min-h-[30px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          reviewSortOrder === 'newest'
                            ? 'bg-sky-700 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {language === 'en' ? 'Newest' : 'Mới nhất'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReviewSortOrder('oldest');
                          setReviewVisibleCount(10);
                        }}
                        className={`px-3 min-h-[30px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          reviewSortOrder === 'oldest'
                            ? 'bg-sky-700 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {language === 'en' ? 'Oldest' : 'Cũ nhất'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Shimmer Skeleton Loader when fetching reviews */}
                {isLoadingReviews ? (
                  <div className="flex flex-col gap-4">
                    {[1, 2].map((idx) => (
                      <div key={idx} className="p-5 rounded-2xl border border-slate-200/80 bg-white animate-pulse space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-slate-100" />
                          <div className="space-y-1 flex-1">
                            <div className="h-4 bg-slate-100 rounded w-1/3" />
                            <div className="h-3 bg-slate-100 rounded w-1/4" />
                          </div>
                        </div>
                        <div className="h-3 bg-slate-100 rounded w-24" />
                        <div className="space-y-1.5 pt-1">
                          <div className="h-3.5 bg-slate-100 rounded w-full" />
                          <div className="h-3.5 bg-slate-100 rounded w-4/5" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : visibleReviews.length > 0 ? (
                  /* Review Cards List (1 column) */
                  <div className="flex flex-col gap-4">
                    {visibleReviews.map((rev) => {
                      const reviewDate = rev.createdAt
                        ? new Date(rev.createdAt).toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN', {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric',
                          })
                        : '';

                      return (
                        <article
                          key={rev.id}
                          className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex flex-col justify-between gap-4 transition-colors hover:border-slate-300"
                        >
                          <div className="space-y-3">
                            {/* Customer Info Header */}
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                {rev.customerAvatar ? (
                                  <img
                                    src={rev.customerAvatar}
                                    alt={rev.customerName || 'Khách hàng'}
                                    className="w-10 h-10 rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-full bg-sky-100 text-sky-800 font-bold text-sm flex items-center justify-center border border-sky-200 shrink-0">
                                    {rev.customerName ? rev.customerName.charAt(0).toUpperCase() : <User className="w-4 h-4 text-sky-600" />}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <h3 className="font-bold text-sm text-slate-900 truncate">
                                    {rev.customerName || 'Du khách DANASEA'}
                                  </h3>
                                  <p className="text-xs text-slate-500 tabular-nums">{reviewDate}</p>
                                </div>
                              </div>

                              {/* Star Rating & Flag Action */}
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="flex items-center gap-0.5">
                                  {[1, 2, 3, 4, 5].map((s) => (
                                    <Star
                                      key={s}
                                      className={`w-3.5 h-3.5 ${
                                        s <= (rev.rating || 5)
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-slate-200'
                                      }`}
                                    />
                                  ))}
                                </div>
                                {rev.isFlagged ? (
                                  <span className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-medium text-slate-400 bg-slate-50 border border-slate-200/70">
                                    <Flag className="w-3 h-3" />
                                    <span>{language === 'en' ? 'Reported' : 'Đã báo cáo'}</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenFlagModal(rev.id)}
                                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                    aria-label={language === 'en' ? 'Report review' : 'Báo cáo đánh giá'}
                                  >
                                    <Flag className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">{language === 'en' ? 'Report' : 'Báo cáo'}</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Comment Text */}
                            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                              {rev.comment}
                            </p>

                            {/* Customer Uploaded Photos */}
                            {rev.images && rev.images.length > 0 && (
                              <div className="flex items-center gap-2 pt-1 flex-wrap">
                                {rev.images.map((imgUrl, imgIdx) => (
                                  <img
                                    key={imgIdx}
                                    src={imgUrl}
                                    alt={language === 'en' ? `Review photo ${imgIdx + 1}` : `Ảnh đánh giá ${imgIdx + 1}`}
                                    onClick={() => setReviewPreviewUrl(imgUrl)}
                                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 hover:opacity-90 transition-opacity cursor-pointer"
                                  />
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Vendor Reply Callout */}
                          {rev.vendorReply && (
                            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 text-xs text-slate-700 space-y-1 mt-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-sky-900 flex items-center gap-1.5">
                                  <MessageCircle className="w-3.5 h-3.5 text-sky-600" />
                                  <span>
                                    {language === 'en' ? 'Partner reply' : 'Phản hồi từ Nhà cung cấp'}
                                  </span>
                                </span>
                                {rev.vendorRepliedAt && (
                                  <span className="text-[11px] text-slate-400 tabular-nums">
                                    {new Date(rev.vendorRepliedAt).toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN')}
                                  </span>
                                )}
                              </div>
                              <p className="text-slate-600 italic leading-relaxed">{rev.vendorReply}</p>
                            </div>
                          )}
                        </article>
                      );
                    })}
                    {(visibleReviews.length < filteredAndSortedReviews.length || reviews.length < reviewsTotal) && (
                      <div className="pt-2 text-center">
                        <button
                          type="button"
                          disabled={isLoadingMoreReviews}
                          onClick={() => {
                            if (visibleReviews.length < filteredAndSortedReviews.length) {
                              setReviewVisibleCount((c) => c + 10);
                            } else {
                              void handleLoadMoreReviews();
                            }
                          }}
                          className="inline-flex items-center justify-center px-5 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-sm font-semibold text-slate-800 transition-colors cursor-pointer"
                        >
                          {isLoadingMoreReviews
                            ? (language === 'en' ? 'Loading...' : 'Đang tải...')
                            : (language === 'en'
                                ? `Load more reviews (${visibleReviews.length}/${filteredAndSortedReviews.length})`
                                : `Xem thêm đánh giá (${visibleReviews.length}/${filteredAndSortedReviews.length})`)}
                        </button>
                      </div>
                    )}
                  </div>
                ) : reviews.length > 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
                    <p className="text-sm font-semibold text-slate-700 mb-3">
                      {language === 'en'
                        ? `No ${reviewStarFilter}-star reviews found.`
                        : `Không có đánh giá ${reviewStarFilter} sao nào.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setReviewStarFilter(null)}
                      className="px-4 h-9 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      {language === 'en' ? 'Show all reviews' : 'Xem tất cả đánh giá'}
                    </button>
                  </div>
                ) : (
                  /* Empty State */
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-8 sm:p-10 text-center flex flex-col items-center justify-center shadow-xs">
                    <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400 mb-3">
                      <MessageSquare className="w-6 h-6 text-slate-400" />
                    </div>
                    <h3 className="font-bold text-base text-slate-900 mb-1">
                      {language === 'en' ? 'No reviews yet' : 'Chưa có đánh giá nào cho hoạt động này'}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 max-w-md leading-relaxed">
                      {language === 'en'
                        ? 'After completing this trip, you can return to share your experience.'
                        : 'Sau khi hoàn thành chuyến đi, bạn có thể quay lại chia sẻ cảm nhận thực tế và đánh giá chất lượng phục vụ của hướng dẫn viên.'}
                    </p>
                  </div>
                )}
              </section>
            </div>

            {/* RIGHT COLUMN: Sticky Interactive Booking Box */}
            <aside className="lg:col-span-4 w-full lg:sticky lg:top-24">
              <div data-ui="booking-deck" className="w-full p-5 sm:p-6 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex flex-col gap-4">
                
                {/* Upper Booking Configuration */}
                <div className="flex flex-col gap-4">
                  {/* Price Display (Flash Sale + Stackable Shop Voucher) */}
                  <div className="border-b border-slate-100 pb-3 space-y-2">
                    {activePromotion.hasFlashSale && activePromotion.flashSale && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-600 text-white text-xs font-extrabold">
                          <Zap className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                          <span>Flash Sale -{activePromotion.flashSalePercent}%</span>
                        </span>
                        <span className="text-xs font-semibold text-rose-700 tabular-nums">
                          {language === 'en'
                            ? `${activePromotion.flashSale.remainingQuota} deals left`
                            : `Còn ${activePromotion.flashSale.remainingQuota} suất`}
                          {activePromotion.flashSale.userRemaining != null
                            ? (language === 'en'
                              ? ` · You left: ${activePromotion.flashSale.userRemaining}`
                              : ` · Bạn còn ${activePromotion.flashSale.userRemaining} suất`)
                            : activePromotion.flashSale.maxPerUser != null
                            ? (language === 'en'
                              ? ` · Max ${activePromotion.flashSale.maxPerUser}/guest`
                              : ` · Tối đa ${activePromotion.flashSale.maxPerUser}/khách`)
                            : ''}
                        </span>
                      </div>
                    )}
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-3xl font-black text-[#991b1b] tabular-nums tracking-tight">
                        {unitPrice.toLocaleString('vi-VN')}₫
                      </span>
                      {activePromotion.hasFlashSale && activePromotion.strikethroughPrice && activePromotion.strikethroughPrice > unitPrice && (
                        <span className="text-sm text-slate-400 line-through tabular-nums font-medium">
                          {activePromotion.strikethroughPrice.toLocaleString('vi-VN')}₫
                        </span>
                      )}
                      <span className="text-[13px] text-slate-500 font-medium whitespace-nowrap">
                        {selectedOption?.pricingUnit === 'PER_PACKAGE' ? '/ gói' : '/ người'}
                      </span>
                    </div>
                    {activePromotion.flashSaleUserExhausted && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200/90 text-xs text-amber-900 font-medium">
                        {language === 'en'
                          ? 'You have used all your Flash Sale quota for this package — regular price applies.'
                          : 'Bạn đã dùng hết lượt ưu đãi Flash Sale cho gói này — hệ thống tự động áp dụng giá thường.'}
                      </div>
                    )}
                    {activePromotion.bestVendorVoucher && (
                      <div className="p-2.5 rounded-xl bg-amber-50/90 border border-amber-200/90 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                            <Tag className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>
                              {language === 'en'
                                ? activePromotion.bestVendorVoucher.shortLabelEn
                                : activePromotion.bestVendorVoucher.shortLabelVi}
                            </span>
                          </span>
                        </div>
                        {activePromotion.bestVendorVoucher.estimatedAfterVoucherPrice != null ? (
                          <p className="text-xs text-emerald-800 font-semibold tabular-nums">
                            {language === 'en'
                              ? `Est. ${activePromotion.bestVendorVoucher.estimatedAfterVoucherPrice.toLocaleString('vi-VN')}₫/unit at checkout`
                              : `Còn ~${activePromotion.bestVendorVoucher.estimatedAfterVoucherPrice.toLocaleString('vi-VN')}₫ khi áp mã ở bước thanh toán`}
                          </p>
                        ) : activePromotion.bestVendorVoucher.conditionLabelVi ? (
                          <p className="text-xs text-amber-800 font-medium">
                            {language === 'en'
                              ? `Applies on orders ${activePromotion.bestVendorVoucher.conditionLabelEn}`
                              : `Áp dụng cho ${activePromotion.bestVendorVoucher.conditionLabelVi} ở bước thanh toán`}
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Option Selector inside Booking Deck (Collapsible Trigger Bar with Popover Modal) */}
                  {service.options && service.options.length > 0 && (
                    <div ref={optionPickerRef} className="flex flex-col gap-1.5 relative">
                      <div className="flex items-center justify-between">
                        <label className="text-[13px] font-bold text-slate-700">
                          {language === 'en' ? 'Package options' : 'Lựa chọn gói dịch vụ'}
                        </label>
                        {service.options.length > 1 && (
                          <span className="text-[11px] text-slate-500 font-medium">
                            {service.options.length} {language === 'en' ? 'options' : 'lựa chọn'}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setIsOptionPickerOpen(!isOptionPickerOpen);
                          if (!isOptionPickerOpen) setIsDatePickerOpen(false);
                        }}
                        className={`w-full p-3 rounded-xl border flex items-center justify-between text-left transition-colors cursor-pointer ${
                          isOptionPickerOpen
                            ? 'border-sky-600 bg-sky-50/40 ring-1 ring-sky-600'
                            : 'border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <Layers className="w-4 h-4 text-sky-700 shrink-0" />
                          <div className="min-w-0 flex-1 flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {selectedOption?.name || (language === 'en' ? 'Select package' : 'Chọn gói dịch vụ')}
                            </span>
                            {selectedOption && (
                              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0 hidden sm:inline-block">
                                {selectedOption.optionType === 'PRIVATE'
                                  ? (language === 'en' ? 'Private' : 'Bao trọn gói')
                                  : (language === 'en' ? 'Shared' : 'Vé ghép')}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          <span className="text-xs sm:text-sm font-bold text-[#991b1b] tabular-nums">
                            {unitPrice.toLocaleString('vi-VN')}₫
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ${
                              isOptionPickerOpen ? 'rotate-180 text-sky-700' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {isOptionPickerOpen && (
                        <div className="absolute top-full left-0 right-0 mt-2 z-30 animate-in fade-in zoom-in-95 duration-150 bg-white rounded-2xl border border-slate-200/90 shadow-xl p-2.5 flex flex-col gap-2 max-h-[340px] overflow-y-auto">
                          {service.options.map((opt) => {
                            const isSelected = selectedOptionId === opt.id;
                            const optFlashSale = resolveBestFlashSale(service.flashSales, opt.id);
                            const optDisplayPrice = optFlashSale ? optFlashSale.salePrice : opt.price;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setSelectedOptionId(opt.id);
                                  setIsOptionPickerOpen(false);
                                }}
                                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                                  isSelected
                                    ? 'bg-sky-50/70 border-sky-600 ring-1 ring-sky-600 text-sky-950 shadow-2xs'
                                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100 hover:border-slate-300 text-slate-700'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div
                                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                                        isSelected ? 'border-sky-600 bg-sky-600' : 'border-slate-300 bg-white'
                                      }`}
                                    >
                                      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                    </div>
                                    <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                      {opt.name}
                                    </span>
                                  </div>
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0">
                                    {opt.optionType === 'PRIVATE'
                                      ? (language === 'en' ? 'Private' : 'Bao trọn gói')
                                      : (language === 'en' ? 'Shared' : 'Vé ghép')}
                                  </span>
                                </div>

                                {opt.benefits && (
                                  <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed pl-5.5">
                                    {opt.benefits}
                                  </p>
                                )}

                                <div className="flex items-center justify-between pt-1 border-t border-slate-200/50 pl-5.5">
                                  <span className="text-[11px] text-slate-500">
                                    {language === 'en' ? 'Unit price:' : 'Đơn giá:'}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {optFlashSale && optFlashSale.originalPrice > optDisplayPrice && (
                                      <span className="text-[11px] text-slate-400 line-through tabular-nums">
                                        {optFlashSale.originalPrice.toLocaleString('vi-VN')}₫
                                      </span>
                                    )}
                                    <span className="text-xs sm:text-sm font-bold text-[#991b1b] tabular-nums">
                                      {optDisplayPrice.toLocaleString('vi-VN')}₫
                                    </span>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Date Selection (Collapsible Trigger Bar with Popover Modal) */}
                  <div ref={datePickerRef} className="flex flex-col gap-1.5 relative">
                    <label className="text-[13px] font-bold text-slate-700">
                      {language === 'en' ? 'Departure date' : 'Ngày khởi hành'}
                    </label>
                    {availableDates.length > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setIsDatePickerOpen(!isDatePickerOpen);
                            if (!isDatePickerOpen) setIsOptionPickerOpen(false);
                          }}
                          className={`w-full p-3 rounded-xl border flex items-center justify-between text-left transition-colors cursor-pointer ${
                            isDatePickerOpen
                              ? 'border-sky-600 bg-sky-50/40 ring-1 ring-sky-600'
                              : 'border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Calendar className="w-4 h-4 text-sky-700 shrink-0" />
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {selectedDate
                                ? selectedDate === todayVnIso
                                  ? (language === 'en' ? `Today, ${selectedDate}` : `Hôm nay, ${selectedDate}`)
                                  : selectedDate
                                : (language === 'en' ? 'Select departure date' : 'Chọn ngày khởi hành')}
                            </span>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ml-2 ${
                              isDatePickerOpen ? 'rotate-180 text-sky-700' : ''
                            }`}
                          />
                        </button>

                        {isDatePickerOpen && (
                          <div className="absolute top-full left-0 right-0 mt-2 z-30 animate-in fade-in zoom-in-95 duration-150">
                            <CalendarDatePicker
                              value={selectedDate}
                              availableDates={availableDates}
                              language={language === 'en' ? 'en' : 'vi'}
                              onChange={(newDate) => {
                                setSelectedDate(newDate);
                                setIsDatePickerOpen(false);
                                const slotsOnDate = service?.slots?.filter((s) => s.date === newDate) || [];
                                const firstBookable = slotsOnDate.find((s) => s.bookable && s.availableCapacity > 0) || slotsOnDate[0];
                                setSelectedSlotId(firstBookable ? firstBookable.slotId : null);
                              }}
                              onClose={() => setIsDatePickerOpen(false)}
                              className="w-full shadow-2xl border-slate-200"
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="p-3 rounded-xl bg-slate-50 text-[13px] text-slate-500">
                        {language === 'en' ? 'No schedule available for this service' : 'Chưa có lịch mở bán cho dịch vụ này'}
                      </div>
                    )}
                  </div>

                  {/* Structured Slots Selection */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-bold text-slate-700">
                      {language === 'en' ? 'Departure Time Slots' : 'Khung giờ khởi hành'}
                    </label>
                    <div className="flex flex-col gap-2">
                      {slotsForSelectedDate.length === 0 ? (
                        <p className="text-slate-500 text-[13px] text-center py-2 bg-slate-50 rounded-xl">
                          {language === 'en' ? 'No time slots available for this date.' : 'Không có ca giờ nào trong ngày này.'}
                        </p>
                      ) : (
                        slotsForSelectedDate.map((slot) => {
                          const isSelected = activeSlot?.slotId === slot.slotId;
                          const remain = slot.availableCapacity;
                          const isFull = remain <= 0 || !slot.bookable;

                          return (
                            <div
                              key={slot.slotId}
                              onClick={() => !isFull && setSelectedSlotId(slot.slotId)}
                              className={`animate-hero-4 p-3 rounded-xl border-2 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer flex items-center justify-between ${
                                isSelected
                                  ? 'bg-sky-50 border-sky-500'
                                  : isFull
                                  ? 'bg-slate-100 border-transparent opacity-50 cursor-not-allowed'
                                  : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100'
                              }`}
                            >
                              <div className="flex flex-col">
                                <span className={`text-sm font-bold tabular-nums ${isSelected ? 'text-sky-900' : 'text-slate-900'}`}>
                                  {slot.startTime.slice(0, 5)} - {slot.endTime.slice(0, 5)}
                                </span>
                                <span className="text-[13px] text-slate-600 mt-0.5 tabular-nums">
                                  {isFull
                                    ? (language === 'en' ? 'Sold out' : 'Đã hết chỗ')
                                    : (language === 'en' ? `${remain} spots left` : `Còn ${remain} chỗ`)}
                                </span>
                              </div>
                              {isSelected && (
                                <CheckCircle2 className="w-5 h-5 text-sky-600 shrink-0" />
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                    {(activeSlot?.slotId || selectedDate) && (
                      <AdvanceSafetyCard
                        slotId={activeSlot?.slotId}
                        bookingDate={selectedDate}
                        latitude={service?.latitude}
                        longitude={service?.longitude}
                        categoryId={service?.categoryId}
                        language={language}
                        onSafetyChange={setSlotSafety}
                      />
                    )}
                  </div>

                  {/* Quantity (Packages or Guests) */}
                  <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex flex-col">
                      <span className="text-sm font-bold text-slate-900">
                        {isPerPackage
                          ? (language === 'en' ? 'Packages' : 'Số lượng gói')
                          : (language === 'en' ? 'Guests' : 'Số lượng người')}
                      </span>
                      {activeSlot && (
                        <span className="text-[13px] text-slate-500 tabular-nums">
                          {isSlotFullInCart
                            ? (language === 'en' ? `Added maximum ${inCartQuantity} spots to cart` : `Đã thêm đủ tối đa ${inCartQuantity} chỗ vào giỏ`)
                            : inCartQuantity > 0
                            ? (language === 'en'
                                ? `Can add up to ${remainingAddableCapacity} more`
                                : `Có thể thêm tối đa ${remainingAddableCapacity} ${isPerPackage ? 'gói' : 'vé'} nữa`)
                            : isPerPackage
                            ? (language === 'en'
                                ? `Max ${remainingAddableCapacity} package(s) · up to ${maxPaxPerPackage} guests/pkg`
                                : `Tối đa ${remainingAddableCapacity} gói · tối đa ${maxPaxPerPackage} người/gói`)
                            : (language === 'en' ? `Max ${remainingAddableCapacity} guests` : `Tối đa ${remainingAddableCapacity} người`)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          const nextQty = Math.max(1, qty - 1);
                          setQty(nextQty);
                          if (isPerPackage) {
                            setParticipantsCount((prev) => Math.min(nextQty * maxPaxPerPackage, Math.max(1, prev)));
                          }
                        }}
                        disabled={qty <= 1 || isSlotFullInCart}
                        aria-label={language === 'en' ? 'Decrease quantity' : 'Giảm số lượng'}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 text-slate-700 flex items-center justify-center font-bold hover:bg-slate-100 transition-colors active:scale-95 disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-bold text-base text-slate-900 min-w-[20px] text-center tabular-nums">{qty}</span>
                      <button
                        type="button"
                        onClick={() => setQty(Math.min(maxSelectableQty, qty + 1))}
                        disabled={!activeSlot || isSoldOut || isSlotFullInCart || qty >= maxSelectableQty}
                        aria-label={language === 'en' ? 'Increase quantity' : 'Tăng số lượng'}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 text-slate-700 flex items-center justify-center font-bold hover:bg-slate-100 transition-colors active:scale-95 disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Guest Count for PER_PACKAGE (does not multiply package price) */}
                  {isPerPackage && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                      <div className="flex flex-col">
                        <span className="text-sm font-bold text-slate-900">
                          {language === 'en' ? 'Guests' : 'Số người tham gia'}
                        </span>
                        <span className="text-[13px] text-slate-500 tabular-nums">
                          {language === 'en'
                            ? `Up to ${maxPackageGuests} guests in ${qty} package(s)`
                            : `Tối đa ${maxPackageGuests} người cho ${qty} gói`}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setParticipantsCount(Math.max(1, effectiveParticipants - 1))}
                          disabled={effectiveParticipants <= 1 || isSlotFullInCart}
                          aria-label={language === 'en' ? 'Decrease guests' : 'Giảm số người'}
                          className="w-8 h-8 rounded-lg bg-white border border-slate-300 text-slate-700 flex items-center justify-center font-bold hover:bg-slate-100 transition-colors active:scale-95 disabled:opacity-40 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-bold text-base text-slate-900 min-w-[20px] text-center tabular-nums">
                          {effectiveParticipants}
                        </span>
                        <button
                          type="button"
                          onClick={() => setParticipantsCount(Math.min(maxPackageGuests, effectiveParticipants + 1))}
                          disabled={effectiveParticipants >= maxPackageGuests || isSlotFullInCart}
                          aria-label={language === 'en' ? 'Increase guests' : 'Tăng số người'}
                          className="w-8 h-8 rounded-lg bg-white border border-slate-300 text-slate-700 flex items-center justify-center font-bold hover:bg-slate-100 transition-colors active:scale-95 disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Waiver Checkbox */}
                  {service.waiverRequired && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col gap-2">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={isWaiverChecked}
                          onChange={(e) => setIsWaiverChecked(e.target.checked)}
                          className="mt-1 w-4 h-4 rounded text-sky-600 accent-sky-600 cursor-pointer"
                        />
                        <span className="text-[13px] text-slate-700 leading-snug">
                          {language === 'en' ? (
                            <>
                              I have read and agree to the{' '}
                              <Link
                                to="/policy/waiver"
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-sky-700 font-semibold underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
                              >
                                Safety Terms &amp; Waiver
                              </Link>{' '}
                              for marine activities.
                            </>
                          ) : (
                            <>
                              Tôi đã đọc, hiểu rõ và đồng ý với{' '}
                              <Link
                                to="/policy/waiver"
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-sky-700 font-semibold underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
                              >
                                Điều khoản an toàn &amp; miễn trừ trách nhiệm
                              </Link>{' '}
                              khi tham gia hoạt động biển.
                            </>
                          )}
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Lower Summary & Actions */}
                <div className="flex flex-col gap-3 pt-4 border-t border-slate-100 mt-2">
                  {editingCartItem && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center justify-between gap-2">
                      <span>{language === 'en' ? 'Updating schedule for cart item' : 'Đang cập nhật lịch cho mục trong giỏ hàng'}</span>
                      <button
                        type="button"
                        onClick={() => navigate('/cart')}
                        className="text-amber-700 underline font-semibold hover:text-amber-900 cursor-pointer"
                      >
                        {language === 'en' ? 'Back to Cart' : 'Quay lại giỏ'}
                      </button>
                    </div>
                  )}

                  {inCartQuantity > 0 && !editingCartItem && (
                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200/80 text-sky-950 text-xs flex items-center gap-2">
                      <ShoppingCart className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span className="truncate">
                        {language === 'en' ? (
                          <>In cart: <strong className="font-bold text-sky-700">{inCartQuantity} ticket(s)</strong> for this slot</>
                        ) : (
                          <>Đã có <strong className="font-bold text-sky-700">{inCartQuantity} vé</strong> trong giỏ cho ca này</>
                        )}
                      </span>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-slate-600">
                      {language === 'en' ? 'Estimated Total:' : 'Tổng tạm tính:'}
                    </span>
                    <span className="text-2xl font-black text-[#991b1b] tabular-nums">
                      {totalPrice.toLocaleString('vi-VN')}₫
                    </span>
                  </div>

                  {isSlotFullInCart ? (
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        disabled
                        className="w-full h-12 rounded-xl font-bold text-sm flex items-center justify-center bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed"
                      >
                        {language === 'en' ? 'Maximum remaining spots added' : 'Đã thêm tối đa chỗ còn lại của ca này'}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/cart')}
                        className="w-full h-11 rounded-xl font-bold text-sm flex items-center justify-center transition-all cursor-pointer bg-[#0284c7] hover:bg-[#0369a1] text-white shadow-xs active:scale-98"
                      >
                        <ShoppingCart className="w-4 h-4 mr-2" />
                        {language === 'en' ? 'Go to Cart & Checkout' : 'Đến giỏ hàng thanh toán'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center gap-2">
                      <button
                        type="button"
                        disabled={isWeatherBlocked || isAdding}
                        onClick={() => {
                          if (isWeatherBlocked) {
                            toast.error(
                              slotSafety.reason ||
                                (language === 'en'
                                  ? 'Booking is temporarily unavailable due to unsafe marine weather.'
                                  : 'Không thể đặt suất này do điều kiện thời tiết biển không an toàn.')
                            );
                            return;
                          }
                          if (!activeSlot || isSoldOut) {
                            toast.warning(language === 'en' ? 'This slot is sold out. Please select another slot.' : 'Khung giờ này đã hết chỗ, vui lòng chọn ca khác.');
                            return;
                          }
                          if (service.waiverRequired && !isWaiverChecked) {
                            toast.warning(language === 'en' ? 'Please agree to the Safety Terms & Waiver before booking.' : 'Vui lòng tích chọn đồng ý Điều khoản an toàn & miễn trừ trách nhiệm trước khi đặt vé.');
                            return;
                          }
                          handleAddToCart();
                        }}
                        className={`flex-1 w-full h-12 rounded-xl font-bold text-sm flex items-center justify-center transition-colors shadow-xs ${
                          isWeatherBlocked
                            ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                            : isAdding
                            ? 'bg-[#0284c7] text-white scale-98 cursor-pointer'
                            : (!activeSlot || isSoldOut || (service.waiverRequired && !isWaiverChecked))
                            ? 'bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold border border-slate-300 cursor-pointer'
                            : 'bg-[#0284c7] hover:bg-[#0369a1] text-white active:scale-98 cursor-pointer'
                        }`}
                      >
                        {isWeatherBlocked
                          ? (language === 'en' ? 'Unavailable due to weather' : 'Tạm khóa do thời tiết xấu')
                          : isAdding
                          ? (editingCartItem ? (language === 'en' ? 'Updating...' : 'Đang cập nhật...') : (language === 'en' ? 'Adding...' : 'Đang thêm...'))
                          : (editingCartItem 
                              ? (language === 'en' ? 'Update Cart' : 'Cập nhật giỏ hàng') 
                              : (inCartQuantity > 0 ? (language === 'en' ? 'Add More to Cart' : 'Thêm tiếp vào giỏ') : (language === 'en' ? 'Add to Cart' : 'Thêm vào giỏ hàng')))}
                      </button>

                      {inCartQuantity > 0 && !editingCartItem && (
                        <button
                          type="button"
                          onClick={() => navigate('/cart')}
                          className="w-full sm:w-auto h-12 px-4 rounded-xl font-bold text-sm flex items-center justify-center transition-all cursor-pointer bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 active:scale-98 shrink-0"
                          title={language === 'en' ? 'Go to cart' : 'Đi tới giỏ hàng'}
                        >
                          <ShoppingCart className="w-4 h-4 mr-1.5 text-slate-600" />
                          <span>{language === 'en' ? 'View Cart' : 'Xem giỏ'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

              </div>
            </aside>
          </div>
        </div>
      </div>

      {/* Review Photo Lightbox Modal */}
      {reviewPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 sm:p-8"
          onClick={() => setReviewPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setReviewPreviewUrl(null)}
            aria-label={language === 'en' ? 'Close photo preview' : 'Đóng xem ảnh'}
            className="absolute top-5 right-5 w-10 h-10 rounded-xl bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={reviewPreviewUrl}
            alt={language === 'en' ? 'Review photo preview' : 'Xem trước ảnh đánh giá'}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Lightbox Pop-up Modal */}
      {isLightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 sm:p-8 animate-fade-in select-none"
          onClick={() => setIsLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setIsLightboxOpen(false)}
            aria-label="Đóng xem ảnh"
            className="absolute top-5 right-5 w-10 h-10 rounded-xl bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center transition-all cursor-pointer z-50 shadow-md active:scale-90"
          >
            <X className="w-5 h-5 text-slate-900" />
          </button>

          {allImages.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) => (prev - 1 + allImages.length) % allImages.length);
              }}
              aria-label="Ảnh trước"
              className="absolute left-4 sm:left-8 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center transition-all cursor-pointer z-50 shadow-md active:scale-90"
            >
              <ChevronLeft className="w-6 h-6 text-slate-900" />
            </button>
          )}

          {allImages.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) => (prev + 1) % allImages.length);
              }}
              aria-label="Ảnh sau"
              className="absolute right-4 sm:right-8 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center transition-all cursor-pointer z-50 shadow-md active:scale-90"
            >
              <ChevronRight className="w-6 h-6 text-slate-900" />
            </button>
          )}

          <div
            className="relative max-w-5xl max-h-[85vh] flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={getLightboxImageUrl(allImages[lightboxIndex])}
              alt={`${service.name} - ${lightboxIndex + 1}`}
              className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl transition-all duration-300"
            />
          </div>
        </div>
      )}

      {/* Video Lightbox Modal */}
      {isVideoModalOpen && service.videoUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 sm:p-8 animate-fade-in select-none"
          onClick={() => setIsVideoModalOpen(false)}
        >
          <button
            type="button"
            onClick={() => setIsVideoModalOpen(false)}
            aria-label={language === 'en' ? 'Close video player' : 'Đóng trình phát video'}
            className="absolute top-5 right-5 w-10 h-10 rounded-xl bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center transition-colors cursor-pointer z-50 shadow-md"
          >
            <X className="w-5 h-5 text-slate-900" />
          </button>

          <div
            className="relative w-full max-w-4xl aspect-video bg-slate-950 rounded-2xl overflow-hidden shadow-2xl border border-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            {videoModalError ? (
              <div className="relative w-full h-full flex items-center justify-center">
                <img
                  src={getCloudinaryVideoPosterUrl(service.videoUrl, { width: 1200 }) || getDetailMainImageUrl(allImages[0])}
                  alt={service.name}
                  className="absolute inset-0 w-full h-full object-cover opacity-40"
                />
                <div className="relative z-10 text-center px-6 max-w-md space-y-3">
                  <p className="text-sm sm:text-base font-semibold text-white">
                    {language === 'en'
                      ? 'Unable to load this experience video right now.'
                      : 'Không thể phát video trải nghiệm lúc này.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoModalError(false);
                      setVideoRetryNonce((prev) => prev + 1);
                    }}
                    className="inline-flex items-center justify-center px-4 h-9 rounded-xl bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    {language === 'en' ? 'Try again' : 'Thử lại'}
                  </button>
                </div>
              </div>
            ) : (
              <video
                key={`${service.videoUrl}-${videoRetryNonce}`}
                src={optimizeCloudinaryVideoUrl(service.videoUrl, {
                  width: 1280,
                  quality: 'auto:good',
                  muted: false,
                })}
                poster={getCloudinaryVideoPosterUrl(service.videoUrl, { width: 1200 }) || getDetailMainImageUrl(allImages[0])}
                controls
                autoPlay
                playsInline
                preload="metadata"
                onError={() => setVideoModalError(true)}
                className="w-full h-full object-contain bg-black"
              />
            )}
          </div>
        </div>
      )}

      {/* Flag Review Modal */}
      {flaggingReviewId &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/50 flex items-center justify-center p-4"
            onClick={() => !isSubmittingFlag && setFlaggingReviewId(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="flag-review-title"
              className="bg-white rounded-2xl border border-slate-200/80 p-6 max-w-md w-full space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 id="flag-review-title" className="text-base font-bold text-slate-900">
                  {language === 'en' ? 'Report this review' : 'Báo cáo đánh giá này'}
                </h3>
                <button
                  type="button"
                  onClick={() => setFlaggingReviewId(null)}
                  disabled={isSubmittingFlag}
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
                  aria-label={language === 'en' ? 'Close' : 'Đóng'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                {FLAG_REASON_PRESETS.map((preset) => {
                  const active = flagReasonPreset === preset.vi;
                  return (
                    <button
                      key={preset.vi}
                      type="button"
                      onClick={() => setFlagReasonPreset(preset.vi)}
                      className={`w-full text-left px-3.5 h-10 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-50 border-sky-500 text-sky-900 font-semibold'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {language === 'en' ? preset.en : preset.vi}
                    </button>
                  );
                })}
              </div>

              {flagReasonPreset === 'Lý do khác' && (
                <textarea
                  value={flagCustomReason}
                  onChange={(e) => setFlagCustomReason(e.target.value)}
                  maxLength={255}
                  rows={3}
                  placeholder={
                    language === 'en'
                      ? 'Describe the issue (max 255 characters)...'
                      : 'Mô tả lý do báo cáo (tối đa 255 ký tự)...'
                  }
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 resize-none"
                />
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFlaggingReviewId(null)}
                  disabled={isSubmittingFlag}
                  className="h-9 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {language === 'en' ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="button"
                  onClick={handleSubmitFlag}
                  disabled={isSubmittingFlag}
                  className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingFlag
                    ? language === 'en'
                      ? 'Submitting...'
                      : 'Đang gửi...'
                    : language === 'en'
                    ? 'Submit report'
                    : 'Gửi báo cáo'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </main>
  );
}

export default ExperienceDetail;
