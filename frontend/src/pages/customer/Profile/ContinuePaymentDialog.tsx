import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Timer } from "lucide-react";
import { paymentProviderNames, paymentService } from "../../../services/paymentService";
import { PaymentProviderLogo } from "../../../components/common/PaymentProviderLogo";
import { orderService } from "../../../services/orderService";
import { weatherService } from "../../../services/weatherService";
import { resolveAdvanceSafetyState, type ResolvedAdvanceSafety } from "../../../utils/weatherSafety";
import { useCartStore } from "../../../store/useCartStore";
import { useLanguageStore } from "../../../store/useLanguageStore";
import type { OrderPaymentStatusResponse, PaymentProviderType } from "../../../types/order";
import {
  executeContinuePayment,
  getContinuePaymentActionState,
  getContinuePaymentClosedMessage,
  type MissingWaiverSubOrder,
} from "./continuePaymentModel";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveDeadlineMs(status?: OrderPaymentStatusResponse): number | null {
  if (status?.danaseaDeadlineAt) {
    const parsed = Date.parse(status.danaseaDeadlineAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof status?.remainingSeconds === "number" && Number.isFinite(status.remainingSeconds)) {
    return Date.now() + Math.max(0, status.remainingSeconds) * 1000;
  }
  return null;
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`; // taste-skill-ignore
}

interface SlotWeatherEntry {
  slotId: string;
  serviceName: string;
}

export interface ContinuePaymentWaiverPanelProps {
  pendingWaivers: MissingWaiverSubOrder[];
  waiverChecked: boolean;
  isEn: boolean;
  onToggle: (checked: boolean) => void;
}

/** Displays inline safety waivers returned when a 409 WAIVER_ACCEPTANCE_REQUIRED response occurs. */
export function ContinuePaymentWaiverPanel({
  pendingWaivers,
  waiverChecked,
  isEn,
  onToggle,
}: ContinuePaymentWaiverPanelProps) {
  if (pendingWaivers.length === 0) return null;

  return (
    <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
      <p className="font-semibold text-slate-900">
        {isEn ? "Marine Safety Waiver" : "Cam kết an toàn trải nghiệm biển"}
      </p>
      <div className="max-h-36 overflow-y-auto space-y-2 pr-1">
        {pendingWaivers.map((mw) => (
          <div key={mw.subOrderId}>
            {mw.serviceName && <p className="font-semibold text-slate-800">{mw.serviceName}</p>}
            <p className="whitespace-pre-line leading-relaxed text-slate-600">
              {mw.waiverContent?.trim() ||
                (isEn
                  ? "I confirm that I meet the health and safety requirements and agree to follow instructor and life-saving equipment rules."
                  : "Tôi cam kết đủ điều kiện sức khỏe, mặc áo phao cứu sinh và tuân thủ hướng dẫn an toàn của đơn vị vận hành.")}
            </p>
          </div>
        ))}
      </div>
      <label className="flex items-start gap-2 pt-1 cursor-pointer select-none text-slate-800 font-medium">
        <input
          type="checkbox"
          checked={waiverChecked}
          onChange={(e) => onToggle(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-700 cursor-pointer shrink-0"
        />
        <span>
          {isEn ? (
            <>
              I have read and agree to the{' '}
              <a
                href="/policy/waiver"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-sky-700 underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
              >
                marine safety waiver
              </a>{' '}
              above.
            </>
          ) : (
            <>
              Tôi đã đọc và đồng ý với{' '}
              <a
                href="/policy/waiver"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-sky-700 underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
              >
                cam kết an toàn biển
              </a>{' '}
              ở trên.
            </>
          )}
        </span>
      </label>
    </div>
  );
}

export function ContinuePaymentDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const [status, setStatus] = useState<OrderPaymentStatusResponse>();
  const [providers, setProviders] = useState<PaymentProviderType[]>([]);
  const [provider, setProvider] = useState<PaymentProviderType>();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reload, setReload] = useState(0);
  const [pendingWaivers, setPendingWaivers] = useState<MissingWaiverSubOrder[]>([]);
  const [waiverChecked, setWaiverChecked] = useState(false);
  const [slotEntries, setSlotEntries] = useState<SlotWeatherEntry[]>([]);
  const [weatherBySlot, setWeatherBySlot] = useState<Record<string, ResolvedAdvanceSafety>>({});
  const [checkingWeather, setCheckingWeather] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [deadlineMs, setDeadlineMs] = useState<number | null>(null);
  const switching = Boolean(status?.activeProvider && provider && status.activeProvider !== provider);

  const evaluateOrderWeather = useCallback(
    async (entries: SlotWeatherEntry[]): Promise<Record<string, ResolvedAdvanceSafety>> => {
      if (entries.length === 0) return {};
      const settled = await Promise.allSettled(
        entries.map((entry) => weatherService.checkAdvanceSafety({ slotId: entry.slotId }))
      );
      const next: Record<string, ResolvedAdvanceSafety> = {};
      entries.forEach((entry, idx) => {
        const result = settled[idx];
        if (result.status === "fulfilled") {
          next[entry.slotId] = resolveAdvanceSafetyState(result.value);
        } else {
          next[entry.slotId] = {
            level: "UNKNOWN",
            isBlocked: false,
            reason: isEn
              ? "Insufficient weather safety data for this slot."
              : "Chưa đủ dữ liệu an toàn thời tiết cho suất này.",
          };
        }
      });
      return next;
    },
    [isEn]
  );

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      paymentService.getOrderPaymentStatus(orderId, controller.signal),
      paymentService.getAvailableProviders(controller.signal),
      orderService.getOrderDetail(orderId).catch(() => null),
    ]).then(([current, available, orderDetail]) => {
      if (controller.signal.aborted) return;
      setStatus(current);
      setDeadlineMs(resolveDeadlineMs(current));
      setNow(Date.now());
      setProviders(available);
      setProvider(current.activeProvider
        ? available.find((candidate) => candidate === current.activeProvider)
        : available[0]);

      const subOrders = orderDetail?.items || orderDetail?.subOrders || [];
      const seen = new Set<string>();
      const entries: SlotWeatherEntry[] = [];
      for (const sub of subOrders) {
        const slotId = sub.slotId || sub.departure?.slotId;
        if (!slotId || !UUID_REGEX.test(slotId) || seen.has(slotId)) continue;
        seen.add(slotId);
        entries.push({
          slotId,
          serviceName: sub.serviceName || (isEn ? "Selected experience" : "Trải nghiệm đã chọn"),
        });
      }
      setSlotEntries(entries);
      if (entries.length > 0) {
        setCheckingWeather(true);
        void evaluateOrderWeather(entries)
          .then((res) => {
            if (!controller.signal.aborted) setWeatherBySlot(res);
          })
          .finally(() => {
            if (!controller.signal.aborted) setCheckingWeather(false);
          });
      } else {
        setWeatherBySlot({});
        setCheckingWeather(false);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError(isEn ? "Unable to load payment status. Please try again." : "Không thể tải trạng thái thanh toán. Vui lòng thử lại.");
    });
    return () => controller.abort();
  }, [orderId, reload, isEn, evaluateOrderWeather]);

  const redSlots = useMemo(
    () => slotEntries.filter((entry) => weatherBySlot[entry.slotId]?.level === "RED"),
    [slotEntries, weatherBySlot]
  );
  const yellowSlots = useMemo(
    () => slotEntries.filter((entry) => weatherBySlot[entry.slotId]?.level === "YELLOW"),
    [slotEntries, weatherBySlot]
  );
  const unknownSlots = useMemo(
    () => slotEntries.filter((entry) => weatherBySlot[entry.slotId]?.level === "UNKNOWN"),
    [slotEntries, weatherBySlot]
  );
  const weatherBlocked = redSlots.length > 0;

  const pay = async () => {
    if (!provider || submitting) return;
    if (pendingWaivers.length === 0 || waiverChecked) {
      setSubmitting(true);
      setError("");
    }
    const result = await executeContinuePayment(
      {
        orderId,
        provider,
        initialActiveProvider: status?.activeProvider,
        pendingWaivers,
        waiverChecked,
        isEn,
      },
      {
        acceptSubOrderWaiver: (subOrderId, request) =>
          orderService.acceptSubOrderWaiver(subOrderId, request),
        getOrderPaymentStatus: (id) => paymentService.getOrderPaymentStatus(id),
        continuePayment: (id, request, currentStatus) =>
          paymentService.continuePayment(id, request, currentStatus),
        checkWeatherBeforePayment: async () => {
          if (slotEntries.length === 0) return { blocked: false };
          const fresh = await evaluateOrderWeather(slotEntries);
          setWeatherBySlot(fresh);
          const blockedEntry = slotEntries.find((entry) => fresh[entry.slotId]?.isBlocked);
          if (blockedEntry) {
            const reason = fresh[blockedEntry.slotId]?.reason;
            return {
              blocked: true,
              message: reason
                ? `${blockedEntry.serviceName}: ${reason}`
                : isEn
                  ? `${blockedEntry.serviceName}: Payment blocked due to unsafe marine weather.`
                  : `${blockedEntry.serviceName}: Tạm khóa thanh toán do điều kiện thời tiết biển không an toàn.`,
            };
          }
          return { blocked: false };
        },
        clearCart: () => useCartStore.getState().clearCart(),
        redirectToUrl: (url) => window.location.assign(url),
      }
    );

    if (result.status === "validation-error") {
      setError(result.message);
      return;
    }
    if (result.currentStatus) {
      setStatus(result.currentStatus);
      setDeadlineMs(resolveDeadlineMs(result.currentStatus));
      setNow(Date.now());
    }
    if (result.waiversAccepted) {
      setPendingWaivers([]);
      setWaiverChecked(false);
    }
    if (result.status === "redirected") {
      return;
    }
    if (result.status === "waiver-required") {
      setPendingWaivers(result.waivers);
      setWaiverChecked(false);
    }
    setError(result.message);
    setSubmitting(false);
  };

  useEffect(() => {
    if (deadlineMs === null || status?.isExpired) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs, status?.isExpired]);

  const remainingSeconds =
    deadlineMs !== null ? Math.max(0, Math.ceil((deadlineMs - now) / 1000)) : null;
  const effectiveStatus =
    status && !status.isExpired && remainingSeconds === 0
      ? { ...status, isExpired: true }
      : status;

  const closedMessage = getContinuePaymentClosedMessage(effectiveStatus, isEn);
  const actionState = getContinuePaymentActionState({
    provider,
    submitting,
    pendingWaiversCount: pendingWaivers.length,
    waiverChecked,
    switching,
    isEn,
    weatherChecking: checkingWeather,
    weatherBlocked,
  });

  return (
    <dialog
      ref={dialog}
      aria-labelledby="continue-payment-title"
      onCancel={(event) => { event.preventDefault(); if (!submitting) onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-lg backdrop:bg-slate-950/50"
    >
      <h2 id="continue-payment-title" className="text-lg font-bold">{isEn ? "Order Payment" : "Thanh toán đơn hàng"}</h2>
      {!closedMessage && status && remainingSeconds !== null && (
        <div
          className={`mt-2 flex items-center gap-1.5 text-xs ${
            remainingSeconds <= 60 ? "text-rose-600" : "text-slate-700"
          }`}
        >
          <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{isEn ? "Payment window remaining:" : "Thời gian thanh toán còn lại:"}</span>
          <span className="font-bold tabular-nums">{formatCountdown(remainingSeconds)}</span>
        </div>
      )}
      {closedMessage ? <p className="mt-3 text-sm">{closedMessage}</p> : status ? (
        <fieldset disabled={submitting} className="mt-4 space-y-2">
          <legend className="mb-2 text-sm font-semibold">{isEn ? "Payment Method" : "Phương thức thanh toán"}</legend>
          {providers.map((option) => (
            <label
              key={option}
              className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-sm cursor-pointer transition-colors ${
                provider === option
                  ? "border-slate-900 bg-slate-50/80"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <input
                  type="radio"
                  name="order-payment-provider"
                  className="w-4 h-4 accent-slate-900 shrink-0"
                  checked={provider === option}
                  onChange={() => setProvider(option)}
                />
                <span className="font-medium text-slate-900 truncate">{paymentProviderNames[option]}</span>
              </span>
              <PaymentProviderLogo provider={option} size="sm" />
            </label>
          ))}
          {providers.length === 0 && <p className="text-sm">{isEn ? "No payment methods available." : "Hiện chưa có phương thức thanh toán khả dụng."}</p>}
          {status.activeProvider && !providers.includes(status.activeProvider) && (
            <p className="text-sm">{isEn ? "The previous payment gateway is unavailable. Switching gateways requires cancellation confirmation." : "Cổng đang giữ giao dịch không khả dụng. Việc đổi cổng cần xác nhận giao dịch cũ đã hủy."}</p>
          )}
          {switching && <p className="text-sm">{isEn ? "The system will open the new gateway once previous session is released." : "Hệ thống chỉ mở cổng mới sau khi xác nhận giao dịch cũ đã hủy."}</p>}
        </fieldset>
      ) : !error ? <p role="status" className="mt-3 text-sm">{isEn ? "Loading payment status…" : "Đang tải trạng thái thanh toán…"}</p> : null}
      {!closedMessage && (redSlots.length > 0 || yellowSlots.length > 0 || unknownSlots.length > 0) && (
        <div className="mt-4 space-y-2 text-xs">
          {redSlots.length > 0 && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-rose-900">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{isEn ? "Payment blocked due to rough sea" : "Không thể thanh toán do biển động"}</span>
              </div>
              {redSlots.map((entry) => (
                <p key={entry.slotId} className="leading-relaxed">
                  <strong>{entry.serviceName}:</strong>{" "}
                  {weatherBySlot[entry.slotId]?.reason ||
                    (isEn
                      ? "Unsafe marine weather reported by forecast."
                      : "Điều kiện thời tiết biển không đảm bảo an toàn.")}
                </p>
              ))}
            </div>
          )}
          {yellowSlots.length > 0 && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                <span>{isEn ? "Weather caution" : "Cảnh báo thời tiết"}</span>
              </div>
              {yellowSlots.map((entry) => (
                <p key={entry.slotId} className="leading-relaxed">
                  <strong>{entry.serviceName}:</strong>{" "}
                  {weatherBySlot[entry.slotId]?.reason ||
                    (isEn
                      ? "Forecast indicates moderate sea conditions; payment remains available."
                      : "Dự báo biển có dấu hiệu thay đổi; bạn vẫn có thể tiếp tục thanh toán.")}
                </p>
              ))}
            </div>
          )}
          {unknownSlots.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 space-y-0.5">
              <p className="font-semibold">
                {isEn
                  ? "Insufficient weather safety data for selected slot(s)"
                  : "Chưa đủ dữ liệu an toàn thời tiết cho suất đã chọn"}
              </p>
              {unknownSlots.map((entry) => {
                const note = weatherBySlot[entry.slotId]?.reason;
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
      {!closedMessage && (
        <ContinuePaymentWaiverPanel
          pendingWaivers={pendingWaivers}
          waiverChecked={waiverChecked}
          isEn={isEn}
          onToggle={setWaiverChecked}
        />
      )}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={submitting} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold cursor-pointer">
          {isEn ? "Close" : "Đóng"}
        </button>
        {!status && error && (
          <button type="button" onClick={() => { setError(""); setReload((value) => value + 1); }}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold cursor-pointer">
            {isEn ? "Retry" : "Tải lại"}
          </button>
        )}
        {status && !closedMessage && (
          <button
            type="button"
            onClick={() => void pay()}
            disabled={actionState.disabled}
            className="rounded-xl bg-sky-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {actionState.label}
          </button>
        )}
      </div>
    </dialog>
  );
}
