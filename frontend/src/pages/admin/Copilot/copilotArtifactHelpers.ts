import type {
  CopilotArtifact,
  RevenueTimeSeriesItem,
  BookingCancellationBreakdown,
  VendorDiagnosticItem,
  PlatformDashboardMetrics,
  QueueOverview,
  DisputeArbitrationResult,
  VoucherBudgetSummary,
  VoucherBudgetItem,
} from '../../../types/adminAi';

/**
 * Format currency to Vietnamese Dong (₫).
 * Preserves exact numerical precision without inventing values.
 */
export function formatVND(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '0 ₫';
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '0 ₫';
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(num);
}

/**
 * Format compact currency for chart axes (e.g. 15 tr, 500 k, 0 ₫).
 */
export function formatCompactVND(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0 ₫';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')} tr`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toFixed(0)} k`;
  }
  return `${value} ₫`;
}

/**
 * Format integer numbers with Vietnamese thousand separators.
 */
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('vi-VN').format(value);
}

/**
 * Backend rates are already percentages.
 */
export function formatPercent(rate: number | null | undefined): string {
  if (rate == null || !Number.isFinite(rate)) return '—';
  if (rate === 0) return '0%';
  return rate.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 4 }) + '%';
}

function readRate(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

/**
 * Safely parse artifactsJson from backend message history or live chat response.
 * Returns undefined if malformed, empty or absent. Never throws.
 */
export function parseArtifactsJson(input: unknown): CopilotArtifact[] | undefined {
  if (!input) return undefined;

  if (Array.isArray(input)) {
    const valid = input.filter(
      (item) => item && typeof item === 'object' && 'type' in item
    ) as CopilotArtifact[];
    return valid.length > 0 ? valid : undefined;
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed || trimmed === 'null' || trimmed === '[]') return undefined;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (item) => item && typeof item === 'object' && 'type' in item
        ) as CopilotArtifact[];
        return valid.length > 0 ? valid : undefined;
      }
    } catch {
      return undefined;
    }
  }

  return undefined;
}

/**
 * Extract and validate RevenueTimeSeriesItem list from artifact data.
 */
export function extractRevenueChartData(data: unknown): RevenueTimeSeriesItem[] | null {
  if (!Array.isArray(data)) return null;
  const items: RevenueTimeSeriesItem[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const period = String(item.period ?? '');
    if (!period) continue;
    const commission = Number(item.commission ?? 0) || 0;
    const flashSaleSubsidy = Number(item.flashSaleSubsidy ?? 0) || 0;
    const platformVoucherSubsidy = Number(item.platformVoucherSubsidy ?? 0) || 0;
    const compensationVoucherAmount = Number(item.compensationVoucherAmount ?? 0) || 0;
    const platformSubsidy =
      item.platformSubsidy !== undefined && item.platformSubsidy !== null
        ? Number(item.platformSubsidy) || 0
        : flashSaleSubsidy + platformVoucherSubsidy;
    const netPlatformRevenue =
      item.netPlatformRevenue !== undefined && item.netPlatformRevenue !== null
        ? Number(item.netPlatformRevenue) || 0
        : commission - platformSubsidy;
    items.push({
      period,
      gmv: Number(item.gmv ?? 0) || 0,
      collectedCash: Number(item.collectedCash ?? 0) || 0,
      refunds: Number(item.refunds ?? 0) || 0,
      commission,
      netVendorPayout: Number(item.netVendorPayout ?? 0) || 0,
      platformSubsidy,
      netPlatformRevenue,
      flashSaleSubsidy,
      platformVoucherSubsidy,
      compensationVoucherAmount,
    });
  }
  return items;
}

/**
 * Map backend vendor issue enums to readable Vietnamese labels.
 * Unknown codes are humanised (HIGH_X -> "High x") instead of leaking raw enums.
 */
const VENDOR_ISSUE_LABELS: Record<string, string> = {
  HIGH_CANCELLATION: 'Tỷ lệ hủy cao',
  LOW_RATING: 'Đánh giá thấp',
  UNDERPERFORMING: 'Hiệu suất thấp',
  OVERLOADED: 'Quá tải',
};

const ASSESSMENT_STATUS_LABELS: Record<string, string> = {
  NEEDS_REVIEW: 'Cần kiểm duyệt',
  NO_RULE_SIGNAL: 'Chưa phát hiện vi phạm',
  CLEAN: 'Ổn định',
  APPROVED: 'Đã duyệt',
};

const RISK_SIGNAL_LABELS: Record<string, string> = {
  THREE_FAILED_PAYMENTS_IN_24H: '≥ 3 lần thanh toán thất bại trong 24 giờ',
  FIVE_ORDERS_IN_1H: '≥ 5 đơn hàng trong 1 giờ',
  THREE_REFUND_REQUESTS_IN_7D: '≥ 3 yêu cầu hoàn tiền trong 7 ngày',
  HIGH_VELOCITY: 'Tần suất giao dịch bất thường',
};

