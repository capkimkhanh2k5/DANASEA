import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { createPortal } from "react-dom";
import { vendorOrderService } from "../../../services/vendorOrderService";
import { vendorService } from "../../../services/vendorService";
import { formatVietnamIsoDate } from "../../../utils/analyticsDateRange";
import { 
  AtlasPageHeader, 
  AtlasMetricCard, 
  AtlasSegmentedTabs, 
  AtlasBadge, 
  AtlasAvatar, 
  AtlasButton 
} from "../../../components/vendor/atlas/AtlasDesignSystem";
import { 
  QrCode, 
  Percent, 
  Search, 
  RotateCcw, 
  X, 
  Download, 
  MoreVertical,
  Clock,
  MapPin,
  CheckCircle2,
  XCircle,
  CalendarClock,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Inbox,
  AlertCircle,
  FastForward
} from "lucide-react";

import { toast } from "../../../store/useToastStore";
import { checkinErrorMessage, extractErrorMessage } from "../../../utils/errorHandler";
import { formatDisplayCode, matchesDisplayCodeOrId } from "../../../utils/displayCode";
import type { VendorServiceDto, VendorServiceSlotDto } from "../../../types/vendorService";
import type {
  VendorSubOrderDto,
  VendorBookingItemDto,
  EarlyDispatchSuggestion,
  SubOrderStatus,
  BookingStatus,
} from "../../../types/vendorOrder";

export type { SubOrderStatus };

const STATUS_BADGE_MAP: Record<SubOrderStatus, { label: string; variant: "success" | "warning" | "danger" | "info" | "neutral" }> = {
  HOLD: { label: "Đang giữ chỗ", variant: "warning" },
  PENDING: { label: "Chờ thanh toán", variant: "warning" },
  PENDING_PAYMENT: { label: "Chờ thanh toán", variant: "warning" },
  CONFIRMED: { label: "Đã xác nhận", variant: "info" },
  CHECKED_IN: { label: "Đã soát vé", variant: "success" },
  IN_PROGRESS: { label: "Đang diễn ra", variant: "info" },
  COMPLETED: { label: "Hoàn thành", variant: "success" },
  NO_SHOW: { label: "Vắng mặt", variant: "neutral" },
  REJECTED: { label: "Từ chối", variant: "danger" },
  CANCELLED: { label: "Đã hủy", variant: "neutral" },
  REFUNDED: { label: "Đã hoàn", variant: "info" },
  PARTIALLY_REFUNDED: { label: "Hoàn một phần", variant: "info" },
};

const PAID_ACTIVE_STATUSES = new Set<SubOrderStatus>([
  "CONFIRMED",
  "CHECKED_IN",
  "IN_PROGRESS",
  "COMPLETED",
  "NO_SHOW",
]);

function mapBookingStatusToOrderStatus(status?: BookingStatus | string | null): SubOrderStatus {
  switch ((status || "").toUpperCase()) {
    case "HOLD":
      return "HOLD";
    case "PENDING_PAYMENT":
    case "PENDING":
      return "PENDING_PAYMENT";
    case "CONFIRMED":
      return "CONFIRMED";
    case "CHECKED_IN":
      return "CHECKED_IN";
    case "COMPLETED":
      return "COMPLETED";
    case "CANCELLED":
      return "CANCELLED";
    case "REJECTED":
      return "REJECTED";
    default:
      return "PENDING_PAYMENT";
  }
}

export interface OrderItem {
  id: string; // Sub-order ID (e.g. SUB-89412-01)
  isSubOrder?: boolean;
  masterOrderId?: string | null;
  orderNumber: string; // Master order ID (e.g. DNS-89412)
  bookingItemId?: string; // Booking item ID for API rejection
  serviceId?: string;
  slotId?: string;
  serviceTitle: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerNotes?: string | null;
  timeSlot: string;
  dateStr: string;
  guestCount: number;
  unitPrice: number;
  subtotalAmount: number;
  platformDiscountAmount: number;
  vendorDiscountAmount: number;
  totalAmount: number;
  commissionRate: number; // e.g. 5, 10 or 12 (%)
  commissionAmount: number;
  payoutAmount: number;
  status: SubOrderStatus;
  paymentStatus?: string;
  checked_in_at: string | null;
  departurePoint: string;
  image: string;
  paymentMethod?: string;
  isEarlyDispatched?: boolean;
  originalTimeSlot?: string;
}


const normalizeCommissionPct = (rawRate?: number | null, commission = 0, basis = 0): number => {
  const r = Number(rawRate) || 0;
  if (r > 0) return r <= 1 ? Math.round(r * 1000) / 10 : Math.round(r * 10) / 10;
  if (commission > 0 && basis > 0) return Math.round((commission / basis) * 1000) / 10;
  return 0;
};

const resolvePaymentDisplay = (provider?: string | null, paymentStatus?: string | null): string => {
  if (provider && provider.trim()) return provider.trim();
  switch ((paymentStatus || "").toUpperCase()) {
    case "PAID":
      return "Đã thanh toán";
    case "UNPAID":
    case "PENDING":
      return "Chờ thanh toán";
    case "NO_REFUND":
      return "Đã hủy, không hoàn tiền";
    case "REFUNDED":
    case "PARTIALLY_REFUNDED":
      return "Đã hoàn tiền";
    case "FAILED":
      return "Thanh toán thất bại";
    default:
      return "Chưa ghi nhận";
  }
};

function mapSubOrder(so: VendorSubOrderDto, linkedBooking?: VendorBookingItemDto, srv?: VendorServiceDto): OrderItem {
  const subtotal = Number(so.subtotalAmount ?? linkedBooking?.subtotal ?? so.finalAmount ?? 0);
  const total = Number(so.finalAmount ?? subtotal);
  const platformDiscount = Number(so.platformDiscountAmount) || 0;
  const vendorDiscount = Number(so.vendorDiscountAmount) || 0;
  const commission = Number(so.commissionAmount) || 0;
  const rate = normalizeCommissionPct(so.commissionRate, commission, subtotal || total);
  const payout =
    so.vendorPayoutAmount != null
      ? Number(so.vendorPayoutAmount)
      : Math.max(0, subtotal - vendorDiscount - commission);

  const bTime = so.bookingTime || linkedBooking?.bookingTime;
  const slotTime = bTime && so.endTime
    ? `${bTime.slice(0, 5)} - ${so.endTime.slice(0, 5)}`
    : bTime
    ? bTime.slice(0, 5)
    : "Chưa cập nhật";

  const rawOrderRef = so.masterOrderId || linkedBooking?.bookingId || so.id;
  return {
    id: so.id,
    isSubOrder: true,
    masterOrderId: so.masterOrderId,
    orderNumber: so.masterOrderCode || `DNS-${rawOrderRef.replace(/-/g, "").slice(-5).toUpperCase()}`,
    bookingItemId: so.bookingItemId || linkedBooking?.itemId || undefined,
    serviceId: so.serviceId,
    slotId: so.slotId || linkedBooking?.slotId || undefined,
    serviceTitle: so.serviceName || so.serviceTitle || srv?.name || "Dịch vụ thể thao biển",
    customerName: so.customerName || "Chưa có họ tên",
    customerPhone: so.customerPhone || "Chưa cập nhật",
    customerEmail: so.customerEmail || undefined,
    customerNotes: so.customerNotes,
    timeSlot: slotTime,
    dateStr: so.bookingDate || linkedBooking?.bookingDate || "Chưa cập nhật",
    guestCount: so.quantity || linkedBooking?.quantity || 1,
    unitPrice: Number(so.unitPrice || linkedBooking?.price || (subtotal / Math.max(1, so.quantity || 1))),
    subtotalAmount: subtotal,
    platformDiscountAmount: platformDiscount,
    vendorDiscountAmount: vendorDiscount,
    totalAmount: total,
    commissionRate: rate,
    commissionAmount: commission,
    payoutAmount: payout,
    status: so.status,
    paymentStatus: so.paymentStatus,
    checked_in_at: so.checkedInAt || null,
    departurePoint: srv?.locationName || srv?.address || "Chưa cập nhật",
    image: srv?.images?.[0]?.url || "/images/scenes/coral-dive.webp",
    paymentMethod: resolvePaymentDisplay(undefined, so.paymentStatus),
  };
}

