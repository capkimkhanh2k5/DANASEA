import { Outlet, useLocation } from "react-router-dom";
import { Header } from "../components/layout/Header";
import { Footer } from "../components/layout/Footer";
import { FloatingCustomerDeck } from "../components/customer/FloatingCustomerDeck";
import { CheckCircle2, Heart, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useWishlistStore } from "../store/useWishlistStore";
import { useCartStore } from "../store/useCartStore";
import { useAuthStore } from "../store/useAuthStore";
import { communicationService, type MessageItem } from "../services/communicationService";
import { realtimeService } from "../services/realtimeService";

// Định nghĩa thứ tự các trang chính để xác định hướng trượt
const PAGE_ORDER: Record<string, number> = {
  "/": 0,
  "/explore": 1,
  "/search": 2,
  "/tour": 3,
  "/vendors": 3,
  "/cart": 4,
  "/profile": 5,
  "/policy": 6,
};

function getPageOrder(pathname: string): number {
  if (pathname in PAGE_ORDER) return PAGE_ORDER[pathname];
  const prefix = Object.keys(PAGE_ORDER)
    .filter((key) => key !== "/")
    .find((key) => pathname.startsWith(`${key}/`));
  return prefix ? PAGE_ORDER[prefix] : 0;
}

export function CustomerLayout() {
  const location = useLocation();
  const [prevPath, setPrevPath] = useState(location.pathname);
  const [animationClass, setAnimationClass] = useState("animate-fade-in-up");
  const {
    toastMessage: wishlistToast,
    toastTimestamp: wishlistTs,
    clearToast: clearWishlistToast,
  } = useWishlistStore();
  const {
    toastMessage: cartToast,
    toastTimestamp: cartTs,
    clearToast: clearCartToast,
  } = useCartStore();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadMessagesCount(0);
      return;
    }
    let active = true;
    const refreshUnread = () => {
      communicationService
        .getConversations(0, 50)
        .then((res) => {
          if (!active) return;
          const total = (res.content ?? []).reduce((sum, c) => sum + (Number(c.unreadCount) || 0), 0);
          setUnreadMessagesCount(total);
        })
        .catch(() => {
          if (active) setUnreadMessagesCount(0);
        });
    };
    refreshUnread();
    const handleMessagesRead = () => {
      refreshUnread();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshUnread();
      }
    };
    const unsubChat = realtimeService.subscribe<MessageItem>("chat.message", (msg) => {
      const currentUserId = useAuthStore.getState().user?.id;
      if (msg && msg.senderId && currentUserId && msg.senderId !== currentUserId) {
        setUnreadMessagesCount((prev) => prev + 1);
      } else {
        refreshUnread();
      }
    });
    const unsubConnected = realtimeService.subscribe("connected", () => {
      refreshUnread();
    });
    window.addEventListener("danasea:messages-read", handleMessagesRead);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      unsubChat();
      unsubConnected();
      window.removeEventListener("danasea:messages-read", handleMessagesRead);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isAuthenticated]);

  const isCartLatest = cartTs > wishlistTs && Boolean(cartToast);
  const activeToastMessage = isCartLatest ? cartToast : wishlistToast;
  const activeToastTimestamp = isCartLatest ? cartTs : wishlistTs;
  const activeToastKind: 'cart' | 'wishlist' = isCartLatest ? 'cart' : 'wishlist';

  const [currentToast, setCurrentToast] = useState<{ text: string; id: number; kind: 'cart' | 'wishlist' } | null>(() =>
    activeToastMessage && activeToastTimestamp
      ? { text: activeToastMessage, id: activeToastTimestamp, kind: activeToastKind }
      : null
  );
  const [isExiting, setIsExiting] = useState(false);

  const [seenToast, setSeenToast] = useState(activeToastTimestamp);
  if (activeToastTimestamp !== seenToast) {
    setSeenToast(activeToastTimestamp);
    setIsExiting(false);
    setCurrentToast(
      activeToastMessage
        ? { text: activeToastMessage, id: activeToastTimestamp, kind: activeToastKind }
        : null
    );
  }

  useEffect(() => {
    if (activeToastMessage && activeToastTimestamp) {
      // After 2.5s, trigger exit slide-out animation to the right
      const exitTimer = setTimeout(() => {
        setIsExiting(true);
      }, 2500);

      // After 2.5s + 380ms = 2880ms, clean up
      const clearTimer = setTimeout(() => {
        clearWishlistToast();
        clearCartToast();
        setCurrentToast(null);
      }, 2880);

      return () => {
        clearTimeout(exitTimer);
        clearTimeout(clearTimer);
      };
    }
  }, [activeToastMessage, activeToastTimestamp, clearWishlistToast, clearCartToast]);

  const handleCloseToast = () => {
    setIsExiting(true);
    setTimeout(() => {
      clearWishlistToast();
      clearCartToast();
      setCurrentToast(null);
    }, 350);
  };

  if (location.pathname !== prevPath) {
    const prevOrder = getPageOrder(prevPath);
    const currentOrder = getPageOrder(location.pathname);
    setPrevPath(location.pathname);
    if (currentOrder > prevOrder) {
      setAnimationClass("animate-slide-in-right");
    } else if (currentOrder < prevOrder) {
      setAnimationClass("animate-slide-in-left");
    } else {
      setAnimationClass("animate-fade-in-up");
    }
  }

  useEffect(() => {
    if (location.hash) {
      const timer = setTimeout(() => {
        const element = document.querySelector(location.hash);
        if (element) {
          const headerHeight = 68;
          const targetPosition = element.getBoundingClientRect().top + window.scrollY - headerHeight;
          window.scrollTo({ top: targetPosition, behavior: "smooth" });
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [location.hash]);

  const isTransparentHeaderPage = location.pathname === '/' || location.pathname === '/search' || location.pathname === '/explore';
  const isAuthPage = location.pathname === '/auth';
  const isInboxPage = location.pathname === '/inbox';

  return (
    <div className={`${isTransparentHeaderPage ? 'bg-transparent' : isAuthPage ? 'bg-slate-950' : 'bg-surface'} font-body-md text-on-surface min-h-screen flex flex-col overflow-x-hidden`}>
      <Header />
      {/* Bao bọc Outlet bằng một the div chứa key={location.pathname} để ép React render lại khi đổi route */}
      <div
        key={location.pathname}
        onAnimationEnd={() => setAnimationClass("")}
        className={`flex-1 flex flex-col ${animationClass}`}
      >
        <Outlet />
      </div>
      {!isAuthPage && !isInboxPage && <Footer />}
      {!isAuthPage && !isInboxPage && <FloatingCustomerDeck unreadMessagesCount={unreadMessagesCount} />}

      {/* Global Floating Wishlist / Cart Toast Notification (Carousel slide: right-to-left in, left-to-right out) */}
      {currentToast && (
        <div
          key={currentToast.id}
          className={`fixed top-24 right-5 sm:top-24 sm:right-8 z-[99999] max-w-[calc(100vw-2.5rem)] bg-emerald-700 text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 border border-emerald-800/40 transform-gpu pointer-events-auto ${
            isExiting ? 'animate-toast-slide-out' : 'animate-toast-slide-in'
          }`}
        >
          {currentToast.kind === 'cart' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
          ) : (
            <Heart className="w-4 h-4 text-rose-300 fill-rose-300 shrink-0" />
          )}
          <span className="font-semibold text-sm text-white truncate pr-1">
            {currentToast.text}
          </span>
          <button
            type="button"
            onClick={handleCloseToast}
            className="ml-auto p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer transition-colors shrink-0"
            aria-label="Close toast"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
