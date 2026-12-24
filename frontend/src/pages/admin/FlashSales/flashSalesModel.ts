import type {
  AdminFlashSaleDetail,
  CreateFlashSalePolicyPayload,
  FlashSaleEligibleOption,
  FlashSalePreviewResponse,
  FlashSaleRecord,
  FlashSaleStatus,
  FlashSaleTermsPayload,
} from '../../../types/adminFlashSale';
import {
  formatDisplayCode,
  matchesDisplayCodeOrId,
  resolveEntityDisplayCode,
} from '../../../utils/displayCode';
import { normalizePrefixedDisplayCode } from '../../../components/admin/adminDisplayCopy';

export type FlashSaleStatusFilter = 'all' | FlashSaleStatus;

export type CampaignTimeWindowStatus = 'UPCOMING' | 'LIVE' | 'ENDED' | null;

export interface FlashSaleFormState {
  serviceId: string;
  optionId: string;
  unitSubsidy: string;
  startsAtLocal: string;
  endsAtLocal: string;
  quota: string;
  budget: string;
}

export interface PolicyFormState {
  vendorId: string;
  ratePercent: string;
  maxRatioPercent: string;
  unitCost: string;
  minimumMargin: string;
  provenance: string;
}

export interface GlobalSubsidyPolicyFormState {
  maxRatioPercent: string;
  unitCost: string;
  minimumMargin: string;
}

export interface EligibleServiceGroup {
  serviceId: string;
  serviceName: string;
  serviceCode: string;
  vendorId: string;
  vendorName: string;
  options: FlashSaleEligibleOption[];
}

export interface FlashSaleDisplayItem {
  detail: AdminFlashSaleDetail;
  serviceName: string;
  campaignCode: string;
  serviceCode: string;
  optionCode: string;
  optionType: string | null;
  optionName: string | null;
  pricingUnit: string;
  vendorId?: string;
  vendorName?: string;
  image?: string | null;
  referencePrice: number | null;
}

export const FLASH_SALE_STATUS_META: Record<
  FlashSaleStatus,
  { label: string; tone: 'teal' | 'amber' | 'rose' | 'neutral' }
