import type { PayoutRequestItem } from '../../../services/vendorPayoutService';
import { formatDisplayCode } from '../../../utils/displayCode';

export { formatDisplayCode };

export type PayoutExtended = PayoutRequestItem & {
  vendorName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
  periodText?: string;
  totalOrdersCount?: number;
  payoutCode?: string | null;
  settlementCode?: string | null;
  bankReference?: string | null;
  rejectionReason?: string | null;
  adminNote?: string | null;
  note?: string | null;

};
export type PayoutStatusFilter = 'all' | 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';

export function filterPayouts(
  payouts: PayoutExtended[],
  query: string,
  status: PayoutStatusFilter
): PayoutExtended[] {
  const q = query.trim().toLowerCase();
  return payouts.filter(p => {
    const matchesStatus = status === 'all' || p.status === status;
    const matchesQuery =
      !q ||
      p.id.toLowerCase().includes(q) ||
      formatDisplayCode(p.payoutCode || p.id, 'PAYV').toLowerCase().includes(q) ||
      formatDisplayCode(p.id, 'PAY').toLowerCase().includes(q) ||
      (p.vendorName?.toLowerCase().includes(q) ?? false) ||
      (p.bankAccountNumber?.toLowerCase().includes(q) ?? false) ||
      (p.bankAccountHolder?.toLowerCase().includes(q) ?? false) ||
      (p.periodText?.toLowerCase().includes(q) ?? false);

    return matchesStatus && matchesQuery;
  });
}

export function calculatePayoutMetrics(payouts: PayoutExtended[]) {
  const totalCount = payouts.length;
  let pendingCount = 0;
  let approvedCount = 0;
  let paidCount = 0;
  let rejectedCount = 0;
  let totalPendingAmount = 0;
  let totalApprovedAmount = 0;
  let totalPaidAmount = 0;

  for (const p of payouts) {
    if (p.status === 'REQUESTED') {
      pendingCount++;
      totalPendingAmount += p.amount;
    } else if (p.status === 'APPROVED') {
      approvedCount++;
      totalApprovedAmount += p.amount;
    } else if (p.status === 'PAID') {
      paidCount++;
      totalPaidAmount += p.amount;
    } else if (p.status === 'REJECTED') {
      rejectedCount++;
    }
  }

  return {
    totalCount,
    pendingCount,
    approvedCount,
    paidCount,
    rejectedCount,
    totalPendingAmount,
    totalApprovedAmount,
    totalPaidAmount,
  };
}

export function exportPayoutsCsv(payouts: PayoutExtended[]): string {
  const headers = ['Mã Lệnh', 'Đối Tác', 'Kỳ Đối Soát', 'Số Đơn', 'Số Tiền (VNĐ)', 'Ngân Hàng', 'Số Tài Khoản', 'Chủ Tài Khoản', 'Trạng Thái', 'Người Xử Lý'].join(',');
  const rows = payouts.map(p => [
    `"${p.id}"`,
    `"${(p.vendorName ?? '').replace(/"/g, '""')}"`,
    `"${p.periodText ?? ''}"`,
    p.totalOrdersCount,
    p.amount,
    `"${p.bankName ?? ''}"`,
    `"'${p.bankAccountNumber ?? ''}"`,
    `"${p.bankAccountHolder ?? ''}"`,
    `"${p.status}"`,
    `"${p.processedBy || ''}"`,
  ].join(','));

  return [headers, ...rows].join('\n');
}

export const actionNames = {
  approve: 'Duyệt yêu cầu',
  reject: 'Từ chối yêu cầu',
  paid: 'Xác nhận đã chuyển khoản',
  finalize: 'Chốt kỳ đối soát',
};
export type FinanceAction = keyof typeof actionNames;

export function allowedActions(kind: 'payout' | 'settlement', status: string): FinanceAction[] {
  if (kind === 'settlement') return status === 'DRAFT' || status === 'PENDING' ? ['finalize'] : [];
  if (status === 'REQUESTED') return ['approve', 'reject'];
  if (status === 'APPROVED') return ['paid', 'reject'];
  return [];
}

export function validEvidence(action: FinanceAction, value: string) {
  const text = value.trim();
  if (action === 'reject') return text.length > 0 && text.length <= 500;
  if (action === 'paid') return text.length > 0 && text.length <= 100;
  return true;
}

export function commissionLabel(rate: number) {
  return Number.isFinite(rate)
    ? rate.toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 10 })
    : '—';
}
