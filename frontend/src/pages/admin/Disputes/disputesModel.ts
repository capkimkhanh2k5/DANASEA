import type { DisputeResponse } from '../../../types/adminDispute';
import type { Dispute } from '../../../types';
import { matchesDisplayCodeOrId, resolveEntityDisplayCode } from '../../../utils/displayCode';

export type DisputeExtended = Dispute & {
  customerName?: string;
  customerPhone?: string;
  vendorName?: string;
  serviceName?: string;
  orderAmount?: number;
  outcome?: DisputeResponse['status'];
  refundPercentage?: number | null;
  evidenceImages?: string[];
  disputeCode?: string | null;
  orderId?: string;
  orderCode?: string | null;
  subOrderCode?: string | null;
  vendorResponse?: string | null;
  vendorRespondedAt?: string | null;
  vendorEvidenceUrls?: string[] | null;
  resolvedByName?: string | null;
};
export type DisputeStatusFilter = 'all' | 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export type DisputeCategoryFilter = 'all' | 'SERVICE_QUALITY' | 'WEATHER_CANCELLATION' | 'OVERCHARGING' | 'SAFETY_ISSUE';

export const DISPUTE_CATEGORY_LABELS: Record<string, string> = {
  SERVICE_NOT_AS_DESCRIBED: 'Dịch vụ không đúng mô tả',
  VENDOR_NO_SHOW: 'Đối tác không có mặt',
  SAFETY_CONCERN: 'Vấn đề an toàn',
  PAYMENT_ISSUE: 'Sự cố thanh toán',
  OTHER: 'Khác',
  SERVICE_QUALITY: 'Chất lượng dịch vụ',
  WEATHER_CANCELLATION: 'Thời tiết & Hủy tour',
  OVERCHARGING: 'Phụ thu không đúng',
  SAFETY_ISSUE: 'An toàn mặt nước',
};

export function filterDisputes(
  disputes: DisputeExtended[],
  query: string,
  status: DisputeStatusFilter,
  category: DisputeCategoryFilter = 'all'
): DisputeExtended[] {
  const q = query.trim().toLowerCase();
  return disputes.filter(d => {
    const matchesStatus =
      status === 'all' ||
      (status === 'OPEN' ? d.status === 'OPEN' || d.status === 'IN_PROGRESS' : d.status === status);

    const matchesCategory = category === 'all' || d.category === category;

    const normQ = q.replace(/^#/, '');
    const dispCode = resolveEntityDisplayCode(d.disputeCode, d.id, 'DISP').toLowerCase();
    const ordCode = d.orderId ? resolveEntityDisplayCode(d.orderCode, d.orderId, 'ORD').toLowerCase() : '';
    const subCode = d.subOrderId ? resolveEntityDisplayCode(d.subOrderCode, d.subOrderId, 'SUB').toLowerCase() : '';

    const matchesQuery =
      !q ||
      d.id.toLowerCase().includes(q) ||
      dispCode.includes(normQ) ||
      ordCode.includes(normQ) ||
      subCode.includes(normQ) ||
      matchesDisplayCodeOrId(q, d.id, 'DISP', d.disputeCode) ||
      (d.orderId ? matchesDisplayCodeOrId(q, d.orderId, 'ORD', d.orderCode) : false) ||
      (d.subOrderId ? matchesDisplayCodeOrId(q, d.subOrderId, 'SUB', d.subOrderCode) : false) ||
      (d.serviceName && d.serviceName.toLowerCase().includes(q)) ||
      (d.customerName && d.customerName.toLowerCase().includes(q)) ||
      (d.vendorName && d.vendorName.toLowerCase().includes(q)) ||
      (d.description && d.description.toLowerCase().includes(q)) ||
      (d.vendorResponse && d.vendorResponse.toLowerCase().includes(q));

    return matchesStatus && matchesCategory && matchesQuery;
  });
}

export function calculateDisputeMetrics(disputes: DisputeExtended[]) {
  const totalCount = disputes.length;
  let openCount = 0;
  let inProgressCount = 0;
  let resolvedCount = 0;
  let totalDisputedAmount = 0;

  for (const d of disputes) {
    if (d.status === 'OPEN') {
      openCount++;
      if (d.orderAmount != null) totalDisputedAmount += d.orderAmount;
    } else if (d.status === 'IN_PROGRESS') {
      inProgressCount++;
      if (d.orderAmount != null) totalDisputedAmount += d.orderAmount;
    } else if (d.status === 'RESOLVED') {
      resolvedCount++;
    }
  }

  return {
    totalCount,
    openCount,
    inProgressCount,
    pendingActionCount: openCount + inProgressCount,
    resolvedCount,
    totalDisputedAmount,
  };
}

export function disputedItem<T extends { subOrderId?: string | null; id?: string | null }>(items: T[], id: string) {
  return id ? items.find(item => (item.subOrderId || item.id) === id) : undefined;
}

export function disputeFields(d: Pick<DisputeResponse, 'reason' | 'status' | 'refundPercentage' | 'adminNote' | 'resolvedBy' | 'resolvedByName' | 'resolvedAt'>) {
  const status = d.status === 'OPEN' ? 'OPEN' : d.status === 'UNDER_REVIEW' ? 'IN_PROGRESS' : 'RESOLVED';
  return {
    status, outcome: d.status, category: d.reason, refundPercentage: d.refundPercentage,
    resolutionNote: d.adminNote ?? '', resolvedBy: d.resolvedBy ?? '',
    resolvedByName: d.resolvedByName, resolvedAt: d.resolvedAt ?? '',
  } as const;
}

export function refundPreview(amount: number | undefined, percent: number) {
  return amount != null && Number.isFinite(amount) && amount >= 0 && percent > 0 && percent <= 100
    ? Math.round(amount * percent / 100) : undefined;
}

export function draftFields(note: string, action?: string, percent?: number | null) {
  if (action === 'RESOLVED_REJECTED') return { dismissReason: note, resolutionNote: '' };
  const rate = action === 'RESOLVED_REFUND' ? 100
    : action === 'RESOLVED_PARTIAL' && percent != null && percent > 0 && percent < 100 ? percent : undefined;
  return { dismissReason: '', resolutionNote: note, rate };
}
