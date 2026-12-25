import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ThumbsUp, ThumbsDown, Star, Clock, MapPin, AlertCircle, RotateCcw } from 'lucide-react';
import { aiService, type AiDiscoveryResult } from '../../services/aiService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';

interface AiRecommendationsSectionProps {
  language: 'vi' | 'en';
}

const REASON_LABELS: Record<string, { vi: string; en: string }> = {
  MATCHES_INTEREST: { vi: 'Đúng sở thích', en: 'Matches interest' },
  MATCHES_BUDGET: { vi: 'Vừa ngân sách', en: 'Within budget' },
  WITHIN_TOTAL_BUDGET: { vi: 'Vừa ngân sách', en: 'Within budget' },
  HIGH_RATING: { vi: 'Đánh giá cao', en: 'Top rated' },
  WISHLISTED: { vi: 'Đã lưu trước đó', en: 'In wishlist' },
  RECENTLY_VIEWED: { vi: 'Đã xem gần đây', en: 'Recently viewed' },
  NEARBY: { vi: 'Gần vị trí bạn', en: 'Nearby' },
  DISTANCE_KNOWN: { vi: 'Có khoảng cách cụ thể', en: 'Distance available' },
  WEATHER_SAFE: { vi: 'An toàn thời tiết', en: 'Weather safe' },
  AVAILABLE_SLOT: { vi: 'Còn chỗ trống', en: 'Available slot' },
  CURRENT_BOOKABLE_OPTION: { vi: 'Còn chỗ đặt được', en: 'Bookable now' },
  PARTY_QUOTE: { vi: 'Báo giá theo nhóm', en: 'Group quote' },
  QUYET_RELEVANCE_SUGGESTION: { vi: 'Liên quan nhất', en: 'High relevance' },
  CONSENTED_PREFERENCE_SIGNALS: { vi: 'Phù hợp sở thích bạn', en: 'Matches your profile' },
};

const HIDDEN_REASONS = new Set(['PUBLISHED']);

function formatReason(code: string, isEn: boolean): string {
  const key = code.trim().toUpperCase();
  if (REASON_LABELS[key]) return isEn ? REASON_LABELS[key].en : REASON_LABELS[key].vi;
  return key.replace(/_/g, ' ').toLowerCase();
}

export function AiRecommendationsSection({ language }: AiRecommendationsSectionProps) {
  const isEn = language === 'en';
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [result, setResult] = useState<AiDiscoveryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'POSITIVE' | 'NEGATIVE'>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);

  const loadRecommendations = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await aiService.getRecommendations({
        limit: 6,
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

  const handleFeedback = async (serviceId: string, signal: 'POSITIVE' | 'NEGATIVE') => {
    const recId = result?.recommendationId;
    if (!recId || sendingId === serviceId) return;
    setSendingId(serviceId);
    try {
      const key = `fb-${recId}-${serviceId}-${signal}`;
      await aiService.sendRecommendationFeedback(recId, serviceId, signal, key);
      setFeedbackMap((prev) => ({ ...prev, [serviceId]: signal }));
      toast.success(isEn ? 'Feedback saved.' : 'Đã ghi nhận phản hồi gợi ý.');
    } catch {
      toast.error(isEn ? 'Could not save feedback.' : 'Không thể gửi phản hồi lúc này.');
    } finally {
      setSendingId(null);
    }
  };

  if (!isAuthenticated) return null;

  return (
    <section
      aria-label={isEn ? 'Recommended for you' : 'Gợi ý phù hợp với bạn'}
      className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 mb-16"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          {isEn ? 'Recommended for you' : 'Gợi ý phù hợp với bạn'}
        </h2>
        <Link
          to="/profile"
          className="text-sm font-semibold text-sky-700 hover:text-sky-800 hover:underline"
        >
          {isEn ? 'Tune preferences' : 'Chỉnh sở thích'}
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="h-5 w-2/3 rounded bg-slate-200 animate-pulse" />
              <div className="h-4 w-full rounded bg-slate-100 animate-pulse" />
              <div className="h-4 w-1/2 rounded bg-slate-100 animate-pulse" />
              <div className="h-9 w-full rounded-xl bg-slate-200/70 animate-pulse" />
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
            onClick={() => void loadRecommendations()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 font-semibold text-xs hover:bg-rose-100 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isEn ? 'Retry' : 'Thử lại'}</span>
          </button>
        </div>
      ) : !result || result.candidates.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-6 py-10 text-center text-sm text-slate-600">
          {isEn
            ? 'No matching recommendations yet. Update your preferences in Profile.'
            : 'Chưa có gợi ý phù hợp. Bạn có thể cập nhật sở thích trong trang Hồ sơ.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {result.candidates.map((cand) => {
            const svc = cand.service;
            const voted = feedbackMap[svc.id];
            const minPrice = cand.minimumPartyTotal ?? svc.options?.[0]?.partyTotal ?? svc.options?.[0]?.unitPrice;

            return (
              <article
                key={svc.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4 hover:border-sky-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/tour/${svc.id}`}
                      className="text-base font-bold text-slate-900 hover:text-sky-700 line-clamp-2 leading-snug"
                    >
                      {svc.name}
                    </Link>
                    {svc.reviewCount > 0 && svc.averageRating != null && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900 tabular-nums shrink-0">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {Number(svc.averageRating).toFixed(1)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    {svc.durationMinutes ? (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {svc.durationMinutes} {isEn ? 'min' : 'phút'}
                      </span>
                    ) : null}
                    {cand.distanceKm != null ? (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {cand.distanceKm.toFixed(1)} km
                      </span>
                    ) : svc.address ? (
                      <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{svc.address}</span>
                      </span>
                    ) : null}
                  </div>

                  {(() => {
                    const visibleReasons = cand.reasonCodes.filter(
                      (code) => !HIDDEN_REASONS.has(code.trim().toUpperCase())
                    );
                    if (visibleReasons.length === 0) return null;
                    return (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleReasons.slice(0, 3).map((code) => (
                          <span
                            key={code}
                            className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-medium"
                          >
                            {formatReason(code, isEn)}
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div>
                    {minPrice != null ? (
                      <span className="text-base font-extrabold text-slate-900 tabular-nums">
                        {Number(minPrice).toLocaleString('vi-VN')} ₫
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">
                        {isEn ? 'See pricing' : 'Xem giá gói'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {result.recommendationId && (
                      <>
                        <button
                          type="button"
                          disabled={sendingId === svc.id}
                          onClick={() => void handleFeedback(svc.id, 'POSITIVE')}
                          aria-label={isEn ? 'Helpful' : 'Phù hợp'}
                          className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer ${
                            voted === 'POSITIVE'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                              : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={sendingId === svc.id}
                          onClick={() => void handleFeedback(svc.id, 'NEGATIVE')}
                          aria-label={isEn ? 'Not interested' : 'Chưa phù hợp'}
                          className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer ${
                            voted === 'NEGATIVE'
                              ? 'bg-rose-50 border-rose-300 text-rose-700'
                              : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <Link
                      to={`/tour/${svc.id}`}
                      className="h-8 px-3 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center justify-center transition-colors"
                    >
                      {isEn ? 'View' : 'Xem'}
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