> = {
  DRAFT: { label: 'Bản nháp', tone: 'amber' },
  ENABLED: { label: 'Đang kích hoạt', tone: 'teal' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

/**
 * Chuẩn hóa nhãn loại gói theo đúng taxonomy nghiệp vụ (`SHARED` / `PRIVATE`).
 * Không suy luận từ `pricingUnit`.
 */
export function getOptionTypeLabel(optionType?: string | null): string | null {
  switch ((optionType || '').trim().toUpperCase()) {
    case 'SHARED':
      return 'Gói ghép (SHARED)';
    case 'PRIVATE':
      return 'Gói riêng (PRIVATE)';
    default:
      return null;
  }
}

export function getPricingUnitText(pricingUnit?: string | null): string {
  switch ((pricingUnit || '').trim().toUpperCase()) {
    case 'PER_PERSON':
      return 'Giá theo khách';
    case 'PER_PACKAGE':
      return 'Giá theo gói';
    default:
      return pricingUnit || 'Chưa rõ đơn vị';
  }
}

export function getPricingUnitSuffix(pricingUnit?: string | null): string {
  switch ((pricingUnit || '').trim().toUpperCase()) {
    case 'PER_PERSON':
      return 'đ/khách';
    case 'PER_PACKAGE':
      return 'đ/gói';
    default:
      return 'đ';
  }
}

export function formatVnd(amount?: number | null): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`;
}

export function formatPriceWithUnit(amount?: number | null, pricingUnit?: string | null): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  return `${Math.round(amount).toLocaleString('vi-VN')} ${getPricingUnitSuffix(pricingUnit)}`;
}

/**
 * Định dạng mã rút gọn nhất quán theo quy chuẩn `displayCode.ts`.
 * Ghi chú: Khi Backend chưa trả mã DB chính thức cho Flash Sale (`FS`) và gói dịch vụ (`OPT`),
 * FE tạo mã hiển thị rút gọn theo UUID hiện hành mà không tự bịa hậu tố hay ghi đè UUID gốc.
 */
export function getCampaignDisplayCode(flashSale: Pick<FlashSaleRecord, 'id' | 'flashSaleCode'>): string {
  return normalizePrefixedDisplayCode(resolveEntityDisplayCode(flashSale.flashSaleCode, flashSale.id, 'FS'));
}

export function getServiceDisplayCode(serviceId: string, serviceCode?: string | null): string {
  return normalizePrefixedDisplayCode(resolveEntityDisplayCode(serviceCode, serviceId, 'SRV'));
}

export function getOptionDisplayCode(optionId: string, optionCode?: string | null): string {
  return normalizePrefixedDisplayCode(resolveEntityDisplayCode(optionCode, optionId, 'OPT'));
}

/**
 * Nhãn hiển thị tạm thời theo đơn vị tính khi API chưa trả `optionName` / `optionType`.
 * Lưu ý: KHÔNG suy luận `optionType` (`SHARED`/`PRIVATE`) từ `pricingUnit`.
 */
export function getPricingUnitPackageLabel(pricingUnit?: string | null): string | null {
  switch ((pricingUnit || '').trim().toUpperCase()) {
    case 'PER_PERSON':
      return 'Gói theo khách';
    case 'PER_PACKAGE':
      return 'Gói trọn bộ';
    default:
      return null;
  }
}

export function formatPackageLabel(input: {
  optionType?: string | null;
  optionName?: string | null;
  pricingUnit?: string | null;
}): string {
  const typeLabel = getOptionTypeLabel(input.optionType);
  const name = input.optionName?.trim();
  const unitLabel = getPricingUnitPackageLabel(input.pricingUnit);
  if (name && typeLabel) return `${name} · ${typeLabel}`;
  if (typeLabel) return typeLabel;
  if (name && unitLabel) return `${name} · ${unitLabel}`;
  if (name) return name;
  if (unitLabel) return unitLabel;
  return 'Gói dịch vụ';
}

export function formatVnDateTime(value?: string | null): string {
  if (!value) return 'Chưa thiết lập';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Chuyển ISO UTC sang YYYY-MM-DDTHH:mm theo múi giờ Việt Nam (+07:00). */
export function isoToVnDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const vnMillis = d.getTime() + 7 * 60 * 60 * 1000;
  return new Date(vnMillis).toISOString().slice(0, 16);
}

/** Chuyển input YYYY-MM-DDTHH:mm (giờ Việt Nam) sang ISO-8601 +07:00 cho Backend. */
export function vnDateTimeLocalToIso(localValue: string): string {
  const trimmed = localValue.trim();
  if (!trimmed) return '';
  const normalized = trimmed.length === 16 ? `${trimmed}:00+07:00` : `${trimmed}+07:00`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return '';
  return normalized;
}

/** Khởi tạo form tạo mới trung thực, không tự điền giá trị tiền/tỷ lệ giả. */
export function buildDefaultFlashSaleForm(defaultOption?: FlashSaleEligibleOption): FlashSaleFormState {
  const now = Date.now();
  const startIso = new Date(now + 60 * 60 * 1000).toISOString();
  const endIso = new Date(now + 72 * 60 * 60 * 1000).toISOString();
  return {
    serviceId: defaultOption?.serviceId ?? '',
    optionId: defaultOption?.optionId ?? '',
    unitSubsidy: '',
    startsAtLocal: isoToVnDateTimeLocal(startIso),
    endsAtLocal: isoToVnDateTimeLocal(endIso),
    quota: '',
    budget: '',
  };
}

export function buildFormFromDetail(detail: AdminFlashSaleDetail): FlashSaleFormState {
  const fs = detail.flashSale;
  return {
    serviceId: fs.serviceId,
    optionId: fs.optionId,
    unitSubsidy: String(fs.unitSubsidy),
    startsAtLocal: isoToVnDateTimeLocal(fs.startsAt),
    endsAtLocal: isoToVnDateTimeLocal(fs.endsAt),
    quota: String(fs.quota),
    budget: String(fs.budget),
  };
}

export function buildEmptyPolicyForm(vendorId: string, platformRatePercent: string | null = null): PolicyFormState {
  return {
    vendorId,
    ratePercent: platformRatePercent ?? '',
    maxRatioPercent: '',
    unitCost: '',
    minimumMargin: '',
    provenance: '',
  };
}

export function buildEmptyGlobalPolicyForm(): GlobalSubsidyPolicyFormState {
  return {
    maxRatioPercent: '',
    unitCost: '',
    minimumMargin: '',
  };
}

export function parseGlobalRatioPercent(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';
  const num = Number(raw.trim());
  if (!Number.isFinite(num) || num < 0 || num > 100) return '';
  if (num <= 1) {
    return String(Number((num * 100).toFixed(4)));
  }
  return String(Number(num.toFixed(4)));
}

export function toGlobalRatioPayload(percentRaw: string): string {
  const num = Number(percentRaw.trim());
  return (num / 100).toFixed(4);
}

export function groupEligibleOptionsByService(
  options: FlashSaleEligibleOption[],
  vendorMap: Map<string, string>
): EligibleServiceGroup[] {
  const grouped = new Map<string, EligibleServiceGroup>();
  for (const opt of options) {
    const existing = grouped.get(opt.serviceId);
    if (existing) {
      existing.options.push(opt);
      continue;
    }
    const vendorName =
      vendorMap.get(opt.vendorId) || `Đối tác #${formatDisplayCode(opt.vendorId, 'VEN')}`;
    grouped.set(opt.serviceId, {
      serviceId: opt.serviceId,
      serviceName: opt.name,
      serviceCode: getServiceDisplayCode(opt.serviceId, opt.serviceCode),
      vendorId: opt.vendorId,
      vendorName,
      options: [opt],
    });
  }
  return Array.from(grouped.values()).sort((a, b) => a.serviceName.localeCompare(b.serviceName, 'vi'));
}