const CONTENT_REASON_LABELS: Record<string, string> = {
  EXTERNAL_CONTACT_DETECTED: 'Phát hiện thông tin liên hệ ngoài nền tảng',
  EXTERNAL_CONTACT_OR_LINK: 'Phát hiện liên hệ hoặc đường link ngoài',
  EXTERNAL_CONTACT_SOLICITATION_SIGNAL: 'Có dấu hiệu mời giao dịch ngoài nền tảng',
  MODEL_SUGGESTS_EXTERNAL_PAYMENT: 'Nghi vấn đề nghị thanh toán ngoài nền tảng',
  MODEL_SUGGESTS_SPAM: 'Nghi vấn nội dung spam',
  MODEL_SUGGESTS_ABUSE: 'Nghi vấn nội dung không phù hợp',
  MODEL_UNAVAILABLE: 'Mô hình AI tạm thời không khả dụng',
};

const EVIDENCE_TYPE_LABELS: Record<string, string> = {
  TEXT_ONLY: 'Văn bản',
  SERVICE_LISTING: 'Bài đăng dịch vụ',
};

function mapEnumLabel(code: string, dict: Record<string, string>): string {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return '';
  if (dict[key]) return dict[key];
  const spaced = key.replace(/_/g, ' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatVendorIssueLabel(code: string): string {
  return mapEnumLabel(code, VENDOR_ISSUE_LABELS);
}

export function formatAssessmentStatusLabel(code: string): string {
  return mapEnumLabel(code, ASSESSMENT_STATUS_LABELS);
}

export function formatRiskSignalLabel(code: string): string {
  return mapEnumLabel(code, RISK_SIGNAL_LABELS);
}

export function formatContentReasonLabel(code: string): string {
  return mapEnumLabel(code, CONTENT_REASON_LABELS);
}

export function formatEvidenceTypeLabel(code: string): string {
  return mapEnumLabel(code, EVIDENCE_TYPE_LABELS);
}

/**
 * Extract and validate VendorDiagnosticItem list from artifact data.
 */
export function extractVendorDiagnosticsData(data: unknown): VendorDiagnosticItem[] | null {
  if (!Array.isArray(data)) return null;
  const items: VendorDiagnosticItem[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    items.push({
      vendorId: String(item.vendorId ?? ''),
      businessName: String(item.businessName || 'Đối tác chưa đặt tên'),
      gmv: Number(item.gmv ?? 0) || 0,
      totalBookings: Number(item.totalBookings ?? 0) || 0,
      cancellationRate: readRate(item.cancellationRate),
      slotOccupancyRate: readRate(item.slotOccupancyRate),
      ratingAvg: Number(item.ratingAvg ?? 0) || 0,
      ratingCount: Number(item.ratingCount ?? 0) || 0,
      severity: String(item.severity || 'HEALTHY').toUpperCase(),
      issueTypes: Array.isArray(item.issueTypes) ? item.issueTypes.map(String) : [],
    });
  }
  return items;
}

/**
 * Extract and validate BookingCancellationBreakdown from artifact data.
 */
export function extractCancellationBreakdownData(data: unknown): BookingCancellationBreakdown | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (
    obj.totalBookings === undefined &&
    obj.totalCancelled === undefined &&
    obj.weatherCancellations === undefined
  ) {
    return null;
  }
  return {
    totalBookings: Number(obj.totalBookings ?? 0) || 0,
    completedBookings: Number(obj.completedBookings ?? 0) || 0,
    totalCancelled: Number(obj.totalCancelled ?? 0) || 0,
    weatherCancellations: Number(obj.weatherCancellations ?? 0) || 0,
    vendorFaultCancellations: Number(obj.vendorFaultCancellations ?? 0) || 0,
    customerCancellations: Number(obj.customerCancellations ?? 0) || 0,
    adminOverrideCancellations: Number(obj.adminOverrideCancellations ?? 0) || 0,
    disputeCancellations: Number(obj.disputeCancellations ?? 0) || 0,
    cancellationsByReason:
      obj.cancellationsByReason && typeof obj.cancellationsByReason === 'object'
        ? (obj.cancellationsByReason as Record<string, number>)
        : undefined,
  };
}

/**
 * Extract PlatformDashboardMetrics from artifact data.
 */
