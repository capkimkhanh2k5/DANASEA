import type { HttpRequestError } from "../../../types/http";
import type {
  AcceptSubOrderWaiverRequest,
  CreatePaymentIntentRequest,
  OrderPaymentStatusResponse,
  PaymentIntentResponse,
  PaymentProviderType,
  PaymentWindowResponse,
} from "../../../types/order";

export interface MissingWaiverSubOrder {
  subOrderId: string;
  serviceName?: string;
  waiverVersion?: number;
  waiverContent?: string;
  contentLanguage?: string;
}

export type ParsedContinuePaymentError =
  | { kind: "waivers"; waivers: MissingWaiverSubOrder[]; message: string }
  | { kind: "fallback-hint"; message: string }
  | { kind: "other"; message: string };

export interface ExecuteContinuePaymentParams {
  orderId: string;
  provider: PaymentProviderType;
  initialActiveProvider?: PaymentProviderType | null;
  pendingWaivers: MissingWaiverSubOrder[];
  waiverChecked: boolean;
  isEn: boolean;
}

export interface ContinuePaymentDeps {
  acceptSubOrderWaiver: (
    subOrderId: string,
    request: AcceptSubOrderWaiverRequest
  ) => Promise<unknown>;
  getOrderPaymentStatus: (orderId: string) => Promise<OrderPaymentStatusResponse>;
  continuePayment: (
    orderId: string,
    request: CreatePaymentIntentRequest,
    status: OrderPaymentStatusResponse
  ) => Promise<PaymentIntentResponse | PaymentWindowResponse>;
  checkWeatherBeforePayment?: () => Promise<{ blocked: boolean; message?: string }>;
  clearCart: () => void;
  redirectToUrl: (url: string) => void;
}

export type ExecuteContinuePaymentResult =
  | { status: "validation-error"; message: string }
  | {
      status: "redirected";
      url: string;
      currentStatus: OrderPaymentStatusResponse;
      waiversAccepted: boolean;
    }
  | {
      status: "waiver-required";
      waivers: MissingWaiverSubOrder[];
      message: string;
      currentStatus?: OrderPaymentStatusResponse;
      waiversAccepted: boolean;
    }
  | {
      status: "error";
      message: string;
      currentStatus?: OrderPaymentStatusResponse;
      waiversAccepted: boolean;
    };

type WaiverErrorShape = HttpRequestError & {
  response?: {
    status?: number;
    data?: {
      code?: string;
      errorCode?: string;
      message?: string;
      missingSubOrders?: MissingWaiverSubOrder[];
      missingWaivers?: MissingWaiverSubOrder[];
    };
  };
};

/** Classifies payment submission errors, extracting inline safety waivers on 409 responses. */
export function parseWaiverRequiredError(
  caught: unknown,
  isEn: boolean
): ParsedContinuePaymentError {
  const failure = (caught && typeof caught === "object" ? caught : {}) as WaiverErrorShape;
  const data = failure.response?.data;
  const code = data?.code || data?.errorCode;
  const missingWaivers = data?.missingSubOrders ?? data?.missingWaivers;

  if (failure.response?.status === 409 && code === "WAIVER_ACCEPTANCE_REQUIRED") {
    if (Array.isArray(missingWaivers) && missingWaivers.length > 0) {
      return {
        kind: "waivers",
        waivers: missingWaivers,
        message: isEn
          ? "Please review and accept the safety waiver below to proceed with payment."
          : "Vui lòng đọc và xác nhận cam kết an toàn bên dưới để tiếp tục thanh toán.",
      };
    }
    return {
      kind: "fallback-hint",
      message: isEn
        ? "Please accept the safety waiver in your order details before paying."
        : "Vui lòng xác nhận cam kết an toàn trong chi tiết đơn hàng trước khi thanh toán.",
    };
  }

  return {
    kind: "other",
    message:
      data?.message ||
      (typeof failure.message === "string" && failure.message) ||
      (isEn ? "Unable to open payment gateway." : "Không thể mở cổng thanh toán."),
  };
}

/** Returns a blocking closure message when an order can no longer be paid. */
export function getContinuePaymentClosedMessage(
  status: OrderPaymentStatusResponse | undefined,
  isEn: boolean
): string {
  if (status?.isExpired) {
    return isEn
      ? "Payment window has expired for this booking."
      : "Đơn hàng đã hết hạn thanh toán.";
  }
  if (
    status &&
    (status.orderStatus !== "PENDING_PAYMENT" || status.paymentStatus !== "UNPAID")
  ) {
    return isEn
      ? "This order has already been processed. Please refresh order history."
      : "Đơn hàng đã được xử lý. Vui lòng tải lại danh sách đơn để xem trạng thái.";
  }
  return "";
}

