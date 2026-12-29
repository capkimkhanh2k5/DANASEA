import { MoneyAmount } from "../../../components/common/MoneyAmount";
import { formatVnd } from "../../../utils/formatVnd";
import { BookingStepper } from "../../../components/customer/BookingStepper";
import {
  computeCheckoutPricing,
  isPlatformVoucherDisabled,
} from "./checkoutPricing";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useCartStore, isCartItemExpired, formatCartItemTitle, type CartItem } from "../../../store/useCartStore";
import { CHECKOUT_BOOKING_PARAM } from "../../../components/customer/bookingHold";
import { useAuthStore } from "../../../store/useAuthStore";
import { useAuthHydrated } from "../../../hooks/useAuthHydrated";
import { buildUnauthenticatedAuthState } from "../../../services/sessionEvents";
import { useLanguageStore } from "../../../store/useLanguageStore";
import { toast } from "../../../store/useToastStore";
import { bookingService } from "../../../services/bookingService";
import { orderService } from "../../../services/orderService";
import { customerDiscountService } from "../../../services/customerDiscountService";
import { serviceCatalogService } from "../../../services/serviceCatalogService";
import { fetchRegularCartPrice } from "../../../services/regularCartPrice";
import { weatherService } from "../../../services/weatherService";
import { resolveAdvanceSafetyState, type ResolvedAdvanceSafety } from "../../../utils/weatherSafety";
import type { DiscountCodeResponse } from "../../../types/adminDiscountCode";
import type { PublicVendorPromotionDto } from "../../../types/service";
import { paymentService } from "../../../services/paymentService";
import type { BookingHoldResponse } from "../../../types/booking";
import type {
  DiscountPreviewResponse,
  OrderPaymentStatusResponse,
  OrderResponse,
  PaymentProviderType,
  PublicDiscountCodeResponse,
} from "../../../types/order";
import { getCardThumbnailUrl, FALLBACK_CARD_IMAGE } from "../../../utils/imageOptimizer";
import { contactErrors, holdState } from "../../../utils/customerRules";
import { extractErrorMessage } from "../../../utils/errorHandler";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  classifyPendingOrderStatus,
  doesHoldMatchCartItems,
  getPendingOrder,
  getSavedHoldId,
  saveHoldId,
  savePendingOrder,
  savePurchasedItems,
} from "../../../utils/checkoutPaymentSession";
import { PaymentProviderLogo } from "../../../components/common/PaymentProviderLogo";
import {
  Timer,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Loader2,
  Tag,
  X,
} from "lucide-react";

const VALID_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const paymentMethods = [
  {
    provider: "VNPAY",
    name: "Cổng VNPAY (QR Pay / Thẻ ATM & Quốc tế)",
    nameEn: "VNPAY Gateway (QR Pay / ATM & International Cards)",
    description: "Hỗ trợ quét mã QR qua 30+ ứng dụng ngân hàng",
    descriptionEn: "Supports QR scanning via 30+ Vietnamese banking apps",
  },
  {
    provider: "PAYPAL",
    name: "Cổng PayPal (Thẻ quốc tế Visa, MasterCard)",
    nameEn: "PayPal Gateway (Visa, MasterCard, Amex)",
    description: "Dành cho du khách quốc tế hoặc thanh toán ngoại tệ",
    descriptionEn: "Recommended for international travelers and multi-currency",
  },
  {
    provider: "PAYOS",
    name: "payOS (VietQR)",
    nameEn: "payOS (VietQR)",
    description: "Quét mã VietQR bằng ứng dụng ngân hàng",
    descriptionEn: "Instant VietQR code scanning with banking apps",
  },
  {
    provider: "ZALOPAY",
    name: "ZaloPay",
    nameEn: "ZaloPay Wallet",
    description: "Thanh toán qua ví điện tử ZaloPay",
    descriptionEn: "Fast checkout using ZaloPay e-wallet",
  },
] as const;

const defaultPaymentProviders: PaymentProviderType[] = ["VNPAY", "PAYPAL"];

interface CheckoutPaymentError {
  response?: {
    status?: number;
    data?: {
      code?: string;
      errorCode?: string;
      flashSaleId?: string;
      slotId?: string;
      message?: string;
      missingSubOrders?: Array<{ subOrderId: string; waiverVersion?: number; contentLanguage?: string }>;
      missingWaivers?: Array<{ subOrderId: string; waiverVersion?: number; contentLanguage?: string }>;
    };
  };
}

interface HoldErrorDetail {
  kind: "active_hold" | "insufficient" | "flash_sale" | "unavailable" | "server";
  title: string;
  message: string;
  flashSaleId?: string;
  slotId?: string;
}

const FLASH_SALE_HOLD_CODES = new Set([
  "FLASH_SALE_USER_LIMIT_EXCEEDED",
  "FLASH_SALE_QUOTA_EXHAUSTED",
  "FLASH_SALE_BUDGET_EXHAUSTED",
  "FLASH_SALE_UNAVAILABLE",
  "FLASH_SALE_PRICE_CHANGED",
  "FLASH_SALE_OPTION_MISMATCH",
  "FLASH_SALE_INELIGIBLE_OPTION",
  "FLASH_SALE_NOT_FOUND",
  "INVALID_FLASH_SALE_PRICE",
]);

function resolveHoldError(err: unknown, isEn: boolean): HoldErrorDetail {
  const response = (err as CheckoutPaymentError)?.response;
  const status = response?.status;
  const code = (response?.data?.code || response?.data?.errorCode || "").toUpperCase();

  if (code === "ACTIVE_BOOKING_HOLD_EXISTS") {
    return {
      kind: "active_hold",
      title: isEn
        ? "You already have an active booking hold"
        : "Bạn đang có một lượt giữ chỗ khác chưa hoàn tất",
      message: isEn
        ? "Each account can only hold one booking at a time. Please return to your Cart to continue payment or cancel the existing hold."
        : "Mỗi tài khoản chỉ được giữ chỗ tối đa 1 lượt cùng lúc. Vui lòng quay lại Giỏ hàng để tiếp tục thanh toán hoặc hủy lượt giữ chỗ cũ.",
    };
  }
  if (FLASH_SALE_HOLD_CODES.has(code)) {
    const affectedItem = { flashSaleId: response?.data?.flashSaleId, slotId: response?.data?.slotId };
    if (code === "FLASH_SALE_USER_LIMIT_EXCEEDED") {
      return {
        kind: "flash_sale",
        ...affectedItem,
        title: isEn
          ? "You have reached your Flash Sale limit"
          : "Bạn đã dùng hết lượt ưu đãi Flash Sale",
        message: isEn
          ? "Your account has reached the maximum Flash Sale quantity allowed for this package. You can continue booking at the regular price or go back to adjust your cart."
          : "Tài khoản của bạn đã đạt giới hạn suất ưu đãi Flash Sale cho gói dịch vụ này. Bạn có thể tiếp tục đặt với giá gốc hoặc quay lại giỏ hàng để điều chỉnh số lượng.",
      };
    }
    if (code === "FLASH_SALE_QUOTA_EXHAUSTED" || code === "FLASH_SALE_BUDGET_EXHAUSTED") {
      return {
        kind: "flash_sale",
        ...affectedItem,
        title: isEn
          ? "Flash Sale spots have sold out"
          : "Ưu đãi Flash Sale đã hết suất",
        message: isEn
          ? "All Flash Sale promotional slots have just been claimed. You can continue booking this departure at the regular price."
          : "Chương trình Flash Sale vừa hết suất ưu đãi. Bạn vẫn có thể tiếp tục đặt suất khởi hành này với giá gốc.",
      };
    }
    return {
      kind: "flash_sale",
      ...affectedItem,
      title: isEn
        ? "Flash Sale promotion is no longer available"
        : "Ưu đãi Flash Sale không còn áp dụng",
      message: isEn
        ? "This Flash Sale offer has ended or its price has changed. You can continue booking at the regular price."
        : "Chương trình Flash Sale đã kết thúc hoặc giá vừa được cập nhật. Bạn có thể tiếp tục đặt dịch vụ này với giá gốc.",
    };
  }
  if (code === "SLOT_NOT_AVAILABLE" || code === "DEPARTURE_CANCELLED_FOR_WEATHER") {
    return {
      kind: "unavailable",
      title: isEn ? "This departure slot is no longer available" : "Suất khởi hành không còn khả dụng",
      message: extractErrorMessage(err, isEn ? "Choose another departure." : "Vui lòng chọn ca khởi hành khác."),
    };
  }
  if (code === "INSUFFICIENT_INVENTORY" || status === 409) {
    return {
      kind: "insufficient",
      title: isEn
        ? "Not enough spots available for this slot"
        : "Suất khởi hành hiện không đủ chỗ trống",
      message: isEn
        ? "Remaining capacity is lower than your selected quantity. Another guest may have just booked, or you still have an unpaid order holding seats on this slot."
        : "Số chỗ còn trống hiện ít hơn số lượng bạn đặt — có thể do khách khác vừa đặt hoặc bạn đang có một đơn Chờ thanh toán giữ chỗ ở cùng suất này.",
    };
  }
  if (
    code === "INVALID_BOOKING_STATE" ||
    (status !== undefined && status >= 400 && status < 500)
  ) {
    return {
      kind: "unavailable",
      title: isEn
        ? "This departure slot is no longer available"
        : "Suất khởi hành không còn khả dụng",
      message: extractErrorMessage(
        err,
        isEn
          ? "Please return to your cart and pick another slot."
          : "Vui lòng quay lại giỏ hàng để chọn suất khởi hành khác."
      ),
    };
  }
  return {
    kind: "server",
    title: isEn
      ? "Temporary connection issue"
      : "Lỗi kết nối hệ thống tạm thời",
    message: extractErrorMessage(
      err,
      isEn
        ? "Could not reach DANASEA server. Please try again in a moment."
        : "Không thể kết nối máy chủ DANASEA. Vui lòng thử lại sau ít giây."
    ),
  };
}

export function Checkout() {
  const authHydrated = useAuthHydrated();
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const location = useLocation();
  const cart = useCartStore(state => state.items);
  const [params] = useSearchParams();
  if (!authHydrated) {
    return <main className="w-full pt-20 bg-white min-h-[calc(100vh-80px)] flex-1" />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/auth" replace state={buildUnauthenticatedAuthState(location)} />;
  }
  const booking = params.get(CHECKOUT_BOOKING_PARAM);
  const key = booking !== null ? 'booking:' + booking : JSON.stringify(cart.map(item =>
    [item.id, item.serviceId, item.slotId, item.optionId, item.quantity, item.participantsCount, item.flashSaleId]));
  return <CheckoutSession key={key} />;
}

