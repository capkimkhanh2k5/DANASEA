import { MoneyAmount } from "../../../components/common/MoneyAmount";
import { BookingStepper } from "../../../components/customer/BookingStepper";
import { QrCodeImage } from "../../../components/common/QrCodeImage";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Home,
  MapPin,
  QrCode,
  ReceiptText,
} from "lucide-react";
import { orderService } from "../../../services/orderService";
import { apiClient } from "../../../services/apiClient";
import { paymentService } from "../../../services/paymentService";
import { serviceCatalogService } from "../../../services/serviceCatalogService";
import { useAuthStore } from "../../../store/useAuthStore";
import { useCartStore } from "../../../store/useCartStore";
import { useLanguageStore } from "../../../store/useLanguageStore";
import type {
  OrderReceiptResponse,
  OrderResponse,
  PaymentResponse,
  QrCodeResponse,
} from "../../../types/order";
import { takePurchasedItems } from "../../../utils/checkoutPaymentSession";
import { formatDisplayCode } from "../../../utils/displayCode";
import {
  parsePaymentReturnQuery,
  resolvePaymentResultView,
  shouldSubmitSandboxReturn,
} from "./paymentResultModel";

const providerNames = {
  VNPAY: "VNPAY",
  PAYPAL: "PayPal",
  PAYOS: "payOS",
  ZALOPAY: "ZaloPay",
  MOMO: "MoMo",
  SEPAY: "SePay",
};

interface VerifiedPaymentState {
  key: string;
  language?: "vi" | "en";
  payment?: PaymentResponse;
  order?: OrderResponse;
  receipt?: OrderReceiptResponse;
  serviceNames?: Record<string, string>;
  cancelledAfterPayment?: boolean;
}

function clearPurchasedItems(paymentId: string) {
  const cart = useCartStore.getState();
  for (const purchased of takePurchasedItems(paymentId)) {
    if (cart.items.some((item) => item.id === purchased.id && item.quantity === purchased.quantity)) {
      cart.removeItem(purchased.id);
    }
  }
}

