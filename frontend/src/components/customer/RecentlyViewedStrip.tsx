import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguageStore } from '../../store/useLanguageStore';
import {
  serviceCatalogService,
  type RecentlyViewedItemDto,
} from '../../services/serviceCatalogService';
import { getCardThumbnailUrl, FALLBACK_CARD_IMAGE } from '../../utils/imageOptimizer';
import { getTourUrl } from '../../utils/seo';

export function RecentlyViewedStrip() {
  const { language } = useLanguageStore();
  const [items, setItems] = useState<RecentlyViewedItemDto[]>([]);

  useEffect(() => {
    let active = true;
    serviceCatalogService
      .getRecentlyViewed()
      .then((res) => {
        if (!active || !Array.isArray(res)) return;
        setItems(res.slice(0, 6));
      })
      .catch(() => {
        // Hide strip silently on home when no session data or endpoint unavailable
        if (active) setItems([]);
      });
    return () => {
      active = false;
    };
  }, [language]);

  if (items.length === 0) return null;

  return (
    <section data-ui="recently-viewed-strip" className="space-y-5">
      <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
        {language === 'en' ? 'Recently Viewed' : 'Đã xem gần đây'}
      </h2>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {items.map((item) => (
          <Link
            key={item.id || item.serviceId}
            to={getTourUrl({ id: item.serviceId })}
            className="group bg-white rounded-2xl border border-slate-200/80 hover:border-sky-400 transition-colors overflow-hidden flex flex-col"
          >
            <div className="aspect-[16/10] w-full overflow-hidden bg-slate-100">
              <img
                src={getCardThumbnailUrl(item.primaryImageUrl || FALLBACK_CARD_IMAGE)}
                alt={item.serviceName}
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_CARD_IMAGE;
                }}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
              />
            </div>
            <div className="p-3">
              <p className="text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
                {item.serviceName}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
