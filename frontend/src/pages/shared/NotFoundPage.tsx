import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Compass, Home } from "lucide-react";
import { SEOHead } from "../../components/common/SEOHead";
import { useLanguageStore } from "../../store/useLanguageStore";

export type NotFoundPortal = "customer" | "vendor" | "admin";

interface NotFoundPageProps {
  portal?: NotFoundPortal;
}

const PORTAL_CONFIG: Record<
  NotFoundPortal,
  {
    homePath: string;
    homeLabelVi: string;
    homeLabelEn: string;
    containerClass: string;
  }
> = {
  customer: {
    homePath: "/",
    homeLabelVi: "Về trang chủ",
    homeLabelEn: "Back to home",
    containerClass: "min-h-[calc(100vh-160px)] pt-24 pb-16",
  },
  vendor: {
    homePath: "/vendor",
    homeLabelVi: "Về trang đối tác",
    homeLabelEn: "Vendor dashboard",
    containerClass: "min-h-[70vh] py-16",
  },
  admin: {
    homePath: "/admin",
    homeLabelVi: "Về trang quản trị",
    homeLabelEn: "Admin dashboard",
    containerClass: "min-h-[70vh] py-16",
  },
};

export function NotFoundPage({ portal = "customer" }: NotFoundPageProps) {
  const { language } = useLanguageStore();
  const isEn = language === "en";
  const location = useLocation();
  const navigate = useNavigate();
  const config = PORTAL_CONFIG[portal];

  return (
    <main
      className={`w-full flex items-center justify-center px-4 sm:px-6 bg-slate-50 ${config.containerClass}`}
    >
      <SEOHead
        title={isEn ? "404 — Page Not Found" : "404 — Không tìm thấy trang"}
        description={
          isEn
            ? "The page you requested does not exist or has been removed."
            : "Trang bạn tìm kiếm không tồn tại hoặc đã được gỡ bỏ."
        }
        noIndex
      />

      <section className="max-w-lg w-full bg-white rounded-2xl border border-slate-200/90 shadow-xs p-8 sm:p-10 text-center space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-sky-50 border border-sky-200/80 text-[#0284c7] flex items-center justify-center mx-auto">
          <Compass className="w-7 h-7" />
        </div>

        <div className="space-y-2.5">
          <p className="text-5xl sm:text-6xl font-extrabold tracking-tight text-slate-900 tabular-nums leading-none">
            404
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {isEn ? "Page not found" : "Không tìm thấy trang này"}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed text-pretty">
            {isEn
              ? "The link may be outdated, misspelled, or the feature is no longer available."
              : "Đường dẫn có thể đã thay đổi, nhập sai địa chỉ hoặc tính năng này không còn khả dụng."}
          </p>
        </div>

        <div className="flex justify-center">
          <code className="max-w-full truncate bg-slate-100 border border-slate-200 text-slate-700 font-mono text-xs px-3 py-1.5 rounded-lg">
            {location.pathname}
          </code>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Link
            to={config.homePath}
            className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-sm font-semibold transition-colors shadow-xs"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>{isEn ? config.homeLabelEn : config.homeLabelVi}</span>
          </Link>

          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{isEn ? "Go back" : "Quay lại"}</span>
          </button>
        </div>

        {portal === "customer" && (
          <nav
            aria-label={isEn ? "Quick links" : "Liên kết nhanh"}
            className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-semibold text-sky-700"
          >
            <Link to="/explore" className="inline-flex items-center min-h-[32px] px-2 hover:underline">
              {isEn ? "Explore experiences" : "Khám phá trải nghiệm"}
            </Link>
            <Link to="/search" className="inline-flex items-center min-h-[32px] px-2 hover:underline">
              {isEn ? "Search services" : "Tìm dịch vụ"}
            </Link>
            <Link to="/profile" className="inline-flex items-center min-h-[32px] px-2 hover:underline">
              {isEn ? "Account profile" : "Hồ sơ tài khoản"}
            </Link>
          </nav>
        )}
      </section>
    </main>
  );
}

export default NotFoundPage;
