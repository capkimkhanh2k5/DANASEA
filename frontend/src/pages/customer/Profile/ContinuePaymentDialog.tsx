import { useEffect, useRef, useState } from "react";
import { paymentProviderNames, paymentService } from "../../../services/paymentService";
import { orderService } from "../../../services/orderService";
import { useCartStore } from "../../../store/useCartStore";
import { useLanguageStore } from "../../../store/useLanguageStore";
import type { OrderPaymentStatusResponse, PaymentProviderType } from "../../../types/order";
import {
  executeContinuePayment,
  getContinuePaymentActionState,
  getContinuePaymentClosedMessage,
  type MissingWaiverSubOrder,
} from "./continuePaymentModel";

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
          {isEn
            ? "I have read and agree to the marine safety waiver above."
            : "Tôi đã đọc và đồng ý với cam kết an toàn biển ở trên."}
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
  const switching = Boolean(status?.activeProvider && provider && status.activeProvider !== provider);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      paymentService.getOrderPaymentStatus(orderId, controller.signal),
      paymentService.getAvailableProviders(controller.signal),
    ]).then(([current, available]) => {
      if (controller.signal.aborted) return;
      setStatus(current);
      setProviders(available);
      setProvider(current.activeProvider
        ? available.find((candidate) => candidate === current.activeProvider)
        : available[0]);
    }).catch(() => {
      if (!controller.signal.aborted) setError(isEn ? "Unable to load payment status. Please try again." : "Không thể tải trạng thái thanh toán. Vui lòng thử lại.");
    });
    return () => controller.abort();
  }, [orderId, reload, isEn]);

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

  const closedMessage = getContinuePaymentClosedMessage(status, isEn);
  const actionState = getContinuePaymentActionState({
    provider,
    submitting,
    pendingWaiversCount: pendingWaivers.length,
    waiverChecked,
    switching,
    isEn,
  });

  return (
    <dialog
      ref={dialog}
      aria-labelledby="continue-payment-title"
      onCancel={(event) => { event.preventDefault(); if (!submitting) onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-lg backdrop:bg-slate-950/50"
    >
      <h2 id="continue-payment-title" className="text-lg font-bold">{isEn ? "Order Payment" : "Thanh toán đơn hàng"}</h2>
      {closedMessage ? <p className="mt-3 text-sm">{closedMessage}</p> : status ? (
        <fieldset disabled={submitting} className="mt-4 space-y-2">
          <legend className="mb-2 text-sm font-semibold">{isEn ? "Payment Method" : "Phương thức thanh toán"}</legend>
          {providers.map((option) => (
            <label key={option} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm cursor-pointer">
              <input type="radio" name="order-payment-provider" checked={provider === option} onChange={() => setProvider(option)} />
              {paymentProviderNames[option]}
            </label>
          ))}
          {providers.length === 0 && <p className="text-sm">{isEn ? "No payment methods available." : "Hiện chưa có phương thức thanh toán khả dụng."}</p>}
          {status.activeProvider && !providers.includes(status.activeProvider) && (
            <p className="text-sm">{isEn ? "The previous payment gateway is unavailable. Switching gateways requires cancellation confirmation." : "Cổng đang giữ giao dịch không khả dụng. Việc đổi cổng cần xác nhận giao dịch cũ đã hủy."}</p>
          )}
          {switching && <p className="text-sm">{isEn ? "The system will open the new gateway once previous session is released." : "Hệ thống chỉ mở cổng mới sau khi xác nhận giao dịch cũ đã hủy."}</p>}
        </fieldset>
      ) : !error ? <p role="status" className="mt-3 text-sm">{isEn ? "Loading payment status…" : "Đang tải trạng thái thanh toán…"}</p> : null}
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
