import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Calendar,
  ArrowLeft,
  AlertCircle,
  RotateCcw,
  Check,
  Archive,
  RefreshCw,
  History,
  Plus,
} from 'lucide-react';
import { useAuthStore } from '../../../store/useAuthStore';
import { useAuthHydrated } from '../../../hooks/useAuthHydrated';
import { useLanguageStore } from '../../../store/useLanguageStore';
import { toast } from '../../../store/useToastStore';
import {
  aiService,
  type AiItineraryItem,
  type ItineraryPreviewResponse,
  type ItineraryProposalResponse,
  type ItineraryRevision,
  type ItineraryPlanItemDetail,
} from '../../../services/aiService';
import { getVietnamTodayString } from '../../../utils/vietnamTime';

function addDaysToYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const [y1, m1, d1] = fromYmd.split('-').map(Number);
  const [y2, m2, d2] = toYmd.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

const LIFECYCLE_LABELS: Record<string, { vi: string; en: string; cls: string }> = {
  DRAFT: { vi: 'Bản nháp', en: 'Draft', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  ACCEPTED: { vi: 'Đã chốt', en: 'Accepted', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  STALE: { vi: 'Cần cập nhật lại', en: 'Needs update', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  ARCHIVED: { vi: 'Đã lưu trữ', en: 'Archived', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
};

function formatDateTimeShort(raw: string): string {
  if (!raw) return '—';
  return raw.replace('T', ' ').slice(0, 16);
}

export function Itineraries() {
  const { isAuthenticated } = useAuthStore();
  const hydrated = useAuthHydrated();
  const { language } = useLanguageStore();
  const isEn = language === 'en';

  const [query, setQuery] = useState('');
  const [totalBudget, setTotalBudget] = useState('');
  const [partySize, setPartySize] = useState(2);
  const todayStr = getVietnamTodayString();
  const maxWindowDateStr = addDaysToYmd(todayStr, 16);
  const [fromDate, setFromDate] = useState(() => getVietnamTodayString());
  const [toDate, setToDate] = useState(() => getVietnamTodayString());
  const [weatherSafeOnly, setWeatherSafeOnly] = useState(true);

  const [preview, setPreview] = useState<ItineraryPreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [savingAltId, setSavingAltId] = useState<string | null>(null);

  const [items, setItems] = useState<AiItineraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Record<string, ItineraryProposalResponse[]>>({});
  const [revisions, setRevisions] = useState<Record<string, ItineraryRevision[]>>({});

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await aiService.getItineraries();
      setItems(data);
    } catch {
      setError(isEn ? 'Unable to load itineraries.' : 'Không thể tải danh sách lịch trình.');
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    if (hydrated && isAuthenticated) {
      void loadList();
    }
  }, [hydrated, isAuthenticated, loadList]);

  if (!hydrated) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-56 rounded bg-slate-200 animate-pulse" />
        <div className="h-44 w-full rounded-2xl bg-slate-100 animate-pulse" />
      </main>
    );
  }
  if (!isAuthenticated) return <Navigate to="/auth" replace />;

  const buildCriteria = () => ({
    query: query.trim() || undefined,
    totalBudget: totalBudget.trim() ? Number(totalBudget) : undefined,
    partySize: Math.max(1, Number(partySize) || 1),
    from: fromDate || undefined,
    to: toDate || fromDate || undefined,
    weatherSafeOnly,
    useSavedPreferences: true,
  });

  const validateDateWindow = (): boolean => {
    const start = fromDate || todayStr;
    const end = toDate || start;
    if (start < todayStr || end > maxWindowDateStr) {
      toast.warning(
        isEn
          ? 'Dates must be within the next 16 days starting from today.'
          : 'Ngày lập lịch trình phải từ hôm nay và không quá 16 ngày tới.'
      );
      return false;
    }
    if (end < start) {
      toast.warning(isEn ? 'End date cannot be earlier than start date.' : 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu.');
      return false;
    }
    if (diffDaysYmd(start, end) > 14) {
      toast.warning(isEn ? 'Itinerary span cannot exceed 14 days.' : 'Khoảng ngày lịch trình tối đa là 14 ngày.');
      return false;
    }
    return true;
  };

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateDateWindow()) return;
    setPreviewing(true);
    setPreview(null);
    try {
      const res = await aiService.previewItinerary(buildCriteria());
      setPreview(res);
      const hasFeasiblePlan = res.alternatives.some((alt) => (alt.plan?.items?.length ?? 0) > 0);
      if (!hasFeasiblePlan) {
        toast.info(isEn ? 'No feasible plans found for these criteria.' : 'Chưa tìm được phương án phù hợp với tiêu chí này.');
      }
    } catch {
      toast.error(isEn ? 'Failed to generate preview.' : 'Không thể tạo phương án xem trước.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSaveAlternative = async (altId: string) => {
    if (!preview) return;
    setSavingAltId(altId);
    try {
      const saved = await aiService.saveItineraryPreview(preview.id, altId, `save-${preview.id}-${altId}`);
      setItems((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
      setPreview(null);
      toast.success(isEn ? 'Itinerary saved.' : 'Đã lưu lịch trình.');
    } catch {
      toast.error(isEn ? 'Could not save itinerary.' : 'Không thể lưu lịch trình này.');
    } finally {
      setSavingAltId(null);
    }
  };

  const handleCreateDirect = async () => {
    if (!validateDateWindow()) return;
    setPreviewing(true);
    try {
      const created = await aiService.createItinerary(buildCriteria(), `itn-${Date.now()}`);
      setItems((prev) => [created, ...prev]);
      toast.success(isEn ? 'Itinerary created.' : 'Đã tạo lịch trình mới.');
    } catch {
      toast.error(isEn ? 'Could not create itinerary.' : 'Không thể tạo lịch trình.');
    } finally {
      setPreviewing(false);
    }
  };

  const refreshExpandedRevisions = async (itineraryId: string) => {
    if (expandedId !== itineraryId) return;
    const revs = await aiService.getItineraryRevisions(itineraryId).catch(() => null);
    if (revs) {
      setRevisions((prev) => ({ ...prev, [itineraryId]: revs }));
    }
  };

  const handleAccept = async (item: AiItineraryItem) => {
    setBusyId(item.id);
    try {
      const updated = await aiService.acceptItinerary(item.id, item.version);
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      await refreshExpandedRevisions(item.id);
      toast.success(isEn ? 'Itinerary accepted.' : 'Đã xác nhận lịch trình.');
    } catch {
      toast.error(isEn ? 'Could not accept itinerary.' : 'Không thể chốt lịch trình.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (item: AiItineraryItem) => {
    setBusyId(item.id);
    try {
      const updated = await aiService.archiveItinerary(item.id, item.version);
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      await refreshExpandedRevisions(item.id);
      toast.success(isEn ? 'Itinerary archived.' : 'Đã lưu trữ lịch trình.');
    } catch {
      toast.error(isEn ? 'Could not archive itinerary.' : 'Không thể lưu trữ lịch trình.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReplan = async (item: AiItineraryItem) => {
    setBusyId(item.id);
    try {
      await aiService.replanItinerary(item.id, { expectedVersion: item.version });
      const [nextProps, nextRevs] = await Promise.all([
        aiService.getItineraryProposals(item.id),
        aiService.getItineraryRevisions(item.id),
      ]);
      setProposals((prev) => ({ ...prev, [item.id]: nextProps }));
      setRevisions((prev) => ({ ...prev, [item.id]: nextRevs }));
      setExpandedId(item.id);
      toast.success(isEn ? 'New replan proposal generated.' : 'Đã tạo đề xuất điều chỉnh lịch trình.');
    } catch {
      toast.error(isEn ? 'Could not replan itinerary.' : 'Không thể tạo đề xuất điều chỉnh.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleDetails = async (item: AiItineraryItem) => {
    if (expandedId === item.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.id);
    try {
      const [props, revs] = await Promise.all([
        aiService.getItineraryProposals(item.id),
        aiService.getItineraryRevisions(item.id),
      ]);
      setProposals((prev) => ({ ...prev, [item.id]: props }));
      setRevisions((prev) => ({ ...prev, [item.id]: revs }));
    } catch {
      toast.error(isEn ? 'Failed to load history.' : 'Không thể tải lịch sử thay đổi.');
    }
  };

  const handleAcceptProposal = async (item: AiItineraryItem, proposalId: string) => {
    setBusyId(item.id);
    try {
      const updated = await aiService.acceptProposal(item.id, proposalId, item.version);
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      const [nextProps, nextRevs] = await Promise.all([
        aiService.getItineraryProposals(item.id),
        aiService.getItineraryRevisions(item.id),
      ]);
      setProposals((prev) => ({ ...prev, [item.id]: nextProps }));
      setRevisions((prev) => ({ ...prev, [item.id]: nextRevs }));
      toast.success(isEn ? 'Proposal applied.' : 'Đã áp dụng đề xuất.');
    } catch {
      toast.error(isEn ? 'Could not apply proposal.' : 'Không thể áp dụng đề xuất.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectProposal = async (item: AiItineraryItem, proposalId: string) => {
    setBusyId(item.id);
    try {
      await aiService.rejectProposal(item.id, proposalId, item.version);
      const nextProps = await aiService.getItineraryProposals(item.id);
      setProposals((prev) => ({ ...prev, [item.id]: nextProps }));
      toast.success(isEn ? 'Proposal rejected.' : 'Đã từ chối đề xuất.');
    } catch {
      toast.error(isEn ? 'Could not reject proposal.' : 'Không thể từ chối đề xuất.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreRevision = async (item: AiItineraryItem, revVersion: number) => {
    setBusyId(item.id);
    try {
      await aiService.restoreItineraryRevision(item.id, revVersion, item.version);
      const nextProps = await aiService.getItineraryProposals(item.id);
      setProposals((prev) => ({ ...prev, [item.id]: nextProps }));
      toast.success(isEn ? 'Restore proposal created.' : 'Đã tạo đề xuất khôi phục phiên bản.');
    } catch {
      toast.error(isEn ? 'Could not restore revision.' : 'Không thể khôi phục phiên bản.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="min-h-screen bg-[#f8fafc] pt-24 pb-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <Link
              to="/profile"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isEn ? 'Back to Profile' : 'Quay lại Hồ sơ'}</span>
            </Link>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              {isEn ? 'Marine Itineraries' : 'Lịch trình trải nghiệm biển'}
            </h1>
          </div>
        </div>

        {/* Create / Preview Form */}
        <form
          onSubmit={handlePreview}
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">
            {isEn ? 'Plan a new itinerary' : 'Lập lịch trình mới'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'What do you want to experience?' : 'Nhu cầu trải nghiệm'}
              </label>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isEn ? 'e.g. snorkeling and sunset SUP at Son Tra' : 'Ví dụ: lặn san hô buổi sáng, chèo SUP hoàng hôn ở Sơn Trà'}
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/25 focus:border-sky-600"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'From date' : 'Từ ngày'}
              </label>
              <input
                type="date"
                min={todayStr}
                max={maxWindowDateStr}
                value={fromDate}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setFromDate(nextFrom);
                  if (nextFrom && toDate && nextFrom > toDate) {
                    setToDate(nextFrom);
                  }
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'To date' : 'Đến ngày'}
              </label>
              <input
                type="date"
                min={fromDate || todayStr}
                max={maxWindowDateStr}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'Guests' : 'Số khách'}
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'Total budget (VND)' : 'Tổng ngân sách (đ)'}
              </label>
              <input
                type="number"
                min={0}
                step={50000}
                value={totalBudget}
                onChange={(e) => setTotalBudget(e.target.value)}
                placeholder="2000000"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={weatherSafeOnly}
                onChange={(e) => setWeatherSafeOnly(e.target.checked)}
                className="w-4 h-4 accent-sky-700 cursor-pointer"
              />
              <span>{isEn ? 'Only weather-safe slots' : 'Chỉ chọn ca an toàn thời tiết'}</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={previewing}
                onClick={() => void handleCreateDirect()}
                className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>{isEn ? 'Save directly' : 'Tạo và lưu ngay'}</span>
              </button>
              <button
                type="submit"
                disabled={previewing}
                className="h-10 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Calendar className="w-4 h-4" />
                <span>{previewing ? (isEn ? 'Generating...' : 'Đang tính...') : (isEn ? 'Preview options' : 'Xem phương án')}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Preview Alternatives */}
        {preview && preview.alternatives.length > 0 && (
          <section className="bg-white rounded-2xl border border-sky-200 p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">
              {isEn ? 'Preview alternatives (not reserved yet)' : 'Phương án xem trước (chưa giữ chỗ)'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {preview.alternatives.map((alt) => {
                const altItems = alt.plan?.items || [];
                const isFeasible = altItems.length > 0;
                const constraints = alt.plan?.unresolvedConstraints || [];
                return (
                  <div
                    key={alt.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono text-slate-600">{alt.id}</span>
                        {isFeasible && (
                          <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                            {Number(alt.plan.totalPrice || 0).toLocaleString('vi-VN')} ₫
                          </span>
                        )}
                      </div>
                      {isFeasible ? (
                        <ul className="space-y-1.5 text-xs text-slate-700">
                          {altItems.map((it, idx) => (
                            <li key={`${it.serviceId}-${idx}`} className="flex justify-between gap-2">
                              <span className="truncate font-medium">{it.serviceName}</span>
                              <span className="tabular-nums text-slate-500 shrink-0">{formatDateTimeShort(it.start)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 space-y-1">
                          <p className="font-semibold">
                            {isEn
                              ? 'No bookable activities match these constraints.'
                              : 'Không tìm thấy ca khả dụng phù hợp với điều kiện này.'}
                          </p>
                          {constraints.length > 0 && (
                            <p className="text-[11px] text-amber-800">{constraints.join(' · ')}</p>
                          )}
                        </div>
                      )}
                    </div>
                    {isFeasible && (
                      <button
                        type="button"
                        disabled={savingAltId === alt.id}
                        onClick={() => void handleSaveAlternative(alt.id)}
                        className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingAltId === alt.id
                          ? (isEn ? 'Saving...' : 'Đang lưu...')
                          : (isEn ? 'Save this plan' : 'Lưu phương án này')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Saved Itineraries */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            {isEn ? 'Saved itineraries' : 'Lịch trình đã lưu'}
          </h2>

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 p-5">
                  <div className="h-4 w-48 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-2/3 rounded bg-slate-100 mt-3 animate-pulse" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 flex items-center justify-between gap-3 text-sm text-rose-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadList()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Retry' : 'Thử lại'}</span>
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-600">
              {isEn
                ? 'No saved itineraries yet. Use the form above to generate one.'
                : 'Bạn chưa có lịch trình nào. Hãy điền nhu cầu ở trên để tạo phương án.'}
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const badge = LIFECYCLE_LABELS[item.lifecycle] || LIFECYCLE_LABELS.DRAFT;
                const planItems = (item.plan?.items || []) as ItineraryPlanItemDetail[];
                const isExpanded = expandedId === item.id;
                const itemProps = proposals[item.id] || [];
                const itemRevs = revisions[item.id] || [];

                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-bold text-slate-900">
                            #{item.itineraryCode || item.id.slice(0, 8)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${badge.cls}`}>
                            {isEn ? badge.en : badge.vi}
                          </span>
                          <span className="text-xs font-mono text-slate-500">v{item.version}</span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 tabular-nums">
                          {Number(item.plan?.totalPrice || 0).toLocaleString('vi-VN')} ₫ · {planItems.length}{' '}
                          {isEn ? 'activities' : 'hoạt động'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {item.lifecycle === 'DRAFT' && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleAccept(item)}
                            className="h-8 px-3 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Accept' : 'Chốt'}</span>
                          </button>
                        )}
                        {item.lifecycle !== 'ARCHIVED' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleReplan(item)}
                              className="h-8 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Replan' : 'Đề xuất lại'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleArchive(item)}
                              className="h-8 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Archive' : 'Lưu trữ'}</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleToggleDetails(item)}
                          className="h-8 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>{isExpanded ? (isEn ? 'Hide' : 'Ẩn') : (isEn ? 'History' : 'Lịch sử')}</span>
                        </button>
                      </div>
                    </div>

                    {planItems.length > 0 && (
                      <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                        {planItems.map((pi, idx) => (
                          <div
                            key={`${pi.serviceId}-${idx}`}
                            className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <Link
                                to={`/tour/${pi.serviceId}`}
                                className="font-semibold text-slate-900 hover:text-sky-700"
                              >
                                {pi.serviceName}
                              </Link>
                              <span className="text-slate-500 ml-2 tabular-nums">
                                {formatDateTimeShort(pi.start)}
                              </span>
                            </div>
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {Number(pi.partyTotal || 0).toLocaleString('vi-VN')} ₫
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {isExpanded && (
                      <div className="border-t border-slate-100 pt-3 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div className="space-y-2">
                          <h3 className="font-bold text-slate-800">
                            {isEn ? 'Proposals' : 'Đề xuất điều chỉnh'} ({itemProps.length})
                          </h3>
                          {itemProps.length === 0 ? (
                            <p className="text-slate-500">{isEn ? 'No proposals.' : 'Chưa có đề xuất nào.'}</p>
                          ) : (
                            itemProps.map((prop) => (
                              <div key={prop.id} className="rounded-xl bg-slate-50 p-3 space-y-2 border border-slate-200/80">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-slate-800">{prop.state}</span>
                                  <span className="font-mono tabular-nums text-slate-600">
                                    {Number(prop.plan?.totalPrice || 0).toLocaleString('vi-VN')} ₫
                                  </span>
                                </div>
                                {prop.state === 'PENDING' && (
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      disabled={busyId === item.id}
                                      onClick={() => void handleAcceptProposal(item, prop.id)}
                                      className="px-2.5 py-1 rounded-lg bg-sky-700 text-white font-semibold cursor-pointer"
                                    >
                                      {isEn ? 'Accept' : 'Áp dụng'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyId === item.id}
                                      onClick={() => void handleRejectProposal(item, prop.id)}
                                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                                    >
                                      {isEn ? 'Reject' : 'Từ chối'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>

                        <div className="space-y-2">
                          <h3 className="font-bold text-slate-800">
                            {isEn ? 'Revisions' : 'Phiên bản trước'} ({itemRevs.length})
                          </h3>
                          {itemRevs.length === 0 ? (
                            <p className="text-slate-500">{isEn ? 'No revisions.' : 'Chưa có phiên bản cũ.'}</p>
                          ) : (
                            itemRevs.map((rev) => (
                              <div key={rev.version} className="rounded-xl bg-slate-50 p-3 flex items-center justify-between gap-2 border border-slate-200/80">
                                <div>
                                  <span className="font-mono font-semibold text-slate-800">v{rev.version}</span>
                                  <span className="text-slate-500 ml-2">{formatDateTimeShort(rev.createdAt)}</span>
                                </div>
                                {item.lifecycle !== 'ARCHIVED' && rev.version !== item.version && (
                                  <button
                                    type="button"
                                    disabled={busyId === item.id}
                                    onClick={() => void handleRestoreRevision(item, rev.version)}
                                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold cursor-pointer"
                                  >
                                    {isEn ? 'Restore' : 'Khôi phục'}
                                  </button>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
