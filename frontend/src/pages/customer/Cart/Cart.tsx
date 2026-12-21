import { Link, useNavigate } from "react-router-dom";
import { BookingStepper } from "../../../components/customer/BookingStepper";
import { useCartStore, isCartItemExpired } from "../../../store/useCartStore";
import { useLanguageStore } from "../../../store/useLanguageStore";
import {
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  Clock,
  MapPin,
  ShieldCheck,
  ArrowRight,
  BadgeCheck,
  AlertTriangle,
  AlertCircle,
  CalendarX2,
} from "lucide-react";

export function Cart() {
  const navigate = useNavigate();
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const { items, removeItem, removeExpiredItems, updateQuantity, getTotalPrice } = useCartStore();

  const expiredItems = items.filter(isCartItemExpired);
  const hasExpiredItems = expiredItems.length > 0;
  const validItems = items.filter((item) => !isCartItemExpired(item));

  const handleCheckout = () => {
    if (items.length > 0 && !hasExpiredItems) {
      navigate('/checkout');
    }
  };

  return (
    <main className="w-full pt-20 bg-white min-h-[calc(100vh-80px)] flex-1">
      <div className="flex flex-col w-full">
        {/* Sub-Header Progress Stepper Bar */}
        <section className="w-full bg-slate-50/70 border-b border-slate-200/80">
          <BookingStepper currentStep={1} />
        </section>

        {/* Main Content Layout - Airbnb 1280px Grid */}
        <section className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Experiences List */}
            <div className="lg:col-span-8 flex flex-col gap-6">
              <div className="border-b border-slate-200/80 pb-4">
                <h1 className="text-2xl sm:text-[28px] font-bold text-slate-900 tracking-tight">
                  {isEn ? "Your Cart" : "Giỏ hàng của bạn"}
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  {items.length} {isEn ? "experiences in cart" : "trải nghiệm trong giỏ hàng"}
                  {validItems.length > 0 && validItems.length !== items.length && (
                    <span className="text-emerald-700 font-semibold ml-1">
                      ({validItems.length} {isEn ? "ready to reserve" : "hợp lệ sẵn sàng giữ chỗ"})
                    </span>
                  )}
                </p>
              </div>

              {/* Expired Items Alert Banner */}
              {hasExpiredItems && (
                <div className="p-4 rounded-2xl bg-rose-50/90 border border-rose-200/90 text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-150">
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-rose-100 flex items-center justify-center text-rose-700 shrink-0 mt-0.5 sm:mt-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-rose-900">
                        {isEn ? "Some experiences have passed departure time" : `Có ${expiredItems.length} trải nghiệm đã qua thời gian khởi hành`}
                      </h4>
                      <p className="text-xs text-rose-700 mt-0.5">
                        {isEn
                          ? "Please remove expired items or select a new departure slot to proceed to checkout."
                          : "Vui lòng xóa các mục đã hết hạn hoặc chọn lại ca mới để tiếp tục đặt chỗ."}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={removeExpiredItems}
                    className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors shadow-2xs self-start sm:self-auto flex items-center gap-1.5"
                  >
                    <CalendarX2 className="w-3.5 h-3.5" />
                    <span>{isEn ? "Remove expired items" : "Xóa các mục đã hết hạn"}</span>
                  </button>
                </div>
              )}

              {items.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 bg-white rounded-2xl border border-slate-200/80 shadow-xs text-center px-4">
                  <ShoppingCart className="w-10 h-10 text-slate-400 mb-3" />
                  <h2 className="text-lg font-bold text-slate-900 mb-1">
                    {isEn ? "Your cart is empty" : "Giỏ hàng của bạn đang trống"}
                  </h2>
                  <p className="text-slate-600 text-sm max-w-md mb-6 leading-relaxed">
                    {isEn
                      ? "Explore sunrise paddleboarding, coral scuba diving, or parasailing in Da Nang to add to your cart."
                      : "Khám phá các tour cano lặn biển, chèo SUP bình minh hoặc dù bay tại Đà Nẵng để thêm vào giỏ hàng."}
                  </p>
                  <Link 
                    to="/" 
                    className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-medium text-sm shadow-xs transition-colors inline-flex items-center gap-2"
                  >
                    <span>{isEn ? "Explore Experiences" : "Khám phá trải nghiệm"}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ) : (
                items.map((item) => {
                  const isExpired = isCartItemExpired(item);
                  const title = (isEn && item.serviceNameEn) ? item.serviceNameEn : (item.serviceName || (isEn ? 'Da Nang Ocean Experience' : 'Trải nghiệm biển Đà Nẵng'));
                  const image = item.thumbnailUrl || 'https://images.unsplash.com/photo-1502680390469-be75c86b636f?w=800';
                  const location = item.locationName || 'Đà Nẵng';
                  const vendor = item.vendorName || 'DANASEA Official Partner';
                  const dateStr = item.selectedDate || item.date || (isEn ? 'Today' : 'Hôm nay');
                  const timeStr = item.timeSlot || (isEn ? 'Flexible slot' : 'Khung giờ linh hoạt');

                  return (
                    <article 
                      key={item.id} 
                      className={`p-5 rounded-2xl bg-white shadow-xs transition-shadow relative overflow-hidden flex flex-col sm:flex-row gap-5 border ${
                        isExpired
                          ? 'border-rose-200/90 bg-rose-50/20'
                          : 'border-slate-200/80 hover:shadow-md'
                      }`}
                    >
                      {/* Photo Thumbnail */}
                      <div className="w-full sm:w-48 h-36 rounded-xl overflow-hidden shrink-0 relative bg-slate-100">
                        <img className={`w-full h-full object-cover ${isExpired ? 'grayscale-40 opacity-90' : ''}`} alt={title} src={image} />
                        {isExpired && (
                          <div className="absolute inset-0 bg-slate-900/30 flex items-center justify-center p-2 text-center">
                            <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold shadow-md flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5" />
                              {isEn ? "Expired slot" : "Đã qua giờ"}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Content Details */}
                      <div className="flex-1 flex flex-col justify-between gap-3 min-w-0">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs text-slate-600 truncate">
                              <BadgeCheck className="w-4 h-4 text-sky-600 shrink-0" />
                              <span className="font-semibold text-slate-800 truncate">{vendor}</span>
                            </div>

                            <div className="flex items-center gap-2">
                              {isExpired && (
                                <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-xs font-semibold border border-rose-200 flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3" />
                                  {isEn ? "Past departure" : "Quá giờ khởi hành"}
                                </span>
                              )}
                              <button 
                                onClick={() => removeItem(item.id)} 
                                aria-label={isEn ? "Remove item" : "Xoá mục trải nghiệm"} 
                                title={isEn ? "Remove from cart" : "Xoá khỏi giỏ"}
                                className="text-slate-400 hover:text-rose-600 transition-colors p-1 cursor-pointer" 
                                type="button"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          
                          <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight leading-snug line-clamp-2">
                            {title}
                          </h2>
                        </div>
                        
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-600">
                          <div className={`flex items-center gap-1.5 truncate ${isExpired ? 'text-rose-600 font-semibold' : ''}`}>
                            <Clock className={`w-3.5 h-3.5 shrink-0 ${isExpired ? 'text-rose-500' : 'text-slate-400'}`} />
                            <span className="truncate">{timeStr}, {dateStr}</span>
                          </div>
                          <div className="flex items-center gap-1.5 truncate">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{location}</span>
                          </div>
                        </div>
                        
                        {/* Footer Controls: Quantity & Price */}
                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-3">
                            {/* Quantity Controls - Airbnb Circular Steppers */}
                            <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                              <button
                                type="button"
                                onClick={() => updateQuantity(item.id, item.quantity - 1)}
                                disabled={isExpired || item.quantity <= 1}
                                className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-3 text-xs font-bold text-slate-900 tabular-nums">
                                {item.quantity}
                                {item.pricingUnit === 'PER_PACKAGE' ? (isEn ? ' pkg' : ' gói') : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                disabled={isExpired}
                                className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {item.pricingUnit === 'PER_PACKAGE' && item.participantsCount ? (
                              <span className="text-xs text-slate-500 tabular-nums">
                                {item.participantsCount} {isEn ? 'guests' : 'người'}
                              </span>
                            ) : null}
                            
                            <Link 
                              to={`/tour/${item.serviceId}?editCartItemId=${item.id}`} 
                              className={`text-xs font-semibold hover:underline ${
                                isExpired ? 'text-rose-600 hover:text-rose-800' : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {isExpired 
                                ? (isEn ? "Reschedule new slot" : "Chọn lại ca khởi hành mới") 
                                : (isEn ? "View details" : "Xem lại chi tiết")}
                            </Link>
                          </div>

                          <div className="flex items-baseline gap-1 text-right">
                            <span className={`text-base sm:text-lg font-bold tabular-nums ${isExpired ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                              {(item.quantity * item.unitPrice).toLocaleString('vi-VN')}₫
                            </span>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}

              {/* Cross-sell Addons Section */}
              <div className="mt-4 flex flex-col gap-3">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    {isEn ? "Recommended Marine Add-ons" : "Tiện ích biển đề xuất"}
                  </h3>
                  <span className="text-xs text-slate-500 font-medium">
                    {isEn ? "Enhance your trip" : "Bổ sung vào chuyến đi"}
                  </span>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 flex items-center gap-3 hover:bg-slate-100/60 transition-colors">
                    <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-slate-200">
                      <img 
                        className="w-full h-full object-cover" 
                        alt="GoPro Hero 11" 
                        src="https://images.unsplash.com/photo-1565849904461-04a58ad377e0?w=300"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between h-full py-0.5">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {isEn ? "GoPro Hero 11 Camera" : "Máy quay GoPro Hero 11"}
                        </h4>
                        <p className="text-xs text-slate-600">
                          {isEn ? "Includes floating grip & 64GB card" : "Kèm phao nổi & thẻ nhớ 64GB"}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs font-bold text-slate-900">
                          {isEn ? "150,000₫/day" : "150.000₫/ngày"}
                        </span>
                        <button className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs hover:bg-slate-800 transition-colors flex items-center gap-1 cursor-pointer" type="button">
                          <Plus className="w-3 h-3" /> {isEn ? "Add" : "Thêm"}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 flex items-center gap-3 hover:bg-slate-100/60 transition-colors">
                    <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-slate-200">
                      <img 
                        className="w-full h-full object-cover" 
                        alt="Shuttle Bus" 
                        src="https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=300"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between h-full py-0.5">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {isEn ? "Hotel to Pier Shuttle Bus" : "Xe đón khách sạn ra bến"}
                        </h4>
                        <p className="text-xs text-slate-600">
                          {isEn ? "Pick-up in Son Tra district" : "Đón trả tận nơi tại Sơn Trà"}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs font-bold text-slate-900">
                          {isEn ? "80,000₫/trip" : "80.000₫/lượt"}
                        </span>
                        <button className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs hover:bg-slate-800 transition-colors flex items-center gap-1 cursor-pointer" type="button">
                          <Plus className="w-3 h-3" /> {isEn ? "Add" : "Thêm"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Sticky Order Summary - Airbnb Reservation Card Style */}
            <aside className="lg:col-span-4 flex flex-col gap-4 lg:sticky lg:top-24">
              <div className="p-6 rounded-2xl bg-white shadow-xs border border-slate-200/80 flex flex-col gap-4">
                <h2 className="text-lg font-bold text-slate-900 pb-3 border-b border-slate-100">
                  {isEn ? "Order Summary" : "Tóm tắt đơn hàng"}
                </h2>
                
                <div className="flex flex-col gap-2.5 text-sm text-slate-600">
                  <div className="flex items-center justify-between">
                    <span>
                      {isEn ? `Subtotal (${items.length} items)` : `Tạm tính (${items.length} trải nghiệm)`}
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {getTotalPrice().toLocaleString('vi-VN')}₫
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-700 font-medium">
                    <span>{isEn ? "DANASEA Service Fee" : "Phí dịch vụ DANASEA"}</span>
                    <span>{isEn ? "Free" : "Miễn phí"}</span>
                  </div>
                </div>
                
                <div className="pt-4 flex items-end justify-between gap-2 border-t border-slate-100">
                  <div>
                    <p className="text-xs text-slate-700 font-semibold">
                      {isEn ? "Total Amount" : "Tổng thanh toán"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {isEn ? "Taxes & marine insurance included" : "Đã gồm thuế & bảo hiểm biển"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl text-slate-900 font-extrabold tabular-nums leading-none">
                      {getTotalPrice().toLocaleString('vi-VN')}₫
                    </p>
                  </div>
                </div>

                {/* Safety & Cancellation Notice */}
                <div className="pt-3 border-t border-slate-100 flex items-start gap-2.5 mt-1">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="flex-1 text-xs">
                    <p className="font-bold text-slate-900">
                      {isEn ? "100% Booking Protection" : "Bảo vệ đặt chỗ 100%"}
                    </p>
                    <p className="text-slate-600 mt-0.5 leading-relaxed">
                      {isEn
                        ? "100% refund guarantee when ocean conditions are unsafe for activities."
                        : "Cam kết hoàn tiền 100% khi thời tiết biển không đảm bảo an toàn."}
                    </p>
                  </div>
                </div>

                {/* Primary CTA - Ocean Blue DANASEA Button */}
                <button 
                  onClick={handleCheckout} 
                  disabled={items.length === 0 || hasExpiredItems}
                  className={`w-full py-3.5 rounded-xl font-bold text-sm flex items-center justify-center transition-colors cursor-pointer ${
                    items.length > 0 && !hasExpiredItems
                      ? 'bg-[#0284c7] hover:bg-[#0369a1] text-white active:scale-95 shadow-xs' 
                      : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  }`} 
                  type="button"
                >
                  {hasExpiredItems
                    ? (isEn ? "Resolve expired items to proceed" : "Xử lý ca hết hạn để tiếp tục")
                    : (isEn ? "Proceed to Checkout" : "Tiến hành thanh toán")}
                </button>

                {hasExpiredItems && (
                  <p className="text-xs text-rose-700 text-center font-medium leading-normal">
                    {isEn
                      ? "Cart has experiences with past departure times. Remove or change slot to checkout."
                      : "Giỏ hàng có trải nghiệm đã qua giờ khởi hành. Hãy xóa hoặc chọn lại ca mới để thanh toán."}
                  </p>
                )}
              </div>
            </aside>
          </div>
        </section>
      </div>
    </main>
  );
}
