import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { vendorPromotionService, type PromotionResponse } from "../../../services/vendorPromotionService";
import { vendorService } from "../../../services/vendorService";
import type { VendorServiceDto } from "../../../types/vendorService";
import { validateVendorPromotionInput } from "./vendorPromotionValidation";
import { Plus, History, Edit2, X, Tag, Search, RotateCcw, Loader2, AlertCircle, Info } from "lucide-react";
import {
  getVietnamTodayString,
  toVietnamDateString,
  toVietnamEndOfDayIso,
  toVietnamStartOfDayIso,
} from "../../../utils/vietnamTime";
import { 
  AtlasPageHeader, 
  AtlasMetricCard, 
  AtlasSegmentedTabs, 
  AtlasBadge, 
  AtlasButton,
  AtlasPagination
} from "../../../components/vendor/atlas/AtlasDesignSystem";
import { AtlasDatePicker } from "../../../components/common/AtlasDatePicker";

const optionalLimits = [
  { name: "minOrderAmount", label: "Đơn tối thiểu (đ)", min: 0, step: 1 },
  { name: "maxDiscountAmount", label: "Giảm tối đa (đ)", min: 1000, step: 1 },
  { name: "maxUsesPerUser", label: "Lượt mỗi khách", min: 1, step: 1 },
] as const;

interface PromoCode extends Pick<PromotionResponse, "minOrderAmount" | "maxDiscountAmount" | "maxUsesPerUser" | "sponsorType" | "serviceId"> {
  id: string;
  code: string;
  description: string;
  type: "PERCENTAGE" | "FIXED";
  scope: "PLATFORM" | "VENDOR";
  value: number;
  maxUses?: number;
  usedCount: number;
  validFrom: string;
  validTo: string;
  isActive: boolean;
  tag: string;
}

function toPromoCode(p: PromotionResponse): PromoCode {
  const isPlatform = p.scope === "PLATFORM";
  const hasSpecificService = Boolean(p.serviceId);
  return {
    id: p.id,
    code: p.code,
    description: isPlatform
      ? "Mã khuyến mãi toàn nền tảng"
      : hasSpecificService
      ? "Áp dụng cho dịch vụ chỉ định"
      : "Toàn bộ dịch vụ của gian hàng",
    type: p.discountType,
    scope: p.scope,
    sponsorType: p.sponsorType,
    serviceId: p.serviceId,
    value: Number(p.discountValue),
    maxUses: p.maxUses ?? undefined,
    minOrderAmount: p.minOrderAmount,
    maxDiscountAmount: p.maxDiscountAmount,
    maxUsesPerUser: p.maxUsesPerUser,
    usedCount: p.usedCount ?? 0,
    validFrom: p.validFrom ?? "",
    validTo: p.validTo ?? "",
    isActive: p.isActive,
    tag: isPlatform ? "Nền tảng" : hasSpecificService ? "Theo dịch vụ" : "Toàn bộ gian hàng",
  };
}

