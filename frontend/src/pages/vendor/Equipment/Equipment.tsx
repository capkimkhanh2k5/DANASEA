import React, { useState, useMemo, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  LifeBuoy,
  Search,
  Plus,
  RotateCcw,
  X,
  ShieldCheck,
  AlertTriangle,
  Wrench,
  Anchor,
  CheckCircle2,
  Calendar,
  Layers,
} from "lucide-react";
import {
  AtlasPageHeader,
  AtlasMetricCard,
  AtlasBadge,
  AtlasButton,
  AtlasSegmentedTabs,
  AtlasPagination,
} from "../../../components/vendor/atlas/AtlasDesignSystem";
import { vendorService } from "../../../services/vendorService";
import { vendorEquipmentService, type BackendEquipment } from "../../../services/vendorEquipmentService";
import { equipmentStatus } from "../Dashboard/fleetStats";
import { toast } from "../../../store/useToastStore";
import { extractErrorMessage } from "../../../utils/errorHandler";
import { formatDisplayCode } from "../../../utils/displayCode";

export interface EquipmentItem {
  id: string;
  code: string;
  name: string;
  category: "VESSEL" | "SAFETY" | "SPORTS" | "NAVIGATION";
  compatibilityGroup: string;
  capacity: number;
  assignedService: string;
  status: "OPERATIONAL" | "MAINTENANCE" | null;
}

const CATEGORY_LABELS: Record<EquipmentItem["category"], string> = {
  VESSEL: "Phương tiện máy",
  SAFETY: "Cứu sinh & An toàn",
  SPORTS: "Ván chèo & Dụng cụ thể thao",
  NAVIGATION: "Định vị & Hàng hải",
};

function inferCategory(groupRaw?: string, nameRaw?: string): EquipmentItem["category"] {
  const group = (groupRaw || "").toUpperCase();
  const nameLower = (nameRaw || "").toLowerCase();
  if (
    group.includes("JET_SKI") ||
    group.includes("SPEEDBOAT") ||
    group.includes("BOAT") ||
    group.includes("VESSEL") ||
    nameLower.includes("mô tô") ||
    nameLower.includes("cano") ||
    nameLower.includes("tàu")
  ) {
    return "VESSEL";
  }
  if (group.includes("SAFETY") || nameLower.includes("phao") || nameLower.includes("cứu sinh") || nameLower.includes("áo phao")) {
    return "SAFETY";
  }
  if (group.includes("SUP") || group.includes("KAYAK") || group.includes("SURF") || group.includes("SPORTS") || nameLower.includes("sup") || nameLower.includes("kayak") || nameLower.includes("ván")) {
    return "SPORTS";
  }
  if (group.includes("NAV") || nameLower.includes("định vị") || nameLower.includes("bộ đàm") || nameLower.includes("hàng hải")) {
    return "NAVIGATION";
  }
  return "VESSEL";
}

function mapBackendEquipment(
  eq: BackendEquipment,
  svcList: { id: string; name: string }[],
): EquipmentItem {
  const group = (eq.compatibilityGroup || "").toUpperCase();
  const nameLower = (eq.name || "").toLowerCase();

  const matched = svcList.find((s) => {
    const sLow = s.name.toLowerCase();
    if (group.includes("JET_SKI") || nameLower.includes("mô tô")) return sLow.includes("mô tô");
    if (nameLower.includes("dù bay")) return sLow.includes("dù bay");
    if (nameLower.includes("phao chuối")) return sLow.includes("phao chuối");
    if (nameLower.includes("câu cá")) return sLow.includes("câu cá");
    if (nameLower.includes("lặn")) return sLow.includes("lặn");
    if (group.includes("SUP") || nameLower.includes("sup")) return sLow.includes("sup");
    if (group.includes("KAYAK") || nameLower.includes("kayak")) return sLow.includes("kayak");
    if (group.includes("SURF") || nameLower.includes("lướt sóng")) return sLow.includes("lướt sóng");
    if (group.includes("FISHING") || nameLower.includes("câu mực")) return sLow.includes("câu mực");
    if (group.includes("SPEEDBOAT") || nameLower.includes("cano")) return sLow.includes("cano") || sLow.includes("dù bay") || sLow.includes("phao chuối");
    return false;
  });

  const eqCode = eq.equipmentCode || formatDisplayCode(eq.id, "EQP");
  return {
    id: eq.id,
    code: eqCode.startsWith("#") ? eqCode : `#${eqCode}`,
    name: eq.name,
    category: inferCategory(eq.compatibilityGroup, eq.name),
    compatibilityGroup: eq.compatibilityGroup || "VESSEL",
    capacity: eq.capacity ?? 0,
    assignedService: matched ? matched.name.split("–")[0]?.trim() || matched.name : "Chưa gắn dịch vụ",
    status: equipmentStatus(eq.status),
  };
}

