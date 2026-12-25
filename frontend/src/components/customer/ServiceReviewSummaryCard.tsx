import { useEffect, useState, useCallback } from 'react';
import { Star, Quote, AlertCircle, RotateCcw } from 'lucide-react';
import { aiService, type ReviewSummaryResponse } from '../../services/aiService';

interface ServiceReviewSummaryCardProps {
  serviceId: string;
  language: 'vi' | 'en';
}

const STAR_LEVELS = [5, 4, 3, 2, 1] as const;

export function ServiceReviewSummaryCard({ serviceId, language }: ServiceReviewSummaryCardProps) {
  const isEn = language === 'en';
  const [data, setData] = useState<ReviewSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await aiService.getReviewSummary(serviceId);
      setData(res);
    } catch {
      setError(isEn ? 'Unable to load review summary.' : 'Không thể tải tóm tắt đánh giá.');
    } finally {
      setLoading(false);
    }
  }, [serviceId, isEn]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-3 mb-6">
        <div className="h-4 w-44 rounded bg-slate-200 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="h-12 rounded-xl bg-slate-200/80 animate-pulse" />
          <div className="h-12 rounded-xl bg-slate-200/80 animate-pulse" />
          <div className="h-12 rounded-xl bg-slate-200/80 animate-pulse" />
        </div>
        <div className="h-10 rounded-xl bg-slate-200/60 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between gap-3 mb-6 text-xs text-slate-700">
        <div className="flex items-center gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 font-semibold shrink-0 cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{isEn ? 'Retry' : 'Thử lại'}</span>
        </button>
      </div>
    );
  }

  if (!data || data.status === 'NO_REVIEWS' || data.totalPublicReviews === 0) {
    return null;
  }

  const avg = data.publicAverageRating ?? data.sampledAverageRating ?? 0;
  const distribution = data.ratingDistribution ?? {};

  return (
    <section
      aria-label={isEn ? 'Review summary' : 'Tóm tắt đánh giá'}
      className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 mb-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            {isEn ? 'Review Summary' : 'Tổng hợp đánh giá khách hàng'}
          </h3>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900 tabular-nums">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            <span>{Number(avg).toFixed(1)}</span>
            <span className="font-normal text-slate-500">({data.totalPublicReviews})</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
          {STAR_LEVELS.map((star) => {
            const count = Number(distribution[String(star)] ?? 0);
            return (
              <span
                key={star}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 font-medium"
              >
                <span>{isEn ? `${star} ${star === 1 ? 'star' : 'stars'}` : `${star} sao`}</span>
                <span className="text-slate-500">({count})</span>
              </span>
            );
          })}
        </div>
      </div>

      {data.highlights.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.highlights.slice(0, 4).map((item) => (
            <blockquote
              key={item.id}
              className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed flex items-start gap-2"
            >
              <Quote className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-1">
                <p className="line-clamp-3">{item.comment}</p>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 tabular-nums">
                  {item.rating}/5
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                </span>
              </div>
            </blockquote>
          ))}
        </div>
      )}
    </section>
  );
}