export function getPreviewFingerprint(
  serviceId: string,
  optionId: string,
  unitSubsidyRaw: string
): string | null {
  const subsidy = Number(unitSubsidyRaw);
  if (!serviceId || !optionId || !unitSubsidyRaw.trim() || !Number.isFinite(subsidy) || subsidy <= 0) {
    return null;
  }
  return `${serviceId}::${optionId}::${subsidy}`;
}

export function validateFlashSaleForm(
  form: FlashSaleFormState,
  nowMs: number = Date.now()
): { valid: boolean; error: string | null; payload?: FlashSaleTermsPayload } {
  if (!form.serviceId || !form.optionId) {
    return { valid: false, error: 'Vui lòng chọn dịch vụ và gói áp dụng.' };
  }

  const unitSubsidy = Number(form.unitSubsidy);
  if (!form.unitSubsidy.trim() || !Number.isFinite(unitSubsidy) || unitSubsidy <= 0) {
    return { valid: false, error: 'Vui lòng nhập mức trợ giá lớn hơn 0.' };
  }
  if (Math.round(unitSubsidy * 100) !== unitSubsidy * 100) {
    return { valid: false, error: 'Mức trợ giá chỉ được phép tối đa 2 chữ số thập phân.' };
  }

  const quota = Number(form.quota);
  if (!form.quota.trim() || !Number.isInteger(quota) || quota <= 0) {
    return { valid: false, error: 'Hạn mức số lượng phải là số nguyên dương lớn hơn 0.' };
  }

  const budget = Number(form.budget);
  if (!form.budget.trim() || !Number.isFinite(budget) || budget <= 0) {
    return { valid: false, error: 'Vui lòng nhập tổng ngân sách lớn hơn 0.' };
  }
  if (Math.round(budget * 100) !== budget * 100) {
    return { valid: false, error: 'Ngân sách chỉ được phép tối đa 2 chữ số thập phân.' };
  }

  const startsAt = vnDateTimeLocalToIso(form.startsAtLocal);
  const endsAt = vnDateTimeLocalToIso(form.endsAtLocal);
  if (!startsAt || !endsAt) {
    return { valid: false, error: 'Vui lòng nhập đầy đủ thời gian bắt đầu và kết thúc hợp lệ.' };
  }

  const startMs = new Date(startsAt).getTime();
  const endMs = new Date(endsAt).getTime();
  if (!(startMs < endMs)) {
    return { valid: false, error: 'Thời gian bắt đầu phải nhỏ hơn thời gian kết thúc.' };
  }
  if (!(endMs > nowMs)) {
    return {
      valid: false,
      error: 'Thời gian kết thúc đang ở quá khứ. Vui lòng gia hạn thời gian kết thúc sang tương lai trước khi lưu bản nháp.',
    };
  }

  return {
    valid: true,
    error: null,
    payload: {
      serviceId: form.serviceId,
      optionId: form.optionId,
      unitSubsidy,
      startsAt,
      endsAt,
      quota,
      budget,
    },
  };
}

