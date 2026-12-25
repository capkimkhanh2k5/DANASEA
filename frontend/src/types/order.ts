export type MasterOrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'PARTIALLY_COMPLETED'
  | 'COMPLETED'
  | 'CANCELLED';

export type SubOrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'NO_SHOW';

interface OrderContact {
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  customerNotes?: string | null;
}

export interface CreateOrderRequest extends OrderContact {
  bookingId: string;
  discountCode?: string;
}

export interface SubOrderResponse {
  id: string;
  subOrderId?: string;
  subOrderCode?: string;
  vendorId?: string;
  serviceId: string;
  slotId?: string;
  departure?: { slotId: string; date: string; startTime: string; endTime: string } | null;
  quantity: number;
  unitPrice: number;
  subtotalAmount: number;
  status: SubOrderStatus | string;
  discountAmount?: number;
  finalAmount?: number;
  waiverRequired?: boolean;
  waiverVersion?: number;
  waiverContent?: string;
  waiverLanguage?: string;
  waiverFallbackUsed?: boolean;
  waiverAccepted?: boolean;
  waiverAcceptedAt?: string;
  waiverAcceptedBy?: string;
  waiverAcceptedLanguage?: string;
  cancellationPolicyVersion?: string;
  // UI enrichment fields (joined from service catalog/slots if needed)
  serviceName?: string;
  serviceThumbnail?: string;
  serviceLocation?: string;
  vendorName?: string;
  slotDate?: string;
  slotTime?: string;
}

export interface OrderResponse extends OrderContact {
  id: string;
  orderCode?: string;
  customerId?: string;
  bookingId?: string;
  status: MasterOrderStatus | string;
  totalAmount: number;
  discountAmount?: number;
  flashSaleDiscountAmount?: number;
  voucherDiscountAmount?: number;
  finalAmount?: number;
  createdAt: string;
  updatedAt?: string;
  paymentDeadline?: string | null;
  items: SubOrderResponse[];
  subOrders?: SubOrderResponse[];
}

export interface AcceptSubOrderWaiverRequest {
  accepted: boolean;
  version: number;
  language: string;
}

export interface SubOrderWaiverAcceptanceResponse {
  subOrderId: string;
  masterOrderId: string;
  accepted: boolean;
  waiverVersion: number;
  language: string;
  acceptedAt: string;
}

export interface OrderPageResponse<T = OrderResponse> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface DiscountPreviewRequest {
  bookingId: string;
  code: string;
}

export interface ItemDiscountPreviewResponse {
  bookingItemId?: string;
  vendorId?: string;
  serviceId?: string;
  originalSubtotal: number;
  eligible?: boolean;
  vendorDiscountAmount?: number;
  platformDiscountAmount?: number;
  discountAmount: number;
  finalSubtotal: number;
}

export interface DiscountPreviewResponse {
  valid: boolean;
  errorCode?: string;
  message?: string;
  code?: string;
  scope?: string;
  sponsorType?: string;
  originalTotalAmount: number;
  preFlashSaleTotalAmount?: number;
  flashSaleDiscountAmount?: number;
  voucherDiscountAmount?: number;
  totalDiscountAmount: number;
  combinedDiscountAmount?: number;
  finalPayableAmount: number;
  itemBreakdown?: ItemDiscountPreviewResponse[];
}

export interface PublicDiscountCodeResponse {
  id: string;
  code: string;
  scope: string;
  discountType: 'PERCENTAGE' | 'FIXED' | string;
  discountValue: number;
  minOrderAmount?: number | null;
  maxDiscountAmount?: number | null;
  maxUses?: number | null;
  usedCount?: number | null;
  maxUsesPerUser?: number | null;
  userUsedCount?: number | null;
  remainingUserUses?: number | null;
  validFrom?: string | null;
  validTo?: string | null;
  serviceId?: string | null;
  categoryId?: string | null;
  sponsorType?: string | null;
}

export interface PublicDiscountCodePageResponse {
  content: PublicDiscountCodeResponse[];
  totalElements?: number;
  totalPages?: number;
  size?: number;
  number?: number;
}

export type PaymentProviderType = 'VNPAY' | 'MOMO' | 'SEPAY' | 'PAYPAL' | 'PAYOS' | 'ZALOPAY';

export interface CreatePaymentIntentRequest {
  provider: PaymentProviderType;
}

export interface PaymentIntentResponse {
  paymentId: string;
  orderId: string;
  provider: string;
  amount: number;
  status: string;
  paymentReference?: string;
  paymentUrl?: string;
  createdAt?: string;
  expiresAt?: string;
}

