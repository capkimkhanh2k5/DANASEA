import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useLanguageStore } from './useLanguageStore';
import { useAuthStore } from './useAuthStore';

export interface CartItem {
  id: string; // unique cart item id
  serviceId: string;
  vendorId?: string;
  slotId: string;
  optionId?: string;
  flashSaleId?: string;
  originalUnitPrice?: number;
  quantity: number;
  participantsCount?: number;
  pricingUnit?: string;
  maxPaxPerPackage?: number;
  maxCapacity?: number;
  unitPrice: number;
  // Denormalized data for UI display
  serviceName: string;
  serviceNameEn?: string;
  optionName?: string;
  thumbnailUrl: string;
  date: string;
  timeSlot: string;
  selectedDate?: string;
  locationName?: string;
  vendorName?: string;
}

export function formatCartItemTitle(
  item: Pick<CartItem, 'serviceName' | 'serviceNameEn' | 'optionName' | 'optionId'>,
  localizedServiceName: string | undefined,
  isEn: boolean
): string {
  const cleanLocalized = localizedServiceName?.trim();
  if (cleanLocalized) {
    const explicitOption = item.optionName?.trim();
    if (explicitOption) {
      return `${cleanLocalized} (${explicitOption})`;
    }
    if (item.optionId && item.serviceName) {
      const suffixMatch = item.serviceName.match(/(\s\([^()]+\))$/);
      if (suffixMatch) {
        return `${cleanLocalized}${suffixMatch[1]}`;
      }
    }
    return cleanLocalized;
  }
  return (isEn && item.serviceNameEn) ? item.serviceNameEn : item.serviceName;
}

export function isCartItemExpired(item: { date?: string; selectedDate?: string; timeSlot?: string }): boolean {
  const dateStr = item.selectedDate || item.date;
  if (!dateStr) return false;

  let year: number;
  let month: number;
  let day: number;

  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const parts = dateStr.slice(0, 10).split('-').map(Number);
    year = parts[0];
    month = parts[1] - 1;
    day = parts[2];
  } else if (/^\d{2}\/\d{2}\/\d{4}/.test(dateStr)) {
    const parts = dateStr.slice(0, 10).split('/').map(Number);
    day = parts[0];
    month = parts[1] - 1;
    year = parts[2];
  } else {
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) return false;
    year = parsed.getFullYear();
    month = parsed.getMonth();
    day = parsed.getDate();
  }

  // Parse start time (e.g. "05:30:00 - 07:30:00" -> 05:30)
  let hour = 23;
  let minute = 59;
  if (item.timeSlot) {
    const match = item.timeSlot.match(/^(\d{1,2}):(\d{2})/);
    if (match) {
      hour = parseInt(match[1], 10);
      minute = parseInt(match[2], 10);
    }
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const slotStartMs = Date.parse(
    `${year}-${pad(month + 1)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+07:00`
  );
  if (Number.isNaN(slotStartMs)) return false;
  return slotStartMs <= Date.now();
}

interface CartState {
  items: CartItem[];
  activeScope: string;
  cartsByScope: Record<string, CartItem[]>;
  toastMessage: string | null;
  toastTimestamp: number;
  addItem: (item: Omit<CartItem, 'id'>) => void;
  updateCartItem: (id: string, updatedData: Partial<Omit<CartItem, 'id'>>) => void;
  applyRegularPrices: (scope: string, prices: ReadonlyMap<string, { flashSaleId: string; unitPrice: number }>) => void;
  removeItem: (id: string) => void;
  removeExpiredItems: () => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  clearToast: () => void;
  syncCartScope: (userId: string | null) => void;

