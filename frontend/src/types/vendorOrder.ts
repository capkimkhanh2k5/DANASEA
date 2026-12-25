/**
 * DTOs cho phân hệ Quản lý Đơn hàng & Quét mã QR Check-in của Vendor
 * Khớp 100% với Backend Java:
 * - SubOrderResponse.java & OrderPageResponse.java (modules/order)
 * - VendorBookingItemResponse.java & PageResponse.java (modules/booking)
 * - VerifyCheckinRequest.java & VerifyCheckinResponse.java (modules/checkin)
 * - CreateRescheduleProposalRequest.java & RescheduleProposalResponse.java (modules/order)
 */

export type SubOrderStatus =
  | 'HOLD'
  | 'PENDING'
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'NO_SHOW'
  | 'REJECTED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED';

export type BookingStatus =
  | 'HOLD'
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'REJECTED';

// Đơn hàng con (SubOrder)
export interface VendorSubOrderDto {
  id: string;
  vendorId: string;
  serviceId: string;
  slotId?: string | null;
  bookingItemId?: string | null;
  masterOrderId?: string | null;
  masterOrderStatus?: string | null;
  subOrderCode?: string;
  masterOrderCode?: string;
  quantity: number;
  unitPrice: number;
  subtotalAmount: number;
  status: SubOrderStatus;
  discountAmount?: number;
  vendorDiscountAmount?: number;
  platformDiscountAmount?: number;
  finalAmount?: number;
  commissionRate?: number | null;
  commissionAmount?: number | null;
  vendorPayoutAmount?: number | null;
  waiverRequired?: boolean;
  waiverAccepted?: boolean;
  waiverAcceptedAt?: string | null;
  checkedIn?: boolean;
  checkedInAt?: string | null;
  rescheduledAt?: string | null;
  originalSlotId?: string | null;
  cancellationReason?: string | null;
  optionId?: string | null;
  customerId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  serviceTitle?: string;
  serviceName?: string;
  optionName?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerNotes?: string | null;
  bookingDate?: string;
  bookingTime?: string;
  endTime?: string;
  paymentStatus?: string;
  paymentProvider?: string;
  dateStr?: string;
  timeSlot?: string;
}

// Phân trang đơn hàng
export interface OrderPageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

// Phân trang danh sách vé / lượt đặt
export interface PageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first?: boolean;
  last?: boolean;
}

// Chi tiết lượt đặt vé (Booking Item) của Vendor
export interface VendorBookingItemDto {
  itemId: string;
  bookingId: string;
  serviceId: string;
  vendorId: string;
  slotId?: string | null;
  quantity: number;
  bookingDate: string; // YYYY-MM-DD
  bookingTime: string; // HH:mm:ss
  price: number;
  subtotal: number;
  bookingStatus: BookingStatus;
  createdAt: string;
}

// Tham số truy vấn danh sách Bookings
export interface GetVendorBookingsParams {
  status?: BookingStatus;
  page?: number;
  size?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

// Request xác thực check-in mã QR
export interface VerifyCheckinRequest {
  qrToken: string;
  allowLateOverride?: boolean;
  overrideReason?: string;
  selectedSubOrderId?: string;
}

export interface EligibleSubOrderCandidate {
  subOrderId: string;
  serviceId?: string;
  serviceName?: string;
  quantity?: number;
  status?: SubOrderStatus;
  slotId?: string | null;
  bookingDate?: string;
  bookingTime?: string;
}

// Gợi ý điều phối ca sớm (FIFO Early Dispatch)
export interface EarlyDispatchSuggestion {
  available: boolean;
  suggestedSlotId: string;
  date?: string;
  startTime: string;
  endTime: string;
  availableCapacity: number;
}

// Response xác thực check-in
export interface VerifyCheckinResponse {
  subOrderId: string;
  vendorId: string;
  serviceId: string;
  slotId?: string | null;
  quantity: number;
  status: SubOrderStatus;
  checkedInAt?: string | null;
  verifiedByStaffId?: string | null;
  message?: string;
  isLate?: boolean;
  lateReason?: string;
  earlyDispatchSuggestion?: EarlyDispatchSuggestion | null;
  availableEarlySlots?: EarlyDispatchSuggestion[];
  eligibleCandidates?: EligibleSubOrderCandidate[];
}

// Request từ chối lượt đặt
export interface VendorRejectBookingRequest {
  reason: string;
}

// Request gửi đề xuất đổi ca cho khách
export interface CreateRescheduleProposalRequest {
  proposedSlotId: string;
  reason: string;
  reasonType?: 'OPERATIONAL' | 'WEATHER'; // Mặc định OPERATIONAL
  expiresAt?: string | null;
}

// Response kết quả đề xuất đổi ca
export interface RescheduleProposalResponse {
  id: string;
  subOrderId: string;
  vendorId: string;
  proposedSlotId: string;
  proposedBookingDate?: string;
  proposedStartTime?: string;
  proposedEndTime?: string;
  reason: string;
  reasonType: string;
  status: string;
  proposalVersion: number;
  expiresAt?: string;
  createdAt: string;
}

// Request & Response điều phối khách chơi sớm (FIFO Early Dispatch)
export interface EarlyDispatchRequest {
  subOrderId: string;
  targetSlotId: string;
  dispatchReason?: string;
}

export interface EarlyDispatchResponse {
  subOrderId: string;
  originalSlotId: string;
  actualSlotId: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  message: string;
}
