import type { BadgeTier, PayoutRequest } from '../../../types';
import { formatDisplayCode } from '../../../utils/displayCode';

export { formatDisplayCode };

export type PayoutExtended = PayoutRequest & {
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
  vendorBadgeTier?: BadgeTier;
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
