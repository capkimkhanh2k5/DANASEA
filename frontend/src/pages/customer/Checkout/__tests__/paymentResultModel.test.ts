import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parsePaymentReturnQuery,
  resolvePaymentResultView,
  shouldSubmitSandboxReturn,
} from "../paymentResultModel";
import type { PaymentResponse } from "../../../../types/order";

const PAYMENT_ID = "11111111-1111-4111-8111-111111111111";
const ORDER_ID = "22222222-2222-4222-8222-222222222222";

function makePayment(overrides: Partial<PaymentResponse> = {}): PaymentResponse {
  return {
    id: PAYMENT_ID,
    masterOrderId: ORDER_ID,
    provider: "VNPAY",
    providerOrderId: PAYMENT_ID,
    amount: 650000,
    status: "SUCCESS",
    createdAt: "2026-12-22T09:50:00Z",
    ...overrides,
  };
}

describe("paymentResultModel", () => {
  it("parses signed VNPay return queries including failed and cancelled codes", () => {
    const failed = parsePaymentReturnQuery(
      "/payment/vnpay-return",
      `?vnp_TxnRef=${PAYMENT_ID}&vnp_ResponseCode=51&vnp_TransactionStatus=02&vnp_SecureHash=abc`,
    );
    assert.equal(failed.vnpayReturn, true);
    assert.equal(failed.paymentId, PAYMENT_ID);
    assert.equal(failed.vnpayCancelled, false);
    assert.equal(failed.leftGateway, false);
    assert.equal(failed.hasVnpaySignature, true);
    assert.equal(failed.canVerify, true);
    assert.equal(shouldSubmitSandboxReturn(failed), true);

    const cancelled = parsePaymentReturnQuery(
      "/payment/vnpay-return",
      `?vnp_TxnRef=${PAYMENT_ID}&vnp_ResponseCode=24&vnp_TransactionStatus=02&vnp_SecureHash=abc`,
    );
    assert.equal(cancelled.vnpayCancelled, true);
    assert.equal(cancelled.leftGateway, true);
    assert.equal(shouldSubmitSandboxReturn(cancelled), true);

    const unsigned = parsePaymentReturnQuery(
      "/payment/vnpay-return",
      `?paymentId=${PAYMENT_ID}`,
    );
    assert.equal(unsigned.canVerify, true);
    assert.equal(unsigned.hasVnpaySignature, false);
    assert.equal(shouldSubmitSandboxReturn(unsigned), false);
  });

  it("renders late payment on cancelled order regardless of sandbox vs production flow", () => {
    const viewVi = resolvePaymentResultView({
      isEn: false,
      canVerify: true,
      customerId: "cust-1",
      verified: true,
      payment: makePayment({ status: "SUCCESS" }),
      cancelledAfterPayment: true,
      vnpayReturn: false,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(viewVi.variant, "cancelled_after_payment");
    assert.equal(viewVi.title, "Đã nhận thanh toán cho đơn đã hủy");
    assert.equal(viewVi.tone, "warning");

    const viewEn = resolvePaymentResultView({
      isEn: true,
      canVerify: true,
      customerId: "cust-1",
      verified: true,
      payment: makePayment({ status: "SUCCESS" }),
      cancelledAfterPayment: true,
      vnpayReturn: true,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(viewEn.variant, "cancelled_after_payment");
    assert.equal(viewEn.title, "Payment received for a cancelled order");
  });

  it("resolves FAILED, vnpayCancelled, REFUNDED, SUCCESS, PENDING, unauthenticated and invalid states", () => {
    const failed = resolvePaymentResultView({
      isEn: false,
      canVerify: true,
      customerId: "cust-1",
      verified: true,
      payment: makePayment({ status: "FAILED" }),
      vnpayReturn: true,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(failed.variant, "failed");
    assert.equal(failed.title, "Thanh toán chưa hoàn tất");

    const vnpayCancel = resolvePaymentResultView({
      isEn: false,
      canVerify: true,
      customerId: "cust-1",
      verified: true,
      payment: makePayment({ status: "FAILED", provider: "VNPAY" }),
      vnpayReturn: true,
      vnpayCancelled: true,
      leftGateway: true,
    });
    assert.equal(vnpayCancel.variant, "vnpay_cancelled");
    assert.equal(vnpayCancel.title, "Quý khách đã hủy thao tác thanh toán tại VNPay");

    const refunded = resolvePaymentResultView({
      isEn: false,
      canVerify: true,
      customerId: "cust-1",
      verified: true,
      payment: makePayment({ status: "REFUNDED" }),
      vnpayReturn: true,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(refunded.variant, "refunded");
    assert.equal(refunded.title, "Giao dịch đã được hoàn tiền");

    const success = resolvePaymentResultView({
      isEn: true,
      canVerify: true,
      customerId: "cust-1",
      verified: true,
      payment: makePayment({ status: "SUCCESS" }),
      vnpayReturn: true,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(success.variant, "success");
    assert.equal(success.title, "Payment Confirmed!");
    assert.equal(success.tone, "success");

    const unauth = resolvePaymentResultView({
      isEn: false,
      canVerify: true,
      customerId: undefined,
      verified: false,
      vnpayReturn: true,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(unauth.variant, "unauthenticated");

    const invalid = resolvePaymentResultView({
      isEn: false,
      canVerify: false,
      customerId: "cust-1",
      verified: false,
      vnpayReturn: true,
      vnpayCancelled: false,
      leftGateway: false,
    });
    assert.equal(invalid.variant, "unverified");
  });
});
