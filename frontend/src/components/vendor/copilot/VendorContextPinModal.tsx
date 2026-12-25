import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  ChevronDown,
  ChevronUp,
  Paperclip,
} from 'lucide-react';
import type { VendorContextType, AttachedContext } from '../../../store/useVendorCopilotStore';
import { vendorService } from '../../../services/vendorService';
import { vendorOrderService } from '../../../services/vendorOrderService';
import { reviewService } from '../../../services/reviewService';
import { disputeService } from '../../../services/disputeService';
import { vendorEquipmentService } from '../../../services/vendorEquipmentService';
import { vendorPayoutService } from '../../../services/vendorPayoutService';
import { vendorAiService } from '../../../services/vendorAiService';
import { formatDisplayCode } from '../../../utils/displayCode';
import { CATEGORY_OPTIONS } from './vendorContextCategories';

export interface ContextItem {
  id: string;
  type: VendorContextType;
  title: string;
  subtitle: string;
  badge?: string;
  badgeVariant?: 'neutral' | 'success' | 'warning' | 'info';
  dateIso?: string;
  detailSpecs?: Array<{ label: string; value: string }>;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelectContext: (context: AttachedContext) => void;
  initialType?: VendorContextType;
}

export const VendorContextPinModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSelectContext,
  initialType = 'SERVICE',
}) => {
  const [selectedType, setSelectedType] = useState<VendorContextType>(initialType);
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [items, setItems] = useState<ContextItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualIdInput, setManualIdInput] = useState('');
  const [manualIdError, setManualIdError] = useState<string | null>(null);

  // Sync initial type when opened
  useEffect(() => {
    if (isOpen) {
      setSelectedType(initialType);
      setSearchTerm('');
      setDateFilter('');
      setManualIdInput('');
      setShowManualInput(false);
      setLoadError(null);
    }
  }, [isOpen, initialType]);

  // Load live data strictly from Backend API (no mock fallback)
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    setIsLoading(true);
    setLoadError(null);

    const loadData = async () => {
      try {
        let loaded: ContextItem[] = [];

        switch (selectedType) {
          case 'SERVICE': {
            const res = await vendorService.getMyServices();
            if (res && res.length > 0) {
              loaded = res.map((s) => ({
                id: s.id,
                type: 'SERVICE',
                title: s.name,
                subtitle: `${(s.price || 0).toLocaleString()} đ • ${s.durationMinutes || 30} phút`,
                badge: s.status === 'PUBLISHED' ? 'Đang mở bán' : s.status,
                badgeVariant: s.status === 'PUBLISHED' ? 'success' : 'neutral',
                detailSpecs: [
                  { label: 'Mã dịch vụ', value: `#${formatDisplayCode(s.id, 'SRV')}` },
                  { label: 'Giá vé', value: `${(s.price || 0).toLocaleString()} đ` },
                  { label: 'Thời lượng', value: `${s.durationMinutes || 30} phút` },
                  { label: 'Địa điểm', value: s.locationName || s.address || 'Chưa cập nhật' },
                ],
              }));
            }
            break;
          }
          case 'ORDER': {
            const res = await vendorOrderService.getVendorOrders(0, 50);
            if (res && res.content && res.content.length > 0) {
              loaded = res.content.map((o) => {
                const specs = [
                  { label: 'Mã đơn', value: `#${formatDisplayCode(o.id, 'SUB')}` },
                  { label: 'Khách hàng', value: `${o.customerName || 'Khách đặt chỗ'} (${o.customerPhone || 'Chưa cập nhật'})` },
                ];
                if (o.timeSlot || o.dateStr) {
                  specs.push({
                    label: 'Thời gian ca',
                    value: `${o.timeSlot ? `${o.timeSlot} ` : ''}${o.dateStr ? `ngày ${o.dateStr}` : ''}`.trim(),
                  });
                }
                specs.push(
                  { label: 'Số lượng', value: `${o.quantity} vé` },
                  { label: 'Doanh thu', value: `${(o.finalAmount || o.subtotalAmount || 0).toLocaleString()} đ` }
                );
                return {
                  id: o.id,
                  type: 'ORDER',
                  title: `Đơn #${formatDisplayCode(o.id, 'SUB')}${o.customerName ? ` – ${o.customerName}` : ''}`,
                  subtitle: `${o.serviceTitle || 'Dịch vụ biển'} • ${(o.finalAmount || o.subtotalAmount || 0).toLocaleString()} đ`,
                  badge: o.status,
                  badgeVariant: o.status === 'COMPLETED' ? 'success' : 'info',
                  dateIso: o.dateStr?.slice(0, 10),
                  detailSpecs: specs,
                };
              });
            }
            break;
          }
          case 'REVIEW': {
            const res = await reviewService.getVendorReviews(0, 50);
            if (res && res.content && res.content.length > 0) {
              loaded = res.content.map((r) => ({
                id: r.id,
                type: 'REVIEW',
                title: `Đánh giá ${r.rating} sao${r.customerName ? ` – ${r.customerName}` : ''}`,
                subtitle: r.comment || 'Không có bình luận',
                badge: r.vendorReply ? 'Đã phản hồi' : 'Chưa phản hồi',
                badgeVariant: r.vendorReply ? 'success' : 'warning',
                detailSpecs: [
                  { label: 'Mã đánh giá', value: `#${formatDisplayCode(r.id, 'REV')}` },
                  { label: 'Điểm số', value: `${r.rating}/5 sao` },
                  { label: 'Dịch vụ', value: r.serviceName || 'Chưa cập nhật' },
                ],
              }));
            }
            break;
          }
          case 'DISPUTE': {
            const res = await disputeService.getVendorDisputes('ALL', 0, 50);
            if (res && res.content && res.content.length > 0) {
              loaded = res.content.map((d) => ({
                id: d.id,
                type: 'DISPUTE',
                title: `Khiếu nại #${formatDisplayCode(d.id, 'DISP')}`,
                subtitle: `Lý do: ${d.reason}`,
                badge: d.status,
                badgeVariant: d.status.includes('RESOLVED') ? 'success' : 'warning',
                detailSpecs: [
                  { label: 'Mã hồ sơ', value: `#${formatDisplayCode(d.id, 'DISP')}` },
                  { label: 'Lý do', value: d.reason },
                  { label: 'Trạng thái', value: d.status },
                ],
              }));
            }
            break;
          }
          case 'EQUIPMENT': {
            const res = await vendorEquipmentService.getEquipment();
            loaded = (res || []).map((e) => ({
              id: e.id,
              type: 'EQUIPMENT',
              title: e.name,
              subtitle: `Nhóm: ${e.compatibilityGroup} • Sức chứa ${e.capacity} người`,
              detailSpecs: [
                { label: 'Mã thiết bị', value: `#${formatDisplayCode(e.id, 'EQP')}` },
                { label: 'Nhóm tàu bè', value: e.compatibilityGroup },
                { label: 'Sức tải', value: `${e.capacity} người` },
              ],
            }));
            break;
          }
          case 'SLOT': {
            const services = await vendorService.getMyServices();
            const slotGroups = await Promise.all(
              services.slice(0, 8).map(async (svc) => {
                const slots = await vendorService.getSlots(svc.id).catch(() => []);
                return slots.map((sl) => ({ svc, sl }));
              })
            );
            const allSlots = slotGroups
              .flat()
              .sort((a, b) => `${b.sl.date} ${b.sl.startTime}`.localeCompare(`${a.sl.date} ${a.sl.startTime}`))
              .slice(0, 50);
            if (allSlots.length > 0) {
              loaded = allSlots.map(({ svc, sl }) => ({
                id: sl.id,
                type: 'SLOT',
                title: `Ca ${sl.startTime?.slice(0, 5)} – ${sl.endTime?.slice(0, 5)} • ${svc.name}`,
                subtitle: `Ngày ${sl.date} • Đã đặt ${sl.bookedCount}/${sl.capacity} chỗ`,
                badge: sl.status,
                badgeVariant: sl.status === 'OPEN' ? 'success' : sl.status === 'BLOCKED' ? 'warning' : 'neutral',
                detailSpecs: [
                  { label: 'Mã ca', value: `#${formatDisplayCode(sl.id, 'SLOT')}` },
                  { label: 'Ngày khởi hành', value: sl.date },
                  { label: 'Khung giờ', value: `${sl.startTime?.slice(0, 5)} - ${sl.endTime?.slice(0, 5)}` },
                  { label: 'Sức chứa', value: `${sl.bookedCount}/${sl.capacity} chỗ` },
                ],
              }));
            }
            break;
          }
          case 'REFUND': {
            const res = await vendorAiService.getCopilotRefunds(50);
            if (res && res.length > 0) {
              loaded = res.map((rf) => ({
                id: rf.id,
                type: 'REFUND',
                title: `Hoàn tiền ${(rf.amount || 0).toLocaleString()} đ${rf.serviceTitle ? ` – ${rf.serviceTitle}` : ''}`,
                subtitle: `${rf.reason || 'Hoàn tiền'}${rf.provider ? ` • ${rf.provider}` : ''}`,
                badge: rf.status,
                badgeVariant: rf.status === 'PROCESSED' ? 'success' : 'warning',
                detailSpecs: [
                  { label: 'Mã hoàn tiền', value: `#${formatDisplayCode(rf.id, 'REF')}` },
                  { label: 'Số tiền hoàn', value: `${(rf.amount || 0).toLocaleString()} đ${rf.refundPercentage != null ? ` (${rf.refundPercentage}%)` : ''}` },
                  { label: 'Lý do', value: rf.reason || 'Chưa cập nhật' },
                  { label: 'Trạng thái', value: rf.status },
                ],
              }));
            }
            break;
          }
          case 'PAYOUT': {
            const res = await vendorPayoutService.getPayoutRequests('ALL', 0, 50);
            if (res && res.content && res.content.length > 0) {
              loaded = res.content.map((p) => {
                const payoutCode = formatDisplayCode((p as { payoutCode?: string }).payoutCode || p.id, 'PAYV');
                return {
                  id: p.id,
                  type: 'PAYOUT',
                  title: `Rút tiền ${(p.amount || 0).toLocaleString()} đ`,
                  subtitle: `Ngày: ${new Date(p.createdAt).toLocaleDateString('vi-VN')} • Mã: #${payoutCode}`,
                  badge: p.status,
                  badgeVariant: p.status === 'PAID' ? 'success' : 'warning',
                  dateIso: p.createdAt?.slice(0, 10),
                  detailSpecs: [
                    { label: 'Mã rút tiền', value: `#${payoutCode}` },
                    { label: 'Số tiền', value: `${(p.amount || 0).toLocaleString()} đ` },
                    { label: 'Trạng thái', value: p.status },
                  ],
                };
              });
            }
            break;
          }
          default:
            break;
        }

        if (isMounted) {
          setItems(loaded);
          setIsLoading(false);
        }
      } catch (err) {
        console.error('[VendorContextPinModal] Fetch failed:', err);
        if (isMounted) {
          setItems([]);
          setLoadError('Không thể tải dữ liệu từ máy chủ. Vui lòng thử lại.');
          setIsLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [isOpen, selectedType, reloadTick]);

  // Filtered items based on search input and optional date filter
  const filteredItems = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    const d = dateFilter.trim(); // YYYY-MM-DD
    const dSlash = d ? d.split('-').reverse().join('/') : ''; // DD/MM/YYYY

    return items.filter((item) => {
      if (q) {
        const matchText =
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          (item.detailSpecs || []).some(
            (s) => s.label.toLowerCase().includes(q) || s.value.toLowerCase().includes(q)
          );
        if (!matchText) return false;
      }

      if (d) {
        const matchDate =
          item.dateIso === d ||
          item.title.includes(d) ||
          item.title.includes(dSlash) ||
          item.subtitle.includes(d) ||
          item.subtitle.includes(dSlash) ||
          (item.detailSpecs || []).some((s) => s.value.includes(d) || s.value.includes(dSlash));
        if (!matchDate) return false;
      }

      return true;
    });
  }, [items, searchTerm, dateFilter]);

  if (!isOpen) return null;

  const currentCategory = CATEGORY_OPTIONS.find((c) => c.type === selectedType) || CATEGORY_OPTIONS[0];

  const handleConfirmPin = (itemToPin: ContextItem) => {
    if (!itemToPin) return;

    onSelectContext({
      type: itemToPin.type,
      id: itemToPin.id,
      label: itemToPin.title,
      meta: {
        categoryLabel: currentCategory.label,
        title: itemToPin.title,
        subtitle: itemToPin.subtitle,
        badge: itemToPin.badge,
        detailSpecs: itemToPin.detailSpecs,
      },
    });
    onClose();
  };

  const prefixForType = (type: string): string => {
    const map: Record<string, string> = {
      SERVICE: 'SRV',
      ORDER: 'SUB',
      REVIEW: 'REV',
      DISPUTE: 'DISP',
      SLOT: 'SLOT',
      EQUIPMENT: 'EQP',
      REFUND: 'REF',
      PAYOUT: 'PAYV',
    };
    return map[type] || 'SRV';
  };

  const handleManualPin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = manualIdInput.trim();
    if (!cleanId) return;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
      setManualIdError('Mã phải đúng định dạng UUID (ví dụ: 088d874c-a61e-4b1a-9f3e-1234567890ab).');
      return;
    }
    setManualIdError(null);
    const formattedCode = formatDisplayCode(cleanId, prefixForType(selectedType));
    onSelectContext({
      type: selectedType,
      id: cleanId,
      label: `#${formattedCode}`,
      meta: {
        categoryLabel: currentCategory.label,
        title: `#${formattedCode}`,
      },
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200/90 w-full max-w-lg overflow-hidden flex flex-col max-h-[84vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header: Title + Category Switcher + Close */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sky-600 shrink-0">{currentCategory.icon}</span>
            <h3 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
              {currentCategory.label}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Category Switcher */}
            <div className="relative">
              <select
                value={selectedType}
                onChange={(e) => {
                  setSelectedType(e.target.value as VendorContextType);
                  setSearchTerm('');
                  setDateFilter('');
                }}
                className="text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/70 border border-slate-200/80 rounded-lg px-2.5 py-1 pr-6 appearance-none cursor-pointer focus:outline-none"
                title="Chuyển danh mục"
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat.type} value={cat.type}>
                    {cat.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Date Filter Bar */}
        <div className="px-4 py-2.5 bg-slate-50/60 border-b border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={`Tìm ${currentCategory.label.toLowerCase()} theo tên, mã...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500 shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Lọc theo ngày"
              title="Lọc theo ngày"
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500 shadow-2xs cursor-pointer"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Xoá lọc ngày"
                aria-label="Xoá lọc ngày"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 min-h-[220px]">
          {isLoading ? (
            <div className="space-y-2 py-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse border border-slate-200/50" />
              ))}
            </div>
          ) : loadError ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-rose-600 text-xs font-medium">{loadError}</p>
              <button
                type="button"
                onClick={() => setReloadTick((t) => t + 1)}
                className="text-xs font-semibold text-sky-700 hover:text-sky-800 underline cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-slate-500 text-xs">
                Không tìm thấy {currentCategory.label.toLowerCase()} nào phù hợp.
              </p>
              {(searchTerm || dateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setDateFilter('');
                  }}
                  className="text-xs font-medium text-sky-700 hover:text-sky-800 underline cursor-pointer"
                >
                  Xoá bộ lọc
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredItems.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleConfirmPin(item)}
                  className="p-3 rounded-xl border border-slate-200/90 bg-white hover:border-sky-300 hover:bg-sky-50/30 transition-colors cursor-pointer flex flex-col gap-2 group shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5">
                        <h4 className="font-semibold text-slate-900 text-xs group-hover:text-sky-800 transition-colors">
                          {item.title}
                        </h4>
                        {item.badge && (
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                              item.badgeVariant === 'success'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/80'
                                : item.badgeVariant === 'warning'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">{item.subtitle}</p>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleConfirmPin(item);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-50 group-hover:bg-sky-600 text-sky-700 group-hover:text-white border border-sky-200/80 group-hover:border-transparent text-[11px] font-semibold shrink-0 transition-colors flex items-center gap-1 shadow-2xs"
                    >
                      <Paperclip className="w-3 h-3" />
                      <span>Ghim</span>
                    </button>
                  </div>

                  {/* Technical Specs Preview */}
                  {item.detailSpecs && item.detailSpecs.length > 0 && (
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-2 border-t border-slate-100 text-[10px]">
                      {item.detailSpecs.map((spec, i) => (
                        <div key={i} className="min-w-0">
                          <span className="text-slate-400 block">{spec.label}</span>
                          <span className="font-medium text-slate-700 truncate block">{spec.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Manual ID / Close */}
        <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowManualInput(!showManualInput)}
            className="text-[11px] text-slate-500 hover:text-slate-800 flex items-center gap-1 transition-colors cursor-pointer"
          >
            {showManualInput ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            <span>Nhập mã UUID thủ công</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer"
          >
            Đóng
          </button>
        </div>

        {/* Collapsible Manual Input */}
        {showManualInput && (
          <form onSubmit={handleManualPin} className="px-4 pb-3 pt-1 bg-slate-50/70 space-y-1.5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={manualIdInput}
                onChange={(e) => {
                  setManualIdInput(e.target.value);
                  if (manualIdError) setManualIdError(null);
                }}
                placeholder="Dán mã UUID (ví dụ: 088d874c-a61e-...)"
                className="flex-1 p-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500/20 focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={!manualIdInput.trim()}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-medium disabled:opacity-40 transition-colors cursor-pointer"
              >
                Ghim
              </button>
            </div>
            {manualIdError && (
              <p className="text-[11px] text-rose-600 font-medium">{manualIdError}</p>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