  // Computed (getters could be here or just use standard selectors)
  getTotalItems: () => number;
  getTotalPrice: () => number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isLegacyMockId = (id?: string) => !id || !UUID_REGEX.test(id) || id.startsWith('d0000001');

export function getCartScopeKey(userId: string | null | undefined): string {
  return userId ? `user:${userId}` : 'guest';
}

function getCurrentAuthUserId(): string | null {
  const auth = useAuthStore.getState();
  return auth.isAuthenticated && auth.user?.id ? auth.user.id : null;
}

export function mergeCartItems(target: CartItem[], incoming: CartItem[]): CartItem[] {
  const merged = target.map((item) => ({ ...item }));
  for (const incomingItem of incoming) {
    if (isLegacyMockId(incomingItem.serviceId) || isLegacyMockId(incomingItem.slotId)) {
      continue;
    }
    const existingIndex = merged.findIndex(
      (item) =>
        item.serviceId === incomingItem.serviceId &&
        item.slotId === incomingItem.slotId &&
        (item.optionId ?? null) === (incomingItem.optionId ?? null) &&
        (item.flashSaleId ?? null) === (incomingItem.flashSaleId ?? null)
    );
    if (existingIndex === -1) {
      merged.push({ ...incomingItem });
      continue;
    }
    const existing = merged[existingIndex];
    const capSource = incomingItem.maxCapacity ?? existing.maxCapacity;
    const cap = typeof capSource === 'number' && capSource > 0 ? capSource : Infinity;
    const nextQty = Math.min(cap, existing.quantity + incomingItem.quantity);
    merged[existingIndex] = {
      ...existing,
      serviceName: incomingItem.serviceName || existing.serviceName,
      serviceNameEn: incomingItem.serviceNameEn || existing.serviceNameEn,
      optionName: incomingItem.optionName ?? existing.optionName,
      quantity: nextQty,
      ...(existing.pricingUnit === 'PER_PACKAGE'
        ? {
            participantsCount: Math.min(
              existing.maxPaxPerPackage || Infinity,
              Math.max(1, incomingItem.participantsCount ?? existing.participantsCount ?? 1)
            ),
          }
        : incomingItem.participantsCount !== undefined || existing.participantsCount !== undefined
        ? { participantsCount: nextQty }
        : {}),
    };
  }
  return merged;
}

function withScopedItems(state: CartState, nextItems: CartItem[]) {
  return {
    items: nextItems,
    cartsByScope: {
      ...state.cartsByScope,
      [state.activeScope]: nextItems,
    },
  };
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      activeScope: getCartScopeKey(getCurrentAuthUserId()),
      cartsByScope: {},
      toastMessage: null,
      toastTimestamp: 0,

      clearToast: () => set({ toastMessage: null, toastTimestamp: 0 }),

      syncCartScope: (userId) => set((state) => {
        const targetScope = getCartScopeKey(userId);
        if (targetScope === state.activeScope) {
          return state;
        }
        if (state.activeScope === 'guest' && targetScope !== 'guest') {
          const merged = mergeCartItems(state.cartsByScope[targetScope] ?? [], state.items);
          return {
            activeScope: targetScope,
            items: merged,
            cartsByScope: {
              ...state.cartsByScope,
              guest: [],
              [targetScope]: merged,
            },
          };
        }
        const nextByScope: Record<string, CartItem[]> = {
          ...state.cartsByScope,
          [state.activeScope]: state.items,
        };
        return {
          activeScope: targetScope,
          items: nextByScope[targetScope] ?? [],
          cartsByScope: nextByScope,
        };
      }),

      addItem: (itemData) => set((state) => {
        // Guardrail: reject legacy non-UUID items from polluting the cart
        if (isLegacyMockId(itemData.serviceId) || isLegacyMockId(itemData.slotId)) {
          console.warn('[useCartStore] Bỏ qua thêm item vì ID không phải UUID chuẩn:', itemData);
          return state;
        }

        const isEn = useLanguageStore.getState().language === 'en';
        const displayName = isEn ? (itemData.serviceNameEn || itemData.serviceName) : itemData.serviceName;
        const toastPayload = {
          toastMessage: isEn
            ? `Added "${displayName}" to cart`
            : `Đã thêm "${displayName}" vào giỏ hàng`,
          toastTimestamp: Date.now(),
        };

        const newItem: CartItem = {
          ...itemData,
          id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11),
        };
        const nextItems = mergeCartItems(state.items, [newItem]);
        return {
          ...withScopedItems(state, nextItems),
          ...toastPayload,
        };
      }),

