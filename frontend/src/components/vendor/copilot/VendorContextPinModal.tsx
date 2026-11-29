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
import { DEMO_EQUIPMENT_DATA } from '../../../data/demoEquipmentMap';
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

// Fallback authoritative demo items directly grounded in DB_Demo/
const FALLBACK_DEMO_ITEMS: Record<VendorContextType, ContextItem[]> = {
  ORDER: [
    {
      id: '00020000-0000-0000-0000-000000000001',
      type: 'ORDER',
      title: 'Đơn #00020000 – Nguyễn Hoàng Long',
      subtitle: 'Mô tô nước – Danabeach • 1,170,000 đ',
      badge: 'Hoàn thành',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Dịch vụ', value: 'Mô tô nước – Danabeach' },
        { label: 'Khách hàng', value: 'Nguyễn Hoàng Long (0912345678)' },
        { label: 'Thời gian đặt', value: '08:15 ngày 24/10/2026' },
        { label: 'Thời gian ca', value: '09:30 - 10:30 ngày 25/10/2026' },
        { label: 'Số lượng', value: '2 vé' },
        { label: 'Thanh toán', value: '1,170,000 đ (VNPAY)' },
      ],
    },
    {
      id: '00020000-0000-0000-0000-000000000002',
      type: 'ORDER',
      title: 'Đơn #00020002 – Trần Thu Hà',
      subtitle: 'Dù bay trên biển – Danabeach • 800,000 đ',
      badge: 'Hoàn thành',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Dịch vụ', value: 'Dù bay trên biển – Danabeach' },
        { label: 'Khách hàng', value: 'Trần Thu Hà (0905111222)' },
        { label: 'Thời gian đặt', value: '08:20 ngày 24/10/2026' },
        { label: 'Thời gian ca', value: '09:30 - 10:30 ngày 25/10/2026' },
        { label: 'Số lượng', value: '1 vé' },
        { label: 'Thanh toán', value: '800,000 đ (MoMo)' },
      ],
    },
  ],
  SERVICE: [
    {
      id: '088d874c-a61e-5b58-a7a9-497f32a56901',
      type: 'SERVICE',
      title: 'Mô tô nước – Danabeach',
      subtitle: 'Thể thao biển • 500,000 đ • 30 phút',
      badge: 'Đang mở bán',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Phân loại', value: 'Thể thao cảm giác mạnh' },
        { label: 'Thời lượng', value: '30 phút / ca' },
        { label: 'Sức chứa', value: '2 người / lượt' },
        { label: 'Đánh giá', value: '5.0 sao (14 đánh giá)' },
      ],
    },
    {
      id: '3758c297-54ff-5887-89bd-62220227570b',
      type: 'SERVICE',
      title: 'Dù bay trên biển – Danabeach',
      subtitle: 'Hoạt động bay biển • 800,000 đ • 45 phút',
      badge: 'Đang mở bán',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Phân loại', value: 'Thể thao trên không' },
        { label: 'Thời lượng', value: '45 phút / ca' },
        { label: 'Sức chứa', value: '1 - 2 người / lượt' },
        { label: 'Đánh giá', value: '4.9 sao (8 đánh giá)' },
      ],
    },
  ],
  REVIEW: [
    {
      id: '66666666-6666-6666-6666-000000000001',
      type: 'REVIEW',
      title: 'Đánh giá 5 sao – Nguyễn Hoàng Long',
      subtitle: 'Nước biển Đà Nẵng mùa này trong vắt, lặn ngắm cá bơi rất thích...',
      badge: 'Đã phản hồi',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Điểm số', value: '5/5 sao' },
        { label: 'Dịch vụ', value: 'Mô tô nước – Danabeach' },
        { label: 'Thời gian', value: '2026-10-25' },
      ],
    },
    {
      id: '66666666-6666-6666-6666-000000000002',
      type: 'REVIEW',
      title: 'Đánh giá 5 sao – Trần Thu Hà',
      subtitle: 'Dịch vụ cực kỳ chuyên nghiệp, hướng dẫn viên 1 kèm 1 an toàn...',
      badge: 'Chưa phản hồi',
      badgeVariant: 'warning',
      detailSpecs: [
        { label: 'Điểm số', value: '5/5 sao' },
        { label: 'Dịch vụ', value: 'Dù bay trên biển – Danabeach' },
        { label: 'Thời gian', value: '2026-10-26' },
      ],
    },
  ],
  DISPUTE: [
    {
      id: '77777777-7777-7777-7777-777777777701',
      type: 'DISPUTE',
      title: 'Khiếu nại #77777777 – Không đúng mô tả',
      subtitle: 'Đơn #00020015 • Yêu cầu hoàn 100% tiền vé',
      badge: 'Đã hoàn tiền',
      badgeVariant: 'neutral',
      detailSpecs: [
        { label: 'Lý do', value: 'SERVICE_NOT_AS_DESCRIBED' },
        { label: 'Trạng thái', value: 'RESOLVED_REFUND' },
        { label: 'Số tiền tranh chấp', value: '500,000 đ' },
      ],
    },
    {
      id: '77777777-7777-7777-7777-777777777702',
      type: 'DISPUTE',
      title: 'Khiếu nại #77777778 – Hoãn giờ do thời tiết',
      subtitle: 'Đơn #00020022 • Yêu cầu dời lịch',
      badge: 'Đã hòa giải',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Lý do', value: 'WEATHER_CANCELLATION' },
        { label: 'Trạng thái', value: 'RESOLVED_PARTIAL' },
        { label: 'Phương án', value: 'Dời sang ca sáng hôm sau' },
      ],
    },
  ],
  SLOT: [
    {
      id: '5e068a90-a8d3-5194-b2f6-d37dca987121',
      type: 'SLOT',
      title: 'Ca 08:30 – 09:30 • Mô tô nước',
      subtitle: 'Đã đặt 2/4 chỗ • Trạng thái: Mở',
      badge: 'OPEN',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Giờ vận hành', value: '08:30 - 09:30' },
        { label: 'Dịch vụ', value: 'Mô tô nước – Danabeach' },
        { label: 'Sức chứa', value: '4 chỗ (Đã đặt: 2)' },
      ],
    },
    {
      id: '3ab9e274-fba3-5c18-b9ab-43a52d48c7a0',
      type: 'SLOT',
      title: 'Ca 09:00 – 10:00 • Dù bay biển',
      subtitle: 'Đã đặt 1/2 chỗ • Trạng thái: Mở',
      badge: 'OPEN',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Giờ vận hành', value: '09:00 - 10:00' },
        { label: 'Dịch vụ', value: 'Dù bay trên biển – Danabeach' },
        { label: 'Sức chứa', value: '2 chỗ (Đã đặt: 1)' },
      ],
    },
  ],
  EQUIPMENT: [
    {
      id: 'e1010000-0000-0000-0000-000000000004',
      type: 'EQUIPMENT',
      title: 'Mô tô nước Yamaha WaveRunner #01',
      subtitle: 'Nhóm: JET_SKI • Sức chứa 2 người',
      badge: 'Hoạt động tốt',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Mã thiết bị', value: 'EQ-JET-01' },
        { label: 'Tương thích', value: 'Mô tô nước – Danabeach' },
        { label: 'Lần bảo dưỡng gần nhất', value: '2026-11-05' },
      ],
    },
    {
      id: 'e1010000-0000-0000-0000-000000000005',
      type: 'EQUIPMENT',
      title: 'Cano kéo phao chuối 150HP #01',
      subtitle: 'Nhóm: SPEEDBOAT • Sức chứa 8 người',
      badge: 'Hoạt động tốt',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Mã thiết bị', value: 'EQ-BOAT-150' },
        { label: 'Tương thích', value: 'Dù bay & Phao chuối' },
        { label: 'Hạn kiểm định', value: '2027-02-15' },
      ],
    },
  ],
  REFUND: [
    {
      id: '00050000-0000-0000-0000-000000000001',
      type: 'REFUND',
      title: 'Hoàn tiền đơn #00020041 – 140,000 đ',
      subtitle: 'Lý do: Khách hủy đúng hạn 24h • MoMo',
      badge: 'Đã hoàn tất',
      badgeVariant: 'neutral',
      detailSpecs: [
        { label: 'Mã hoàn tiền', value: 'REF-00050000' },
        { label: 'Tỷ lệ hoàn', value: '100% (140,000 đ)' },
        { label: 'Kênh chi trả', value: 'MoMo E-Wallet' },
      ],
    },
  ],
  PAYOUT: [
    {
      id: '00090000-0000-0000-0000-000000000001',
      type: 'PAYOUT',
      title: 'Rút tiền 1,170,000 đ – VNPAY Bến bãi',
      subtitle: 'Kỳ đối soát tuần 42 • Trạng thái: Đã chuyển',
      badge: 'Đã thanh toán',
      badgeVariant: 'success',
      detailSpecs: [
        { label: 'Mã yêu cầu', value: 'PAY-00090000' },
        { label: 'Số tiền thực nhận', value: '1,170,000 đ' },
        { label: 'Tài khoản nhận', value: 'Vietcombank ****9882' },
      ],
    },
    {
      id: '00090000-0000-0000-0000-000000000010',
      type: 'PAYOUT',
      title: 'Rút tiền 585,000 đ – Doanh thu ngày',
      subtitle: 'Kỳ đối soát ngày 20/11 • Trạng thái: Chờ xử lý',
      badge: 'Chờ duyệt',
      badgeVariant: 'warning',
      detailSpecs: [
        { label: 'Mã yêu cầu', value: 'PAY-00090010' },
        { label: 'Số tiền', value: '585,000 đ' },
        { label: 'Ngày yêu cầu', value: '2026-11-20' },
      ],
    },
  ],
};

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
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualIdInput, setManualIdInput] = useState('');

  // Sync initial type when opened
  useEffect(() => {
    if (isOpen) {
      setSelectedType(initialType);
      setSearchTerm('');
      setDateFilter('');
      setManualIdInput('');
      setShowManualInput(false);
    }
  }, [isOpen, initialType]);

  // Load live data with defensive fallback to authoritative DB_Demo
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    setIsLoading(true);

    const loadData = async () => {
      try {
        let loaded: ContextItem[] = [];

        switch (selectedType) {
          case 'SERVICE': {
            const res = await vendorService.getMyServices().catch(() => []);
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
                  { label: 'Địa điểm', value: s.locationName || s.address || 'Đà Nẵng' },
                ],
              }));
            }
            break;
          }
          case 'ORDER': {
            const res = await vendorOrderService.getVendorOrders(0, 50).catch(() => null);
            if (res && res.content && res.content.length > 0) {
              loaded = res.content.map((o) => {
                const specs = [
                  { label: 'Mã đơn', value: `#${formatDisplayCode(o.id, 'SUB')}` },
                  { label: 'Khách hàng', value: `${o.customerName || 'Khách đặt'} (${o.customerPhone || 'N/A'})` },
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
            const res = await reviewService.getVendorReviews(0, 50).catch(() => null);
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
                  { label: 'Dịch vụ', value: r.serviceName || 'Dịch vụ biển' },
                ],
              }));
            }
            break;
          }
          case 'DISPUTE': {
            const res = await disputeService.getVendorDisputes('ALL', 0, 50).catch(() => null);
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
            const res = await vendorEquipmentService.getEquipment().catch(() => []);
            const valid = res && res.length > 0 ? res : DEMO_EQUIPMENT_DATA;
            loaded = valid.map((e) => ({
              id: e.id,
              type: 'EQUIPMENT',
              title: e.name,
              subtitle: `Nhóm: ${e.compatibilityGroup} • Sức chứa ${e.capacity} người`,
              badge: 'Hoạt động tốt',
              badgeVariant: 'success',
              detailSpecs: [
                { label: 'Mã thiết bị', value: `#${formatDisplayCode(e.id, 'EQP')}` },
                { label: 'Nhóm tàu bè', value: e.compatibilityGroup },
                { label: 'Sức tải', value: `${e.capacity} người` },
              ],
            }));
            break;
          }
          case 'SLOT': {
            const services = await vendorService.getMyServices().catch(() => []);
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
            const res = await vendorAiService.getCopilotRefunds(50).catch(() => []);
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
                  { label: 'Lý do', value: rf.reason || 'N/A' },
                  { label: 'Trạng thái', value: rf.status },
                ],
              }));
            }
            break;
          }
          case 'PAYOUT': {
            const res = await vendorPayoutService.getPayoutRequests('ALL', 0, 50).catch(() => null);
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

        // If API returned nothing or offline, ground strictly in DB_Demo authoritative fallbacks
        if (loaded.length === 0) {
          loaded = FALLBACK_DEMO_ITEMS[selectedType] || [];
        }

        if (isMounted) {
          setItems(loaded);
          setIsLoading(false);
        }
      } catch (err) {
        console.error('[VendorContextPinModal] Fetch failed:', err);
        if (isMounted) {
          const fallback = FALLBACK_DEMO_ITEMS[selectedType] || [];
          setItems(fallback);
          setIsLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [isOpen, selectedType]);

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
    if (!manualIdInput.trim()) return;
    const cleanId = manualIdInput.trim();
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
          <form onSubmit={handleManualPin} className="px-4 pb-3 pt-1 bg-slate-50/70 flex items-center gap-2">
            <input
              type="text"
              value={manualIdInput}
              onChange={(e) => setManualIdInput(e.target.value)}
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
          </form>
        )}
      </div>
    </div>
  );
};
