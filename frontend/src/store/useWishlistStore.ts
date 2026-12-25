import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { wishlistService } from '../services/wishlistService';
import { useAuthStore } from './useAuthStore';
import { useLanguageStore } from './useLanguageStore';
import type { WishlistItemDto } from '../types/wishlist';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface WishlistState {
  wishlistIds: string[];
  serverItems: WishlistItemDto[];
  isLoading: boolean;
  toastMessage: string | null;
  toastTimestamp: number;
  toggleWishlist: (serviceId: string, serviceName?: string) => boolean;
  isInWishlist: (serviceId: string) => boolean;
  removeFromWishlist: (serviceId: string, serviceName?: string) => void;
  fetchWishlistFromServer: () => Promise<void>;
  clearToast: () => void;
  resetWishlist: () => void;
}

export const useWishlistStore = create<WishlistState>()(
  persist(
    (set, get) => ({
      wishlistIds: [],
      serverItems: [],
      isLoading: false,
      toastMessage: null,
      toastTimestamp: 0,

      isInWishlist: (serviceId: string) => {
        return get().wishlistIds.includes(serviceId);
      },

      fetchWishlistFromServer: async () => {
        const { isAuthenticated } = useAuthStore.getState();
        if (!isAuthenticated) return;

        const localGuestUuids = get().wishlistIds.filter((id) => UUID_REGEX.test(id));
        set({ isLoading: true });
        try {
          let items = await wishlistService.getWishlists();
          const serverIdSet = new Set(items.map((i) => i.serviceId).filter(Boolean));
          const pendingGuestIds = localGuestUuids.filter((id) => !serverIdSet.has(id));
          if (pendingGuestIds.length > 0) {
            await Promise.allSettled(
              pendingGuestIds.map((serviceId) => wishlistService.addToWishlist(serviceId))
            );
            items = await wishlistService.getWishlists();
          }
          const serverIds = items.map((i) => i.serviceId).filter(Boolean);
          set({
            serverItems: items,
            wishlistIds: serverIds,
            isLoading: false,
          });
        } catch (err) {
          console.warn('[useWishlistStore] Không thể đồng bộ từ máy chủ:', err);
          set({ isLoading: false });
        }
      },

      resetWishlist: () => {
        set({
          wishlistIds: [],
          serverItems: [],
          isLoading: false,
          toastMessage: null,
          toastTimestamp: 0,
        });
      },

      toggleWishlist: (serviceId: string, serviceName?: string) => {
        const current = get().wishlistIds;
        const exists = current.includes(serviceId);
        const { isAuthenticated } = useAuthStore.getState();
        const isEn = useLanguageStore.getState().language === 'en';
        const isUuid = UUID_REGEX.test(serviceId);

        if (exists) {
          const removedServerItem = get().serverItems.find((item) => item.serviceId === serviceId);
          // Optimistic remove
          set({
            wishlistIds: current.filter((id) => id !== serviceId),
            serverItems: get().serverItems.filter((item) => item.serviceId !== serviceId),
            toastMessage: isEn
              ? (serviceName ? `Removed "${serviceName}" from wishlist` : 'Removed from wishlist!')
              : (serviceName ? `Đã bỏ lưu "${serviceName}" khỏi yêu thích` : 'Đã bỏ lưu khỏi danh sách yêu thích!'),
            toastTimestamp: Date.now(),
          });

          // Sync with server in background and rollback only this serviceId on failure
          if (isAuthenticated && isUuid) {
            wishlistService.removeFromWishlist(serviceId).catch((err) => {
              console.warn('[useWishlistStore] Lỗi đồng bộ xóa wishlist:', err);
              set((state) => ({
                wishlistIds: state.wishlistIds.includes(serviceId)
                  ? state.wishlistIds
                  : [...state.wishlistIds, serviceId],
                serverItems:
                  removedServerItem && !state.serverItems.some((item) => item.serviceId === serviceId)
                    ? [...state.serverItems, removedServerItem]
                    : state.serverItems,
                toastMessage: isEn
                  ? 'Could not sync wishlist. Please try again.'
                  : 'Không thể đồng bộ danh sách yêu thích. Vui lòng thử lại.',
                toastTimestamp: Date.now(),
              }));
            });
          }
          return false;
        } else {
          // Optimistic add
          set({
            wishlistIds: [...current, serviceId],
            toastMessage: isEn
              ? (serviceName ? `Saved "${serviceName}" to wishlist` : 'Saved to wishlist!')
              : (serviceName ? `Đã lưu "${serviceName}" vào yêu thích` : 'Đã lưu vào danh sách yêu thích!'),
            toastTimestamp: Date.now(),
          });

          // Sync with server in background and rollback only this serviceId on failure
          if (isAuthenticated && isUuid) {
            wishlistService.addToWishlist(serviceId).catch((err) => {
              console.warn('[useWishlistStore] Lỗi đồng bộ thêm wishlist:', err);
              set((state) => ({
                wishlistIds: state.wishlistIds.filter((id) => id !== serviceId),
                serverItems: state.serverItems.filter((item) => item.serviceId !== serviceId),
                toastMessage: isEn
                  ? 'Could not sync wishlist. Please try again.'
                  : 'Không thể đồng bộ danh sách yêu thích. Vui lòng thử lại.',
                toastTimestamp: Date.now(),
              }));
            });
          }
          return true;
        }
      },

      removeFromWishlist: (serviceId: string, serviceName?: string) => {
        const current = get().wishlistIds;
        const removedServerItem = get().serverItems.find((item) => item.serviceId === serviceId);
        const { isAuthenticated } = useAuthStore.getState();
        const isEn = useLanguageStore.getState().language === 'en';
        const isUuid = UUID_REGEX.test(serviceId);

        set({
          wishlistIds: current.filter((id) => id !== serviceId),
          serverItems: get().serverItems.filter((item) => item.serviceId !== serviceId),
          toastMessage: isEn
            ? (serviceName ? `Removed "${serviceName}" from wishlist` : 'Removed from wishlist!')
            : (serviceName ? `Đã bỏ lưu "${serviceName}" khỏi yêu thích` : 'Đã bỏ lưu khỏi danh sách yêu thích!'),
          toastTimestamp: Date.now(),
        });

        if (isAuthenticated && isUuid) {
          wishlistService.removeFromWishlist(serviceId).catch((err) => {
            console.warn('[useWishlistStore] Lỗi đồng bộ xóa wishlist:', err);
            set((state) => ({
              wishlistIds: state.wishlistIds.includes(serviceId)
                ? state.wishlistIds
                : [...state.wishlistIds, serviceId],
              serverItems:
                removedServerItem && !state.serverItems.some((item) => item.serviceId === serviceId)
                  ? [...state.serverItems, removedServerItem]
                  : state.serverItems,
              toastMessage: isEn
                ? 'Could not sync wishlist. Please try again.'
                : 'Không thể đồng bộ danh sách yêu thích. Vui lòng thử lại.',
              toastTimestamp: Date.now(),
            }));
          });
        }
      },

      clearToast: () => set({ toastMessage: null }),
    }),
    {
      name: 'danasea_wishlist_storage',
      partialize: (state) => ({ wishlistIds: state.wishlistIds }),
    }
  )
);

// Auto-reset local wishlist store when user logs out
useAuthStore.subscribe((state, prevState) => {
  if (prevState.isAuthenticated && !state.isAuthenticated) {
    useWishlistStore.getState().resetWishlist();
  }
});

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('danasea:auth-logout', () => {
    useWishlistStore.getState().resetWishlist();
  });
}
