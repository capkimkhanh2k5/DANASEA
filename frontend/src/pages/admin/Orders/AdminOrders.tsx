import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Eye, FileCheck, Search } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  MOCK_ADMIN_MASTER_ORDERS,
  MOCK_ADMIN_SUB_ORDERS,
  MOCK_ADMIN_PAYMENTS,
  MOCK_ADMIN_REFUNDS,
  MOCK_ADMIN_USERS,
  MOCK_ADMIN_VENDORS,
  MOCK_ADMIN_SERVICES,
  type DemoMasterOrderExtended
} from '../../../data/adminMockData';
import { adminOrderService, getAdminOrderError } from '../../../services/adminOrderService';
import { adminUserService } from '../../../services/adminUserService';
import type { AdminUserSummaryDto } from '../../../types/adminUser';
import type { MasterOrder, SubOrder, Payment, Refund } from '../../../types';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { AdminButton, AdminDisclosure, AdminFilterTabs, AdminNotice, AdminPagination } from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import {
  filterMasterOrders,
  getOrderStatusMeta,
  ordersToCsv,
  relatedSubOrders,
  resolveEntityDisplayCode,
  simulateRefund,
  formatDisplayCode,
  type AdminDisplayOrder,
  type AdminDisplaySubOrder,
} from './ordersModel';
import { ManualRefundPanel } from './ManualRefundPanel';
import './AdminOrders.css';

