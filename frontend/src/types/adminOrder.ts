export type MasterOrderStatus = 'PENDING_PAYMENT' | 'PAID' | 'PARTIALLY_COMPLETED' | 'COMPLETED' | 'CANCELLED';
export type PaymentOrderStatus = 'UNPAID' | 'PAID' | 'REFUNDED' | 'NO_REFUND';
export type SubOrderStatus =
  | 'PENDING'
  | 'PAID'
  | 'CONFIRMED'
  | 'ATTENDED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'NO_SHOW';

export type PaymentProvider = 'VIETQR' | 'SEPAY' | 'VNPAY' | string;
export type RefundStatus = 'PENDING' | 'PROCESSED' | 'FAILED';
export type RefundReason =
  | 'CUSTOMER_REQUEST'
  | 'CUSTOMER_CANCEL'
  | 'WEATHER_DISRUPTION'
  | 'ADMIN_OVERRIDE'
  | string;

export interface AdminOrderSummaryResponse {
  orderCode?: string | null;
  id: string;
  bookingId: string;
  customerId: string;
  status: MasterOrderStatus;
  paymentStatus: PaymentOrderStatus;
  totalAmount: number;
  discountAmount: number;
  totalItems: number;
  vendorIds: string[];
  paymentDeadline?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubOrderResponse {
  id: string;
  vendorId: string;
  serviceId: string;
  slotId: string;
  quantity: number;
  unitPrice: number;
  subtotalAmount: number;
  status: SubOrderStatus;
  discountAmount?: number;
  finalAmount?: number;
  waiverRequired?: boolean;
  waiverAccepted?: boolean;
  waiverAcceptedAt?: string;
}

export interface OrderResponse {
  id: string;
  bookingId: string;
  customerId: string;
  status: MasterOrderStatus;
  totalAmount: number;
  discountAmount: number;
  items: SubOrderResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentResponse {
  id: string;
  masterOrderId: string;
  provider: PaymentProvider;
  providerTransactionId?: string | null;
  amount: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUNDED';
  paymentCode?: string | null;
  paidAt?: string | null;
  paymentUrl?: string | null;
  qrCodeUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  lastError?: string | null;
}

export interface RefundDetailResponse {
  id: string;
  paymentId?: string | null;
  subOrderId?: string | null;
  amount: number;
  percentage?: number | null;
  reason: RefundReason;
  status: RefundStatus;
  provider?: PaymentProvider | null;
  providerRefundId?: string | null;
  providerTransactionId?: string | null;
  createdAt: string;
  processedAt?: string | null;
  lastError?: string | null;
  gatewayRequestedAt?: string | null;
  providerAmount?: number | null;
  providerCurrency?: string | null;
}

export interface AdminOrderQueryParams {
  status?: MasterOrderStatus;
  paymentStatus?: PaymentOrderStatus;
  vendorId?: string;
  customerId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  size?: number;
  sort?: string;
}

export interface SpringPage<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}