      updateCartItem: (id, updatedData) => set((state) => {
        const nextItems = state.items.map((item) =>
          item.id === id ? { ...item, ...updatedData } : item
        );
        return withScopedItems(state, nextItems);
      }),

      applyRegularPrices: (scope, prices) => set((state) => {
        if (scope !== state.activeScope) return state;
        const nextItems = state.items.map((item) => {
          const price = prices.get(item.id);
          return price && item.flashSaleId === price.flashSaleId
            ? { ...item, flashSaleId: undefined, originalUnitPrice: undefined, unitPrice: price.unitPrice }
            : item;
        });
        return withScopedItems(state, nextItems);
      }),

      removeItem: (id) => set((state) => {
        const nextItems = state.items.filter((item) => item.id !== id);
        return withScopedItems(state, nextItems);
      }),

      removeExpiredItems: () => set((state) => {
        const nextItems = state.items.filter((item) => !isCartItemExpired(item));
        return withScopedItems(state, nextItems);
      }),

      updateQuantity: (id, quantity) => set((state) => {
        const nextItems = state.items.map((item) => {
          if (item.id !== id) return item;
          const cap =
            typeof item.maxCapacity === 'number' && item.maxCapacity > 0
              ? item.maxCapacity
              : Infinity;
          const nextQty = Math.min(cap, Math.max(1, quantity));
          const nextParticipants =
            item.pricingUnit === 'PER_PACKAGE' && item.maxPaxPerPackage
              ? Math.min(item.maxPaxPerPackage, Math.max(1, item.participantsCount ?? 1))
              : nextQty;
          return {
            ...item,
            quantity: nextQty,
            ...(item.participantsCount !== undefined ? { participantsCount: nextParticipants } : {}),
          };
        });
        return withScopedItems(state, nextItems);
      }),

      clearCart: () => set((state) => withScopedItems(state, [])),

      getTotalItems: () => {
        return get().items
          .filter((item) => !isCartItemExpired(item))
          .reduce((total, item) => total + item.quantity, 0);
      },

      getTotalPrice: () => {
        return get().items
          .filter((item) => !isCartItemExpired(item))
          .reduce((total, item) => total + (item.unitPrice * item.quantity), 0);
      }
    }),
    {
      name: 'danasea_cart_storage',
      partialize: (state) => ({
        items: state.items,
        activeScope: state.activeScope,
        cartsByScope: state.cartsByScope,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const cleanList = (list: unknown): CartItem[] =>
          Array.isArray(list)
            ? list.filter((i): i is CartItem => !isLegacyMockId((i as CartItem)?.serviceId) && !isLegacyMockId((i as CartItem)?.slotId))
            : [];

        const cleanItems = cleanList(state.items);
        if (Array.isArray(state.items) && cleanItems.length !== state.items.length) {
          console.log(`[useCartStore] Đã tự động dọn dẹp ${state.items.length - cleanItems.length} item mock cũ khỏi giỏ hàng.`);
        }

        const rawScopes = state.cartsByScope && typeof state.cartsByScope === 'object' ? state.cartsByScope : {};
        const cleanedScopes: Record<string, CartItem[]> = {};
        for (const [scopeKey, list] of Object.entries(rawScopes)) {
          cleanedScopes[scopeKey] = cleanList(list);
        }

        const storedScope = typeof state.activeScope === 'string' && state.activeScope.length > 0
          ? state.activeScope
          : null;
        const currentScope = getCartScopeKey(getCurrentAuthUserId());

        if (storedScope && !cleanedScopes[storedScope] && cleanItems.length > 0) {
          cleanedScopes[storedScope] = cleanItems;
        } else if (!storedScope && Object.keys(cleanedScopes).length === 0 && cleanItems.length > 0) {
          cleanedScopes[currentScope] = cleanItems;
        }

        state.cartsByScope = cleanedScopes;
        state.activeScope = currentScope;
        state.items = cleanedScopes[currentScope] ?? [];
      },
    }
  )
);

useAuthStore.subscribe((authState) => {
  const nextUserId = authState.isAuthenticated && authState.user?.id ? authState.user.id : null;
  useCartStore.getState().syncCartScope(nextUserId);
});