export interface PaymentWindowResponse {
  paymentId: string;
  orderId: string;
  provider: string;
  amount: number;
  status: string;
  attemptState?: string;
  attemptNumber?: number;
  paymentUrl?: string;
  paymentReference?: string;
  qrCodeUrl?: string;
  danaseaDeadlineAt?: string | null;
  remainingSeconds?: number;
  providerExpiresAt?: string | null;
}

export interface PaymentResponse {
  id: string;
  paymentCode?: string;
  masterOrderId: string;
  provider: PaymentProviderType;
  providerOrderId?: string;
  providerTransactionId?: string;
  amount: number;
  status: string;
  idempotencyKey?: string;
  webhookEventId?: string;
  paymentUrl?: string | null;
  qrCodeUrl?: string | null;
  expiresAt?: string | null;
  lastError?: string | null;
  reconciliationAttempts?: number;
  reconciliationNextAttemptAt?: string | null;
  lastReconciledAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface OrderPaymentStatusResponse {
  orderId?: string;
  orderStatus: MasterOrderStatus;
  paymentStatus: 'UNPAID' | 'PAID' | 'REFUNDED' | 'NO_REFUND';
  danaseaDeadlineAt?: string | null;
  remainingSeconds?: number;
  isExpired: boolean;
  activePaymentId?: string | null;
  activeProvider?: PaymentProviderType | null;
  activeAttemptState?: string | null;
  activeAttemptNumber?: number | null;
  paymentUrl?: string | null;
  qrCodeUrl?: string | null;
}

export interface SubOrderCancellationPreview {
  subOrderId: string;
  serviceId: string;
  slotId: string;
  departureTime?: string;
  originalAmount: number;
  refundPercentage: number;
  refundAmount: number;
  policyApplied: string;
}

export interface CancellationPreviewResponse {
  orderId: string;
  originalAmount: number;
  refundPercentage: number;
  refundAmount: number;
  policyApplied: string;
  items: SubOrderCancellationPreview[];
}

export type RefundReason =
  | 'CUSTOMER_REQUEST'
  | 'CUSTOMER_CANCEL'
  | 'WEATHER'
  | 'VENDOR_FAULT'
  | 'SYSTEM_FAULT'
  | 'ADMIN_OVERRIDE'
  | 'DISPUTE'
  | 'COMPENSATION';

export interface RefundRequest {
  reason?: RefundReason;
}

export interface RefundResponse {
  id?: string;
  refundId?: string;
  refundCode?: string;
  subOrderId: string;
  amount: number;
  percentage?: number;
  refundPercentage?: number;
  reason: string;
  status: string;
  provider?: string;
  providerRefundId?: string;
  providerTransactionId?: string;
  retryCount?: number;
  verificationAttempts?: number;
  nextAttemptAt?: string | null;
  gatewayRequestedAt?: string | null;
  paymentId?: string | null;
  providerAmount?: number | null;
  providerCurrency?: string | null;
  processedAt?: string;
  createdAt?: string;
  lastError?: string;
}

export interface OrderReceiptItemResponse {
  subOrderId: string;
  serviceId?: string;
  serviceName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  discountAmount: number;
  finalAmount: number;
}

export interface OrderReceiptResponse {
  orderId: string;
  orderCode: string;
  receiptCode: string;
  customerId: string;
  totalAmount: number;
  discountAmount: number;
  status: string;
  paidAt?: string;
  paymentProvider?: string;
  items: OrderReceiptItemResponse[];
}

export interface QrCodeResponse {
  subOrderId: string;
  qrToken: string;
  expiresAt: string;
}

export interface RescheduleOptionItem {
  slotId: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  availableCapacity: number;
  canAccommodate: boolean;
  accommodateNote: string;
  referencePrice: number;
  additionalFee: number;
  isProposedByVendor: boolean;
  proposalId: string | null;
  proposalExpiresAt: string | null;
}

export interface RescheduleOptionsSummaryResponse {
  subOrderId: string;
  currentSlotId: string;
  currentBookingDate: string;
  currentBookingTime: string;
  serviceId: string;
  serviceName: string;
  quantity: number;
  pricingUnit: string | null;
  rescheduleVersion: number;
  rescheduleAllowed: boolean;
  eligibilityReason: string;
  options: RescheduleOptionItem[];
  decisionDeadline: string | null;
  fullRefundAvailable: boolean;
  disruptionReason: string | null;
}

export interface ConfirmRescheduleRequest {
  targetSlotId: string;
  proposalId?: string | null;
  expectedVersion: number;
}

export interface SubOrderRescheduleResponse {
  subOrderId: string;
  bookingItemId?: string;
  fromSlotId: string;
  toSlotId: string;
  newBookingDate: string;
  newBookingTime: string;
  rescheduleVersion: number;
  additionalAmountCharged?: number;
  status: string;
  rescheduledAt: string;
  message?: string;
}
