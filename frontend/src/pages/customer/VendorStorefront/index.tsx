import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { ArrowLeft, MapPin, Star, Award, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import {
  serviceCatalogService,
  type PublicVendorProfileDto,
} from '../../../services/serviceCatalogService';
import type { ServiceSummaryDto } from '../../../types/service';
import { useLanguageStore } from '../../../store/useLanguageStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { SEOHead } from '../../../components/common/SEOHead';
import { getCardThumbnailUrl, FALLBACK_CARD_IMAGE } from '../../../utils/imageOptimizer';
import { getTourUrl } from '../../../utils/seo';
import { flashSaleService, type ActiveFlashSaleItem } from '../../../services/flashSaleService';
import { isFlashSaleActive } from '../../../utils/flashSaleCountdown';
import { NotFoundPage } from '../../shared/NotFoundPage';

type SortOption = 'newest' | 'price_asc' | 'price_desc' | 'rating_desc';

const PAGE_SIZE = 12;

export function VendorStorefront() {
  const { vendorId } = useParams<{ vendorId: string }>();
  const { language } = useLanguageStore();
  const customerId = useAuthStore((state) => state.user?.id);
  const isEn = language === 'en';

  const [vendor, setVendor] = useState<PublicVendorProfileDto | null>(null);
  const [services, setServices] = useState<ServiceSummaryDto[]>([]);
  const [activeFlashSales, setActiveFlashSales] = useState<ActiveFlashSaleItem[]>([]);
  const [page, setPage] = useState<number>(0);
  const [totalElements, setTotalElements] = useState<number>(0);
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [prevVendorId, setPrevVendorId] = useState<string | undefined>(vendorId);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  if (prevVendorId !== vendorId) {
    setPrevVendorId(vendorId);
    setPage(0);
    setSortBy('newest');
  }

  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const fetchData = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!vendorId) {
      setLoadError(isEn ? 'Vendor ID is missing.' : 'Thiếu mã đối tác.');
      setIsLoading(false);
      return;
    }

    let active = true;
    setIsLoading(true);
    setLoadError(null);
    setNotFound(false);

    Promise.all([
      serviceCatalogService.getPublicVendorProfile(vendorId),
      serviceCatalogService.getPublicVendorServices(vendorId, {
        sortBy,
        page,
        size: PAGE_SIZE,
      }),
      flashSaleService.getActiveFlashSales().catch(() => [] as ActiveFlashSaleItem[]),
    ])
      .then(([profileRes, servicesRes, flashRes]) => {
        if (!active || customerId !== useAuthStore.getState().user?.id) return;
        setVendor(profileRes);
        setServices(servicesRes.content || []);
        setActiveFlashSales((flashRes || []).filter((fs) => isFlashSaleActive(fs.endTime)));
        setTotalElements(servicesRes.totalElements ?? servicesRes.total ?? 0);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (isAxiosError(error) && error.response?.status === 404) {
          setNotFound(true);
          return;
        }
        setLoadError(
          isEn
            ? 'Could not load partner storefront. Please try again.'
            : 'Không thể tải trang đối tác. Vui lòng thử lại.'
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [vendorId, sortBy, page, isEn, reloadNonce, customerId]);

  if (!isLoading && notFound) return <NotFoundPage resource="storefront" />;

  const totalPages = Math.max(1, Math.ceil(totalElements / PAGE_SIZE));
  const initials = (vendor?.businessName || 'DP')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || 'DP';

  const formatVnd = (amount: number) =>
    `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} ₫`;

  const badgeLabel =
    vendor?.badgeTier === 'TOP_RATED'
      ? isEn
        ? 'Top Rated'
        : 'Đánh giá cao'
      : vendor?.badgeTier === 'VERIFIED'
      ? isEn
        ? 'Verified Partner'
        : 'Đối tác xác thực'
      : null;

  return (
    <main className="min-h-screen bg-slate-50 pt-24 pb-20">
      <SEOHead
        title={vendor?.businessName ? `${vendor.businessName} | DANASEA` : 'Đối tác | DANASEA'}
        description={
          vendor?.address
            ? `${vendor.businessName} — ${vendor.address}`
            : 'Danh sách dịch vụ biển từ đối tác DANASEA'
        }
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <Link
          to="/search"
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isEn ? 'Back to search' : 'Quay lại tìm kiếm'}</span>
        </Link>

        {isLoading ? (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-slate-200/80 p-6 flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-slate-200/80 shrink-0" />
              <div className="space-y-2.5 flex-1">
                <div className="h-6 w-64 rounded bg-slate-200/80" />
                <div className="h-4 w-48 rounded bg-slate-100" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden">
                  <div className="aspect-[4/3] bg-slate-200/80" />
                  <div className="p-4 space-y-2">
                    <div className="h-4 w-3/4 rounded bg-slate-200/80" />
                    <div className="h-3.5 w-1/2 rounded bg-slate-100" />
                    <div className="h-5 w-1/3 rounded bg-slate-200/70" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-white border border-rose-200/80 p-12 text-center space-y-4">
            <p className="text-sm font-semibold text-slate-900">{loadError}</p>
            <button
              type="button"
              onClick={fetchData}
              className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{isEn ? 'Retry' : 'Thử lại'}</span>
            </button>
          </div>
        ) : vendor ? (
          <>
            {/* Vendor Profile Header */}
            <section className="rounded-2xl bg-white border border-slate-200/80 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-start sm:items-center gap-4 min-w-0">
                <div className="w-16 h-16 rounded-full bg-sky-50 text-sky-700 font-bold text-xl flex items-center justify-center shrink-0 border border-sky-200/80 select-none">
                  {initials}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight truncate">
                      {vendor.businessName}
                    </h1>
                    {badgeLabel && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-200/80 text-xs font-semibold shrink-0">
                        <Award className="w-3.5 h-3.5" />
                        <span>{badgeLabel}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 flex-wrap text-sm text-slate-600">
                    {vendor.vendorCode && (
                      <span className="font-mono text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                        {vendor.vendorCode}
                      </span>
                    )}
                    {vendor.ratingCount != null && vendor.ratingCount > 0 && vendor.ratingAvg != null && (
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 tabular-nums">
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                        <span>{Number(vendor.ratingAvg).toFixed(1)}</span>
                        <span className="font-normal text-slate-500">({vendor.ratingCount})</span>
                      </span>
                    )}
                    {vendor.address && (
                      <span className="inline-flex items-center gap-1 text-slate-600 truncate max-w-md">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{vendor.address}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="shrink-0 text-left sm:text-right">
                <p className="text-xs font-medium text-slate-500">
                  {isEn ? 'Active services' : 'Dịch vụ đang mở'}
                </p>
                <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {vendor.activeServicesCount}
                </p>
              </div>
            </section>

            {/* Sort Bar */}
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">
                {isEn ? 'Services' : 'Danh sách dịch vụ'}
              </h2>

              <div className="flex items-center gap-2">
                <label htmlFor="vendor-sort" className="text-xs font-semibold text-slate-600">
                  {isEn ? 'Sort by' : 'Sắp xếp'}
                </label>
                <select
                  id="vendor-sort"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as SortOption);
                    setPage(0);
                  }}
                  className="h-9 px-3 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-800 focus:outline-none focus:border-sky-500 cursor-pointer"
                >
                  <option value="newest">{isEn ? 'Newest' : 'Mới nhất'}</option>
                  <option value="price_asc">{isEn ? 'Price: Low to High' : 'Giá thấp đến cao'}</option>
                  <option value="price_desc">{isEn ? 'Price: High to Low' : 'Giá cao đến thấp'}</option>
                  <option value="rating_desc">{isEn ? 'Highest Rated' : 'Đánh giá cao nhất'}</option>
                </select>
              </div>
            </div>

            {/* Services Grid */}
            {services.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200/80 p-12 text-center space-y-2">
                <p className="text-sm font-bold text-slate-800">
                  {isEn ? 'No active services yet' : 'Đối tác chưa có dịch vụ nào đang mở bán'}
                </p>
                <Link
                  to="/search"
                  className="inline-flex items-center justify-center mt-2 px-4 h-9 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                >
                  {isEn ? 'Browse other experiences' : 'Khám phá trải nghiệm khác'}
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {services.map((svc) => {
                  const matchedFs = activeFlashSales.find(
                    (fs) => String(fs.serviceId) === String(svc.id) && fs.salePrice > 0
                  );
                  const basePrice = Number(svc.price) || 0;
                  const promoPrice =
                    matchedFs
                      ? matchedFs.salePrice
                      : svc.promotionalPrice != null && svc.promotionalPrice > 0 && svc.promotionalPrice < basePrice
                      ? svc.promotionalPrice
                      : basePrice;
                  const originalPrice =
                    matchedFs && matchedFs.originalPrice > matchedFs.salePrice
                      ? matchedFs.originalPrice
                      : promoPrice < basePrice
                      ? basePrice
                      : null;
                  const discountPct = matchedFs?.discountPercentage ?? (originalPrice ? Math.round(((originalPrice - promoPrice) / originalPrice) * 100) : 0);

                  return (
                    <Link
                      key={svc.id}
                      to={getTourUrl(svc)}
                      className="group bg-white rounded-2xl border border-slate-200/80 hover:border-sky-400 transition-colors overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                        <img
                          src={getCardThumbnailUrl(svc.primaryImageUrl || FALLBACK_CARD_IMAGE)}
                          alt={svc.name}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_CARD_IMAGE;
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                        />
                        {discountPct > 0 && (
                          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-orange-700 text-white text-xs font-bold tabular-nums">
                            -{discountPct}%
                          </span>
                        )}
                      </div>

                      <div className="p-4 flex flex-col flex-1 gap-2">
                        <h3 className="text-base font-bold text-slate-900 line-clamp-2 leading-snug">
                          {svc.name}
                        </h3>

                        {svc.address && (
                          <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                            <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">{svc.address}</span>
                          </p>
                        )}

                        <div className="mt-auto pt-2 flex items-center justify-between gap-2 border-t border-slate-100">
                          <div className="flex flex-col leading-tight">
                            {originalPrice && (
                              <span className="text-[11px] text-slate-400 line-through font-mono tabular-nums">
                                {formatVnd(originalPrice)}
                              </span>
                            )}
                            <span className="text-base font-extrabold text-sky-700 font-mono tabular-nums">
                              {formatVnd(promoPrice)}
                            </span>
                          </div>

                          {svc.reviewCount > 0 && svc.averageRating > 0 && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 tabular-nums">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                              <span>{Number(svc.averageRating).toFixed(1)}</span>
                              <span className="text-slate-500 font-normal">({svc.reviewCount})</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={page === 0}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:border-sky-400 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{isEn ? 'Prev' : 'Trước'}</span>
                </button>
                <span className="text-sm font-mono tabular-nums text-slate-600 px-3">
                  {page + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={page >= totalPages - 1}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:border-sky-400 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <span>{isEn ? 'Next' : 'Sau'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