/**
 * Xác định xem form tạo/chỉnh sửa bản nháp (`DRAFT`) có được phép gửi Backend (`create` / `update`) hay không.
 * Theo FlashSaleService.java:
 * - `create` / `update` chỉ kiểm tra `validate(Terms)` + `eligibleOption(serviceId, optionId)`, KHÔNG gọi `resolvePolicy`.
 * - Nếu preview chưa chạy xong (`loading` hoặc stale): chờ request mới nhất hoàn tất để tránh dùng nhầm kết quả cũ.
 * - Nếu preview thất bại với `COMMISSION_POLICY_MISSING`: vẫn cho phép lưu bản nháp (chưa kích hoạt).
 * - Nếu preview thất bại với `SUBSIDY_EXCEEDS_POLICY`, `INVALID_FLASH_SALE_PRICE`, hoặc `FLASH_SALE_INELIGIBLE_OPTION`: chặn submit để tránh cấu hình sai quy tắc.
 */
export function evaluateDraftSubmissionGate(params: {
  form: FlashSaleFormState;
  previewLoading: boolean;
  desiredFingerprint: string | null;
  settledFingerprint: string | null;
  previewResponse: FlashSalePreviewResponse | null;
  previewErrorCode?: string | null;
  nowMs?: number;
}): { canSubmit: boolean; reason: string | null; requiresPolicyToActivate: boolean } {
  const formCheck = validateFlashSaleForm(params.form, params.nowMs);
  if (!formCheck.valid) {
    return { canSubmit: false, reason: formCheck.error, requiresPolicyToActivate: false };
  }

  if (
    params.previewLoading ||
    !params.desiredFingerprint ||
    params.settledFingerprint !== params.desiredFingerprint
  ) {
    return {
      canSubmit: false,
      reason: 'Đang đồng bộ kiểm tra cấu hình từ máy chủ...',
      requiresPolicyToActivate: false,
    };
  }

  if (params.previewResponse) {
    return { canSubmit: true, reason: null, requiresPolicyToActivate: false };
  }

  const errCode = (params.previewErrorCode || '').trim();
  if (errCode === 'COMMISSION_POLICY_MISSING') {
    return {
      canSubmit: true,
      reason: 'Chưa thiết lập chính sách trợ giá — vẫn có thể lưu Bản nháp, nhưng chưa thể kích hoạt.',
      requiresPolicyToActivate: true,
    };
  }

  if (
    errCode === 'SUBSIDY_EXCEEDS_POLICY' ||
    errCode === 'INVALID_FLASH_SALE_PRICE' ||
    errCode === 'FLASH_SALE_INELIGIBLE_OPTION'
  ) {
    return {
      canSubmit: false,
      reason: 'Mức trợ giá hoặc gói dịch vụ hiện chưa đáp ứng quy tắc chính sách trên máy chủ.',
      requiresPolicyToActivate: false,
    };
  }

  // Các lỗi tạm thời khác của preview (mạng/timeout): vẫn cho phép lưu bản nháp hoặc thử lại kiểm tra,
  // Backend `create`/`update` sẽ tự kiểm tra điều kiện Terms & Option ở server.
  return {
    canSubmit: true,
    reason: 'Không kiểm tra được xem trước tài chính; hệ thống vẫn áp dụng kiểm tra điều kiện bản nháp trên máy chủ.',
    requiresPolicyToActivate: false,
  };
}

