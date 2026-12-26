import React, { useState, useRef, useEffect } from 'react';
import { Paperclip, ShoppingBag, Compass, ChevronRight, X, ArrowLeft, Search } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { orderService } from '../../services/orderService';
import { serviceCatalogService } from '../../services/serviceCatalogService';
import { formatDisplayCode } from '../../utils/displayCode';
import { resolveServicePromotion } from '../../utils/servicePromotion';
import { isFlashSaleActive } from '../../utils/flashSaleCountdown';

export interface CustomerPinnedContext {
  type: 'ORDER' | 'SERVICE';
  id: string;
  label: string;
  title?: string;
  subtitle?: string;
  imageUrl?: string;
  price?: number;
  code?: string;
}

interface CustomerContextPinButtonProps {
  pinned: CustomerPinnedContext | null;
  onPin: (ctx: CustomerPinnedContext | null) => void;
  language: 'vi' | 'en';
}

export const CustomerContextPinButton: React.FC<CustomerContextPinButtonProps> = ({
  pinned,
  onPin,
  language,
}) => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [isOpen, setIsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<'ORDER' | 'SERVICE' | null>(null);
  const [items, setItems] = useState<CustomerPinnedContext[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const isEn = language === 'en';

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveCategory(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const handleSelectCategory = async (cat: 'ORDER' | 'SERVICE') => {
    setActiveCategory(cat);
    setSearchQuery('');
    setLoadError(null);
    setIsLoading(true);
    try {
      if (cat === 'ORDER') {
        if (!isAuthenticated) {
          setItems([]);
          return;
        }
        const res = await orderService.getMyOrders(0, 30);
        const list = res?.content || [];
        const missingServiceIds = Array.from(
          new Set(
            list.flatMap((o) =>
              (o.items || o.subOrders || [])
                .filter((sub) => !sub.serviceName && sub.serviceId)
                .map((sub) => sub.serviceId)
            )
          )
        ).slice(0, 100);
        const serviceNameMap: Record<string, string> = {};
        const serviceImageMap: Record<string, string> = {};
        if (missingServiceIds.length > 0) {
          const srvRes = await serviceCatalogService
            .getServices({ ids: missingServiceIds, size: missingServiceIds.length })
            .catch(() => null);
          (srvRes?.content || []).forEach((s) => {
            serviceNameMap[s.id] = isEn && s.nameEn ? s.nameEn : s.name;
            if (s.primaryImageUrl) serviceImageMap[s.id] = s.primaryImageUrl;
          });
        }
        setItems(
          list.map((o) => {
            const subOrders = o.items || o.subOrders || [];
            const firstItem = subOrders[0];
            const resolvedServiceName =
              firstItem?.serviceName ||
              (firstItem?.serviceId ? serviceNameMap[firstItem.serviceId] : undefined) ||
              (isEn ? 'Marine Activity' : 'Trải nghiệm biển');
            const resolvedThumbnail =
              firstItem?.serviceThumbnail ||
              (firstItem?.serviceId ? serviceImageMap[firstItem.serviceId] : undefined);
            const extraCount = subOrders.length > 1 ? ` (+${subOrders.length - 1})` : '';
            const title = `${resolvedServiceName}${extraCount}`;
            const codeStr = `#${formatDisplayCode(o.id, 'ORD')}`;
            const amountStr = `${o.totalAmount?.toLocaleString('vi-VN') || 0} đ`;
            const subtitle = `${codeStr} • ${amountStr}`;

            return {
              type: 'ORDER',
              id: o.id,
              label: `${title} (${codeStr})`,
              title,
              subtitle,
              imageUrl: resolvedThumbnail,
              price: o.totalAmount,
              code: formatDisplayCode(o.id, 'ORD'),
            };
          })
        );
      } else {
        const res = await serviceCatalogService.getServices({ page: 0, size: 50 });
        const list = res?.content || [];
        setItems(
          list.map((s) => {
            const activeFs = (s.flashSales ?? []).filter((fs) => isFlashSaleActive(fs.endsAt));
            const promo = resolveServicePromotion({
              price: Number(s.price) || 0,
              flashSales: activeFs,
              vendorPromotions: s.vendorPromotions,
            });
            const effectivePrice = promo.effectivePrice;
            return {
              type: 'SERVICE',
              id: s.id,
              label: isEn && s.nameEn ? s.nameEn : s.name,
              title: isEn && s.nameEn ? s.nameEn : s.name,
              subtitle: s.address || (effectivePrice ? `${effectivePrice.toLocaleString('vi-VN')} đ` : undefined),
              imageUrl: s.primaryImageUrl,
              price: effectivePrice,
              code: formatDisplayCode(s.id, 'SRV'),
            };
          })
        );
      }
    } catch {
      setItems([]);
      setLoadError(isEn ? 'Could not load items. Please try again.' : 'Không thể tải dữ liệu. Vui lòng thử lại.');
    } finally {
      setIsLoading(false);
    }
  };

  const filteredItems = items.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (item.title || '').toLowerCase().includes(q) ||
      (item.label || '').toLowerCase().includes(q) ||
      (item.subtitle || '').toLowerCase().includes(q) ||
      (item.code || '').toLowerCase().includes(q)
    );
  });

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setActiveCategory(null);
        }}
        title={isEn ? 'Pin order or service' : 'Ghim đơn hàng hoặc dịch vụ'}
        aria-label={isEn ? 'Pin order or service' : 'Ghim đơn hàng hoặc dịch vụ'}
        className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
          pinned || isOpen
            ? 'bg-sky-50 border-sky-300 text-sky-700'
            : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50'
        }`}
      >
        <Paperclip className="w-4 h-4" />
      </button>

      {isOpen && (
        <div className="absolute bottom-full mb-2 left-0 z-50 w-72 sm:w-80 bg-white rounded-2xl border border-slate-200/90 shadow-xl overflow-hidden">
          {!activeCategory ? (
            <div className="p-1.5 space-y-0.5">
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => handleSelectCategory('ORDER')}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-slate-50 transition-colors cursor-pointer group"
                >
                  <div className="w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-sky-50 text-slate-600 group-hover:text-sky-700 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-900 flex-1">
                    {isEn ? 'My Orders' : 'Đơn hàng của tôi'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectCategory('SERVICE')}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-slate-50 transition-colors cursor-pointer group"
              >
                <div className="w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-sky-50 text-slate-600 group-hover:text-sky-700 flex items-center justify-center shrink-0">
                  <Compass className="w-4 h-4" />
                </div>
                <span className="text-xs font-semibold text-slate-900 flex-1">
                  {isEn ? 'Marine Services' : 'Dịch vụ / Tour biển'}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
          ) : (
            <div>
              <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setActiveCategory(null)}
                  className="text-xs font-semibold text-slate-700 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{activeCategory === 'ORDER' ? (isEn ? 'My Orders' : 'Đơn hàng') : (isEn ? 'Services' : 'Dịch vụ')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="px-2 py-1.5 border-b border-slate-100">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isEn ? 'Search...' : 'Tìm kiếm...'}
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="p-1.5 max-h-56 overflow-y-auto space-y-0.5">
                {isLoading ? (
                  <div className="space-y-1.5 p-1">
                    <div className="h-8 rounded-lg bg-slate-100" />
                    <div className="h-8 rounded-lg bg-slate-100" />
                  </div>
                ) : loadError ? (
                  <div className="text-center py-3 px-2 space-y-2">
                    <p className="text-[11px] text-rose-700">{loadError}</p>
                    <button
                      type="button"
                      onClick={() => activeCategory && void handleSelectCategory(activeCategory)}
                      className="px-3 h-7 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-800 cursor-pointer"
                    >
                      {isEn ? 'Retry' : 'Thử lại'}
                    </button>
                  </div>
                ) : filteredItems.length === 0 ? (
                  <p className="text-[11px] text-slate-500 text-center py-4">
                    {isEn ? 'No items found.' : 'Chưa có dữ liệu phù hợp.'}
                  </p>
                ) : (
                  filteredItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onPin(item);
                        setIsOpen(false);
                        setActiveCategory(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl text-left hover:bg-sky-50 transition-colors cursor-pointer group block"
                    >
                      {item.title ? (
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 group-hover:text-sky-900 truncate">
                            {item.title}
                          </p>
                          {item.subtitle && (
                            <p className="text-[11px] font-mono tabular-nums text-slate-500 group-hover:text-sky-700 truncate mt-0.5">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-slate-800 group-hover:text-sky-800 truncate block">
                          {item.label}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
