import type { CartItem } from '../../../store/useCartStore';
import type {
  DiscountPreviewResponse,
  PublicDiscountCodePageResponse,
  PublicDiscountCodeResponse,
} from '../../../types/order';

export function formatVndInt(amount?: number | null): string {
  return Math.round(amount ?? 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 });
}

export function unwrapPublicPlatformVouchers(
  payload: PublicDiscountCodePageResponse | PublicDiscountCodeResponse[] | null | undefined
): PublicDiscountCodeResponse[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return Array.isArray(payload?.content) ? payload.content : [];
}

export interface CheckoutPricingInput {
  rawTotal: number;
  isBookingMode: boolean;
  items: Pick<CartItem, 'flashSaleId' | 'originalUnitPrice' | 'unitPrice' | 'quantity'>[];
  discountPreview: DiscountPreviewResponse | null;
}

export interface CheckoutPricingSummary {
  cartFlashSaleSaving: number;
  allCartItemsAreFlashSale: boolean;
  discountAmount: number;
  flashSaleDiscountAmount: number;
  preFlashSaleTotal: number;
  finalTotal: number;
}

export function computeCheckoutPricing({
  rawTotal,
  isBookingMode,
  items,
  discountPreview,
}: CheckoutPricingInput): CheckoutPricingSummary {
  const cartFlashSaleSaving = !isBookingMode
    ? items.reduce((sum, item) => {
        if (item.originalUnitPrice != null && item.originalUnitPrice > item.unitPrice) {
          return sum + (item.originalUnitPrice - item.unitPrice) * item.quantity;
        }
        return sum;
      }, 0)
    : 0;
  const allCartItemsAreFlashSale =
    !isBookingMode && items.length > 0 && items.every((item) => Boolean(item.flashSaleId));
  const discountAmount =
    discountPreview?.voucherDiscountAmount ?? discountPreview?.totalDiscountAmount ?? 0;
  const flashSaleDiscountAmount =
    discountPreview?.flashSaleDiscountAmount ?? cartFlashSaleSaving;
  const preFlashSaleTotal =
    discountPreview?.preFlashSaleTotalAmount ?? rawTotal + cartFlashSaleSaving;
  const finalTotal = Math.max(0, rawTotal - discountAmount);

  return {
    cartFlashSaleSaving,
    allCartItemsAreFlashSale,
    discountAmount,
    flashSaleDiscountAmount,
    preFlashSaleTotal,
    finalTotal,
  };
}

export function isPlatformVoucherDisabled(
  voucher: Pick<PublicDiscountCodeResponse, 'remainingUserUses'>,
  allCartItemsAreFlashSale: boolean
): { exhausted: boolean; disabled: boolean } {
  const exhausted = voucher.remainingUserUses === 0;
  return {
    exhausted,
    disabled: exhausted || allCartItemsAreFlashSale,
  };
}
