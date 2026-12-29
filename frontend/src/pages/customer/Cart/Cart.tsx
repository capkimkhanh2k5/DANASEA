import { MoneyAmount } from "../../../components/common/MoneyAmount";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BookingStepper } from "../../../components/customer/BookingStepper";
import { useCartStore, isCartItemExpired, formatCartItemTitle, type CartItem } from "../../../store/useCartStore";
import { useAuthStore } from "../../../store/useAuthStore";
import { useLanguageStore } from "../../../store/useLanguageStore";
import { buildUnauthenticatedAuthState } from "../../../services/sessionEvents";
import { toast } from "../../../store/useToastStore";
import { bookingService } from "../../../services/bookingService";
import { serviceCatalogService } from "../../../services/serviceCatalogService";
import type { BookingDetailResponse } from "../../../types/booking";
import type { PublicFlashSaleOfferDto } from "../../../types/service";
import {
  doesHoldMatchCartItems,
  matchHoldItemsToCart,
} from "../../../utils/checkoutPaymentSession";
import { formatDisplayCode } from "../../../utils/displayCode";
import { extractErrorMessage } from "../../../utils/errorHandler";
import { FALLBACK_CARD_IMAGE } from "../../../utils/imageOptimizer";
import {
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  Clock,
  MapPin,
  ShieldCheck,
  ArrowRight,
  BadgeCheck,
  AlertTriangle,
  AlertCircle,
  CalendarX2,
} from "lucide-react";

