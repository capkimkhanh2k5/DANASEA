import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Star,
  MapPin,
  Calendar,
  Compass,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import { useWishlistStore } from "../../../store/useWishlistStore";
import { useLanguageStore } from "../../../store/useLanguageStore";
import { serviceCatalogService } from "../../../services/serviceCatalogService";
import type { ServiceSummaryDto } from "../../../types/service";
import { categoryService } from "../../../services/categoryService";
import type { CategoryDto } from "../../../types/category";
import { wishlistPrice } from "../../../utils/customerRules";
import { getTourUrl } from "../../../utils/seo";

interface WishlistItem {
  id: string;
  slug?: string;
  name: string;
  nameEn?: string;
  categoryId?: string;
  locationName: string;
  price?: number;
  originalPrice?: number;
  imageUrl: string;
  rating: number;
}

function flattenCategories(categories: CategoryDto[]): CategoryDto[] {
  return categories.flatMap(cat => [cat, ...flattenCategories(cat.children ?? [])]);
}
export function Wishlist() {
  const navigate = useNavigate();
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const { wishlistIds, serverItems, removeFromWishlist } = useWishlistStore();
  const [catalogServices, setCatalogServices] = useState<ServiceSummaryDto[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);

  // CustomerLayout syncs the wishlist. Identical sync responses need no catalog refetch.
  const savedIds = wishlistIds.join(',');

  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    let active = true;
    categoryService.getCategories().then(data => {
      if (active) setCategories([...new Map(flattenCategories(data).map(c => [c.id, c])).values()]);
    }).catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, [language]);

  useEffect(() => {
    let active = true;
    async function loadSaved() {
      setIsLoadingCatalog(true);
      const services: ServiceSummaryDto[] = [];
      const ids = savedIds.split(',').filter(id => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id));
      for (let i = 0; active && i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50);
        const page = await serviceCatalogService.getServices({ ids: batch, size: batch.length }).catch(() => null);
        services.push(...(page?.content ?? []));
      }
      if (active) {
        setClock(Date.now());
        setCatalogServices(services);
        setIsLoadingCatalog(false);
      }
    }
    void loadSaved();
    return () => { active = false; };
  }, [savedIds, language]);

  useEffect(() => {
    const nextChange = Math.min(...catalogServices.flatMap(service =>
      (service.flashSales ?? []).flatMap(s => [Date.parse(s.startsAt), Date.parse(s.endsAt)])
    ).filter(time => time > clock));
    if (!Number.isFinite(nextChange)) return;
    const timer = window.setTimeout(() => setClock(Date.now()),
      Math.min(2147483647, Math.max(0, nextChange - Date.now())));
    return () => window.clearTimeout(timer);
  }, [catalogServices, clock]);
  
  // State for active filter
  const [activeFilter, setActiveFilter] = useState("all");

  // Single-row horizontal scroll navigation
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 4);
  }, []);

  useEffect(() => {
    checkScroll();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll);
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [checkScroll, categories]);

  const handleScroll = (direction: 'left' | 'right') => {
    if (!scrollRef.current) return;
    const distance = 280;
    scrollRef.current.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  const wishlist = useMemo<WishlistItem[]>(() => {
    const catalog = new Map(catalogServices.map(service => [service.id, service]));
    const saved = new Map(serverItems.map(item => [item.serviceId, item]));
    return wishlistIds.map(id => {
      const service = catalog.get(id);
      const fallback = saved.get(id);
      return {
        id,
        slug: service?.slug,
        name: service?.name || fallback?.serviceName || (isEn ? "Saved service" : "Dịch vụ đã lưu"),
        nameEn: service?.nameEn,
        categoryId: service?.categoryId ?? undefined,
        locationName: service?.address || 'Đà Nẵng',
        ...wishlistPrice(service, clock),
        imageUrl: service?.primaryImageUrl || fallback?.primaryImageUrl || '',
        rating: Number(service?.averageRating?.toFixed(1) ?? 0),
      };
    });
  }, [catalogServices, serverItems, wishlistIds, clock, isEn]);

  const handleRemove = (e: React.MouseEvent, item: WishlistItem) => {
    e.stopPropagation();
    removeFromWishlist(item.id, item.name);
  };

  const handleBook = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    navigate(`/tour/${id}`);
  };

  // Compute filtered wishlist
  const filteredWishlist = useMemo(() => {
    if (!categories.some(cat => cat.id === activeFilter)) return wishlist;
    return wishlist.filter(item => item.categoryId === activeFilter);
  }, [wishlist, activeFilter, categories]);

  return (
    <main className="w-full pt-20 bg-white min-h-[calc(100vh-80px)] flex-1">
      <div className="flex flex-col w-full">
        {/* Main Content Container - Airbnb Max Width 1280px */}
        <section className="max-w-[1280px] mx-auto w-full px-4 sm:px-6 lg:px-8 py-8">
          {/* Header & Category Strip Section */}
          <div className="flex flex-col gap-5 mb-8">
            {/* Navigation Breadcrumb */}
            <div className="flex items-center gap-2 text-[13px] text-slate-500 font-medium">
              <button 
                onClick={() => navigate('/profile')} 
                className="hover:text-slate-900 transition-colors cursor-pointer bg-transparent border-0 p-0 flex items-center gap-1 text-slate-600 font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isEn ? 'Your Account' : 'Tài khoản của bạn'}</span>
              </button>
              <span className="text-slate-300">/</span>
              <span className="text-slate-900 font-semibold">{isEn ? 'Saved Wishlist' : 'Danh sách tour đã lưu'}</span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
              <div>
                <h1 className="text-2xl sm:text-[28px] font-bold text-slate-900 tracking-tight">
                  {isEn ? 'Your Wishlist' : 'Danh sách yêu thích'}
                </h1>
              </div>
            </div>

            {/* Quick Category Strip - Airbnb clean line style */}
            <div className="relative w-full flex items-center group">
              {/* Left Scroll Button */}
              {canScrollLeft && (
                <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center pr-2 bg-white/90">
                  <button
                    type="button"
                    onClick={() => handleScroll('left')}
                    aria-label="Cuộn sang trái"
                    className="w-8 h-8 rounded-full bg-white shadow-sm border border-slate-200 text-slate-700 hover:text-slate-900 hover:border-slate-400 flex items-center justify-center transition-all cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Scrollable Category Tabs */}
              <div
                ref={scrollRef}
                className="flex items-center gap-2 overflow-x-auto py-1 scroll-smooth flex-nowrap w-full scrollbar-none"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                {[{ id: 'all', name: 'Tất cả', nameEn: 'All' }, ...categories].map((cat) => {
                  const isActive = activeFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveFilter(cat.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? "bg-slate-900 text-white shadow-xs"
                          : "bg-slate-50 text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/80"
                      }`}
                    >
                      {isEn ? cat.nameEn || cat.name : cat.name}
                    </button>
                  );
                })}
              </div>

              {/* Right Scroll Button */}
              {canScrollRight && (
                <div className="absolute right-0 top-0 bottom-0 z-10 flex items-center pl-2 bg-white/90">
                  <button
                    type="button"
                    onClick={() => handleScroll('right')}
                    aria-label="Cuộn sang phải"
                    className="w-8 h-8 rounded-full bg-white shadow-sm border border-slate-200 text-slate-700 hover:text-slate-900 hover:border-slate-400 flex items-center justify-center transition-all cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Active Wishlist Grid - Airbnb Property Cards */}
          {isLoadingCatalog && wishlistIds.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="flex flex-col bg-white rounded-2xl overflow-hidden border border-slate-200/80 shadow-xs animate-pulse">
                  <div className="w-full aspect-[4/3] bg-slate-100" />
                  <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                    <div className="space-y-2">
                      <div className="h-4 bg-slate-100 rounded w-1/3" />
                      <div className="h-5 bg-slate-100 rounded w-4/5" />
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex justify-between items-center">
                      <div className="h-5 bg-slate-100 rounded w-1/4" />
                      <div className="h-8 bg-slate-100 rounded-xl w-24" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredWishlist.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
              {filteredWishlist.map((service) => {
                const servicePrice = service.price;
                const category = categories.find(cat => cat.id === service.categoryId);
                return (
                  <article
                    key={service.id}
                    className="flex flex-col bg-white rounded-2xl overflow-hidden border border-slate-200/80 shadow-xs hover:shadow-md transition-all duration-200 group cursor-pointer hover:-translate-y-0.5"
                    onClick={() => navigate(getTourUrl(service))}
                  >
                    {/* Card Photo & Actions */}
                    <div className="relative w-full aspect-[4/3] overflow-hidden bg-slate-100">
                      <img
                        src={service.imageUrl || undefined}
                        alt={service.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                      />
                      
                      {/* Floating Guest Favorite / Category Badge */}
                      {category && <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs px-2.5 py-1 rounded-md text-[11px] font-bold text-slate-900 border border-slate-200/70 shadow-xs">
                        {isEn ? category.nameEn || category.name : category.name}
                      </div>}

                      {/* Heart Button - Airbnb Circular Icon */}
                      <button 
                        aria-label={isEn ? "Remove from wishlist" : "Bỏ lưu khỏi danh sách"} 
                        title={isEn ? "Remove from wishlist" : "Bỏ lưu khỏi danh sách yêu thích"}
                        className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 backdrop-blur-xs hover:bg-white border border-slate-200/80 shadow-xs flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer" 
                        onClick={(e) => handleRemove(e, service)} 
                        type="button"
                      >
                        <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                      </button>
                    </div>

                    {/* Card Body - Airbnb Typography */}
                    <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span className="flex items-center gap-1 truncate max-w-[200px]">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{service.locationName}</span>
                          </span>
                          <span className="flex items-center gap-1 font-bold text-slate-900 shrink-0">
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            <span>{service.rating}</span>
                          </span>
                        </div>
                        
                        <h3 className="text-base font-semibold text-slate-900 group-hover:text-slate-700 transition-colors line-clamp-2 leading-snug">
                          {(isEn && service.nameEn) ? service.nameEn : service.name}
                        </h3>
                      </div>

                      {/* Card Footer: Price & Reserve Button */}
                      <div className="flex items-center justify-between pt-3 border-t border-slate-100 mt-auto">
                        <div className="flex flex-col">
                          {servicePrice != null && service.originalPrice != null && service.originalPrice > servicePrice && (
                            <span className="text-[11px] text-slate-400 line-through">
                              {service.originalPrice.toLocaleString('vi-VN')}₫
                            </span>
                          )}
                          <div className="flex items-baseline gap-1">
                            <span className="text-base font-bold text-[#991b1b] tabular-nums">
                              {servicePrice == null ? (isEn ? "Price unavailable" : "Chưa có giá") : servicePrice.toLocaleString('vi-VN') + '₫'}
                            </span>
                            {servicePrice != null && <span className="text-xs text-slate-500 font-normal">
                              {isEn ? '/ person' : '/ người'}
                            </span>}
                          </div>
                        </div>

                        <button 
                          onClick={(e) => handleBook(e, service.id)}
                          className="px-3.5 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white font-semibold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer active:scale-95"
                          type="button"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          {isEn ? 'Book' : 'Đặt lịch'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-slate-200/80 rounded-2xl p-8 md:p-12 flex flex-col items-center text-center justify-center shadow-xs w-full py-16">
              <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center mb-4 text-slate-400">
                <Compass className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900 mb-1">
                {isEn ? 'No saved experiences yet' : 'Chưa có trải nghiệm nào được lưu'}
              </h2>
              <p className="text-slate-600 text-sm max-w-md mb-6 leading-relaxed">
                {isEn 
                  ? 'Explore speedboats, scuba diving, and SUP tours in Da Nang to save your favorite adventures.'
                  : 'Khám phá các tour cano, lặn biển và chèo SUP tại Đà Nẵng để lưu lại trải nghiệm yêu thích cho chuyến đi của bạn.'}
              </p>
              <button 
                onClick={() => navigate('/')}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium text-sm shadow-xs transition-all flex items-center gap-2 cursor-pointer"
              >
                <span>{isEn ? 'Explore Now' : 'Khám phá ngay'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
