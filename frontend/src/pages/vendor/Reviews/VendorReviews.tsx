import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { reviewService } from '../../../services/reviewService';
import { vendorService } from '../../../services/vendorService';
import { formatVietnamIsoDate } from '../../../utils/analyticsDateRange';
import { vendorAiService, type VendorInsightDto } from '../../../services/vendorAiService';
import type { CoachingResult } from '../../../types/vendorAi';
import { extractErrorMessage } from '../../../utils/errorHandler';
import { toast } from '../../../store/useToastStore';
import {
  Star,
  Download,
  X,
  Reply,
  Loader2,
  CheckCircle2,
  PenLine,
  BarChart3,
  RefreshCw,
  Flag,
} from 'lucide-react';

const COACHING_METHOD_LABELS: Record<string, string> = {
  HYBRID_DUAL_BRAIN: 'Phân tích tổng hợp',
  KEYWORD_HEURISTIC: 'Phân tích từ khóa',
  RULE_BASED: 'Phân tích quy tắc',
};

const COACHING_PILLAR_LABELS: Record<string, string> = {
  GUIDE: 'Hướng dẫn viên',
  SAFETY: 'An toàn',
  PUNCTUALITY: 'Đúng giờ',
  VALUE: 'Giá trị',
};

const COACHING_PRIORITY_LABELS: Record<string, string> = {
  HIGH: 'Ưu tiên cao',
  MEDIUM: 'Ưu tiên vừa',
  LOW: 'Khuyến nghị thêm',
};
import { 
  AtlasPageHeader, 
  AtlasMetricCard, 
  AtlasBadge, 
  AtlasAvatar, 
  AtlasButton,
  AtlasPagination
} from '../../../components/vendor/atlas/AtlasDesignSystem';
import { formatDisplayCode } from '../../../utils/displayCode';

interface ReviewItem {
  id: string;
  customerName: string;
  avatarText: string;
  orderCode: string;
  serviceName: string;
  slotTime: string;
  rating: number;
  date: string;
  criteria: {
    safety: number;
    guide: number;
    equipment: number;
    scenery: number;
  };
  content: string;
  photos: string[];
  isFlagged?: boolean;
  isVisible?: boolean;
  reply?: {
    author: string;
    time: string;
    text: string;
  };
}

