import { useNavigate } from "react-router-dom";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import type { ReportAlertDto } from "../../../../services/vendorReportService";

interface MarineOperationsBannerProps {
  alerts?: ReportAlertDto[];
}

function getAlertTarget(issueType?: string): { path: string; cta: string } {
  const key = String(issueType || "").toUpperCase();
  if (key.includes("OVERLOAD") || key.includes("SLOT")) {
    return { path: "/vendor/schedule", cta: "Điều phối ca" };
  }
  if (key.includes("CANCEL") || key.includes("RATING")) {
    return { path: "/vendor/analytics", cta: "Xem phân tích" };
  }
  return { path: "/vendor/schedule", cta: "Kiểm tra lịch" };
}

export function MarineOperationsBanner({ alerts = [] }: MarineOperationsBannerProps) {
  const navigate = useNavigate();

  if (alerts.length === 0) {
    return null;
  }

  return (
    <section aria-label="Cảnh báo vận hành cần xử lý" className="space-y-2" role="region">
      {alerts.map((alert, idx) => {
        const sev = String(alert.severity || alert.level || "WARNING").toUpperCase();
        const isCritical = sev === "CRITICAL";
        const action = getAlertTarget(alert.issueType);
        return (
          <div
            key={`${alert.issueType || "alert"}-${idx}`}
            className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
              isCritical
                ? "bg-rose-50 border-rose-200 text-rose-900"
                : "bg-amber-50 border-amber-200 text-amber-900"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-bold shrink-0">
                {isCritical ? "Cảnh báo nghiêm trọng:" : "Lưu ý vận hành:"}
              </span>
              <span className="font-medium truncate">{alert.message}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate(action.path)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <span>{action.cta}</span>
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </section>
  );
}
