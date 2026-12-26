import { useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Eye, FileCheck, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { orderService } from '../../../services/orderService';
import { adminOrderService, getAdminOrderError } from '../../../services/adminOrderService';
import { adminUserService } from '../../../services/adminUserService';
import type { PaymentResponse, RefundDetailResponse } from '../../../types/adminOrder';
import type { AdminUserSummaryDto } from '../../../types/adminUser';
import type { MasterOrder, SubOrder } from '../../../types';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { AdminButton, AdminDisclosure, AdminFilterTabs, AdminNotice, AdminPagination } from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import {
  filterMasterOrders, waiverLabel, orderHistory, canMatchReceipt, receiptTime,
  getOrderStatusMeta,
  getOrderPaymentMeta,
  selectOrderPayment,
  matchesOrderStatusTab,
  ordersToCsv,
  resolveEntityDisplayCode,
  formatDisplayCode,
  type AdminDisplayOrder,
  type AdminDisplaySubOrder,
  type AdminOrderTabFilter,
} from './ordersModel';
import { ManualRefundPanel } from './ManualRefundPanel';
import './AdminOrders.css';

const statuses: { value: AdminOrderTabFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả đơn' },
  { value: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { value: 'PAID', label: 'Đã thanh toán' },
  { value: 'COMPLETED', label: 'Hoàn thành' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'REFUNDED', label: 'Đã hoàn tiền' },
];

const money = (amount: number) => `${amount.toLocaleString('vi-VN')} đ`;
const dateTime = (value?: string) => {
  if (!value) return 'Chưa được cung cấp';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
};

function OrderStatus({ status }: { status: MasterOrder['status'] }) {
  const { label, tone } = getOrderStatusMeta(status);
  return <AdminBadge tone={tone}>{label}</AdminBadge>;
}

type AdminPayment = PaymentResponse;
type DetailErrors = { items?: string; payments?: string; refunds?: string };

function OrderPaymentBadge({ order, payment }: { order: AdminDisplayOrder; payment?: AdminPayment }) {
  const { label, tone } = getOrderPaymentMeta(order.paymentStatus || payment?.status);
  const provider = order.paymentProvider || payment?.provider;
  return <AdminBadge tone={tone}>{tone === 'teal' && provider ? `${label} · ${provider}` : label}</AdminBadge>;
}

function customerContact(order: AdminDisplayOrder, user: Pick<AdminUserSummaryDto, 'fullName' | 'phone'> | undefined) {
  return {
    name: user?.fullName?.trim() || order.customerName?.trim() || 'Chưa có thông tin',
    phone: user?.phone?.trim() || 'Chưa có thông tin',
  };
}

export function OrderDetailContent({
  master,
  customer,
  subs,
  payment,
  refunds, errors,
  onDisruptionRecorded,
}: {
  master: AdminDisplayOrder;
  customer: ReturnType<typeof customerContact>;
  subs: AdminDisplaySubOrder[];
  payment?: AdminPayment;
  refunds: RefundDetailResponse[];
  errors: DetailErrors;
  onDisruptionRecorded?: (message: string) => void;
}) {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [disruptSubId, setDisruptSubId] = useState<string | null>(null);
  const [disruptReason, setDisruptReason] = useState<'WEATHER' | 'VENDOR_FAULT' | 'SYSTEM_FAULT'>('WEATHER');
  const [disruptDetails, setDisruptDetails] = useState('');
  const [disruptSubmitting, setDisruptSubmitting] = useState(false);
  const [disruptError, setDisruptError] = useState<string | null>(null);

  const handleSubmitDisruption = async () => {
    if (!disruptSubId || disruptSubmitting) return;
    const trimmed = disruptDetails.trim();
    if (!trimmed) {
      setDisruptError('Vui lòng nhập mô tả lý do gián đoạn.');
      return;
    }
    setDisruptSubmitting(true);
    setDisruptError(null);
    try {
      const res = await adminOrderService.recordSubOrderDisruption(disruptSubId, {
        reason: disruptReason,
        details: trimmed,
      });
      setDisruptSubId(null);
      setDisruptDetails('');
      onDisruptionRecorded?.(
        `Đã xác nhận gián đoạn đơn con #${formatDisplayCode(res.subOrderId, 'SUB')} (trạng thái: ${res.status}).`,
      );
    } catch (err) {
      setDisruptError(getAdminOrderError(err, 'Không thể xác nhận gián đoạn cho dịch vụ con này.'));
    } finally {
      setDisruptSubmitting(false);
    }
  };

  const copyRawValue = (val: string, labelKey: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(labelKey);
    window.setTimeout(() => {
      setCopiedId(prev => (prev === labelKey ? null : prev));
    }, 1800);
  };

  const handleDownloadReceipt = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    setReceiptError(null);
    let objectUrl: string | null = null;
    try {
      const { blob, filename } = await adminOrderService.downloadOrderReceiptPdf(
        master.id,
        (master as AdminDisplayOrder).orderCode
      );
      objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      setReceiptError(getAdminOrderError(err, 'Không thể tải chứng từ thanh toán PDF.'));
    } finally {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="admin-orders admin-orders-detail">
      {/* 1. Thông tin đơn */}
      <section className="admin-detail-section">
        <div className="admin-orders-detail-heading">
          <h3>Thông tin đơn</h3>
          <OrderStatus status={master.status} />
        </div>
        <dl className="admin-detail-grid">
          <div>
            <dt>Mã đơn hàng (Master)</dt>
            <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <strong title={master.id}>#{resolveEntityDisplayCode((master as AdminDisplayOrder).orderCode, master.id, 'ORD')}</strong>
              <button
                type="button"
                className="admin-copy-mini-btn"
                onClick={() => copyRawValue(`#${resolveEntityDisplayCode((master as AdminDisplayOrder).orderCode, master.id, 'ORD')}`, `master-${master.id}`)}
                title={copiedId === `master-${master.id}` ? 'Đã sao chép' : 'Sao chép mã đơn hàng'}
                aria-label="Sao chép mã đơn hàng"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
              >
                <Copy size={12} />
              </button>
            </dd>
          </div>
          <div>
            <dt>Khách hàng đặt</dt>
            <dd>
              <strong>{customer.name}</strong>
              <span style={{ display: 'block', color: 'var(--admin-secondary, #525252)', fontSize: '12px' }}>{customer.phone}</span>
            </dd>
          </div>
          <div>
            <dt>Mã tài khoản khách</dt>
            <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <code title={master.customerId}>#{formatDisplayCode(master.customerId, 'USR')}</code>
              <button
                type="button"
                className="admin-copy-mini-btn"
                onClick={() => copyRawValue(`#${formatDisplayCode(master.customerId, 'USR')}`, `cust-${master.id}`)}
                title={copiedId === `cust-${master.id}` ? 'Đã sao chép' : 'Sao chép mã tài khoản khách'}
                aria-label="Sao chép mã tài khoản khách"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
              >
                <Copy size={12} />
              </button>
            </dd>
          </div>
          <div>
            <dt>Ngày tạo · giờ Việt Nam</dt>
            <dd>{dateTime(master.createdAt)}</dd>
          </div>
          <div>
            <dt>Cập nhật gần nhất</dt>
            <dd>{dateTime(master.updatedAt)}</dd>
          </div>
        </dl>
      </section>

      {/* 2. Giá trị đơn */}
      <section className="admin-detail-section">
        <h3>Giá trị đơn &amp; Ưu đãi</h3>
        <dl className="admin-orders-price">
          <div>
            <dt>Tổng giá trị dịch vụ</dt>
            <dd>{money(master.totalAmount)}</dd>
          </div>
          <div>
            <dt>Giảm giá ghi nhận</dt>
            <dd style={{ color: master.discountAmount > 0 ? '#b91c1c' : undefined }}>
              {master.discountAmount > 0 ? `-${money(master.discountAmount)}` : '0 đ'}
            </dd>
          </div>
          <div>
            <dt>Mã khuyến mãi áp dụng</dt>
            <dd>{master.discountCodeId ? <AdminBadge tone="teal">{master.discountCodeId}</AdminBadge> : 'Chưa có dữ liệu'}</dd>
          </div>
          <div>
            <dt>Số tiền phải thanh toán</dt>
            <dd><strong style={{ color: 'var(--admin-primary, #0B5D6F)', fontSize: '16px' }}>{money(master.totalAmount - master.discountAmount)}</strong></dd>
          </div>
        </dl>
      </section>

      {/* 3. Dịch vụ con */}
      <section className="admin-detail-section" aria-labelledby="order-subs-heading">
        <div className="admin-orders-detail-heading">
          <h3 id="order-subs-heading">Dịch vụ con {errors.items ? null : `(${subs.length})`}</h3>
          {!errors.items && <span>{subs.length} gói dịch vụ</span>}
        </div>
        {errors.items ? <p role="alert">{errors.items}</p> : subs.length === 0 ? (
          <AdminState compact kind="empty" title="Đơn chưa có dịch vụ con" description="Không có dịch vụ con liên kết với đơn hàng này." />
        ) : (
          <div className="admin-orders-sub-list">
            {subs.map(sub => {
              const serviceTitle = `Trải nghiệm #${formatDisplayCode(sub.serviceId, 'SRV')}`;
              const vendorTitle = `Đối tác #${formatDisplayCode(sub.vendorId, 'VEN')}`;

              const subCode = resolveEntityDisplayCode(sub.subOrderCode, sub.id, 'SUB');
              const masterCode = resolveEntityDisplayCode((master as AdminDisplayOrder).orderCode, sub.masterOrderId, 'ORD');

              return (
                <article key={sub.id} className="admin-orders-sub">
                  <div className="admin-orders-sub-heading">
                    <div>
                      <h4>{serviceTitle}</h4>
                      <p style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        Số lượng: {sub.quantity} khách · Mã đơn con: <strong>#{subCode}</strong>
                        <button
                          type="button"
                          className="admin-copy-mini-btn"
                          onClick={() => copyRawValue(`#${subCode}`, `sub-${sub.id}`)}
                          title={copiedId === `sub-${sub.id}` ? 'Đã sao chép' : 'Sao chép mã đơn con'}
                          aria-label="Sao chép mã đơn con"
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                        >
                          <Copy size={11} />
                        </button>
                      </p>
                    </div>
                    <OrderStatus status={sub.status} />
                  </div>
                  <div className="admin-orders-sub-value">
                    <span>Thành tiền:</span>
                    <strong>{money(sub.subtotalAmount)}</strong>
                  </div>

                  {/* Thông tin vận hành trực diện */}
                  <dl className="admin-detail-grid" style={{ margin: '12px 0 6px', background: '#f8fafc', padding: '10px 14px', borderRadius: '8px', border: '1px solid #edf2f5' }}>
                    <div><dt>Đơn vị vận hành</dt><dd><strong>{vendorTitle}</strong></dd></div>
                    <div><dt>Đơn giá</dt><dd>{money(sub.unitPrice)}</dd></div>
                    <div><dt>Suất dịch vụ</dt><dd>#{formatDisplayCode(sub.slotId, 'SLOT')}</dd></div>
                    <div><dt>Check-in</dt><dd>{sub.checkedInAt ? dateTime(sub.checkedInAt) : 'Chưa ghi nhận'}</dd></div>
                    <div><dt>Miễn trừ trách nhiệm</dt><dd>{waiverLabel(sub.waiverAccepted)}{sub.waiverAcceptedAt && <> · {dateTime(sub.waiverAcceptedAt)}</>}</dd></div>
                  </dl>

                  {sub.status !== 'COMPLETED' && sub.status !== 'CANCELLED' && sub.status !== 'REFUNDED' && (
                    <div style={{ margin: '8px 0 6px', display: 'flex', justifyContent: 'flex-end' }}>
                      <AdminButton
                        onClick={() => {
                          setDisruptSubId(sub.id);
                          setDisruptReason('WEATHER');
                          setDisruptDetails('');
                          setDisruptError(null);
                        }}
                      >
                        Xác nhận gián đoạn
                      </AdminButton>
                    </div>
                  )}

                  <AdminDisclosure title={`Chi tiết đơn liên kết · #${subCode}`}>
                    <dl className="admin-detail-grid">
                      <div>
                        <dt>Đơn hàng tổng liên kết</dt>
                        <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <code title={sub.masterOrderId}>#{masterCode}</code>
                          <button
                            type="button"
                            className="admin-copy-mini-btn"
                            onClick={() => copyRawValue(`#${masterCode}`, `sub-ord-${sub.id}`)}
                            title={copiedId === `sub-ord-${sub.id}` ? 'Đã sao chép' : 'Sao chép mã đơn hàng tổng'}
                            aria-label="Sao chép mã đơn hàng tổng"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                          >
                            <Copy size={11} />
                          </button>
                        </dd>
                      </div>
                      <div>
                        <dt>Mã dịch vụ</dt>
                        <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <code title={sub.serviceId}>#{formatDisplayCode(sub.serviceId, 'SRV')}</code>
                          <button
                            type="button"
                            className="admin-copy-mini-btn"
                            onClick={() => copyRawValue(`#${formatDisplayCode(sub.serviceId, 'SRV')}`, `sub-srv-${sub.id}`)}
                            title={copiedId === `sub-srv-${sub.id}` ? 'Đã sao chép' : 'Sao chép mã dịch vụ'}
                            aria-label="Sao chép mã dịch vụ"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                          >
                            <Copy size={11} />
                          </button>
                        </dd>
                      </div>
                      <div><dt>Mã QR Check-in</dt><dd>{sub.qrSecret ? 'Đã tạo bảo mật' : 'Chưa có dữ liệu'}</dd></div>
                      <div><dt>Ngày tạo</dt><dd>{dateTime(sub.createdAt)}</dd></div>
                    </dl>
                  </AdminDisclosure>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Thanh toán & hoàn tiền */}
      <section className="admin-detail-section">
        <div className="admin-orders-detail-heading">
          <h3>Thanh toán &amp; hoàn tiền</h3>
          <OrderPaymentBadge order={master} payment={payment} />
        </div>

        {errors.payments ? <p role="alert">{errors.payments}</p> : payment ? (
          <>
            <dl className="admin-detail-grid">
              <div>
                <dt>Mã giao dịch cổng</dt>
                <dd style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  {payment.providerTransactionId ? (
                    <>
                      <code
                        title={payment.providerTransactionId}
                        style={{ maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block' }}
                      >
                        {payment.providerTransactionId}
                      </code>
                      <button
                        type="button"
                        className="admin-copy-mini-btn"
                        onClick={() => copyRawValue(payment.providerTransactionId!, `gw-${payment.id}`)}
                        title={copiedId === `gw-${payment.id}` ? 'Đã sao chép' : 'Sao chép mã giao dịch cổng'}
                        aria-label="Sao chép mã giao dịch cổng"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                      >
                        <Copy size={11} />
                      </button>
                    </>
                  ) : (
                    <span>Chưa ghi nhận</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Cổng thanh toán</dt>
                <dd><strong>{payment.provider || '—'}</strong></dd>
              </div>
              <div>
                <dt>Số tiền thanh toán</dt>
                <dd><strong style={{ color: 'var(--admin-primary, #0B5D6F)' }}>{payment.amount == null ? '—' : money(payment.amount)}</strong></dd>
              </div>
              <div>
                <dt>Tạo giao dịch</dt>
                <dd>{dateTime(payment.createdAt)}</dd>
              </div>
              <div><dt>Cập nhật giao dịch</dt><dd>{dateTime(payment.updatedAt)}</dd></div>
              {payment.paidAt && (
                <div>
                  <dt>Thời gian xác nhận</dt>
                  <dd>{dateTime(payment.paidAt)}</dd>
                </div>
              )}
              <div>
                <dt>Trạng thái giao dịch</dt>
                <dd>
                  <AdminBadge tone={getOrderPaymentMeta(payment.status).tone}>
                    {getOrderPaymentMeta(payment.status).label}
                  </AdminBadge>
                </dd>
              </div>
              <div>
                <dt>Mã lệnh nội bộ</dt>
                <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <code title={payment.id}>#{resolveEntityDisplayCode(payment.paymentCode, payment.id, 'PAYU')}</code>
                  <button
                    type="button"
                    className="admin-copy-mini-btn"
                    onClick={() => copyRawValue(`#${resolveEntityDisplayCode(payment.paymentCode, payment.id, 'PAYU')}`, `pay-${payment.id}`)}
                    title={copiedId === `pay-${payment.id}` ? 'Đã sao chép' : 'Sao chép mã thanh toán'}
                    aria-label="Sao chép mã thanh toán"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                  >
                    <Copy size={11} />
                  </button>
                </dd>
              </div>
            </dl>

            <div className="admin-orders-invoice" style={{ marginTop: '14px' }}>
              <AdminButton
                variant="secondary"
                disabled={downloadingPdf}
                loading={downloadingPdf}
                onClick={() => void handleDownloadReceipt()}
              >
                <FileCheck size={16} aria-hidden="true" />
                Tải PDF
              </AdminButton>
              {receiptError && (
                <p role="alert" className="text-sm text-rose-700" style={{ margin: '6px 0 0' }}>
                  {receiptError}
                </p>
              )}
              <p className="admin-detail-note">
                Chứng từ thanh toán nội bộ DANASEA (không phải hóa đơn GTGT/VAT).
              </p>
            </div>
          </>
        ) : (
          <>
            <p className="admin-detail-note">Chưa có bản ghi thanh toán để đối chiếu tại đây.</p>
            <div className="admin-orders-invoice">
              <AdminButton disabled>
                <Download size={16} aria-hidden="true" />
                Tải PDF
              </AdminButton>
              <p className="admin-detail-note">Chưa có chứng từ thanh toán để tải xuống.</p>
            </div>
          </>
        )}
            {/* Chi tiết hoàn tiền nếu có */}
            {errors.refunds ? <p role="alert">{errors.refunds}</p> : refunds.length === 0
              ? <p className="admin-detail-note">Chưa có yêu cầu hoàn tiền cho đơn này.</p>
              : refunds.map(refund => (
              <div key={refund.id} style={{ marginTop: '14px', padding: '12px 14px', background: '#fff1f2', borderRadius: '8px', border: '1px solid #ffe4e6' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <strong style={{ color: '#be123c', fontSize: '13px' }}>Thông tin hoàn tiền ({refund.status === 'PROCESSED' ? 'Đã hoàn tất' : refund.status === 'FAILED' ? 'Thất bại' : refund.status === 'PENDING' ? 'Đang chờ' : refund.status || '—'})</strong>
                  <AdminBadge tone="rose">{refund.amount == null ? '—' : money(refund.amount)}</AdminBadge>
                </div>
                <dl className="admin-detail-grid" style={{ margin: 0 }}>
                  <div>
                    <dt>Mã lệnh hoàn</dt>
                    <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <code title={refund.id}>#{resolveEntityDisplayCode((refund as { refundCode?: string }).refundCode, refund.id, 'REF')}</code>
                      <button
                        type="button"
                        className="admin-copy-mini-btn"
                        onClick={() => copyRawValue(refund.id, `ref-${refund.id}`)}
                        title="Sao chép UUID lệnh hoàn"
                        aria-label="Sao chép UUID lệnh hoàn"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                      >
                        <Copy size={11} />
                      </button>
                    </dd>
                  </div>
                  <div><dt>Đơn con</dt><dd>{refund.subOrderId ? resolveEntityDisplayCode(subs.find(sub => sub.id === refund.subOrderId)?.subOrderCode, refund.subOrderId, 'SUB') : '—'}</dd></div>
                  <div><dt>Ngày yêu cầu</dt><dd>{dateTime(refund.createdAt)}</dd></div>
                  <div><dt>Cổng hoàn tiền</dt><dd>{refund.provider || '—'}</dd></div>
                  <div><dt>Mã hoàn tại cổng</dt><dd>{refund.providerRefundId || '—'}</dd></div>
                  <div><dt>Lý do hoàn tiền</dt><dd>{refund.reason || '—'}</dd></div>
                  <div><dt>Thời điểm xử lý</dt><dd>{dateTime(refund.processedAt ?? undefined)}</dd></div>
                  <div><dt>Tỷ lệ hoàn</dt><dd>{refund.percentage != null ? `${refund.percentage}%` : '—'}</dd></div>
                </dl>
              </div>
            ))}

      </section>

      <AdminDialog
        open={Boolean(disruptSubId)}
        onClose={() => setDisruptSubId(null)}
        variant="modal"
        title="Xác nhận gián đoạn dịch vụ con"
        description="Ghi nhận sự cố để mở quyền đổi lịch miễn phí hoặc hoàn tiền 100% cho khách hàng"
        footer={
          <>
            <AdminButton disabled={disruptSubmitting} onClick={() => setDisruptSubId(null)}>
              Hủy bỏ
            </AdminButton>
            <AdminButton
              variant="danger"
              loading={disruptSubmitting}
              onClick={() => void handleSubmitDisruption()}
            >
              Xác nhận gián đoạn
            </AdminButton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {disruptError && (
            <p role="alert" style={{ margin: 0, color: '#be123c', fontSize: 13 }}>
              {disruptError}
            </p>
          )}
          <label className="admin-field">
            <span>Nguyên nhân gián đoạn</span>
            <select
              value={disruptReason}
              onChange={(e) => setDisruptReason(e.target.value as 'WEATHER' | 'VENDOR_FAULT' | 'SYSTEM_FAULT')}
            >
              <option value="WEATHER">Thời tiết biển nguy hiểm</option>
              <option value="VENDOR_FAULT">Lỗi vận hành từ đối tác</option>
              <option value="SYSTEM_FAULT">Sự cố hệ thống</option>
            </select>
          </label>
          <label className="admin-field">
            <span>Mô tả chi tiết</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={disruptDetails}
              onChange={(e) => setDisruptDetails(e.target.value)}
              placeholder="Ghi rõ biên bản cảnh báo thời tiết hoặc sự cố vận hành..."
            />
          </label>
        </div>
      </AdminDialog>
    </div>
  );
}

export function AdminOrders() {
  const navigate = useNavigate();

  const [masterOrders, setMasterOrders] = useState<AdminDisplayOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<AdminOrderTabFilter>('all');
  const queue = useSearchParams()[0].get('queue');
  const [refundQueueOpen, setRefundQueueOpen] = useState(queue === 'refunds');
  const [notice, setNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState(false);

  // Tra cứu User nhanh bằng Map
  const [liveUsers, setLiveUsers] = useState<AdminUserSummaryDto[]>([]);
  const customerMap = useMemo(() => new Map(liveUsers.map(u => [u.id, u])), [liveUsers]);

  const [liveSubOrders, setLiveSubOrders] = useState<AdminDisplaySubOrder[]>([]);
  const [loadedId, setLoadedId] = useState<string>();
  const [errors, setErrors] = useState<DetailErrors>({});
  const [refunds, setRefunds] = useState<RefundDetailResponse[]>([]);
  const [livePayments, setLivePayments] = useState<PaymentResponse[]>([]);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      adminOrderService.getOrders({ page: 0, size: 200 }),
      adminUserService.getUsers({ size: 100 }).catch(err => {
        if (isMounted) setNotice(getAdminOrderError(err, 'Không tải được thông tin khách hàng.'));
        return null;
      }),
    ])
      .then(([res, userRes]) => {
        if (!isMounted) return;
        const users = userRes?.content || [];
        setLiveUsers(users);
        const uMap = new Map<string, AdminUserSummaryDto>(users.map(u => [u.id, u]));

        const mappedOrders: AdminDisplayOrder[] = res.content.map(o => {
          const u = uMap.get(o.customerId);
          return {
            id: o.id,
            orderCode: o.orderCode ?? null,
            customerId: o.customerId,
            customerName: u?.fullName || u?.email || '',
            totalAmount: o.totalAmount,
            discountAmount: o.discountAmount,
            finalAmount: o.totalAmount - o.discountAmount,
            status: o.status as unknown as MasterOrder['status'],
            totalItems: o.totalItems,
            paymentStatus: o.paymentStatus,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          };
        });
        setMasterOrders(mappedOrders);
        setLoading(false);
      })
      .catch(err => {
        if (!isMounted) return;
        const msg = getAdminOrderError(err, 'Không thể tải danh sách đơn hàng.');
        setErrorMessage(msg);
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedOrderId || !drawerOpen) return;
    let isMounted = true;
    Promise.allSettled([
      adminOrderService.getOrder(selectedOrderId),
      orderHistory(page => adminOrderService.getPayments(selectedOrderId, page)),
      orderHistory(page => adminOrderService.getRefunds(selectedOrderId, page)),
    ]).then(([detail, payments, history]) => {
      if (!isMounted) return;
      const failures: DetailErrors = {};
      const orderRes = detail.status === 'fulfilled' ? detail.value : undefined;
      if (orderRes?.id === selectedOrderId && Array.isArray(orderRes.items)) {
        const mappedSubs: AdminDisplaySubOrder[] = orderRes.items.map(item => {
          const itemSnapshot = item as typeof item & {
            commissionRate?: number | null;
            commissionAmount?: number | null;
            vendorPayoutAmount?: number | null;
            qrSecret?: string | null;
            qrToken?: string | null;
            checkInCode?: string | null;
          };
          const liveQrSecret = itemSnapshot.qrSecret || itemSnapshot.qrToken || itemSnapshot.checkInCode || undefined;
          return {
            id: item.id,
            subOrderCode: (item as { subOrderCode?: string | null }).subOrderCode ?? null,
            masterOrderId: selectedOrderId,
            vendorId: item.vendorId,
            serviceId: item.serviceId,
            slotId: item.slotId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            subtotalAmount: item.subtotalAmount,
            status: item.status as unknown as SubOrder['status'],
            commissionRate: itemSnapshot.commissionRate ?? null,
            commissionAmount: itemSnapshot.commissionAmount ?? null,
            vendorPayoutAmount: itemSnapshot.vendorPayoutAmount ?? null,
            waiverAccepted: item.waiverAccepted,
            waiverAcceptedAt: item.waiverAcceptedAt,
            qrSecret: liveQrSecret,

          };
        });
        setLiveSubOrders(mappedSubs);
      } else {
        failures.items = detail.status === 'rejected' ? getAdminOrderError(detail.reason, 'Không tải được đơn con.') : 'Chi tiết không khớp đơn hàng.';
      }
      if (payments.status === 'fulfilled') {
        if (payments.value.some(payment => payment.masterOrderId !== selectedOrderId)) failures.payments = 'Dữ liệu thanh toán không khớp đơn hàng.';
        else {
          const attempts = payments.value.map(item => ({ ...item, paidAt: undefined }));
          setLivePayments(attempts);
          const selected = masterOrders.find(order => order.id === selectedOrderId);
          const payment = selectOrderPayment(attempts, selected);
          if (selected && selected.paymentStatus !== 'UNPAID' && payment && canMatchReceipt(payment, attempts)) {
            void orderService.getOrderReceipt(selectedOrderId).then(receipt => {
              if (!isMounted) return;
              const paidAt = receiptTime(payment, receipt);
              if (paidAt) setLivePayments(attempts.map(item => item.id === payment.id ? { ...item, paidAt } : item));
            }).catch(err => {
              if (isMounted) setNotice(getAdminOrderError(err, 'Không tải được biên nhận thanh toán.'));
            });
          }
        }
      } else failures.payments = getAdminOrderError(payments.reason, 'Không tải được giao dịch thanh toán.');
      if (history.status === 'fulfilled') {
        if (!failures.items && history.value.some(r => r.subOrderId && !orderRes?.items.some(item => item.id === r.subOrderId))) {
          failures.refunds = 'Lịch sử hoàn tiền không khớp đơn con.';
        } else setRefunds(history.value);
      } else failures.refunds = getAdminOrderError(history.reason, 'Không tải được lịch sử hoàn tiền.');
      setErrors(failures);
      setLoadedId(selectedOrderId);
    });
    return () => { isMounted = false; };
  }, [selectedOrderId, drawerOpen, masterOrders]);

  const filteredOrders = useMemo(
    () => filterMasterOrders(masterOrders, searchQuery, statusFilter),
    [masterOrders, searchQuery, statusFilter]
  );

  const PAGE_SIZE = 8;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.ceil(filteredOrders.length / PAGE_SIZE) || 1;
  const activePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedOrders = useMemo(() => {
    const start = (activePage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, activePage]);
  const selectedMaster = masterOrders.find(order => order.id === selectedOrderId);
  const customerId = selectedMaster?.customerId;
  const selectedCustomer = customerId ? customerMap.get(customerId) : undefined;
  const needsDetail = !selectedCustomer?.fullName?.trim() || !selectedCustomer.phone?.trim();

  useEffect(() => {
    if (!drawerOpen || !customerId || !needsDetail) return;
    const controller = new AbortController();
    adminUserService.getUserDetail(customerId, controller.signal)
      .then(detail => {
        if (controller.signal.aborted || detail.id !== customerId) return;
        setLiveUsers(users => {
          const existing = users.find(user => user.id === customerId);
          if (!existing) return [...users, detail];
          return users.map(user => user.id === customerId ? {
            ...user,
            fullName: user.fullName?.trim() || detail.fullName,
            phone: user.phone?.trim() || detail.phone,
          } : user);
        });
      })
      .catch(err => {
        if (!controller.signal.aborted) setNotice(getAdminOrderError(err, 'Không tải được hồ sơ khách hàng.'));
      });
    return () => controller.abort();
  }, [customerId, drawerOpen, needsDetail]);

  const selectedSubs = errors.items ? [] : liveSubOrders;

  const selectedPayment = useMemo(
    () => errors.payments ? undefined : selectOrderPayment(livePayments, selectedMaster),
    [errors.payments, livePayments, selectedMaster]
  );

  const exportCsv = () => {
    setExportError(false);
    try {
      const url = URL.createObjectURL(
        new Blob(['\uFEFF', ordersToCsv(filteredOrders)], { type: 'text/csv;charset=utf-8;' })
      );
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = `DANASEA_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        URL.revokeObjectURL(url);
      }
      setNotice(`Đã xuất CSV gồm ${filteredOrders.length} đơn hàng theo bộ lọc hiện tại.`);
    } catch {
      setExportError(true);
    }
  };

  return (
    <main className="admin-workspace-page admin-orders">
      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />
      {exportError && (
        <AdminState
          compact
          kind="error"
          title="Không tạo được tệp CSV"
          description="Trình duyệt chưa thể tạo tệp. Hãy thử xuất lại danh sách đang lọc."
          action={<AdminButton onClick={exportCsv}>Thử xuất lại</AdminButton>}
        />
      )}

      <section className="admin-orders-ledger" aria-label="Danh sách Master Orders">
        <AdminFilterTabs
          label="Lọc trạng thái Master Order"
          value={statusFilter}
          onChange={val => {
            setStatusFilter(val as AdminOrderTabFilter);
            setCurrentPage(1);
          }}
          items={statuses.map(status => ({
            ...status,
            count: masterOrders.filter(order => matchesOrderStatusTab(order, status.value)).length,
          }))}
        />

        <div className="admin-workspace-toolbar">
          <div className="admin-search-field admin-orders-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={event => {
                setSearchQuery(event.target.value);
                setCurrentPage(1);
              }}
              placeholder="Tìm theo tên khách, mã đơn hoặc mã khách hàng..."
              aria-label="Tìm kiếm đơn hàng"
            />
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {(searchQuery || statusFilter !== 'all') && (
              <AdminButton
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setCurrentPage(1);
                }}
              >
                Xóa bộ lọc
              </AdminButton>
            )}
            <AdminButton onClick={() => setRefundQueueOpen(true)}>Yêu cầu hoàn tiền</AdminButton>
            <AdminButton onClick={exportCsv} disabled={filteredOrders.length === 0}>
              <Download size={16} aria-hidden="true" />
              Xuất CSV ({filteredOrders.length})
            </AdminButton>
          </div>
        </div>

        {loading && (
          <AdminState
            kind="empty"
            compact
            title="Đang tải danh sách đơn hàng..."
            description="Vui lòng đợi trong giây lát khi hệ thống kết nối máy chủ."
          />
        )}
        {errorMessage && !loading && (
          <AdminState kind="error" compact title="Không thể tải đơn hàng" description={errorMessage} />
        )}

        {!loading && !errorMessage && (
          <div
            key={statusFilter}
            className="admin-orders-table-scroll admin-tab-pane"
            role="region"
            aria-label="Bảng đơn hàng, cuộn ngang khi cần"
            tabIndex={0}
          >
            <table className="admin-workspace-table">
              <caption className="sr-only">Danh sách Master Orders</caption>
              <thead>
                <tr>
                  <th scope="col">Mã đơn &amp; thời gian</th>
                  <th scope="col">Khách hàng</th>
                  <th scope="col">Dịch vụ con</th>
                  <th scope="col" className="admin-orders-money">Giá trị đơn</th>
                  <th scope="col">Trạng thái đơn</th>
                  <th scope="col">Thanh toán</th>
                  <th scope="col"><span className="sr-only">Chi tiết</span></th>
                </tr>
              </thead>
              <tbody>
                {paginatedOrders.map(order => {
                  const ext = order as AdminDisplayOrder;
                  const customer = customerContact(order, customerMap.get(order.customerId));

                  const orderCode = resolveEntityDisplayCode(ext.orderCode, order.id, 'ORD');
                  return (
                    <tr key={order.id} data-selected={drawerOpen && order.id === selectedOrderId}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <strong className="admin-orders-id" title={order.id}>
                            #{orderCode}
                          </strong>
                          <button
                            type="button"
                            className="admin-copy-mini-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              const code = `#${orderCode}`;
                              navigator.clipboard?.writeText(code);
                              setNotice('Đã sao chép mã đơn hàng: ' + code);
                            }}
                            title="Sao chép mã đơn hàng"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                          >
                            <Copy size={11} />
                          </button>
                        </div>
                        <small>{dateTime(order.createdAt)}</small>
                      </td>
                      <td>
                        <strong style={{ display: 'block', color: 'var(--admin-ink, #171717)', fontSize: '13.5px' }}>
                          {customer.name}
                        </strong>
                        <small style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {customer.phone}
                          <button
                            type="button"
                            className="admin-copy-mini-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              const usrCode = `#${formatDisplayCode(order.customerId, 'USR')}`;
                              navigator.clipboard?.writeText(usrCode);
                              setNotice('Đã sao chép mã tài khoản khách: ' + usrCode);
                            }}
                            title="Sao chép mã tài khoản khách"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 1, color: 'var(--admin-muted, #737373)' }}
                          >
                            <Copy size={11} />
                          </button>
                        </small>
                      </td>
                      <td style={{ fontWeight: 600 }}>{order.totalItems ?? '—'}</td>
                      <td className="admin-orders-money">
                        <strong>{money(order.totalAmount)}</strong>
                        {order.discountAmount > 0 && (
                          <small style={{ color: '#b91c1c' }}>Giảm: -{money(order.discountAmount)}</small>
                        )}
                      </td>
                      <td>
                        <OrderStatus status={order.status} />
                      </td>
                      <td>
                        <OrderPaymentBadge order={order} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-action-icon-btn"
                          aria-label={`Xem chi tiết đơn #${orderCode}`}
                          title="Xem chi tiết đơn hàng"
                          onClick={() => {
                            setLoadedId(undefined);
                            setSelectedOrderId(order.id);
                            setDrawerOpen(true);
                          }}
                        >
                          <Eye size={17} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !errorMessage && filteredOrders.length > 0 && (
          <AdminPagination
            currentPage={activePage}
            totalPages={totalPages}
            totalRecords={filteredOrders.length}
            pageSize={PAGE_SIZE}
            recordLabel="đơn hàng"
            onPageChange={setCurrentPage}
          />
        )}

        {!loading && !errorMessage && filteredOrders.length === 0 && (
          <AdminState
            kind="empty"
            title="Không tìm thấy đơn hàng"
            description={
              masterOrders.length === 0
                ? 'Hiện tại chưa có đơn hàng nào trên sàn DANASEA.'
                : 'Thử tìm bằng mã Master Order, tên khách hàng hoặc xóa bộ lọc trạng thái.'
            }
            action={
              <AdminButton
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                Xóa bộ lọc
              </AdminButton>
            }
          />
        )}
      </section>

      {/* Drawer Chi tiết */}
      <AdminDialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        variant="drawer"
        title={selectedMaster ? `Chi tiết đơn #${resolveEntityDisplayCode((selectedMaster as AdminDisplayOrder).orderCode, selectedMaster.id, 'ORD')}` : 'Chi tiết đơn hàng'}
        description={selectedMaster ? `Đơn hàng #${resolveEntityDisplayCode((selectedMaster as AdminDisplayOrder).orderCode, selectedMaster.id, 'ORD')} · Dữ liệu đối soát hệ thống` : 'Master / Sub Orders · Dữ liệu đối soát hệ thống'}
        footer={
          <div className="admin-drawer-actions">
            <AdminButton onClick={() => navigate('/admin/disputes')}>
              Tra soát / Khiếu nại
            </AdminButton>
            <AdminButton variant="primary" onClick={() => setDrawerOpen(false)}>
              Đóng chi tiết
            </AdminButton>
          </div>
        }
      >
        {selectedMaster && (loadedId !== selectedMaster.id ? <AdminState kind="loading" title="Đang tải chi tiết đơn hàng…" /> :
          <OrderDetailContent
            key={selectedMaster.id}
            master={selectedMaster}
            customer={customerContact(selectedMaster, selectedCustomer)}
            subs={selectedSubs}
            payment={selectedPayment}
            refunds={refunds}
            errors={errors}
            onDisruptionRecorded={(msg) => {
              setNotice(msg);
              setLoadedId(undefined);
              void adminOrderService.getOrder(selectedMaster.id).then((orderRes) => {
                if (orderRes?.id === selectedMaster.id && Array.isArray(orderRes.items)) {
                  setLiveSubOrders(orderRes.items.map(item => {
                    const itemSnapshot = item as typeof item & {
                      commissionRate?: number | null;
                      commissionAmount?: number | null;
                      vendorPayoutAmount?: number | null;
                      qrSecret?: string | null;
                      qrToken?: string | null;
                      checkInCode?: string | null;
                    };
                    return {
                      id: item.id,
                      subOrderCode: (item as { subOrderCode?: string | null }).subOrderCode ?? null,
                      masterOrderId: selectedMaster.id,
                      vendorId: item.vendorId,
                      serviceId: item.serviceId,
                      slotId: item.slotId,
                      quantity: item.quantity,
                      unitPrice: item.unitPrice,
                      subtotalAmount: item.subtotalAmount,
                      status: item.status as unknown as SubOrder['status'],
                      commissionRate: itemSnapshot.commissionRate ?? null,
                      commissionAmount: itemSnapshot.commissionAmount ?? null,
                      vendorPayoutAmount: itemSnapshot.vendorPayoutAmount ?? null,
                      waiverAccepted: item.waiverAccepted,
                      waiverAcceptedAt: item.waiverAcceptedAt,
                      qrSecret: itemSnapshot.qrSecret || itemSnapshot.qrToken || itemSnapshot.checkInCode || undefined,
                    };
                  }));
                }
                setLoadedId(selectedMaster.id);
              }).catch(() => setLoadedId(selectedMaster.id));
            }}
          />
        )}
      </AdminDialog>

      <AdminDialog open={refundQueueOpen} onClose={() => setRefundQueueOpen(false)} title="Yêu cầu hoàn tiền đang chờ" variant="drawer">
        {refundQueueOpen && <ManualRefundPanel />}
      </AdminDialog>
    </main>
  );
}

export default AdminOrders;