export function VendorReviews() {
  const [starFilter, setStarFilter] = useState<number | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [_isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmittingReply, setIsSubmittingReply] = useState(false);
  const [isDraftingReply, setIsDraftingReply] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Reply to review modal
  const [replyingReviewId, setReplyingReviewId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyTone, setReplyTone] = useState<'PROFESSIONAL' | 'WARM' | 'CONCISE'>('PROFESSIONAL');
  const [altShortReply, setAltShortReply] = useState<string | null>(null);
  const [flaggingReviewId, setFlaggingReviewId] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState('');
  const [isFlagging, setIsFlagging] = useState(false);

  // AI Review Coaching & History modal state
  const [isCoachingModalOpen, setIsCoachingModalOpen] = useState(false);
  const [coachingTab, setCoachingTab] = useState<'history' | 'run'>('history');
  const [coachingHistory, setCoachingHistory] = useState<VendorInsightDto[]>([]);
  const [coachingHistoryLoading, setCoachingHistoryLoading] = useState(false);
  const [coachingHistoryError, setCoachingHistoryError] = useState<string | null>(null);
  const [runningCoaching, setRunningCoaching] = useState(false);
  const [latestCoachingResult, setLatestCoachingResult] = useState<CoachingResult | null>(null);

  const loadCoachingHistory = useCallback(async () => {
    setCoachingHistoryLoading(true);
    setCoachingHistoryError(null);
    try {
      const res = await vendorAiService.getReviewCoachingHistory(10);
      setCoachingHistory(res);
    } catch (err) {
      setCoachingHistoryError(extractErrorMessage(err, 'Không thể tải lịch sử phân tích đánh giá.'));
    } finally {
      setCoachingHistoryLoading(false);
    }
  }, []);

  const handleOpenCoachingModal = () => {
    setIsCoachingModalOpen(true);
    setCoachingTab('history');
    void loadCoachingHistory();
  };

  const handleRunCoaching = async () => {
    setRunningCoaching(true);
    try {
      const res = await vendorAiService.getReviewCoaching(undefined, 90);
      setLatestCoachingResult(res);
      toast.success('Đã hoàn tất phân tích đánh giá 90 ngày gần nhất.');
      void loadCoachingHistory();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Không thể chạy phân tích AI lúc này.'));
    } finally {
      setRunningCoaching(false);
    }
  };

  const parseInsightPayload = (payloadJson: string): Partial<CoachingResult> | null => {
    try {
      const parsed = JSON.parse(payloadJson) as Partial<CoachingResult>;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleAiDraftReply = async () => {
    if (!replyingReviewId) return;
    try {
      setIsDraftingReply(true);
      setAltShortReply(null);
      const res = await vendorAiService.draftReply(replyingReviewId, replyTone);
      if (res && res.draftedReply) {
        setReplyText(res.draftedReply);
        if (res.alternativeShortReply) setAltShortReply(res.alternativeShortReply);
        showToast('AI đã soạn phản hồi chu đáo!');
      }
    } catch (err) {
      console.error('[ReplyDraft] Failed:', err);
      toast.error('Không thể sinh phản hồi AI lúc này.');
    } finally {
      setIsDraftingReply(false);
    }
  };

  const handleFlagReviewSubmit = async () => {
    if (!flaggingReviewId || !flagReason.trim()) return;
    try {
      setIsFlagging(true);
      await reviewService.flagReview(flaggingReviewId, flagReason.trim());
      setReviews((prev) =>
        prev.map((r) => (r.id === flaggingReviewId ? { ...r, isFlagged: true } : r)),
      );
      toast.success('Đã gửi báo cáo đánh giá để kiểm duyệt.');
      setFlaggingReviewId(null);
      setFlagReason('');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Không thể báo cáo đánh giá.'));
    } finally {
      setIsFlagging(false);
    }
  };

  const fetchReviews = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const res = await reviewService.getVendorReviews(0, 50);
      if (res && res.content && Array.isArray(res.content)) {
        const allReviews = [...res.content];
        if ((res.totalPages || 1) > 1) {
          const extraPages = Math.min(res.totalPages - 1, 9);
          const extraResults = await Promise.allSettled(
            Array.from({ length: extraPages }, (_, idx) => reviewService.getVendorReviews(idx + 1, 50)),
          );
          extraResults.forEach((p) => {
            if (p.status === 'fulfilled' && Array.isArray(p.value?.content)) {
              allReviews.push(...p.value.content);
            }
          });
        }
        const needsServiceNames = allReviews.some((review) => review.serviceId && !review.serviceName?.trim());
        const services = needsServiceNames ? await vendorService.getMyServices().catch(() => []) : [];
        const serviceMap = new Map((services || []).map((service) => [service.id, service.name]));
        const mapped: ReviewItem[] = allReviews.map((r) => ({
          id: r.id,
          customerName: r.customerName || 'Du khách DANASEA',
          avatarText: (r.customerName || 'DK').slice(0, 2).toUpperCase(),
          orderCode: r.subOrderId ? `#${formatDisplayCode(r.subOrderId, 'SUB')}` : '#DON-HANG',
          serviceName: r.serviceName?.trim() || (r.serviceId && serviceMap.get(r.serviceId)) || 'Trải nghiệm du lịch biển',
          slotTime: r.createdAt ? new Date(r.createdAt).toLocaleDateString('vi-VN') : '',
          rating: Number(r.rating) || 0,
          date: r.createdAt ? new Date(r.createdAt).toLocaleString('vi-VN') : '',
          criteria: { safety: 0, guide: 0, equipment: 0, scenery: 0 },
          content: r.comment || '',
          photos: r.images || [],
          isFlagged: Boolean(r.isFlagged),
          isVisible: r.isVisible !== false,
          reply: r.vendorReply
            ? {
                author: 'Đơn vị tổ chức',
                time: r.vendorRepliedAt ? new Date(r.vendorRepliedAt).toLocaleString('vi-VN') : '',
                text: r.vendorReply,
              }
            : undefined,
        }));
        setReviews(mapped);
      } else {
        setReviews([]);
      }
    } catch (err) {
      console.warn('[VendorReviews] Lỗi tải đánh giá từ backend:', err);
      setReviews([]);
      setLoadError('Không thể tải danh sách đánh giá. Vui lòng thử lại.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  // Save review reply
  const handleSaveReply = async () => {
    if (!replyingReviewId || !replyText.trim()) return;

    try {
      setIsSubmittingReply(true);
      const updated = await reviewService.replyVendorReview(replyingReviewId, replyText.trim());

      setReviews(prev => prev.map(r => {
        if (r.id === replyingReviewId) {
          return {
            ...r,
            reply: {
              author: 'Đại diện cơ sở tổ chức',
              time: updated.vendorRepliedAt ? new Date(updated.vendorRepliedAt).toLocaleString('vi-VN') : 'Vừa xong',
              text: updated.vendorReply || replyText.trim(),
            }
          };
        }
        return r;
      }));

      toast.success('Đã lưu phản hồi đánh giá công khai thành công!');
      setReplyingReviewId(null);
      setReplyText('');
      void fetchReviews();
    } catch (err: unknown) {
      console.error('[VendorReviews] Lỗi gửi phản hồi:', err);
      let msg = 'Không thể gửi phản hồi.';
      if (err && typeof err === 'object' && 'response' in err) {
        const resp = (err as { response?: { data?: { message?: string } } }).response;
        if (resp?.data?.message) msg = resp.data.message;
      }
      toast.error('Lỗi: ' + msg);
    } finally {
      setIsSubmittingReply(false);
    }
  };

  // Export CSAT
  const handleExportCSAT = () => {
    const csvCell = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
    const csvRows = [
      ['Mã đánh giá', 'Khách hàng', 'Mã đơn', 'Dịch vụ', 'Số sao', 'Ngày', 'Nội dung', 'Phản hồi nhà cung cấp'].map(csvCell),
      ...reviews.map(r => [
        csvCell(r.id),
        csvCell(r.customerName),
        csvCell(r.orderCode),
        csvCell(r.serviceName),
        csvCell(r.rating.toString()),
        csvCell(r.date),
        csvCell(r.content),
        csvCell(r.reply ? r.reply.text : 'Chưa phản hồi'),
      ]),
    ];

    const csvString = '\uFEFF' + csvRows.map(e => e.join(',')).join('\r\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    try {
      link.href = url;
      link.download = `DANASEA_CSAT_REPORT_${formatVietnamIsoDate()}.csv`;
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      URL.revokeObjectURL(url);
    }
    showToast('Đã xuất báo cáo CSAT thành công!');
  };

  const totalReviews = reviews.length;
  const avgRating = totalReviews > 0
    ? (reviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews).toFixed(1)
    : '0.0';
  const repliedCount = reviews.filter((r) => r.reply).length;
  const replyRate = totalReviews > 0
    ? `${Math.round((repliedCount / totalReviews) * 100)}%`
    : '0%';

  const filteredReviews = reviews.filter(r => {
    if (starFilter === 'ALL') return true;
    return r.rating === starFilter;
  });

  const totalPages = Math.max(1, Math.ceil(filteredReviews.length / pageSize));
  const paginatedReviews = filteredReviews.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
      {/* 1. Top Page Header (Atlas Page Header) */}
      <AtlasPageHeader
        title="Đánh giá của khách"
        actions={
          <div className="flex items-center gap-2">
            <AtlasButton
              variant="outline"
              size="md"
              onClick={handleOpenCoachingModal}
              icon={<BarChart3 className="w-4 h-4 text-sky-700" />}
            >
              Phân tích AI
            </AtlasButton>
            <AtlasButton
              variant="outline"
              size="md"
              onClick={handleExportCSAT}
              icon={<Download className="w-4 h-4 text-slate-500" />}
            >
              Xuất CSAT
            </AtlasButton>
          </div>
        }
      />

      {/* 2. 4-Card Summary Strip for Reviews Tab (Atlas CSAT Metrics) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AtlasMetricCard
          label="Điểm CSAT trung bình"
          value={avgRating}
          accent="amber"
        />

        <AtlasMetricCard
          label="Tổng lượt đánh giá"
          value={totalReviews}
        />

        <AtlasMetricCard
          label="Tỷ lệ phản hồi CSKH"
          value={replyRate}
          accent="emerald"
        />

        <AtlasMetricCard
          label="Đánh giá cần phản hồi"
          value={totalReviews - repliedCount}
        />
      </div>

      {/* 3. REVIEWS VIEW */}
      <div className="space-y-4">
          {/* Star Filter Tabs */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200/70 inline-flex flex-wrap">
            <button 
              onClick={() => { setStarFilter('ALL'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                starFilter === 'ALL' 
                  ? 'bg-white text-slate-900 shadow-xs font-bold' 
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              Tất cả ({reviews.length})
            </button>
            {[5, 4, 3, 2, 1].map((stars) => {
              const count = reviews.filter((r) => r.rating === stars).length;
              return (
                <button 
                  key={stars}
                  onClick={() => { setStarFilter(stars); setPage(1); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                    starFilter === stars 
                      ? 'bg-white text-slate-900 shadow-xs font-bold' 
                      : 'text-slate-600 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span>{stars} sao</span>
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span className="font-mono text-[11px] text-slate-500">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Reviews Feed */}
          {_isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs animate-pulse flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-200" />
                      <div className="space-y-1.5">
                        <div className="w-32 h-4 bg-slate-200 rounded" />
                        <div className="w-48 h-3 bg-slate-100 rounded" />
                      </div>
                    </div>
                    <div className="w-20 h-4 bg-slate-200 rounded" />
                  </div>
                  <div className="w-full h-12 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center p-16 text-center bg-white rounded-xl border border-rose-200/80">
              <div className="w-12 h-12 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600 mb-3">
                <Star className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">{loadError}</h3>
              <button
                type="button"
                onClick={fetchReviews}
                className="mt-4 px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          ) : filteredReviews.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-16 text-center bg-white rounded-xl border border-slate-200/80">
              <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                <Star className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">Chưa có lượt đánh giá nào</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {starFilter === 'ALL'
                  ? 'Đối tác chưa nhận được đánh giá nào từ du khách cho các dịch vụ đã hoàn thành.'
                  : `Không có đánh giá nào đạt mức ${starFilter} sao.`}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {paginatedReviews.map((rev) => (
                <article key={rev.id} className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <AtlasAvatar name={rev.customerName} size="md" />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-slate-900">{rev.customerName}</h3>
                          {rev.isFlagged && (
                            <AtlasBadge label="Đã báo cáo" variant="warning" showDot={false} />
                          )}
                          {rev.isVisible === false && (
                            <AtlasBadge label="Đã ẩn" variant="neutral" showDot={false} />
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">{rev.serviceName} • {rev.slotTime}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs">
                      <div className="flex text-amber-500">
                        {Array.from({ length: rev.rating }).map((_, idx) => (
                          <Star key={idx} className="w-4 h-4 fill-amber-400 text-amber-400" />
                        ))}
                      </div>
                      <span className="text-slate-400 text-xs font-mono">{rev.date}</span>
                    </div>
                  </div>

                  <p className="text-sm text-slate-700 leading-relaxed">{rev.content}</p>

                  {rev.photos.length > 0 && (
                    <div className="flex items-center gap-2.5 pt-0.5">
                      {rev.photos.map((p, idx) => (
                        <div key={idx} className="w-16 h-16 rounded-xl border border-slate-200/80 overflow-hidden">
                          <img src={p} alt="Review attachment" className="w-full h-full object-cover" />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Existing Reply */}
                  {rev.reply ? (
                    <div className="mt-1 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col gap-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <Reply className="w-3.5 h-3.5 text-slate-600" />
                          <span className="font-bold text-sm text-slate-900">{rev.reply.author}</span>
                          <span className="text-slate-400 text-xs font-mono">• {rev.reply.time}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <AtlasBadge label="Đã phản hồi" variant="success" />
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingReviewId(rev.id);
                              setReplyText(rev.reply?.text || '');
                            }}
                            className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded-md transition-colors cursor-pointer"
                            title="Chỉnh sửa phản hồi"
                          >
                            <PenLine className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-slate-600 pl-5 text-xs leading-relaxed">“{rev.reply.text}”</p>
                    </div>
                  ) : (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      {!rev.isFlagged && (
                        <AtlasButton
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setFlaggingReviewId(rev.id);
                            setFlagReason('');
                          }}
                          icon={<Flag className="w-3.5 h-3.5 text-slate-500" />}
                        >
                          Báo cáo
                        </AtlasButton>
                      )}
                      <AtlasButton
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setReplyingReviewId(rev.id);
                          setReplyText('');
                          setAltShortReply(null);
                        }}
                        icon={<Reply className="w-3.5 h-3.5" />}
                      >
                        Phản hồi đánh giá
                      </AtlasButton>
                    </div>
                  )}
                </article>
              ))}

              {filteredReviews.length > pageSize && (
                <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-xs">
                  <AtlasPagination
                    currentPage={page}
                    totalPages={totalPages}
                    totalItems={filteredReviews.length}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={(newSize) => {
                      setPageSize(newSize);
                      setPage(1);
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>

      {/* Reply Review Modal */}
      {replyingReviewId && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl flex flex-col gap-4 border border-slate-200/90">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 font-display">
                <Reply className="w-4 h-4 text-slate-700" />
                {reviews.find(r => r.id === replyingReviewId)?.reply ? 'Chỉnh sửa phản hồi cho du khách' : 'Phản hồi công khai cho du khách'}
              </h3>
              <button onClick={() => setReplyingReviewId(null)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-xs font-semibold text-slate-700">Nội dung phản hồi từ đại diện đối tác</label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={replyTone}
                    onChange={(e) => setReplyTone(e.target.value as 'PROFESSIONAL' | 'WARM' | 'CONCISE')}
                    aria-label="Giọng văn phản hồi"
                    className="h-7 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none"
                  >
                    <option value="PROFESSIONAL">Chuyên nghiệp</option>
                    <option value="WARM">Thân thiện</option>
                    <option value="CONCISE">Ngắn gọn</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAiDraftReply}
                    disabled={isDraftingReply}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200 cursor-pointer transition-colors disabled:opacity-50"
                    title="Gợi ý phản hồi chu đáo, chuẩn văn phong dịch vụ"
                  >
                    {isDraftingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PenLine className="w-3.5 h-3.5 text-slate-600" />}
                    <span>{isDraftingReply ? 'Đang tạo gợi ý...' : 'Gợi ý phản hồi'}</span>
                  </button>
                </div>
              </div>
              {altShortReply && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                  <span className="text-slate-600 truncate">Bản rút gọn: “{altShortReply}”</span>
                  <button
                    type="button"
                    onClick={() => setReplyText(altShortReply)}
                    className="text-sky-700 font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    Dùng bản này
                  </button>
                </div>
              )}
              <textarea 
                rows={4}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Viết phản hồi chu đáo, thể hiện sự trân trọng và chuyên nghiệp của cơ sở..."
                className="w-full p-3.5 rounded-xl bg-white text-slate-900 text-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900 resize-none leading-relaxed"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
              <AtlasButton
                variant="outline"
                size="sm"
                onClick={() => setReplyingReviewId(null)}
              >
                Hủy bỏ
              </AtlasButton>
              <AtlasButton
                variant="primary"
                size="sm"
                onClick={handleSaveReply}
                disabled={isSubmittingReply || !replyText.trim()}
                icon={isSubmittingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : undefined}
              >
                {isSubmittingReply
                  ? 'Đang gửi...'
                  : reviews.find(r => r.id === replyingReviewId)?.reply
                  ? 'Cập nhật phản hồi'
                  : 'Đăng phản hồi'}
              </AtlasButton>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* AI Review Coaching & History Modal */}
      {isCoachingModalOpen && createPortal(
        <div
          className="fixed inset-0 z-[100] bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setIsCoachingModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="coaching-modal-title"
            className="bg-white rounded-2xl border border-slate-200/80 max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
              <h3 id="coaching-modal-title" className="text-base font-bold text-slate-900">
                Phân tích chất lượng đánh giá
              </h3>
              <button
                type="button"
                onClick={() => setIsCoachingModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pt-4 shrink-0">
              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => setCoachingTab('history')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    coachingTab === 'history'
                      ? 'bg-white text-slate-900 font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Lịch sử phân tích ({coachingHistory.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCoachingTab('run')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    coachingTab === 'run'
                      ? 'bg-white text-slate-900 font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Phân tích mới
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {coachingTab === 'history' ? (
                coachingHistoryLoading ? (
                  <div className="space-y-3">
                    {[1, 2].map((i) => (
                      <div key={i} className="rounded-xl border border-slate-200/80 p-4 space-y-2 bg-slate-50">
                        <div className="h-4 w-1/3 rounded bg-slate-200/80" />
                        <div className="h-3.5 w-2/3 rounded bg-slate-200/60" />
                      </div>
                    ))}
                  </div>
                ) : coachingHistoryError ? (
                  <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-6 text-center space-y-3">
                    <p className="text-xs font-medium text-rose-800">{coachingHistoryError}</p>
                    <button
                      type="button"
                      onClick={() => void loadCoachingHistory()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Thử lại</span>
                    </button>
                  </div>
                ) : coachingHistory.length === 0 ? (
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-8 text-center space-y-3">
                    <p className="text-sm font-semibold text-slate-800">Chưa có bản phân tích nào</p>
                    <AtlasButton
                      variant="primary"
                      size="sm"
                      onClick={() => setCoachingTab('run')}
                    >
                      Chạy phân tích mới
                    </AtlasButton>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {coachingHistory.map((item) => {
                      const payload = parseInsightPayload(item.payloadJson);
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-mono tabular-nums text-slate-600">
                              {new Date(item.createdAt).toLocaleString('vi-VN')}
                            </span>
                            <AtlasBadge label={COACHING_METHOD_LABELS[item.analysisMethod] || 'Phân tích đánh giá'} variant="info" showDot={false} />
                          </div>
                          {payload && (
                            <div className="flex items-center gap-4 text-xs text-slate-700">
                              {typeof payload.totalReviewsAnalyzed === 'number' && (
                                <span className="font-mono tabular-nums">
                                  {payload.totalReviewsAnalyzed} đánh giá
                                </span>
                              )}
                              {typeof payload.averageRating === 'number' && (
                                <span className="font-mono tabular-nums font-semibold">
                                  TB {payload.averageRating.toFixed(1)} / 5
                                </span>
                              )}
                            </div>
                          )}
                          {payload?.actionItems && payload.actionItems.length > 0 && (
                            <ul className="space-y-1.5 pt-2 border-t border-slate-100">
                              {payload.actionItems.slice(0, 3).map((act, idx) => (
                                <li key={idx} className="text-xs text-slate-700 leading-relaxed">
                                  <span className="font-semibold text-slate-900">{act.title}:</span>{' '}
                                  {act.recommendation}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-sm font-medium text-slate-700">
                      Tổng hợp điểm mạnh và khuyến nghị từ đánh giá 90 ngày gần nhất.
                    </p>
                    <AtlasButton
                      variant="primary"
                      size="sm"
                      disabled={runningCoaching}
                      onClick={() => void handleRunCoaching()}
                    >
                      {runningCoaching ? 'Đang phân tích...' : 'Chạy phân tích 90 ngày'}
                    </AtlasButton>
                  </div>

                  {latestCoachingResult && (
                    <div className="space-y-4 pt-2 border-t border-slate-100">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {Object.values(latestCoachingResult.pillars || {}).map((p) => (
                          <div
                            key={p.pillar}
                            className="rounded-xl border border-slate-200/80 bg-slate-50 p-3"
                          >
                            <p className="text-[11px] font-semibold text-slate-500">{COACHING_PILLAR_LABELS[p.pillar] || p.pillar}</p>
                            <p className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-0.5">
                              {p.scoreOutOf10}/10
                            </p>
                          </div>
                        ))}
                      </div>

                      {latestCoachingResult.actionItems && latestCoachingResult.actionItems.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs font-bold text-slate-900">Hành động đề xuất</p>
                          {latestCoachingResult.actionItems.map((act, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">{act.title}</span>
                                <AtlasBadge label={COACHING_PRIORITY_LABELS[act.priority] || act.priority} variant={act.priority === 'HIGH' ? 'danger' : 'warning'} showDot={false} />
                              </div>
                              <p className="text-slate-600 leading-relaxed">{act.recommendation}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Flag Review Modal */}
      {flaggingReviewId && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl flex flex-col gap-4 border border-slate-200/90">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 font-display">
                <Flag className="w-4 h-4 text-amber-600" />
                <span>Báo cáo đánh giá vi phạm</span>
              </h3>
              <button
                type="button"
                onClick={() => setFlaggingReviewId(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">Lý do báo cáo *</label>
              <textarea
                rows={3}
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                placeholder="Mô tả nội dung spam, ngôn từ không phù hợp hoặc thông tin sai sự thật..."
                className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 resize-none"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
              <AtlasButton variant="outline" size="sm" onClick={() => setFlaggingReviewId(null)}>
                Hủy bỏ
              </AtlasButton>
              <AtlasButton
                variant="primary"
                size="sm"
                disabled={isFlagging || !flagReason.trim()}
                onClick={() => void handleFlagReviewSubmit()}
              >
                {isFlagging ? 'Đang gửi...' : 'Gửi báo cáo'}
              </AtlasButton>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-sm border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
