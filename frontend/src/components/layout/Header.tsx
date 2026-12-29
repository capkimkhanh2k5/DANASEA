import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuthStore } from "../../store/useAuthStore";
import { useCartStore } from "../../store/useCartStore";
import { useWishlistStore } from "../../store/useWishlistStore";
import { useLanguageStore } from "../../store/useLanguageStore";
import { toast } from "../../store/useToastStore";
import { notificationService } from "../../services/notificationService";
import { realtimeService } from "../../services/realtimeService";
import { authService } from "../../services/authService";
import { logoutSession } from "../../services/sessionService";
import {
  localizeNotificationTitle,
  localizeNotificationBody,
  resolveNotificationTargetUrl,
} from "../../utils/notificationLocalization";
import {
  Heart,
  ShoppingCart,
  Bell,
  User,
  CheckCheck,
  Clock,
  LogOut,
  CalendarCheck,
  ChevronRight,
  ChevronLeft,
  Ticket,
  Anchor,
  Tag,
  ShieldCheck,
  RotateCcw,
  CalendarClock,
  Calendar,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  Store,
} from "lucide-react";
import type { NotificationResponse } from "../../types/notification";

const normalizeText = (str?: string | null) => {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
};

const getNotificationMeta = (type?: string | null, title?: string | null, relatedEntityType?: string | null) => {
  const t = (type || '').toUpperCase();
  const r = (relatedEntityType || '').toUpperCase();
  const normTitle = normalizeText(title);
  const commonBg = 'bg-white border border-slate-200/90 shadow-2xs';

  // Tin nhắn chat mới giữa khách hàng và đối tác
  if (r === 'CONVERSATION' || t === 'NEW_CHAT_MESSAGE') {
    return {
      icon: <MessageSquare className="w-4 h-4 text-sky-700" />,
      bg: commonBg,
    };
  }

  // Phản hồi đánh giá -> MessageSquare màu đen nền trắng
  if (
    normTitle.includes('danh gia') ||
    normTitle.includes('phan hoi') ||
    normTitle.includes('review') ||
    t.includes('REVIEW')
  ) {
    return {
      icon: <MessageSquare className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 1. Hoàn tiền / Yêu cầu hoàn tiền / Hủy đơn -> RotateCcw màu đen nền trắng
  if (
    normTitle.includes('hoan tien') ||
    normTitle.includes('hoan toan bo tien') ||
    normTitle.includes('yeu cau hoan') ||
    normTitle.includes('huy don') ||
    normTitle.includes('da huy') ||
    normTitle.includes('refund') ||
    normTitle.includes('cancel') ||
    t.includes('REFUND') ||
    t.includes('CANCEL')
  ) {
    return {
      icon: <RotateCcw className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 2. Yêu cầu chọn phương án / Sự cố dịch vụ -> AlertCircle màu đen nền trắng
  if (
    normTitle.includes('chon doi ca') ||
    normTitle.includes('hoac hoan') ||
    normTitle.includes('su co') ||
    normTitle.includes('can xu ly') ||
    normTitle.includes('disruption') ||
    normTitle.includes('action required') ||
    t.includes('INCIDENT') ||
    t.includes('ACTION_REQUIRED')
  ) {
    return {
      icon: <AlertCircle className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 3. Đề xuất đổi ca / Lịch vận hành mới -> CalendarClock màu đen nền trắng
  if (
    normTitle.includes('doi ca') ||
    normTitle.includes('de xuat doi') ||
    normTitle.includes('doi gio') ||
    normTitle.includes('doi ngay') ||
    normTitle.includes('reschedule') ||
    t.includes('RESCHEDULE') ||
    t.includes('SHIFT')
  ) {
    return {
      icon: <CalendarClock className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 4. Nhắc lịch chuyến đi / Giờ khởi hành sắp tới -> Calendar màu đen nền trắng
  if (
    normTitle.includes('nhac lich') ||
    normTitle.includes('chuyen di sap toi') ||
    normTitle.includes('sap toi') ||
    normTitle.includes('khoi hanh') ||
    normTitle.includes('gio tap trung') ||
    normTitle.includes('reminder') ||
    normTitle.includes('briefing') ||
    normTitle.includes('check-in') ||
    t.includes('REMINDER') ||
    t.includes('UPCOMING')
  ) {
    return {
      icon: <Calendar className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 5. Hồ sơ đối tác / Phê duyệt quyền -> Store màu đen nền trắng
  if (
    normTitle.includes('doi tac') ||
    normTitle.includes('phe duyet') ||
    normTitle.includes('partner') ||
    t.includes('PARTNER') ||
    r === 'PARTNER_APPLICATION'
  ) {
    return {
      icon: <Store className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 6. Thanh toán thành công / Đặt vé xác nhận -> CheckCircle2 màu đen nền trắng
  if (
    normTitle.includes('thanh toan thanh cong') ||
    normTitle.includes('xac nhan dat ve') ||
    normTitle.includes('dat ve thanh cong') ||
    normTitle.includes('thanh toan') ||
    normTitle.includes('payment') ||
    normTitle.includes('booking') ||
    t.includes('CONFIRMED') ||
    t.includes('PAYMENT_SUCCESS') ||
    t.includes('PAYMENT')
  ) {
    return {
      icon: <CheckCircle2 className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 6. Cảnh báo thời tiết / Hải văn / An toàn cảng biển -> Anchor màu đen nền trắng
  if (
    normTitle.includes('thoi tiet') ||
    normTitle.includes('song bien') ||
    normTitle.includes('luong gio') ||
    normTitle.includes('an toan bien') ||
    normTitle.includes('cang vu') ||
    normTitle.includes('hai van') ||
    normTitle.includes('weather') ||
    normTitle.includes('safety') ||
    t.includes('WEATHER') ||
    t.includes('SAFETY') ||
    t.includes('PORT')
  ) {
    return {
      icon: <Anchor className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 7. Hợp đồng bảo hiểm điện tử -> ShieldCheck màu đen nền trắng
  if (
    normTitle.includes('bao hiem') ||
    t.includes('INSURANCE') ||
    r === 'INSURANCE'
  ) {
    return {
      icon: <ShieldCheck className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 8. Ưu đãi / Voucher / Khuyến mãi -> Tag màu đen nền trắng
  if (
    normTitle.includes('uu dai') ||
    normTitle.includes('voucher') ||
    normTitle.includes('khuyen mai') ||
    normTitle.includes('giam gia') ||
    t.includes('VOUCHER') ||
    t.includes('PROMO')
  ) {
    return {
      icon: <Tag className="w-4 h-4 text-slate-900" />,
      bg: commonBg,
    };
  }

  // 9. Mặc định -> Ticket màu đen nền trắng
  return {
    icon: <Ticket className="w-4 h-4 text-slate-900" />,
    bg: commonBg,
  };
};

export function Header() {
  const location = useLocation();

  
  const { user, isAuthenticated, accessToken, updateUser } = useAuthStore();
  const cartItemCount = useCartStore((state) => state.getTotalItems());
  const wishlistCount = useWishlistStore((state) => state.wishlistIds.length);
  const { language, setLanguage, t } = useLanguageStore();

  const handleSelectLanguage = (nextLang: 'vi' | 'en') => {
    setLanguage(nextLang);
    if (isAuthenticated && accessToken) {
      updateUser({ locale: nextLang });
      void authService.updateProfile({ locale: nextLang }).catch(() => {
        // Non-fatal: local UI language still switches immediately
      });
    }
  };

  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [notifList, setNotifList] = useState<NotificationResponse[]>([]);
  const [notifPage, setNotifPage] = useState(0);
  const [notifHasMore, setNotifHasMore] = useState(false);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [loadingMoreNotifs, setLoadingMoreNotifs] = useState(false);

  // Unified Account Menu & Slide-down Pop-up State
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const navigate = useNavigate();
  const [accountMenuView, setAccountMenuView] = useState<'menu' | 'notifications' | 'detail'>('menu');
  const [selectedNotif, setSelectedNotif] = useState<NotificationResponse | null>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const locationPathRef = useRef(location.pathname);
  const languageRef = useRef(language);
  useEffect(() => {
    locationPathRef.current = location.pathname;
  }, [location.pathname]);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  // Sync real-time wishlist state when user is authenticated or language changes
  useEffect(() => {
    if (isAuthenticated) {
      useWishlistStore.getState().fetchWishlistFromServer();
    }
  }, [isAuthenticated, language]);

  // Refresh open notification panel when language changes
  useEffect(() => {
    if (!isAuthenticated || !showAccountMenu || accountMenuView !== 'notifications') return;
    let active = true;
    notificationService
      .getMyNotifications(0, 10)
      .then((res) => {
        if (!active) return;
        if (res && res.content) {
          setNotifList(res.content);
          setNotifHasMore((res.number ?? 0) + 1 < (res.totalPages ?? 1));
        } else {
          setNotifList([]);
          setNotifHasMore(false);
        }
        setNotifPage(0);
      })
      .catch(() => {
        // Non-fatal: keep existing notifications visible
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, language, showAccountMenu, accountMenuView]);

  // Close account menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setShowAccountMenu(false);
        setAccountMenuView('menu');
      }
    };
    if (showAccountMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showAccountMenu]);

  const handleToggleAccountMenu = () => {
    setShowAccountMenu((prev) => !prev);
    setAccountMenuView('menu');
  };

  // Load notifications when switching to notification view inside pop-up
  const handleOpenNotifications = async () => {
    setAccountMenuView('notifications');
    setLoadingNotifs(true);
    setNotifPage(0);
    try {
      const res = await notificationService.getMyNotifications(0, 10);
      if (res && res.content) {
        setNotifList(res.content);
        setNotifHasMore((res.number ?? 0) + 1 < (res.totalPages ?? 1));
      } else {
        setNotifList([]);
        setNotifHasMore(false);
      }
    } catch (err) {
      console.warn('Lỗi nạp thông báo:', err);
      setNotifHasMore(false);
    } finally {
      setLoadingNotifs(false);
    }
  };

  const handleLoadMoreNotifications = async () => {
    if (loadingMoreNotifs || !notifHasMore) return;
    const nextPage = notifPage + 1;
    setLoadingMoreNotifs(true);
    try {
      const res = await notificationService.getMyNotifications(nextPage, 10);
      if (res && res.content) {
        setNotifList((prev) => {
          const seen = new Set(prev.map((n) => n.id));
          return [...prev, ...res.content.filter((n) => !seen.has(n.id))];
        });
        setNotifPage(nextPage);
        setNotifHasMore((res.number ?? nextPage) + 1 < (res.totalPages ?? 1));
      } else {
        setNotifHasMore(false);
      }
    } catch (err) {
      console.warn('Lỗi tải thêm thông báo:', err);
    } finally {
      setLoadingMoreNotifs(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setUnreadNotifs(0);
      setNotifList((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      console.warn('Lỗi đánh dấu tất cả thông báo đã đọc:', err);
    }
  };

  const handleNotificationClick = async (notif: NotificationResponse) => {
    const isChatNotif =
      notif.type?.toUpperCase() === 'NEW_CHAT_MESSAGE' ||
      notif.relatedEntityType?.toUpperCase() === 'CONVERSATION';

    if (isChatNotif) {
      setShowAccountMenu(false);
      setAccountMenuView('menu');
      setSelectedNotif(null);
      navigate(
        notif.relatedEntityId
          ? `/inbox?tab=messages&convId=${encodeURIComponent(notif.relatedEntityId)}`
          : '/inbox?tab=messages'
      );
    } else {
      setSelectedNotif(notif);
      setAccountMenuView('detail');
    }

    if (!notif.isRead) {
      try {
        await notificationService.markAsRead(notif.id);
        setNotifList((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
        );
        setUnreadNotifs((prev) => Math.max(0, prev - 1));
      } catch (err) {
        console.warn('Lỗi đánh dấu thông báo đã đọc:', err);
      }
    }
  };

  useEffect(() => {
    let ignore = false;
    const fetchUnread = async () => {
      await Promise.resolve();
      if (ignore) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const { isAuthenticated: authStatus, accessToken } = useAuthStore.getState();
      if (!authStatus || !accessToken) {
        setUnreadNotifs(0);
        return;
      }
      try {
        const count = await notificationService.getUnreadCount();
        if (!ignore) setUnreadNotifs(count);
      } catch {
        if (!ignore) setUnreadNotifs(0);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchUnread();
      }
    };
    void fetchUnread();
    const interval = setInterval(() => {
      if (realtimeService.isConnected()) return;
      void fetchUnread();
    }, 15000);
    const unsubCreated = realtimeService.subscribe<NotificationResponse>('notification.created', (incoming) => {
      if (!incoming?.id) return;
      const isChatNotif =
        incoming.type?.toUpperCase() === 'NEW_CHAT_MESSAGE' ||
        incoming.relatedEntityType?.toUpperCase() === 'CONVERSATION';

      setNotifList((prev) => {
        if (prev.length === 0) return prev;
        const existingIdx = prev.findIndex((n) => n.id === incoming.id);
        if (existingIdx !== -1) {
          const rest = prev.filter((n) => n.id !== incoming.id);
          return [incoming, ...rest];
        }
        return [incoming, ...prev];
      });

      if (isChatNotif) {
        void notificationService.getUnreadCount().then((count) => {
          if (!ignore) setUnreadNotifs(count);
        });
        if (locationPathRef.current !== '/inbox') {
          const lang = languageRef.current;
          const localizedTitle = localizeNotificationTitle(incoming.title, lang);
          const localizedBody = localizeNotificationBody(incoming.body, lang);
          toast.info(`${localizedTitle}: ${localizedBody}`);
        }
      } else if (!incoming.isRead) {
        setUnreadNotifs((prev) => prev + 1);
      }
    });
    const unsubRead = realtimeService.subscribe<{ notificationId?: string; readAll?: boolean }>(
      'notification.read',
      (payload) => {
        if (payload?.readAll) {
          setNotifList((prev) => prev.map((n) => ({ ...n, isRead: true })));
          setUnreadNotifs(0);
          return;
        }
        if (payload?.notificationId) {
          let wasUnread = false;
          setNotifList((prev) =>
            prev.map((n) => {
              if (n.id === payload.notificationId) {
                if (!n.isRead) wasUnread = true;
                return { ...n, isRead: true };
              }
              return n;
            }),
          );
          if (wasUnread) {
            setUnreadNotifs((prev) => Math.max(0, prev - 1));
          }
        }
      },
    );
    const unsubConnected = realtimeService.subscribe('connected', () => {
      void fetchUnread();
    });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      ignore = true;
      clearInterval(interval);
      unsubCreated();
      unsubRead();
      unsubConnected();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated]);

  const isActive = (path: string) => location.pathname === path;

  const isHomePage = location.pathname === "/";
  const isExplorePage = location.pathname === "/explore";
  const isSearchPage = location.pathname === "/search";
  const isAuthPage = location.pathname === "/auth" || location.pathname.startsWith("/auth/");
  const hasHeroMedia = isHomePage || isExplorePage || isAuthPage || isSearchPage;
  const [isScrolled, setIsScrolled] = useState(() => window.scrollY > 40);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 40);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const isTransparent = hasHeroMedia && !isScrolled;

  return (
    <header
      data-ui="navbar"
      style={isTransparent ? { background: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.65) 0%, rgba(0, 0, 0, 0.25) 60%, rgba(0, 0, 0, 0) 100%)' } : undefined} /* taste-skill-ignore */
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isTransparent
          ? "border-none text-white"
          : "bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs text-slate-900"
      }`}
    >
      <div className="h-16 sm:h-[68px] max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        
        {/* Brand Logo */}
        <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
          <img
            alt="DANASEA"
            width={32}
            height={32}
            fetchPriority="high"
            decoding="async"
            className="h-8 w-8 object-contain shrink-0"
            src="/images/danasea-logo-sm.png"
          />
          <span className={`text-lg font-black tracking-tight transition-colors ${
    isTransparent ? "text-white drop-shadow-sm" : "text-slate-900 group-hover:text-sky-600"
  }`}>
            DANASEA
          </span>
        </Link>
        
        {/* Navigation Links - Centered & Balanced */}
        <nav className="hidden lg:flex items-center gap-1">
          <Link 
            to="/" 
            className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm transition-all ${
    isActive("/")
      ? (isTransparent ? "bg-white/20 text-white font-bold backdrop-blur-xs border border-white/20 drop-shadow-xs" : "bg-sky-50 text-sky-700 font-bold")
      : (isTransparent ? "text-white hover:bg-white/15 font-semibold drop-shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium")
  }`}
          >
            {t.nav.home || 'Trang chủ'}
          </Link>
          <Link 
            to="/explore" 
            className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm transition-all ${
    isActive("/explore")
      ? (isTransparent ? "bg-white/20 text-white font-bold backdrop-blur-xs border border-white/20 drop-shadow-xs" : "bg-sky-50 text-sky-700 font-bold")
      : (isTransparent ? "text-white hover:bg-white/15 font-semibold drop-shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium")
  }`}
          >
            {t.nav.explore || 'Khám phá'}
          </Link>
          <Link 
            to="/search" 
            className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm transition-all ${
    isActive("/search")
      ? (isTransparent ? "bg-white/20 text-white font-bold backdrop-blur-xs border border-white/20 drop-shadow-xs" : "bg-sky-50 text-sky-700 font-bold")
      : (isTransparent ? "text-white hover:bg-white/15 font-semibold drop-shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium")
  }`}
          >
            {t.nav.experiences}
          </Link>

          {isAuthenticated && user?.role === 'VENDOR' && (
            <Link
              to="/vendor"
              className={`ml-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
                isTransparent
                  ? "bg-white/20 text-white backdrop-blur-xs border border-white/30 hover:bg-white/30"
                  : "bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200/80"
              }`}
            >
              <Store className="w-3.5 h-3.5 text-sky-600" />
              <span>{language === 'en' ? 'Vendor Portal' : 'Kênh đối tác'}</span>
            </Link>
          )}

          {isAuthenticated && user?.role === 'ADMIN' && (
            <Link
              to="/admin"
              className={`ml-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
                isTransparent
                  ? "bg-white/20 text-white backdrop-blur-xs border border-white/30 hover:bg-white/30"
                  : "bg-slate-100 text-slate-800 hover:bg-slate-200/80 border border-slate-200"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-slate-700" />
              <span>{language === 'en' ? 'Admin Portal' : 'Quản trị viên'}</span>
            </Link>
          )}
        </nav>
        
        {/* Right Controls Deck - Consolidated Account Dropdown */}
        <div className="relative flex shrink-0 items-center gap-1 sm:gap-3" ref={accountMenuRef}>
          <div
            role="group"
            aria-label={language === 'en' ? 'Language' : 'Ngôn ngữ'}
            className="flex rounded-full border border-[#cddfed] bg-white p-0.5"
          >
            {(['vi', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                aria-pressed={language === lang}
                onClick={() => handleSelectLanguage(lang)}
                className={`h-7 w-7 sm:w-8 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                  language === lang ? 'bg-[#101c27] text-white' : 'text-[#104944] hover:bg-slate-100'
                }`}
              >
                {lang.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleToggleAccountMenu}
            aria-expanded={showAccountMenu}
            aria-label={language === 'en' ? 'Customer menu and navigation' : 'Khách hàng và điều hướng cá nhân'}
            className={`flex items-center gap-2.5 px-3 py-1.5 rounded-2xl border transition-all cursor-pointer relative ${
              isTransparent
                ? showAccountMenu
                  ? "bg-white text-slate-900 border-white shadow-lg"
                  : "bg-white/15 hover:bg-white/25 text-white border-white/30 backdrop-blur-md"
                : showAccountMenu
                ? "bg-slate-100 text-slate-900 border-slate-300 shadow-xs"
                : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200/90 shadow-xs"
            }`}
          >
            
            {isAuthenticated && user ? (
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full overflow-hidden ring-1 ring-slate-200 shrink-0">
                  {user.avatarUrl ? (
                    <img src={user.avatarUrl} alt={user.fullName || "User"} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-sky-600 text-white flex items-center justify-center font-bold text-xs">
                      {user.fullName ? user.fullName.charAt(0).toUpperCase() : <User className="w-3.5 h-3.5 text-white" />}
                    </div>
                  )}
                </div>
                <span className="text-xs font-bold max-w-[110px] truncate hidden md:inline-block">
                  {user.fullName || (language === 'en' ? 'Customer' : 'Khách hàng')}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <div className="w-7 h-7 rounded-full bg-slate-200/80 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4 text-slate-600" />
                </div>
                <span className="text-xs font-bold hidden sm:inline-block">
                  {language === 'en' ? 'Customer' : 'Khách hàng'}
                </span>
              </div>
            )}
          </button>

          {/* Slide-Down Pop-up Menu (Ultra-compact, content-fitted geometry) */}
          {showAccountMenu && (
            <div className={`absolute right-0 top-full mt-2 ${accountMenuView === 'notifications' || accountMenuView === 'detail' ? 'w-80' : 'w-[228px]'} bg-white rounded-xl shadow-xl border border-slate-200/90 z-50 overflow-hidden text-left animate-in fade-in slide-in-from-top-1.5 duration-150 text-slate-900`}>
              {accountMenuView === 'menu' ? (
                <div className="divide-y divide-slate-100">
                  {/* User Profile Header or Guest Greeting */}
                  {isAuthenticated && user ? (
                    <Link
                      to={user.role === 'VENDOR' ? '/vendor/profile' : user.role === 'ADMIN' ? '/admin' : '/profile'}
                      onClick={() => setShowAccountMenu(false)}
                      className="px-3 py-2.5 flex items-center justify-between hover:bg-slate-50 transition-colors group cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full overflow-hidden ring-1 ring-slate-200 shrink-0">
                          {user.avatarUrl ? (
                            <img src={user.avatarUrl} alt={user.fullName || "User"} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full bg-slate-900 text-white flex items-center justify-center font-bold text-xs">
                              {user.fullName ? user.fullName.charAt(0).toUpperCase() : <User className="w-3.5 h-3.5 text-white" />}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 truncate group-hover:text-sky-700 transition-colors">
                            {user.fullName || (user.role === 'VENDOR' ? (language === 'en' ? 'Vendor' : 'Đối tác') : (language === 'en' ? 'Customer' : 'Khách hàng'))}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {user.role === 'VENDOR' ? (language === 'en' ? 'Vendor Partner' : 'Đối tác vận hành') : (user.email || user.phone || "Thành viên")}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 transition-colors shrink-0" />
                    </Link>
                  ) : (
                    <div className="p-3 bg-slate-50/50">
                      <p className="text-xs font-bold text-slate-900">
                        {language === 'en' ? 'Welcome to DANASEA' : 'Chào mừng bạn đến với DANASEA'}
                      </p>
                      <div className="mt-2">
                        <Link
                          to="/auth"
                          onClick={() => setShowAccountMenu(false)}
                          className="block w-full py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs text-center transition-colors shadow-xs"
                        >
                          {language === 'en' ? 'Sign In / Register' : 'Đăng nhập / Đăng ký'}
                        </Link>
                      </div>
                    </div>
                  )}

                  {/* Portal Quick Switch for VENDOR or ADMIN */}
                  {isAuthenticated && user?.role === 'VENDOR' && (
                    <div className="p-1 bg-sky-50/50">
                      <Link
                        to="/vendor"
                        onClick={() => setShowAccountMenu(false)}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white transition-colors shadow-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Store className="w-3.5 h-3.5 text-white" />
                          <span className="text-xs font-bold">
                            {language === 'en' ? 'Vendor Portal' : 'Vào Kênh Đối Tác'}
                          </span>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-white/90" />
                      </Link>
                    </div>
                  )}
                  {isAuthenticated && user?.role === 'ADMIN' && (
                    <div className="p-1 bg-slate-50">
                      <Link
                        to="/admin"
                        onClick={() => setShowAccountMenu(false)}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors shadow-xs"
                      >
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="w-3.5 h-3.5 text-white" />
                          <span className="text-xs font-bold">
                            {language === 'en' ? 'Admin Portal' : 'Vào Trang Quản Trị'}
                          </span>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-white/90" />
                      </Link>
                    </div>
                  )}

                  {/* Core Navigation Items (Compact 34px-36px Rows) */}
                  <div className="p-1 space-y-0.5">
                    {/* Mobile / Tablet primary navigation links (hidden on desktop where top nav is shown) */}
                    <div className="lg:hidden pb-1 mb-1 border-b border-slate-100 space-y-0.5">
                      <Link
                        to="/"
                        onClick={() => setShowAccountMenu(false)}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900"
                      >
                        <span className="text-xs font-medium">{language === 'en' ? 'Home' : 'Trang chủ'}</span>
                        <ChevronRight className="w-3 h-3 text-slate-300" />
                      </Link>
                      <Link
                        to="/explore"
                        onClick={() => setShowAccountMenu(false)}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900"
                      >
                        <span className="text-xs font-medium">{language === 'en' ? 'Explore' : 'Khám phá'}</span>
                        <ChevronRight className="w-3 h-3 text-slate-300" />
                      </Link>
                      <Link
                        to="/search"
                        onClick={() => setShowAccountMenu(false)}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900"
                      >
                        <span className="text-xs font-medium">{language === 'en' ? 'Experiences' : 'Trải nghiệm'}</span>
                        <ChevronRight className="w-3 h-3 text-slate-300" />
                      </Link>
                    </div>

                    {/* Yêu thích */}
                    <Link
                      to="/profile/wishlist"
                      onClick={() => setShowAccountMenu(false)}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900 group cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <Heart className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-900 transition-colors shrink-0" />
                        <span className="text-xs font-medium">
                          {language === 'en' ? 'Wishlist' : 'Yêu thích'}
                        </span>
                      </div>
                      {wishlistCount > 0 ? (
                        <span className="min-w-[18px] h-4.5 px-1.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center justify-center tabular-nums">
                          {wishlistCount}
                        </span>
                      ) : (
                        <ChevronRight className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                      )}
                    </Link>

                    {/* Giỏ hàng */}
                    <Link
                      to="/cart"
                      onClick={() => setShowAccountMenu(false)}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900 group cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <ShoppingCart className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-900 transition-colors shrink-0" />
                        <span className="text-xs font-medium">
                          {language === 'en' ? 'Cart' : 'Giỏ hàng'}
                        </span>
                      </div>
                      {cartItemCount > 0 ? (
                        <span className="min-w-[18px] h-4.5 px-1.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center justify-center tabular-nums">
                          {cartItemCount}
                        </span>
                      ) : (
                        <ChevronRight className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                      )}
                    </Link>

                    {/* Vé đã đặt */}
                    <Link
                      to="/profile/orders"
                      onClick={() => setShowAccountMenu(false)}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900 group cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <CalendarCheck className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-900 transition-colors shrink-0" />
                        <span className="text-xs font-medium">
                          {language === 'en' ? 'My Bookings' : 'Vé đã đặt'}
                        </span>
                      </div>
                      <ChevronRight className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                    </Link>

                    {/* Tin nhắn */}
                    {isAuthenticated && (
                      <Link
                        to="/inbox"
                        onClick={() => setShowAccountMenu(false)}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900 group cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <MessageSquare className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-900 transition-colors shrink-0" />
                          <span className="text-xs font-medium">
                            {language === 'en' ? 'Messages' : 'Tin nhắn'}
                          </span>
                        </div>
                        <ChevronRight className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                      </Link>
                    )}

                    {/* Thông báo (authenticated only to avoid 401) */}
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={handleOpenNotifications}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-slate-700 hover:text-slate-900 group cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2">
                          <Bell className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-900 transition-colors shrink-0" />
                          <span className="text-xs font-medium">
                            {language === 'en' ? 'Notifications' : 'Thông báo'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {unreadNotifs > 0 && (
                            <span className="min-w-[18px] h-4.5 px-1.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center justify-center tabular-nums">
                              {unreadNotifs > 9 ? "9+" : unreadNotifs}
                            </span>
                          )}
                          <ChevronRight className="w-3 h-3 text-slate-300 group-hover:text-slate-500" />
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Logout Row if Authenticated */}
                  {isAuthenticated && (
                    <div className="p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAccountMenu(false);
                          void logoutSession();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-600 hover:text-rose-600 hover:bg-rose-50/60 transition-colors text-xs font-medium cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                        <span>{language === 'en' ? 'Sign Out' : 'Đăng xuất'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : accountMenuView === 'notifications' ? (
                /* Sub-view: Notifications List */
                <div>
                  <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                    <button
                      type="button"
                      onClick={() => setAccountMenuView('menu')}
                      className="flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>{language === 'en' ? 'Back' : 'Quay lại'}</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-slate-900">
                        {language === 'en' ? 'Notifications' : 'Thông báo'}
                      </span>
                      {unreadNotifs > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold tabular-nums">
                          {unreadNotifs}
                        </span>
                      )}
                    </div>
                    {unreadNotifs > 0 ? (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCheck className="w-3 h-3 text-slate-500" />
                        <span>{language === 'en' ? 'Mark all as read' : 'Đã đọc hết'}</span>
                      </button>
                    ) : <div className="w-12" />}
                  </div>

                  <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
                    {loadingNotifs ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        {language === 'en' ? 'Loading notifications...' : 'Đang tải thông báo...'}
                      </div>
                    ) : notifList.length > 0 ? (
                      notifList.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          className={`p-3.5 hover:bg-slate-50 transition-colors cursor-pointer flex items-start gap-3 ${
                            !n.isRead ? "bg-slate-50/70" : ""
                          }`}
                        >
                          {(() => {
                            const meta = getNotificationMeta(n.type, n.title, n.relatedEntityType);
                            return (
                              <div className={`w-8 h-8 rounded-xl ${meta.bg} flex items-center justify-center shrink-0 mt-0.5 shadow-2xs`}>
                                {meta.icon}
                              </div>
                            );
                          })()}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {localizeNotificationTitle(n.title, language)}
                              </p>
                              {!n.isRead && (
                                <span className="w-2 h-2 rounded-full bg-sky-600 shrink-0"></span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 line-clamp-2 mt-0.5 leading-relaxed">
                              {localizeNotificationBody(n.body, language)}
                            </p>
                            <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              <span>{new Date(n.createdAt).toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN')}</span>
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="p-8 text-center text-xs text-slate-500">
                        {language === 'en' ? 'No system notifications' : 'Không có thông báo hệ thống nào'}
                      </div>
                    )}
                    {notifHasMore && notifList.length > 0 && (
                      <div className="p-2.5 text-center bg-slate-50/60">
                        <button
                          type="button"
                          disabled={loadingMoreNotifs}
                          onClick={handleLoadMoreNotifications}
                          className="w-full h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                        >
                          {loadingMoreNotifs
                            ? (language === 'en' ? 'Loading...' : 'Đang tải...')
                            : (language === 'en' ? 'Load more' : 'Xem thêm')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : selectedNotif ? (
                /* Sub-view: Notification Detail */
                <div>
                  <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                    <button
                      type="button"
                      onClick={() => setAccountMenuView('notifications')}
                      className="flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>{language === 'en' ? 'Back' : 'Quay lại'}</span>
                    </button>
                    <span className="text-[11px] font-medium text-slate-500">
                      {language === 'en' ? 'Notification Details' : 'Chi tiết thông báo'}
                    </span>
                    <div className="w-8" />
                  </div>

                  <div className="p-4 space-y-3.5 max-h-[380px] overflow-y-auto">
                    <div className="flex items-start gap-3">
                      {(() => {
                        const meta = getNotificationMeta(selectedNotif.type, selectedNotif.title, selectedNotif.relatedEntityType);
                        return (
                          <div className={`w-9 h-9 rounded-xl ${meta.bg} flex items-center justify-center shrink-0 shadow-2xs`}>
                            {meta.icon}
                          </div>
                        );
                      })()}
                      <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-bold text-slate-900 leading-snug">
                          {localizeNotificationTitle(selectedNotif.title, language)}
                        </h4>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{new Date(selectedNotif.createdAt).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')}</span>
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 leading-relaxed whitespace-pre-line select-text">
                      {localizeNotificationBody(selectedNotif.body, language)}
                    </div>

                    {(selectedNotif.relatedEntityType === 'CONVERSATION' ||
                      selectedNotif.type === 'NEW_CHAT_MESSAGE' ||
                      selectedNotif.relatedEntityType === 'ORDER' ||
                      selectedNotif.relatedEntityType === 'SUB_ORDER' ||
                      selectedNotif.relatedEntityType === 'SERVICE_SLOT' ||
                      selectedNotif.type?.includes('ORDER') ||
                      selectedNotif.type?.includes('BOOKING') ||
                      selectedNotif.type?.includes('PAYMENT') ||
                      selectedNotif.type?.includes('CHECKIN') ||
                      selectedNotif.type?.includes('DISCOUNT') ||
                      selectedNotif.type?.includes('TRIP_REMINDER') ||
                      selectedNotif.type?.includes('MARINE_BRIEFING') ||
                      selectedNotif.type?.includes('WEATHER') ||
                      selectedNotif.type?.includes('SAFETY') ||
                      selectedNotif.type?.includes('REFUND') ||
                      selectedNotif.type?.includes('RESCHEDULE') ||
                      selectedNotif.type?.includes('REVIEW')) && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAccountMenu(false);
                          setAccountMenuView('menu');
                          const baseUrl = resolveNotificationTargetUrl(selectedNotif);
                          const targetUrl = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;
                          navigate(targetUrl);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                      >
                        <span>
                          {selectedNotif.relatedEntityType === 'CONVERSATION' || selectedNotif.type === 'NEW_CHAT_MESSAGE'
                            ? (language === 'en' ? 'Open Conversation' : 'Mở cuộc trò chuyện')
                            : selectedNotif.type?.includes('REVIEW')
                            ? (language === 'en' ? 'View Review & Partner Reply' : 'Xem đánh giá & Phản hồi đối tác')
                            : (language === 'en' ? 'View My Orders & Tickets' : 'Xem vé & Đơn hàng liên quan')}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
