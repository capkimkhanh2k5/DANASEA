import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  duration?: number;
  leaving?: boolean;
}

interface ToastState {
  toasts: ToastItem[];
  showToast: (toast: Omit<ToastItem, 'id'>) => string;
  removeToast: (id: string) => void;
  clearAll: () => void;
}

const MAX_ACTIVE_TOASTS = 3;
const EXIT_ANIMATION_MS = 220;

const autoDismissTimers = new Map<string, ReturnType<typeof setTimeout>>();
const exitTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(map: Map<string, ReturnType<typeof setTimeout>>, id: string) {
  const timer = map.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    map.delete(id);
  }
}

export const useToastStore = create<ToastState>((set, get) => {
  const scheduleAutoDismiss = (id: string, duration: number) => {
    clearTimer(autoDismissTimers, id);
    if (duration > 0) {
      const timer = setTimeout(() => {
        autoDismissTimers.delete(id);
        get().removeToast(id);
      }, duration);
      autoDismissTimers.set(id, timer);
    }
  };

  return {
    toasts: [],
    showToast: (toast) => {
      const duration = toast.duration ?? 4000;
      const existing = get().toasts.find(
        (t) =>
          !t.leaving &&
          t.type === toast.type &&
          (t.title ?? '') === (toast.title ?? '') &&
          t.message === toast.message
      );

      if (existing) {
        scheduleAutoDismiss(existing.id, duration);
        return existing.id;
      }

      const activeToasts = get().toasts.filter((t) => !t.leaving);
      if (activeToasts.length >= MAX_ACTIVE_TOASTS) {
        const overflowCount = activeToasts.length - MAX_ACTIVE_TOASTS + 1;
        for (let i = 0; i < overflowCount; i++) {
          get().removeToast(activeToasts[i].id);
        }
      }

      const id = `toast_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      set((state) => ({
        toasts: [...state.toasts, { ...toast, id, duration, leaving: false }],
      }));
      scheduleAutoDismiss(id, duration);

      return id;
    },
    removeToast: (id) => {
      clearTimer(autoDismissTimers, id);
      const target = get().toasts.find((t) => t.id === id);
      if (!target || target.leaving) return;

      set((state) => ({
        toasts: state.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
      }));

      clearTimer(exitTimers, id);
      const timer = setTimeout(() => {
        exitTimers.delete(id);
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, EXIT_ANIMATION_MS);
      exitTimers.set(id, timer);
    },
    clearAll: () => {
      autoDismissTimers.forEach((timer) => clearTimeout(timer));
      autoDismissTimers.clear();
      exitTimers.forEach((timer) => clearTimeout(timer));
      exitTimers.clear();
      set({ toasts: [] });
    },
  };
});

// Tiện ích gọi nhanh ở mọi nơi không cần hook
export const toast = {
  success: (message: string, title?: string, duration?: number) =>
    useToastStore.getState().showToast({ type: 'success', message, title, duration }),
  error: (message: string, title?: string, duration?: number) =>
    useToastStore.getState().showToast({ type: 'error', message, title, duration }),
  warning: (message: string, title?: string, duration?: number) =>
    useToastStore.getState().showToast({ type: 'warning', message, title, duration }),
  info: (message: string, title?: string, duration?: number) =>
    useToastStore.getState().showToast({ type: 'info', message, title, duration }),
};