function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function Equipment() {
  const [items, setItems] = useState<EquipmentItem[]>([]);
  const [vendorServices, setVendorServices] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPERATIONAL" | "MAINTENANCE">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 8;

  const loadEquipment = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [servicesRes, backendList] = await Promise.all([
        vendorService.getMyServices().catch(() => []),
        vendorEquipmentService.fetchEquipment(),
      ]);
      const svcList = (servicesRes || []).map((s) => ({ id: s.id, name: s.name }));
      setVendorServices(svcList);
      setItems((backendList || []).map((eq) => mapBackendEquipment(eq, svcList)));
    } catch (err) {
      setItems([]);
      setLoadError(extractErrorMessage(err, "Không thể tải danh sách thiết bị từ máy chủ."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEquipment();
  }, [loadEquipment]);

  // Add Modal State (POST /api/vendor/equipment)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState<EquipmentItem["category"]>("VESSEL");
  const [newCompatibilityGroup, setNewCompatibilityGroup] = useState<string>("SPEEDBOAT");
  const [newCapacity, setNewCapacity] = useState<number>(1);

  // Maintenance Modal State (PUT /api/vendor/equipment/{id}/maintenance/{maintenanceId})
  const [maintenanceItem, setMaintenanceItem] = useState<EquipmentItem | null>(null);
  const [maintId, setMaintId] = useState("");
  const [maintStart, setMaintStart] = useState("");
  const [maintEnd, setMaintEnd] = useState("");
  const [maintReason, setMaintReason] = useState("");
  const [maintUrgent, setMaintUrgent] = useState(false);
  const [maintAffectedCount, setMaintAffectedCount] = useState<number | null>(null);
  const [isSubmittingMaint, setIsSubmittingMaint] = useState(false);

  const formatLocalDateTimeInput = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  const handleOpenMaintenance = (item: EquipmentItem) => {
    setMaintenanceItem(item);
    const now = new Date();
    setMaintId(generateUuidV4());
    const startSoon = new Date(now.getTime() + 15 * 60 * 1000);
    const tom = new Date(startSoon.getTime() + 86400000);
    setMaintStart(formatLocalDateTimeInput(startSoon));
    setMaintEnd(formatLocalDateTimeInput(tom));
    setMaintReason(`Bảo dưỡng định kỳ cho ${item.name}`);
    setMaintUrgent(false);
    setMaintAffectedCount(null);
  };

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintenanceItem || !maintReason.trim()) return;
    setIsSubmittingMaint(true);
    try {
      const res = await vendorEquipmentService.scheduleMaintenance(
        maintenanceItem.id,
        maintId || generateUuidV4(),
        {
          start: maintStart,
          end: maintEnd,
          urgent: maintUrgent,
          reason: maintReason.trim(),
        }
      );
      try {
        const refreshed = await vendorEquipmentService.fetchEquipment();
        setItems((refreshed || []).map((eq) => mapBackendEquipment(eq, vendorServices)));
      } catch {
        // Preserve success notice even if background list refresh fails
      }
      const affected = Array.isArray(res?.affectedBookings) ? res.affectedBookings.length : 0;
      setMaintAffectedCount(affected);
      if (affected > 0) {
        toast.warning(`Đã lên lịch bảo dưỡng cho ${maintenanceItem.name}. Có ${affected} đơn bị ảnh hưởng cần điều phối.`);
      } else {
        toast.success(`Đã lên lịch bảo dưỡng cho ${maintenanceItem.name}.`);
      }
      setMaintenanceItem(null);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        toast.error("Xung đột lịch bảo dưỡng với ca đã có khách đặt. Chọn 'Bảo dưỡng khẩn cấp' hoặc đổi khung giờ.");
      } else {
        toast.error(extractErrorMessage(err, "Lên lịch bảo dưỡng thất bại."));
      }
    } finally {
      setIsSubmittingMaint(false);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedCategory !== "ALL" && item.category !== selectedCategory) return false;
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          item.compatibilityGroup.toLowerCase().includes(q) ||
          item.assignedService.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, selectedCategory, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const paginatedItems = filteredItems.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const countVessel = items.filter((i) => i.category === "VESSEL").length;
  const countSafety = items.filter((i) => i.category === "SAFETY").length;
  const countSports = items.filter((i) => i.category === "SPORTS").length;
  const countNav = items.filter((i) => i.category === "NAVIGATION").length;

  const hasKnownStatus = items.length === 0 || items.every((i) => i.status !== null);
  const countOperational = items.filter((i) => i.status === "OPERATIONAL").length;
  const countMaintenance = items.filter((i) => i.status === "MAINTENANCE").length;
  const hasActiveFilter = Boolean(searchQuery || selectedCategory !== "ALL" || statusFilter !== "ALL");

  const handleOpenAdd = () => {
    setNewName("");
    setNewCategory("VESSEL");
    setNewCompatibilityGroup("SPEEDBOAT");
    setNewCapacity(1);
    setIsModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error("Vui lòng nhập tên trang thiết bị hoặc phương tiện.");
      return;
    }
    const capacity = Number(newCapacity);
    if (!Number.isFinite(capacity) || capacity < 1) {
      toast.error("Sức chứa phải lớn hơn hoặc bằng 1.");
      return;
    }
    setIsCreating(true);
    try {
      const created = await vendorEquipmentService.createEquipment({
        name: trimmed,
        compatibilityGroup: newCategory === "VESSEL" ? newCompatibilityGroup : newCategory,
        capacity,
      });
      setItems((prev) => [mapBackendEquipment(created, vendorServices), ...prev]);
      toast.success("Đã thêm thiết bị mới.");
      setIsModalOpen(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Không thể tạo thiết bị mới trên máy chủ."));
    } finally {
      setIsCreating(false);
    }
  };

  const handleResetFilters = () => {
    setSelectedCategory("ALL");
    setStatusFilter("ALL");
    setSearchQuery("");
    setCurrentPage(1);
  };

  return (
    <div className="flex-1 w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      <AtlasPageHeader
        title="Quản lý thiết bị & phương tiện"
        actions={
          <AtlasButton
            variant="primary"
            size="md"
            onClick={handleOpenAdd}
            icon={<Plus className="w-4 h-4" />}
          >
            Thêm phương tiện / thiết bị
          </AtlasButton>
        }
      />

      {maintAffectedCount !== null && maintAffectedCount > 0 && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Lưu ý bảo dưỡng gần nhất: {maintAffectedCount} đơn đặt bị ảnh hưởng cần điều phối.</span>
          </div>
          <button
            type="button"
            onClick={() => setMaintAffectedCount(null)}
            aria-label="Đóng thông báo"
            className="p-1 rounded-lg hover:bg-amber-100 text-amber-700 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AtlasMetricCard
          label="Tổng thiết bị"
          value={items.length}
          icon={<Layers className="w-5 h-5 text-slate-500" />}
        />
        <AtlasMetricCard
          label="Tổng sức chứa"
          value={items.reduce((acc, i) => acc + i.capacity, 0)}
          accent="sky"
          icon={<Anchor className="w-5 h-5 text-sky-600" />}
        />
        <AtlasMetricCard
          label="Đang sẵn sàng"
          value={hasKnownStatus ? countOperational : "Chưa có dữ liệu"}
          accent="emerald"
          icon={<ShieldCheck className="w-5 h-5 text-emerald-600" />}
        />
        <AtlasMetricCard
          label="Đang bảo trì"
          value={hasKnownStatus ? countMaintenance : "Chưa có dữ liệu"}
          accent="amber"
          icon={<Wrench className="w-5 h-5 text-amber-600" />}
        />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
        <div className="p-4 sm:p-5 border-b border-slate-100">
          <AtlasSegmentedTabs<string>
            activeTab={selectedCategory}
            onChange={(tab) => {
              setSelectedCategory(tab);
              setCurrentPage(1);
            }}
            tabs={[
              { id: "ALL", label: "Tất cả", count: items.length },
              { id: "VESSEL", label: "Phương tiện máy", count: countVessel },
              { id: "SAFETY", label: "Cứu sinh", count: countSafety },
              { id: "SPORTS", label: "Thể thao", count: countSports },
              { id: "NAVIGATION", label: "Định vị", count: countNav },
            ]}
          />
        </div>

        <div className="p-3.5 border-b border-slate-100 bg-[#fbfcfd] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[260px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Tìm theo mã thiết bị, tên phương tiện, nhóm..."
              className="w-full h-10 pl-10 pr-9 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Xóa từ khóa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "ALL" | "OPERATIONAL" | "MAINTENANCE");
              setCurrentPage(1);
            }}
            aria-label="Lọc theo trạng thái vận hành"
            className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs shrink-0"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="OPERATIONAL">Đang sẵn sàng</option>
            <option value="MAINTENANCE">Đang bảo trì</option>
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Làm mới</span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-[#f8f9fa] border-b border-slate-200/80 text-slate-600 font-semibold text-xs">
                <th className="py-3.5 px-4 w-[140px]">Mã thiết bị</th>
                <th className="py-3.5 px-4">Tên phương tiện / thiết bị</th>
                <th className="py-3.5 px-4 w-[180px]">Phân loại</th>
                <th className="py-3.5 px-4 text-center w-[110px]">Sức chứa</th>
                <th className="py-3.5 px-4 w-[150px]">Nhóm tương thích</th>
                <th className="py-3.5 px-4 text-center w-[140px]">Trạng thái</th>
                <th className="py-3.5 px-4 text-right w-[100px]">Bảo dưỡng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-3 px-4"><div className="h-4 bg-slate-200/80 rounded w-16" /></td>
                    <td className="py-3 px-4"><div className="h-4 bg-slate-200/80 rounded w-48" /></td>
                    <td className="py-3 px-4"><div className="h-4 bg-slate-200/80 rounded w-28" /></td>
                    <td className="py-3 px-4 text-center"><div className="h-4 bg-slate-200/80 rounded w-12 mx-auto" /></td>
                    <td className="py-3 px-4"><div className="h-4 bg-slate-200/80 rounded w-24" /></td>
                    <td className="py-3 px-4 text-center"><div className="h-4 bg-slate-200/80 rounded w-20 mx-auto" /></td>
                    <td className="py-3 px-4 text-right"><div className="h-6 bg-slate-200/80 rounded w-6 ml-auto" /></td>
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-600">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600">
                        <AlertTriangle className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{loadError}</p>
                      <AtlasButton variant="outline" size="sm" onClick={() => void loadEquipment()}>
                        Thử lại
                      </AtlasButton>
                    </div>
                  </td>
                </tr>
              ) : paginatedItems.length > 0 ? (
                paginatedItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-xs text-slate-900">
                      {item.code}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 text-xs sm:text-sm">{item.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{item.assignedService}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-600">
                      <div className="flex items-center gap-1.5">
                        {item.category === "VESSEL" && <Anchor className="w-3.5 h-3.5 text-sky-600" />}
                        {item.category === "SAFETY" && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
                        {item.category === "SPORTS" && <LifeBuoy className="w-3.5 h-3.5 text-amber-600" />}
                        {item.category === "NAVIGATION" && <Calendar className="w-3.5 h-3.5 text-teal-600" />}
                        <span>{CATEGORY_LABELS[item.category]}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-xs text-slate-800">
                      {item.capacity}
                    </td>
                    <td className="py-3 px-4">
                      <AtlasBadge label={item.compatibilityGroup} variant="neutral" />
                    </td>
                    <td className="py-3 px-4 text-center">
                      {item.status === "OPERATIONAL" && (
                        <AtlasBadge label="Sẵn sàng" variant="success" dot={true} />
                      )}
                      {item.status === "MAINTENANCE" && (
                        <AtlasBadge label="Bảo trì" variant="warning" dot={true} />
                      )}
                      {item.status == null && (
                        <span className="text-xs text-slate-400">Chưa có dữ liệu</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleOpenMaintenance(item)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                        title="Lên lịch bảo dưỡng phương tiện"
                        aria-label={`Lên lịch bảo dưỡng ${item.name}`}
                      >
                        <Wrench className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400">
                        <LifeBuoy className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          {hasActiveFilter
                            ? "Không tìm thấy thiết bị phù hợp"
                            : "Chưa có phương tiện hoặc thiết bị nào"}
                        </h4>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm">
                          {hasActiveFilter
                            ? "Thử thay đổi từ khóa hoặc đặt lại bộ lọc."
                            : "Nhấn nút bên dưới để khai báo thiết bị mới."}
                        </p>
                      </div>
                      {!hasActiveFilter && (
                        <AtlasButton
                          variant="primary"
                          size="sm"
                          onClick={handleOpenAdd}
                          icon={<Plus className="w-4 h-4" />}
                        >
                          Thêm phương tiện đầu tiên
                        </AtlasButton>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filteredItems.length > 0 && (
          <AtlasPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredItems.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Thêm trang thiết bị mới</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tên phương tiện / thiết bị *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Cano cao tốc Yamaha 150HP"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phân loại
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as EquipmentItem["category"])}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                  >
                    <option value="VESSEL">Phương tiện máy</option>
                    <option value="SAFETY">Cứu sinh & An toàn</option>
                    <option value="SPORTS">Ván chèo & Thể thao</option>
                    <option value="NAVIGATION">Định vị & Hàng hải</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Sức chứa *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newCapacity}
                    onChange={(e) => setNewCapacity(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                  />
                </div>
              </div>

              {newCategory === "VESSEL" && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nhóm tương thích phương tiện *
                  </label>
                  <select
                    value={newCompatibilityGroup}
                    onChange={(e) => setNewCompatibilityGroup(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
                  >
                    <option value="SPEEDBOAT">Cano cao tốc (SPEEDBOAT)</option>
                    <option value="JET_SKI">Mô tô nước (JET_SKI)</option>
                    <option value="PARASAIL_BOAT">Tàu dù bay (PARASAIL_BOAT)</option>
                    <option value="YACHT">Du thuyền (YACHT)</option>
                  </select>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <AtlasButton
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isCreating}
                >
                  Hủy bỏ
                </AtlasButton>
                <AtlasButton
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isCreating}
                  icon={<CheckCircle2 className="w-4 h-4" />}
                >
                  {isCreating ? "Đang tạo..." : "Tạo mới thiết bị"}
                </AtlasButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {maintenanceItem &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 flex flex-col gap-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Wrench className="w-5 h-5 text-slate-700 shrink-0" />
                  <h4 className="font-bold text-slate-900 text-sm">Lên lịch bảo dưỡng thiết bị</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setMaintenanceItem(null)}
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveMaintenance(e)} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Thời gian bắt đầu:</label>
                    <input
                      type="datetime-local"
                      value={maintStart}
                      onChange={(e) => setMaintStart(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Dự kiến hoàn thành:</label>
                    <input
                      type="datetime-local"
                      value={maintEnd}
                      onChange={(e) => setMaintEnd(e.target.value)}
                      className="w-full text-xs p-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 font-mono"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Nội dung bảo dưỡng / Hạng mục kiểm tra:</label>
                  <textarea
                    rows={3}
                    value={maintReason}
                    onChange={(e) => setMaintReason(e.target.value)}
                    placeholder="Thay dầu nhớt động cơ, kiểm tra hệ thống lái, vá vỏ composite..."
                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 resize-none leading-relaxed"
                    required
                  />
                </div>

                <div className="flex items-center gap-2 p-2.5 bg-amber-50/70 border border-amber-200/60 rounded-xl">
                  <input
                    type="checkbox"
                    id="maint-urgent"
                    checked={maintUrgent}
                    onChange={(e) => setMaintUrgent(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <label htmlFor="maint-urgent" className="text-xs text-amber-900 cursor-pointer select-none">
                    Bảo dưỡng khẩn cấp (Tạm dừng gán phương tiện vào các ca sắp tới)
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <AtlasButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMaintenanceItem(null)}
                  >
                    Hủy
                  </AtlasButton>
                  <AtlasButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={isSubmittingMaint || !maintReason.trim()}
                  >
                    {isSubmittingMaint ? "Đang lưu..." : "Xác nhận lên lịch"}
                  </AtlasButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export default Equipment;
