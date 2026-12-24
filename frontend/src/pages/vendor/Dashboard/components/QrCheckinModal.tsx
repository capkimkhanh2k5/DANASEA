import type { FormEvent } from "react";
import { AlertCircle, CheckCircle2, FastForward, Loader2, QrCode, X } from "lucide-react";
import { formatDisplayCode } from "../../../../utils/displayCode";
import type { CheckinModalResult } from "./dashboardTypes";

interface QrCheckinModalProps {
  open: boolean;
  qrInput: string;
  onChangeQrInput: (next: string) => void;
  isCheckingIn: boolean;
  isDispatchingEarly: boolean;
  checkinResult: CheckinModalResult | null;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  onConfirmEarlyDispatch: (subOrderId: string, targetSlotId: string) => void;
}

export function QrCheckinModal({
  open,
  qrInput,
  onChangeQrInput,
  isCheckingIn,
  isDispatchingEarly,
  checkinResult,
  onClose,
  onSubmit,
  onConfirmEarlyDispatch,
}: QrCheckinModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-qr-checkin-title"
        className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center">
              <QrCode className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 id="vendor-qr-checkin-title" className="text-base font-bold text-slate-900">
              Soát vé điện tử tại bến
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại soát vé"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="vendor-qr-input" className="text-xs font-semibold text-slate-700 block">
              Mã vé QR hoặc Chuỗi Token
            </label>
            <input
              id="vendor-qr-input"
              type="text"
              value={qrInput}
              onChange={(e) => onChangeQrInput(e.target.value)}
              placeholder="Quét mã QR hoặc dán chuỗi token vé..."
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7]"
            />
          </div>

          {checkinResult && (
            <div className="space-y-2">
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                  checkinResult.success
                    ? "bg-emerald-50/80 border-emerald-200 text-emerald-900"
                    : "bg-rose-50/80 border-rose-200 text-rose-900"
                }`}
              >
                {checkinResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="space-y-1">
                  <p className="font-semibold">{checkinResult.message}</p>
                  {checkinResult.details?.subOrderId && (
                    <p className="font-mono text-[11px] text-emerald-700">
                      Mã đơn: #{formatDisplayCode(checkinResult.details.subOrderId, "SUB")}
                    </p>
                  )}
                </div>
              </div>

              {checkinResult.details?.earlyDispatchSuggestion?.available && (
                <div className="p-3 bg-amber-50/70 border border-amber-200/90 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 text-amber-800 font-bold">
                    <FastForward className="w-4 h-4 text-amber-600" aria-hidden="true" />
                    <span>Gợi ý điều phối xuất bến sớm (FIFO)</span>
                  </div>
                  <p className="text-slate-600 text-[11px] leading-relaxed">
                    Khách đến sớm trước giờ ca đặt. Ca gần nhất{" "}
                    <strong className="text-slate-900 font-mono">
                      {checkinResult.details.earlyDispatchSuggestion.startTime.slice(0, 5)} -{" "}
                      {checkinResult.details.earlyDispatchSuggestion.endTime.slice(0, 5)}
                    </strong>{" "}
                    hiện còn trống{" "}
                    <strong className="text-amber-800 font-mono">
                      {checkinResult.details.earlyDispatchSuggestion.availableCapacity} chỗ
                    </strong>
                    .
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onConfirmEarlyDispatch(
                        checkinResult.details!.subOrderId!,
                        checkinResult.details!.earlyDispatchSuggestion!.suggestedSlotId,
                      )
                    }
                    disabled={isDispatchingEarly}
                    className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {isDispatchingEarly ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      Chuyển sang ca sớm {checkinResult.details.earlyDispatchSuggestion.startTime.slice(0, 5)}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isCheckingIn || !qrInput.trim()}
              className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {isCheckingIn && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>Xác nhận soát vé</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
