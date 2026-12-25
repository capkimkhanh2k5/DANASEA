import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, RotateCcw, Send, XCircle, CheckCircle2 } from 'lucide-react';
import { useAuthStore } from '../../../store/useAuthStore';
import { useAuthHydrated } from '../../../hooks/useAuthHydrated';
import { useLanguageStore } from '../../../store/useLanguageStore';
import { toast } from '../../../store/useToastStore';
import {
  aiService,
  type SupportRequestItem,
  type SupportRequestPreview,
} from '../../../services/aiService';
import { orderService } from '../../../services/orderService';
import type { OrderResponse } from '../../../types/order';
import { formatDisplayCode } from '../../../utils/displayCode';
import { getVietnamTodayString } from '../../../utils/vietnamTime';

function addDaysToYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ORDER_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  PENDING_PAYMENT: { vi: 'Chờ thanh toán', en: 'Pending payment' },
  PAID: { vi: 'Đã thanh toán', en: 'Paid' },
  PARTIALLY_COMPLETED: { vi: 'Hoàn tất một phần', en: 'Partially completed' },
  COMPLETED: { vi: 'Hoàn tất', en: 'Completed' },
  CANCELLED: { vi: 'Đã hủy', en: 'Cancelled' },
};

const STATUS_LABELS: Record<string, { vi: string; en: string; cls: string }> = {
  WAITING_REVIEW: { vi: 'Đang chờ xử lý', en: 'Waiting review', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  IN_REVIEW: { vi: 'Đang xem xét', en: 'In review', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  RESOLVED: { vi: 'Đã xử lý', en: 'Resolved', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  DECLINED: { vi: 'Bị từ chối', en: 'Declined', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  CANCELLED: { vi: 'Đã hủy', en: 'Cancelled', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const CANCELLABLE_SUPPORT_STATUSES = new Set(['WAITING_REVIEW', 'IN_REVIEW']);

export function SupportRequests() {
  const { isAuthenticated } = useAuthStore();
  const hydrated = useAuthHydrated();
  const { language } = useLanguageStore();
  const isEn = language === 'en';

  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [requests, setRequests] = useState<SupportRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [orderId, setOrderId] = useState('');
  const [kind, setKind] = useState<'HANDOFF' | 'CHANGE_REQUEST'>('HANDOFF');
  const [message, setMessage] = useState('');
  const [desiredDate, setDesiredDate] = useState('');
  const [preview, setPreview] = useState<SupportRequestPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const todayStr = getVietnamTodayString();
  const maxDesiredDateStr = addDaysToYmd(todayStr, 90);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, ordRes] = await Promise.allSettled([
        aiService.listSupportRequests(),
        orderService.getMyOrders(0, 30),
      ]);
      if (reqRes.status === 'rejected') {
        throw reqRes.reason;
      }
      setRequests(reqRes.value);
      if (ordRes.status === 'fulfilled' && Array.isArray(ordRes.value?.content)) {
        setOrders(ordRes.value.content);
        if (ordRes.value.content.length > 0) {
          setOrderId((prev) => prev || ordRes.value.content[0].id);
        }
      }
    } catch {
      setError(
        isEn
          ? 'Unable to load support requests.'
          : 'Không thể tải danh sách yêu cầu hỗ trợ.'
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    if (hydrated && isAuthenticated) {
      void loadData();
    }
  }, [hydrated, isAuthenticated, loadData]);

  if (!hydrated) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-56 rounded bg-slate-200 animate-pulse" />
        <div className="h-44 w-full rounded-2xl bg-slate-100 animate-pulse" />
      </main>
    );
  }
  if (!isAuthenticated) return <Navigate to="/auth" replace />;

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId || !message.trim()) return;
    if (kind === 'CHANGE_REQUEST') {
      if (!desiredDate) {
        toast.warning(isEn ? 'Please select a desired date.' : 'Vui lòng chọn ngày mong muốn đổi lịch.');
        return;
      }
      if (desiredDate < todayStr || desiredDate > maxDesiredDateStr) {
        toast.warning(
          isEn
            ? 'Desired date must be between today and 90 days ahead.'
            : 'Ngày mong muốn phải từ hôm nay đến tối đa 90 ngày tới.'
        );
        return;
      }
    }
    setSubmitting(true);
    setPreview(null);
    try {
      const res = await aiService.previewSupportRequest({
        orderId,
        kind,
        message: message.trim(),
        desiredDate: kind === 'CHANGE_REQUEST' && desiredDate ? desiredDate : undefined,
        confirmed: false,
      });
      setPreview(res);
    } catch (err: unknown) {
      const serverMsg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(serverMsg || (isEn ? 'Could not validate request.' : 'Không thể kiểm tra điều kiện gửi yêu cầu.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCreate = async () => {
    if (!orderId || !message.trim() || !preview?.requestAvailable) return;
    setSubmitting(true);
    try {
      const created = await aiService.createSupportRequest(
        {
          orderId,
          kind,
          message: message.trim(),
          desiredDate: kind === 'CHANGE_REQUEST' && desiredDate ? desiredDate : undefined,
          confirmed: true,
        },
        `sup-${Date.now()}-${orderId.slice(0, 8)}`
      );
      setRequests((prev) => [created, ...prev]);
      setMessage('');
      setDesiredDate('');
      setPreview(null);
      toast.success(isEn ? 'Support request submitted.' : 'Đã gửi yêu cầu hỗ trợ.');
    } catch {
      toast.error(isEn ? 'Failed to submit support request.' : 'Không thể gửi yêu cầu hỗ trợ.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (item: SupportRequestItem) => {
    setCancellingId(item.id);
    try {
      const updated = await aiService.cancelSupportRequest(item.id, item.version);
      setRequests((prev) => prev.map((r) => (r.id === item.id ? updated : r)));
      toast.success(isEn ? 'Request cancelled.' : 'Đã hủy yêu cầu hỗ trợ.');
    } catch {
      toast.error(isEn ? 'Could not cancel request.' : 'Không thể hủy yêu cầu.');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <main className="min-h-screen bg-[#f8fafc] pt-24 pb-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="space-y-1">
          <Link
            to="/profile"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isEn ? 'Back to Profile' : 'Quay lại Hồ sơ'}</span>
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            {isEn ? 'Support Requests' : 'Yêu cầu hỗ trợ đơn hàng'}
          </h1>
        </div>

        {/* Create form (2-step preview -> confirm) */}
        <form
          onSubmit={handlePreview}
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">
            {isEn ? 'Submit a new request' : 'Tạo yêu cầu hỗ trợ mới'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'Order' : 'Đơn hàng liên quan'}
              </label>
              <select
                required
                value={orderId}
                onChange={(e) => {
                  setOrderId(e.target.value);
                  setPreview(null);
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
              >
                {orders.length === 0 ? (
                  <option value="">{isEn ? 'No orders found' : 'Chưa có đơn hàng'}</option>
                ) : (
                  orders.map((ord) => {
                    const st = ORDER_STATUS_LABELS[ord.status];
                    const stLabel = st ? (isEn ? st.en : st.vi) : ord.status;
                    return (
                      <option key={ord.id} value={ord.id}>
                        #{formatDisplayCode(ord.orderCode || ord.id, 'ORD')} · {stLabel}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'Request type' : 'Loại yêu cầu'}
              </label>
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as 'HANDOFF' | 'CHANGE_REQUEST');
                  setPreview(null);
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
              >
                <option value="HANDOFF">{isEn ? 'Staff assistance' : 'Nhân viên hỗ trợ'}</option>
                <option value="CHANGE_REQUEST">{isEn ? 'Reschedule / change request' : 'Yêu cầu đổi lịch / thay đổi'}</option>
              </select>
            </div>
          </div>

          {kind === 'CHANGE_REQUEST' && (
            <div className="max-w-xs">
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                {isEn ? 'Desired date' : 'Ngày mong muốn'} <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                min={todayStr}
                max={maxDesiredDateStr}
                value={desiredDate}
                onChange={(e) => {
                  setDesiredDate(e.target.value);
                  setPreview(null);
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
              />
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              {isEn ? 'Message' : 'Nội dung cần hỗ trợ'}
            </label>
            <textarea
              rows={3}
              required
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setPreview(null);
              }}
              placeholder={isEn ? 'Describe your issue or requested change...' : 'Mô tả rõ vấn đề hoặc thay đổi bạn cần...'}
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 resize-none focus:outline-none focus:ring-2 focus:ring-sky-600/25 focus:border-sky-600"
            />
          </div>

          {preview && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs space-y-2 ${
                preview.requestAvailable
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {preview.requestAvailable ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>
                  {preview.requestAvailable
                    ? (isEn
                        ? 'Eligible for manual review. Order & payment remain unchanged until staff responds.'
                        : 'Đủ điều kiện gửi yêu cầu. Đơn hàng và thanh toán chưa thay đổi cho tới khi nhân viên xử lý.')
                    : (isEn
                        ? 'Change request is not available for the current order state.'
                        : 'Không thể gửi yêu cầu đổi lịch ở trạng thái đơn hàng hiện tại.')}
                </span>
              </div>
              {preview.requestAvailable && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmCreate()}
                  className="h-9 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Confirm & Submit' : 'Xác nhận gửi yêu cầu'}</span>
                </button>
              )}
            </div>
          )}

          {!preview && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || !orderId || !message.trim() || (kind === 'CHANGE_REQUEST' && !desiredDate)}
                className="h-10 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? (isEn ? 'Checking...' : 'Đang kiểm tra...') : (isEn ? 'Check eligibility' : 'Kiểm tra & Xem trước')}
              </button>
            </div>
          )}
        </form>

        {/* Request List */}
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            {isEn ? 'Your requests' : 'Danh sách yêu cầu'}
          </h2>

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 p-5">
                  <div className="h-4 w-44 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-2/3 rounded bg-slate-100 mt-2.5 animate-pulse" />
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
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Retry' : 'Thử lại'}</span>
              </button>
            </div>
          ) : requests.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-600">
              {isEn ? 'No support requests yet.' : 'Bạn chưa gửi yêu cầu hỗ trợ nào.'}
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const badge = STATUS_LABELS[req.status] ?? {
                  vi: req.status,
                  en: req.status,
                  cls: 'bg-slate-100 text-slate-700 border-slate-200',
                };
                return (
                  <article
                    key={req.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          #{formatDisplayCode(req.orderId, 'ORD')}
                        </span>
                        <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${badge.cls}`}>
                          {isEn ? badge.en : badge.vi}
                        </span>
                        <span className="text-xs text-slate-500">
                          {req.kind === 'CHANGE_REQUEST'
                            ? (isEn ? 'Change request' : 'Yêu cầu đổi lịch')
                            : (isEn ? 'Staff assistance' : 'Nhân viên hỗ trợ')}
                        </span>
                      </div>
                      {CANCELLABLE_SUPPORT_STATUSES.has(req.status) && (
                        <button
                          type="button"
                          disabled={cancellingId === req.id}
                          onClick={() => void handleCancel(req)}
                          className="h-8 px-3 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Cancel' : 'Hủy yêu cầu'}</span>
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-slate-800 leading-relaxed">{req.message}</p>

                    {req.responseNote && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">
                          {isEn ? 'Staff note: ' : 'Phản hồi nhân viên: '}
                        </span>
                        {req.responseNote}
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