export function validatePolicyForm(
  form: PolicyFormState
): { valid: boolean; error: string | null; payload?: CreateFlashSalePolicyPayload } {
  if (!form.vendorId.trim()) {
    return { valid: false, error: 'Vui lòng chọn đối tác áp dụng chính sách.' };
  }
  if (
    !form.ratePercent.trim() ||
    !form.maxRatioPercent.trim() ||
    !form.unitCost.trim() ||
    !form.minimumMargin.trim()
  ) {
    return { valid: false, error: 'Vui lòng nhập đầy đủ các thông số chính sách bắt buộc.' };
  }

  const ratePercent = Number(form.ratePercent);
  const maxRatioPercent = Number(form.maxRatioPercent);
  const unitCost = Number(form.unitCost);
  const minimumMargin = Number(form.minimumMargin);
  const provenance = form.provenance.trim();

  if (!Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
    return { valid: false, error: 'Tỷ lệ hoa hồng (%) phải nằm trong khoảng 0 đến 100.' };
  }
  if (!Number.isFinite(maxRatioPercent) || maxRatioPercent < 0 || maxRatioPercent > 100) {
    return { valid: false, error: 'Trần trợ giá tối đa (% hoa hồng) phải nằm trong khoảng 0 đến 100.' };
  }
  if (!Number.isFinite(unitCost) || unitCost < 0) {
    return { valid: false, error: 'Chi phí đơn vị ước tính phải lớn hơn hoặc bằng 0.' };
  }
  if (!Number.isFinite(minimumMargin) || minimumMargin < 0) {
    return { valid: false, error: 'Biên giữ lại tối thiểu phải lớn hơn hoặc bằng 0.' };
  }
  if (!provenance || provenance.length > 200) {
    return { valid: false, error: 'Vui lòng nhập căn cứ / ghi chú phê duyệt (tối đa 200 ký tự).' };
  }

  return {
    valid: true,
    error: null,
    payload: {
      vendorId: form.vendorId.trim(),
      rate: Number((ratePercent / 100).toFixed(6)),
      maximumRatio: Number((maxRatioPercent / 100).toFixed(6)),
      unitCost,
      minimumMargin,
      provenance,
    },
  };
}

export function validateGlobalSubsidyPolicyForm(form: GlobalSubsidyPolicyFormState): {
  valid: boolean;
  error: string | null;
  payload?: { maxSubsidyRatio: string; unitCost: string; minimumMargin: string };
} {
  const ratioTrimmed = form.maxRatioPercent.trim();
  const unitCostTrimmed = form.unitCost.trim();
  const minMarginTrimmed = form.minimumMargin.trim();

  if (!ratioTrimmed || !unitCostTrimmed || !minMarginTrimmed) {
    return { valid: false, error: 'Vui lòng nhập đầy đủ các thông số cấu hình toàn sàn bắt buộc.' };
  }

  const maxRatioPercent = Number(ratioTrimmed);
  if (!Number.isFinite(maxRatioPercent) || maxRatioPercent < 0 || maxRatioPercent > 100) {
    return { valid: false, error: 'Trần trợ giá tối đa toàn sàn (% hoa hồng) phải nằm trong khoảng 0 đến 100.' };
  }

  const unitCost = Number(unitCostTrimmed);
  if (!Number.isFinite(unitCost) || unitCost < 0 || !/^\d+(\.\d{1,2})?$/.test(unitCostTrimmed)) {
    return { valid: false, error: 'Chi phí đơn vị ước tính phải lớn hơn hoặc bằng 0 (tối đa 2 chữ số thập phân).' };
  }

  const minimumMargin = Number(minMarginTrimmed);
  if (!Number.isFinite(minimumMargin) || minimumMargin < 0 || !/^\d+(\.\d{1,2})?$/.test(minMarginTrimmed)) {
    return { valid: false, error: 'Biên giữ lại tối thiểu phải lớn hơn hoặc bằng 0 (tối đa 2 chữ số thập phân).' };
  }

  return {
    valid: true,
    error: null,
    payload: {
      maxSubsidyRatio: toGlobalRatioPayload(ratioTrimmed),
      unitCost: String(unitCost),
      minimumMargin: String(minimumMargin),
    },
  };
}

export function getLifecycleCapabilities(status: FlashSaleStatus) {
  return {
    canEdit: status === 'DRAFT',
    canDelete: status === 'DRAFT',
    canActivate: status === 'DRAFT',
    canCancel: status === 'DRAFT' || status === 'ENABLED',
  };
}

