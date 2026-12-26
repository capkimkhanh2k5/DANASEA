import axios from 'axios';
import { apiClient } from './apiClient';
import type {
  AdminOrderSummaryResponse,
  OrderResponse,
  PaymentResponse,
  RefundDetailResponse,
  AdminOrderQueryParams,
  SpringPage,
} from '../types/adminOrder';

export const adminOrderService = {
  // GET /api/admin/orders - Danh sách đơn hàng Master kèm bộ lọc trạng thái và phân trang
  async getOrders(params?: AdminOrderQueryParams): Promise<SpringPage<AdminOrderSummaryResponse>> {
    const queryParams: Record<string, string | number> = {};
    if (params?.status) queryParams.status = params.status;
    if (params?.paymentStatus) queryParams.paymentStatus = params.paymentStatus;
    if (params?.vendorId) queryParams.vendorId = params.vendorId;
    if (params?.customerId) queryParams.customerId = params.customerId;
    if (params?.fromDate) queryParams.fromDate = params.fromDate;
    if (params?.toDate) queryParams.toDate = params.toDate;
    if (params?.page !== undefined) queryParams.page = params.page;
    if (params?.size !== undefined) queryParams.size = params.size;
    if (params?.sort) queryParams.sort = params.sort;

    const response = await apiClient.get<SpringPage<AdminOrderSummaryResponse>>('/admin/orders', {
      params: queryParams,
    });
    return response.data;
  },

  // GET /api/orders/{id} - Chi tiết đơn hàng Master kèm danh sách dịch vụ con (SubOrders)
  async getOrder(id: string): Promise<OrderResponse> {
    const response = await apiClient.get<OrderResponse>(`/orders/${id}`);
    return response.data;
  },

  // GET /api/admin/payments - Danh sách giao dịch thanh toán kèm bộ lọc mã đơn
  async getPayments(orderId?: string, page = 0): Promise<SpringPage<PaymentResponse>> {
    const params = orderId ? { orderId, page, size: 50 } : { page, size: 50 };
    const response = await apiClient.get<SpringPage<PaymentResponse>>('/admin/payments', { params });
    return response.data;
  },

  // GET /api/admin/refunds - Danh sách các lệnh hoàn tiền hệ thống
  async getRefunds(orderId?: string, page = 0): Promise<SpringPage<RefundDetailResponse>> {
    const params = orderId ? { orderId, page, size: 50 } : { status: "PENDING", page, size: 50 };
    const response = await apiClient.get<SpringPage<RefundDetailResponse>>('/admin/refunds', { params });
    return response.data;
  },

  async completeManualRefund(refundId: string, evidence: {
    providerRefundId: string;
    providerAmount: number;
    providerCurrency: string;
  }): Promise<RefundDetailResponse> {
    const response = await apiClient.post<RefundDetailResponse>(`/admin/refunds/${refundId}/manual-completion`, evidence);
    return response.data;
  },

  // POST /api/admin/sub-orders/{id}/disruptions - Xác nhận gián đoạn sub-order
  async recordSubOrderDisruption(
    subOrderId: string,
    payload: { reason: 'WEATHER' | 'VENDOR_FAULT' | 'SYSTEM_FAULT'; details: string },
  ): Promise<{
    id: string;
    subOrderId: string;
    reason: string;
    status: string;
    originalSlotId: string;
    originalDepartureAt: string;
    decisionDeadline: string;
    refundId?: string | null;
    details: string;
  }> {
    const idempotencyKey = `disrupt-${subOrderId}-${Date.now()}`;
    const response = await apiClient.post(
      `/admin/sub-orders/${encodeURIComponent(subOrderId)}/disruptions`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // GET /api/orders/{id}/receipt?format=pdf - Chứng từ thanh toán nội bộ dạng PDF
  async downloadOrderReceiptPdf(orderId: string, officialOrderCode?: string | null): Promise<{ blob: Blob; filename: string }> {
    let response;
    try {
      response = await apiClient.get<Blob>(`/orders/${orderId}/receipt`, {
        params: { format: 'pdf' },
        responseType: 'blob',
        headers: {
          Accept: 'application/pdf',
        },
      });
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
        const text = await error.response.data.text();
        let parsedMessage: string;
        try {
          const parsed = JSON.parse(text) as { message?: string; error?: string };
          parsedMessage = parsed.message || parsed.error || '';
        } catch {
          parsedMessage = text.trim();
        }
        throw new Error(parsedMessage || 'Không thể xuất chứng từ thanh toán PDF.', { cause: error });
      }
      throw error;
    }

    const blob = response.data;
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw new Error('Máy chủ trả về tệp chứng từ rỗng.');
    }

    const headerSignature = await blob.slice(0, 5).text();
    if (headerSignature !== '%PDF-') {
      const contentType = String(response.headers?.['content-type'] || '');
      if (contentType.includes('application/json') || headerSignature.trim().startsWith('{')) {
        const raw = await blob.text();
        try {
          const parsed = JSON.parse(raw) as { message?: string; error?: string };
          throw new Error(parsed.message || parsed.error || 'Đơn hàng chưa đủ điều kiện xuất chứng từ PDF.');
        } catch {
          throw new Error('Đơn hàng chưa đủ điều kiện xuất chứng từ PDF.');
        }
      }
      throw new Error('Dữ liệu tải xuống không phải tệp PDF hợp lệ.');
    }

    const disposition = String(response.headers?.['content-disposition'] || '');
    const match = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
    const normalizedCode = (officialOrderCode || '').trim().replace(/^#/, '');
    const isValidDisplayCode =
      /^[A-Z]{2,6}-[0-9A-Z]+(?:-\d+)?$/i.test(normalizedCode) &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(normalizedCode);
    const filename = isValidDisplayCode
      ? `DANASEA-${normalizedCode.toUpperCase()}.pdf`
      : (match?.[1] || `receipt-${orderId}.pdf`);

    return { blob, filename };
  },
};

export function getAdminOrderError(error: unknown, fallbackMessage = 'Đã có lỗi xảy ra khi xử lý đơn hàng'): string {
  if (axios.isAxiosError(error)) {
    // Phân biệt lỗi timeout hoặc mất kết nối mạng (kết quả chưa xác định)
    if (error.code === 'ECONNABORTED' || error.message.toLowerCase().includes('timeout') || (!error.response && error.request)) {
      return 'Yêu cầu chưa xác định kết quả do quá thời gian chờ (Timeout) hoặc mất kết nối mạng. Vui lòng nhấn "Làm mới" để tải lại dữ liệu từ máy chủ.';
    }

    const status = error.response?.status;
    const data = error.response?.data as { message?: string; error?: string } | undefined;
    const msg = data?.message || data?.error;

    if (msg) {
      if (msg.includes('ORDER_NOT_FOUND') || msg.includes('Order not found')) {
        return 'Không tìm thấy thông tin đơn hàng trên hệ thống.';
      }
      if (msg.includes('ORDER_NOT_PAID')) {
        return 'Đơn hàng chưa thanh toán thành công.';
      }
      if (msg.includes('INVALID_ORDER_STATE')) {
        return 'Trạng thái đơn hàng không hợp lệ cho thao tác này.';
      }
      return msg;
    }

    if (status === 401) return 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.';
    if (status === 403) return 'Bạn không có quyền thực hiện thao tác này (yêu cầu quyền ADMIN).';
    if (status === 404) return 'Không tìm thấy dữ liệu yêu cầu (404).';
    if (status && status >= 500) return 'Lỗi máy chủ nội bộ. Vui lòng thử lại sau.';
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallbackMessage;
}