export function Cart() {
  const navigate = useNavigate();
  const location = useLocation();
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const { isAuthenticated, accessToken } = useAuthStore();
  const { items, removeItem, removeExpiredItems, updateQuantity, updateCartItem } = useCartStore();

  const [activeHolds, setActiveHolds] = useState<BookingDetailResponse[]>([]);
  const [cancellingHoldId, setCancellingHoldId] = useState<string | null>(null);
  const [holdTickNow, setHoldTickNow] = useState<number>(Date.now);

  useEffect(() => {
    if (!isAuthenticated || !accessToken) return;
    let active = true;
    bookingService
      .getMyBookings({ status: 'HOLD', page: 0, size: 10, sortBy: 'createdAt', sortDir: 'desc' })
      .then(async (holdRes) => {
        if (!active) return;
        const nowMs = Date.now();
        const unexpired = (holdRes?.content ?? []).filter(
          (h) => h.holdExpiresAt && Date.parse(h.holdExpiresAt) > nowMs
        );
        if (unexpired.length === 0) {
          setActiveHolds([]);
          return;
        }
        const detailResults = await Promise.allSettled(
          unexpired.map((h) => bookingService.getBookingDetail(h.bookingId))
        );
        if (!active) return;
        const stillNow = Date.now();
        const validDetails = detailResults
          .filter((r): r is PromiseFulfilledResult<BookingDetailResponse> => r.status === 'fulfilled')
          .map((r) => r.value)
          .filter((d) => {
            if (d.status !== 'HOLD') return false;
            const expiry = d.holdExpiresAt || d.expiresAt;
            return Boolean(expiry) && Date.parse(expiry as string) > stillNow;
          });
        setHoldTickNow(stillNow);
        setActiveHolds(validDetails);
      })
      .catch(() => {
        if (active) setActiveHolds([]);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, accessToken]);

  useEffect(() => {
    if (activeHolds.length === 0) return;
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      setHoldTickNow(nowMs);
      setActiveHolds((prev) =>
        prev.filter((h) => {
          const expiry = h.holdExpiresAt || h.expiresAt;
          return Boolean(expiry) && Date.parse(expiry as string) > nowMs;
        })
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeHolds.length]);

  const visibleActiveHolds = useMemo(() => {
    if (!isAuthenticated || !accessToken) return [];
    return activeHolds.filter((h) => {
      const expiry = h.holdExpiresAt || h.expiresAt;
      return Boolean(expiry) && Date.parse(expiry as string) > holdTickNow;
    });
  }, [isAuthenticated, accessToken, activeHolds, holdTickNow]);

  const handleCancelHold = useCallback(
    async (bookingId: string) => {
      if (cancellingHoldId) return;
      setCancellingHoldId(bookingId);
      try {
        await bookingService.cancelBookingHold(bookingId);
        setActiveHolds((prev) => prev.filter((h) => h.bookingId !== bookingId));
        toast.success(isEn ? "Booking hold cancelled" : "Đã hủy giữ chỗ");
      } catch (err) {
        toast.error(
          extractErrorMessage(
            err,
            isEn
              ? "Could not cancel booking hold. Please try again."
              : "Không thể hủy giữ chỗ. Vui lòng thử lại."
          )
        );
      } finally {
        setCancellingHoldId(null);
      }
    },
    [cancellingHoldId, isEn]
  );

  const formatHoldRemaining = (expiryIso: string | undefined) => {
    if (!expiryIso) return "00:00";
    const diffSec = Math.max(0, Math.ceil((Date.parse(expiryIso) - holdTickNow) / 1000));
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const expiredItems = useMemo(() => items.filter(isCartItemExpired), [items]);
  const hasExpiredItems = expiredItems.length > 0;
  const validItems = useMemo(() => items.filter((item) => !isCartItemExpired(item)), [items]);
  const validTotalPrice = validItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  const { holdViews, unheldItems, hasBlockingActiveHold } = useMemo(() => {
    const usedIds = new Set<string>();
    const views = visibleActiveHolds.map((hold) => {
      const match = matchHoldItemsToCart(hold.items || [], items, usedIds);
      for (const id of match.matchedCartItemIds) {
        usedIds.add(id);
      }
      const matchesEntireCart =
        visibleActiveHolds.length === 1 &&
        validItems.length > 0 &&
        doesHoldMatchCartItems(hold.items || [], validItems);
      return {
        hold,
        entries: match.entries,
        matchesEntireCart,
      };
    });
    const remainingItems = items.filter((item) => !usedIds.has(item.id));
    const entireCartHeld = views.length === 1 && views[0].matchesEntireCart;
    const blockingHold = views.length > 0 && !entireCartHeld;
    return {
      holdViews: views,
      unheldItems: remainingItems,
      hasBlockingActiveHold: blockingHold,
    };
  }, [visibleActiveHolds, items, validItems]);

  const cartServiceIdsKey = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...items.map((item) => item.serviceId),
            ...activeHolds.flatMap((h) => (h.items || []).map((sub) => sub.serviceId)),
          ].filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        )
      )
        .sort()
        .join(','),
    [items, activeHolds]
  );

  const [localizedServicesState, setLocalizedServicesState] = useState<{
    key: string;
    services: Record<string, { name: string; thumbnailUrl?: string; address?: string; price?: number; flashSales?: PublicFlashSaleOfferDto[] }>;
  }>({ key: '', services: {} });

  useEffect(() => {
    if (!cartServiceIdsKey) return;
    let active = true;
    const targetKey = `${language}:${cartServiceIdsKey}`;
    const ids = cartServiceIdsKey.split(',');

    async function loadLocalizedServiceMetadata() {
      const nextServices: Record<string, { name: string; thumbnailUrl?: string; address?: string; price?: number; flashSales?: PublicFlashSaleOfferDto[] }> = {};
      for (let i = 0; active && i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50);
        const page = await serviceCatalogService.getServices({ ids: batch, size: batch.length }).catch(() => null);
        for (const svc of page?.content ?? []) {
          if (svc.id && svc.name) {
            nextServices[svc.id] = {
              name: (isEn && svc.nameEn) || svc.name,
              thumbnailUrl: svc.primaryImageUrl,
              address: svc.address,
              price: svc.price,
              flashSales: svc.flashSales,
            };
          }
        }
      }
      if (active) {
        setLocalizedServicesState({ key: targetKey, services: nextServices });
      }
    }

    void loadLocalizedServiceMetadata();
    return () => {
      active = false;
    };
  }, [cartServiceIdsKey, language, isEn]);

  const localizedServices =
    localizedServicesState.key === `${language}:${cartServiceIdsKey}`
      ? localizedServicesState.services
      : {};

  const flashSaleCartCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of validItems) {
      if (item.flashSaleId) {
        counts[item.flashSaleId] = (counts[item.flashSaleId] ?? 0) + item.quantity;
      }
    }
    return counts;
  }, [validItems]);

  const switchCartItemToRegularPrice = useCallback(
    async (item: CartItem, fallbackPrice?: number) => {
      let regularPrice =
        item.originalUnitPrice && item.originalUnitPrice > item.unitPrice
          ? item.originalUnitPrice
          : fallbackPrice;
      if (!regularPrice || regularPrice <= item.unitPrice) {
        try {
          const detail = await serviceCatalogService.getServiceDetail(item.serviceId);
          const matchedOpt = item.optionId
            ? detail.options?.find((opt) => opt.id === item.optionId)
            : detail.options?.[0];
          regularPrice = matchedOpt?.price ?? detail.price ?? item.unitPrice;
        } catch {
          regularPrice = regularPrice ?? item.unitPrice;
        }
      }
      updateCartItem(item.id, {
        flashSaleId: undefined,
        unitPrice: regularPrice ?? item.unitPrice,
        originalUnitPrice: undefined,
      });
      toast.success(
        isEn
          ? 'Switched item to regular price.'
          : 'Đã chuyển mục này sang áp dụng giá gốc.'
      );
    },
    [isEn, updateCartItem]
  );

  const handleCheckout = () => {
    if (items.length === 0 || hasExpiredItems || hasBlockingActiveHold) return;
    if (!isAuthenticated || !accessToken) {
      navigate('/auth', { state: buildUnauthenticatedAuthState(location) });
      return;
    }
    navigate('/checkout');
  };

  const renderCartItemCard = (item: CartItem, lockedByHold = false) => {
    const isExpired = isCartItemExpired(item);
    const serviceMeta = localizedServices[item.serviceId];
    const title =
      formatCartItemTitle(item, serviceMeta?.name, isEn) ||
      (isEn ? 'Da Nang Ocean Experience' : 'Trải nghiệm biển Đà Nẵng');
    const image = item.thumbnailUrl || serviceMeta?.thumbnailUrl || FALLBACK_CARD_IMAGE;
    const location = item.locationName || serviceMeta?.address || '';
    const vendor = item.vendorName || (isEn ? 'Partner' : 'Đối tác');
    const dateStr = item.selectedDate || item.date || '';
    const timeStr = item.timeSlot || (isEn ? 'Not specified' : 'Chưa cập nhật');
    const matchedFlashOffer = item.flashSaleId
      ? serviceMeta?.flashSales?.find((fs) => fs.flashSaleId === item.flashSaleId)
      : undefined;
    const totalSaleQtyInCart = item.flashSaleId ? (flashSaleCartCounts[item.flashSaleId] ?? item.quantity) : 0;
    const personalFlashLimit = matchedFlashOffer
      ? (matchedFlashOffer.userRemaining ?? matchedFlashOffer.maxPerUser ?? null)
      : null;
    const isFlashUserExhausted = Boolean(
      item.flashSaleId && matchedFlashOffer?.userRemaining != null && matchedFlashOffer.userRemaining <= 0
    );
    const isFlashUserLimitExceeded = Boolean(
      item.flashSaleId &&
        !isFlashUserExhausted &&
        personalFlashLimit != null &&
        totalSaleQtyInCart > personalFlashLimit
    );
    const isFlashSaleSoldOut = Boolean(
      item.flashSaleId &&
        matchedFlashOffer &&
        (matchedFlashOffer.remainingQuota <= 0 || matchedFlashOffer.availability !== 'AVAILABLE')
    );
    const showFlashSaleWarning =
      !lockedByHold && !isExpired && (isFlashUserExhausted || isFlashUserLimitExceeded || isFlashSaleSoldOut);
    const fallbackRegularPrice =
      matchedFlashOffer?.originalPrice ?? serviceMeta?.price ?? item.originalUnitPrice;

    return (
      <article
        key={item.id}
        className={`p-5 rounded-2xl bg-white shadow-xs transition-shadow relative overflow-hidden flex flex-col sm:flex-row gap-5 border ${
          isExpired
            ? 'border-rose-200/90 bg-rose-50/20'
            : lockedByHold
              ? 'border-amber-200/80'
              : 'border-slate-200/80 hover:shadow-md'
        }`}
      >
        {/* Photo Thumbnail */}
        <div className="w-full sm:w-48 h-36 rounded-xl overflow-hidden shrink-0 relative bg-slate-100">
          <img className={`w-full h-full object-cover ${isExpired ? 'grayscale-40 opacity-90' : ''}`} alt={title} src={image} />
          {isExpired && (
            <div className="absolute inset-0 bg-slate-900/30 flex items-center justify-center p-2 text-center">
              <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold shadow-md flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                {isEn ? "Expired slot" : "Đã qua giờ"}
              </span>
            </div>
          )}
        </div>

        {/* Content Details */}
        <div className="flex-1 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs text-slate-600 truncate">
                <BadgeCheck className="w-4 h-4 text-sky-600 shrink-0" />
                <span className="font-semibold text-slate-800 truncate">{vendor}</span>
              </div>

              <div className="flex items-center gap-2">
                {isExpired && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-xs font-semibold border border-rose-200 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    {isEn ? "Past departure" : "Quá giờ khởi hành"}
                  </span>
                )}
                {!lockedByHold && (
                  <button
                    onClick={() => removeItem(item.id)}
                    aria-label={isEn ? "Remove item" : "Xoá mục trải nghiệm"}
                    title={isEn ? "Remove from cart" : "Xoá khỏi giỏ"}
                    className="text-slate-400 hover:text-rose-600 transition-colors p-1 cursor-pointer"
                    type="button"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight leading-snug line-clamp-2">
              {title}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-600">
            <div className={`flex items-center gap-1.5 truncate ${isExpired ? 'text-rose-600 font-semibold' : ''}`}>
              <Clock className={`w-3.5 h-3.5 shrink-0 ${isExpired ? 'text-rose-500' : 'text-slate-400'}`} />
              <span className="truncate">{timeStr}, {dateStr}</span>
            </div>
            <div className="flex items-center gap-1.5 truncate">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{location}</span>
            </div>
          </div>

          {showFlashSaleWarning && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-medium leading-snug">
                {isFlashUserExhausted
                  ? (isEn
                      ? 'You have used all Flash Sale quota for this package. Switch to regular price to proceed.'
                      : 'Bạn đã hết lượt ưu đãi Flash Sale cho gói này. Vui lòng chuyển sang giá gốc để đặt tiếp.')
                  : isFlashSaleSoldOut
                  ? (isEn
                      ? 'Flash Sale quota has just sold out. Switch to regular price to continue.'
                      : 'Suất ưu đãi Flash Sale vừa hết. Vui lòng chuyển sang giá gốc để tiếp tục.')
                  : (isEn
                      ? `Your cart exceeds the Flash Sale limit (${personalFlashLimit}/guest). Reduce quantity or switch to regular price.`
                      : `Tổng số lượng trong giỏ vượt quá giới hạn Flash Sale (${personalFlashLimit} suất/khách). Hãy giảm số lượng hoặc chuyển sang giá gốc.`)}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {isFlashUserLimitExceeded && personalFlashLimit != null && personalFlashLimit > 0 && item.quantity > personalFlashLimit && (
                  <button
                    type="button"
                    onClick={() => updateQuantity(item.id, personalFlashLimit)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold text-amber-900 hover:bg-amber-100/70 transition-colors cursor-pointer"
                  >
                    {isEn ? `Set ${personalFlashLimit}` : `Giảm còn ${personalFlashLimit}`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void switchCartItemToRegularPrice(item, fallbackRegularPrice)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {isEn ? 'Switch to regular price' : 'Chuyển sang giá gốc'}
                </button>
              </div>
            </div>
          )}

          {/* Footer Controls: Quantity & Price */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              {/* Quantity Controls - Airbnb Circular Steppers */}
              <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                <button
                  type="button"
                  onClick={() => updateQuantity(item.id, item.quantity - 1)}
                  disabled={lockedByHold || isExpired || item.quantity <= 1}
                  title={lockedByHold ? (isEn ? "Cancel hold to edit quantity" : "Hủy giữ chỗ để sửa số lượng") : undefined}
                  className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-3 text-xs font-bold text-slate-900 tabular-nums">
                  {item.quantity}
                  {item.pricingUnit === 'PER_PACKAGE' ? (isEn ? ' pkg' : ' gói') : ''}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuantity(item.id, item.quantity + 1)}
                  disabled={
                    lockedByHold ||
                    isExpired ||
                    (typeof item.maxCapacity === 'number' &&
                      item.maxCapacity > 0 &&
                      item.quantity >= item.maxCapacity)
                  }
                  title={lockedByHold ? (isEn ? "Cancel hold to edit quantity" : "Hủy giữ chỗ để sửa số lượng") : undefined}
                  className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {item.pricingUnit === 'PER_PACKAGE' && item.participantsCount ? (
                <span className="text-xs text-slate-500 tabular-nums">
                  {item.participantsCount} {isEn ? 'guests' : 'người'}
                </span>
              ) : null}

              <Link
                to={`/tour/${item.serviceId}?editCartItemId=${item.id}`}
                className={`text-xs font-semibold hover:underline ${
                  isExpired ? 'text-rose-600 hover:text-rose-800' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isExpired
                  ? (isEn ? "Reschedule new slot" : "Chọn lại ca khởi hành mới")
                  : (isEn ? "View details" : "Xem lại chi tiết")}
              </Link>
            </div>

            <div className="flex items-baseline gap-1 text-right">
              <span className={`text-base sm:text-lg font-bold tabular-nums ${isExpired ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                <MoneyAmount amount={(item.quantity * item.unitPrice)} />
              </span>
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <main className="w-full pt-20 bg-white min-h-[calc(100vh-80px)] flex-1">
      <div className="flex flex-col w-full">
        {/* Sub-Header Progress Stepper Bar */}
        <section className="w-full bg-slate-50/70 border-b border-slate-200/80">
          <BookingStepper currentStep={1} />
        </section>

        {/* Main Content Layout - Airbnb 1280px Grid */}
        <section className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Experiences List */}
            <div className="lg:col-span-8 flex flex-col gap-6">
              <div className="border-b border-slate-200/80 pb-4">
                <h1 className="text-2xl sm:text-[28px] font-bold text-slate-900 tracking-tight">
                  {isEn ? "Your Cart" : "Giỏ hàng của bạn"}
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  {items.length} {isEn ? "experiences in cart" : "trải nghiệm trong giỏ hàng"}
                  {validItems.length > 0 && validItems.length !== items.length && (
                    <span className="text-emerald-700 font-semibold ml-1">
                      ({validItems.length} {isEn ? "ready to reserve" : "hợp lệ sẵn sàng giữ chỗ"})
                    </span>
                  )}
                </p>
              </div>

              {/* Active Booking Holds wrapping matched cart cards directly inside */}
              {holdViews.length > 0 && (
                <div className="w-full flex flex-col gap-4">
                  {holdViews.map(({ hold, entries, matchesEntireCart }) => {
                    const holdCode = `#${formatDisplayCode(hold.bookingId, "BK")}`;
                    const expiryIso = hold.holdExpiresAt || hold.expiresAt;
                    const isCancelling = cancellingHoldId === hold.bookingId;
                    return (
                      <section
                        key={hold.bookingId}
                        className="w-full rounded-2xl border-2 border-amber-300/90 bg-amber-50/40 p-4 sm:p-5 flex flex-col gap-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-amber-200/80">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-md bg-amber-100/90 text-amber-900 border border-amber-300/80 text-xs font-semibold tracking-tight">
                              {isEn ? "ON HOLD" : "ĐANG GIỮ CHỖ"}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-600">
                              {holdCode}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-amber-900 text-xs font-semibold">
                            <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                            <span>{isEn ? "Time left:" : "Còn lại:"}</span>
                            <span className="font-mono tabular-nums text-sm font-bold">
                              {formatHoldRemaining(expiryIso)}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col gap-3">
                          {entries.map(({ holdItem, matchedCartItem }) => {
                            if (matchedCartItem) {
                              return renderCartItemCard(matchedCartItem, true);
                            }
                            const serviceMeta = localizedServices[holdItem.serviceId];
                            const holdTitle =
                              serviceMeta?.name ||
                              (isEn ? "Marine Activity" : "Trải nghiệm biển");
                            const image = serviceMeta?.thumbnailUrl || FALLBACK_CARD_IMAGE;
                            const location = serviceMeta?.address || "";
                            const timeLabel = holdItem.bookingTime
                              ? String(holdItem.bookingTime).slice(0, 5)
                              : "";
                            return (
                              <article
                                key={holdItem.id}
                                className="p-5 rounded-2xl bg-white shadow-xs border border-amber-200/80 flex flex-col sm:flex-row gap-5"
                              >
                                <div className="w-full sm:w-48 h-36 rounded-xl overflow-hidden shrink-0 bg-slate-100">
                                  <img
                                    className="w-full h-full object-cover"
                                    alt={holdTitle}
                                    src={image}
                                  />
                                </div>
                                <div className="flex-1 flex flex-col justify-between gap-3 min-w-0">
                                  <div className="flex flex-col gap-1.5">
                                    <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight leading-snug line-clamp-2">
                                      {holdTitle}
                                    </h2>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-600">
                                      <div className="flex items-center gap-1.5 truncate">
                                        <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                                        <span className="truncate">
                                          {timeLabel ? `${timeLabel}, ` : ""}
                                          {holdItem.bookingDate}
                                        </span>
                                      </div>
                                      {location && (
                                        <div className="flex items-center gap-1.5 truncate">
                                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                          <span className="truncate">{location}</span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                                    <span className="text-xs font-semibold text-slate-700 tabular-nums">
                                      {isEn ? `Quantity: ${holdItem.quantity}` : `Số lượng: ${holdItem.quantity}`}
                                      {holdItem.participantsCount
                                        ? ` · ${holdItem.participantsCount} ${isEn ? "guests" : "người"}`
                                        : ""}
                                    </span>
                                    <span className="text-base sm:text-lg font-bold tabular-nums text-slate-900">
                                      <MoneyAmount amount={Number(holdItem.subtotal || 0)} />
                                    </span>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-amber-200/80">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs text-slate-600">
                              {isEn ? "Hold subtotal:" : "Tạm tính giữ chỗ:"}
                            </span>
                            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                              <MoneyAmount amount={Number(hold.totalAmount || 0)} />
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCancelHold(hold.bookingId)}
                              disabled={isCancelling}
                              className="px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-xs font-semibold text-amber-950 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {isCancelling
                                ? (isEn ? "Cancelling..." : "Đang hủy...")
                                : (isEn ? "Cancel hold" : "Hủy giữ chỗ")}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  matchesEntireCart
                                    ? "/checkout"
                                    : `/checkout?bookingId=${encodeURIComponent(hold.bookingId)}`
                                )
                              }
                              disabled={isCancelling}
                              className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {isEn ? "Continue to payment" : "Tiếp tục thanh toán"}
                            </button>
                          </div>
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}

              {/* Expired Items Alert Banner */}
              {hasExpiredItems && (
                <div className="p-4 rounded-2xl bg-rose-50/90 border border-rose-200/90 text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-150">
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-rose-100 flex items-center justify-center text-rose-700 shrink-0 mt-0.5 sm:mt-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-rose-900">
                        {isEn ? "Some experiences have passed departure time" : `Có ${expiredItems.length} trải nghiệm đã qua thời gian khởi hành`}
                      </h4>
                      <p className="text-xs text-rose-700 mt-0.5">
                        {isEn
                          ? "Please remove expired items or select a new departure slot to proceed to checkout."
                          : "Vui lòng xóa các mục đã hết hạn hoặc chọn lại ca mới để tiếp tục đặt chỗ."}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={removeExpiredItems}
                    className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors shadow-2xs self-start sm:self-auto flex items-center gap-1.5"
                  >
                    <CalendarX2 className="w-3.5 h-3.5" />
                    <span>{isEn ? "Remove expired items" : "Xóa các mục đã hết hạn"}</span>
                  </button>
                </div>
              )}

              {items.length === 0 && visibleActiveHolds.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 bg-white rounded-2xl border border-slate-200/80 shadow-xs text-center px-4">
                  <ShoppingCart className="w-10 h-10 text-slate-400 mb-3" />
                  <h2 className="text-lg font-bold text-slate-900 mb-1">
                    {isEn ? "Your cart is empty" : "Giỏ hàng của bạn đang trống"}
                  </h2>
                  <p className="text-slate-600 text-sm max-w-md mb-6 leading-relaxed">
                    {isEn
                      ? "Explore sunrise paddleboarding, coral scuba diving, or parasailing in Da Nang to add to your cart."
                      : "Khám phá các tour cano lặn biển, chèo SUP bình minh hoặc dù bay tại Đà Nẵng để thêm vào giỏ hàng."}
                  </p>
                  <Link 
                    to="/" 
                    className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-medium text-sm shadow-xs transition-colors inline-flex items-center gap-2"
                  >
                    <span>{isEn ? "Explore Experiences" : "Khám phá trải nghiệm"}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ) : (
                unheldItems.map((item) => renderCartItemCard(item, false))
              )}

            </div>

            {/* Right Column: Sticky Order Summary - Airbnb Reservation Card Style */}
            <aside className="lg:col-span-4 flex flex-col gap-4 lg:sticky lg:top-24">
              <div className="p-6 rounded-2xl bg-white shadow-xs border border-slate-200/80 flex flex-col gap-4">
                <h2 className="text-lg font-bold text-slate-900 pb-3 border-b border-slate-100">
                  {isEn ? "Order Summary" : "Tóm tắt đơn hàng"}
                </h2>
                
                <div className="flex flex-col gap-2.5 text-sm text-slate-600">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                    <span>
                      {isEn ? `Subtotal (${validItems.length} valid items)` : `Tạm tính (${validItems.length} trải nghiệm hợp lệ)`}
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      <MoneyAmount amount={validTotalPrice} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-700 font-medium">
                    <span>{isEn ? "DANASEA Service Fee" : "Phí dịch vụ DANASEA"}</span>
                    <span>{isEn ? "Free" : "Miễn phí"}</span>
                  </div>
                </div>
                
                <div className="pt-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-slate-100">
                  <div>
                    <p className="text-xs text-slate-700 font-semibold">
                      {isEn ? "Total Amount" : "Tổng thanh toán"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {isEn ? "Taxes & marine insurance included" : "Đã gồm thuế & bảo hiểm biển"}
                    </p>
                  </div>
                  <MoneyAmount amount={validTotalPrice} fit className="basis-40 grow text-right text-slate-900 font-extrabold leading-tight [--money-max-font:1.5rem]" />
                </div>

                {/* Safety & Cancellation Notice */}
                <div className="pt-3 border-t border-slate-100 flex items-start gap-2.5 mt-1">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="flex-1 text-xs">
                    <p className="font-bold text-slate-900">
                      {isEn ? "100% Booking Protection" : "Bảo vệ đặt chỗ 100%"}
                    </p>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">
                      {isEn
                        ? "100% refund guarantee when ocean conditions are unsafe for activities."
                        : "Cam kết hoàn tiền 100% khi thời tiết biển không đảm bảo an toàn."}
                    </p>
                  </div>
                </div>

                {/* Primary CTA - Ocean Blue DANASEA Button */}
                <button 
                  onClick={handleCheckout} 
                  disabled={items.length === 0 || hasExpiredItems || hasBlockingActiveHold}
                  className={`w-full py-3.5 rounded-xl font-bold text-sm flex items-center justify-center transition-colors cursor-pointer ${
                    items.length > 0 && !hasExpiredItems && !hasBlockingActiveHold
                      ? 'bg-[#0284c7] hover:bg-[#0369a1] text-white active:scale-95 shadow-xs' 
                      : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  }`} 
                  type="button"
                >
                  {hasExpiredItems
                    ? (isEn ? "Resolve expired items to proceed" : "Xử lý ca hết hạn để tiếp tục")
                    : hasBlockingActiveHold
                      ? (isEn ? "Resolve active hold to proceed" : "Hủy hoặc hoàn tất lượt giữ chỗ trước")
                      : (isEn ? "Proceed to Checkout" : "Tiến hành thanh toán")}
                </button>

                {hasBlockingActiveHold && (
                  <p className="text-xs text-amber-800 text-center font-medium leading-normal">
                    {isEn
                      ? "You have an active booking hold. Continue payment for that hold or cancel it before checking out the full cart."
                      : "Bạn đang có lượt giữ chỗ chưa hoàn tất. Hãy tiếp tục thanh toán lượt đang giữ hoặc bấm Hủy giữ chỗ trước khi thanh toán toàn bộ giỏ hàng."}
                  </p>
                )}

                {hasExpiredItems && (
                  <p className="text-xs text-rose-700 text-center font-medium leading-normal">
                    {isEn
                      ? "Cart has experiences with past departure times. Remove or change slot to checkout."
                      : "Giỏ hàng có trải nghiệm đã qua giờ khởi hành. Hãy xóa hoặc chọn lại ca mới để thanh toán."}
                  </p>
                )}
              </div>
            </aside>
          </div>
        </section>
      </div>
    </main>
  );
}
