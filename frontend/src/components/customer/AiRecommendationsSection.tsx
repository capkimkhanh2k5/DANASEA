import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Star, Tag, Zap, AlertCircle, RotateCcw } from 'lucide-react';
import { aiService, type AiDiscoveryResult } from '../../services/aiService';
import { useAuthStore } from '../../store/useAuthStore';
import type { ServiceSummaryDto } from '../../types/service';
import { ExploreCarouselDeck } from './ExploreCarouselDeck';
import { getCardThumbnailUrl, FALLBACK_CARD_IMAGE } from '../../utils/imageOptimizer';
import { resolveServicePromotion } from '../../utils/servicePromotion';
import { getTourUrl } from '../../utils/seo';

interface AiRecommendationsSectionProps {
  language: 'vi' | 'en';
  catalogServices?: ServiceSummaryDto[];
}

export function AiRecommendationsSection({
  language,
  catalogServices = [],
}: AiRecommendationsSectionProps) {
  const isEn = language === 'en';
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [result, setResult] = useState<AiDiscoveryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const catalogById = useMemo(() => {
    const map = new Map<string, ServiceSummaryDto>();
    catalogServices.forEach((s) => map.set(s.id, s));
    return map;
  }, [catalogServices]);

  const loadRecommendations = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await aiService.getRecommendations({
        limit: 8,
        useSavedPreferences: true,
      });
      setResult(data);
    } catch {
      setError(
        isEn
          ? 'Unable to load personalized recommendations.'
          : 'Không thể tải gợi ý trải nghiệm lúc này.'
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isEn]);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  if (!isAuthenticated) return null;

  if (loading) {
    return (
      <section className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 mb-16">
        <div className="h-8 w-60 rounded-lg bg-slate-200 animate-pulse mb-6" />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="rounded-2xl bg-slate-50 overflow-hidden">
              <div className="aspect-[16/11] bg-slate-200 animate-pulse" />
              <div className="p-3.5 space-y-2">
                <div className="h-4 w-4/5 rounded bg-slate-200 animate-pulse" />
                <div className="h-3.5 w-1/2 rounded bg-slate-100 animate-pulse" />
                <div className="h-4 w-2/3 rounded bg-slate-200/80 animate-pulse mt-3" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 mb-16">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 flex items-center justify-between gap-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadRecommendations()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 font-semibold text-xs hover:bg-rose-100 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isEn ? 'Retry' : 'Thử lại'}</span>
          </button>
        </div>
      </section>
    );
  }

  if (!result || result.candidates.length === 0) {
    return null;
  }

  return (
    <ExploreCarouselDeck
      title={isEn ? 'Recommended for you' : 'Gợi ý phù hợp với bạn'}
      viewAllLink="/search"
      items={result.candidates}
      renderItem={(cand) => {
        const svc = cand.service;
        const catalogSvc = catalogById.get(svc.id);
        const rawImage = catalogSvc?.primaryImageUrl;
        const imageUrl = rawImage
          ? getCardThumbnailUrl(rawImage)
          : FALLBACK_CARD_IMAGE;
        const displayName =
          (isEn && catalogSvc?.nameEn) || catalogSvc?.name || svc.name;
        const location =
          catalogSvc?.address || svc.address || 'Đà Nẵng';
        const basePrice =
          catalogSvc?.price ??
          cand.minimumPartyTotal ??
          svc.options?.[0]?.partyTotal ??
          svc.options?.[0]?.unitPrice ??
          0;
        const promo = catalogSvc
          ? resolveServicePromotion(catalogSvc)
          : {
              effectivePrice: basePrice,
              strikethroughPrice: null,
              flashSalePercent: 0,
              bestVendorVoucher: null,
            };
        const rating = Number(catalogSvc?.averageRating ?? svc.averageRating ?? 0);
        const reviewCount = Number(catalogSvc?.reviewCount ?? svc.reviewCount ?? 0);

        return (
          <Link
            to={getTourUrl(catalogSvc ?? { id: svc.id })}
            className="group flex-1 flex flex-col bg-slate-50 hover:bg-slate-100 rounded-2xl overflow-hidden transition-colors justify-between"
          >
            <div className="relative aspect-[16/11] overflow-hidden bg-slate-100">
              <img
                src={imageUrl}
                alt={displayName}
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_CARD_IMAGE;
                }}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
              />
              {promo.flashSalePercent > 0 && (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600/95 text-white text-[11px] font-extrabold shadow-xs">
                  <Zap className="w-3 h-3 fill-amber-300 text-amber-300" />
                  -{promo.flashSalePercent}%
                </span>
              )}
            </div>

            <div className="p-3.5 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-[13px] sm:text-sm text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-2 leading-snug text-balance">
                  {displayName}
                </h3>
                <p className="text-[13px] text-slate-500 mt-1 line-clamp-1">
                  {location}
                </p>
                {promo.bestVendorVoucher && (
                  <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                    <Tag className="w-3 h-3 text-amber-600 shrink-0" />
                    <span className="truncate">
                      {isEn
                        ? promo.bestVendorVoucher.shortLabelEn
                        : promo.bestVendorVoucher.shortLabelVi}
                    </span>
                  </span>
                )}
              </div>

              <div className="mt-auto pt-3 flex items-center justify-between gap-2">
                {reviewCount > 0 && rating > 0 ? (
                  <div className="flex items-center gap-1 text-[13px] font-bold text-slate-800">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>{rating.toFixed(1)}</span>
                    <span className="text-slate-500 font-normal">({reviewCount})</span>
                  </div>
                ) : (
                  <span className="text-[12px] text-slate-400">
                    {isEn ? 'New' : 'Mới'}
                  </span>
                )}
                <div className="text-right">
                  {promo.strikethroughPrice && (
                    <span className="block text-[11px] text-slate-500 line-through tabular-nums leading-none">
                      {promo.strikethroughPrice.toLocaleString('vi-VN')} ₫
                    </span>
                  )}
                  <span className="text-[13px] font-bold text-[#991b1b] tabular-nums">
                    {Number(promo.effectivePrice).toLocaleString('vi-VN')} ₫
                  </span>
                </div>
              </div>
            </div>
          </Link>
        );
      }}
    />
  );
}