export function extractPlatformMetricsData(data: unknown): PlatformDashboardMetrics | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (obj.totalGmv === undefined && obj.totalBookings === undefined) return null;
  const platformCommission = Number(obj.platformCommission ?? 0) || 0;
  const flashSaleSubsidy = Number(obj.flashSaleSubsidy ?? 0) || 0;
  const platformVoucherSubsidy = Number(obj.platformVoucherSubsidy ?? 0) || 0;
  const compensationVoucherAmount = Number(obj.compensationVoucherAmount ?? 0) || 0;
  const platformSubsidy =
    obj.platformSubsidy !== undefined && obj.platformSubsidy !== null
      ? Number(obj.platformSubsidy) || 0
      : flashSaleSubsidy + platformVoucherSubsidy;
  const netPlatformRevenue =
    obj.netPlatformRevenue !== undefined && obj.netPlatformRevenue !== null
      ? Number(obj.netPlatformRevenue) || 0
      : platformCommission - platformSubsidy;
  return {
    totalGmv: Number(obj.totalGmv ?? 0) || 0,
    netPayout: Number(obj.netPayout ?? 0) || 0,
    platformCommission,
    platformSubsidy,
    netPlatformRevenue,
    flashSaleSubsidy,
    platformVoucherSubsidy,
    compensationVoucherAmount,
    totalBookings: Number(obj.totalBookings ?? 0) || 0,
    activeServices: Number(obj.activeServices ?? 0) || 0,
    activeVendors: Number(obj.activeVendors ?? 0) || 0,
    criticalVendorsCount: Number(obj.criticalVendorsCount ?? 0) || 0,
    operationalAlerts: Array.isArray(obj.operationalAlerts)
      ? obj.operationalAlerts.map(String)
      : [],
  };
}

/**
 * Extract VoucherBudgetSummary from artifact data.
 */
export function extractVoucherBudgetData(data: unknown): VoucherBudgetSummary | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (obj.totalPlatformVouchers === undefined && !Array.isArray(obj.vouchers)) {
    return null;
  }
  const rawList = Array.isArray(obj.vouchers) ? obj.vouchers : [];
  const vouchers: VoucherBudgetItem[] = [];
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const totalBudget =
      r.totalBudget !== undefined && r.totalBudget !== null ? Number(r.totalBudget) : null;
    const spentBudget = Number(r.spentBudget ?? 0) || 0;
    const remainingBudget =
      r.remainingBudget !== undefined && r.remainingBudget !== null
        ? Number(r.remainingBudget)
        : totalBudget != null
          ? Math.max(0, totalBudget - spentBudget)
          : null;
    vouchers.push({
      id: String(r.id ?? r.code ?? ''),
      code: String(r.code ?? ''),
      scope: String(r.scope ?? 'PLATFORM'),
      sponsorType: String(r.sponsorType ?? 'PLATFORM'),
      discountType: String(r.discountType ?? 'FIXED'),
      discountValue: Number(r.discountValue ?? 0) || 0,
      maxUses: r.maxUses !== undefined && r.maxUses !== null ? Number(r.maxUses) : null,
      usedCount: Number(r.usedCount ?? 0) || 0,
      totalBudget: totalBudget != null && Number.isFinite(totalBudget) ? totalBudget : null,
      spentBudget,
      remainingBudget:
        remainingBudget != null && Number.isFinite(remainingBudget) ? remainingBudget : null,
      active: Boolean(r.active),
      budgetExhausted: Boolean(r.budgetExhausted),
      validFrom: r.validFrom ? String(r.validFrom) : null,
      validTo: r.validTo ? String(r.validTo) : null,
    });
  }
  return {
    totalPlatformVouchers: Number(obj.totalPlatformVouchers ?? vouchers.length) || 0,
    activePlatformVouchers: Number(obj.activePlatformVouchers ?? 0) || 0,
    cappedPlatformVouchers: Number(obj.cappedPlatformVouchers ?? 0) || 0,
    exhaustedPlatformVouchers: Number(obj.exhaustedPlatformVouchers ?? 0) || 0,
    totalPlatformSpentBudget: Number(obj.totalPlatformSpentBudget ?? 0) || 0,
    totalPlatformAllocatedBudget: Number(obj.totalPlatformAllocatedBudget ?? 0) || 0,
    cappedPlatformSpentBudget: Number(obj.cappedPlatformSpentBudget ?? 0) || 0,
    remainingAllocatedBudget: Number(obj.remainingAllocatedBudget ?? 0) || 0,
    vouchers,
  };
}

/**
 * Extract QueueOverview from artifact data.
 */
export function extractQueueOverviewData(data: unknown): QueueOverview | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (
    obj.pendingRiskCasesCount === undefined &&
    obj.pendingSupportRequestsCount === undefined &&
    obj.openDisputesCount === undefined
  ) {
    return null;
  }
  return {
    pendingRiskCasesCount: Number(obj.pendingRiskCasesCount ?? 0) || 0,
    pendingSupportRequestsCount: Number(obj.pendingSupportRequestsCount ?? 0) || 0,
    openDisputesCount: Number(obj.openDisputesCount ?? 0) || 0,
  };
}