const statuses = [
  { value: 'all', label: 'Tất cả đơn' },
  { value: 'PENDING', label: 'Chờ xác nhận' },
  { value: 'PAID', label: 'Đã thanh toán' },
  { value: 'CONFIRMED', label: 'Đã xác nhận' },
  { value: 'COMPLETED', label: 'Hoàn thành' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'REFUNDED', label: 'Đã hoàn' },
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

function OrderPaymentBadge({ order, payment }: { order: MasterOrder; payment?: Payment }) {
  const ext = order as AdminDisplayOrder;
  const pStatus = (ext.paymentStatus || payment?.status) as string | undefined;
  const provider = ext.paymentProvider || payment?.provider;
  const oStatus = order.status as string;

  if (
    pStatus === 'PAID' ||
    pStatus === 'COMPLETED' ||
    pStatus === 'SUCCESS' ||
    oStatus === 'COMPLETED' ||
    oStatus === 'PAID' ||
    oStatus === 'PARTIALLY_COMPLETED'
  ) {
    return <AdminBadge tone="teal">{provider ? `Đã thanh toán · ${provider}` : 'Đã thanh toán'}</AdminBadge>;
  }
  if (pStatus === 'REFUNDED' || oStatus === 'REFUNDED') {
    return <AdminBadge tone="rose">Đã hoàn tiền</AdminBadge>;
  }
  if (pStatus === 'FAILED' || oStatus === 'CANCELLED') {
    return <AdminBadge tone="rose">Thanh toán thất bại</AdminBadge>;
  }
  if (pStatus === 'PENDING' || pStatus === 'UNPAID' || oStatus === 'PENDING') {
    return <AdminBadge tone="amber">Chờ thanh toán</AdminBadge>;
  }
  return <AdminBadge tone="neutral">Chưa có dữ liệu thanh toán</AdminBadge>;
}

export function OrderDetailContent({
  master,
  subs,
  demo,
  simulatedReasons,
  onRefund,
  payment,
  refund,
}: {
  master: MasterOrder;
  subs: AdminDisplaySubOrder[];
  demo: boolean;
  simulatedReasons: Record<string, string>;
  onRefund: (sub: SubOrder) => void;
  payment?: Payment;
  refund?: Refund;
}) {
  const ext = master as DemoMasterOrderExtended;
  const customerUser = MOCK_ADMIN_USERS.find(u => u.id === master.customerId);
  const customerDisplayName = ext.customerName || customerUser?.fullName || master.customerId;
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyRawValue = (val: string, labelKey: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(labelKey);
    window.setTimeout(() => {
      setCopiedId(prev => (prev === labelKey ? null : prev));
    }, 1800);
  };

  const handleDownloadReceipt = async () => {
    if (demo || downloadingPdf) return;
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
              <strong>{customerDisplayName}</strong>
              {customerUser?.phone && <span style={{ display: 'block', color: 'var(--admin-secondary, #525252)', fontSize: '12px' }}>{customerUser.phone}</span>}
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
            <dd>{master.discountCodeId ? <AdminBadge tone="teal">{master.discountCodeId}</AdminBadge> : 'Không áp dụng'}</dd>
          </div>
          <div>
            <dt>Số tiền phải thanh toán</dt>
            <dd><strong style={{ color: 'var(--admin-primary, #0B5D6F)', fontSize: '16px' }}>{money(master.totalAmount - master.discountAmount)}</strong></dd>
          </div>
        </dl>
        <p className="admin-detail-note">Giá trị thanh toán khớp đúng tổng các đơn con trừ chiết khấu voucher áp dụng hợp lệ.</p>
      </section>

      {/* 3. Dịch vụ con */}
      <section className="admin-detail-section" aria-labelledby="order-subs-heading">
        <div className="admin-orders-detail-heading">
          <h3 id="order-subs-heading">Dịch vụ con ({subs.length})</h3>
          <span>{subs.length} gói dịch vụ</span>
        </div>
        {subs.length === 0 ? (
          <AdminState compact kind="empty" title="Đơn chưa có dịch vụ con" description="Không có dịch vụ con liên kết với đơn hàng này." />
        ) : (
          <div className="admin-orders-sub-list">
            {subs.map(sub => {
              const service = MOCK_ADMIN_SERVICES.find(s => s.id === sub.serviceId);
              const vendor = MOCK_ADMIN_VENDORS.find(v => v.id === sub.vendorId);
              const serviceTitle = service?.name || `Trải nghiệm #${formatDisplayCode(sub.serviceId, 'SRV')}`;
              const vendorTitle = vendor?.businessName || `Đối tác #${formatDisplayCode(sub.vendorId, 'VEN')}`;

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
                  {demo && simulatedReasons[sub.id] && (
                    <p className="admin-orders-simulation">
                      <strong>Mô phỏng cục bộ:</strong> {simulatedReasons[sub.id]}. Không phải bằng chứng hoàn tiền.
                    </p>
                  )}

                  {/* Thông tin vận hành trực diện */}
                  <dl className="admin-detail-grid" style={{ margin: '12px 0 6px', background: '#f8fafc', padding: '10px 14px', borderRadius: '8px', border: '1px solid #edf2f5' }}>
                    <div><dt>Đơn vị vận hành</dt><dd><strong>{vendorTitle}</strong></dd></div>
                    <div><dt>Đơn giá</dt><dd>{money(sub.unitPrice)}</dd></div>
                    <div><dt>Suất dịch vụ</dt><dd>#{formatDisplayCode(sub.slotId, 'SLOT')}</dd></div>
                    <div><dt>Check-in</dt><dd>{sub.checkedInAt ? dateTime(sub.checkedInAt) : 'Chưa ghi nhận'}</dd></div>
                    <div><dt>Miễn trừ trách nhiệm</dt><dd>{sub.waiverAccepted ? 'Đã chấp thuận' : 'Chưa ghi nhận'}</dd></div>
                  </dl>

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
                      <div><dt>Mã QR Check-in</dt><dd>{sub.qrSecret ? 'Đã tạo bảo mật' : 'Chưa ghi nhận'}</dd></div>
                      <div><dt>Ngày tạo</dt><dd>{dateTime(sub.createdAt)}</dd></div>
                    </dl>
                  </AdminDisclosure>
                  {demo && sub.status !== 'REFUNDED' && (
                    <div className="admin-orders-sub-actions">
                      <AdminButton variant="danger" onClick={() => onRefund(sub as SubOrder)} aria-describedby="orders-demo-explanation">
                        Mô phỏng hoàn tiền
                      </AdminButton>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {demo && (
          <p className="admin-detail-note" id="orders-demo-explanation">
            Thao tác demo cần lý do và xác nhận, chỉ đổi trạng thái SubOrder trong phiên xem thử. Không thực hiện chuyển tiền.
          </p>
        )}
      </section>

      {/* 4. Thanh toán & hoàn tiền */}
      <section className="admin-detail-section">
        <div className="admin-orders-detail-heading">
          <h3>Thanh toán &amp; hoàn tiền</h3>
          <OrderPaymentBadge order={master} payment={payment} />
        </div>

        {payment ? (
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
                <dd><strong>{payment.provider}</strong></dd>
              </div>
              <div>
                <dt>Số tiền thanh toán</dt>
                <dd><strong style={{ color: 'var(--admin-primary, #0B5D6F)' }}>{money(payment.amount)}</strong></dd>
              </div>
              <div>
                <dt>Thời gian xác nhận</dt>
                <dd>{dateTime((payment as unknown as { paidAt?: string }).paidAt || payment.createdAt)}</dd>
              </div>
              <div>
                <dt>Trạng thái giao dịch</dt>
                <dd>
                  <AdminBadge tone={payment.status === 'COMPLETED' || (payment.status as string) === 'SUCCESS' ? 'teal' : payment.status === 'REFUNDED' ? 'rose' : payment.status === 'FAILED' ? 'rose' : 'amber'}>
                    {payment.status === 'COMPLETED' || (payment.status as string) === 'SUCCESS' ? 'Giao dịch thành công' : payment.status === 'REFUNDED' ? 'Đã hoàn tiền' : payment.status === 'FAILED' ? 'Thất bại' : 'Đang xử lý'}
                  </AdminBadge>
                </dd>
              </div>
              <div>
                <dt>Mã lệnh nội bộ</dt>
                <dd style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <code title={payment.id}>#{resolveEntityDisplayCode((payment as { paymentCode?: string }).paymentCode, payment.id, 'PAYU')}</code>
                  <button
                    type="button"
                    className="admin-copy-mini-btn"
                    onClick={() => copyRawValue(`#${resolveEntityDisplayCode((payment as { paymentCode?: string }).paymentCode, payment.id, 'PAYU')}`, `pay-${payment.id}`)}
                    title={copiedId === `pay-${payment.id}` ? 'Đã sao chép' : 'Sao chép mã thanh toán'}
                    aria-label="Sao chép mã thanh toán"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--admin-muted, #737373)' }}
                  >
                    <Copy size={11} />
                  </button>
                </dd>
              </div>
            </dl>

            {/* Chi tiết hoàn tiền nếu có */}
            {refund && (
              <div style={{ marginTop: '14px', padding: '12px 14px', background: '#fff1f2', borderRadius: '8px', border: '1px solid #ffe4e6' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <strong style={{ color: '#be123c', fontSize: '13px' }}>Thông tin hoàn tiền ({refund.status === 'PROCESSED' ? 'Đã hoàn tất' : 'Đang xử lý'})</strong>
                  <AdminBadge tone="rose">{money(refund.amount)}</AdminBadge>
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
                  <div><dt>Lý do hoàn tiền</dt><dd>{refund.reason}</dd></div>
                  <div><dt>Thời điểm hoàn tất</dt><dd>{dateTime(refund.processedAt)}</dd></div>
                  <div><dt>Tỷ lệ hoàn</dt><dd>{refund.refundPercentage ? `${refund.refundPercentage}%` : '100%'}</dd></div>
                </dl>
              </div>
            )}

            <div className="admin-orders-invoice" style={{ marginTop: '14px' }}>
              <AdminButton
                variant="secondary"
                disabled={demo || downloadingPdf}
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
                {demo
                  ? 'Chứng từ thanh toán PDF chỉ tải trực tiếp từ máy chủ khi tắt DEMO MODE.'
                  : 'Chứng từ thanh toán nội bộ DANASEA (không phải hóa đơn GTGT/VAT).'}
              </p>
            </div>
          </>
        ) : (
          <>
            <AdminBadge tone="neutral">Chưa có dữ liệu thanh toán</AdminBadge>
            <p className="admin-detail-note">Chưa có bản ghi thanh toán để đối chiếu tại đây.</p>
            <AdminDisclosure title="Dữ liệu đối soát" description="Các thông tin còn thiếu để xác minh giao dịch">
              <dl className="admin-detail-grid">
                <div><dt>Mã Payment / giao dịch cổng</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Nhà cung cấp thanh toán</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Số tiền / trạng thái Payment</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Ngày tạo / cập nhật Payment</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Bằng chứng webhook</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Mã Refund / đơn con liên kết</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Số tiền / tỷ lệ hoàn</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Lý do / trạng thái Refund</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Ngày tạo / cập nhật Refund</dt><dd>Chưa được cung cấp</dd></div>
                <div><dt>Thời điểm xử lý hoàn tiền</dt><dd>Chưa được cung cấp</dd></div>
              </dl>
            </AdminDisclosure>
            <div className="admin-orders-invoice">
              <AdminButton disabled>
                <Download size={16} aria-hidden="true" />
                Tải PDF
              </AdminButton>
              <p className="admin-detail-note">Chưa có chứng từ thanh toán để tải xuống.</p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export function AdminOrders() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const demo = import.meta.env.DEV && searchParams.get('demo') === '1';

  const [masterOrders, setMasterOrders] = useState<MasterOrder[]>(() => (demo ? MOCK_ADMIN_MASTER_ORDERS : []));
  const [subOrders, setSubOrders] = useState<SubOrder[]>(() => (demo ? MOCK_ADMIN_SUB_ORDERS : []));
  const [loading, setLoading] = useState(() => !demo);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simulatedReasons, setSimulatedReasons] = useState<Record<string, string>>({});
  const visibleSubs = subOrders;
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [refundTarget, setRefundTarget] = useState<SubOrder | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundQueueOpen, setRefundQueueOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState(false);

  // Tra cứu User và Payment nhanh bằng Map (chế độ demo hoặc API thật)
  const [liveUsers, setLiveUsers] = useState<AdminUserSummaryDto[]>([]);
  const customerMap = useMemo(() => {
    if (demo) return new Map(MOCK_ADMIN_USERS.map(u => [u.id, u]));
    return new Map(liveUsers.map(u => [u.id, u]));
  }, [demo, liveUsers]);
  const paymentMap = useMemo(() => (demo ? new Map(MOCK_ADMIN_PAYMENTS.map(p => [p.masterOrderId, p])) : new Map()), [demo]);
  const refundMap = useMemo(() => (demo ? new Map(MOCK_ADMIN_REFUNDS.map(r => [r.subOrderId, r])) : new Map()), [demo]);

  const [liveSubOrders, setLiveSubOrders] = useState<AdminDisplaySubOrder[]>([]);
  const [livePayments, setLivePayments] = useState<Payment[]>([]);

  useEffect(() => {
    if (demo) return;

    let isMounted = true;
    Promise.all([
      adminOrderService.getOrders({ page: 0, size: 200 }),
      adminUserService.getUsers({ size: 100 }).catch(() => ({ content: [] as AdminUserSummaryDto[], totalElements: 0, totalPages: 0, size: 100, number: 0 })),
    ])
      .then(([res, userRes]) => {
        if (!isMounted) return;
        const users = userRes?.content || [];
        setLiveUsers(users);
        const uMap = new Map<string, AdminUserSummaryDto>(users.map(u => [u.id, u]));

        const mappedOrders: DemoMasterOrderExtended[] = (res.content || []).map(o => {
          const u = uMap.get(o.customerId);
          return {
            id: o.id,
            orderCode: (o as { orderCode?: string | null }).orderCode ?? null,
            customerId: o.customerId,
            customerName: u?.fullName || u?.email || '',
            totalAmount: o.totalAmount,
            discountAmount: o.discountAmount || 0,
            discountCodeId: '',
            finalAmount: (o.totalAmount || 0) - (o.discountAmount || 0),
            status: o.status as unknown as MasterOrder['status'],
            totalItems: o.totalItems || 0,
            paymentStatus: o.paymentStatus as DemoMasterOrderExtended['paymentStatus'],
            paymentProvider: undefined,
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
  }, [demo]);

  useEffect(() => {
    if (demo || !selectedOrderId) {
      setLiveSubOrders([]);
      setLivePayments([]);
      return;
    }

    let isMounted = true;
    Promise.all([
      adminOrderService.getOrder(selectedOrderId).catch(() => null),
      adminOrderService.getPayments(selectedOrderId).catch(() => null),
    ]).then(([orderRes, paymentsRes]) => {
      if (!isMounted) return;
      if (orderRes?.items) {
        const mappedSubs: AdminDisplaySubOrder[] = orderRes.items.map(item => {
          const itemSnapshot = item as typeof item & {
            commissionRate?: number | null;
            commissionAmount?: number | null;
            vendorPayoutAmount?: number | null;
            qrSecret?: string | null;
            qrToken?: string | null;
            checkInCode?: string | null;
          };
          const liveQrSecret = itemSnapshot.qrSecret || itemSnapshot.qrToken || itemSnapshot.checkInCode || '';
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
            waiverAccepted: Boolean(item.waiverRequired),
            waiverAcceptedAt: item.waiverRequired ? (orderRes.createdAt || '') : '',
            checkedInAt: '',
            qrSecret: liveQrSecret,
            createdAt: orderRes.createdAt,
            updatedAt: orderRes.updatedAt,
          };
        });
        setLiveSubOrders(mappedSubs);
      }
      if (paymentsRes?.content) {
        const mappedP = paymentsRes.content.map(p => ({
          id: p.id,
          paymentCode: (p as { paymentCode?: string | null }).paymentCode ?? null,
          masterOrderId: p.masterOrderId,
          provider: p.provider as unknown as Payment['provider'],
          providerTransactionId: p.providerTransactionId || '',
          amount: p.amount,
          status: p.status as unknown as Payment['status'],
          rawWebhookPayload: '',
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        }));
        setLivePayments(mappedP);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [demo, selectedOrderId]);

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
  const selectedSubs = useMemo(() => {
    if (demo) {
      return selectedMaster ? relatedSubOrders(visibleSubs, selectedMaster.id) : [];
    }
    return liveSubOrders;
  }, [demo, selectedMaster, visibleSubs, liveSubOrders]);

  const selectedPayment = useMemo(() => {
    if (demo) {
      return selectedMaster ? paymentMap.get(selectedMaster.id) : undefined;
    }
    return livePayments.find(p => p.masterOrderId === selectedOrderId) || livePayments[0];
  }, [demo, selectedMaster, selectedOrderId, paymentMap, livePayments]);

  const selectedRefund = selectedSubs.find(s => refundMap.has(s.id)) ? refundMap.get(selectedSubs.find(s => refundMap.has(s.id))!.id) : undefined;

  const openRefund = (sub: SubOrder) => {
    if (!demo || sub.status === 'REFUNDED') return;
    setRefundTarget(sub);
    setRefundReason('');
    setRefundOpen(true);
  };

  const confirmRefund = () => {
    if (!refundTarget || !demo) return;
    const next = simulateRefund(subOrders, {
      demo,
      masterOrderId: refundTarget.masterOrderId,
      subOrderId: refundTarget.id,
      reason: refundReason,
    });
    if (next === subOrders) return;
    setSubOrders(next);
    setSimulatedReasons(previous => ({ ...previous, [refundTarget.id]: refundReason.trim() }));
    setRefundOpen(false);
    setNotice(`Đã mô phỏng trạng thái REFUNDED cho #${refundTarget.id}. Không tạo giao dịch hoặc chuyển tiền.`);
  };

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
      <div className="admin-orders__summary-strip" aria-label="Tổng quan đơn hàng">
        <div className="admin-orders__summary-item">
          <span>Tổng Master Orders:</span>
          <strong style={{ color: 'var(--admin-ink, #171717)' }}>{masterOrders.length}</strong>
        </div>
        <div className="admin-orders__summary-divider" />
        <div className="admin-orders__summary-item">
          <span>Đã xác nhận:</span>
          <strong style={{ color: 'var(--admin-primary, #0B5D6F)' }}>
            {masterOrders.filter(order => order.status === 'CONFIRMED').length}
          </strong>
        </div>
        <div className="admin-orders__summary-divider" />
        <div className="admin-orders__summary-item">
          <span>Đã thanh toán:</span>
          <strong style={{ color: '#0284c7' }}>
            {masterOrders.filter(order => (order.status as string) === 'PAID').length}
          </strong>
        </div>
        <div className="admin-orders__summary-divider" />
        <div className="admin-orders__summary-item">
          <span>Đã hoàn thành:</span>
          <strong style={{ color: '#0d9488' }}>
            {masterOrders.filter(order => order.status === 'COMPLETED').length}
          </strong>
        </div>
        <div className="admin-orders__summary-divider" />
        <div className="admin-orders__summary-item">
          <span>Tổng dịch vụ con:</span>
          <strong style={{ color: 'var(--admin-ink, #171717)' }}>
            {demo ? visibleSubs.length : masterOrders.reduce((sum, o) => sum + ((o as AdminDisplayOrder).totalItems || 0), 0)}
          </strong>
        </div>
      </div>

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
            setStatusFilter(val);
            setCurrentPage(1);
          }}
          items={statuses.map(status => ({
            ...status,
            count: status.value === 'all'
              ? masterOrders.length
              : masterOrders.filter(order => (order.status as string) === status.value).length,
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
              placeholder="Tìm theo tên khách, mã Master Order hoặc mã khách hàng..."
              aria-label="Tìm kiếm đơn hàng"
            />
          </div>
          <p className="admin-orders-result" role="status" aria-live="polite">
            {filteredOrders.length} / {masterOrders.length} đơn
          </p>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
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
            {!demo && <AdminButton onClick={() => setRefundQueueOpen(true)}>Yêu cầu hoàn tiền</AdminButton>}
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
                  const ext = order as DemoMasterOrderExtended & AdminDisplayOrder;
                  const customer = customerMap.get(order.customerId);
                  const customerName = ext.customerName || customer?.fullName || order.customerId;
                  const customerSub = customer?.phone
                    ? customer.phone
                    : `Mã: #${formatDisplayCode(order.customerId, 'USR')}`;
                  const orderPayment = paymentMap.get(order.id);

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
                          {customerName || `Khách #${formatDisplayCode(order.customerId, 'USR')}`}
                        </strong>
                        <small style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {customerSub}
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
                      <td style={{ fontWeight: 600 }}>{demo ? relatedSubOrders(visibleSubs, order.id).length : ((order as AdminDisplayOrder).totalItems || 0)}</td>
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
                        <OrderPaymentBadge order={order} payment={orderPayment} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-action-icon-btn"
                          aria-label={`Xem chi tiết đơn #${orderCode}`}
                          title="Xem chi tiết đơn hàng"
                          onClick={() => {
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
            <AdminButton onClick={() => navigate(`/admin/disputes${demo ? '?demo=1' : ''}`)}>
              Tra soát / Khiếu nại
            </AdminButton>
            <AdminButton variant="primary" onClick={() => setDrawerOpen(false)}>
              Đóng chi tiết
            </AdminButton>
          </div>
        }
      >
        {selectedMaster && (
          <OrderDetailContent
            key={selectedMaster.id}
            master={selectedMaster}
            subs={selectedSubs}
            demo={demo}
            simulatedReasons={demo ? simulatedReasons : {}}
            onRefund={openRefund}
            payment={selectedPayment}
            refund={selectedRefund}
          />
        )}
      </AdminDialog>

      {!demo && (
        <AdminDialog open={refundQueueOpen} onClose={() => setRefundQueueOpen(false)} title="Yêu cầu hoàn tiền đang chờ" variant="drawer">
          {refundQueueOpen && <ManualRefundPanel />}
        </AdminDialog>
      )}

      {/* Modal xác nhận mô phỏng hoàn tiền */}
      <AdminDialog
        open={refundOpen && demo}
        onClose={() => setRefundOpen(false)}
        title="Xác nhận mô phỏng hoàn tiền"
        description={`Dịch vụ con #${refundTarget?.id || ''} · Chỉ thay đổi cục bộ trong DEMO MODE`}
        footer={
          <div className="admin-drawer-actions">
            <AdminButton onClick={() => setRefundOpen(false)}>Hủy</AdminButton>
            <AdminButton
              variant="danger"
              disabled={!demo || !refundReason.trim()}
              onClick={confirmRefund}
            >
              Xác nhận mô phỏng
            </AdminButton>
          </div>
        }
      >
        <p className="admin-detail-note">
          Thao tác chỉ đổi trạng thái đơn con thành REFUNDED trong phiên xem thử. Không tạo bản ghi Refund, không trích quỹ, không chuyển tiền và không thay đổi Master Order.
        </p>
        <label className="admin-field">
          <span>
            Lý do mô phỏng <span aria-hidden="true">*</span>
          </span>
          <textarea
            required
            rows={4}
            value={refundReason}
            onChange={event => setRefundReason(event.target.value)}
            placeholder="Nhập lý do để xác nhận mô phỏng (ví dụ: Khách báo hủy trước 24h hoặc Cảng vụ cấm biển)"
          />
        </label>
      </AdminDialog>
    </main>
  );
}

export default AdminOrders;