export function Promotions() {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [selectedVoucherHistory, setSelectedVoucherHistory] = useState<PromoCode | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 4000);
  };

  // Filter tab
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 8;
  const [filterStatus, setFilterStatus] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Vouchers List
  const [promotions, setPromotions] = useState<PromoCode[]>([]);
  const [vendorServices, setVendorServices] = useState<VendorServiceDto[]>([]);

  const fetchPromotions = useCallback(async () => {
    setLoadError(null);
    try {
      setIsLoading(true);
      const [res, svcRes] = await Promise.allSettled([
        vendorPromotionService.getPromotions(0, 50),
        vendorService.getMyServices(),
      ]);
      if (res.status === "rejected") {
        throw res.reason;
      }
      setPromotions(res.value.content.map(toPromoCode));
      if (svcRes.status === "fulfilled" && Array.isArray(svcRes.value)) {
        setVendorServices(svcRes.value);
      }
    } catch (err) {
      console.error("[Promotions] Lỗi tải mã khuyến mãi:", err);
      setLoadError("Không thể tải danh sách mã khuyến mãi. Vui lòng thử lại.");
      setPromotions([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPromotions();
  }, [fetchPromotions]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<PromoCode | null>(null);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isModalOpen && !isSaving) setIsModalOpen(false);
      else if (selectedVoucherHistory) setSelectedVoucherHistory(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen, isSaving, selectedVoucherHistory]);

  // Form Fields
  const [code, setCode] = useState("");
  const [type, setType] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [value, setValue] = useState(10);
  const [maxUses, setMaxUses] = useState<number | "">(100);
  const [validFrom, setValidFrom] = useState(() => getVietnamTodayString());
  const [validTo, setValidTo] = useState(() => getVietnamTodayString());
  const [serviceId, setServiceId] = useState("");
  const [isActive, setIsActive] = useState(true);

  // Toggle Active
  const handleToggleActive = async (id: string) => {
    const target = promotions.find((p) => p.id === id);
    if (!target) return;
    const next = !target.isActive;
    try {
      const updated = await vendorPromotionService.updatePromotionStatus(id, next);
      setPromotions((prev) =>
        prev.map((p) => (p.id === id ? { ...p, isActive: updated.isActive } : p))
      );
      showToast(`Đã ${updated.isActive ? "kích hoạt" : "tạm dừng"} mã ${target.code}!`);
    } catch (err: unknown) {
      console.error("[Promotions] Lỗi cập nhật trạng thái mã:", err);
      showToast("Lỗi: Không thể cập nhật trạng thái mã khuyến mãi từ máy chủ!");
    }
  };

  // Open Create
  const handleOpenCreate = () => {
    setEditing(null);
    setSaveError("");
    setCode("");
    setType("PERCENTAGE");
    setValue(10);
    setMaxUses(100);
    const today = getVietnamTodayString();
    setValidFrom(today);
    setValidTo(today);
    setServiceId("");
    setIsActive(true);
    setIsModalOpen(true);
  };

  // Open Edit
  const handleOpenEdit = (p: PromoCode) => {
    setEditing(p);
    setSaveError("");
    setCode(p.code);
    setType(p.type);
    setValue(p.value);
    setMaxUses(p.maxUses ?? "");
    setValidFrom(toVietnamDateString(p.validFrom));
    setValidTo(toVietnamDateString(p.validTo));
    setServiceId(p.serviceId || "");
    setIsActive(p.isActive);
    setIsModalOpen(true);
  };

  // Save Voucher
  const handleSaveVoucher = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaveError("");
    const fields = new FormData(e.currentTarget);
    const limit = (name: typeof optionalLimits[number]["name"]) => {
      const raw = fields.get(name);
      const trimmed = typeof raw === "string" ? raw.trim() : "";
      return trimmed ? Number(trimmed) : undefined;
    };
    const minOrderAmount = limit("minOrderAmount");
    const maxDiscountAmount = limit("maxDiscountAmount");
    const maxUsesPerUser = limit("maxUsesPerUser");
    const validationError = validateVendorPromotionInput({
      code,
      type,
      value,
      validFrom,
      validTo,
      minOrderAmount,
      maxDiscountAmount: type === "PERCENTAGE" ? maxDiscountAmount : undefined,
      maxUses,
      maxUsesPerUser,
      isActive,
    });
    if (validationError) {
      setSaveError(validationError);
      return;
    }

    try {
      setIsSaving(true);
      if (editing) {
        // Keep the original timestamps when only the discount or usage limit changes.
        const updated = await vendorPromotionService.updatePromotion(editing.id, {
          discountValue: value,
          minOrderAmount,
          clearMinOrderAmount: minOrderAmount === undefined && editing.minOrderAmount != null,
          maxDiscountAmount: type === "PERCENTAGE" ? maxDiscountAmount : undefined,
          clearMaxDiscountAmount: type === "PERCENTAGE"
            ? (maxDiscountAmount === undefined && editing.maxDiscountAmount != null)
            : editing.maxDiscountAmount != null,
          maxUsesPerUser,
          clearMaxUsesPerUser: maxUsesPerUser === undefined && editing.maxUsesPerUser != null,
          maxUses: maxUses || undefined,
          validFrom: validFrom === toVietnamDateString(editing.validFrom)
            ? editing.validFrom || undefined : toVietnamStartOfDayIso(validFrom),
          validTo: validTo === toVietnamDateString(editing.validTo)
            ? editing.validTo || undefined : toVietnamEndOfDayIso(validTo),
          isActive,
        });
        let saved = updated;
        let refreshFailed = false;
        try {
          saved = await vendorPromotionService.getPromotion(editing.id);
        } catch {
          refreshFailed = true;
        }
        setPromotions(prev => prev.map(p => p.id === editing.id ? toPromoCode(saved) : p));
        setIsModalOpen(false);
        if (refreshFailed) {
          showToast("Máy chủ đã nhận cập nhật nhưng chưa tải lại được mã. Vui lòng làm mới danh sách.");
        } else if (Number(saved.discountValue) !== value) {
          showToast("Giá trị giảm trên máy chủ khác giá trị vừa nhập. Vui lòng kiểm tra lại.");
        } else {
          showToast(`Đã cập nhật mã khuyến mãi ${saved.code}!`);
        }
      } else {
        const created = await vendorPromotionService.createPromotion({
          code: code.trim().toUpperCase(),
          scope: 'VENDOR',
          serviceId: serviceId || undefined,
          discountType: type,
          discountValue: value,
          minOrderAmount,
          maxDiscountAmount: type === "PERCENTAGE" ? maxDiscountAmount : undefined,
          maxUses: maxUses || undefined,
          maxUsesPerUser,
          validFrom: validFrom ? toVietnamStartOfDayIso(validFrom) : undefined,
          validTo: validTo ? toVietnamEndOfDayIso(validTo) : undefined,
          isActive: isActive,
        });
        const newPromo: PromoCode = {
          ...toPromoCode(created),
          tag: "Mới tạo",
        };
        setPromotions((prev) => [newPromo, ...prev]);
        showToast(`Đã tạo thành công mã khuyến mãi ${newPromo.code}!`);
        setIsModalOpen(false);
      }
    } catch (err: unknown) {
      console.error("[Promotions] Lỗi lưu mã:", err);
      let msg = "Không thể lưu mã khuyến mãi.";
      if (err && typeof err === "object" && "response" in err) {
        const resp = (err as { response?: { data?: { message?: string } } }).response;
        if (resp?.data?.message) msg = resp.data.message;
      }
      setSaveError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered
  const filteredPromotions = promotions.filter((p) => {
    if (filterStatus === "ACTIVE" && !p.isActive) return false;
    if (filterStatus === "INACTIVE" && p.isActive) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return p.code.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredPromotions.length / pageSize));
  const paginatedPromotions = filteredPromotions.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const activeCount = promotions.filter((p) => p.isActive).length;
  const totalUsed = promotions.reduce((acc, p) => acc + p.usedCount, 0);
  const totalMaxUses = promotions.some(p => p.maxUses == null)
    ? null : promotions.reduce((acc, p) => acc + (p.maxUses ?? 0), 0);
  const redemptionRate = totalMaxUses && totalMaxUses > 0 ? Math.round((totalUsed / totalMaxUses) * 100) : 0;

  return (
    <div className="w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      {/* 1. Header Toolbar (Atlas Page Header) */}
      <AtlasPageHeader
        title="Quản lý Khuyến mãi & Voucher"
        actions={
          <AtlasButton
            variant="primary"
            size="md"
            onClick={handleOpenCreate}
            icon={<Plus className="w-4 h-4" />}
          >
            Tạo mã mới
          </AtlasButton>
        }
      />

      {/* 2. 3-Card Campaign Performance Strip (Atlas Standard) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <AtlasMetricCard
          label="Đang mở hiệu lực"
          value={activeCount}
          accent={activeCount > 0 ? "emerald" : undefined}
        />

        <AtlasMetricCard
          label="Lượt khách đã áp dụng"
          value={totalMaxUses == null ? String(totalUsed) : `${totalUsed} / ${totalMaxUses}`}
        />

        <AtlasMetricCard
          label="Tỷ lệ sử dụng"
          value={totalMaxUses == null ? "—" : `${redemptionRate}%`}
          accent="sky"
        />
      </div>

      {/* Unified Card Container (Atlas Standard Table Layout) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
        {/* Card Head: Segmented Tabs */}
        <div className="p-4 sm:p-5 border-b border-slate-100">
          <AtlasSegmentedTabs<"ALL" | "ACTIVE" | "INACTIVE">
            activeTab={filterStatus}
            onChange={(tab) => { setFilterStatus(tab); setCurrentPage(1); }}
            tabs={[
              { id: "ALL", label: "Tất cả", count: promotions.length },
              { id: "ACTIVE", label: "Đang hoạt động", count: activeCount },
              { id: "INACTIVE", label: "Tạm tắt", count: promotions.length - activeCount },
            ]}
          />
        </div>

        {/* Card Toolbar: Search & Refresh */}
        <div className="p-3.5 border-b border-slate-100 bg-[#fbfcfd] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[260px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              placeholder="Tìm theo mã ưu đãi, mô tả..."
              className="w-full h-10 pl-10 pr-9 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
            />
            {searchQuery && (
              <button
                onClick={() => { setSearchQuery(""); setCurrentPage(1); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            onClick={() => {
              setSearchQuery("");
              setFilterStatus("ALL");
              setCurrentPage(1);
              fetchPromotions();
              showToast("Đã làm mới danh sách ưu đãi!");
            }}
            className="h-10 w-10 flex items-center justify-center rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 shadow-xs transition-colors cursor-pointer shrink-0"
            aria-label="Làm mới sổ ưu đãi"
          >
            <RotateCcw className="w-4 h-4 text-slate-600" />
          </button>
        </div>

        {/* Table Body */}
        <div className="overflow-x-auto flex-1 scrollbar-thin">
          <table className="w-full text-left border-collapse table-auto text-sm">
            <thead>
              <tr className="bg-[#f8f9fa] text-slate-600 text-xs font-semibold border-b border-slate-200/80">
                <th className="py-3.5 px-4 w-[200px]">Mã ưu đãi</th>
                <th className="py-3.5 px-4 w-[160px]">Loại chiết khấu</th>
                <th className="py-3.5 px-4 text-right w-[140px]">Giá trị</th>
                <th className="py-3.5 px-4 w-[150px]">Giới hạn</th>
                <th className="py-3.5 px-4">Hiệu lực</th>
                <th className="py-3.5 px-4 text-center w-[130px]">Trạng thái</th>
                <th className="py-3.5 px-4 text-center w-[100px]">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`sk-${idx}`}>
                    <td className="py-4 px-4"><div className="h-4 w-28 bg-slate-200/80 rounded" /></td>
                    <td className="py-4 px-3"><div className="h-4 w-24 bg-slate-200/80 rounded" /></td>
                    <td className="py-4 px-3 text-right"><div className="h-4 w-20 bg-slate-200/80 rounded ml-auto" /></td>
                    <td className="py-4 px-3"><div className="h-4 w-20 bg-slate-200/80 rounded" /></td>
                    <td className="py-4 px-3"><div className="h-4 w-28 bg-slate-200/80 rounded" /></td>
                    <td className="py-4 px-3 text-center"><div className="h-6 w-20 bg-slate-200/80 rounded-full mx-auto" /></td>
                    <td className="py-4 px-4 text-center"><div className="h-8 w-16 bg-slate-200/80 rounded-lg mx-auto" /></td>
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-3 max-w-sm mx-auto">
                      <AlertCircle className="w-7 h-7 text-rose-500 stroke-[1.5]" />
                      <p className="text-sm font-medium text-slate-700">{loadError}</p>
                      <AtlasButton variant="outline" size="sm" onClick={fetchPromotions}>
                        Thử lại
                      </AtlasButton>
                    </div>
                  </td>
                </tr>
              ) : paginatedPromotions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <div className="max-w-sm mx-auto flex flex-col items-center gap-2">
                      <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                        <Tag className="w-6 h-6" />
                      </div>
                      <p className="text-base font-semibold text-slate-900">Chưa có mã khuyến mãi nào</p>
                      <p className="text-xs text-slate-500">
                        Tạo mã giảm giá theo % hoặc số tiền để thu hút du khách đặt tour.
                      </p>
                      <AtlasButton
                        variant="primary"
                        size="sm"
                        onClick={handleOpenCreate}
                        icon={<Plus className="w-4 h-4" />}
                      >
                        Tạo mã mới
                      </AtlasButton>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedPromotions.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4">
                      <div>
                        <span className="font-mono font-bold text-sm text-slate-900 tracking-wide block">
                          {p.code}
                        </span>
                        <span className="text-xs text-slate-500 line-clamp-1">{p.description}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                        {p.type === "PERCENTAGE" ? "Phần trăm (%)" : "Số tiền cố định"}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-bold text-sm text-slate-900 tabular-nums">
                      {p.type === "PERCENTAGE" ? `${p.value}%` : `${p.value.toLocaleString("vi-VN")} đ`}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex flex-col gap-1 w-28">
                        <span className="text-xs font-bold text-slate-800 tabular-nums">{p.usedCount} / {p.maxUses ?? "Không giới hạn"}</span>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-900 rounded-full"
                            style={{ width: `${p.maxUses ? Math.min(100, (p.usedCount / p.maxUses) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 tabular-nums">
                      <div>{toVietnamDateString(p.validFrom) || "—"} – {toVietnamDateString(p.validTo) || "—"}</div>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      {p.sponsorType && p.sponsorType !== "VENDOR" ? (
                        <AtlasBadge
                          label={p.isActive ? "Đang mở" : "Tạm tắt"}
                          variant={p.isActive ? "success" : "neutral"}
                        />
                      ) : (
                        <button
                          onClick={() => handleToggleActive(p.id)}
                          className="cursor-pointer"
                        >
                          <AtlasBadge
                            label={p.isActive ? "Đang mở" : "Tạm tắt"}
                            variant={p.isActive ? "success" : "neutral"}
                          />
                        </button>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => setSelectedVoucherHistory(p)}
                          className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                          aria-label="Thống kê lượt dùng"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        {(!p.sponsorType || p.sponsorType === "VENDOR") && (
                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                            aria-label="Sửa mã"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Atlas Pagination */}
        <AtlasPagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredPromotions.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
        />
      </div>

      {/* USAGE HISTORY MODAL */}
      {selectedVoucherHistory && createPortal(
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200/90 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-slate-700" />
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Thống kê lượt dùng: #{selectedVoucherHistory.code}
                </h3>
              </div>
              <button
                onClick={() => setSelectedVoucherHistory(null)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng thống kê"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
              <span className="text-slate-600">Tổng số lượt đã dùng: <strong className="text-slate-900 tabular-nums">{selectedVoucherHistory.usedCount}</strong> / {selectedVoucherHistory.maxUses ?? "Không giới hạn"}</span>
              <AtlasBadge label={selectedVoucherHistory.isActive ? "Đang mở" : "Tạm tắt"} variant={selectedVoucherHistory.isActive ? "success" : "neutral"} />
            </div>

            {selectedVoucherHistory.usedCount === 0 ? (
              <div className="py-8 text-center text-xs text-slate-600 border border-dashed border-slate-200 rounded-xl">
                Chưa có lượt áp dụng nào cho mã này.
              </div>
            ) : (
              <div className="p-3.5 rounded-xl border border-slate-200/80 text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-600">Mức giảm áp dụng:</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {selectedVoucherHistory.type === "PERCENTAGE"
                      ? `${selectedVoucherHistory.value}%`
                      : `${selectedVoucherHistory.value.toLocaleString("vi-VN")} đ`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Thời gian hiệu lực:</span>
                  <span className="text-slate-700 tabular-nums">
                    {toVietnamDateString(selectedVoucherHistory.validFrom) || "—"} – {toVietnamDateString(selectedVoucherHistory.validTo) || "—"}
                  </span>
                </div>
                <p className="text-slate-600 pt-1 border-t border-slate-100">
                  Hệ thống ghi nhận tổng cộng {selectedVoucherHistory.usedCount} lượt quy đổi hợp lệ.
                </p>
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <AtlasButton
                variant="outline"
                size="sm"
                onClick={() => setSelectedVoucherHistory(null)}
              >
                Đóng
              </AtlasButton>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* CREATE / EDIT PROMOTION MODAL */}
      {isModalOpen && createPortal(
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl max-w-lg w-full max-h-full overflow-y-auto p-6 shadow-xl border border-slate-200/90 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900 font-display">
                {editing ? "Chỉnh sửa mã khuyến mãi" : "Tạo mã khuyến mãi mới"}
              </h3>
              <button
                disabled={isSaving}
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng biểu mẫu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form key={editing?.id ?? "new"} onSubmit={handleSaveVoucher} className="space-y-4 text-sm">
              <div>
                <label className="text-xs text-slate-700 font-semibold block mb-1">
                  Mã Code (Chữ hoa &amp; số, không khoảng trắng) *
                </label>
                <input
                  type="text"
                  required
                  disabled={!!editing}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="VÍ DỤ: HELLOSUMMER"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-700 font-semibold block mb-1">
                    Loại giảm giá
                  </label>
                  <select
                    disabled={!!editing}
                    value={type}
                    onChange={(e) => setType(e.target.value as typeof type)}
                    className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 cursor-pointer"
                  >
                    <option value="PERCENTAGE">Theo Phần trăm (%)</option>
                    <option value="FIXED">Số tiền cố định (VND)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-700 font-semibold block mb-1">
                    Giá trị giảm ({type === "PERCENTAGE" ? "%" : "VND"}) *
                  </label>
                    <input
                    type="number"
                    required
                    min={1}
                    step={1}
                    max={type === "PERCENTAGE" ? 80 : undefined}
                    value={value}
                    onChange={(e) => setValue(Number(e.target.value))}
                    className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-700 font-semibold block mb-1">
                  Số lượng mã tối đa (lượt) {(!editing || editing.maxUses != null) && "*"}
                </label>
                <input
                  type="number"
                  required={!editing || editing.maxUses != null}
                  placeholder="Không giới hạn"
                  min={Math.max(1, editing?.usedCount ?? 0)}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value === "" ? "" : Number(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                {optionalLimits
                  .filter(({ name }) => type === "PERCENTAGE" || name !== "maxDiscountAmount")
                  .map(({ name, label, min, step }) => (
                    <label key={name} className="text-xs text-slate-700 font-semibold">
                      {name === "minOrderAmount" && type === "FIXED" ? `${label} *` : label}
                      <input
                        type="number"
                        name={name}
                        min={min}
                        step={step}
                        required={name === "minOrderAmount" && type === "FIXED"}
                        defaultValue={editing?.[name] ?? ""}
                        placeholder={name === "minOrderAmount" && type === "FIXED" ? "Lớn hơn mức giảm" : "Không giới hạn"}
                        className="mt-1 w-full h-11 px-3 rounded-xl bg-white border border-slate-200 text-sm font-mono"
                      />
                    </label>
                  ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-700 font-semibold block mb-1">
                    Có hiệu lực từ
                  </label>
                  <AtlasDatePicker
                    value={validFrom}
                    onChange={setValidFrom}
                    allowClear={Boolean(editing && !editing.validFrom)}
                    className="w-full h-11 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-700 font-semibold block mb-1">
                    Hết hạn ngày
                  </label>
                  <AtlasDatePicker
                    minDate={validFrom || undefined}
                    value={validTo}
                    onChange={setValidTo}
                    allowClear={Boolean(editing && !editing.validTo)}
                    className="w-full h-11 text-sm"
                  />
                </div>
              </div>

              {!editing && vendorServices.length > 0 && (
                <div>
                  <label className="text-xs text-slate-700 font-semibold block mb-1">
                    Phạm vi áp dụng dịch vụ
                  </label>
                  <select
                    value={serviceId}
                    onChange={(e) => setServiceId(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 cursor-pointer"
                  >
                    <option value="">Toàn bộ dịch vụ của gian hàng</option>
                    {vendorServices.map((svc) => (
                      <option key={svc.id} value={svc.id}>
                        {svc.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <span className="text-xs font-semibold text-slate-700">Kích hoạt mã ngay sau khi lưu</span>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 rounded accent-slate-900 cursor-pointer"
                />
              </label>

              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-cyan-50/70 border border-cyan-200/80 text-xs text-slate-700 leading-relaxed">
                <Info className="w-4 h-4 text-cyan-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-slate-900 mb-0.5">
                    Lưu ý khi kết hợp cùng Flash Sale của Sàn (K2)
                  </p>
                  <p>
                    Nếu dịch vụ đang có Flash Sale, điều kiện đơn tối thiểu và mức giảm (%) của mã này tính trên{' '}
                    <strong>giá sau trợ giá Flash Sale</strong>. Gian hàng chịu 100% giá trị giảm của mã đối tác và
                    hoa hồng sàn vẫn tính theo <strong>giá niêm yết gốc</strong> để khớp đối soát Flash Sale.
                  </p>
                </div>
              </div>

              {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <AtlasButton
                  variant="outline"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                >
                  Hủy bỏ
                </AtlasButton>
                <AtlasButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={isSaving}
                  icon={isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : undefined}
                >
                  {editing ? "Cập nhật mã" : "Lưu mã mới"}
                </AtlasButton>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-sm">
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