/**
 * Extract DisputeArbitrationResult from artifact data.
 */
export function extractDisputeBriefData(data: unknown): DisputeArbitrationResult | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (!obj.disputeId) return null;
  return {
    disputeId: String(obj.disputeId),
    subOrderId: obj.subOrderId ? String(obj.subOrderId) : undefined,
    orderId: obj.orderId ? String(obj.orderId) : undefined,
    customerName: obj.customerName ? String(obj.customerName) : undefined,
    vendorBusinessName: obj.vendorBusinessName ? String(obj.vendorBusinessName) : undefined,
    serviceTitle: obj.serviceTitle ? String(obj.serviceTitle) : undefined,
    disputeReason: obj.disputeReason ? String(obj.disputeReason) : undefined,
    timelineSummary: obj.timelineSummary ? String(obj.timelineSummary) : undefined,
    customerClaimSummary: obj.customerClaimSummary ? String(obj.customerClaimSummary) : undefined,
    vendorDefenseSummary: obj.vendorDefenseSummary ? String(obj.vendorDefenseSummary) : undefined,
    objectiveSystemFacts: Array.isArray(obj.objectiveSystemFacts)
      ? obj.objectiveSystemFacts.map(String)
      : [],
    recommendedResolution: obj.recommendedResolution
      ? String(obj.recommendedResolution)
      : undefined,
    recommendedRefundPercent:
      obj.recommendedRefundPercent !== undefined && obj.recommendedRefundPercent !== null
        ? Number(obj.recommendedRefundPercent)
        : null,
    recommendationReason: obj.recommendationReason
      ? String(obj.recommendationReason)
      : undefined,
    draftAdminNote: obj.draftAdminNote ? String(obj.draftAdminNote) : undefined,
  };
}

export interface OrderRiskAssessmentViewData {
  orderId: string;
  caseId: string | null;
  status: string;
  ruleVersion: string;
  riskSignals: string[];
  limitations: string[];
  fraudConfirmed: boolean;
  newCaseCreated: boolean;
  observed: Record<string, unknown> | null;
  quyetDecision: Record<string, unknown> | null;
}

export function extractOrderRiskAssessmentData(data: unknown): OrderRiskAssessmentViewData | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (!obj.orderId && !obj.caseId && !obj.riskSignals && !obj.observed) return null;
  return {
    orderId: obj.orderId ? String(obj.orderId) : '—',
    caseId: obj.caseId ? String(obj.caseId) : null,
    status: obj.status ? String(obj.status) : 'NEEDS_REVIEW',
    ruleVersion: obj.ruleVersion ? String(obj.ruleVersion) : '',
    riskSignals: Array.isArray(obj.riskSignals) ? obj.riskSignals.map(String) : [],
    limitations: [obj.limitations].flat().filter((v): v is string => typeof v === 'string' && !!v.trim()),
    fraudConfirmed: Boolean(obj.fraudConfirmed),
    newCaseCreated: Boolean(obj.newCaseCreated),
    observed: obj.observed && typeof obj.observed === 'object' ? (obj.observed as Record<string, unknown>) : null,
    quyetDecision:
      obj.quyetDecision && typeof obj.quyetDecision === 'object'
        ? (obj.quyetDecision as Record<string, unknown>)
        : null,
  };
}

export interface ContentAssessmentViewData {
  status: string;
  reasonCodes: string[];
  contactMatches: string[];
  publicationAuthorized: boolean;
  evidenceType: string;
  negatedWarningOnly: boolean;
  persisted: boolean;
  serviceId: string | null;
  caseId: string | null;
  suggestedCategory: string | null;
  assessedTextPreview: string | null;
}

export function extractContentAssessmentData(data: unknown): ContentAssessmentViewData | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (!obj.status && !obj.reasonCodes && !obj.evidenceType) return null;
  return {
    status: obj.status ? String(obj.status) : 'NEEDS_REVIEW',
    reasonCodes: Array.isArray(obj.reasonCodes) ? obj.reasonCodes.map(String) : [],
    contactMatches: Array.isArray(obj.contactMatches) ? obj.contactMatches.map(String) : [],
    publicationAuthorized: Boolean(obj.publicationAuthorized),
    evidenceType: obj.evidenceType ? String(obj.evidenceType) : 'TEXT_ONLY',
    negatedWarningOnly: Boolean(obj.negatedWarningOnly),
    persisted: Boolean(obj.persisted),
    serviceId: obj.serviceId ? String(obj.serviceId) : null,
    caseId: obj.caseId ? String(obj.caseId) : null,
    suggestedCategory: obj.suggestedCategory ? String(obj.suggestedCategory) : null,
    assessedTextPreview: obj.assessedTextPreview ? String(obj.assessedTextPreview) : null,
  };
}
