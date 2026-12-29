import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Compass, Home, Search } from "lucide-react";
import { SEOHead } from "../../components/common/SEOHead";
import { useLanguageStore } from "../../store/useLanguageStore";

export type NotFoundPortal = "customer" | "vendor" | "admin";
type MissingResource = "page" | "experience" | "storefront" | "document" | "dispute";

interface NotFoundPageProps {
  portal?: NotFoundPortal;
  resource?: MissingResource;
}

type Copy = { vi: string; en: string };
type Destination = Copy & { to: string };

const RESOURCE_COPY: Record<MissingResource, { title: Copy; description: Copy }> = {
  page: {
    title: { vi: "Không tìm thấy trang", en: "Page not found" },
    description: {
      vi: "Trang này có thể đã đổi địa chỉ hoặc không còn khả dụng.",
      en: "This page may have moved or is no longer available.",
    },
  },
  experience: {
    title: { vi: "Không tìm thấy trải nghiệm", en: "Experience not found" },
    description: {
      vi: "Trải nghiệm này có thể đã ngừng nhận đặt chỗ. Bạn có thể tìm một trải nghiệm khác đang mở bán.",
      en: "This experience may no longer take bookings. You can browse experiences that are still available.",
    },
  },
  storefront: {
    title: { vi: "Không tìm thấy trang đối tác", en: "Partner storefront not found" },
    description: {
      vi: "Trang của đối tác này hiện không khả dụng. Bạn vẫn có thể tìm các trải nghiệm đang mở bán.",
      en: "This partner’s storefront is unavailable. You can still browse experiences that are open for booking.",
    },
  },
  document: {
    title: { vi: "Không tìm thấy tài liệu", en: "Document not found" },
    description: {
      vi: "Tài liệu này có thể đã đổi địa chỉ hoặc được gỡ khỏi kho tri thức.",
      en: "This document may have moved or been removed from the knowledge base.",
    },
  },
  dispute: {
    title: { vi: "Không tìm thấy hồ sơ khiếu nại", en: "Dispute not found" },
    description: {
      vi: "Bạn có thể quay lại danh sách để tìm hồ sơ cần xử lý.",
      en: "Go back to your disputes to find the case you need.",
    },
  },
};

const HOME: Destination = { to: "/", vi: "Về trang chủ", en: "Back to home" };
const EXPLORE: Destination = { to: "/explore", vi: "Khám phá trải nghiệm", en: "Explore experiences" };
const DISPUTES: Destination = { to: "/vendor/disputes", vi: "Về danh sách khiếu nại", en: "Back to disputes" };

const PORTALS: Record<NotFoundPortal, { primary: Destination; shortcuts: [Destination, Destination] }> = {
  customer: {
    primary: EXPLORE,
    shortcuts: [
      { to: "/search", vi: "Tìm dịch vụ", en: "Search services" },
      { to: "/policy/booking-guide", vi: "Hướng dẫn đặt chỗ", en: "Booking guide" },
    ],
  },
  vendor: {
    primary: { to: "/vendor", vi: "Về tổng quan đối tác", en: "Vendor dashboard" },
    shortcuts: [
      { to: "/vendor/orders", vi: "Đơn đặt chỗ", en: "Bookings" },
      { to: "/vendor/services", vi: "Dịch vụ của tôi", en: "My services" },
    ],
  },
  admin: {
    primary: { to: "/admin", vi: "Về tổng quan quản trị", en: "Admin dashboard" },
    shortcuts: [
      { to: "/admin/orders", vi: "Đơn hàng & thanh toán", en: "Orders and payments" },
      { to: "/admin/support-requests", vi: "Yêu cầu hỗ trợ", en: "Support requests" },
    ],
  },
};

export function NotFoundPage({ portal = "customer", resource = "page" }: NotFoundPageProps) {
  const { language } = useLanguageStore();
  const locale = language === "en" ? "en" : "vi";
  const { pathname } = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  const { title, description } = RESOURCE_COPY[resource];
  const { primary, shortcuts } = PORTALS[portal];
  const primaryDestination = resource === "dispute" ? DISPUTES : primary;
  const secondaryDestination = resource === "document"
    ? { to: `/${portal}/copilot`, vi: "Mở trợ lý", en: "Open copilot" }
    : resource === "dispute" ? primary : portal === "customer" ? HOME : null;
  const isCustomer = portal === "customer";
  const Wrapper = portal === "vendor" ? "section" : "main";

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <Wrapper className={isCustomer
      ? "flex w-full flex-1 flex-col bg-[#f4f8f9] px-4 pt-24 pb-10 sm:px-8 sm:pt-28 sm:pb-14"
      : "mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12"}
    >
      <SEOHead title={title[locale]} description={description[locale]} noIndex />
      <section
        aria-labelledby="not-found-title"
        className={`mx-auto grid w-full overflow-hidden rounded-3xl border border-slate-200 bg-white ${isCustomer
          ? "max-w-6xl lg:grid-cols-[1.08fr_1fr]"
          : "max-w-5xl md:grid-cols-[1.35fr_1fr]"}`}
      >
        <div className="flex min-w-0 flex-col justify-center px-6 py-8 sm:px-10 sm:py-11 lg:px-12 lg:py-14">
          <p className="mb-4 inline-flex items-center gap-2 font-mono text-xs font-semibold tracking-widest text-sky-800">
            <Compass className="size-4 shrink-0" aria-hidden="true" />
            {locale === "en" ? "Error 404" : "Lỗi 404"}
          </p>
          <h1
            ref={heading}
            id="not-found-title"
            tabIndex={-1}
            className="max-w-[18ch] scroll-mt-24 text-pretty text-3xl leading-[1.08] font-bold tracking-tight text-slate-950 sm:text-4xl lg:text-5xl"
          >
            {title[locale]}
          </h1>
          <p className="mt-4 max-w-md text-pretty text-base leading-relaxed text-slate-600">
            {description[locale]}
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link
              to={primaryDestination.to}
              className="inline-flex min-h-12 min-w-0 items-center justify-center gap-3 rounded-xl bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2 hover:bg-slate-800"
            >
              <span>{primaryDestination[locale]}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
            {secondaryDestination && (
              <Link
                to={secondaryDestination.to}
                className="inline-flex min-h-11 items-center gap-2 rounded px-1 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2 hover:underline"
              >
                {isCustomer && <Home className="size-4 shrink-0" aria-hidden="true" />}
                {secondaryDestination[locale]}
              </Link>
            )}
          </div>

          <nav
            aria-label={locale === "en" ? "Quick links" : "Liên kết nhanh"}
            className="mt-7 flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-200 pt-3"
          >
            {shortcuts.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-sky-800 underline decoration-sky-300 underline-offset-4 focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2 hover:decoration-current"
              >
                {link.to === "/search" && <Search className="size-4 shrink-0" aria-hidden="true" />}
                {link[locale]}
              </Link>
            ))}
          </nav>
        </div>

        <div className={`relative overflow-hidden bg-[#e5f1f1] ${isCustomer
          ? "h-36 sm:h-52 lg:h-full lg:min-h-96"
          : "hidden min-h-80 md:block"}`}
          aria-hidden="true"
        >
          <img
            src="/images/hero/02-cheo-sup-binh-minh-my-khe.webp"
            alt=""
            width={1280}
            height={851}
            className="absolute inset-0 size-full object-cover object-[48%_54%]"
          />
        </div>
      </section>
    </Wrapper>
  );
}

export default NotFoundPage;