const ORDER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type LinkedOrderResult = {
  navigationKey: string;
  detail?: VendorSubOrderDto;
  error?: string;
};

export function VendorOrders() {
  const { key: navigationKey } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedSubOrderParam = searchParams.get("subOrderId");
  const linkedMasterOrderParam = searchParams.get("masterOrderId");
  const hasLinkedOrder = linkedSubOrderParam !== null || linkedMasterOrderParam !== null;
  const [activeFilter, setActiveFilter] = useState<"ALL" | SubOrderStatus>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedShift, setSelectedShift] = useState<"ALL" | "MORNING" | "AFTERNOON">("ALL");
  const [showFinancials, setShowFinancials] = useState(false);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loadWarning, setLoadWarning] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Drawer state for viewing/editing selected order
  const [drawerOrderId, setDrawerOrderId] = useState<string | null>(null);
  const [linkedOrderResult, setLinkedOrderResult] = useState<LinkedOrderResult | null>(null);
  const [hasCompleteMasterLinks, setHasCompleteMasterLinks] = useState(false);
  const [servicesById, setServicesById] = useState<Map<string, VendorServiceDto>>(() => new Map());
  const detailRequests = useRef(new Map<string, Promise<VendorSubOrderDto>>());

  const fetchSubOrder = useCallback((id: string) => {
    const requests = detailRequests.current;
    const pending = requests.get(id);
    if (pending) return pending;
    const request = vendorOrderService.getSubOrder(id).finally(() => requests.delete(id));
    requests.set(id, request);
    return request;
  }, []);

  const clearOrderLink = useCallback(() => {
    if (!hasLinkedOrder) return;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("subOrderId");
      next.delete("masterOrderId");
      return next;
    }, { replace: true });
  }, [hasLinkedOrder, setSearchParams]);

  const closeDrawer = useCallback(() => {
    setDrawerOrderId(null);
    clearOrderLink();
  }, [clearOrderLink]);

  const openListOrder = (id: string) => {
    setDrawerOrderId(id);
    clearOrderLink();
  };

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);

  // Terminal state
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [isDispatchingEarly, setIsDispatchingEarly] = useState(false);
  const [scannerResult, setScannerResult] = useState<{
    type: "SUCCESS" | "USED" | "INVALID" | "WRONG_VENDOR" | null;
    order?: OrderItem;
    message?: string;
    subOrderId?: string;
    earlyDispatchSuggestion?: EarlyDispatchSuggestion | null;
  }>({ type: null });

  // Reject dialog
  const [rejectOrder, setRejectOrder] = useState<Pick<OrderItem, "id" | "bookingItemId"> | null>(null);
  const rejectOrderId = rejectOrder?.id;
  const [rejectReason, setRejectReason] = useState("Lệnh cấm biển khẩn cấp từ Cảng vụ / Thời tiết xấu");
  const [isRejecting, setIsRejecting] = useState(false);

  // Reschedule proposal modal
  const [isRescheduleOpen, setIsRescheduleOpen] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<VendorServiceSlotDto[]>([]);
  const [rescheduleSlotId, setRescheduleSlotId] = useState("");
  const [rescheduleReasonType, setRescheduleReasonType] = useState<"WEATHER" | "OPERATIONAL">("WEATHER");
  const [rescheduleReason, setRescheduleReason] = useState("Thời tiết biển động sóng lớn cấp 6, đề xuất chuyển ca mới");
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);

  const loadData = useCallback(async () => {
    setLoadError(null);
    setLoadWarning("");
    setHasCompleteMasterLinks(false);
    try {
      const [ordersRes, bookingsRes, myServices] = await Promise.allSettled([
        vendorOrderService.getVendorOrders(0, 100),
        vendorOrderService.getVendorBookings({ page: 0, size: 100 }),
        vendorService.getMyServices(),
      ]);

      if (ordersRes.status === "rejected" && bookingsRes.status === "rejected") {
        setLoadError("Không thể tải danh sách đơn hàng. Vui lòng kiểm tra kết nối và thử lại.");
        setOrders([]);
        return;
      }

      const subOrdersRaw: VendorSubOrderDto[] =
        ordersRes.status === "fulfilled" ? ordersRes.value.content || [] : [];
      const failures = [ordersRes, bookingsRes, myServices].filter(result => result.status === "rejected");
      if (ordersRes.status === "fulfilled") {
        for (let page = 1; page < ordersRes.value.totalPages; page++) {
          subOrdersRaw.push(...(await vendorOrderService.getVendorOrders(page, 100)).content);
        }
      }
      const bookingItems: VendorBookingItemDto[] =
        bookingsRes.status === "fulfilled" ? bookingsRes.value.content || [] : [];
      if (bookingsRes.status === "fulfilled") {
        for (let page = 1; page < bookingsRes.value.totalPages; page++) {
          bookingItems.push(...(await vendorOrderService.getVendorBookings({ page, size: 100 })).content);
        }
      }
      const servicesList: VendorServiceDto[] =
        myServices.status === "fulfilled" ? myServices.value || [] : [];

      // Enrich sub-orders with real customer, commission & payment status in bounded batches (avoid unbounded N+1 burst)
      const subOrderDetails: PromiseSettledResult<VendorSubOrderDto>[] = [];
      const BATCH_SIZE = 8;
      for (let i = 0; i < subOrdersRaw.length; i += BATCH_SIZE) {
        const chunk = subOrdersRaw.slice(i, i + BATCH_SIZE);
        const chunkResults = await Promise.allSettled(
          chunk.map((so) => fetchSubOrder(so.id))
        );
        subOrderDetails.push(...chunkResults);
      }
      const incomplete = subOrderDetails.some((res, i) =>
        res.status === "rejected" || res.value?.id !== subOrdersRaw[i].id || !res.value.masterOrderId);
      if (failures.length || incomplete) {
        const failed = failures[0] ?? subOrderDetails.find(res => res.status === "rejected");
        const status = failed?.reason?.response?.status;
        setLoadWarning("Không thể tải đầy đủ dữ liệu đơn hàng" + (status ? " (HTTP " + status + ")" : ""));
      }
      const subOrders: VendorSubOrderDto[] = subOrdersRaw.map((so, idx) => {
        const res = subOrderDetails[idx];
        return res && res.status === "fulfilled" && res.value?.id === so.id && res.value.masterOrderId ? { ...so, ...res.value } : so;
      });

      const serviceMap = new Map<string, VendorServiceDto>();
      servicesList.forEach((s) => serviceMap.set(s.id, s));

      const bookingByItemId = new Map<string, VendorBookingItemDto>();
      bookingItems.forEach((b) => bookingByItemId.set(b.itemId, b));

      const mergedList: OrderItem[] = [];
      const matchedBookingItemIds = new Set<string>();

      // 1. Sub-orders are the authoritative source of truth (COMPLETED, CHECKED_IN, REFUNDED, etc.)
      subOrders.forEach((so) => {
        const linkedBooking = so.bookingItemId ? bookingByItemId.get(so.bookingItemId) : undefined;
        if (linkedBooking) {
          matchedBookingItemIds.add(linkedBooking.itemId);
        }

        const srv = serviceMap.get(so.serviceId);
        mergedList.push(mapSubOrder(so, linkedBooking, srv));
      });

      // 2. Append orphan booking items (e.g. HOLD / PENDING_PAYMENT not yet converted to SubOrder)
      bookingItems.forEach((b) => {
        if (matchedBookingItemIds.has(b.itemId)) return;
        if (ordersRes.status === "rejected" && b.bookingStatus !== "HOLD") return;

        const srv = serviceMap.get(b.serviceId);
        const total = Number(b.subtotal || b.price * b.quantity || 0);
        const mappedStatus = mapBookingStatusToOrderStatus(b.bookingStatus);
        const slotTime = b.bookingTime ? b.bookingTime.slice(0, 5) : "Chưa cập nhật";

        mergedList.push({
          id: b.itemId,
          isSubOrder: false,
          orderNumber: `DNS-${(b.bookingId || b.itemId).replace(/-/g, "").slice(-5).toUpperCase()}`,
          bookingItemId: b.itemId,
          serviceId: b.serviceId,
          slotId: b.slotId ?? undefined,
          serviceTitle: srv?.name || "Dịch vụ thể thao biển",
          customerName: "Lượt đặt chưa có đơn hàng",
          customerPhone: "",
          timeSlot: slotTime,
          dateStr: b.bookingDate || "Chưa cập nhật",
          guestCount: b.quantity || 1,
          unitPrice: b.price || total / Math.max(1, b.quantity || 1),
          subtotalAmount: total,
          platformDiscountAmount: 0,
          vendorDiscountAmount: 0,
          totalAmount: total,
          commissionRate: 0,
          commissionAmount: 0,
          payoutAmount: 0,
          status: mappedStatus,
          paymentStatus: mappedStatus === "PENDING_PAYMENT" ? "UNPAID" : undefined,
          checked_in_at: null,
          departurePoint: srv?.locationName || srv?.address || "Chưa cập nhật",
          image: srv?.images?.[0]?.url || "/images/scenes/coral-dive.webp",
          paymentMethod: mappedStatus === "PENDING_PAYMENT" ? "Chờ thanh toán" : "Chưa ghi nhận",
        });
      });

      setServicesById(serviceMap);
      setOrders(mergedList);
      setHasCompleteMasterLinks(ordersRes.status === "fulfilled" && !incomplete);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      setLoadError("Không thể tải dữ liệu đơn hàng" + (status ? " (HTTP " + status + ")" : ""));
      setOrders([]);
    } finally {
      setIsLoading(false);
    }
  }, [fetchSubOrder]);

  const fetchOrdersAndBookings = useCallback(async () => {
    setIsLoading(true);
    await loadData();
  }, [loadData]);

  useEffect(() => {
    let ignore = false;
    const runAsync = async () => {
      await Promise.resolve();
      if (!ignore) {
        await loadData();
      }
    };
    void runAsync();
    return () => {
      ignore = true;
    };
  }, [loadData]);

  // Verification logic for QR check-in
  const handleVerifyCode = async (codeToVerify?: string) => {
    const rawInput = (codeToVerify || manualCode).trim();
    if (!rawInput) {
      setScannerResult({ type: "INVALID", message: "Vui lòng nhập mã vé hợp lệ." });
      return;
    }

    // Backend VerifyCheckinUseCase requires an HMAC-SHA256 signed QR token formatted as '<subOrderId>:<expiresAt>.<signature>'
    if (!rawInput.includes(".") || !rawInput.includes(":")) {
      const matched = orders.find(
        (o) =>
          matchesDisplayCodeOrId(rawInput, o.id, 'SUB') ||
          matchesDisplayCodeOrId(rawInput, o.id, 'ORD') ||
          o.id.toUpperCase() === rawInput.toUpperCase() ||
          o.orderNumber.toUpperCase() === rawInput.toUpperCase()
      );
      if (matched) {
        const subDisplayCode = formatDisplayCode(matched.id, 'SUB');
        if (matched.checked_in_at !== null) {
          setScannerResult({
            type: "USED",
            order: matched,
            message: `Vé #${subDisplayCode} của khách ${matched.customerName} đã được check-in vào lúc ${matched.checked_in_at}. Không được check-in lặp lại!`
          });
          return;
        }
        if (matched.status === "PENDING" || matched.status === "PENDING_PAYMENT") {
          setScannerResult({
            type: "INVALID",
            order: matched,
            message: `Đơn hàng #${subDisplayCode} chưa được thanh toán/xác nhận, chưa thể thực hiện check-in!`
          });
          return;
        }
        if (matched.status === "REJECTED" || matched.status === "CANCELLED" || matched.status === "REFUNDED") {
          setScannerResult({
            type: "INVALID",
            order: matched,
            message: `Đơn hàng #${subDisplayCode} ở trạng thái ${matched.status}, không thể thực hiện check-in!`
          });
          return;
        }
      }
      setScannerResult({
        type: "INVALID",
        message: "Mã quét không đúng định dạng QR ký số. Vui lòng quét trực tiếp mã QR trên vé của du khách hoặc nhập đầy đủ chuỗi token ký số từ vé."
      });
      return;
    }

    setIsCheckingIn(true);
    try {
      const verifyRes = await vendorOrderService.verifyCheckin(rawInput);
      const checkinTime = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) + " " + new Date().toLocaleDateString("vi-VN");

      setOrders((prev) =>
        prev.map((o) =>
          o.id === verifyRes.subOrderId || o.id === rawInput
            ? { ...o, status: "CHECKED_IN", checked_in_at: checkinTime }
            : o
        )
      );

      const matched = orders.find((o) => o.id === verifyRes.subOrderId || o.id === rawInput);
      setScannerResult({
        type: "SUCCESS",
        order: matched,
        subOrderId: verifyRes.subOrderId || rawInput,
        earlyDispatchSuggestion: verifyRes.earlyDispatchSuggestion?.available ? verifyRes.earlyDispatchSuggestion : null,
        message: `Xác thực thành công! Đơn #${formatDisplayCode(verifyRes.subOrderId || rawInput, 'SUB')} (${verifyRes.quantity || 1} khách) sẵn sàng xuất bến!`
      });
      toast.success(`Check-in thành công đơn #${formatDisplayCode(verifyRes.subOrderId || rawInput, 'SUB')}!`);
    } catch (err: unknown) {
      const errMsg = checkinErrorMessage(err);

      if (errMsg.includes("đã được sử dụng") || errMsg.includes("ALREADY_USED") || errMsg.includes("used at")) {
        setScannerResult({
          type: "USED",
          message: errMsg
        });
      } else if (errMsg.includes("không thuộc quyền") || errMsg.includes("UNAUTHORIZED_VENDOR") || errMsg.includes("belongs to vendor")) {
        setScannerResult({
          type: "WRONG_VENDOR",
          message: errMsg
        });
      } else {
        setScannerResult({
          type: "INVALID",
          message: errMsg || `Mã vé "${rawInput}" không hợp lệ hoặc không tồn tại.`
        });
      }
      toast.error(errMsg);
    } finally {
      setIsCheckingIn(false);
    }
  };

  // Điều phối khách chơi ca sớm (FIFO Early Dispatch)
  const handleConfirmEarlyDispatch = async (subOrderId: string, targetSlotId: string) => {
    setIsDispatchingEarly(true);
    try {
      const res = await vendorOrderService.earlyDispatch({
        subOrderId,
        targetSlotId,
        dispatchReason: "Du khách đến sớm, điều phối xuất bến sớm theo thuật toán FIFO"
      });
      const formattedSlot = `${res.startTime.slice(0, 5)} - ${res.endTime.slice(0, 5)}`;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === res.subOrderId
            ? {
                ...o,
                originalTimeSlot: o.originalTimeSlot || o.timeSlot,
                timeSlot: formattedSlot,
                dateStr: res.slotDate,
                isEarlyDispatched: true
              }
            : o
        )
      );
      toast.success(`Đã điều phối đơn sang ca sớm ${res.startTime.slice(0, 5)} thành công (FIFO)!`);
      setScannerResult((prev) => ({
        ...prev,
        earlyDispatchSuggestion: null,
        message: `Đã check-in & chuyển sang ca sớm ${formattedSlot} thành công (FIFO)!`
      }));
    } catch (err: unknown) {
      toast.error(extractErrorMessage(err) || "Không thể điều phối sang ca sớm.");
    } finally {
      setIsDispatchingEarly(false);
    }
  };

  // Reject order via real backend API (never mutate local state on API error)
  const handleRejectOrder = async () => {
    if (!rejectOrder) return;
    const bookingItemId = rejectOrder.bookingItemId;
    if (!bookingItemId) {
      toast.error("Không tìm thấy mã lượt đặt (bookingItemId) để từ chối. Vui lòng tải lại danh sách.");
      return;
    }

    setIsRejecting(true);
    try {
      await vendorOrderService.rejectBooking(bookingItemId, rejectReason);
      setOrders((prev) =>
        prev.map((o) => (o.id === rejectOrderId ? { ...o, status: "REJECTED" } : o))
      );
      toast.success(`Đã từ chối đơn #${formatDisplayCode(rejectOrderId, 'SUB')} với lý do: ${rejectReason}`);
      setRejectOrder(null);
    } catch (err: unknown) {
      toast.error(extractErrorMessage(err) || "Không thể từ chối đơn hàng. Vui lòng thử lại.");
    } finally {
      setIsRejecting(false);
    }
  };

  // Open reschedule modal
  const handleOpenReschedule = async (order: OrderItem) => {
    if (!order.serviceId) {
      toast.warning("Đơn hàng chưa có thông tin dịch vụ để chọn ca đổi lịch.");
      return;
    }
    try {
      const slots = await vendorService.getSlots(order.serviceId);
      const nowMs = Date.now();
      const openSlots = slots.filter((s) => {
        if (s.status !== "OPEN" || s.id === order.slotId) return false;
        const cap = Number(s.capacity) || 0;
        const booked = Number(s.bookedCount) || 0;
        if (cap > 0 && booked >= cap) return false;
        if (s.date && s.startTime) {
          const slotMs = Date.parse(`${s.date}T${s.startTime.slice(0, 5)}:00+07:00`);
          if (Number.isFinite(slotMs) && slotMs <= nowMs) return false;
        }
        return true;
      });
      setAvailableSlots(openSlots);
      setRescheduleSlotId(openSlots.length > 0 ? openSlots[0].id : "");
      setIsRescheduleOpen(true);
    } catch (err) {
      toast.error("Không thể tải danh sách ca để đổi lịch: " + extractErrorMessage(err));
    }
  };

  // Submit reschedule proposal
  const handleSubmitReschedule = async () => {
    if (!drawerOrder || !rescheduleSlotId) {
      toast.warning("Vui lòng chọn ca khởi hành mới.");
      return;
    }
    setIsSubmittingReschedule(true);
    try {
      await vendorOrderService.createRescheduleProposal(drawerOrder.id, {
        proposedSlotId: rescheduleSlotId,
        reason: rescheduleReason,
        reasonType: rescheduleReasonType,
      });
      toast.success("Đã gửi đề xuất đổi ca thành công đến khách hàng!");
      setIsRescheduleOpen(false);
      closeDrawer();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setIsSubmittingReschedule(false);
    }
  };

  // Filtering Logic
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (activeFilter !== "ALL") {
        if (activeFilter === "PENDING_PAYMENT" || activeFilter === "PENDING") {
          if (o.status !== "PENDING" && o.status !== "PENDING_PAYMENT") return false;
        } else if (activeFilter === "REFUNDED") {
          if (o.status !== "REFUNDED" && o.status !== "PARTIALLY_REFUNDED") return false;
        } else if (o.status !== activeFilter) {
          return false;
        }
      }

      // Shift filter
      if (selectedShift === "MORNING") {
        const hour = parseInt(o.timeSlot.slice(0, 2), 10);
        if (Number.isNaN(hour) || hour >= 12) return false;
      } else if (selectedShift === "AFTERNOON") {
        const hour = parseInt(o.timeSlot.slice(0, 2), 10);
        if (Number.isNaN(hour) || hour < 12) return false;
      }

      // Search Query
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const matchId = o.id.toLowerCase().includes(query);
        const matchOrderNo = o.orderNumber.toLowerCase().includes(query);
        const matchName = o.customerName.toLowerCase().includes(query);
        const matchPhone = o.customerPhone.toLowerCase().includes(query);
        const matchService = o.serviceTitle.toLowerCase().includes(query);
        return matchId || matchOrderNo || matchName || matchPhone || matchService;
      }

      return true;
    });
  }, [orders, activeFilter, selectedShift, searchQuery]);

  // Counts for tabs
  const countPending = orders.filter((o) => o.status === "PENDING" || o.status === "PENDING_PAYMENT").length;
  const countConfirmed = orders.filter((o) => o.status === "CONFIRMED").length;
  const countCheckedIn = orders.filter((o) => o.status === "CHECKED_IN").length;
  const countCompleted = orders.filter((o) => o.status === "COMPLETED").length;
  const countRejected = orders.filter((o) => o.status === "REJECTED").length;
  const countCancelled = orders.filter((o) => o.status === "CANCELLED").length;
  const countRefunded = orders.filter((o) => o.status === "REFUNDED" || o.status === "PARTIALLY_REFUNDED").length;

  // Pagination calculation
  const totalItems = filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const validCurrentPage = Math.min(currentPage, totalPages);

  const paginatedOrders = useMemo(() => {
    const startIndex = (validCurrentPage - 1) * pageSize;
    return filteredOrders.slice(startIndex, startIndex + pageSize);
  }, [filteredOrders, validCurrentPage, pageSize]);

  // Master orders may contain several services. Resolve only a unique vendor sub-order.
  const masterOrderMatches = useMemo(() => {
    if (!linkedMasterOrderParam || !hasCompleteMasterLinks) return [];
    return orders.filter((order) =>
      order.isSubOrder && order.masterOrderId?.toLowerCase() === linkedMasterOrderParam.toLowerCase()
    );
  }, [hasCompleteMasterLinks, linkedMasterOrderParam, orders]);
  const matchingSubOrderId = masterOrderMatches.length === 1 ? masterOrderMatches[0].id : null;
  const hasInvalidOrderLink = hasLinkedOrder && (
    (linkedSubOrderParam !== null && linkedMasterOrderParam !== null)
    || !ORDER_UUID.test(linkedSubOrderParam ?? linkedMasterOrderParam ?? "")
  );
  const linkedSubOrderId = hasInvalidOrderLink ? null : (linkedSubOrderParam ?? matchingSubOrderId)?.toLowerCase();
  const activeLinkResult = linkedOrderResult?.navigationKey === navigationKey ? linkedOrderResult : null;
  const linkError = hasInvalidOrderLink
    ? "Thông báo thiếu mã định danh hợp lệ của đơn đặt chỗ."
    : linkedMasterOrderParam && !isLoading && !hasCompleteMasterLinks
      ? "Chưa xác định được đơn đặt chỗ vì danh sách đơn chưa tải đầy đủ."
      : linkedMasterOrderParam && !isLoading && !matchingSubOrderId
        ? (masterOrderMatches.length > 1
          ? "Đơn tổng có nhiều đơn đặt chỗ. Thông báo cần chỉ rõ mã đơn con."
          : "Không tìm thấy đơn đặt chỗ của đối tác cho mã đơn tổng này.")
        : activeLinkResult?.error;

  useEffect(() => {
    if (!linkedSubOrderId) return;
    let active = true;
    void fetchSubOrder(linkedSubOrderId).then((detail) => {
      if (!active) return;
      const masterMatches = !linkedMasterOrderParam
        || detail.masterOrderId?.toLowerCase() === linkedMasterOrderParam.toLowerCase();
      if (detail.id?.toLowerCase() !== linkedSubOrderId || !masterMatches || !Object.hasOwn(STATUS_BADGE_MAP, detail.status)) {
        setLinkedOrderResult({ navigationKey, error: "Không thể xác minh đơn đặt chỗ liên quan đến thông báo này." });
        return;
      }
      setLinkedOrderResult({ navigationKey, detail });
    }).catch((error: unknown) => {
      if (!active) return;
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      const message = status === 403
        ? "Bạn không có quyền xem đơn đặt chỗ này."
        : status === 404
          ? "Không tìm thấy đơn đặt chỗ này hoặc đơn không thuộc đối tác của bạn."
          : "Không thể tải chi tiết đơn đặt chỗ. " + extractErrorMessage(error);
      setLinkedOrderResult({ navigationKey, error: message });
    });
    return () => { active = false; };
  }, [linkedSubOrderId, linkedMasterOrderParam, navigationKey, fetchSubOrder]);

  const linkedDetail = hasLinkedOrder && !linkError ? activeLinkResult?.detail : undefined;
  const listedDrawerOrder = orders.find((o) => o.id === drawerOrderId);
  const linkedListOrder = linkedDetail ? orders.find((o) => o.id === linkedDetail.id && o.isSubOrder) : undefined;
  const drawerOrder = hasLinkedOrder
    ? linkedDetail && {
      ...mapSubOrder(linkedDetail, undefined, servicesById.get(linkedDetail.serviceId)),
      paymentMethod: resolvePaymentDisplay(linkedDetail.paymentProvider, linkedDetail.paymentStatus),
      ...(linkedListOrder && {
        isEarlyDispatched: linkedListOrder.isEarlyDispatched,
        originalTimeSlot: linkedListOrder.originalTimeSlot,
      }),
    }
    : listedDrawerOrder;
  const isDrawerSubOrder = listedDrawerOrder?.isSubOrder;
  const isDrawerVisible = Boolean(drawerOrder);

  // Real-time refresh of suborder when inspecting via drawer
  useEffect(() => {
    if (!drawerOrderId || !isDrawerSubOrder || hasLinkedOrder) return;
    let active = true;
    fetchSubOrder(drawerOrderId)
      .then((detail) => {
        if (active && detail?.id === drawerOrderId && detail.status) {
          setOrders((prev) =>
            prev.map((o) => {
              if (o.id !== drawerOrderId) return o;
              const subtotal = Number(detail.subtotalAmount ?? o.subtotalAmount);
              const total = Number(detail.finalAmount ?? o.totalAmount);
              const platformDiscount = Number(detail.platformDiscountAmount ?? o.platformDiscountAmount) || 0;
              const vendorDiscount = Number(detail.vendorDiscountAmount ?? o.vendorDiscountAmount) || 0;
              const commission = Number(detail.commissionAmount ?? o.commissionAmount) || 0;
              const rate = normalizeCommissionPct(
                detail.commissionRate ?? o.commissionRate,
                commission,
                subtotal || total
              );
              const payout =
                detail.vendorPayoutAmount != null
                  ? Number(detail.vendorPayoutAmount)
                  : o.payoutAmount;
              return {
                ...o,
                status: (detail.status as OrderItem['status']) || o.status,
                subtotalAmount: subtotal,
                platformDiscountAmount: platformDiscount,
                vendorDiscountAmount: vendorDiscount,
                totalAmount: total,
                commissionRate: rate,
                commissionAmount: commission,
                payoutAmount: payout,
                paymentStatus: detail.paymentStatus || o.paymentStatus,
                customerName: detail.customerName || o.customerName,
                customerPhone: detail.customerPhone || o.customerPhone,
                customerEmail: detail.customerEmail || o.customerEmail,
                customerNotes: detail.customerNotes,
                checked_in_at: detail.checkedInAt || o.checked_in_at,
                paymentMethod: resolvePaymentDisplay(detail.paymentProvider, detail.paymentStatus),
              };
            })
          );
        }
      })
      .catch((err) => {
        if (active) toast.error("Không thể cập nhật chi tiết đơn hàng. " + extractErrorMessage(err));
      });
    return () => { active = false; };
  }, [drawerOrderId, isDrawerSubOrder, hasLinkedOrder, fetchSubOrder]);

  // Financial calculations: only include paid & active orders
  const totalGrossRevenue = useMemo(() => {
    return orders
      .filter((o) => PAID_ACTIVE_STATUSES.has(o.status))
      .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  }, [orders]);

  const avgOrderValue = useMemo(() => {
    const activeOrders = orders.filter((o) => PAID_ACTIVE_STATUSES.has(o.status));
    if (activeOrders.length === 0) return 0;
    return Math.round(totalGrossRevenue / activeOrders.length);
  }, [orders, totalGrossRevenue]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isRescheduleOpen) setIsRescheduleOpen(false);
      else if (rejectOrderId) setRejectOrder(null);
      else if (isTerminalOpen) setIsTerminalOpen(false);
      else if (isDrawerVisible || hasLinkedOrder) closeDrawer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isRescheduleOpen, rejectOrderId, isTerminalOpen, isDrawerVisible, hasLinkedOrder, closeDrawer]);

  const handleExportCSV = () => {
    if (filteredOrders.length === 0) {
      toast.warning("Không có đơn hàng nào để xuất CSV.");
      return;
    }
    const safeCsv = (val: unknown) => {
      const s = String(val ?? "");
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const headers = ["Mã đơn", "Khách hàng", "Số điện thoại", "Dịch vụ", "Khung giờ", "Ngày", "Số lượng", "Tổng tiền (VND)", "Trạng thái"];
    const rows = filteredOrders.map((o) => [
      safeCsv(o.orderNumber || o.id),
      safeCsv(o.customerName),
      safeCsv(o.customerPhone),
      safeCsv(o.serviceTitle),
      safeCsv(o.timeSlot),
      safeCsv(o.dateStr),
      o.guestCount,
      o.totalAmount,
      safeCsv(o.status)
    ]);
    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    try {
      link.href = url;
      link.download = `DANASEA_ORDERS_${formatVietnamIsoDate()}.csv`;
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      URL.revokeObjectURL(url);
    }
    toast.success(`Đã xuất CSV ${filteredOrders.length} đơn hàng thành công!`);
  };

  return (
    <div className="w-full min-h-screen bg-background flex flex-col">
      {/* Top Banner & Action Header (Atlas Business Suite Standard) */}
      <div className="w-full px-6 py-5 space-y-5">
        <AtlasPageHeader
          title="Quản lý Đơn hàng & Đặt vé"
          actions={
            <>
              <AtlasButton
                variant="outline"
                size="md"
                onClick={handleExportCSV}
                icon={<Download className="w-4 h-4 text-slate-500" />}
              >
                Xuất CSV
              </AtlasButton>
              <AtlasButton
                variant="outline"
                size="md"
                onClick={() => setShowFinancials(!showFinancials)}
                icon={<Percent className="w-4 h-4 text-slate-500" />}
              >
                {showFinancials ? "Ẩn chiết khấu" : "Chiết khấu sàn"}
              </AtlasButton>
              <AtlasButton
                variant="primary"
                size="md"
                onClick={() => {
                  setScannerResult({ type: null });
                  setManualCode("");
                  setIsTerminalOpen(true);
                }}
                icon={<QrCode className="w-4 h-4" />}
              >
                Quét vé QR
              </AtlasButton>
            </>
          }
        />

        {hasLinkedOrder && !drawerOrder && (
          <div
            role={linkError ? "alert" : "status"}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
          >
            <span>{linkError || "Đang tải đơn đặt chỗ từ thông báo…"}</span>
            <button type="button" onClick={closeDrawer} className="font-semibold text-sky-700 hover:underline">
              Đóng
            </button>
          </div>
        )}

        {/* 4-Card Summary Strip (Atlas Orders Standard) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <AtlasMetricCard
            label="Tổng doanh thu"
            value={`${totalGrossRevenue.toLocaleString("vi-VN")} đ`}
          />
          <AtlasMetricCard
            label="Tổng số đơn"
            value={orders.length}
          />
          <AtlasMetricCard
            label="Giá trị trung bình"
            value={`${avgOrderValue.toLocaleString("vi-VN")} đ`}
          />
          <AtlasMetricCard
            label="Chờ thanh toán"
            value={countPending}
            accent={countPending > 0 ? "amber" : undefined}
          />
        </div>

        {/* Unified Card Container (Atlas Orders Card Architecture) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
          {/* Card Head: Segmented Tabs */}
          <div className="p-4 sm:p-5 border-b border-slate-100">
            <AtlasSegmentedTabs<typeof activeFilter>
              activeTab={activeFilter}
              onChange={(tab) => {
                setActiveFilter(tab);
                setCurrentPage(1);
              }}
              tabs={[
                { id: "ALL", label: "Tất cả", count: orders.length },
                { id: "PENDING_PAYMENT", label: "Chờ thanh toán", count: countPending },
                { id: "CONFIRMED", label: "Đã xác nhận", count: countConfirmed },
                { id: "CHECKED_IN", label: "Đã soát vé", count: countCheckedIn },
                { id: "COMPLETED", label: "Hoàn thành", count: countCompleted },
                { id: "REJECTED", label: "Từ chối", count: countRejected },
                { id: "CANCELLED", label: "Đã hủy", count: countCancelled },
                { id: "REFUNDED", label: "Đã hoàn tiền", count: countRefunded },
              ]}
            />
          </div>

          {/* Card Toolbar: Search, Channel & Refresh */}
          <div className="p-3.5 border-b border-slate-100 bg-[#fbfcfd] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {/* Search Input */}
              <div className="relative flex-1 min-w-[260px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                  placeholder="Tìm theo mã đơn, khách hàng, số điện thoại, tour..."
                  className="w-full h-10 pl-10 pr-9 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Shift Filter Dropdown */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 font-medium whitespace-nowrap hidden lg:inline">
                  Khung giờ:
                </span>
                <select
                  value={selectedShift}
                  onChange={(e) => { setSelectedShift(e.target.value as typeof selectedShift); setCurrentPage(1); }}
                  className="h-10 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                >
                  <option value="ALL">Tất cả các ca</option>
                  <option value="MORNING">Ca sáng (Trước 12:00)</option>
                  <option value="AFTERNOON">Ca chiều (Sau 12:00)</option>
                </select>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 self-end md:self-auto">
              <button
                onClick={() => {
                  fetchOrdersAndBookings();
                  setSearchQuery("");
                  setSelectedShift("ALL");
                  setActiveFilter("ALL");
                  setCurrentPage(1);
                  toast.success("Đã làm mới dữ liệu đơn hàng!");
                }}
                className="h-10 w-10 flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 shadow-xs transition-colors cursor-pointer"
                aria-label="Làm mới sổ cái"
              >
                <RotateCcw className="w-4 h-4 text-slate-600" />
              </button>
            </div>
          </div>

          {/* Responsive Table Body */}
          <div className="overflow-x-auto flex-1 scrollbar-thin">
            {loadWarning && (
              <div role="alert" className="p-3 text-amber-800">
                {loadWarning} <button className="underline" onClick={fetchOrdersAndBookings}>Thử lại</button>
              </div>
            )}
            <table className="w-full text-left text-sm border-collapse table-auto">
              <thead>
                <tr className="bg-[#f8f9fa] text-slate-600 text-xs font-semibold border-b border-slate-200/80">
                  <th className="py-3.5 px-4 w-[120px]">Mã đơn</th>
                  <th className="py-3.5 px-4 w-[160px]">Ngày &amp; giờ</th>
                  <th className="py-3.5 px-4">Khách hàng</th>
                  <th className="py-3.5 px-4">Dịch vụ</th>
                  <th className="py-3.5 px-4 w-[150px]">Kênh</th>
                  <th className="py-3.5 px-4 text-right w-[140px]">Tổng tiền</th>
                  {showFinancials && (
                    <th className="py-3.5 px-4 text-right w-[140px]">Thực nhận</th>
                  )}
                  <th className="py-3.5 px-4 text-center w-[130px]">Trạng thái</th>
                  <th className="py-3.5 px-3 text-center w-[50px]"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {isLoading ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={`skeleton-${idx}`}>
                      <td className="py-4 px-4"><div className="h-4 w-20 bg-slate-200/80 rounded" /></td>
                      <td className="py-4 px-4"><div className="h-4 w-28 bg-slate-200/80 rounded" /></td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-200/80 shrink-0" />
                          <div className="space-y-1.5 flex-1">
                            <div className="h-4 w-28 bg-slate-200/80 rounded" />
                            <div className="h-3 w-20 bg-slate-100 rounded" />
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4"><div className="h-4 w-40 bg-slate-200/80 rounded" /></td>
                      <td className="py-4 px-4"><div className="h-4 w-20 bg-slate-200/80 rounded" /></td>
                      <td className="py-4 px-4 text-right"><div className="h-4 w-24 bg-slate-200/80 rounded ml-auto" /></td>
                      {showFinancials && (
                        <td className="py-4 px-4 text-right"><div className="h-4 w-20 bg-slate-200/80 rounded ml-auto" /></td>
                      )}
                      <td className="py-4 px-4 text-center"><div className="h-6 w-20 bg-slate-200/80 rounded-full mx-auto" /></td>
                      <td className="py-4 px-3 text-center"><div className="h-4 w-4 bg-slate-200/80 rounded mx-auto" /></td>
                    </tr>
                  ))
                ) : loadError ? (
                  <tr>
                    <td colSpan={showFinancials ? 9 : 8} className="py-16 text-center">
                      <div className="flex flex-col items-center justify-center gap-3 max-w-sm mx-auto">
                        <AlertCircle className="w-8 h-8 text-rose-500 stroke-[1.5]" />
                        <p className="text-sm font-medium text-slate-700">{loadError}</p>
                        <AtlasButton variant="outline" size="sm" onClick={fetchOrdersAndBookings}>
                          Thử lại
                        </AtlasButton>
                      </div>
                    </td>
                  </tr>
                ) : paginatedOrders.length > 0 ? (
                  paginatedOrders.map((order) => {
                    const isDrawerOpenForThis = drawerOrder?.id === order.id;
                    const cleanDate = order.dateStr !== "Hôm nay" ? order.dateStr : new Date().toISOString().slice(0, 10);
                    const cleanTime = order.timeSlot.split(" - ")[0] || "—";
                    const cleanLocation = order.departurePoint
                      .replace("Khu vực biển Đà Nẵng (điểm hẹn cần Vendor xác nhận)", "Biển Đà Nẵng")
                      .replace("Bãi biển Mỹ Khê, Đà Nẵng", "Bãi Mỹ Khê")
                      .replace("Bãi biển ", "")
                      .replace("Bến thủy du lịch ", "")
                      .replace("Bến thủy ", "");

                    return (
                      <tr
                        key={order.bookingItemId ? `${order.id}_${order.bookingItemId}` : order.id}
                        onClick={() => openListOrder(order.id)}
                        className={`cursor-pointer transition-colors ${
                          isDrawerOpenForThis
                            ? "bg-slate-100/80 font-medium text-slate-900"
                            : "hover:bg-slate-50/80 text-slate-700"
                        }`}
                      >
                        {/* 1. ORDER (Mã đơn - Unique single line font-mono) */}
                        <td className="py-3.5 px-4 whitespace-nowrap font-mono text-sm font-bold text-slate-900">
                          #{order.orderNumber || formatDisplayCode(order.id, 'SUB')}
                        </td>

                        {/* 2. DATE (Ngày & giờ - Dedicated separate column, tabular-nums) */}
                        <td className="py-3.5 px-4 whitespace-nowrap text-xs tabular-nums text-slate-600">
                          <div className="flex items-center gap-1.5">
                            <span>{cleanDate} {cleanTime}</span>
                            {order.isEarlyDispatched && (
                              <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[10px] bg-sky-50 text-sky-700 border border-sky-200/80 font-medium">
                                <FastForward className="w-2.5 h-2.5 text-sky-600" /> FIFO
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 3. CUSTOMER (Khách hàng - Avatar + Name + Contact) */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <AtlasAvatar name={order.customerName} size="md" />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 text-sm truncate max-w-[150px]">
                                {order.customerName}
                              </div>
                              <div className="text-xs text-slate-600 tabular-nums mt-0.5">
                                {order.customerPhone}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 4. PRODUCT (Dịch vụ - Clean single line text) */}
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-slate-900 text-sm block truncate max-w-[240px]">
                            {order.serviceTitle}
                          </span>
                        </td>

                        {/* 5. CHANNEL (Kênh / Bến - Clean single line) */}
                        <td className="py-3.5 px-4 whitespace-nowrap text-sm text-slate-600 truncate max-w-[150px]">
                          {order.paymentMethod ? order.paymentMethod.replace(" QR", "") : "Web"} · {cleanLocation}
                        </td>

                        {/* 6. TOTAL (Tổng tiền - Single line tabular-nums) */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap tabular-nums font-bold text-sm text-slate-900">
                          {order.totalAmount.toLocaleString("vi-VN")} đ
                        </td>

                        {/* Net Amount if toggled */}
                        {showFinancials && (
                          <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono font-bold text-sm text-slate-900">
                            {order.isSubOrder ? order.payoutAmount.toLocaleString("vi-VN") + " đ" : "—"}
                          </td>
                        )}

                        {/* 7. STATUS (Trạng thái - Atlas Soft Pill Badge with dot) */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <AtlasBadge
                            label={STATUS_BADGE_MAP[order.status].label}
                            variant={STATUS_BADGE_MAP[order.status].variant}
                          />
                        </td>

                        {/* 8. ACTIONS (Three dots icon menu) */}
                        <td className="py-3.5 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => openListOrder(order.id)}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                            aria-label="Xem chi tiết đơn"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={showFinancials ? 9 : 8} className="py-16 text-center text-slate-700">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Inbox className="w-10 h-10 text-slate-300 stroke-[1.5]" />
                        <span className="text-base font-bold text-slate-900">Không tìm thấy đơn hàng nào</span>
                        <p className="text-sm text-slate-500">
                          Hãy thử thay đổi từ khóa tìm kiếm hoặc chọn bộ lọc trạng thái khác.
                        </p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Minimal Clean Pagination Bar */}
          <div className="px-5 py-3 border-t border-slate-200/80 bg-slate-50/60 flex items-center justify-between text-sm select-none">
            {/* Page Size Selector */}
            <div className="flex items-center gap-2.5">
              <span className="text-slate-600 font-medium">Số dòng:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-sm font-semibold text-slate-800 cursor-pointer focus:outline-none"
              >
                <option value={8}>8 dòng / trang</option>
                <option value={12}>12 dòng / trang</option>
                <option value={20}>20 dòng / trang</option>
              </select>
            </div>

            {/* Pagination Controls */}
            <div className="flex items-center gap-1.5">
              <button
                disabled={validCurrentPage <= 1}
                onClick={() => setCurrentPage(1)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Về trang đầu"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>

              <button
                disabled={validCurrentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:cursor-not-allowed font-medium flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Trước</span>
              </button>

              {/* Page Numbers */}
              <div className="flex items-center gap-1 px-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`w-8 h-8 rounded-lg font-bold text-sm transition-colors cursor-pointer ${
                      pageNum === validCurrentPage
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100 border border-slate-200 bg-white"
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
              </div>

              <button
                disabled={validCurrentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:cursor-not-allowed font-medium flex items-center gap-1 cursor-pointer"
              >
                <span>Sau</span>
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                disabled={validCurrentPage >= totalPages}
                onClick={() => setCurrentPage(totalPages)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Đến trang cuối"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Slide-over Right Drawer: Selected Order Deep Inspection (Portaled to body) */}
      {drawerOrder && createPortal(
        <div className="fixed inset-0 z-[9999] flex justify-end animate-fade-in-up">
          {/* Backdrop blur overlay */}
          <div
            className="fixed inset-0 bg-slate-900/40 transition-opacity"
            onClick={closeDrawer}
          />

          {/* Drawer Panel content */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết đơn đặt chỗ"
            className="relative w-full max-w-lg bg-white shadow-xl h-full flex flex-col z-10 border-l border-slate-200/90 overflow-y-auto"
          >
            {/* Drawer Header */}
            <div className="p-5 border-b border-slate-200/80 bg-slate-50/50 flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-sm font-bold text-slate-900">
                    #{formatDisplayCode(drawerOrder.id, 'SUB')}
                  </span>
                  <AtlasBadge
                    label={STATUS_BADGE_MAP[drawerOrder.status].label}
                    variant={STATUS_BADGE_MAP[drawerOrder.status].variant}
                  />
                </div>
                <div className="text-xs text-slate-600 mt-1.5">
                  Mã đơn đặt tổng: <span className="font-mono font-medium text-slate-800">{drawerOrder.orderNumber}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={closeDrawer}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Đóng chi tiết"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="p-6 flex flex-col gap-4 flex-1">
              {/* Tour Hero Card */}
              <div className="flex gap-3.5 p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/80">
                <img
                  src={drawerOrder.image}
                  alt={drawerOrder.serviceTitle}
                  className="w-16 h-16 rounded-lg object-cover shrink-0 border border-slate-200/80 shadow-2xs"
                />
                <div className="flex flex-col justify-between min-w-0">
                  <h3 className="font-semibold text-sm text-slate-900 leading-snug line-clamp-2">
                    {drawerOrder.serviceTitle}
                  </h3>
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5 mt-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono">{drawerOrder.timeSlot} • {drawerOrder.dateStr}</span>
                    {drawerOrder.isEarlyDispatched && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-medium border border-sky-200">
                        <FastForward className="w-3 h-3 text-sky-600" /> Ca sớm FIFO
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{drawerOrder.departurePoint}</span>
                  </div>
                </div>
              </div>

              {!drawerOrder.isSubOrder ? (
                <p className="text-sm text-slate-600">Lượt đặt chưa có đơn hàng. Chưa có thông tin thanh toán và quyết toán.</p>
              ) : <>
              {/* Customer Info Card */}
              <div className="p-4 rounded-xl bg-white border border-slate-200/80 shadow-2xs space-y-2.5 text-xs">
                <span className="font-semibold text-slate-500 uppercase tracking-wider text-[11px] block">
                  Thông tin khách hàng
                </span>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Người liên hệ:</span>
                  <strong className="text-slate-900 font-medium">{drawerOrder.customerName}</strong>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Số điện thoại:</span>
                  <span className="font-mono font-medium text-slate-800">{drawerOrder.customerPhone}</span>
                </div>
                {drawerOrder.customerEmail && (
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Email:</span>
                    <span className="text-slate-700 font-mono break-all">{drawerOrder.customerEmail}</span>
                  </div>
                )}
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Thanh toán:</span>
                  <span className="font-medium text-slate-800">{drawerOrder.paymentMethod || "Chưa ghi nhận"}</span>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <span className="text-slate-500">Ghi chú của khách</span>
                  <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{drawerOrder.customerNotes || <span className="text-slate-400">Không có</span>}</p>
                </div>
              </div>

              {/* Financial Calculation Breakdown */}
              <div className="p-4 rounded-xl bg-white border border-slate-200/80 shadow-2xs space-y-2 text-xs">
                <span className="font-semibold text-slate-500 uppercase tracking-wider text-[11px] block">
                  Quyết toán tài chính đơn hàng
                </span>
                <div className="flex justify-between text-slate-600">
                  <span>Số lượng vé xuất bến:</span>
                  <strong className="text-slate-900 font-mono font-medium">
                    {drawerOrder.guestCount} vé × {drawerOrder.unitPrice.toLocaleString("vi-VN")} đ
                  </strong>
                </div>
                {(drawerOrder.platformDiscountAmount > 0 ||
                  drawerOrder.vendorDiscountAmount > 0 ||
                  drawerOrder.subtotalAmount !== drawerOrder.totalAmount) && (
                  <div className="flex justify-between text-slate-600">
                    <span>Giá trị đơn gốc (Subtotal):</span>
                    <span className="font-mono font-medium tabular-nums text-slate-900">
                      {drawerOrder.subtotalAmount.toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                )}
                {drawerOrder.vendorDiscountAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Mã giảm giá đối tác:</span>
                    <span className="text-rose-600 font-medium font-mono tabular-nums">
                      -{drawerOrder.vendorDiscountAmount.toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                )}
                {drawerOrder.platformDiscountAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Trợ giá từ sàn (Flash Sale / Voucher sàn):</span>
                    <span className="text-slate-700 font-medium font-mono tabular-nums">
                      -{drawerOrder.platformDiscountAmount.toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Khách hàng thanh toán:</span>
                  <strong className="font-mono text-sm text-slate-900 tabular-nums">
                    {drawerOrder.totalAmount.toLocaleString("vi-VN")} đ
                  </strong>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>
                    Khấu trừ hoa hồng sàn
                    {drawerOrder.commissionRate > 0 ? ` (${drawerOrder.commissionRate}%)` : ""}:
                  </span>
                  <span className="text-rose-600 font-medium font-mono tabular-nums">
                    -{drawerOrder.commissionAmount.toLocaleString("vi-VN")} đ
                  </span>
                </div>
                {drawerOrder.platformDiscountAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Sàn hoàn bù trợ giá:</span>
                    <span className="text-emerald-700 font-medium font-mono tabular-nums">
                      +{drawerOrder.platformDiscountAmount.toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-100 flex justify-between items-baseline">
                  <span className="font-semibold text-slate-800 text-xs">Thực nhận về đối tác (Net):</span>
                  <strong className="font-mono text-base font-bold text-slate-900 tabular-nums">
                    {drawerOrder.payoutAmount.toLocaleString("vi-VN")} đ
                  </strong>
                </div>
              </div>

              </>}
              {/* Check-in Admission Record */}
              {drawerOrder.checked_in_at ? (
                <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200/80 text-emerald-900 text-xs font-medium flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm text-emerald-950">Khách đã hoàn tất Check-in</div>
                    <div className="text-[11px] text-emerald-700 font-mono mt-0.5">Thời điểm: {drawerOrder.checked_in_at}</div>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Chưa check-in. Vui lòng quét mã QR khi khách đến bến.</span>
                </div>
              )}
            </div>

            {/* Drawer Actions Footer */}
            <div className="p-5 border-t border-slate-200/80 bg-slate-50/50 flex flex-col gap-2">
              {(drawerOrder.status === "PENDING" || drawerOrder.status === "PENDING_PAYMENT") && (
                <div className="space-y-2">
                  <p className="text-xs text-slate-600">
                    {(drawerOrder.paymentStatus || "").toUpperCase() === "PAID"
                      ? "Khách đã hoàn tất thanh toán. Đơn đang chờ xác nhận."
                      : "Đơn đang chờ khách hoàn tất thanh toán để hệ thống tự động xác nhận."}
                  </p>
                  {(drawerOrder.paymentStatus || "").toUpperCase() === "PAID" && (
                    <button
                      type="button"
                      onClick={() => { setRejectOrder(drawerOrder); closeDrawer(); }}
                      className="w-full py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-600 hover:text-rose-600 font-medium text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" />
                      Từ chối đơn
                    </button>
                  )}
                </div>
              )}

              {drawerOrder.status === "CONFIRMED" && (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setManualCode("");
                      setScannerResult({ type: null });
                      setIsTerminalOpen(true);
                      closeDrawer();
                    }}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                    Mở Terminal Soát vé &amp; Check-in
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenReschedule(drawerOrder)}
                      className="py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CalendarClock className="w-4 h-4 text-slate-500" />
                      Đề xuất đổi ca
                    </button>
                    <button
                      type="button"
                      onClick={() => { setRejectOrder(drawerOrder); closeDrawer(); }}
                      className="py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-600 hover:text-rose-600 font-medium text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4 text-slate-400" />
                      Từ chối / Hủy
                    </button>
                  </div>
                </div>
              )}

              {(drawerOrder.status === "CHECKED_IN" || drawerOrder.status === "IN_PROGRESS") && (
                <p className="text-xs text-slate-600">
                  Vé đã được soát. Hệ thống tự động hoàn tất đơn sau khi kết thúc ca.
                </p>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Terminal Check-in QR Modal (Portaled to body) */}
      {isTerminalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 p-4 animate-scale-in">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200/90 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-slate-700" />
                <h3 className="font-semibold text-slate-900 text-base">Soát vé bến bãi &amp; Check-in</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsTerminalOpen(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng cửa sổ soát vé"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Signed QR Token Input (USB scanner or manual paste) */}
            <div className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Quét mã QR bằng máy quét hoặc dán chuỗi token ký số từ vé..."
                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:border-slate-400"
                onKeyDown={(e) => { if (e.key === "Enter") handleVerifyCode(); }}
              />
              <button
                type="button"
                onClick={() => handleVerifyCode()}
                disabled={isCheckingIn}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {isCheckingIn ? "Đang kiểm tra..." : "Kiểm tra"}
              </button>
            </div>

            {/* Scanner Result Display */}
            {scannerResult.type && (
              <div
                className={`p-3.5 rounded-xl text-xs flex flex-col gap-2 ${
                  scannerResult.type === "SUCCESS"
                    ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                    : "bg-rose-50 text-rose-900 border border-rose-200"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {scannerResult.type === "SUCCESS" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600" />
                  )}
                  <span>
                    {scannerResult.type === "SUCCESS"
                      ? "XÁC THỰC VÉ THÀNH CÔNG"
                      : scannerResult.type === "USED"
                      ? "VÉ ĐÃ QUA SỬ DỤNG"
                      : scannerResult.type === "WRONG_VENDOR"
                      ? "SAI ĐỐI TÁC PHỤC VỤ"
                      : "VÉ KHÔNG HỢP LỆ"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed">{scannerResult.message}</p>

                {/* FIFO Early Dispatch Candidate Banner */}
                {scannerResult.type === "SUCCESS" && scannerResult.earlyDispatchSuggestion?.available && scannerResult.subOrderId && (
                  <div className="mt-2 p-3 bg-white rounded-xl border border-sky-200/90 shadow-2xs flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-sky-950 font-semibold text-xs">
                        <FastForward className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                        <span>Du khách đến trước giờ khởi hành (FIFO)</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-medium bg-sky-50 text-sky-700 border border-sky-100">
                        Còn {scannerResult.earlyDispatchSuggestion.availableCapacity} chỗ
                      </span>
                    </div>
                    <p className="text-slate-600 text-xs">
                      Ca sớm cùng ngày:{" "}
                      <span className="font-semibold text-slate-900 font-mono">
                        {scannerResult.earlyDispatchSuggestion.startTime.slice(0, 5)} - {scannerResult.earlyDispatchSuggestion.endTime.slice(0, 5)}
                      </span>{" "}
                      đang trống chỗ. Điều phối du khách chơi ngay ca này?
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isDispatchingEarly}
                        onClick={() =>
                          handleConfirmEarlyDispatch(
                            scannerResult.subOrderId!,
                            scannerResult.earlyDispatchSuggestion!.suggestedSlotId
                          )
                        }
                        className="flex-1 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-medium text-xs flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                        {isDispatchingEarly ? "Đang điều phối..." : `Chuyển ca ${scannerResult.earlyDispatchSuggestion.startTime.slice(0, 5)}`}
                      </button>
                      <button
                        type="button"
                        disabled={isDispatchingEarly}
                        onClick={() => setScannerResult((prev) => ({ ...prev, earlyDispatchSuggestion: null }))}
                        className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs cursor-pointer"
                      >
                        Giữ ca gốc
                      </button>
                    </div>
                  </div>
                )}

                {scannerResult.type === "SUCCESS" && scannerResult.order && (
                  <p className="mt-2 text-xs font-medium text-emerald-700">
                    Trạng thái đơn đã được cập nhật sang Đã check-in trên hệ thống.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Reject Order Modal (Portaled to body) */}
      {rejectOrderId && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 p-4 animate-scale-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200/90 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-semibold text-slate-900 text-base">Từ chối đơn #{formatDisplayCode(rejectOrderId, 'SUB')}</h3>
              <button
                type="button"
                onClick={() => setRejectOrder(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="font-medium text-slate-700 text-xs">Lý do từ chối vận hành</label>
              <select
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:border-slate-400"
              >
                <option value="Lệnh cấm biển khẩn cấp từ Cảng vụ / Thời tiết xấu">
                  Lệnh cấm biển khẩn cấp từ Cảng vụ / Thời tiết xấu
                </option>
                <option value="Đã đạt giới hạn thiết bị phao an toàn kiểm định">
                  Đã đạt giới hạn thiết bị phao an toàn kiểm định
                </option>
                <option value="Không đủ điều kiện sức khỏe thể lực theo quy chuẩn an toàn">
                  Không đủ điều kiện sức khỏe thể lực theo quy chuẩn an toàn
                </option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRejectOrder(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleRejectOrder}
                disabled={isRejecting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-medium text-xs disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {isRejecting ? "Đang xử lý..." : "Xác nhận từ chối"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Reschedule Proposal Modal (Portaled to body) */}
      {isRescheduleOpen && drawerOrder && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 p-4 animate-scale-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200/90 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-5 h-5 text-slate-700" />
                <h3 className="font-semibold text-slate-900 text-base">Đề xuất đổi ca (#{formatDisplayCode(drawerOrder.id, 'SUB')})</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRescheduleOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-3.5 text-xs">
              <div className="flex flex-col gap-1.5">
                <label className="font-medium text-slate-700">Lý do đề xuất đổi lịch:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleReasonType("WEATHER")}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                      rescheduleReasonType === "WEATHER"
                        ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Thời tiết biển động
                  </button>
                  <button
                    type="button"
                    onClick={() => setRescheduleReasonType("OPERATIONAL")}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                      rescheduleReasonType === "OPERATIONAL"
                        ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Vận hành / Kỹ thuật
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="font-medium text-slate-700">Chi tiết lý do gửi du khách:</label>
                <input
                  type="text"
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:border-slate-400"
                  placeholder="Nhập lý do chi tiết..."
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="font-medium text-slate-700">Chọn ca khởi hành thay thế:</label>
                {availableSlots.length > 0 ? (
                  <select
                    value={rescheduleSlotId}
                    onChange={(e) => setRescheduleSlotId(e.target.value)}
                    className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 font-medium text-xs focus:outline-none focus:border-slate-400"
                  >
                    {availableSlots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.date} • {s.startTime.slice(0, 5)} - {s.endTime.slice(0, 5)} (Còn {s.capacity - s.bookedCount} chỗ)
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-xs">
                    Không có ca nào đang mở cho dịch vụ này. Vui lòng mở thêm ca tại mục Lịch khởi hành.
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsRescheduleOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-medium cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isSubmittingReschedule || !rescheduleSlotId}
                onClick={handleSubmitReschedule}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {isSubmittingReschedule ? "Đang gửi..." : "Gửi đề xuất tới du khách"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
