import type { MasterOrder, SubOrder } from '../../../types/index.ts';

import { formatDisplayCode, matchesDisplayCodeOrId, resolveEntityDisplayCode } from '../../../utils/displayCode';
export { formatDisplayCode, resolveEntityDisplayCode };

export interface AdminDisplayOrder extends Omit<MasterOrder, 'discountCodeId'> {
  discountCodeId?: string;
  orderCode?: string | null;
  customerName?: string;
  paymentStatus?: string;
  paymentProvider?: string;
  totalItems?: number;
}

export function getOrderPaymentMeta(status?: string) {
  switch (status) {
    case 'PAID':
    case 'SUCCESS':
    case 'COMPLETED': return { label: 'Đã thanh toán', tone: 'teal' } as const;
    case 'NO_REFUND': return { label: 'Đã thanh toán, không hoàn tiền', tone: 'amber' } as const;
    case 'REFUNDED': return { label: 'Đã hoàn tiền', tone: 'rose' } as const;
    case 'UNPAID': return { label: 'Chưa thanh toán', tone: 'amber' } as const;
    case 'PENDING': return { label: 'Chờ thanh toán', tone: 'amber' } as const;
    case 'FAILED': return { label: 'Thanh toán thất bại', tone: 'rose' } as const;
    default: return { label: 'Chưa có dữ liệu thanh toán', tone: 'neutral' } as const;
  }
}

// The API returns newest attempts first. A failed retry does not reverse a successful charge.
export function selectOrderPayment<T extends { masterOrderId: string; status: string }>(
  payments: T[], order?: AdminDisplayOrder
): T | undefined {
  if (!order) return undefined;
  const attempts = payments.filter(p => p.masterOrderId === order.id);
  if (order.paymentStatus === 'REFUNDED') {
    return attempts.find(p => p.status === 'REFUNDED') ?? attempts[0];
  }
  if (order.paymentStatus === 'PAID' || order.paymentStatus === 'NO_REFUND') {
    return attempts.find(p => p.status === 'SUCCESS' || p.status === 'COMPLETED') ?? attempts[0];
  }
  return attempts[0];
}

export type AdminOrderTabFilter =
  | 'all'
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REFUNDED';

export function matchesOrderStatusTab(order: AdminDisplayOrder, tab: AdminOrderTabFilter): boolean {
  if (tab === 'all') return true;
  if (tab === 'REFUNDED') {
    return order.paymentStatus === 'REFUNDED';
  }
  return (order.status as string) === tab;
}

export interface AdminDisplaySubOrder extends Omit<SubOrder, 'waiverAccepted' | 'waiverAcceptedAt' | 'checkedInAt' | 'qrSecret' | 'commissionRate' | 'commissionAmount' | 'vendorPayoutAmount'> {
  waiverAccepted?: boolean | null;
  waiverAcceptedAt?: string | null;
  checkedInAt?: string;
  qrSecret?: string;
  subOrderCode?: string | null;
  commissionRate: number | null;
  commissionAmount: number | null;
  vendorPayoutAmount: number | null;
}

export function normalizeCommissionRatePercent(commissionRate?: number | null): number | null {
  if (commissionRate == null || !Number.isFinite(commissionRate)) return null;
  const pct = commissionRate > 0 && commissionRate < 1 ? commissionRate * 100 : commissionRate;
  return Number(pct.toFixed(4));
}

export function formatSubOrderCommissionRate(commissionRate?: number | null): string {
  const pct = normalizeCommissionRatePercent(commissionRate);
  if (pct === null) return 'Chưa có dữ liệu';
  return `${pct}%`;
}

export function filterMasterOrders(orders: AdminDisplayOrder[], query: string, status: AdminOrderTabFilter) {
  const search = query.trim().toLowerCase();
  return orders.filter(order => {
    const matchesStatus = matchesOrderStatusTab(order, status);
    const customerName = (order.customerName || '').toLowerCase();
    const orderCode = order.orderCode;
    const matchesSearch =
      !search ||
      matchesDisplayCodeOrId(search, order.id, 'ORD', orderCode) ||
      matchesDisplayCodeOrId(search, order.customerId, 'USR') ||
      customerName.includes(search);
    return matchesStatus && matchesSearch;
  });
}