function formatDateTime(value?: string | null, isEn = false): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(isEn ? "en-GB" : "vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function PaymentResult({ cancelled = false }: { cancelled?: boolean }) {
  const { pathname, search } = useLocation();
  const { language } = useLanguageStore();
  const isEn = language === "en";
  const customerId = useAuthStore((state) => (state.isAuthenticated ? state.user?.id : undefined));
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<VerifiedPaymentState>();
  const [qrState, setQrState] = useState<{
    key: string;
    loading: boolean;
    data: QrCodeResponse | null;
    error: string | null;
  }>({ key: "", loading: false, data: null, error: null });
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  const query = parsePaymentReturnQuery(pathname, search, cancelled);
  const { vnpayReturn, paymentId, orderId, token, vnpayCancelled, leftGateway, canVerify } = query;
  const submitSandboxReturn = shouldSubmitSandboxReturn(query);
  const requestKey = `${customerId}:${pathname}${search}:${retry}`;
  const verified = customerId && status?.key === requestKey ? status : undefined;
  const payment = verified?.payment;
  const order = verified?.order;
  const receipt = verified?.receipt;

  useEffect(() => {
    if (!customerId || !paymentId || !canVerify) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestedReconciliation = false;
    let sandboxReturnEnabled = false;
    let sandboxSubmitted = false;

    const verify = async (attempt: number) => {
      try {
        const returnPath = "/payments/sandbox/vnpay/return";
        if (submitSandboxReturn && attempt === 0) {
          // Older backends and disabled deployments keep the normal status polling flow.
          const capability = await apiClient
            .get<boolean>(returnPath, {
              signal: controller.signal,
              silent: true,
            })
            .catch(() => undefined);
          if (controller.signal.aborted) return;
          sandboxReturnEnabled = capability?.data === true;
        }
        if (sandboxReturnEnabled && attempt === 0) {
          try {
            await apiClient.post(returnPath, new URLSearchParams(search), {
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              signal: controller.signal,
              silent: true,
              redactRequest: true,
            });
            sandboxSubmitted = true;
          } catch {
            if (controller.signal.aborted) return;
            // Fall through to authoritative payment detail lookup so FAILED/REFUNDED/SUCCESS states still render.
          }
        }
        let detail = await paymentService.getPaymentDetail(paymentId, controller.signal);
        if (controller.signal.aborted) return;
        if (orderId && detail.masterOrderId !== orderId) {
          setStatus({ key: requestKey });
          return;
        }

        if (
          attempt === 0 &&
          !leftGateway &&
          detail.status === "PENDING" &&
          detail.provider === "PAYPAL" &&
          token &&
          token === detail.providerOrderId
        ) {
          try {
            detail = await paymentService.capturePayPalOrder(paymentId, token);
          } catch {
            // A capture request may have succeeded before its response was lost.
            detail = await paymentService.getPaymentDetail(paymentId, controller.signal);
          }
        }

        if (
          !sandboxSubmitted &&
          detail.status === "PENDING" &&
          !requestedReconciliation &&
          ["VNPAY", "PAYOS", "ZALOPAY"].includes(detail.provider) &&
          (!detail.reconciliationNextAttemptAt ||
            Date.parse(detail.reconciliationNextAttemptAt) <= Date.now())
        ) {
          requestedReconciliation = true;
          setStatus({ key: requestKey, payment: detail });
          try {
            const orderPay = await paymentService.getOrderPaymentStatus(
              detail.masterOrderId,
              controller.signal,
            );
            if (orderPay.paymentStatus === "PAID" && !controller.signal.aborted) {
              detail = await paymentService.getPaymentDetail(paymentId, controller.signal);
            }
          } catch {
            // The payment status remains pending if the reconciliation request fails.
          }
        }

        if (controller.signal.aborted) return;
        setStatus({ key: requestKey, payment: detail });

        if (detail.status === "SUCCESS") {
          const fetchedLang = useLanguageStore.getState().language;
          try {
            const [orderRes, receiptRes] = await Promise.allSettled([
              orderService.getOrderDetail(detail.masterOrderId),
              orderService.getOrderReceipt(detail.masterOrderId),
            ]);
            if (controller.signal.aborted) return;

            const fetchedOrder = orderRes.status === "fulfilled" ? orderRes.value : undefined;
            const fetchedReceipt = receiptRes.status === "fulfilled" ? receiptRes.value : undefined;

            const serviceNames: Record<string, string> = {};
            if (fetchedOrder && !fetchedReceipt) {
              const subList = fetchedOrder.items || fetchedOrder.subOrders || [];
              const missingIds = Array.from(
                new Set(
                  subList
                    .filter((item) => !item.serviceName && item.serviceId)
                    .map((item) => item.serviceId),
                ),
              );
              if (missingIds.length > 0) {
                const serviceResults = await Promise.allSettled(
                  missingIds.map((id) => serviceCatalogService.getServiceDetail(id, { silent: true })),
                );
                if (controller.signal.aborted) return;
                serviceResults.forEach((res, idx) => {
                  if (res.status === "fulfilled" && res.value?.name) {
                    serviceNames[missingIds[idx]] = res.value.name;
                  }
                });
              }
            }

            if (fetchedOrder?.status === "CANCELLED") {
              setStatus({
                key: requestKey,
                language: fetchedLang,
                payment: detail,
                order: fetchedOrder,
                receipt: fetchedReceipt,
                serviceNames,
                cancelledAfterPayment: true,
              });
            } else {
              if (
                fetchedOrder &&
                ["PAID", "PARTIALLY_COMPLETED", "COMPLETED"].includes(fetchedOrder.status)
              ) {
                clearPurchasedItems(paymentId);
              }
              setStatus({
                key: requestKey,
                language: fetchedLang,
                payment: detail,
                order: fetchedOrder,
                receipt: fetchedReceipt,
                serviceNames,
              });
            }
          } catch {
            // Keep confirmed payment details visible if order detail lookup transiently fails.
          }
        } else if (detail.status === "PENDING" && attempt < 10) {
          timer = setTimeout(() => void verify(attempt + 1), 2_500);
        }
      } catch {
        if (!controller.signal.aborted) {
          setStatus((current) =>
            current?.key === requestKey && current.payment?.status === "SUCCESS"
              ? current
              : { key: requestKey },
          );
        }
      }
    };

    void verify(0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    canVerify,
    customerId,
    leftGateway,
    orderId,
    paymentId,
    requestKey,
    search,
    submitSandboxReturn,
    token,
  ]);

  useEffect(() => {
    const verifiedOrderId = verified?.order?.id;
    const verifiedStatus = verified?.payment?.status;
    if (
      verifiedStatus !== "SUCCESS" ||
      !verifiedOrderId ||
      !verified?.language ||
      verified.language === language
    ) {
      return;
    }

    let aborted = false;
    const subList = verified.order?.items || verified.order?.subOrders || [];

    async function refreshLocalizedSummary() {
      const nextReceipt = await orderService.getOrderReceipt(verifiedOrderId!).catch(() => undefined);
      if (aborted) return;

      const nextServiceNames: Record<string, string> = {};
      if (!nextReceipt) {
        const missingIds = Array.from(
          new Set(
            subList
              .filter((item) => item.serviceId)
              .map((item) => item.serviceId),
          ),
        );
        if (missingIds.length > 0) {
          const serviceResults = await Promise.allSettled(
            missingIds.map((id) => serviceCatalogService.getServiceDetail(id, { silent: true })),
          );
          if (aborted) return;
          serviceResults.forEach((res, idx) => {
            if (res.status === "fulfilled" && res.value?.name) {
              nextServiceNames[missingIds[idx]] = res.value.name;
            }
          });
        }
      }

      setStatus((current) => {
        if (!current || current.key !== requestKey) return current;
        return {
          ...current,
          language,
          ...(nextReceipt ? { receipt: nextReceipt } : {}),
          ...(Object.keys(nextServiceNames).length > 0 ? { serviceNames: nextServiceNames } : {}),
        };
      });
    }

    void refreshLocalizedSummary();
    return () => {
      aborted = true;
    };
  }, [language, requestKey, verified]);

  const view = resolvePaymentResultView({
    isEn,
    canVerify,
    customerId,
    verified: Boolean(verified),
    payment,
    cancelledAfterPayment: verified?.cancelledAfterPayment,
    vnpayReturn,
    vnpayCancelled,
    leftGateway,
  });

  const isSuccess = view.variant === "success";
  const orderSubItems = order?.items || order?.subOrders || [];
  const fallbackSubId = orderSubItems[0]?.id || orderSubItems[0]?.subOrderId;
  const canFetchQr =
    isSuccess &&
    Boolean(customerId) &&
    Boolean(order?.id) &&
    ["PAID", "PARTIALLY_COMPLETED", "COMPLETED"].includes(order?.status || "");
  const qrRequestKey = canFetchQr && order ? `${requestKey}:${order.id}` : "";

  useEffect(() => {
    if (!canFetchQr || !order?.id) return;
    let aborted = false;

    const loadQr = async () => {
      try {
        const masterQr = await orderService.getCheckinQrCode(order.id);
        if (!aborted) {
          setQrState({ key: qrRequestKey, loading: false, data: masterQr, error: null });
        }
      } catch {
        if (!fallbackSubId) {
          if (!aborted) {
            setQrState({
              key: qrRequestKey,
              loading: false,
              data: null,
              error: isEn
                ? "Your QR pass will be ready in My Bookings once confirmed."
                : "Mã QR sẽ sẵn sàng trong mục Đơn hàng của bạn.",
            });
          }
          return;
        }
        try {
          const subQr = await orderService.getCheckinQrCode(fallbackSubId);
          if (!aborted) {
            setQrState({ key: qrRequestKey, loading: false, data: subQr, error: null });
          }
        } catch {
          if (!aborted) {
            setQrState({
              key: qrRequestKey,
              loading: false,
              data: null,
              error: isEn
                ? "Open My Bookings to view your QR pass after completing any required waiver."
                : "Vui lòng mở mục Đơn hàng để hoàn tất cam kết an toàn (nếu có) và nhận vé QR.",
            });
          }
        }
      }
    };

    void loadQr();
    return () => {
      aborted = true;
    };
  }, [canFetchQr, fallbackSubId, isEn, order?.id, qrRequestKey]);

  const activeQr = qrState.key === qrRequestKey ? qrState : { loading: canFetchQr, data: null, error: null };
  const displayOrderCode = receipt?.orderCode
    ? receipt.orderCode.replace(/^#/, "")
    : formatDisplayCode(order?.id || payment?.masterOrderId, "ORD");
  const displayPaymentRef = payment?.providerOrderId || (payment ? formatDisplayCode(payment.id, "PAY") : "—");
  const displayPaidAt = formatDateTime(receipt?.paidAt || payment?.createdAt, isEn);

  const summaryItems = receipt?.items?.length
    ? receipt.items.map((item) => ({
        id: item.subOrderId,
        name: item.serviceName || verified?.serviceNames?.[item.serviceId || ""] || (isEn ? "Marine experience" : "Dịch vụ trải nghiệm biển"),
        quantity: item.quantity,
        amount: Number(item.finalAmount ?? item.subtotal ?? 0),
        meta: "",
      }))
    : orderSubItems.map((item) => ({
        id: item.id || item.subOrderId || item.serviceId,
        name:
          item.serviceName ||
          verified?.serviceNames?.[item.serviceId] ||
          (isEn ? "Marine experience" : "Dịch vụ trải nghiệm biển"),
        quantity: item.quantity,
        amount: Number(item.finalAmount ?? item.subtotalAmount ?? 0),
        meta: [item.slotDate, item.slotTime, item.serviceLocation].filter(Boolean).join(" · "),
      }));

  const handleCopy = (value: string, target: "code" | "token") => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      if (target === "code") {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 2000);
      }
    });
  };

  const Icon = view.tone === "success" ? CheckCircle2 : view.tone === "warning" ? AlertCircle : Clock;
  const iconColorClass =
    view.tone === "success"
      ? "text-emerald-700"
      : view.tone === "warning"
        ? "text-amber-700"
        : "text-sky-700";

  return (
    <main className="min-h-[calc(100vh-80px)] bg-slate-50/50 pb-16 pt-24">
      <section className="border-b border-slate-200/80 bg-white">
        <BookingStepper currentStep={3} completedAll={isSuccess} />
      </section>

      {isSuccess ? (
        <section
          aria-live="polite"
          className="mx-4 mt-8 max-w-xl rounded-2xl border border-slate-200/80 bg-white p-6 sm:mx-auto sm:p-8"
        >
          {/* Header: Status icon + heading + order code */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Icon className={`h-6 w-6 shrink-0 ${iconColorClass}`} aria-hidden="true" />
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {view.title}
              </h1>
            </div>
            {(order || payment?.masterOrderId) && (
              <button
                type="button"
                onClick={() => handleCopy(displayOrderCode, "code")}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
                aria-label={isEn ? "Copy order code" : "Sao chép mã đơn hàng"}
              >
                <span className="font-mono font-semibold text-slate-900">#{displayOrderCode}</span>
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {/* Focal Centerpiece: Instant E-Ticket QR Pass */}
          <div className="mt-6 flex flex-col items-center border-y border-slate-200/80 py-6 text-center">
            {activeQr.loading ? (
              <div
                className="flex h-64 w-64 items-center justify-center rounded-xl border border-slate-200 bg-slate-100"
                aria-label={isEn ? "Loading QR code" : "Đang tải mã QR"}
              >
                <div className="h-48 w-48 rounded-lg bg-slate-200/80" />
              </div>
            ) : activeQr.data?.qrToken ? (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <QrCodeImage
                    value={activeQr.data.qrToken}
                    size={280}
                    alt={isEn ? "Check-in QR code" : "Mã QR check-in"}
                    className="h-64 w-64 object-contain"
                  />
                </div>
                {activeQr.data.expiresAt && (
                  <p className="mt-3 text-xs text-slate-600 tabular-nums">
                    {isEn ? "Valid until:" : "Hiệu lực đến:"}{" "}
                    <span className="font-semibold text-slate-900">
                      {formatDateTime(activeQr.data.expiresAt, isEn)}
                    </span>
                  </p>
                )}
                <div className="mt-3 flex w-full max-w-sm items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-left font-mono text-xs text-slate-800 select-all">
                    {activeQr.data.qrToken}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(activeQr.data!.qrToken, "token")}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
                    aria-label={isEn ? "Copy QR token" : "Sao chép mã vé"}
                  >
                    {copiedToken ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>{isEn ? "Copied" : "Đã chép"}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isEn ? "Copy" : "Sao chép"}</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 text-left text-xs text-slate-700 border border-slate-200/70">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <QrCode className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="leading-relaxed">
                    {activeQr.error ||
                      (isEn
                        ? "Open My Bookings to view and save your QR pass."
                        : "Mở mục Đơn hàng để xem và lưu mã vé QR.")}
                  </span>
                </div>
                <Link
                  to="/profile/orders"
                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-sky-700 hover:text-sky-800"
                >
                  {isEn ? "Open" : "Mở Đơn hàng"}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          {/* Booked services summary */}
          {summaryItems.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ReceiptText className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <h2>{isEn ? "Order summary" : "Tóm tắt dịch vụ đã đặt"}</h2>
              </div>
              <ul className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/50">
                {summaryItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{item.name}</p>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {isEn ? `Qty: ${item.quantity}` : `Số lượng: ${item.quantity} vé`}
                        {item.meta ? ` · ${item.meta}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                      <MoneyAmount amount={item.amount} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Receipt metadata */}
          {payment && (
            <dl className="mt-5 grid grid-cols-1 min-[400px]:grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 pt-4 text-sm">
              <div>
                <dt className="text-xs text-slate-600">{isEn ? "Payment gateway" : "Cổng thanh toán"}</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {providerNames[payment.provider]}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600">{isEn ? "Paid at" : "Thời gian giao dịch"}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
                  {displayPaidAt}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600">
                  {isEn ? "Transaction reference" : "Mã giao dịch"}
                </dt>
                <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-slate-900">
                  {displayPaymentRef}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600">{isEn ? "Total paid" : "Tổng thanh toán"}</dt>
                <dd className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                  <MoneyAmount amount={payment.amount} fit className="[--money-max-font:1rem] [--money-min-font:.875rem]" />
                </dd>
              </div>
            </dl>
          )}

          {/* Single-line check-in guidance */}
          <p className="mt-4 flex items-center gap-2 text-xs text-slate-600">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
            <span>
              {isEn
                ? "Arrive at the pier 15 minutes before departure and present this QR pass."
                : "Có mặt tại bến trước giờ khởi hành 15 phút và xuất trình mã QR để soát vé."}
            </span>
          </p>

          {/* Dual CTA row */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              to="/profile/orders"
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-sky-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-sky-800 sm:flex-initial"
            >
              {isEn ? "View bookings" : "Xem đơn hàng"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/"
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:flex-initial"
            >
              <Home className="h-4 w-4 text-slate-500" aria-hidden="true" />
              {isEn ? "Back to home" : "Về trang chủ"}
            </Link>
          </div>
        </section>
      ) : (
        <div className="mx-4 mt-8 max-w-lg rounded-2xl border border-slate-200/80 bg-white p-6 sm:mx-auto sm:p-8">
          <section aria-live="polite">
            <div className="flex items-center gap-2.5">
              <Icon className={`h-6 w-6 shrink-0 ${iconColorClass}`} aria-hidden="true" />
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{view.title}</h1>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{view.description}</p>
            {payment && (
              <dl className="mt-5 flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-4 text-sm">
                <div>
                  <dt className="text-slate-600">{isEn ? "Payment gateway" : "Cổng thanh toán"}</dt>
                  <dd className="mt-1 font-semibold text-slate-900">
                    {providerNames[payment.provider]}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600">
                    {isEn ? "Transaction amount" : "Số tiền giao dịch"}
                  </dt>
                  <dd className="mt-1 font-semibold tabular-nums text-slate-900">
                    <MoneyAmount amount={payment.amount} />
                  </dd>
                </div>
              </dl>
            )}
          </section>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {!customerId && canVerify ? (
              <Link
                to="/auth"
                state={{ paymentReturnTo: pathname + search }}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-sky-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-sky-800"
              >
                {isEn ? "Sign in" : "Đăng nhập"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/profile/orders"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-sky-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-sky-800"
              >
                {isEn ? "View bookings" : "Xem đơn hàng"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            {customerId && verified && (!payment || payment.status === "PENDING") && (
              <button
                type="button"
                onClick={() => setRetry((value) => value + 1)}
                className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
              >
                {isEn ? "Check again" : "Kiểm tra lại"}
              </button>
            )}
            <Link
              to="/"
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Home className="h-4 w-4 text-slate-500" aria-hidden="true" />
              {isEn ? "Back to home" : "Về trang chủ"}
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
