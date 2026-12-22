import type { PaymentResponse } from "../../../types/order";

export const PAYMENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ParsedPaymentReturnQuery {
  vnpayReturn: boolean;
  paymentId: string | null;
  orderId: string | null;
  token: string | null;
  vnpayCancelled: boolean;
  hasVnpaySignature: boolean;
  leftGateway: boolean;
  canVerify: boolean;
}

export function parsePaymentReturnQuery(
  pathname: string,
  search: string,
  cancelled = false,
): ParsedPaymentReturnQuery {
  const searchParams = new URLSearchParams(search);
  const vnpayReturn = pathname === "/payment/vnpay-return";
  const paymentId = searchParams.get("paymentId") ?? searchParams.get("vnp_TxnRef");
  const orderId = searchParams.get("orderId");
  const token = searchParams.get("token");
  const vnpayCancelled = searchParams.get("vnp_ResponseCode") === "24";
  const secureHash = searchParams.get("vnp_SecureHash");
  const hasVnpaySignature = Boolean(secureHash && secureHash.trim().length > 0);
  const leftGateway = cancelled || searchParams.get("status") === "cancelled" || vnpayCancelled;
  const canVerify = Boolean(paymentId && PAYMENT_ID_PATTERN.test(paymentId));

  return {
    vnpayReturn,
    paymentId,
    orderId,
    token,
    vnpayCancelled,
    hasVnpaySignature,
    leftGateway,
    canVerify,
  };
}

export function shouldSubmitSandboxReturn(query: ParsedPaymentReturnQuery): boolean {
  return query.vnpayReturn && query.hasVnpaySignature;
}

export type PaymentResultVariant =
  | "verifying"
  | "unverified"
  | "unauthenticated"
  | "cancelled_after_payment"
  | "success"
  | "vnpay_cancelled"
  | "failed"
  | "refunded"
  | "left_gateway"
  | "pending";

export interface PaymentResultView {
  variant: PaymentResultVariant;
  title: string;
  description: string;
  tone: "info" | "success" | "warning";
}

export interface ResolvePaymentResultViewInput {
  isEn: boolean;
  canVerify: boolean;
  customerId?: string;
  verified: boolean;
  payment?: PaymentResponse;
  cancelledAfterPayment?: boolean;
  vnpayReturn: boolean;
  vnpayCancelled: boolean;
  leftGateway: boolean;
}

export function resolvePaymentResultView({
  isEn,
  canVerify,
  customerId,
  verified,
  payment,
  cancelledAfterPayment,
  vnpayReturn,
  vnpayCancelled,
  leftGateway,
}: ResolvePaymentResultViewInput): PaymentResultView {
  if (!canVerify || (verified && !payment)) {
    return {
      variant: "unverified",
      title: isEn ? "Unable to Verify Transaction" : "Chưa thể xác minh giao dịch",
      description: isEn
        ? "You can check the booking status in your Orders section."
        : "Quý khách có thể kiểm tra trạng thái trong mục Đơn hàng.",
      tone: "warning",
    };
  }
  if (!customerId) {
    return {
      variant: "unauthenticated",
      title: isEn ? "Sign In to Check Payment" : "Đăng nhập để kiểm tra thanh toán",
      description: isEn
        ? "Please sign in to the account used to make this booking."
        : "Vui lòng đăng nhập vào tài khoản đã dùng để đặt vé.",
      tone: "info",
    };
  }
  if (cancelledAfterPayment) {
    return {
      variant: "cancelled_after_payment",
      title: isEn ? "Payment received for a cancelled order" : "Đã nhận thanh toán cho đơn đã hủy",
      description: isEn
        ? "No ticket was issued. Check your order for refund status."
        : "Đơn này không được cấp vé. Vui lòng xem trạng thái hoàn tiền trong mục Đơn hàng.",
      tone: "warning",
    };
  }
  if (payment?.status === "SUCCESS") {
    return {
      variant: "success",
      title: isEn ? "Payment Confirmed!" : "Thanh toán đã được xác nhận",
      description: isEn
        ? "View your order status and digital tickets in your Orders history."
        : "Xem tình trạng đơn hàng và vé của quý khách trong mục Đơn hàng.",
      tone: "success",
    };
  }
  if (
    vnpayReturn &&
    vnpayCancelled &&
    payment?.provider === "VNPAY" &&
    (payment.status === "PENDING" || payment.status === "FAILED")
  ) {
    return {
      variant: "vnpay_cancelled",
      title: isEn ? "You cancelled payment at VNPay" : "Quý khách đã hủy thao tác thanh toán tại VNPay",
      description: isEn
        ? "Check your order status before trying to pay again."
        : "Vui lòng kiểm tra trạng thái đơn hàng trước khi thanh toán lại.",
      tone: "warning",
    };
  }
  if (payment?.status === "FAILED") {
    return {
      variant: "failed",
      title: isEn ? "Payment Not Completed" : "Thanh toán chưa hoàn tất",
      description: isEn
        ? "You can review the order status and choose how to proceed in your Orders section."
        : "Quý khách có thể xem trạng thái đơn hàng và chọn cách tiếp tục trong mục Đơn hàng.",
      tone: "warning",
    };
  }
  if (payment?.status === "REFUNDED") {
    return {
      variant: "refunded",
      title: isEn ? "Transaction Refunded" : "Giao dịch đã được hoàn tiền",
      description: isEn
        ? "Refund details can be found in your Orders section."
        : "Chi tiết hoàn tiền được hiển thị trong mục Đơn hàng.",
      tone: "info",
    };
  }
  if (leftGateway) {
    return {
      variant: "left_gateway",
      title: isEn ? "You Left the Payment Gateway" : "Quý khách đã rời cổng thanh toán",
      description: isEn
        ? "DANASEA is awaiting confirmation. Please check order status before trying again."
        : "DANASEA đang chờ xác nhận. Vui lòng kiểm tra trạng thái đơn hàng trước khi thanh toán lại.",
      tone: "info",
    };
  }
  if (payment?.status === "PENDING") {
    return {
      variant: "pending",
      title: isEn ? "Awaiting Payment Confirmation" : "Đang chờ xác nhận thanh toán",
      description: isEn
        ? "DANASEA will update your order once the gateway sends final payment results."
        : "DANASEA sẽ cập nhật đơn hàng sau khi nhận được kết quả từ cổng thanh toán.",
      tone: "info",
    };
  }
  return {
    variant: "verifying",
    title: isEn ? "Verifying Payment" : "Đang xác minh thanh toán",
    description: isEn
      ? "DANASEA is checking the transaction status with the payment gateway."
      : "DANASEA đang kiểm tra trạng thái giao dịch với hệ thống thanh toán.",
    tone: "info",
  };
}