export function getEnabledTimeWindowStatus(
  detail: AdminFlashSaleDetail,
  nowMs: number = Date.now()
): CampaignTimeWindowStatus {
  if (detail.flashSale.status !== 'ENABLED') return null;
  const startMs = new Date(detail.flashSale.startsAt).getTime();
  const endMs = new Date(detail.flashSale.endsAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  if (nowMs < startMs) return 'UPCOMING';
  if (nowMs >= endMs) return 'ENDED';
  return 'LIVE';
}

export function getTimeWindowMeta(windowStatus: CampaignTimeWindowStatus): {
  label: string;
  tone: 'teal' | 'amber' | 'neutral';
} | null {
  switch (windowStatus) {
    case 'LIVE':
      return { label: 'Đang diễn ra', tone: 'teal' };
    case 'UPCOMING':
      return { label: 'Sắp diễn ra', tone: 'amber' };
    case 'ENDED':
      return { label: 'Đã hết hạn', tone: 'neutral' };
    default:
      return null;
  }
}

/** Chỉ đếm chiến dịch chưa hủy thực sự bị thiếu chính sách trợ giá (không gộp CANCELLED hay lỗi khác). */
export function countActionableMissingPolicyCampaigns(details: AdminFlashSaleDetail[]): number {
  return details.filter(
    d => d.flashSale.status !== 'CANCELLED' && d.policyIssue === 'COMMISSION_POLICY_MISSING'
  ).length;
}

export function getFinancialUnavailableReason(policyIssue?: string | null): string {
  switch ((policyIssue || '').trim()) {
    case 'COMMISSION_POLICY_MISSING':
      return 'Chưa tính được giá Flash Sale và hoa hồng do chưa thiết lập chính sách trợ giá.';
    case 'SUBSIDY_EXCEEDS_POLICY':
      return 'Mức trợ giá vượt trần cho phép nên chưa thể tính phân bổ tài chính.';
    case 'FLASH_SALE_INELIGIBLE_OPTION':
      return 'Gói dịch vụ không còn đủ điều kiện áp dụng Flash Sale.';
    case 'INVALID_FLASH_SALE_PRICE':
      return 'Giá niêm yết hoặc mức trợ giá không hợp lệ.';
    default:
      return 'Chưa có dữ liệu tính toán từ máy chủ.';
  }
}

export function filterFlashSaleItems(
  items: FlashSaleDisplayItem[],
  query: string,
  statusFilter: FlashSaleStatusFilter
): FlashSaleDisplayItem[] {
  const search = query.trim().toLocaleLowerCase('vi');
  return items.filter(item => {
    const fs = item.detail.flashSale;
    const matchesStatus = statusFilter === 'all' || fs.status === statusFilter;
    const matchesQuery =
      !search ||
      item.serviceName.toLocaleLowerCase('vi').includes(search) ||
      (item.vendorName && item.vendorName.toLocaleLowerCase('vi').includes(search)) ||
      (item.optionName && item.optionName.toLocaleLowerCase('vi').includes(search)) ||
      matchesDisplayCodeOrId(search, fs.id, 'FS', fs.flashSaleCode) ||
      matchesDisplayCodeOrId(search, fs.serviceId, 'SRV', fs.serviceCode) ||
      matchesDisplayCodeOrId(search, fs.optionId, 'OPT', fs.optionCode) ||
      fs.id.toLocaleLowerCase('vi').includes(search) ||
      fs.serviceId.toLocaleLowerCase('vi').includes(search) ||
      fs.optionId.toLocaleLowerCase('vi').includes(search);

    return matchesStatus && matchesQuery;
  });
}

export function getSafeRemainingQuota(detail: AdminFlashSaleDetail): number {
  const quota = Number(detail.flashSale.quota) || 0;
  const used = Number(detail.usage?.quantity ?? 0) || 0;
  return Math.max(0, quota - used);
}

export function getSafeRemainingBudget(detail: AdminFlashSaleDetail): number {
  const budget = Number(detail.flashSale.budget) || 0;
  const used = Number(detail.usage?.budget ?? 0) || 0;
  return Math.max(0, budget - used);
}