function CheckoutSession() {
  const navigate = useNavigate();
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const { items: cartItems, getTotalPrice } = useCartStore();
  const { user, isAuthenticated } = useAuthStore();
  const [searchParams] = useSearchParams();

  // Booking mode: checkout of an existing hold (e.g. created from the AI assistant chat)
  // instead of the cart. Hold data is loaded from the backend, never from the cart.
  const bookingParam = searchParams.get(CHECKOUT_BOOKING_PARAM);
  const isBookingMode = bookingParam !== null;
  const holdBookingId = bookingParam && VALID_UUID_REGEX.test(bookingParam) ? bookingParam : null;

  const cartFingerprint = cartItems.map(({ id, slotId, optionId, quantity }) =>
    JSON.stringify([id, slotId, optionId, quantity])).sort();
  const pendingOrderKey = isBookingMode
    ? `danasea_checkout_order:${JSON.stringify([user?.id, ["booking", holdBookingId]])}`
    : `danasea_checkout_order:${JSON.stringify([user?.id, cartFingerprint])}`;
  const holdSessionKey = `danasea_checkout_hold:${JSON.stringify([user?.id, cartFingerprint])}`;
  const pendingOrder = getPendingOrder(pendingOrderKey);

  // Booking Hold State
  const [bookingHold, setBookingHold] = useState<BookingHoldResponse | null>(null);
  const [bookingLoadFailed, setBookingLoadFailed] = useState<string | null>(null);
  const [holdErrorDetail, setHoldErrorDetail] = useState<HoldErrorDetail | null>(null);
  const [departureCancelled, setDepartureCancelled] = useState(false);
  const [switchingToRegularPrice, setSwitchingToRegularPrice] = useState(false);
  const recoverableFlashItems = useMemo(() => {
    if (holdErrorDetail?.kind !== "flash_sale") return [];
    const flashItems = cartItems.filter((item) => Boolean(item.flashSaleId));
    const { flashSaleId, slotId } = holdErrorDetail;
    return flashSaleId
      ? flashItems.filter((item) => item.flashSaleId === flashSaleId && (!slotId || item.slotId === slotId))
      : flashItems.length === 1 ? flashItems : [];
  }, [cartItems, holdErrorDetail]);
  const [holdServiceNames, setHoldServiceNames] = useState<Record<string, string>>({});
  const [waiverPreviews, setWaiverPreviews] = useState<Array<{ serviceId: string; title: string; content: string }>>([]);

  const items = useMemo<CartItem[]>(() => {
    if (!isBookingMode) {
      return cartItems.map((item) => ({
        ...item,
        serviceName: formatCartItemTitle(item, holdServiceNames[item.serviceId], isEn),
      }));
    }
    return (bookingHold?.items ?? []).map((item) => ({
      id: item.id,
      serviceId: item.serviceId,
      vendorId: item.vendorId,
      slotId: item.slotId,
      quantity: item.quantity,
      unitPrice: Number(item.price),
      serviceName: holdServiceNames[item.serviceId] ?? "",
      thumbnailUrl: "",
      date: String(item.bookingDate ?? ""),
      selectedDate: String(item.bookingDate ?? ""),
      timeSlot: item.bookingTime ? String(item.bookingTime).slice(0, 5) : "",
    }));
  }, [isBookingMode, cartItems, bookingHold, holdServiceNames, isEn]);
  const [now, setNow] = useState(Date.now);
  const [pendingStatus, setPendingStatus] = useState<OrderPaymentStatusResponse & { orderId: string }>();
  const [pendingOrderDetail, setPendingOrderDetail] = useState<OrderResponse | null>(null);

  // Customer Contact Info State
  const [editedName, setFullName] = useState<string>();
  const [editedPhone, setPhone] = useState<string>();
  const [editedEmail, setEmail] = useState<string>();
  const fullName = editedName ?? user?.fullName ?? '';
  const phone = editedPhone ?? user?.phone ?? '';
  const email = editedEmail ?? user?.email ?? '';
  const errors = contactErrors(fullName, phone, email, isEn);
  const invalidContact = Object.values(errors).some(Boolean);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [touchedFields, setTouchedFields] = useState<{ name?: boolean; phone?: boolean; email?: boolean }>({});
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const waiverCheckboxRef = useRef<HTMLInputElement | null>(null);
  const showNameError = (submitAttempted || touchedFields.name || editedName !== undefined) && Boolean(errors.name);
  const showPhoneError = (submitAttempted || touchedFields.phone || editedPhone !== undefined) && Boolean(errors.phone);
  const showEmailError = (submitAttempted || touchedFields.email || editedEmail !== undefined) && Boolean(errors.email);
  const [resumeUnavailable, setResumeUnavailable] = useState(false);
  const submitting = useRef(false);
  const pendingHoldLeaveNoticeRef = useRef<{
    active: boolean;
    remainingText: string;
    isEn: boolean;
    skipNotice: boolean;
  } | null>(null);
  const [notes, setNotes] = useState<string>("");
  const [weatherSafetyBySlot, setWeatherSafetyBySlot] = useState<Record<string, ResolvedAdvanceSafety>>({});
  const [isCheckingWeather, setIsCheckingWeather] = useState<boolean>(false);

  const checkoutSlotEntries = useMemo(() => {
    const seen = new Set<string>();
    const entries: Array<{ slotId: string; serviceName: string }> = [];
    for (const item of items) {
      if (!item.slotId || !VALID_UUID_REGEX.test(item.slotId) || seen.has(item.slotId)) continue;
      seen.add(item.slotId);
      entries.push({
        slotId: item.slotId,
        serviceName: item.serviceName || (isEn ? 'Selected experience' : 'Trải nghiệm đã chọn'),
      });
    }
    return entries;
  }, [items, isEn]);

  const checkoutSlotKey = checkoutSlotEntries.map((e) => e.slotId).sort().join(',');

  const evaluateCheckoutWeather = useCallback(
    async (entries: Array<{ slotId: string; serviceName: string }>): Promise<Record<string, ResolvedAdvanceSafety>> => {
      if (entries.length === 0) return {};
      const settled = await Promise.allSettled(
        entries.map((entry) => weatherService.checkAdvanceSafety({ slotId: entry.slotId }))
      );
      const next: Record<string, ResolvedAdvanceSafety> = {};
      entries.forEach((entry, idx) => {
        const result = settled[idx];
        if (result.status === 'fulfilled') {
          next[entry.slotId] = resolveAdvanceSafetyState(result.value);
        } else {
          next[entry.slotId] = {
            level: 'UNKNOWN',
            isBlocked: false,
            reason: isEn
              ? 'Insufficient weather safety data for this slot.'
              : 'Chưa đủ dữ liệu an toàn thời tiết cho suất này.',
          };
        }
      });
      return next;
    },
    [isEn]
  );

  useEffect(() => {
    if (checkoutSlotEntries.length === 0) {
      setWeatherSafetyBySlot({});
      setIsCheckingWeather(false);
      return;
    }
    let active = true;
    setIsCheckingWeather(true);
    void evaluateCheckoutWeather(checkoutSlotEntries)
      .then((res) => {
        if (active) setWeatherSafetyBySlot(res);
      })
      .finally(() => {
        if (active) setIsCheckingWeather(false);
      });
    return () => {
      active = false;
    };
  }, [checkoutSlotKey, checkoutSlotEntries, evaluateCheckoutWeather]);

  const redWeatherSlots = useMemo(
    () => checkoutSlotEntries.filter((e) => weatherSafetyBySlot[e.slotId]?.level === 'RED'),
    [checkoutSlotEntries, weatherSafetyBySlot]
  );
  const yellowWeatherSlots = useMemo(
    () => checkoutSlotEntries.filter((e) => weatherSafetyBySlot[e.slotId]?.level === 'YELLOW'),
    [checkoutSlotEntries, weatherSafetyBySlot]
  );
  const unknownWeatherSlots = useMemo(
    () => checkoutSlotEntries.filter((e) => weatherSafetyBySlot[e.slotId]?.level === 'UNKNOWN'),
    [checkoutSlotEntries, weatherSafetyBySlot]
  );
  const hasRedWeather = redWeatherSlots.length > 0;

  const pendingOrderId = pendingOrder?.id;
  const paymentStatus = pendingStatus?.orderId === pendingOrderId ? pendingStatus : undefined;

  // Payment Method
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderType>();
  const [availableProviders, setAvailableProviders] = useState(defaultPaymentProviders);
  const visiblePaymentMethods = paymentMethods.filter(({ provider }) =>
    (isAuthenticated ? availableProviders : defaultPaymentProviders).includes(provider));
  const preferredProvider = selectedProvider ?? paymentStatus?.activeProvider ?? pendingOrder?.provider;
  const paymentProvider = visiblePaymentMethods.find(({ provider }) => provider === preferredProvider)?.provider
    ?? visiblePaymentMethods[0]?.provider;

  useEffect(() => {
    if (!isAuthenticated) return;
    const controller = new AbortController();
    paymentService.getAvailableProviders(controller.signal).then((providers) => {
      if (!controller.signal.aborted) setAvailableProviders(providers);
    }).catch(() => {
      if (!controller.signal.aborted) setAvailableProviders(defaultPaymentProviders);
    });
    return () => controller.abort();
  }, [isAuthenticated]);

  const deadline = pendingOrderId
    ? paymentStatus?.danaseaDeadlineAt
    : bookingHold?.holdExpiresAt || bookingHold?.expiresAt;
  const deadlineMillis = deadline ? Date.parse(deadline) : NaN;
  const rawCountdown = Number.isFinite(deadlineMillis)
    ? Math.max(0, Math.ceil((deadlineMillis - now) / 1000))
    : undefined;
  const countdown =
    rawCountdown === undefined
      ? undefined
      : pendingOrderId
        ? rawCountdown
        : Math.min(300, rawCountdown);
  const isHoldExpired = resumeUnavailable || countdown === 0 || paymentStatus?.isExpired === true;

  // Promo Code State
  const [promoInput, setPromoInput] = useState<string>("");
  const [discountPreview, setDiscountPreview] = useState<DiscountPreviewResponse | null>(null);
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [promoError, setPromoError] = useState<string>("");
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [isApplyingPromo, setIsApplyingPromo] = useState<boolean>(false);
  const [availableVouchers, setAvailableVouchers] = useState<DiscountCodeResponse[]>([]);
  const [vendorVouchers, setVendorVouchers] = useState<PublicVendorPromotionDto[]>([]);
  const [platformVouchers, setPlatformVouchers] = useState<PublicDiscountCodeResponse[]>([]);
  const [isLoadingVouchers, setIsLoadingVouchers] = useState<boolean>(false);

  // Payment processing state
  const [isProcessingPayment, setIsProcessingPayment] = useState<boolean>(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Redirect to cart if empty (cart mode only)
  useEffect(() => {
    if (!isBookingMode && items.length === 0 && !isProcessingPayment) {
      navigate('/cart');
    }
  }, [isBookingMode, items.length, isProcessingPayment, navigate]);

  // Load an existing hold by id (AI assistant handoff)
  useEffect(() => {
    if (!isBookingMode || !holdBookingId || !isAuthenticated) return;
    let active = true;
    bookingService.getBookingDetail(holdBookingId).then((detail) => {
      if (!active) return;
      const resumable = detail.status === "HOLD"
        || (detail.status === "PENDING_PAYMENT" && Boolean(getPendingOrder(pendingOrderKey)));
      if (!resumable) {
        setBookingLoadFailed(isEn
          ? "This booking hold is no longer valid. Check My Orders or ask the assistant for a new confirmation card."
          : "Lượt giữ chỗ này không còn hiệu lực. Hãy xem mục Đơn hàng của tôi hoặc nhờ trợ lý tạo thẻ xác nhận mới.");
        return;
      }
      setNow(Date.now());
      setBookingHold(detail);
    }).catch(() => {
      if (active) {
        setBookingLoadFailed(isEn
          ? "Could not load this booking hold. It may have expired or belong to another account."
          : "Không tải được lượt giữ chỗ. Có thể đã hết hạn hoặc thuộc tài khoản khác.");
      }
    });
    return () => { active = false; };
  }, [isBookingMode, holdBookingId, isAuthenticated, pendingOrderKey, isEn]);

  // Resolve service names & real waiver content for items in checkout
  const checkoutServiceKey = useMemo(
    () =>
      Array.from(
        new Set([
          ...(bookingHold?.items ?? []).map((item) => item.serviceId),
          ...cartItems.map((item) => item.serviceId),
        ])
      )
        .filter((id) => VALID_UUID_REGEX.test(id))
        .sort()
        .join(","),
    [bookingHold?.items, cartItems]
  );
  useEffect(() => {
    if (!checkoutServiceKey) return;
    let active = true;
    Promise.all(
      checkoutServiceKey.split(",").map((serviceId) =>
        serviceCatalogService
          .getServiceDetail(serviceId, { silent: true })
          .then((detail) => ({
            serviceId,
            title: (isEn && detail.nameEn) || detail.name,
            waiverContent: detail.waiverRequired ? (detail.waiverContent || "").trim() : "",
          }))
          .catch(() => undefined)
      )
    ).then((entries) => {
      if (!active) return;
      const valid = entries.filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
      setHoldServiceNames(Object.fromEntries(valid.map((entry) => [entry.serviceId, entry.title])));
      setWaiverPreviews(
        valid
          .filter((entry) => Boolean(entry.waiverContent))
          .map((entry) => ({ serviceId: entry.serviceId, title: entry.title, content: entry.waiverContent }))
      );
    });
    return () => {
      active = false;
    };
  }, [checkoutServiceKey, isEn]);

  // Reuse the in-flight promise across StrictMode effect replays.
  const [attempt, setAttempt] = useState(0);
  const [waiverAccepted, setWaiverAccepted] = useState(false);

  const handleRestartHold = useCallback(() => {
    savePendingOrder(pendingOrderKey, null);
    saveHoldId(holdSessionKey, null);
    setPendingStatus(undefined);
    setPendingOrderDetail(null);
    setResumeUnavailable(false);
    setBookingLoadFailed(null);
    setHoldErrorDetail(null);
    setDepartureCancelled(false);
    setBookingHold(null);
    setPaymentError(null);
    setAttempt((value) => value + 1);
  }, [pendingOrderKey, holdSessionKey]);

  useEffect(() => {
    if (!isAuthenticated || !pendingOrderId) return;
    const controller = new AbortController();
    paymentService.getOrderPaymentStatus(pendingOrderId, controller.signal).then((status) => {
      if (controller.signal.aborted) return;
      setNow(Date.now());
      const resolution = classifyPendingOrderStatus(status);
      if (resolution === "expired") {
        savePendingOrder(pendingOrderKey, null);
        setPendingOrderDetail(null);
        if (!isBookingMode) {
          setPendingStatus(undefined);
          setResumeUnavailable(false);
          setBookingLoadFailed(null);
          setBookingHold(null);
          setPaymentError(null);
          setAttempt((value) => value + 1);
        } else {
          setPendingStatus({ ...status, orderId: pendingOrderId });
        }
        return;
      }
      if (resolution === "paid") {
        savePendingOrder(pendingOrderKey, null);
        setPendingStatus({ ...status, orderId: pendingOrderId });
        setResumeUnavailable(true);
        return;
      }
      setPendingStatus({ ...status, orderId: pendingOrderId });
      orderService.getOrderDetail(pendingOrderId).then((detail) => {
        if (!controller.signal.aborted) setPendingOrderDetail(detail);
      }).catch(() => {});
    }).catch((err) => {
      if (controller.signal.aborted) return;
      const httpStatus = (err as CheckoutPaymentError)?.response?.status;
      if (!isBookingMode && (httpStatus === 403 || httpStatus === 404)) {
        savePendingOrder(pendingOrderKey, null);
        setPendingStatus(undefined);
        setPendingOrderDetail(null);
        setBookingLoadFailed(null);
        setBookingHold(null);
        setAttempt((value) => value + 1);
      }
      // Otherwise the submit handler will check the authoritative status again.
    });
    return () => controller.abort();
  }, [isAuthenticated, pendingOrderId, isBookingMode, pendingOrderKey]);
  const holdRequest = useRef<{ attempt: number; customer?: string; request: Promise<BookingHoldResponse> } | null>(null);
  const phase = bookingLoadFailed ? 'failed' : holdState(bookingHold, now);
  const canSubmit = isAuthenticated && !isHoldExpired && !departureCancelled
    && (Boolean(pendingOrderId) || phase === 'ready');
  const showWaiverError = submitAttempted && !waiverAccepted;

  useEffect(() => {
    if (resumeUnavailable || isBookingMode || !isAuthenticated || items.length === 0 || getPendingOrder(pendingOrderKey)) return;
    let active = true;

    const holdItems = items.map((i) => ({
      slotId: i.slotId,
      quantity: i.quantity,
      optionId: i.optionId,
      participantsCount: i.participantsCount ?? i.quantity,
      allowSplit: false,
      ...(i.flashSaleId ? { flashSaleId: i.flashSaleId } : {}),
    }));

    if (!items.every((item) => VALID_UUID_REGEX.test(item.slotId) && VALID_UUID_REGEX.test(item.serviceId))) {
      useCartStore.getState().clearCart();
      navigate('/cart');
      return;
    }

    if (items.some(isCartItemExpired)) {
      navigate('/cart');
      return;
    }

    const acquireHold = async (): Promise<BookingHoldResponse> => {
      const savedHoldId = getSavedHoldId(holdSessionKey);
      if (savedHoldId && VALID_UUID_REGEX.test(savedHoldId)) {
        try {
          const existing = await bookingService.getBookingDetail(savedHoldId);
          if (holdState(existing) === 'ready') {
            return existing;
          }
        } catch {
          // Existing hold is gone or inaccessible; check server holds below.
        }
        saveHoldId(holdSessionKey, null);
      }
      // Cross-device / cleared-storage fallback: resume a matching active HOLD from BE.
      try {
        const myHolds = await bookingService.getMyBookings({
          status: 'HOLD',
          page: 0,
          size: 10,
          sortBy: 'createdAt',
          sortDir: 'desc',
        });
        const nowMs = Date.now();
        const activeCandidates = (myHolds?.content ?? [])
          .filter((h) => h.holdExpiresAt && Date.parse(h.holdExpiresAt) > nowMs)
          .slice(0, 5);
        for (const candidate of activeCandidates) {
          try {
            const detail = await bookingService.getBookingDetail(candidate.bookingId);
            if (holdState(detail) === 'ready' && doesHoldMatchCartItems(detail.items, holdItems)) {
              saveHoldId(holdSessionKey, detail.bookingId);
              return detail;
            }
          } catch {
            // Skip inaccessible candidate and continue checking.
          }
        }
      } catch {
        // Non-fatal: fall through to creating a new hold.
      }
      const created = await bookingService.holdBooking({ items: holdItems });
      saveHoldId(holdSessionKey, created.bookingId);
      return created;
    };

    if (holdRequest.current?.attempt !== attempt || holdRequest.current.customer !== user?.id) {
      holdRequest.current = { attempt, customer: user?.id, request: acquireHold() };
    }
    holdRequest.current.request.then(hold => {
      if (active) {
        setNow(Date.now());
        setHoldErrorDetail(null);
        setBookingLoadFailed(null);
        setBookingHold(hold);
      }
    }).catch((err) => {
      if (active) {
        const detail = resolveHoldError(err, isEn);
        setHoldErrorDetail(detail);
        setBookingLoadFailed(detail.message);
      }
    });
    return () => { active = false; };
  }, [items, isBookingMode, isAuthenticated, navigate, pendingOrderKey, holdSessionKey, attempt, user?.id, resumeUnavailable, isEn]);

  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const hasActiveHold = !pendingOrderId && !isHoldExpired && Boolean(bookingHold?.bookingId);

  useEffect(() => {
    const secs = countdown ?? 0;
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    pendingHoldLeaveNoticeRef.current = {
      active: hasActiveHold,
      remainingText: `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`,
      isEn,
      skipNotice: pendingHoldLeaveNoticeRef.current?.skipNotice ?? false,
    };
  }, [hasActiveHold, countdown, isEn]);

  useEffect(() => {
    if (!hasActiveHold || isProcessingPayment) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasActiveHold, isProcessingPayment]);

  useEffect(() => {
    pendingHoldLeaveNoticeRef.current = null;
    return () => {
      const info = pendingHoldLeaveNoticeRef.current;
      pendingHoldLeaveNoticeRef.current = null;
      if (info?.active && !info.skipNotice) {
        toast.info(
          info.isEn
            ? `Your spot is still held in Cart (${info.remainingText} left).`
            : `Suất của bạn vẫn đang được giữ trong Giỏ hàng (còn ${info.remainingText}).`
        );
      }
    };
  }, []);

  // Promo Code Handler
  // Load real available personal vouchers + shop vouchers for services currently in cart
  useEffect(() => {
    if (!isVoucherModalOpen) return;
    let isMounted = true;
    setIsLoadingVouchers(true);

    const uniqueServiceIds = Array.from(new Set(items.map((item) => item.serviceId).filter(Boolean)));
    const personalPromise = customerDiscountService
      .getMyDiscountCodes({ size: 50 })
      .then((res) => res.content || [])
      .catch(() => [] as DiscountCodeResponse[]);

    const vendorPromise = Promise.all(
      uniqueServiceIds.map((serviceId) =>
        serviceCatalogService
          .getServiceDetail(serviceId, { silent: true })
          .then((detail) => detail.vendorPromotions || [])
          .catch(() => [] as PublicVendorPromotionDto[])
      )
    ).then((lists) => {
      const seen = new Set<string>();
      const merged: PublicVendorPromotionDto[] = [];
      for (const list of lists) {
        for (const promo of list) {
          if (promo.code && !seen.has(promo.code)) {
            seen.add(promo.code);
            merged.push(promo);
          }
        }
      }
      return merged;
    });

    const platformPromise = orderService
      .getPublicPlatformVouchers({ size: 50 })
      .catch(() => [] as PublicDiscountCodeResponse[]);

    Promise.all([personalPromise, vendorPromise, platformPromise])
      .then(([personal, shopPromos, publicPlatform]) => {
        if (!isMounted) return;
        const nowMs = Date.now();
        const platformCodes = new Set(publicPlatform.map((p) => p.code));
        const usablePersonal = personal.filter((v) => {
          if (v.isActive === false) return false;
          if (v.maxUses != null && (v.usedCount ?? 0) >= v.maxUses) return false;
          if (v.validTo && new Date(v.validTo).getTime() <= nowMs) return false;
          if (platformCodes.has(v.code)) return false;
          return true;
        });
        setAvailableVouchers(usablePersonal);
        setVendorVouchers(shopPromos);
        setPlatformVouchers(publicPlatform);
      })
      .finally(() => {
        if (isMounted) {
          setIsLoadingVouchers(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [isVoucherModalOpen, items]);

  const applyPromoCode = async (rawCode: string) => {
    setPromoError("");
    const code = rawCode.trim().toUpperCase();
    if (!code) return;

    setIsApplyingPromo(true);

    if (bookingHold?.bookingId) {
      try {
        const preview = await orderService.previewDiscount({
          bookingId: bookingHold.bookingId,
          code,
        });

        if (preview.valid) {
          setDiscountPreview(preview);
          setAppliedPromoCode(code);
        } else {
          setPromoError(preview.message || "Mã khuyến mãi không hợp lệ hoặc không áp dụng cho đơn này.");
        }
      } catch (err: unknown) {
        console.warn('[Checkout] Lỗi áp dụng voucher từ hệ thống:', err instanceof Error ? err.name : "Error");
        setPromoError("Mã khuyến mãi không tồn tại hoặc đã hết hạn.");
      } finally {
        setIsApplyingPromo(false);
      }
    } else {
      setPromoError("Chưa có phiên giữ chỗ hợp lệ để áp dụng mã.");
      setIsApplyingPromo(false);
    }
  };

  const handleApplyPromo = () => applyPromoCode(promoInput);

  const handleRemovePromo = () => {
    setDiscountPreview(null);
    setAppliedPromoCode(null);
    setPromoInput("");
    setPromoError("");
  };

  // Calculate final total (authoritative from bookingHold when available so Flash Sale pricing matches backend)
  const rawTotal = bookingHold?.totalAmount != null ? Number(bookingHold.totalAmount) : getTotalPrice();
  const {
    allCartItemsAreFlashSale,
    discountAmount,
    flashSaleDiscountAmount,
    preFlashSaleTotal,
    finalTotal,
  } = computeCheckoutPricing({
    rawTotal,
    isBookingMode,
    items,
    discountPreview,
  });

  // Submit Payment Handler
  const handlePayment = async () => {
    if (isHoldExpired) {
      setPaymentError(
        language === 'en'
          ? 'Hold window expired. Please return to your cart and select a slot again.'
          : 'Thời hạn đã kết thúc. Vui lòng quay lại giỏ hàng để chọn lại suất.'
      );
      return;
    }
    if (!paymentProvider || isProcessingPayment || submitting.current || !canSubmit) return;
    if (finalTotal <= 0) {
      setPaymentError(
        isEn
          ? 'Orders with a 0 đ payable total cannot be submitted. Please remove or change the voucher.'
          : 'Không thể thanh toán đơn hàng có tổng tiền 0 đ. Vui lòng gỡ hoặc đổi mã giảm giá.'
      );
      return;
    }
    if ((!pendingOrder && invalidContact) || !waiverAccepted) {
      setSubmitAttempted(true);
      if (!pendingOrder && errors.name) {
        nameInputRef.current?.focus();
        nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (!pendingOrder && errors.phone) {
        phoneInputRef.current?.focus();
        phoneInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (!pendingOrder && errors.email) {
        emailInputRef.current?.focus();
        emailInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (!waiverAccepted) {
        waiverCheckboxRef.current?.focus();
        waiverCheckboxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    if (!pendingOrder && holdState(bookingHold) !== 'ready') return;
    submitting.current = true;
    setIsProcessingPayment(true);
    setPaymentError(null);

    if (isAuthenticated) {
      try {
        // Re-check live advance weather safety right before creating order / payment intent
        if (checkoutSlotEntries.length > 0) {
          const freshWeather = await evaluateCheckoutWeather(checkoutSlotEntries);
          setWeatherSafetyBySlot(freshWeather);
          const blockedEntry = checkoutSlotEntries.find((entry) => freshWeather[entry.slotId]?.isBlocked);
          if (blockedEntry) {
            const blockedReason = freshWeather[blockedEntry.slotId]?.reason;
            setIsProcessingPayment(false);
            setPaymentError(
              blockedReason
                ? `${blockedEntry.serviceName}: ${blockedReason}`
                : isEn
                  ? `${blockedEntry.serviceName}: Payment blocked due to unsafe marine weather.`
                  : `${blockedEntry.serviceName}: Tạm khóa thanh toán do điều kiện thời tiết biển không an toàn.`
            );
            return;
          }
        }

        // Resume the same order after an uncertain payment submission or browser refresh.
        let orderRes;
        if (pendingOrder) {
          try {
            orderRes = await orderService.getOrderDetail(pendingOrder.id);
          } catch (error) {
            const { status } = (error as CheckoutPaymentError).response ?? {};
            if (status === 403 || status === 404) {
              setResumeUnavailable(true);
              savePendingOrder(pendingOrderKey, null);
            }
            throw error;
          }
          if (orderRes.status !== "PENDING_PAYMENT") {
            savePendingOrder(pendingOrderKey, null);
            setResumeUnavailable(true);
            setIsProcessingPayment(false);
            setPaymentError(
              language === 'en'
                ? 'This order has already been processed. Please check your Orders page.'
                : 'Đơn hàng này đã được xử lý. Vui lòng kiểm tra trạng thái trong mục Đơn hàng.'
            );
            return;
          }
        } else {
          if (!bookingHold || holdState(bookingHold) !== 'ready') {
            setIsProcessingPayment(false);
            return;
          }
          orderRes = await orderService.createOrder({
            bookingId: bookingHold.bookingId,
            contactName: fullName.trim(),
            contactPhone: phone.trim().replace(/[ ().-]/g, ''),
            contactEmail: email.trim(),
            customerNotes: notes.trim() || undefined,
            discountCode: appliedPromoCode || undefined,
          });
          if (pendingHoldLeaveNoticeRef.current) {
            pendingHoldLeaveNoticeRef.current.skipNotice = true;
          }
          saveHoldId(holdSessionKey, null);
        }
        const orderId = orderRes.id;
        const currentStatus = pendingOrder
          ? await paymentService.getOrderPaymentStatus(orderId)
          : undefined;
        if (currentStatus) {
          setPendingStatus({ ...currentStatus, orderId });
          if (currentStatus.isExpired || currentStatus.orderStatus !== "PENDING_PAYMENT"
              || currentStatus.paymentStatus !== "UNPAID") {
            setIsProcessingPayment(false);
            setPaymentError(currentStatus.isExpired
              ? (language === 'en'
                  ? 'Order payment window expired. Please return to your cart and select a slot again.'
                  : 'Đơn hàng đã hết hạn thanh toán. Vui lòng quay lại giỏ hàng để chọn lại suất.')
              : (language === 'en'
                  ? 'This order has already been processed. Please check your Orders page.'
                  : 'Đơn hàng đã được xử lý. Vui lòng kiểm tra trạng thái trong mục Đơn hàng.'));
            return;
          }
        }
        if (currentStatus?.activeProvider && currentStatus.activeProvider !== paymentProvider
            && currentStatus.activeProvider !== paymentStatus?.activeProvider) {
          setIsProcessingPayment(false);
          setPaymentError(
            language === 'en'
              ? 'The active payment method changed. Please review your selection before switching providers.'
              : 'Phương thức đang giữ giao dịch đã thay đổi. Vui lòng kiểm tra lựa chọn trước khi đổi cổng.'
          );
          return;
        }
        savePendingOrder(pendingOrderKey, { id: orderId, provider: paymentProvider });

        // 2. Synchronize safety waiver acceptance only after explicit user confirmation
        const orderSubOrders = orderRes.items || orderRes.subOrders || [];
        const pendingWaivers = orderSubOrders.filter(
          (sub) => sub.waiverRequired && !sub.waiverAccepted
        );

        if (pendingWaivers.length > 0) {
          if (!waiverAccepted) {
            setIsProcessingPayment(false);
            setPaymentError(
              isEn
                ? "Please review and accept the marine safety waiver before paying."
                : "Vui lòng đọc và xác nhận điều khoản miễn trừ an toàn biển trước khi thanh toán."
            );
            return;
          }
          await Promise.all(
            pendingWaivers.map((sub) => {
              const subId = sub.id || sub.subOrderId;
              if (!subId) return Promise.resolve();
              return orderService.acceptSubOrderWaiver(subId, {
                accepted: true,
                version: sub.waiverVersion || 1,
                language: isEn ? 'EN' : (sub.waiverLanguage || 'VI'),
              });
            })
          );
        }

        // 3. Create Payment Intent
        const submitIntent = () => currentStatus
          ? paymentService.continuePayment(orderId, { provider: paymentProvider }, currentStatus)
          : paymentService.createPaymentIntent(orderId, { provider: paymentProvider });

        let payRes;
        try {
          payRes = await submitIntent();
        } catch (error) {
          const data = (error as CheckoutPaymentError).response?.data;
          const missingWaivers = data?.missingSubOrders ?? data?.missingWaivers;
          if ((data?.errorCode ?? data?.code) === "WAIVER_ACCEPTANCE_REQUIRED" && Array.isArray(missingWaivers)) {
            if (!waiverAccepted) {
              setIsProcessingPayment(false);
              setPaymentError(
                isEn
                  ? "Please confirm the marine safety waiver to proceed with payment."
                  : "Vui lòng xác nhận điều khoản miễn trừ an toàn biển để tiếp tục thanh toán."
              );
              return;
            }
            await Promise.all(
              missingWaivers.map((m) =>
                orderService.acceptSubOrderWaiver(m.subOrderId, {
                  accepted: true,
                  version: m.waiverVersion || 1,
                  language: (isEn ? 'EN' : (m.contentLanguage || 'VI')).toUpperCase(),
                })
              )
            );
            payRes = await submitIntent();
          } else {
            throw error;
          }
        }

        // 4. Backend returns paymentReference (which contains the gateway redirect URL)
        const gatewayUrl = payRes.paymentUrl || payRes.paymentReference;
        if (gatewayUrl && (gatewayUrl.startsWith("http://") || gatewayUrl.startsWith("https://"))) {
          savePurchasedItems(payRes.paymentId, isBookingMode ? [] : items.map(({ id, quantity }) => ({ id, quantity })));
          window.location.assign(gatewayUrl);
          return;
        } else {
          setIsProcessingPayment(false);
          setPaymentError(isEn ? "Failed to get payment link from gateway. Please try again or select another method." : "Không nhận được liên kết thanh toán từ cổng. Vui lòng thử lại hoặc chọn phương thức khác.");
          return;
        }
      } catch (err) {
        const error = err as CheckoutPaymentError;
        const code = error.response?.data?.code ?? error.response?.data?.errorCode;
        if (code === "PAYMENT_WINDOW_EXPIRED") {
          savePendingOrder(pendingOrderKey, null);
          setResumeUnavailable(true);
        }
        if (code === "DEPARTURE_CANCELLED_FOR_WEATHER") {
          setDepartureCancelled(true);
        }
        setIsProcessingPayment(false);
        setPaymentError(error.response?.data?.message || (isEn ? "Failed to initialize payment transaction. Please check your connection and retry." : "Không thể khởi tạo giao dịch thanh toán. Vui lòng kiểm tra lại kết nối và thử lại."));
        return;
      } finally {
        submitting.current = false;
      }
    } else {
      submitting.current = false;
      setIsProcessingPayment(false);
      setPaymentError(isEn ? "Please log in with your customer account to complete payment." : "Vui lòng đăng nhập tài khoản Khách hàng để tiến hành thanh toán vé.");
      return;
    }
  };

  if (isBookingMode && !bookingHold) {
    const blockedMessage = !holdBookingId
      ? (isEn ? "Invalid booking link." : "Liên kết giữ chỗ không hợp lệ.")
      : bookingLoadFailed;
    return (
      <main className="w-full pt-20 bg-white min-h-[calc(100vh-80px)] flex-1">
        <div className="max-w-md mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
          {!isAuthenticated ? (
            <>
              <p className="text-sm text-slate-700">
                {isEn ? "Please sign in to continue to payment." : "Vui lòng đăng nhập để tiếp tục thanh toán."}
              </p>
              <Link
                to="/auth"
                state={{ returnTo: `/checkout?${CHECKOUT_BOOKING_PARAM}=${bookingParam ?? ""}` }}
                className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-sm font-semibold"
              >
                {isEn ? "Sign in" : "Đăng nhập"}
              </Link>
            </>
          ) : blockedMessage ? (
            <>
              <AlertCircle className="w-6 h-6 text-amber-600" />
              <p role="alert" className="text-sm text-slate-700">{blockedMessage}</p>
              <button
                type="button"
                onClick={() => navigate("/explore")}
                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-800 cursor-pointer"
              >
                {isEn ? "Explore services" : "Khám phá dịch vụ"}
              </button>
            </>
          ) : (
            <p role="status" className="text-sm text-slate-600 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              {isEn ? "Loading your booking hold…" : "Đang tải lượt giữ chỗ…"}
            </p>
          )}
        </div>
      </main>
    );
  }

  if (!isBookingMode && items.length === 0) return null;

  return (
    <main className="w-full pt-20 bg-white min-h-[calc(100vh-80px)] flex-1">
      <div className="flex flex-col w-full">
        {/* Sub-Header Progress Stepper Bar */}
        <section className="w-full bg-slate-50/70 border-b border-slate-200/80">
          <BookingStepper currentStep={2} />
        </section>

        {/* Main Checkout Area */}
        <div className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="pb-6 border-b border-slate-200/80 mb-8">
            <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight">
              {isEn ? "Review Booking & Checkout" : "Xác nhận thông tin & Thanh toán"}
            </h1>
            <p className="text-[13px] text-slate-600 mt-1">
              {isEn 
                ? "Review your marine itinerary, traveler details, and select a secure payment method"
                : "Kiểm tra lịch trình biển Sơn Trà, người tham gia và lựa chọn phương thức thanh toán an toàn"}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            
            {/* LEFT COLUMN: Checkout Forms */}
            <div className="lg:col-span-7 flex flex-col gap-6">
              {paymentError && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{paymentError}</span>
                </div>
              )}

              {/* Form Container Card */}
              <div className="w-full rounded-2xl bg-white p-6 shadow-xs border border-slate-200/80 flex flex-col gap-6">
                {/* Hold Timer Header */}
                <div className="flex items-center justify-between pb-4 border-b border-slate-100 flex-wrap gap-3">
                  {!resumeUnavailable && !pendingOrderId && phase === 'failed' ? (() => {
                    const detail = holdErrorDetail ?? {
                      kind: "server" as const,
                      title: isEn ? "Could not hold your spot" : "Không thể giữ chỗ",
                      message:
                        bookingLoadFailed && bookingLoadFailed !== "failed"
                          ? bookingLoadFailed
                          : isEn
                            ? "Please try again or choose another slot."
                            : "Vui lòng thử lại hoặc chọn suất khác.",
                    };
                    const toneClass =
                      detail.kind === "server"
                        ? "bg-rose-50 border-rose-200 text-rose-900"
                        : "bg-amber-50 border-amber-200 text-amber-950";
                    const iconClass =
                      detail.kind === "server" ? "text-rose-600" : "text-amber-700";

                    return (
                      <div
                        role="alert"
                        className={`w-full rounded-xl border p-3.5 text-xs sm:text-sm space-y-2 ${toneClass}`}
                      >
                        <div className="flex items-start gap-2 font-bold">
                          <AlertCircle className={`w-4 h-4 mt-0.5 shrink-0 ${iconClass}`} aria-hidden="true" />
                          <span>{detail.title}</span>
                        </div>
                        <p className="leading-relaxed pl-6">{detail.message}</p>
                        <div className="flex flex-wrap items-center gap-2 pl-6 pt-1">
                          {detail.kind === "flash_sale" && !isBookingMode && recoverableFlashItems.length > 0 && (
                            <button
                              type="button"
                              disabled={switchingToRegularPrice}
                              onClick={async () => {
                                if (switchingToRegularPrice) return;
                                setSwitchingToRegularPrice(true);
                                try {
                                  const store = useCartStore.getState();
                                  const prices = await Promise.all(recoverableFlashItems.map(async (item) => [
                                    item.id,
                                    { flashSaleId: item.flashSaleId!, unitPrice: await fetchRegularCartPrice(item) },
                                  ] as const));
                                  saveHoldId(holdSessionKey, null);
                                  store.applyRegularPrices(store.activeScope, new Map(prices));
                                } catch {
                                  toast.error(isEn
                                    ? "Could not verify the regular price. Please try again."
                                    : "Chưa xác minh được giá gốc. Vui lòng thử lại.");
                                } finally {
                                  setSwitchingToRegularPrice(false);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-60 text-xs font-semibold text-white transition-colors cursor-pointer"
                            >
                              {switchingToRegularPrice
                                ? (isEn ? "Switching..." : "Đang chuyển...")
                                : (isEn ? "Continue at regular price" : "Tiếp tục đặt với giá gốc")}
                            </button>
                          )}
                          {detail.kind === "insufficient" && (
                            <Link
                              to="/profile/orders"
                              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-semibold text-amber-900 hover:bg-amber-100/70 transition-colors"
                            >
                              {isEn ? "Check My Orders" : "Kiểm tra Đơn hàng của tôi"}
                            </Link>
                          )}
                          {!isBookingMode && (
                            <Link
                              to="/cart"
                              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                            >
                              {isEn ? "Back to Cart" : "Quay lại giỏ hàng"}
                            </Link>
                          )}
                          {!isBookingMode && detail.kind !== "flash_sale" && (
                            <button
                              type="button"
                              onClick={() => {
                                saveHoldId(holdSessionKey, null);
                                setHoldErrorDetail(null);
                                setBookingLoadFailed(null);
                                setBookingHold(null);
                                setAttempt((value) => value + 1);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white transition-colors cursor-pointer"
                            >
                              {isEn ? "Retry" : "Thử lại"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })() : !resumeUnavailable && !pendingOrderId && phase === 'loading' ? (
                    <span role="status">{!isAuthenticated ? (isEn ? "Please sign in" : "Vui lòng đăng nhập")
                      : attempt ? (isEn ? "Retrying…" : "Đang thử lại…") : (isEn ? "Holding your spot…" : "Đang giữ chỗ…")}</span>
                  ) : isHoldExpired ? (
                    <div className="flex items-center gap-2 text-rose-600 font-bold text-sm">
                      <Timer className="w-4 h-4 text-rose-600" />
                      <span>{resumeUnavailable ? (isEn ? "Order no longer payable" : "Đơn không còn khả dụng để thanh toán") : pendingOrderId ? (isEn ? "Payment expired" : "Hết hạn thanh toán") : (isEn ? "Hold expired" : "Hết thời gian giữ chỗ")}</span>
                      {!isBookingMode && !resumeUnavailable && (
                        <button
                          type="button"
                          onClick={handleRestartHold}
                          className="ml-2 underline font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                        >
                          {isEn ? "Hold again" : "Giữ chỗ lại"}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-900 text-sm w-full">
                      <div className="flex items-center gap-2">
                        <Timer className="w-4 h-4 text-slate-700" />
                        <span className="font-medium text-slate-700">
                          {pendingOrderId ? (isEn ? "Payment window" : "Thời gian thanh toán") : (isEn ? "Hold time" : "Thời gian giữ chỗ")}
                        </span>
                        <span className="font-bold font-mono text-base text-slate-900 tabular-nums">
                          {countdown === undefined ? "—" : formatTime(countdown)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 1: Always visible so users can inspect contact details even on resumed orders */}
                {!resumeUnavailable && <fieldset disabled={isProcessingPayment || Boolean(pendingOrderId)} className="flex flex-col gap-4">
                  <div className="border-b pb-2 border-slate-100">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                      {isEn ? "1. Contact information" : "1. Thông tin người liên hệ"}
                    </h2>
                    {Boolean(pendingOrderId) && (
                      <p className="text-xs text-slate-600 mt-1">
                        {isEn
                          ? "Contact details locked to the pending order."
                          : "Thông tin đã chốt theo đơn hàng đang chờ thanh toán."}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="contact-name-input" className="text-xs font-semibold text-slate-700">
                        <span>{isEn ? "Full Name" : "Họ và tên"}</span>{" "}
                        <span className="text-rose-600" aria-hidden="true">*</span>
                      </label>
                      <input 
                        id="contact-name-input"
                        ref={nameInputRef}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm text-slate-900 outline-none transition-colors disabled:opacity-75 disabled:cursor-not-allowed ${
                          !pendingOrderId && showNameError
                            ? "border-rose-400 bg-rose-50/30 focus:border-rose-500"
                            : "bg-slate-50 border-slate-200 focus:border-slate-400 focus:bg-white"
                        }`}
                        type="text" 
                        maxLength={150}
                        value={pendingOrderId && pendingOrderDetail ? (pendingOrderDetail.contactName || fullName) : fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        onBlur={() => setTouchedFields((prev) => ({ ...prev, name: true }))}
                        placeholder={isEn ? "Enter full name" : "Nhập họ và tên"}
                        required={!pendingOrderId}
                        aria-invalid={!pendingOrderId && showNameError}
                        aria-describedby={!pendingOrderId && showNameError ? "contact-name-error" : undefined}
                      />
                      {!pendingOrderId && showNameError && <span id="contact-name-error" role="alert" className="text-xs font-medium text-rose-600">{errors.name}</span>}
                    </div>
                    
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="contact-phone-input" className="text-xs font-semibold text-slate-700">
                        <span>{isEn ? "Contact Phone Number" : "Số điện thoại liên hệ"}</span>{" "}
                        <span className="text-rose-600" aria-hidden="true">*</span>
                      </label>
                      <input 
                        id="contact-phone-input"
                        ref={phoneInputRef}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm text-slate-900 outline-none transition-colors disabled:opacity-75 disabled:cursor-not-allowed ${
                          !pendingOrderId && showPhoneError
                            ? "border-rose-400 bg-rose-50/30 focus:border-rose-500"
                            : "bg-slate-50 border-slate-200 focus:border-slate-400 focus:bg-white"
                        }`}
                        type="tel" 
                        value={pendingOrderId && pendingOrderDetail ? (pendingOrderDetail.contactPhone || phone) : phone}
                        onChange={(e) => setPhone(e.target.value)}
                        onBlur={() => setTouchedFields((prev) => ({ ...prev, phone: true }))}
                        placeholder={isEn ? "Phone number for ticket confirmation" : "Số điện thoại nhận vé"}
                        required={!pendingOrderId}
                        aria-invalid={!pendingOrderId && showPhoneError}
                        aria-describedby={!pendingOrderId && showPhoneError ? "contact-phone-error" : undefined}
                      />
                      {!pendingOrderId && showPhoneError && <span id="contact-phone-error" role="alert" className="text-xs font-medium text-rose-600">{errors.phone}</span>}
                    </div>

                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <label htmlFor="contact-email-input" className="text-xs font-semibold text-slate-700">
                        <span>{isEn ? "Ticket email" : "Email nhận vé"}</span>{" "}
                        <span className="text-rose-600" aria-hidden="true">*</span>
                      </label>
                      <input 
                        id="contact-email-input"
                        ref={emailInputRef}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm text-slate-900 outline-none transition-colors disabled:opacity-75 disabled:cursor-not-allowed ${
                          !pendingOrderId && showEmailError
                            ? "border-rose-400 bg-rose-50/30 focus:border-rose-500"
                            : "bg-slate-50 border-slate-200 focus:border-slate-400 focus:bg-white"
                        }`}
                        type="email" 
                        maxLength={254}
                        value={pendingOrderId && pendingOrderDetail ? (pendingOrderDetail.contactEmail || email) : email}
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={() => setTouchedFields((prev) => ({ ...prev, email: true }))}
                        placeholder={isEn ? "Email for booking confirmation" : "Email nhận xác nhận đặt chỗ"}
                        required={!pendingOrderId}
                        aria-invalid={!pendingOrderId && showEmailError}
                        aria-describedby={!pendingOrderId && showEmailError ? "contact-email-error" : undefined}
                      />
                      {!pendingOrderId && showEmailError && <span id="contact-email-error" role="alert" className="text-xs font-medium text-rose-600">{errors.email}</span>}
                    </div>

                    <label className="flex flex-col gap-1.5 sm:col-span-2 text-xs font-semibold text-slate-700">
                      {isEn ? "Special Requests (optional)" : "Ghi chú đặc biệt (tùy chọn)"}
                      <input
                        type="text"
                        maxLength={500}
                        value={pendingOrderId && pendingOrderDetail ? (pendingOrderDetail.customerNotes || notes) : notes}
                        onChange={e => setNotes(e.target.value)}
                        placeholder={isEn ? "Life jacket sizing, photography requests..." : "Yêu cầu kích thước áo phao, hỗ trợ quay chụp..."}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-normal text-slate-900 outline-none focus:border-slate-400 focus:bg-white transition-colors disabled:opacity-75 disabled:cursor-not-allowed"
                      />
                    </label>
                  </div>
                </fieldset>}

                {/* Section 2: Payment Provider */}
                <div className="flex flex-col gap-4 pt-2 border-t border-slate-100">
                  <div className="border-b pb-2 border-slate-100">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                      {isEn ? "2. Payment Method" : "2. Phương thức thanh toán"}
                    </h2>
                  </div>

                  <div className="flex flex-col gap-3">
                    {visiblePaymentMethods.map((method) => {
                      const { provider } = method;
                      const methodName = isEn ? method.nameEn : method.name;
                      const methodDesc = isEn ? method.descriptionEn : method.description;
                      return (
                        <label
                          key={provider}
                          className={`p-4 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                            paymentProvider === provider
                              ? "border-slate-900 bg-slate-50/80"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              checked={paymentProvider === provider}
                              onChange={() => setSelectedProvider(provider)}
                              disabled={isProcessingPayment || !paymentProvider}
                              className="w-4 h-4 accent-slate-900 cursor-pointer shrink-0"
                              name="payment_method"
                              type="radio"
                              value={provider}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-slate-900">{methodName}</span>
                                {provider === "VNPAY" && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-bold border border-emerald-200">
                                    {isEn ? "Popular" : "Phổ biến"}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">{methodDesc}</p>
                            </div>
                          </div>
                          <PaymentProviderLogo provider={provider} size="md" />
                        </label>
                      );
                    })}
                    {!paymentProvider && <p className="text-sm text-slate-600">{isEn ? "No payment methods currently available." : "Hiện chưa có phương thức thanh toán khả dụng."}</p>}
                  </div>
                </div>

                {/* Safety Guarantee Footnote */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5 text-xs">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="text-slate-600 leading-relaxed">
                    <p className="font-bold text-slate-900">{isEn ? "Traveler Protection Policy" : "Chính sách bảo vệ quyền lợi du khách"}</p>
                    <p className="mt-0.5">
                      {isEn
                        ? "100% refund guarantee for severe weather or port authority cancellations. All payment data is encrypted via secure SSL."
                        : "Cam kết hoàn tiền 100% khi thời tiết biển động hoặc cảng vụ cấm xuất bến. Mọi thông tin thanh toán đều được mã hóa SSL an toàn."}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Sticky Order Summary & Price Breakdown */}
            <aside className="lg:col-span-5 flex flex-col gap-4 lg:sticky lg:top-24">
              <div className="p-6 rounded-2xl bg-white shadow-xs border border-slate-200/80 flex flex-col gap-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h3 className="text-lg font-bold text-slate-900">{isEn ? "Order Summary" : "Tóm tắt đơn hàng"}</h3>
                  <span className="text-xs text-slate-600 font-medium">
                    {items.length} {isEn ? (items.length > 1 ? "experiences" : "experience") : "trải nghiệm"}
                  </span>
                </div>

                {/* Items List */}
                <div className="flex flex-col gap-3">
                  {items.map((item) => {
                    const title = item.serviceName || (isEn ? 'Marine Experience' : 'Trải nghiệm biển');
                    const image = item.thumbnailUrl ? getCardThumbnailUrl(item.thumbnailUrl) : FALLBACK_CARD_IMAGE;
                    const location = item.locationName || '';
                    const dateStr = item.selectedDate || item.date || '';
                    const timeStr = item.timeSlot || (isEn ? 'Not specified' : 'Chưa cập nhật');
                    const isPackage = item.pricingUnit === 'PER_PACKAGE';
                    const paxCount = item.participantsCount ?? item.quantity;

                    return (
                      <div key={item.id} className="flex gap-3 items-start pb-3 border-b border-slate-100 last:border-0 last:pb-0">
                        <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-slate-100">
                          <img className="w-full h-full object-cover" alt={title} src={image} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] text-slate-500 truncate">{location}</span>
                            <span className="font-bold text-xs sm:text-sm text-slate-900 tabular-nums">
                              {formatVnd(Math.round(item.unitPrice * item.quantity))}
                            </span>
                          </div>
                          <h4 className="font-semibold text-xs sm:text-sm text-slate-900 leading-tight mt-0.5 truncate">
                            {title}
                          </h4>
                          <p className="text-xs text-slate-500 mt-1">
                            {timeStr} • {dateStr}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {isPackage
                              ? `${item.quantity} ${isEn ? (item.quantity > 1 ? 'packages' : 'package') : 'gói'} (${paxCount} ${isEn ? (paxCount > 1 ? 'guests' : 'guest') : 'khách'}) × ${formatVnd(Math.round(item.unitPrice))}`
                              : `${item.quantity} ${isEn ? (item.quantity > 1 ? 'guests' : 'guest') : 'khách'} × ${formatVnd(Math.round(item.unitPrice))}`}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                
                {/* Promo Code Input (disabled when resuming an already-created pendingOrder without hold) */}
                {!(Boolean(pendingOrderId) && !bookingHold) && (
                <div className="pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">{isEn ? "Promo Code" : "Mã ưu đãi chuyến đi"}</label>
                    <button
                      type="button"
                      onClick={() => setIsVoucherModalOpen(true)}
                      className="text-xs text-[#0284c7] hover:text-[#0369a1] font-semibold cursor-pointer transition-colors"
                    >
                      {isEn ? "View Available Vouchers" : "Xem mã ưu đãi"}
                    </button>
                  </div>
                  {appliedPromoCode ? (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span className="font-bold text-emerald-900">{appliedPromoCode}</span>
                        <span className="text-emerald-700">(-{formatVnd(Math.round(discountAmount))})</span>
                      </div>
                      <button
                        onClick={handleRemovePromo}
                        className="text-slate-600 hover:text-rose-600 font-semibold cursor-pointer"
                        type="button"
                      >
                        {isEn ? "Remove" : "Gỡ bỏ"}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={promoInput}
                          onChange={(e) => setPromoInput(e.target.value)}
                          placeholder={isEn ? "Enter promo code..." : "Nhập mã ưu đãi..."}
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 uppercase focus:outline-none focus:border-slate-400 bg-slate-50"
                        />
                        <button
                          onClick={handleApplyPromo}
                          disabled={isApplyingPromo || !promoInput.trim()}
                          type="button"
                          className="px-4 py-2 bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors shadow-xs"
                        >
                          {isApplyingPromo ? (isEn ? 'Checking...' : 'Đang kiểm tra...') : (isEn ? 'Apply' : 'Áp dụng')}
                        </button>
                      </div>
                      {promoError && <p className="text-xs text-rose-600">{promoError}</p>}
                    </div>
                  )}
                </div>
                )}
                
                {/* Subtotal & Price breakdown */}
                <div className="flex flex-col gap-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
                  {flashSaleDiscountAmount > 0 ? (
                    <>
                      <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-sm">
                        <span>{isEn ? "Original Price" : "Giá gốc"}</span>
                        <span className="text-slate-900 font-semibold tabular-nums">
                          {formatVnd(Math.round(preFlashSaleTotal))}
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-sm text-rose-600 font-bold">
                        <span>{isEn ? "Flash Sale Discount" : "Ưu đãi Flash Sale"}</span>
                        <span className="tabular-nums">-{formatVnd(Math.round(flashSaleDiscountAmount))}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-sm">
                      <span>{isEn ? "Subtotal" : "Tạm tính"}</span>
                      <span className="text-slate-900 font-semibold tabular-nums">
                        {formatVnd(Math.round(rawTotal))}
                      </span>
                    </div>
                  )}
                  {appliedPromoCode && (
                    <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-sm text-emerald-700 font-bold">
                      <span>{isEn ? `Promo Discount (${appliedPromoCode})` : `Mã giảm giá (${appliedPromoCode})`}</span>
                      <span className="tabular-nums">-{formatVnd(Math.round(discountAmount))}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>{isEn ? "Service Fee" : "Phí dịch vụ"}</span>
                    <span className="text-emerald-700 font-medium">{isEn ? "Free" : "Miễn phí"}</span>
                  </div>
                </div>

                {/* Total Payment & Action Button */}
                <div className="pt-3 border-t border-slate-100 flex flex-col gap-4">
                  <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-1">
                    <div>
                      <span className="text-xs text-slate-700 font-semibold">{isEn ? "Total Payment:" : "Tổng thanh toán:"}</span>
                      <p className="text-xs text-slate-500">{isEn ? "Includes taxes & marine insurance" : "Đã gồm thuế & bảo hiểm"}</p>
                    </div>
                    <MoneyAmount amount={Math.round(finalTotal)} fit className="min-w-0 basis-44 grow text-right leading-tight text-[#991b1b] font-extrabold tracking-tight" />
                  </div>

                  {!isHoldExpired && (
                    <div className="space-y-2">
                      {waiverPreviews.length > 0 && (
                        <details className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                          <summary className="font-semibold text-slate-900 cursor-pointer">
                            {isEn ? `View safety waiver terms (${waiverPreviews.length})` : `Xem nội dung cam kết an toàn (${waiverPreviews.length})`}
                          </summary>
                          <div className="mt-2 space-y-2 max-h-40 overflow-y-auto pr-1">
                            {waiverPreviews.map((wp) => (
                              <div key={wp.serviceId}>
                                <p className="font-semibold text-slate-900">{wp.title}</p>
                                <p className="whitespace-pre-line leading-relaxed text-slate-600 mt-0.5">{wp.content}</p>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                      <div>
                        <label className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed cursor-pointer select-none">
                          <input
                            ref={waiverCheckboxRef}
                            type="checkbox"
                            checked={waiverAccepted}
                            onChange={(e) => setWaiverAccepted(e.target.checked)}
                            aria-invalid={showWaiverError}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#0284c7] focus:ring-[#0284c7] shrink-0 cursor-pointer"
                          />
                          <span>
                            {isEn ? (
                              <>
                                I have read and agree to the{' '}
                                <Link
                                  to="/policy/waiver"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-sky-700 font-semibold underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
                                >
                                  marine safety waiver
                                </Link>{' '}
                                and{' '}
                                <Link
                                  to="/terms"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-sky-700 font-semibold underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
                                >
                                  service terms
                                </Link>
                                .
                              </>
                            ) : (
                              <>
                                Tôi đã đọc và đồng ý với{' '}
                                <Link
                                  to="/policy/waiver"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-sky-700 font-semibold underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
                                >
                                  điều khoản miễn trừ an toàn biển
                                </Link>{' '}
                                và{' '}
                                <Link
                                  to="/terms"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-sky-700 font-semibold underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
                                >
                                  điều kiện đặt dịch vụ
                                </Link>
                                .
                              </>
                            )}
                            <span className="text-rose-600 ml-0.5" aria-hidden="true">*</span>
                          </span>
                        </label>
                        {showWaiverError && (
                          <p role="alert" className="text-xs font-medium text-rose-600 mt-1">
                            {isEn
                              ? "Please agree to the marine safety waiver and service terms."
                              : "Vui lòng đồng ý với điều khoản miễn trừ an toàn biển."}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {!isHoldExpired && finalTotal <= 0 && (
                    <p className="text-xs text-rose-700 font-medium">
                      {isEn
                        ? "Payable total must be greater than 0 đ. Please remove or change the voucher."
                        : "Tổng thanh toán phải lớn hơn 0 đ. Vui lòng gỡ hoặc đổi mã giảm giá."}
                    </p>
                  )}

                  {(redWeatherSlots.length > 0 || yellowWeatherSlots.length > 0 || unknownWeatherSlots.length > 0) && (
                    <div className="space-y-2">
                      {redWeatherSlots.length > 0 && (
                        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 space-y-1">
                          <div className="flex items-center gap-1.5 font-bold text-rose-900">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isEn ? 'Booking blocked due to rough sea' : 'Không thể thanh toán do biển động'}
                            </span>
                          </div>
                          {redWeatherSlots.map((entry) => (
                            <p key={entry.slotId} className="leading-relaxed">
                              <strong>{entry.serviceName}:</strong>{' '}
                              {weatherSafetyBySlot[entry.slotId]?.reason ||
                                (isEn
                                  ? 'Unsafe marine weather reported by forecast.'
                                  : 'Điều kiện thời tiết biển không đảm bảo an toàn.')}
                            </p>
                          ))}
                        </div>
                      )}
                      {yellowWeatherSlots.length > 0 && (
                        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                          <div className="flex items-center gap-1.5 font-bold">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                            <span>
                              {isEn ? 'Weather caution' : 'Cảnh báo thời tiết'}
                            </span>
                          </div>
                          {yellowWeatherSlots.map((entry) => (
                            <p key={entry.slotId} className="leading-relaxed">
                              <strong>{entry.serviceName}:</strong>{' '}
                              {weatherSafetyBySlot[entry.slotId]?.reason ||
                                (isEn
                                  ? 'Forecast indicates moderate sea conditions; booking remains available.'
                                  : 'Dự báo biển có dấu hiệu thay đổi; bạn vẫn có thể tiếp tục đặt.')}
                            </p>
                          ))}
                        </div>
                      )}
                      {unknownWeatherSlots.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 space-y-0.5">
                          <p className="font-semibold">
                            {isEn
                              ? 'Insufficient weather safety data for selected slot(s)'
                              : 'Chưa đủ dữ liệu an toàn thời tiết cho suất đã chọn'}
                          </p>
                          {unknownWeatherSlots.map((entry) => {
                            const note = weatherSafetyBySlot[entry.slotId]?.reason;
                            return note ? (
                              <p key={entry.slotId} className="text-slate-600 leading-relaxed">
                                {entry.serviceName}: {note}
                              </p>
                            ) : null;
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {isHoldExpired ? (
                    <button
                      onClick={() => {
                        if (pendingOrderId) savePendingOrder(pendingOrderKey, null);
                        navigate(isBookingMode ? '/explore' : '/cart');
                      }}
                      type="button"
                      className="w-full py-3.5 rounded-xl font-bold text-sm bg-rose-600 hover:bg-rose-700 text-white shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>
                        {isBookingMode
                          ? (isEn ? "Explore services" : "Khám phá dịch vụ")
                          : (isEn ? "Back to Cart" : "Quay lại giỏ hàng")}
                      </span>
                    </button>
                  ) : (
                    <button 
                      onClick={handlePayment} 
                      disabled={isProcessingPayment || isCheckingWeather || hasRedWeather || !paymentProvider || !canSubmit || finalTotal <= 0}
                      className={`w-full py-3.5 rounded-xl font-bold text-sm shadow-xs transition-colors flex items-center justify-center ${
                        !isProcessingPayment && !isCheckingWeather && !hasRedWeather && canSubmit && finalTotal > 0
                          ? 'bg-[#0284c7] hover:bg-[#0369a1] text-white active:scale-95 cursor-pointer'
                          : 'bg-slate-100 text-slate-600 border border-slate-300 cursor-not-allowed'
                      }`} 
                      type="button"
                    >
                      {isProcessingPayment ? (
                        <span className="flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isEn ? "Connecting to payment gateway..." : "Đang kết nối cổng thanh toán..."}</span>
                        </span>
                      ) : isCheckingWeather ? (
                        <span>{isEn ? "Checking weather safety..." : "Đang kiểm tra thời tiết..."}</span>
                      ) : hasRedWeather ? (
                        <span>{isEn ? "Unavailable due to weather" : "Tạm khóa do thời tiết xấu"}</span>
                      ) : (
                        <span>
                          {paymentStatus?.activeProvider && paymentStatus.activeProvider !== paymentProvider
                            ? (isEn ? "Switch Gateway & Pay" : "Đổi cổng và thanh toán")
                            : (isEn ? "Confirm & Pay" : "Xác nhận & Thanh toán")}
                        </span>
                      )}
                    </button>
                  )}
                  {!pendingOrderId && bookingHold?.bookingId && !isHoldExpired && (
                    <button
                      type="button"
                      disabled={isProcessingPayment}
                      onClick={() => {
                        void (async () => {
                          await bookingService.cancelBookingHold(bookingHold.bookingId).catch(() => {});
                          navigate(isBookingMode ? '/explore' : '/cart');
                        })();
                      }}
                      className="w-full py-2 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isEn ? "Release hold & go back" : "Hủy giữ chỗ & quay lại"}
                    </button>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
      {/* Voucher Selection Modal */}
      {isVoucherModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Tag className="w-5 h-5 text-[#0284c7]" />
                <h3 className="text-base font-bold text-slate-900">{isEn ? "Available DANASEA Vouchers" : "Mã ưu đãi DANASEA khả dụng"}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsVoucherModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-3 max-h-[60vh] overflow-y-auto">
              {isLoadingVouchers ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {isEn ? "Checking available vouchers..." : "Đang kiểm tra mã ưu đãi khả dụng..."}
                </div>
              ) : (vendorVouchers.length > 0 || platformVouchers.length > 0 || availableVouchers.length > 0) ? (
                <>
                  {platformVouchers.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-sky-900 px-0.5">
                        {isEn ? "Platform Vouchers (DANASEA)" : "Mã ưu đãi từ Sàn (DANASEA)"}
                      </p>
                      {platformVouchers.map((voucher) => {
                        const { exhausted, disabled } = isPlatformVoucherDisabled(
                          voucher,
                          allCartItemsAreFlashSale
                        );
                        return (
                          <div
                            key={voucher.id}
                            className={`p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                              disabled
                                ? 'border-slate-200 bg-slate-50 opacity-75'
                                : 'border-sky-200 bg-sky-50/50 hover:bg-sky-50'
                            }`}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <span className="px-2 py-0.5 rounded-md bg-sky-100 border border-sky-200 text-sky-900 font-mono font-bold text-xs">
                                  {voucher.code}
                                </span>
                                <span className="text-xs font-bold text-[#991b1b]">
                                  {voucher.discountType === 'PERCENTAGE'
                                    ? (isEn ? `${voucher.discountValue}% OFF` : `Giảm ${voucher.discountValue}%`)
                                    : (isEn ? `${formatVnd(Math.round(Number(voucher.discountValue)))} OFF` : `Giảm ${formatVnd(Math.round(Number(voucher.discountValue)))}`)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 line-clamp-1 mt-0.5">
                                {voucher.minOrderAmount
                                  ? (isEn ? `Min order ${formatVnd(Math.round(Number(voucher.minOrderAmount)))}` : `Đơn tối thiểu ${formatVnd(Math.round(Number(voucher.minOrderAmount)))}`)
                                  : (isEn ? 'Valid for platform bookings' : 'Áp dụng cho đơn đặt từ sàn DANASEA')}
                                {voucher.maxDiscountAmount
                                  ? (isEn ? ` • Max ${formatVnd(Math.round(Number(voucher.maxDiscountAmount)))}` : ` • Tối đa ${formatVnd(Math.round(Number(voucher.maxDiscountAmount)))}`)
                                  : ''}
                              </p>
                              {(allCartItemsAreFlashSale || voucher.remainingUserUses != null) && (
                                <p className="text-[11px] mt-1 font-medium text-amber-700">
                                  {allCartItemsAreFlashSale
                                    ? (isEn ? 'Cannot stack with Flash Sale items' : 'Không áp dụng cùng đơn chỉ gồm Flash Sale')
                                    : exhausted
                                      ? (isEn ? 'Usage limit reached for your account' : 'Bạn đã dùng hết lượt áp dụng mã này')
                                      : (isEn ? `${voucher.remainingUserUses} uses left for you` : `Còn ${voucher.remainingUserUses} lượt dùng`)}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                setPromoInput(voucher.code);
                                setIsVoucherModalOpen(false);
                                void applyPromoCode(voucher.code);
                              }}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors shadow-xs ${
                                disabled
                                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                  : 'bg-[#0284c7] hover:bg-[#0369a1] text-white cursor-pointer'
                              }`}
                            >
                              {isEn ? "Apply" : "Áp dụng"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {vendorVouchers.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-amber-900 px-0.5">
                        {isEn ? "Shop Vouchers (Stackable with Flash Sale)" : "Mã ưu đãi của Đối tác (Cộng dồn được với Flash Sale)"}
                      </p>
                      {vendorVouchers.map((voucher) => (
                        <div
                          key={voucher.id}
                          className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/60 hover:bg-amber-50 transition-all flex items-center justify-between gap-3"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 font-mono font-bold text-xs">
                                {voucher.code}
                              </span>
                              <span className="text-xs font-bold text-[#991b1b]">
                                {voucher.discountType === 'PERCENTAGE'
                                  ? (isEn ? `${voucher.discountValue}% OFF` : `Giảm ${voucher.discountValue}%`)
                                  : (isEn ? `${formatVnd(Math.round(Number(voucher.discountValue)))} OFF` : `Giảm ${formatVnd(Math.round(Number(voucher.discountValue)))}`)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 line-clamp-1 mt-0.5">
                              {voucher.minOrderAmount
                                ? (isEn ? `Min order ${formatVnd(Math.round(Number(voucher.minOrderAmount)))}` : `Đơn tối thiểu ${formatVnd(Math.round(Number(voucher.minOrderAmount)))}`)
                                : (isEn ? 'Applies to eligible services from this partner' : 'Áp dụng cho dịch vụ của đối tác này')}
                              {voucher.maxDiscountAmount
                                ? (isEn ? ` • Max ${formatVnd(Math.round(Number(voucher.maxDiscountAmount)))}` : ` • Tối đa ${formatVnd(Math.round(Number(voucher.maxDiscountAmount)))}`)
                                : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPromoInput(voucher.code);
                              setIsVoucherModalOpen(false);
                              void applyPromoCode(voucher.code);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors shadow-xs"
                          >
                            {isEn ? "Apply" : "Áp dụng"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {availableVouchers.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-emerald-900 px-0.5">
                        {isEn ? "Personal & Compensation Vouchers" : "Voucher cá nhân & bồi thường"}
                      </p>
                      {availableVouchers.map((voucher) => (
                        <div
                          key={voucher.id}
                          className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 transition-all flex items-center justify-between gap-3"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-mono font-bold text-xs">
                                {voucher.code}
                              </span>
                              <span className="text-xs font-bold text-[#991b1b]">
                                {voucher.discountType === 'PERCENTAGE'
                                  ? (isEn ? `${voucher.discountValue}% OFF` : `Giảm ${voucher.discountValue}%`)
                                  : (isEn ? `${formatVnd(Math.round(voucher.discountValue))} OFF` : `Giảm ${formatVnd(Math.round(voucher.discountValue))}`)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 line-clamp-1 mt-0.5">
                              {voucher.minOrderAmount
                                ? (isEn ? `Min order ${formatVnd(Math.round(voucher.minOrderAmount))}` : `Đơn tối thiểu ${formatVnd(Math.round(voucher.minOrderAmount))}`)
                                : (isEn ? 'Valid for all marine activities' : 'Áp dụng cho đơn dịch vụ biển')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPromoInput(voucher.code);
                              setIsVoucherModalOpen(false);
                              void applyPromoCode(voucher.code);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors shadow-xs"
                          >
                            {isEn ? "Apply" : "Áp dụng"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="p-8 text-center flex flex-col items-center justify-center space-y-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                    <Tag className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-slate-800">
                      {isEn ? "No personal vouchers yet" : "Chưa có mã ưu đãi cá nhân"}
                    </p>
                    <p className="text-[11px] text-slate-500 max-w-xs leading-relaxed">
                      {isEn 
                        ? "You currently have no personal vouchers or compensation credits. If you have an event promo code, enter it directly into the input above."
                        : "Bạn hiện chưa có mã giảm giá cá nhân hoặc voucher đền bù nào khả dụng. Nếu có mã từ chương trình ưu đãi, bạn có thể nhập trực tiếp tại ô bên ngoài."}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIsVoucherModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? "Close" : "Đóng"}
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}
