import type { OrderPaymentStatusResponse, PaymentProviderType } from "../types/order";

export type PendingOrderResolution = "active" | "expired" | "paid";

export function classifyPendingOrderStatus(
  status: Pick<OrderPaymentStatusResponse, "orderStatus" | "paymentStatus" | "isExpired">
): PendingOrderResolution {
  if (
    status.paymentStatus === "PAID" ||
    status.orderStatus === "PAID" ||
    status.orderStatus === "PARTIALLY_COMPLETED" ||
    status.orderStatus === "COMPLETED"
  ) {
    return "paid";
  }
  if (status.orderStatus === "CANCELLED" || status.isExpired) {
    return "expired";
  }
  return "active";
}

interface PendingOrder {
  id: string;
  provider: PaymentProviderType;
}

interface PurchasedItem {
  id: string;
  quantity: number;
}

const unavailableStorage = new Map<string, string | null>();

function read(key: string) {
  if (unavailableStorage.has(key)) return unavailableStorage.get(key) ?? null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
    unavailableStorage.delete(key);
  } catch {
    unavailableStorage.set(key, value);
  }
}

export function getPendingOrder(key: string): PendingOrder | null {
  const saved = read(key);
  try {
    const order = saved ? JSON.parse(saved) as PendingOrder | null : null;
    return typeof order?.id === "string" && typeof order.provider === "string" ? order : null;
  } catch {
    return null;
  }
}

export function savePendingOrder(key: string, order: PendingOrder | null) {
  write(key, order ? JSON.stringify(order) : null);
}

export function getSavedHoldId(key: string): string | null {
  const saved = read(key)?.trim();
  return saved ? saved : null;
}

export function saveHoldId(key: string, holdId: string | null) {
  write(key, holdId);
}

export interface ComparableHoldItem {
  slotId: string;
  quantity: number;
  optionId?: string | null;
  participantsCount?: number | null;
}

function holdItemMatchKey(item: ComparableHoldItem): string {
  const opt = item.optionId ?? "";
  const pax = item.participantsCount ?? item.quantity;
  return `${item.slotId}:${opt}:${item.quantity}:${pax}`;
}

export interface MatchedHoldCartResult<
  THold extends ComparableHoldItem,
  TCart extends ComparableHoldItem & { id: string }
> {
  entries: Array<{ holdItem: THold; matchedCartItem: TCart | null }>;
  matchedCartItemIds: Set<string>;
}

export function matchHoldItemsToCart<
  THold extends ComparableHoldItem,
  TCart extends ComparableHoldItem & { id: string }
>(
  holdItems: ReadonlyArray<THold>,
  cartItems: ReadonlyArray<TCart>,
  alreadyMatchedIds: ReadonlySet<string> = new Set()
): MatchedHoldCartResult<THold, TCart> {
  const usedIds = new Set(alreadyMatchedIds);
  const matchedCartItemIds = new Set<string>();
  const entries = holdItems.map((holdItem) => {
    const targetKey = holdItemMatchKey(holdItem);
    const match =
      cartItems.find(
        (cartItem) => !usedIds.has(cartItem.id) && holdItemMatchKey(cartItem) === targetKey
      ) ?? null;
    if (match) {
      usedIds.add(match.id);
      matchedCartItemIds.add(match.id);
    }
    return { holdItem, matchedCartItem: match };
  });
  return { entries, matchedCartItemIds };
}

export function doesHoldMatchCartItems(
  holdItems: ReadonlyArray<ComparableHoldItem>,
  cartItems: ReadonlyArray<ComparableHoldItem>
): boolean {
  if (holdItems.length === 0 || holdItems.length !== cartItems.length) {
    return false;
  }
  const normalize = (items: ReadonlyArray<ComparableHoldItem>) =>
    items.map(holdItemMatchKey).sort();
  const a = normalize(holdItems);
  const b = normalize(cartItems);
  return a.every((entry, idx) => entry === b[idx]);
}

export function getPaymentIntentKey(orderId: string, provider: PaymentProviderType) {
  const storageKey = `danasea_checkout_intent:${orderId}:${provider}`;
  const pending = read(storageKey);
  if (pending) return pending;
  const key = globalThis.crypto?.randomUUID?.() ?? `pay-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  write(storageKey, key);
  return key;
}

export function clearPaymentIntentKey(orderId: string, provider: PaymentProviderType, key: string) {
  const storageKey = `danasea_checkout_intent:${orderId}:${provider}`;
  if (read(storageKey) === key) write(storageKey, null);
}

export function savePurchasedItems(paymentId: string, items: PurchasedItem[]) {
  write(`danasea_checkout_cart:${paymentId}`, JSON.stringify(items));
}

export function takePurchasedItems(paymentId: string): PurchasedItem[] {
  const key = `danasea_checkout_cart:${paymentId}`;
  const saved = read(key);
  if (!saved) return [];
  write(key, null);
  try {
    const items: unknown = JSON.parse(saved);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}