/** Computes the primary submit button disabled state and label across waiver/switching states. */
export function getContinuePaymentActionState(params: {
  provider?: PaymentProviderType;
  submitting: boolean;
  pendingWaiversCount: number;
  waiverChecked: boolean;
  switching: boolean;
  isEn: boolean;
  weatherChecking?: boolean;
  weatherBlocked?: boolean;
}): { disabled: boolean; label: string } {
  const {
    provider,
    submitting,
    pendingWaiversCount,
    waiverChecked,
    switching,
    isEn,
    weatherChecking = false,
    weatherBlocked = false,
  } = params;
  const disabled =
    !provider ||
    submitting ||
    weatherChecking ||
    weatherBlocked ||
    (pendingWaiversCount > 0 && !waiverChecked);
  const label = weatherBlocked
    ? isEn
      ? "Unavailable due to weather"
      : "Tạm khóa do thời tiết xấu"
    : weatherChecking
      ? isEn
        ? "Checking weather…"
        : "Đang kiểm tra thời tiết…"
      : submitting
        ? isEn
          ? "Checking…"
          : "Đang kiểm tra…"
        : pendingWaiversCount > 0
          ? isEn
            ? "Accept Waiver & Pay"
            : "Xác nhận & Thanh toán"
          : switching
            ? isEn
              ? "Switch Gateway & Pay"
              : "Đổi cổng và thanh toán"
            : isEn
              ? "Continue to Payment"
              : "Tiếp tục thanh toán";

  return { disabled, label };
}

/** Orchestrates waiver acceptance, fresh status verification, gateway creation, and redirect. */
export async function executeContinuePayment(
  params: ExecuteContinuePaymentParams,
  deps: ContinuePaymentDeps
): Promise<ExecuteContinuePaymentResult> {
  const {
    orderId,
    provider,
    initialActiveProvider,
    pendingWaivers,
    waiverChecked,
    isEn,
  } = params;

  if (pendingWaivers.length > 0 && !waiverChecked) {
    return {
      status: "validation-error",
      message: isEn
        ? "Please confirm that you agree to the safety waiver before proceeding."
        : "Vui lòng đánh dấu đồng ý cam kết an toàn trước khi thanh toán.",
    };
  }

  let currentStatus: OrderPaymentStatusResponse | undefined;
  let waiversAccepted = false;

  try {
    if (deps.checkWeatherBeforePayment) {
      const weatherCheck = await deps.checkWeatherBeforePayment();
      if (weatherCheck.blocked) {
        return {
          status: "error",
          waiversAccepted: false,
          message:
            weatherCheck.message ||
            (isEn
              ? "Payment blocked due to unsafe marine weather."
              : "Tạm khóa thanh toán do điều kiện thời tiết biển không an toàn."),
        };
      }
    }

    if (pendingWaivers.length > 0 && waiverChecked) {
      await Promise.all(
        pendingWaivers.map((mw) =>
          deps.acceptSubOrderWaiver(mw.subOrderId, {
            accepted: true,
            version: mw.waiverVersion ?? 1,
            language: (mw.contentLanguage || (isEn ? "EN" : "VI")).toUpperCase(),
          })
        )
      );
      waiversAccepted = true;
    }

    currentStatus = await deps.getOrderPaymentStatus(orderId);
    if (
      currentStatus.activeProvider &&
      currentStatus.activeProvider !== provider &&
      currentStatus.activeProvider !== initialActiveProvider
    ) {
      return {
        status: "error",
        currentStatus,
        waiversAccepted,
        message: isEn
          ? "The active payment method has changed. Please review your selection before switching gateways."
          : "Phương thức đang giữ giao dịch đã thay đổi. Vui lòng kiểm tra lựa chọn trước khi đổi cổng.",
      };
    }

    const intent = await deps.continuePayment(orderId, { provider }, currentStatus);
    const url = intent.paymentUrl || intent.paymentReference;
    if (!url || !/^https?:\/\//.test(url)) {
      return {
        status: "error",
        currentStatus,
        waiversAccepted,
        message: isEn ? "Could not receive payment link." : "Không nhận được liên kết thanh toán.",
      };
    }

    deps.clearCart();
    deps.redirectToUrl(url);
    return {
      status: "redirected",
      url,
      currentStatus,
      waiversAccepted,
    };
  } catch (caught) {
    const parsed = parseWaiverRequiredError(caught, isEn);
    if (parsed.kind === "waivers") {
      return {
        status: "waiver-required",
        waivers: parsed.waivers,
        message: parsed.message,
        currentStatus,
        waiversAccepted,
      };
    }
    return {
      status: "error",
      message: parsed.message,
      currentStatus,
      waiversAccepted,
    };
  }
}
