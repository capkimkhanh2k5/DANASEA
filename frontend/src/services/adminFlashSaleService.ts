import { isAxiosError } from 'axios';
import { apiClient } from './apiClient';
import type {
  AdminFlashSaleCampaignDetail,
  AdminFlashSaleDetail,
  CreateFlashSaleCampaignPayload,
  CreateFlashSalePolicyPayload,
  FlashSaleEligibleOption,
  FlashSalePolicy,
  FlashSalePreviewPayload,
  FlashSalePreviewResponse,
  FlashSaleTermsPayload,
} from '../types/adminFlashSale';

const FLASH_SALE_ERROR_MESSAGES: Record<string, string> = {
  COMMISSION_POLICY_MISSING: 'Chưa thiết lập đầy đủ chính sách trợ giá.',
  SUBSIDY_EXCEEDS_POLICY:
    'Mức trợ giá mỗi đơn vị vượt giới hạn tối đa cho phép theo chính sách.',
  FLASH_SALE_TERMS_IMMUTABLE:
    'Chỉ chiến dịch ở trạng thái Bản nháp mới được chỉnh sửa, kích hoạt hoặc xóa.',
  FLASH_SALE_EXPIRED:
    'Thời điểm kết thúc chiến dịch đã qua hiện tại. Vui lòng cập nhật thời gian kết thúc trước khi kích hoạt.',
  BUDGET_BELOW_ONE_UNIT:
    'Ngân sách chiến dịch phải lớn hơn hoặc bằng mức trợ giá cho tối thiểu 1 đơn vị.',
  FLASH_SALE_INELIGIBLE_OPTION:
    'Dịch vụ hoặc gói áp dụng hiện chưa đủ điều kiện tham gia Flash Sale.',
  INVALID_FLASH_SALE_TERMS:
    'Thông số chiến dịch chưa hợp lệ. Kiểm tra thời gian, hạn mức, trợ giá và ngân sách.',
  INVALID_FLASH_SALE_PRICE:
    'Giá niêm yết không hợp lệ hoặc mức trợ giá không nhỏ hơn giá gốc.',
  INVALID_COMMISSION_POLICY:
    'Thông số chính sách trợ giá chưa hợp lệ (tỷ lệ 0–100%, chi phí/biên >= 0, ghi chú tối đa 200 ký tự).',
  INVALID_MONEY_PRECISION:
    'Số tiền trợ giá hoặc ngân sách chỉ chấp nhận tối đa 2 chữ số thập phân.',
  FLASH_SALE_CONFLICT:
    'Chiến dịch bị trùng hoặc xung đột với cấu hình hiện có trên hệ thống.',
  IDEMPOTENCY_KEY_REUSED:
    'Yêu cầu trùng khóa xử lý với dữ liệu khác trước đó. Vui lòng tải lại dữ liệu.',
  FLASH_SALE_NOT_FOUND: 'Chiến dịch Flash Sale không tồn tại hoặc đã bị xóa.',
  FLASH_SALE_CAMPAIGN_NOT_FOUND: 'Đợt chiến dịch Flash Sale không tồn tại hoặc đã bị xóa.',
  INVALID_CAMPAIGN_NAME: 'Tên đợt chiến dịch không được để trống và tối đa 160 ký tự.',
  INVALID_CAMPAIGN_SCOPE: 'Phạm vi áp dụng của đợt chiến dịch không hợp lệ.',
  CAMPAIGN_ITEM_SCOPE_MISMATCH: 'Có gói dịch vụ đã nằm ngoài danh mục hoặc đối tác được chọn cho chiến dịch.',
  EMPTY_CAMPAIGN_ITEMS: 'Đợt chiến dịch phải có ít nhất một gói dịch vụ áp dụng.',
  DUPLICATE_CAMPAIGN_OPTION: 'Có gói dịch vụ bị trùng lặp trong cùng một đợt chiến dịch.',
  SERVICE_OPTION_NOT_FOUND: 'Không tìm thấy dịch vụ hoặc gói áp dụng tương ứng.',
  INVALID_PAGE: 'Tham số phân trang gửi lên máy chủ không hợp lệ.',
};

