import { formatVnd } from "../../../utils/formatVnd";
import { MoneyAmount } from "../../../components/common/MoneyAmount";
import React, { useState, useEffect, useCallback, useRef } from "react";
import { 
  vendorPayoutService, 
  type EligibleSettlementPayout, 
  type PayoutRequestItem,
  type PayoutRequestDetailResponse,
} from "../../../services/vendorPayoutService";
import { vendorProfileService } from "../../../services/vendorProfileService";
import { 
  Building2, 
  Eye, 
  EyeOff, 
  Copy, 
  Send, 
  FileText, 
  CheckCircle2,
  AlertCircle,
  Loader2
} from "lucide-react";
import { 
  AtlasPageHeader, 
  AtlasFinancialGrid,
  AtlasMetricCard, 
  AtlasBadge, 
  AtlasButton 
} from "../../../components/vendor/atlas/AtlasDesignSystem";
import { formatDisplayCode } from "../../../utils/displayCode";

export function Payouts() {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<"success" | "error">("success");

  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg: string, type: "success" | "error" = "success") => {
    setToastMessage(msg);
    setToastType(type);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 4000);
  };

  // Available Balance & Cycles for withdrawal
  const [availableBalance, setAvailableBalance] = useState(0);
  const [selectedCycle, setSelectedCycle] = useState("");
  const [eligibleCycles, setEligibleCycles] = useState<EligibleSettlementPayout[]>([]);
  const [payoutAmount, setPayoutAmount] = useState<string>("0");
  const [payoutNote, setPayoutNote] = useState("");
  const [showAccount, setShowAccount] = useState(false);
  const [bankInfo, setBankInfo] = useState<{ bankName?: string; accountNumber?: string; accountHolder?: string }>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Payout History State
  const [history, setHistory] = useState<PayoutRequestItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<PayoutRequestDetailResponse | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [eligibleRes, historyRes, profileRes] = await Promise.allSettled([
        vendorPayoutService.getEligibleSettlements(),
        vendorPayoutService.getPayoutRequests('ALL', 0, 50),
        vendorProfileService.getProfile(),
      ]);

      if (eligibleRes.status === "rejected" && historyRes.status === "rejected") {
        setLoadError("Không thể tải dữ liệu rút tiền từ máy chủ. Vui lòng thử lại.");
      }

      // 1. Eligible Settlements
      if (eligibleRes.status === "fulfilled" && eligibleRes.value.length > 0) {
        const cycles = eligibleRes.value;
        const firstBal = Number(cycles[0].remainingEligibleBalance) || 0;
        setEligibleCycles(cycles);
        setSelectedCycle(cycles[0].settlementId);
        const total = cycles.reduce((acc, c) => acc + (Number(c.remainingEligibleBalance) || 0), 0);
        setAvailableBalance(total);
        setPayoutAmount(firstBal > 0 ? firstBal.toString() : "0");
      } else {
        setEligibleCycles([]);
        setAvailableBalance(0);
        setPayoutAmount("0");
      }

      // 2. Payout History
      if (historyRes.status === "fulfilled") {
        setHistory(historyRes.value.content || []);
      }

      // 3. Vendor Bank Info
      if (profileRes.status === "fulfilled" && profileRes.value) {
        const p = profileRes.value;
        setBankInfo({
          bankName: p.bankName || "Chưa cập nhật",
          accountNumber: p.bankAccountNumber || "",
          accountHolder: p.bankAccountHolder || p.businessName || "",
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Validation
  const parsedAmount = Number(payoutAmount);
  const numericAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.floor(parsedAmount) : 0;
  const currentSelectedCycle = eligibleCycles.find((c) => c.settlementId === selectedCycle);
  const maxCycleBalance = currentSelectedCycle ? Number(currentSelectedCycle.remainingEligibleBalance) || 0 : availableBalance;
  const isAmountOver = numericAmount > maxCycleBalance;

  // Handle Fill Max
  const handleFillMax = () => {
    if (maxCycleBalance > 0) {
      setPayoutAmount(maxCycleBalance.toString());
    } else {
      setPayoutAmount(availableBalance.toString());
    }
  };

  // Submit Payout Request
  const handleSubmitPayout = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!bankInfo.accountNumber?.trim()) {
      showToast("Vui lòng cập nhật số tài khoản ngân hàng trong Hồ sơ trước khi rút tiền.", "error");
      return;
    }

    if (!selectedCycle) {
      showToast("Vui lòng chọn kỳ đối soát có số dư khả dụng!", "error");
      return;
    }

    if (numericAmount < 1000) {
      showToast("Số tiền rút tối thiểu là 1.000 VND!", "error");
      return;
    }

    if (numericAmount > maxCycleBalance) {
      showToast(`Số tiền rút không được vượt quá số dư kỳ này (${formatVnd(maxCycleBalance)})!`, "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await vendorPayoutService.createPayoutRequest({
        settlementId: selectedCycle,
        amount: numericAmount,
        note: payoutNote.trim() || undefined,
      });

      showToast(`Tạo lệnh rút ${formatVnd(numericAmount)} thành công (Mã #${formatDisplayCode((created as { payoutCode?: string }).payoutCode || created.id, 'PAYV')}).`);
      setPayoutNote("");
      await loadData();
    } catch (err: unknown) {
      const errorMsg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || "Không thể gửi yêu cầu rút tiền. Vui lòng thử lại sau.";
      showToast(errorMsg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyBankInfo = () => {
    if (bankInfo.accountNumber) {
      navigator.clipboard?.writeText(bankInfo.accountNumber);
      showToast("Đã sao chép số tài khoản vào bộ nhớ tạm!");
    } else {
      showToast("Chưa có số tài khoản để sao chép!", "error");
    }
  };

  const pendingAmount = history
    .filter((h) => h.status === "REQUESTED")
    .reduce((sum, h) => sum + Number(h.amount), 0);

  const approvedAmount = history
    .filter((h) => h.status === "APPROVED")
    .reduce((sum, h) => sum + Number(h.amount), 0);

  const paidAmount = history
    .filter((h) => h.status === "PAID")
    .reduce((sum, h) => sum + Number(h.amount), 0);

  return (
    <div className="w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      {/* 1. Header Toolbar (Atlas Page Header) */}
      <AtlasPageHeader
        title="Quyết toán & Rút tiền"
      />

      {/* 2. 3-Card Financial Metric Strip (Atlas Standard) */}
      <AtlasFinancialGrid columns={3}>
        <AtlasMetricCard
          label="Khả dụng rút ngay"
          value={<MoneyAmount amount={availableBalance} fit />}
          accent="emerald"
        />

        <AtlasMetricCard
          label="Chờ duyệt & Đang chi trả"
          value={<MoneyAmount amount={pendingAmount + approvedAmount} fit />}
          accent="amber"
        />

        <AtlasMetricCard
          label="Đã rút thành công"
          value={<MoneyAmount amount={paidAmount} fit />}
        />
      </AtlasFinancialGrid>

      {/* 3. Core Layout: Form (Left 7 Cols), History Ledger (Right 5 Cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Form Area */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs space-y-4">
            {/* Linked Bank Card */}
            <div className="space-y-2">
              <span className="text-xs text-slate-600 font-semibold block">
                Tài khoản ngân hàng thụ hưởng
              </span>
              <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200/80 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center text-slate-900 border border-slate-200 shadow-xs">
                    <Building2 className="w-5 h-5 text-slate-700" />
                  </div>
                  <div>
                    <span className="text-sm font-bold text-slate-900 block">
                      {bankInfo.bankName || "Tài khoản ngân hàng"}
                    </span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono text-slate-800 font-bold tracking-wider text-xs">
                        {bankInfo.accountNumber
                          ? showAccount
                            ? bankInfo.accountNumber
                            : `•••• •••• •••• ${bankInfo.accountNumber.slice(-4)}`
                          : "Chưa cấu hình tài khoản"}
                      </span>
                      {bankInfo.accountNumber && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setShowAccount(!showAccount)}
                            className="text-slate-500 hover:text-slate-700 cursor-pointer w-8 h-8 inline-flex items-center justify-center rounded-lg hover:bg-slate-200/60"
                            type="button"
                            aria-label={showAccount ? "Ẩn số tài khoản" : "Hiện số tài khoản"}
                          >
                            {showAccount ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={copyBankInfo}
                            className="text-slate-500 hover:text-slate-700 cursor-pointer w-8 h-8 inline-flex items-center justify-center rounded-lg hover:bg-slate-200/60"
                            type="button"
                            aria-label="Sao chép số tài khoản"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 font-medium mt-0.5">
                      {bankInfo.accountHolder || "Chưa cập nhật tên chủ tài khoản"}
                    </div>
                  </div>
                </div>
                <AtlasBadge
                  label={bankInfo.accountNumber?.trim() ? "Chính thức" : "Chưa cấu hình"}
                  variant={bankInfo.accountNumber?.trim() ? "success" : "neutral"}
                />
              </div>
            </div>

            {/* Form Input */}
            <form onSubmit={handleSubmitPayout} className="space-y-4">
              {/* Settlement select */}
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Chọn kỳ đối soát liên kết *
                </label>
                <select
                  value={selectedCycle}
                  onChange={(e) => {
                    setSelectedCycle(e.target.value);
                    const sel = eligibleCycles.find((c) => c.settlementId === e.target.value);
                    if (sel) {
                      setPayoutAmount(Number(sel.remainingEligibleBalance || 0).toString());
                    }
                  }}
                  disabled={eligibleCycles.length === 0}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-slate-800 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100"
                >
                  {eligibleCycles.length === 0 ? (
                    <option value="">Chưa có kỳ đối soát khả dụng (cần được chốt FINALIZED)</option>
                  ) : (
                    eligibleCycles.map((c) => (
                      <option key={c.settlementId} value={c.settlementId}>
                        #SET-{c.periodStart.replace(/-/g, "").substring(0, 6)} ({c.periodStart} – {c.periodEnd}) — Khả dụng: {formatVnd(Number(c.remainingEligibleBalance))}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Amount input */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    Số tiền yêu cầu rút (VND) *
                  </label>
                  <button
                    type="button"
                    onClick={handleFillMax}
                    className="text-xs font-bold text-primary hover:underline cursor-pointer"
                  >
                    Rút toàn bộ số dư kỳ này
                  </button>
                </div>

                <div className="relative">
                  <input
                    type="number"
                    required
                    min={1000}
                    max={maxCycleBalance}
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(e.target.value)}
                    className={`w-full h-11 pl-3.5 pr-10 rounded-xl bg-white border font-mono font-bold text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 ${
                      isAmountOver ? "border-rose-500 text-rose-600" : "border-slate-200"
                    }`}
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400 text-sm">
                    đ
                  </span>
                </div>

                {isAmountOver && (
                  <p className="text-rose-600 text-xs mt-1.5 font-medium">
                    Số tiền yêu cầu không được vượt quá số dư khả dụng kỳ này ({formatVnd(maxCycleBalance)}).
                  </p>
                )}
              </div>

              {/* Note */}
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Ghi chú gửi Bộ phận Tài vụ Cảng vụ
                </label>
                <textarea
                  rows={2}
                  value={payoutNote}
                  onChange={(e) => setPayoutNote(e.target.value)}
                  placeholder="Ghi chú thêm nếu có (ví dụ: chuyển khoản gấp)..."
                  className="w-full p-3 rounded-xl bg-white border border-slate-200 text-slate-800 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="pt-2">
                <AtlasButton
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={isSubmitting || isAmountOver || maxCycleBalance <= 0 || !selectedCycle || !bankInfo.accountNumber?.trim()}
                  className="w-full"
                  icon={isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                >
                  {isSubmitting ? "Đang xử lý..." : `Gửi yêu cầu rút tiền (${formatVnd(numericAmount)})`}
                </AtlasButton>
              </div>
            </form>
          </div>
        </div>

        {/* Right History Area: Financial Ledger Table */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Lịch sử yêu cầu rút tiền
              </h3>
            </div>
            <span className="text-xs text-slate-500 font-mono">{history.length} giao dịch</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-[#f8f9fa] border-b border-slate-200/80 text-slate-600 font-semibold text-xs">
                  <th className="py-3 px-4">Mã &amp; kỳ</th>
                  <th className="py-3 px-3 text-center">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Số tiền rút</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <tr key={`sk-payout-${idx}`}>
                      <td className="py-3.5 px-4">
                        <div className="h-4 w-24 bg-slate-200/80 rounded" />
                        <div className="h-3 w-20 bg-slate-100 rounded mt-1.5" />
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        <div className="h-6 w-20 bg-slate-200/80 rounded-full mx-auto" />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="h-4 w-24 bg-slate-200/80 rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                ) : loadError ? (
                  <tr>
                    <td colSpan={3} className="py-10 px-4 text-center text-sm space-y-2">
                      <p className="text-rose-600 font-medium">{loadError}</p>
                      <AtlasButton variant="outline" size="sm" onClick={() => void loadData()}>
                        Thử lại
                      </AtlasButton>
                    </td>
                  </tr>
                ) : history.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-12 text-center text-slate-400 text-sm">
                      Chưa có lệnh yêu cầu rút tiền nào.
                    </td>
                  </tr>
                ) : (
                  history.map((item) => {
                    const displayCode = formatDisplayCode(item.payoutCode || item.id, 'PAYV');
                    const createdDate = item.createdAt ? item.createdAt.slice(0, 10) : "—";
                    return (
                      <tr
                        key={item.id}
                        onClick={async () => {
                          setLoadingDetailId(item.id);
                          try {
                            const detail = await vendorPayoutService.getPayoutRequestDetail(item.id);
                            setSelectedDetail(detail);
                          } catch {
                            showToast("Không thể tải chi tiết lệnh rút tiền.", "error");
                          } finally {
                            setLoadingDetailId(null);
                          }
                        }}
                        className={`hover:bg-slate-50/70 transition-colors cursor-pointer ${loadingDetailId === item.id ? "opacity-60" : ""}`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-bold text-slate-900 text-sm">#{displayCode}</div>
                          <div className="text-xs text-slate-500 font-mono mt-0.5">{createdDate}</div>
                          {item.bankReference && (
                            <div className="text-[11px] text-emerald-600 font-mono font-semibold mt-0.5">
                              Ref: {item.bankReference}
                            </div>
                          )}
                          {item.rejectionReason && (
                            <div className="text-[11px] text-rose-600 mt-0.5">
                              Lý do: {item.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {item.status === "PAID" ? (
                            <AtlasBadge label="Đã chi trả" variant="success" />
                          ) : item.status === "APPROVED" ? (
                            <AtlasBadge label="Đã duyệt" variant="info" />
                          ) : item.status === "REJECTED" ? (
                            <AtlasBadge label="Từ chối" variant="danger" />
                          ) : (
                            <AtlasBadge label="Chờ duyệt" variant="warning" />
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {Number(item.amount).toLocaleString("vi-VN")}
                          </span>
                          <span className="text-xs text-slate-400 ml-1">đ</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Payout Request Detail Modal */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Chi tiết rút tiền #{formatDisplayCode(selectedDetail.payoutCode || selectedDetail.id, 'PAYV')}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="text-slate-500 hover:text-slate-900 text-sm font-semibold cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Số tiền rút:</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">{formatVnd(Number(selectedDetail.amount))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Trạng thái:</span>
                <span className="font-semibold text-slate-900">
                  {selectedDetail.status === 'PAID'
                    ? 'Đã chi trả'
                    : selectedDetail.status === 'APPROVED'
                    ? 'Đã duyệt'
                    : selectedDetail.status === 'REJECTED'
                    ? 'Từ chối'
                    : 'Chờ duyệt'}
                </span>
              </div>
              {selectedDetail.processedAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Thời gian xử lý:</span>
                  <span className="font-mono text-slate-800">{new Date(selectedDetail.processedAt).toLocaleString('vi-VN')}</span>
                </div>
              )}
              {(selectedDetail.vendorNote || selectedDetail.note) && (
                <div className="pt-2 border-t border-slate-100 text-slate-700">
                  <span className="text-slate-500 block mb-0.5">Ghi chú đối tác:</span>
                  <span>{selectedDetail.vendorNote || selectedDetail.note}</span>
                </div>
              )}
              {selectedDetail.adminNote && (
                <div className="pt-2 border-t border-slate-100 text-slate-700">
                  <span className="text-slate-500 block mb-0.5">Ghi chú quản trị:</span>
                  <span>{selectedDetail.adminNote}</span>
                </div>
              )}
              {selectedDetail.bankName && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Ngân hàng:</span>
                  <span className="text-slate-800">{selectedDetail.bankName}</span>
                </div>
              )}
              {selectedDetail.bankAccountNumber && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Số tài khoản:</span>
                  <span className="font-mono text-slate-800">{selectedDetail.bankAccountNumber}</span>
                </div>
              )}
              {selectedDetail.periodStart && selectedDetail.periodEnd && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Kỳ đối soát:</span>
                  <span className="font-mono text-slate-800">{selectedDetail.periodStart} – {selectedDetail.periodEnd}</span>
                </div>
              )}
              {selectedDetail.bankReference && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Mã tham chiếu NH:</span>
                  <span className="font-mono text-emerald-700 font-semibold">{selectedDetail.bankReference}</span>
                </div>
              )}
              {selectedDetail.rejectionReason && (
                <div className="pt-2 border-t border-slate-100 text-rose-600">
                  Lý do từ chối: {selectedDetail.rejectionReason}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Alert */}
      {toastMessage && (
        <div className={`fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-sm border ${
          toastType === "error" 
            ? "bg-rose-950 text-rose-100 border-rose-800" 
            : "bg-slate-900 text-white border-slate-700"
        }`}>
          {toastType === "error" ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