export function relatedSubOrders(orders: SubOrder[], masterOrderId: string) {
  return orders.filter(order => order.masterOrderId === masterOrderId);
}

export function ordersToCsv(orders: AdminDisplayOrder[]) {
  const quote = (value: string | number) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  return [
    ['Mã Hiển Thị', 'Mã Đơn (UUID)', 'Khách Hàng', 'Mã Khách Hàng (UUID)', 'Trạng Thái', 'Tổng Tiền (VNĐ)', 'Giảm Giá', 'Trạng Thái TT', 'Thời Gian Tạo'],
    ...orders.map(order => [
      resolveEntityDisplayCode((order as AdminDisplayOrder).orderCode, order.id, 'ORD'),
      order.id,
      (order as AdminDisplayOrder).customerName || order.customerId,
      order.customerId,
      order.status,
      order.totalAmount,
      order.discountAmount || 0,
      (order as AdminDisplayOrder).paymentStatus || '',
      order.createdAt || ''
    ]),
  ].map(row => row.map(quote).join(',')).join('\r\n');
}

export function getOrderStatusMeta(status: string): { label: string; tone: 'teal' | 'amber' | 'rose' | 'neutral' } {
  const map: Record<string, { label: string; tone: 'teal' | 'amber' | 'rose' | 'neutral' }> = {
    PENDING: { label: 'Chờ xác nhận', tone: 'amber' },
    PENDING_PAYMENT: { label: 'Chờ thanh toán', tone: 'amber' },
    PAID: { label: 'Đã thanh toán', tone: 'teal' },
    CONFIRMED: { label: 'Đã xác nhận', tone: 'teal' },
    CHECKED_IN: { label: 'Đã check-in', tone: 'teal' },
    IN_PROGRESS: { label: 'Đang thực hiện', tone: 'teal' },
    PARTIALLY_COMPLETED: { label: 'Hoàn thành một phần', tone: 'teal' },
    COMPLETED: { label: 'Hoàn thành', tone: 'teal' },
    PARTIALLY_REFUNDED: { label: 'Hoàn tiền một phần', tone: 'amber' },
    CANCELLED: { label: 'Đã hủy', tone: 'rose' },
    REJECTED: { label: 'Đã từ chối', tone: 'rose' },
    REFUNDED: { label: 'Đã hoàn tiền', tone: 'rose' },
    NO_SHOW: { label: 'Khách vắng mặt', tone: 'rose' },
  };
  return map[status] || { label: status, tone: 'neutral' };
}

export function waiverLabel(accepted?: boolean | null) {
  return accepted == null ? 'Chưa có dữ liệu' : accepted ? 'Đã chấp thuận' : 'Chưa chấp thuận';
}

export async function orderHistory<T>(load: (page: number) => Promise<{ content: T[]; totalPages: number }>) {
  const rows: T[] = [];
  for (let page = 0; ; page++) {
    const result = await load(page);
    if (!Array.isArray(result.content) || !Number.isInteger(result.totalPages)) {
      throw new Error('Phản hồi lịch sử giao dịch không hợp lệ.');
    }
    rows.push(...result.content);
    if (page + 1 >= result.totalPages) return rows;
  }
}

type ReceiptAttempt = { masterOrderId: string; provider: string; status: string };

export function canMatchReceipt(payment: ReceiptAttempt, attempts: ReceiptAttempt[]) {
  const eligible = (p: ReceiptAttempt) => p.status === 'SUCCESS' || p.status === 'REFUNDED';
  return !!payment.provider && eligible(payment) && attempts.filter(p =>
    p.masterOrderId === payment.masterOrderId && p.provider === payment.provider && eligible(p)
  ).length === 1;
}

export function receiptTime(payment: ReceiptAttempt, receipt: {
  orderId: string; paymentProvider?: string; paidAt?: string;
}) {
  const { paidAt } = receipt;
  if (receipt.orderId !== payment.masterOrderId || receipt.paymentProvider !== payment.provider
    || !paidAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(paidAt) || !Number.isFinite(Date.parse(paidAt))) return undefined;
  return paidAt;
}
