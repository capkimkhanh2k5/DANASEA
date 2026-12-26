import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useLanguageStore } from './useLanguageStore';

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
  toastMessage: string | null;
  toastTimestamp: number;
  addItem: (item: Omit<CartItem, 'id'>) => void;
  updateCartItem: (id: string, updatedData: Partial<Omit<CartItem, 'id'>>) => void;
  removeItem: (id: string) => void;
  removeExpiredItems: () => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  clearToast: () => void;
  
  // Computed (getters could be here or just use standard selectors)
  getTotalItems: () => number;
  getTotalPrice: () => number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isLegacyMockId = (id?: string) => !id || !UUID_REGEX.test(id) || id.startsWith('d0000001');

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      toastMessage: null,
      toastTimestamp: 0,

      clearToast: () => set({ toastMessage: null, toastTimestamp: 0 }),
      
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

        // Check if item already exists (same service, slot, option & flash sale)
        const existingItem = state.items.find(
          (item) =>
            item.serviceId === itemData.serviceId &&
            item.slotId === itemData.slotId &&
            (item.optionId ?? null) === (itemData.optionId ?? null) &&
            (item.flashSaleId ?? null) === (itemData.flashSaleId ?? null)
        );
        
        if (existingItem) {
          const cap =
            typeof (itemData.maxCapacity ?? existingItem.maxCapacity) === 'number' &&
            (itemData.maxCapacity ?? existingItem.maxCapacity)! > 0
              ? (itemData.maxCapacity ?? existingItem.maxCapacity)!
              : Infinity;
          const nextQty = Math.min(cap, existingItem.quantity + itemData.quantity);
          return {
            items: state.items.map((item) =>
              item.id === existingItem.id
                ? {
                    ...item,
                    serviceName: itemData.serviceName || item.serviceName,
                    serviceNameEn: itemData.serviceNameEn || item.serviceNameEn,
                    optionName: itemData.optionName ?? item.optionName,
                    quantity: nextQty,
                    ...(item.pricingUnit === 'PER_PACKAGE'
                      ? {
                          participantsCount: Math.min(
                            item.maxPaxPerPackage || Infinity,
                            Math.max(1, itemData.participantsCount ?? item.participantsCount ?? 1)
                          ),
                        }
                      : itemData.participantsCount !== undefined || item.participantsCount !== undefined
                      ? { participantsCount: nextQty }
                      : {}),
                  }
                : item
            ),
            ...toastPayload,
          };
        }
        
        // Create new item
        const newItem: CartItem = {
          ...itemData,
          id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11),
        };
        return { items: [...state.items, newItem], ...toastPayload };
      }),
      
      updateCartItem: (id, updatedData) => set((state) => ({
        items: state.items.map((item) =>
          item.id === id ? { ...item, ...updatedData } : item
        )
      })),
      
      removeItem: (id) => set((state) => ({
        items: state.items.filter((item) => item.id !== id)
      })),

      removeExpiredItems: () => set((state) => ({
        items: state.items.filter((item) => !isCartItemExpired(item))
      })),
      
      updateQuantity: (id, quantity) => set((state) => ({
        items: state.items.map((item) => {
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
        })
      })),
      
      clearCart: () => set({ items: [] }),
      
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
      partialize: (state) => ({ items: state.items }),
      onRehydrateStorage: () => (state) => {
        if (state && Array.isArray(state.items)) {
          // Auto-clean any legacy mock items stored in user's browser localStorage
          const cleanItems = state.items.filter(
            (i) => !isLegacyMockId(i.serviceId) && !isLegacyMockId(i.slotId)
          );
          if (cleanItems.length !== state.items.length) {
            console.log(`[useCartStore] Đã tự động dọn dẹp ${state.items.length - cleanItems.length} item mock cũ khỏi giỏ hàng.`);
            state.items = cleanItems;
          }
        }
      },
    }
  )
);
