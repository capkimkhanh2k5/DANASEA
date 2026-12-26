import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios";
import { apiClient } from "../../../../services/apiClient";
import { paymentService } from "../../../../services/paymentService";
import {
  clearPaymentIntentKey,
  getPaymentIntentKey,
} from "../../../../utils/checkoutPaymentSession";
import { ContinuePaymentWaiverPanel } from "../ContinuePaymentDialog";
import {
  executeContinuePayment,
  getContinuePaymentActionState,
  getContinuePaymentClosedMessage,
  parseWaiverRequiredError,
  type MissingWaiverSubOrder,
} from "../continuePaymentModel";
import type {
  AcceptSubOrderWaiverRequest,
  OrderPaymentStatusResponse,
} from "../../../../types/order";

function makeAxiosError(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown
): AxiosError {
  return new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    {
      status,
      statusText: String(status),
      headers: {},
      config,
      data,
    }
  );
}

function makeOpenStatus(
  overrides: Partial<OrderPaymentStatusResponse> = {}
): OrderPaymentStatusResponse {
  return {
    orderId: "ord-1",
    orderStatus: "PENDING_PAYMENT",
    paymentStatus: "UNPAID",
    isExpired: false,
    activeProvider: null,
    ...overrides,
  };
}

describe("ContinuePaymentDialog — waiver parsing, orchestration, paymentService & UI", () => {
  const originalAdapter = apiClient.defaults.adapter;
  const createdSessionKeys: Array<{ orderId: string; provider: "VNPAY" | "MOMO"; key: string }> = [];

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    while (createdSessionKeys.length > 0) {
      const entry = createdSessionKeys.pop();
      if (entry) {
        clearPaymentIntentKey(entry.orderId, entry.provider, entry.key);
      }
    }
  });

  describe("parseWaiverRequiredError", () => {
    it("extracts missingSubOrders from backend 409 WaiverAcceptanceRequiredResponse", () => {
      const waivers: MissingWaiverSubOrder[] = [
        {
          subOrderId: "sub-1",
          serviceName: "Dù bay Mỹ Khê",
          waiverVersion: 2,
          waiverContent: "Người tham gia mặc áo phao trong suốt lượt bay.",
          contentLanguage: "vi",
        },
      ];
      const err = {
        response: {
          status: 409,
          data: {
            code: "WAIVER_ACCEPTANCE_REQUIRED",
            message: "Safety waiver required",
            orderId: "ord-1",
            missingSubOrders: waivers,
          },
        },
      };

      const vi = parseWaiverRequiredError(err, false);
      assert.equal(vi.kind, "waivers");
      if (vi.kind === "waivers") {
        assert.deepEqual(vi.waivers, waivers);
        assert.equal(
          vi.message,
          "Vui lòng đọc và xác nhận cam kết an toàn bên dưới để tiếp tục thanh toán."
        );
      }

      const en = parseWaiverRequiredError(err, true);
      assert.equal(en.kind, "waivers");
      if (en.kind === "waivers") {
        assert.equal(
          en.message,
          "Please review and accept the safety waiver below to proceed with payment."
        );
      }
    });

    it("supports errorCode + missingWaivers alias fields", () => {
      const waivers: MissingWaiverSubOrder[] = [
        { subOrderId: "sub-2", serviceName: "Lặn ngắm san hô" },
      ];
      const parsed = parseWaiverRequiredError(
        {
          response: {
            status: 409,
            data: {
              errorCode: "WAIVER_ACCEPTANCE_REQUIRED",
              missingWaivers: waivers,
            },
          },
        },
        false
      );

      assert.equal(parsed.kind, "waivers");
      if (parsed.kind === "waivers") {
        assert.deepEqual(parsed.waivers, waivers);
      }
    });

    it("returns fallback-hint when 409 WAIVER_ACCEPTANCE_REQUIRED omits sub-orders", () => {
      const payload = {
        response: {
          status: 409,
          data: {
            code: "WAIVER_ACCEPTANCE_REQUIRED",
            missingSubOrders: [],
          },
        },
      };

      const vi = parseWaiverRequiredError(payload, false);
      assert.deepEqual(vi, {
        kind: "fallback-hint",
        message: "Vui lòng xác nhận cam kết an toàn trong chi tiết đơn hàng trước khi thanh toán.",
      });

      const en = parseWaiverRequiredError(payload, true);
      assert.deepEqual(en, {
        kind: "fallback-hint",
        message: "Please accept the safety waiver in your order details before paying.",
      });
    });

    it("returns other error kind with backend message or fallback for non-waiver errors", () => {
      const conflictOther = parseWaiverRequiredError(
        {
          response: {
            status: 409,
            data: {
              code: "PAYMENT_ATTEMPT_CLOSED",
              message: "Phiên thanh toán trước đã đóng.",
            },
          },
        },
        false
      );
      assert.deepEqual(conflictOther, {
        kind: "other",
        message: "Phiên thanh toán trước đã đóng.",
      });

      const serverErr = parseWaiverRequiredError({ response: { status: 500, data: {} } }, true);
      assert.deepEqual(serverErr, {
        kind: "other",
        message: "Unable to open payment gateway.",
      });
    });
  });

  describe("executeContinuePayment", () => {
    it("captures 409 WAIVER_ACCEPTANCE_REQUIRED without clearing cart or redirecting", async () => {
      const missingSubOrders: MissingWaiverSubOrder[] = [
        { subOrderId: "sub-a", serviceName: "Mô tô nước", waiverVersion: 3, contentLanguage: "vi" },
        { subOrderId: "sub-b", serviceName: "Chèo SUP" },
      ];
      let cleared = 0;
      const redirects: string[] = [];

      const result = await executeContinuePayment(
        {
          orderId: "ord-1",
          provider: "VNPAY",
          initialActiveProvider: null,
          pendingWaivers: [],
          waiverChecked: false,
          isEn: false,
        },
        {
          acceptSubOrderWaiver: async () => {
            throw new Error("Should not accept waivers before 409 prompt");
          },
          getOrderPaymentStatus: async () => makeOpenStatus(),
          continuePayment: async () => {
            throw {
              response: {
                status: 409,
                data: {
                  code: "WAIVER_ACCEPTANCE_REQUIRED",
                  missingSubOrders,
                },
              },
            };
          },
          clearCart: () => {
            cleared += 1;
          },
          redirectToUrl: (url) => {
            redirects.push(url);
          },
        }
      );

      assert.equal(result.status, "waiver-required");
      if (result.status === "waiver-required") {
        assert.deepEqual(result.waivers, missingSubOrders);
        assert.equal(result.waiversAccepted, false);
      }
      assert.equal(cleared, 0);
      assert.deepEqual(redirects, []);
    });

    it("blocks submission with validation-error if waivers are pending and unchecked", async () => {
      let apiCalls = 0;
      const result = await executeContinuePayment(
        {
          orderId: "ord-1",
          provider: "VNPAY",
          pendingWaivers: [{ subOrderId: "sub-a" }],
          waiverChecked: false,
          isEn: true,
        },
        {
          acceptSubOrderWaiver: async () => {
            apiCalls += 1;
          },
          getOrderPaymentStatus: async () => {
            apiCalls += 1;
            return makeOpenStatus();
          },
          continuePayment: async () => {
            apiCalls += 1;
            return { paymentId: "p1", orderId: "ord-1", provider: "VNPAY", amount: 1000, status: "PENDING" };
          },
          clearCart: () => {
            apiCalls += 1;
          },
          redirectToUrl: () => {
            apiCalls += 1;
          },
        }
      );

      assert.deepEqual(result, {
        status: "validation-error",
        message: "Please confirm that you agree to the safety waiver before proceeding.",
      });
      assert.equal(apiCalls, 0);
    });

    it("accepts each missing waiver, retries payment, clears cart, and redirects on URL", async () => {
      const acceptedCalls: Array<{ subOrderId: string; request: AcceptSubOrderWaiverRequest }> = [];
      const callSequence: string[] = [];
      const redirects: string[] = [];

      const result = await executeContinuePayment(
        {
          orderId: "ord-1",
          provider: "VNPAY",
          initialActiveProvider: null,
          pendingWaivers: [
            { subOrderId: "sub-a", waiverVersion: 4, contentLanguage: "en" },
            { subOrderId: "sub-b" },
          ],
          waiverChecked: true,
          isEn: false,
        },
        {
          acceptSubOrderWaiver: async (subOrderId, request) => {
            acceptedCalls.push({ subOrderId, request });
            callSequence.push(`accept:${subOrderId}`);
          },
          getOrderPaymentStatus: async () => {
            callSequence.push("status");
            return makeOpenStatus();
          },
          continuePayment: async () => {
            callSequence.push("continuePayment");
            return {
              paymentId: "pay-1",
              orderId: "ord-1",
              provider: "VNPAY",
              amount: 650000,
              status: "PENDING",
              paymentUrl: "https://pay.example.com/vnpay/checkout", // taste-skill-ignore
            };
          },
          clearCart: () => {
            callSequence.push("clearCart");
          },
          redirectToUrl: (url) => {
            callSequence.push("redirect");
            redirects.push(url);
          },
        }
      );

      assert.deepEqual(acceptedCalls, [
        { subOrderId: "sub-a", request: { accepted: true, version: 4, language: "EN" } },
        { subOrderId: "sub-b", request: { accepted: true, version: 1, language: "VI" } },
      ]);
      assert.equal(callSequence.indexOf("status") > callSequence.indexOf("accept:sub-b"), true);
      assert.deepEqual(callSequence.slice(-3), ["continuePayment", "clearCart", "redirect"]);
      assert.equal(result.status, "redirected");
      if (result.status === "redirected") {
        assert.equal(result.waiversAccepted, true);
        assert.equal(result.url, "https://pay.example.com/vnpay/checkout"); // taste-skill-ignore
      }
      assert.deepEqual(redirects, ["https://pay.example.com/vnpay/checkout"]); // taste-skill-ignore
    });

    it("rejects mid-flight activeProvider change and invalid redirect URLs", async () => {
      let continued = 0;
      let cleared = 0;
      const changedProvider = await executeContinuePayment(
        {
          orderId: "ord-1",
          provider: "MOMO",
          initialActiveProvider: "VNPAY",
          pendingWaivers: [],
          waiverChecked: false,
          isEn: false,
        },
        {
          acceptSubOrderWaiver: async () => {},
          getOrderPaymentStatus: async () => makeOpenStatus({ activeProvider: "PAYOS" }),
          continuePayment: async () => {
            continued += 1;
            return { paymentId: "p1", orderId: "ord-1", provider: "MOMO", amount: 1000, status: "PENDING" };
          },
          clearCart: () => {
            cleared += 1;
          },
          redirectToUrl: () => {},
        }
      );

      assert.equal(changedProvider.status, "error");
      assert.equal(continued, 0);
      assert.equal(cleared, 0);

      const redirects: string[] = [];
      const badUrl = await executeContinuePayment(
        {
          orderId: "ord-1",
          provider: "VNPAY",
          initialActiveProvider: null,
          pendingWaivers: [],
          waiverChecked: false,
          isEn: true,
        },
        {
          acceptSubOrderWaiver: async () => {},
          getOrderPaymentStatus: async () => makeOpenStatus(),
          continuePayment: async () => ({
            paymentId: "p1",
            orderId: "ord-1",
            provider: "VNPAY",
            amount: 1000,
            status: "PENDING",
            paymentUrl: "javascript:alert(1)",
          }),
          clearCart: () => {
            cleared += 1;
          },
          redirectToUrl: (url) => {
            redirects.push(url);
          },
        }
      );

      assert.equal(badUrl.status, "error");
      if (badUrl.status === "error") {
        assert.equal(badUrl.message, "Could not receive payment link.");
      }
      assert.equal(cleared, 0);
      assert.deepEqual(redirects, []);
    });
  });

  describe("paymentService.continuePayment integration with Idempotency-Key", () => {
    it("retains Idempotency-Key across 409 WAIVER_ACCEPTANCE_REQUIRED and clears it after paymentUrl", async () => {
      const orderId = "ord-waiver-idempotency";
      const capturedKeys: string[] = [];
      let attempt = 0;

      apiClient.defaults.adapter = (async (config) => {
        attempt += 1;
        const headers = config.headers as Record<string, string | undefined>;
        const key = String(headers["Idempotency-Key"] ?? "");
        capturedKeys.push(key);

        if (attempt === 1) {
          throw makeAxiosError(config, 409, {
            code: "WAIVER_ACCEPTANCE_REQUIRED",
            orderId,
            missingSubOrders: [{ subOrderId: "sub-1", serviceName: "Dù bay" }],
          });
        }

        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config,
          data: {
            paymentId: "pay-1",
            orderId,
            provider: "VNPAY",
            amount: 500000,
            status: "PENDING",
            paymentUrl: "https://sandbox.vnpay.vn/pay/123",
          },
        };
      }) as AxiosAdapter;

      const status = makeOpenStatus({ orderId });

      await assert.rejects(
        () => paymentService.continuePayment(orderId, { provider: "VNPAY" }, status),
        (err: AxiosError) => err.response?.status === 409
      );

      const intent = await paymentService.continuePayment(orderId, { provider: "VNPAY" }, status);
      assert.equal(intent.paymentUrl, "https://sandbox.vnpay.vn/pay/123");
      assert.equal(capturedKeys.length, 2);
      assert.ok(capturedKeys[0].length > 0);
      assert.equal(capturedKeys[1], capturedKeys[0]);

      const nextKey = getPaymentIntentKey(orderId, "VNPAY");
      createdSessionKeys.push({ orderId, provider: "VNPAY", key: nextKey });
      assert.notEqual(nextKey, capturedKeys[0]);
    });

    it("calls switch-provider endpoint when switching away from activeProvider", async () => {
      const orderId = "ord-switch-provider";
      let requestedUrl = "";

      apiClient.defaults.adapter = (async (config) => {
        requestedUrl = String(config.url ?? "");
        const headers = config.headers as Record<string, string | undefined>;
        const key = String(headers["Idempotency-Key"] ?? "");
        if (key) {
          createdSessionKeys.push({ orderId, provider: "MOMO", key });
        }
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config,
          data: {
            paymentId: "pay-2",
            orderId,
            provider: "MOMO",
            amount: 500000,
            status: "PENDING",
            paymentUrl: "https://payment.momo.vn/pay/456",
          },
        };
      }) as AxiosAdapter;

      await paymentService.continuePayment(
        orderId,
        { provider: "MOMO" },
        makeOpenStatus({ orderId, activeProvider: "VNPAY" })
      );

      assert.equal(requestedUrl, `/payments/${orderId}/switch-provider`);
    });
  });

  describe("ContinuePaymentWaiverPanel & UI state helpers", () => {
    it("renders nothing when there are no pending waivers", () => {
      const html = renderToStaticMarkup(
        React.createElement(ContinuePaymentWaiverPanel, {
          pendingWaivers: [],
          waiverChecked: false,
          isEn: false,
          onToggle: () => {},
        })
      );
      assert.equal(html, "");
    });

    it("renders custom and fallback VI/EN waiver copy and checkbox state", () => {
      const viHtml = renderToStaticMarkup(
        React.createElement(ContinuePaymentWaiverPanel, {
          pendingWaivers: [
            {
              subOrderId: "sub-1",
              serviceName: "Jetski Bãi Nam",
              waiverContent: "Tuân thủ vùng an toàn ven bờ.",
            },
            {
              subOrderId: "sub-2",
              serviceName: "Chèo Kayak",
              waiverContent: "   ",
            },
          ],
          waiverChecked: false,
          isEn: false,
          onToggle: () => {},
        })
      );

      assert.ok(viHtml.includes("Cam kết an toàn trải nghiệm biển"));
      assert.ok(viHtml.includes("Jetski Bãi Nam"));
      assert.ok(viHtml.includes("Tuân thủ vùng an toàn ven bờ."));
      assert.ok(viHtml.includes("Chèo Kayak"));
      assert.ok(
        viHtml.includes(
          "Tôi cam kết đủ điều kiện sức khỏe, mặc áo phao cứu sinh và tuân thủ hướng dẫn an toàn của đơn vị vận hành."
        )
      );
      assert.ok(viHtml.includes('href="/policy/waiver"'));
      assert.ok(
        viHtml.replace(/<[^>]+>/g, "").includes("Tôi đã đọc và đồng ý với cam kết an toàn biển ở trên.")
      );
      assert.doesNotMatch(viHtml, /<input[^>]*checked/);

      const enHtml = renderToStaticMarkup(
        React.createElement(ContinuePaymentWaiverPanel, {
          pendingWaivers: [{ subOrderId: "sub-3", serviceName: "Parasailing" }],
          waiverChecked: true,
          isEn: true,
          onToggle: () => {},
        })
      );

      assert.ok(enHtml.includes("Marine Safety Waiver"));
      assert.ok(enHtml.includes("Parasailing"));
      assert.ok(
        enHtml.includes(
          "I confirm that I meet the health and safety requirements and agree to follow instructor and life-saving equipment rules."
        )
      );
      assert.ok(enHtml.includes('href="/policy/waiver"'));
      assert.ok(
        enHtml.replace(/<[^>]+>/g, "").includes("I have read and agree to the marine safety waiver above.")
      );
      assert.match(enHtml, /<input[^>]*checked/);
    });

    it("computes primary CTA disabled state and labels correctly", () => {
      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: false,
          pendingWaiversCount: 1,
          waiverChecked: false,
          switching: false,
          isEn: false,
        }),
        { disabled: true, label: "Xác nhận & Thanh toán" }
      );

      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: false,
          pendingWaiversCount: 1,
          waiverChecked: true,
          switching: false,
          isEn: true,
        }),
        { disabled: false, label: "Accept Waiver & Pay" }
      );

      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "MOMO",
          submitting: false,
          pendingWaiversCount: 0,
          waiverChecked: false,
          switching: true,
          isEn: false,
        }),
        { disabled: false, label: "Đổi cổng và thanh toán" }
      );

      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: true,
          pendingWaiversCount: 0,
          waiverChecked: false,
          switching: false,
          isEn: true,
        }),
        { disabled: true, label: "Checking…" }
      );

      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: false,
          pendingWaiversCount: 0,
          waiverChecked: false,
          switching: false,
          isEn: false,
        }),
        { disabled: false, label: "Tiếp tục thanh toán" }
      );
    });

    it("resolves closed messages for expired, paid, and open orders", () => {
      assert.equal(
        getContinuePaymentClosedMessage(makeOpenStatus({ isExpired: true }), false),
        "Đơn hàng đã hết hạn thanh toán."
      );
      assert.equal(
        getContinuePaymentClosedMessage(
          makeOpenStatus({ orderStatus: "PAID", paymentStatus: "PAID" }),
          true
        ),
        "This order has already been processed. Please refresh order history."
      );
      assert.equal(getContinuePaymentClosedMessage(makeOpenStatus(), false), "");
    });

    it("disables submit button while checking weather or when blocked by RED weather", () => {
      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: false,
          pendingWaiversCount: 0,
          waiverChecked: false,
          switching: false,
          isEn: false,
          weatherChecking: true,
        }),
        { disabled: true, label: "Đang kiểm tra thời tiết…" }
      );

      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: false,
          pendingWaiversCount: 0,
          waiverChecked: false,
          switching: false,
          isEn: false,
          weatherBlocked: true,
        }),
        { disabled: true, label: "Tạm khóa do thời tiết xấu" }
      );

      assert.deepEqual(
        getContinuePaymentActionState({
          provider: "VNPAY",
          submitting: false,
          pendingWaiversCount: 0,
          waiverChecked: false,
          switching: false,
          isEn: true,
          weatherBlocked: true,
        }),
        { disabled: true, label: "Unavailable due to weather" }
      );
    });

    it("blocks executeContinuePayment before calling continuePayment when weather check returns RED", async () => {
      let calledPayment = 0;
      let cleared = 0;
      const result = await executeContinuePayment(
        {
          orderId: "ord-red",
          provider: "VNPAY",
          pendingWaivers: [],
          waiverChecked: false,
          isEn: false,
        },
        {
          acceptSubOrderWaiver: async () => undefined,
          getOrderPaymentStatus: async () => makeOpenStatus(),
          continuePayment: async () => {
            calledPayment += 1;
            return {
              paymentId: "pay-red",
              orderId: "ord-red",
              provider: "VNPAY",
              amount: 650000,
              status: "PENDING",
              paymentUrl: "https://pay.example/redirect",
            };
          },
          checkWeatherBeforePayment: async () => ({
            blocked: true,
            message: "Sóng vượt ngưỡng",
          }),
          clearCart: () => {
            cleared += 1;
          },
          redirectToUrl: () => undefined,
        }
      );

      assert.deepEqual(result, {
        status: "error",
        waiversAccepted: false,
        message: "Sóng vượt ngưỡng",
      });
      assert.equal(calledPayment, 0);
      assert.equal(cleared, 0);
    });

    it("allows executeContinuePayment to continue and redirect when weather check is not blocked", async () => {
      const redirects: string[] = [];
      let cleared = 0;
      const result = await executeContinuePayment(
        {
          orderId: "ord-ok",
          provider: "VNPAY",
          pendingWaivers: [],
          waiverChecked: false,
          isEn: false,
        },
        {
          acceptSubOrderWaiver: async () => undefined,
          getOrderPaymentStatus: async () => makeOpenStatus(),
          continuePayment: async () => ({
            paymentId: "pay-ok",
            orderId: "ord-ok",
            provider: "VNPAY",
            amount: 650000,
            status: "PENDING",
            paymentUrl: "https://pay.example/ok",
          }),
          checkWeatherBeforePayment: async () => ({ blocked: false }),
          clearCart: () => {
            cleared += 1;
          },
          redirectToUrl: (url) => {
            redirects.push(url);
          },
        }
      );

      assert.equal(result.status, "redirected");
      assert.equal(cleared, 1);
      assert.deepEqual(redirects, ["https://pay.example/ok"]);
    });
  });
});