export function translateFlashSaleIssueCode(code?: string | null): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (!trimmed) return null;
  return FLASH_SALE_ERROR_MESSAGES[trimmed] ?? 'Cần kiểm tra lại chính sách trợ giá hoặc điều kiện áp dụng.';
}

export function getAdminFlashSaleError(
  error: unknown,
  fallback = 'Không thể xử lý yêu cầu Flash Sale.',
  mutation = false
): { message: string; code?: string; outcomeUnknown: boolean } {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  const outcomeUnknown = Boolean(mutation && (status === undefined || status >= 500 || status === 408));

  if (outcomeUnknown) {
    return {
      outcomeUnknown: true,
      message:
        'Chưa xác nhận được kết quả xử lý do mất kết nối hoặc quá thời gian chờ. Vui lòng làm mới danh sách trước khi thử lại.',
    };
  }

  if (status === 401) {
    return { outcomeUnknown: false, message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' };
  }
  if (status === 403) {
    return { outcomeUnknown: false, message: 'Bạn không có quyền quản lý Flash Sale.' };
  }

  const data = isAxiosError<{ code?: string; message?: string }>(error) ? error.response?.data : undefined;
  const code = typeof data?.code === 'string' ? data.code.trim() : undefined;
  if (code && FLASH_SALE_ERROR_MESSAGES[code]) {
    return { outcomeUnknown: false, code, message: FLASH_SALE_ERROR_MESSAGES[code] };
  }

  if (status === 404) {
    return { outcomeUnknown: false, code, message: 'Chiến dịch Flash Sale hoặc gói áp dụng không tồn tại.' };
  }
  if (status === 409) {
    return {
      outcomeUnknown: false,
      code,
      message: FLASH_SALE_ERROR_MESSAGES.FLASH_SALE_CONFLICT,
    };
  }
  if (status === 400 || status === 422) {
    return {
      outcomeUnknown: false,
      code,
      message:
        typeof data?.message === 'string' && data.message.trim() && data.message.trim() !== code
          ? data.message
          : fallback,
    };
  }
  if (status === undefined) {
    return {
      outcomeUnknown: false,
      message: isAxiosError(error)
        ? 'Không thể kết nối máy chủ. Hãy kiểm tra kết nối mạng và thử lại.'
        : fallback,
    };
  }
  return {
    outcomeUnknown: false,
    code,
    message:
      typeof data?.message === 'string' && data.message.trim() && data.message.trim() !== code
        ? data.message
        : fallback,
  };
}

const MAX_CATALOG_PAGES = 5;
const CATALOG_PAGE_SIZE = 100;

export const adminFlashSaleService = {
  async listFlashSales(page = 0, size = 20, signal?: AbortSignal): Promise<AdminFlashSaleDetail[]> {
    const { data } = await apiClient.get<AdminFlashSaleDetail[]>('/admin/flash-sales', {
      params: { page, size },
      signal,
    });
    return Array.isArray(data) ? data : [];
  },

  async listAllFlashSales(signal?: AbortSignal): Promise<{ items: AdminFlashSaleDetail[]; isTruncated: boolean }> {
    const items: AdminFlashSaleDetail[] = [];
    for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
      const batch = await adminFlashSaleService.listFlashSales(page, CATALOG_PAGE_SIZE, signal);
      items.push(...batch);
      if (batch.length < CATALOG_PAGE_SIZE) {
        return { items, isTruncated: false };
      }
    }
    return { items, isTruncated: true };
  },

  async getFlashSaleDetail(id: string, signal?: AbortSignal): Promise<AdminFlashSaleDetail> {
    const { data } = await apiClient.get<AdminFlashSaleDetail>(
      `/admin/flash-sales/${encodeURIComponent(id)}`,
      { signal }
    );
    return data;
  },

  async listEligibleServices(page = 0, size = 100, signal?: AbortSignal): Promise<FlashSaleEligibleOption[]> {
    const { data } = await apiClient.get<FlashSaleEligibleOption[]>('/admin/flash-sales/eligible-services', {
      params: { page, size },
      signal,
    });
    return Array.isArray(data) ? data : [];
  },

  async listAllEligibleServices(signal?: AbortSignal): Promise<FlashSaleEligibleOption[]> {
    const items: FlashSaleEligibleOption[] = [];
    for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
      const batch = await adminFlashSaleService.listEligibleServices(page, CATALOG_PAGE_SIZE, signal);
      items.push(...batch);
      if (batch.length < CATALOG_PAGE_SIZE) break;
    }
    return items;
  },

  async previewFlashSale(
    payload: FlashSalePreviewPayload,
    signal?: AbortSignal
  ): Promise<FlashSalePreviewResponse> {
    const { data } = await apiClient.post<FlashSalePreviewResponse>('/admin/flash-sales/preview', payload, {
      signal,
    });
    return data;
  },

  async createFlashSale(payload: FlashSaleTermsPayload): Promise<AdminFlashSaleDetail> {
    const { data } = await apiClient.post<AdminFlashSaleDetail>('/admin/flash-sales', payload);
    return data;
  },

  async updateFlashSale(id: string, payload: FlashSaleTermsPayload): Promise<AdminFlashSaleDetail> {
    const { data } = await apiClient.patch<AdminFlashSaleDetail>(
      `/admin/flash-sales/${encodeURIComponent(id)}`,
      payload
    );
    return data;
  },

  async deleteFlashSale(id: string): Promise<void> {
    await apiClient.delete(`/admin/flash-sales/${encodeURIComponent(id)}`);
  },

  async activateFlashSale(id: string): Promise<AdminFlashSaleDetail> {
    const { data } = await apiClient.post<AdminFlashSaleDetail>(
      `/admin/flash-sales/${encodeURIComponent(id)}/activate`
    );
    return data;
  },

  async cancelFlashSale(id: string): Promise<AdminFlashSaleDetail> {
    const { data } = await apiClient.post<AdminFlashSaleDetail>(
      `/admin/flash-sales/${encodeURIComponent(id)}/cancel`
    );
    return data;
  },

  async listCommissionPolicies(vendorId: string, signal?: AbortSignal): Promise<FlashSalePolicy[]> {
    const { data } = await apiClient.get<FlashSalePolicy[]>('/admin/flash-sales/commission-policies', {
      params: { vendorId },
      signal,
    });
    return Array.isArray(data) ? data : [];
  },

  async createCommissionPolicy(payload: CreateFlashSalePolicyPayload): Promise<FlashSalePolicy> {
    const { data } = await apiClient.post<FlashSalePolicy>('/admin/flash-sales/commission-policies', payload);
    return data;
  },

  async listCampaigns(
    page = 0,
    size = 100,
    signal?: AbortSignal
  ): Promise<AdminFlashSaleCampaignDetail[]> {
    const { data } = await apiClient.get<AdminFlashSaleCampaignDetail[]>(
      '/admin/flash-sales/campaigns',
      { params: { page, size }, signal }
    );
    return Array.isArray(data) ? data : [];
  },

  async listAllCampaigns(signal?: AbortSignal): Promise<AdminFlashSaleCampaignDetail[]> {
    const campaigns = new Map<string, AdminFlashSaleCampaignDetail>();
    for (let page = 0; ; page += 1) {
      const batch = await adminFlashSaleService.listCampaigns(page, CATALOG_PAGE_SIZE, signal);
      for (const detail of batch) {
        campaigns.set(detail.campaign.id, detail);
      }
      if (batch.length < CATALOG_PAGE_SIZE) return [...campaigns.values()];
    }
  },

  async createCampaign(
    payload: CreateFlashSaleCampaignPayload
  ): Promise<AdminFlashSaleCampaignDetail> {
    const { data } = await apiClient.post<AdminFlashSaleCampaignDetail>(
      '/admin/flash-sales/campaigns',
      payload
    );
    return data;
  },

  async activateCampaign(id: string): Promise<AdminFlashSaleCampaignDetail> {
    const { data } = await apiClient.post<AdminFlashSaleCampaignDetail>(
      `/admin/flash-sales/campaigns/${encodeURIComponent(id)}/activate`
    );
    return data;
  },

  async cancelCampaign(id: string): Promise<AdminFlashSaleCampaignDetail> {
    const { data } = await apiClient.post<AdminFlashSaleCampaignDetail>(
      `/admin/flash-sales/campaigns/${encodeURIComponent(id)}/cancel`
    );
    return data;
  },

  async deleteCampaign(id: string): Promise<void> {
    await apiClient.delete(`/admin/flash-sales/campaigns/${encodeURIComponent(id)}`);
  },
};
