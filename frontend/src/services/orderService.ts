import { apiClient } from './apiClient';
import { flowLogger } from '../utils/flowLogger';
import { unwrapPublicPlatformVouchers } from '../pages/customer/Checkout/checkoutPricing';
import type {
  CreateOrderRequest,
  OrderResponse,
  OrderPageResponse,
  DiscountPreviewRequest,
  DiscountPreviewResponse,
  PublicDiscountCodePageResponse,
  PublicDiscountCodeResponse,
  AcceptSubOrderWaiverRequest,
  SubOrderWaiverAcceptanceResponse,
  CancellationPreviewResponse,
  RefundRequest,
  RefundResponse,
  PaymentResponse,
  OrderReceiptResponse,
  QrCodeResponse,
  RescheduleOptionsSummaryResponse,
  ConfirmRescheduleRequest,
  SubOrderRescheduleResponse,
} from '../types/order';

export interface DisruptionResponse {
  id: string;
  subOrderId: string;
  reason: RefundRequest['reason'];
  status: string;
  originalSlotId?: string | null;
  originalDepartureAt?: string | null;
  decisionDeadline?: string | null;
  refundId?: string | null;
  details?: string | null;
}

export const orderService = {
  /**
   * Get active public platform vouchers
   * GET /api/discount-codes/public
   */
  async getPublicPlatformVouchers(params?: {
    categoryId?: string;
    serviceId?: string;
    page?: number;
    size?: number;
  }): Promise<PublicDiscountCodeResponse[]> {
    const response = await apiClient.get<
      PublicDiscountCodePageResponse | PublicDiscountCodeResponse[]
    >('/discount-codes/public', {
      params,
    });
    return unwrapPublicPlatformVouchers(response.data);
  },

  /**
   * Preview discount code for a held booking
   * POST /api/checkout/discount-preview
   */
  async previewDiscount(request: DiscountPreviewRequest): Promise<DiscountPreviewResponse> {
    const response = await apiClient.post<DiscountPreviewResponse>('/checkout/discount-preview', request);
    return response.data;
  },

  /**
   * Create master order from held booking
   * POST /api/orders
   */
  async createOrder(request: CreateOrderRequest, idempotencyKey?: string): Promise<OrderResponse> {
    const key = idempotencyKey || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `order-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`);
    
    flowLogger.start({
      step: '04_ORDER',
      stepName: 'Tạo đơn hàng (Master Order)',
      operation: 'POST /api/orders',
      payload: { bookingId: request.bookingId },
    });

    try {
      const response = await apiClient.post<OrderResponse>('/orders', request, {
        headers: {
          'Idempotency-Key': key,
        },
      });

      flowLogger.success(
        {
          step: '04_ORDER',
          stepName: 'Tạo đơn hàng (Master Order)',
          operation: 'POST /api/orders',
        },
        {
          orderId: response.data.id,
          totalAmount: response.data.totalAmount,
          status: response.data.status,
          subOrdersCount: response.data.subOrders?.length ?? 0,
        }
      );

      return response.data;
    } catch (err) {
      console.warn('[Order] POST /orders failed');
      throw err;
    }
  },

  /**
   * Get customer order history
   * GET /api/orders
   */
  async getMyOrders(page = 0, size = 20): Promise<OrderPageResponse> {
    const response = await apiClient.get<OrderPageResponse>('/orders', {
      params: { page, size },
    });
    return response.data;
  },

  /**
   * Get master order detail
   * GET /api/orders/{id}
   */
  async getOrderDetail(id: string): Promise<OrderResponse> {
    const response = await apiClient.get<OrderResponse>(`/orders/${id}`);
    return response.data;
  },

  /**
   * Accept safety waiver for a sub-order
   * POST /api/sub-orders/{subOrderId}/waiver-acceptance
   */
  async acceptSubOrderWaiver(
    subOrderId: string,
    request: AcceptSubOrderWaiverRequest
  ): Promise<SubOrderWaiverAcceptanceResponse> {
    const response = await apiClient.post<SubOrderWaiverAcceptanceResponse>(
      `/sub-orders/${subOrderId}/waiver-acceptance`,
      request
    );
    return response.data;
  },

  /**
   * Get cancellation preview and refund breakdown
   * GET /api/orders/{id}/cancellation-preview
   */
  async getCancellationPreview(orderId: string): Promise<CancellationPreviewResponse> {
    const response = await apiClient.get<CancellationPreviewResponse>(`/orders/${orderId}/cancellation-preview`);
    return response.data;
  },

  /**
   * Request refund for customer order
   * POST /api/orders/{id}/refund-request
   */
  async requestRefund(orderId: string, reason?: RefundRequest['reason'], idempotencyKey?: string): Promise<RefundResponse[]> {
    const key = idempotencyKey || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `refund-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`);
    // Backend guardrail: customers may only submit CUSTOMER_REQUEST or CUSTOMER_CANCEL
    const safeReason = reason === 'CUSTOMER_CANCEL' ? 'CUSTOMER_CANCEL' : 'CUSTOMER_REQUEST';
    const response = await apiClient.post<RefundResponse[]>(
      `/orders/${orderId}/refund-request`,
      { reason: safeReason },
      {
        headers: {
          'Idempotency-Key': key,
        },
      }
    );
    return response.data;
  },

  /**
   * Get refunds for an order
   * GET /api/orders/{id}/refunds
   */
  async getOrderRefunds(orderId: string): Promise<RefundResponse[]> {
    const response = await apiClient.get<RefundResponse[]>(`/orders/${orderId}/refunds`);
    return response.data;
  },

  /**
   * Get payment transactions for an order
   * GET /api/orders/{id}/payments
   */
  async getOrderPayments(orderId: string): Promise<PaymentResponse[]> {
    const response = await apiClient.get<PaymentResponse[]>(`/orders/${orderId}/payments`);
    return response.data;
  },

  /**
   * Get electronic receipt data (JSON format)
   * GET /api/orders/{id}/receipt
   */
  async getOrderReceipt(orderId: string): Promise<OrderReceiptResponse> {
    const response = await apiClient.get<OrderReceiptResponse>(`/orders/${orderId}/receipt`);
    return response.data;
  },

  /**
   * Download electronic receipt / E-Ticket as binary PDF
   * GET /api/orders/{id}/receipt?format=pdf
   */
  async downloadOrderReceiptPdf(orderId: string): Promise<Blob> {
    const response = await apiClient.get(`/orders/${orderId}/receipt`, {
      params: { format: 'pdf' },
      responseType: 'blob',
      headers: {
        Accept: 'application/pdf',
      },
    });
    return response.data as Blob;
  },

  /**
   * Generate or retrieve Check-in QR Code for a booking / subOrder
   * POST /api/bookings/{id}/qr-code
   */
  async getCheckinQrCode(identifier: string): Promise<QrCodeResponse> {
    const response = await apiClient.post<QrCodeResponse>(`/bookings/${identifier}/qr-code`);
    return response.data;
  },

  /**
   * Get reschedule options and pending vendor proposal
   * GET /api/sub-orders/{id}/reschedule-options
   */
  async getRescheduleOptions(subOrderId: string, silent = true): Promise<RescheduleOptionsSummaryResponse> {
    const response = await apiClient.get<RescheduleOptionsSummaryResponse>(
      `/sub-orders/${subOrderId}/reschedule-options`,
      { silent }
    );
    return response.data;
  },

  /**
   * Confirm sub-order reschedule (Customer accepts proposal or picks new slot)
   * POST /api/sub-orders/{id}/reschedule
   */
  async confirmReschedule(
    subOrderId: string,
    req: ConfirmRescheduleRequest,
    idempotencyKey?: string
  ): Promise<SubOrderRescheduleResponse> {
    const key =
      idempotencyKey ||
      `reschedule-${subOrderId}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const response = await apiClient.post<SubOrderRescheduleResponse>(
      `/sub-orders/${subOrderId}/reschedule`,
      req,
      {
        headers: {
          'Idempotency-Key': key,
        },
      }
    );
    return response.data;
  },

  /**
   * Request a full refund for an already verified disruption on a sub-order
   * POST /api/sub-orders/{id}/disruption-refund
   */
  async requestDisruptionRefund(subOrderId: string): Promise<DisruptionResponse> {
    const response = await apiClient.post<DisruptionResponse>(
      `/sub-orders/${encodeURIComponent(subOrderId)}/disruption-refund`
    );
    return response.data;
  },
};
