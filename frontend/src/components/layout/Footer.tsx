import { Link } from 'react-router-dom';
import { PhoneCall, Mail } from 'lucide-react';
import { useLanguageStore } from '../../store/useLanguageStore';

export function Footer() {
  const { language } = useLanguageStore();
  const isEn = language === 'en';

  return (
    <footer className="w-full bg-[#031d44] text-white border-t border-sky-950 relative z-10 selection:bg-sky-500 selection:text-white" data-ui="footer">
      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-5">
        
        {/* Main Footer Grid: 3 Clean Columns (0 Duplicate Categories) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-12 pb-8 border-b border-white/10">
          
          {/* Cột 1: Thương hiệu, Chứng nhận & Đối tác thanh toán (chiếm 6 cột) */}
          <div className="lg:col-span-6 flex flex-col gap-5">
            {/* Logo DANASEA */}
            <div className="flex items-center gap-2.5">
              <img
                alt="DANASEA"
                width={32}
                height={32}
                loading="lazy"
                decoding="async"
                className="h-8 w-8 object-contain shrink-0"
                src="/images/danasea-logo-sm.png"
              />
              <span className="font-black text-2xl tracking-tight text-white">
                DANASEA
              </span>
            </div>

            {/* Micro Tagline */}
            <p className="text-white text-xs sm:text-sm leading-relaxed max-w-md font-normal">
              {isEn
                ? 'High-quality ocean experiences booking platform in Da Nang. Absolute maritime safety commitment with 1:1 certified instructors and SOLAS life-saving equipment.'
                : 'Hệ thống đặt trước trải nghiệm biển chất lượng cao tại Đà Nẵng. Cam kết an toàn hàng hải tuyệt đối với hướng dẫn viên 1:1 và trang thiết bị cứu sinh chuẩn SOLAS.'}
            </p>

            {/* Đối tác thanh toán (Payment Partners Grid như Traveloka) */}
            <div className="mt-1">
              <p className="text-xs font-normal text-white mb-2.5">
                {isEn ? 'Secure payment partners' : 'Đối tác thanh toán an toàn'}
              </p>
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 max-w-sm">
                
                {/* VNPAY */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="VNPAY">
                  <span className="font-black text-xs tracking-tighter">
                    <span className="text-[#005baa]">VN</span>
                    <span className="text-[#e11b22]">PAY</span>
                  </span>
                </div>

                {/* MOMO */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="Ví MoMo">
                  <span className="font-extrabold text-xs text-[#a50064] tracking-tight">
                    mo<span className="bg-[#a50064] text-white px-0.5 rounded-xs">mo</span>
                  </span>
                </div>

                {/* ZALOPAY */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="ZaloPay">
                  <span className="font-black text-xs text-[#0062b8] tracking-tight">
                    Zalo<span className="text-[#008236]">Pay</span>
                  </span>
                </div>

                {/* VISA */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="VISA">
                  <span className="font-black text-xs italic text-[#1a1f71] tracking-wider">
                    VISA
                  </span>
                </div>

                {/* MASTERCARD */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center gap-0.5 shadow-xs border border-white/10" aria-label="Mastercard">
                  <span className="w-3.5 h-3.5 rounded-full bg-[#eb001b] inline-block -mr-1.5"></span>
                  <span className="w-3.5 h-3.5 rounded-full bg-[#f79e1b] inline-block opacity-90"></span>
                </div>

                {/* JCB */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="JCB">
                  <div className="flex text-xs font-black leading-none">
                    <span className="text-[#0e489c]">J</span>
                    <span className="text-[#e21838]">C</span>
                    <span className="text-[#008f39]">B</span>
                  </div>
                </div>

                {/* VIETCOMBANK */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="Vietcombank">
                  <span className="font-bold text-xs text-[#006039] tracking-tighter">
                    VCB
                  </span>
                </div>

                {/* MB BANK */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="MB Bank">
                  <span className="font-black text-xs text-[#133374] tracking-tight">
                    MB
                  </span>
                </div>

                {/* NAPAS */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="NAPAS">
                  <span className="font-extrabold text-xs text-[#00688f] tracking-tighter">
                    napas
                  </span>
                </div>

                {/* APPLE PAY */}
                <div className="h-8 bg-white rounded-md px-1.5 py-1 flex items-center justify-center shadow-xs border border-white/10" aria-label="Apple Pay">
                  <span className="font-semibold text-xs text-slate-900 tracking-tight">
                    Pay
                  </span>
                </div>

              </div>
            </div>

          </div>

          {/* Cột 2: Hỗ trợ & Chính sách lữ hành (chiếm 3 cột) */}
          <div className="lg:col-span-3 flex flex-col gap-3">
            <h3 className="font-bold text-sm text-white tracking-tight">
              {isEn ? 'Support & Legal' : 'Hỗ trợ & Pháp lý'}
            </h3>
            <ul className="flex flex-col gap-1 text-xs text-white list-none p-0 m-0 font-normal">
              <li>
                <Link to="/policy/booking-guide" className="hover:text-sky-200 transition-colors inline-flex items-center min-h-[32px] py-1">
                  {isEn ? 'Booking guide & QR check-in' : 'Cách đặt tour & quét mã QR'}
                </Link>
              </li>
              <li>
                <Link to="/policy/refund" className="hover:text-sky-200 transition-colors inline-flex items-center min-h-[32px] py-1">
                  {isEn ? 'Bad weather refund policy' : 'Chính sách hoàn tiền khi thời tiết xấu'}
                </Link>
              </li>
              <li>
                <Link to="/policy/safety" className="hover:text-sky-200 transition-colors inline-flex items-center min-h-[32px] py-1">
                  {isEn ? 'Maritime safety & rescue standards' : 'Quy chuẩn an toàn hàng hải & cứu sinh'}
                </Link>
              </li>
              <li>
                <Link to="/policy/conservation" className="hover:text-sky-200 transition-colors inline-flex items-center min-h-[32px] py-1">
                  {isEn ? 'Son Tra coral protection pledge' : 'Cam kết bảo tồn san hô Sơn Trà'}
                </Link>
              </li>
              <li>
                <Link to="/policy/about" className="hover:text-sky-200 transition-colors inline-flex items-center min-h-[32px] py-1">
                  {isEn ? 'About us & Travel license' : 'Về chúng tôi & Giấy phép lữ hành'}
                </Link>
              </li>
            </ul>

            {/* Huy hiệu Đăng ký & Thông báo Bộ Công Thương */}
            <div className="mt-2 pt-3 border-t border-white/10 flex flex-col gap-2.5">
              <span className="text-xs font-semibold text-white/90 tracking-wide">
                {isEn ? 'Ministry of Industry & Trade Certification' : 'Chứng nhận Bộ Công Thương'}
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href="http://online.gov.vn"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Website thương mại điện tử đã thông báo với Bộ Công Thương"
                  className="group block transition-opacity duration-200 hover:opacity-85"
                >
                  <img
                    src="/images/legal/bo-cong-thuong-da-thong-bao.png"
                    alt="Đã thông báo Bộ Công Thương"
                    className="h-9 w-auto object-contain"
                    loading="lazy"
                    decoding="async"
                  />
                </a>
                <a
                  href="http://online.gov.vn"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Sàn giao dịch thương mại điện tử đã đăng ký với Bộ Công Thương"
                  className="group block transition-opacity duration-200 hover:opacity-85"
                >
                  <img
                    src="/images/legal/bo-cong-thuong-da-dang-ky.png"
                    alt="Đã đăng ký Bộ Công Thương"
                    className="h-9 w-auto object-contain"
                    loading="lazy"
                    decoding="async"
                  />
                </a>
              </div>
            </div>

          </div>

          {/* Cột 3: Mạng xã hội, Hotline & Cứu hộ bờ biển (chiếm 3 cột) */}
          <div className="lg:col-span-3 flex flex-col gap-4">
            <div>
              <h3 className="font-bold text-sm text-white tracking-tight mb-3">
                {isEn ? 'Connect With Us' : 'Kênh kết nối'}
              </h3>
              <div className="flex flex-col gap-1 text-xs text-white font-normal">
                {/* Facebook Authentic SVG Logo */}
                <a
                  href="https://facebook.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 hover:text-sky-200 transition-colors group min-h-[32px] py-1"
                >
                  <svg aria-hidden="true" className="size-[18px] fill-current shrink-0 text-slate-300 group-hover:text-white transition-colors" viewBox="0 0 24 24">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                  </svg>
                  <span>Facebook DANASEA Marine</span>
                </a>

                {/* Instagram Authentic SVG Logo */}
                <a
                  href="https://instagram.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 hover:text-sky-200 transition-colors group min-h-[32px] py-1"
                >
                  <svg aria-hidden="true" className="size-[18px] fill-current shrink-0 text-slate-300 group-hover:text-white transition-colors" viewBox="0 0 24 24">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                  </svg>
                  <span>Instagram @danasea.vn</span>
                </a>

                {/* TikTok Authentic SVG Logo */}
                <a
                  href="https://tiktok.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 hover:text-sky-200 transition-colors group min-h-[32px] py-1"
                >
                  <svg aria-hidden="true" className="size-[18px] fill-current shrink-0 text-slate-300 group-hover:text-white transition-colors" viewBox="0 0 24 24">
                    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1 0-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-1.01-.33-2.19-.24-3.08.37-.65.42-1.15 1.06-1.41 1.79-.21.52-.15 1.1-.14 1.65.24 1.68 1.86 3.09 3.58 2.94 1.14-.01 2.23-.67 2.82-1.64.19-.34.4-.69.41-1.09.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>
                  </svg>
                  <span>TikTok @danasea.vn</span>
                </a>
              </div>
            </div>

            {/* Hotline & Email Cứu hộ bờ biển */}
            <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
              <span className="text-xs font-normal text-white">
                {isEn ? 'Emergency Hotline & Sea Rescue' : 'Hotline khẩn cấp & Cứu hộ biển'}
              </span>
              <a href="tel:19008468" className="inline-flex items-center gap-2 text-sky-400 hover:text-sky-300 font-bold text-sm transition-colors min-h-[32px] py-1">
                <PhoneCall className="w-4 h-4 text-sky-400" />
                <span>1900 8468 (24/7)</span>
              </a>
              <div className="flex items-center gap-2 text-xs text-white font-normal">
                <Mail className="w-3.5 h-3.5 text-sky-300" />
                <span>hotro@danasea.vn</span>
              </div>
            </div>
          </div>

        </div>

        {/* Chân trang bản quyền (Bottom Bar) */}
        <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/80 font-normal">
          <p>
            {isEn
              ? '© 2026 DANASEA Marine Experiences. All rights reserved.'
              : '© 2026 DANASEA Marine Experiences. Bảo lưu mọi quyền.'}
          </p>
          <div className="flex flex-wrap items-center gap-4 text-xs text-white/90 font-normal">
            <Link to="/terms" className="inline-flex items-center min-h-[32px] py-1 hover:text-white transition-colors">
              {isEn ? 'Terms of Service' : 'Điều khoản'}
            </Link>
            <Link to="/privacy" className="inline-flex items-center min-h-[32px] py-1 hover:text-white transition-colors">
              {isEn ? 'Privacy Policy' : 'Bảo mật'}
            </Link>
            <span className="inline-flex items-center min-h-[32px] py-1 text-white/70">
              {isEn ? 'Tour Operator License No. 48-0024/2026' : 'Giấy phép lữ hành số 48-0024/2026'}
            </span>
          </div>
        </div>

      </div>
    </footer>
  );
}

export default Footer;
