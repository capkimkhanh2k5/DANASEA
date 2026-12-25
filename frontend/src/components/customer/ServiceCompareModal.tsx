import { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { X, AlertCircle, RotateCcw, Star, CheckCircle2 } from 'lucide-react';
import { aiService, type CompareServicesResult } from '../../services/aiService';

interface ServiceCompareModalProps {
  serviceIds: string[];
  partySize?: number;
  language: 'vi' | 'en';
  onClose: () => void;
}

export function ServiceCompareModal({
  serviceIds,
  partySize = 1,
  language,
  onClose,
}: ServiceCompareModalProps) {
  const isEn = language === 'en';
  const [data, setData] = useState<CompareServicesResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadComparison = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await aiService.compareServices(serviceIds, { partySize });
      setData(res);
    } catch {
      setError(
        isEn
          ? 'Could not compare selected services. Please try again.'
          : 'Không thể so sánh các dịch vụ đã chọn. Vui lòng thử lại.'
      );
    } finally {
      setLoading(false);
    }
  }, [serviceIds, partySize, isEn]);

  useEffect(() => {
    void loadComparison();
  }, [loadComparison]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Compare experiences' : 'So sánh trải nghiệm'}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">
            {isEn ? 'Service Comparison' : 'So sánh chi tiết dịch vụ'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'Đóng'}
            className="w-9 h-9 rounded-xl inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-auto flex-1">
          {loading ? (
            <div className="space-y-3">
              <div className="h-10 w-full rounded-xl bg-slate-200 animate-pulse" />
              <div className="h-14 w-full rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-14 w-full rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-14 w-full rounded-xl bg-slate-100 animate-pulse" />
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center space-y-3">
              <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
              <p className="text-sm font-medium text-rose-800">{error}</p>
              <button
                type="button"
                onClick={() => void loadComparison()}
                className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-white border border-rose-200 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Retry' : 'Thử lại'}</span>
              </button>
            </div>
          ) : data && data.matrix.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className="py-3 pr-4 text-xs font-semibold text-slate-500 w-40">
                      {isEn ? 'Criteria' : 'Tiêu chí'}
                    </th>
                    {data.matrix.map((row) => {
                      const isBest = data.bestFit?.serviceId === row.serviceId;
                      return (
                        <th key={row.serviceId} className="py-3 px-3 align-top">
                          <div className="space-y-1.5">
                            <Link
                              to={`/tour/${row.serviceId}`}
                              onClick={onClose}
                              className="text-sm font-bold text-slate-900 hover:text-sky-700 line-clamp-2"
                            >
                              {row.serviceName}
                            </Link>
                            {isBest && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                {isEn ? 'Best fit' : 'Tối ưu nhất'}
                              </span>
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-slate-600">
                      {isEn ? 'Total price' : 'Tổng giá'}
                    </td>
                    {data.matrix.map((row) => (
                      <td key={row.serviceId} className="py-3 px-3 font-mono font-bold text-slate-900 tabular-nums">
                        {row.partyTotal != null
                          ? `${Number(row.partyTotal).toLocaleString('vi-VN')} ₫`
                          : (isEn ? 'Unavailable' : 'Chưa có giá')}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-slate-600">
                      {isEn ? 'Availability' : 'Trạng thái ca'}
                    </td>
                    {data.matrix.map((row) => (
                      <td key={row.serviceId} className="py-3 px-3 tabular-nums">
                        <span className={row.availability === 'AVAILABLE' ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                          {row.availability === 'AVAILABLE'
                            ? (isEn ? `${row.bookableSlots} open slots` : `${row.bookableSlots} ca còn chỗ`)
                            : (isEn ? 'Sold out' : 'Hết ca trống')}
                        </span>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-slate-600">
                      {isEn ? 'Duration' : 'Thời lượng'}
                    </td>
                    {data.matrix.map((row) => (
                      <td key={row.serviceId} className="py-3 px-3 text-slate-700 tabular-nums">
                        {row.durationMinutes ? `${row.durationMinutes} ${isEn ? 'min' : 'phút'}` : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-slate-600">
                      {isEn ? 'Rating' : 'Đánh giá'}
                    </td>
                    {data.matrix.map((row) => (
                      <td key={row.serviceId} className="py-3 px-3 tabular-nums">
                        {row.reviewCount > 0 && row.rating != null ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                            {Number(row.rating).toFixed(1)} ({row.reviewCount})
                          </span>
                        ) : (
                          <span className="text-slate-400">{isEn ? 'No reviews' : 'Chưa có'}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-slate-600">
                      {isEn ? 'Benefits' : 'Quyền lợi'}
                    </td>
                    {data.matrix.map((row) => (
                      <td key={row.serviceId} className="py-3 px-3 text-slate-700 leading-relaxed">
                        {row.benefits || '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
