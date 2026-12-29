import { useState, useEffect, useCallback, useRef } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useAuthHydrated } from "../hooks/useAuthHydrated";
import { createPortal } from "react-dom";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { notificationService } from "../services/notificationService";
import { communicationService, type MessageItem } from "../services/communicationService";
import { realtimeService } from "../services/realtimeService";
import { vendorProfileService } from "../services/vendorProfileService";
import { logoutSession } from "../services/sessionService";
import { buildUnauthenticatedAuthState } from "../services/sessionEvents";
import type { NotificationResponse } from "../types/notification";
import { 
  LayoutDashboard, 
  TrendingUp, 
  Ticket, 
  CalendarDays, 
  Sailboat, 
  Tag, 
  MessageSquare, 
  Wallet, 
  Landmark, 
  Scale, 
  LogOut, 
  Bell, 
  PanelLeftClose,
  PanelLeftOpen,
  CheckCheck,
  LifeBuoy,
  Star,
  Sparkles,
  ArrowRight,
  X
} from "lucide-react";
import { AtlasAvatar } from "../components/vendor/atlas/AtlasDesignSystem";
import { toast } from "../store/useToastStore";
import { formatDisplayCode } from "../utils/displayCode";
import { VendorCopilotDrawer } from "../components/vendor/copilot/VendorCopilotDrawer";
import { DraggableFloatingCopilot } from "../components/vendor/copilot/DraggableFloatingCopilot";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  exact?: boolean;
}

const NAV_GROUPS: NavItem[][] = [
  [
    { to: "/vendor", label: "Tổng quan", icon: LayoutDashboard, exact: true },
    { to: "/vendor/copilot", label: "Trợ lý Copilot", icon: Sparkles },
    { to: "/vendor/analytics", label: "Phân tích kinh doanh", icon: TrendingUp },
    { to: "/vendor/orders", label: "Đơn đặt chỗ & Vé", icon: Ticket },
    { to: "/vendor/messages", label: "Tin nhắn khách hàng", icon: MessageSquare },
    { to: "/vendor/schedule", label: "Lịch khởi hành", icon: CalendarDays },
  ],
  [
    { to: "/vendor/services", label: "Dịch vụ & Ca tour", icon: Sailboat },
    { to: "/vendor/equipment", label: "Quản lý thiết bị", icon: LifeBuoy },
    { to: "/vendor/promotions", label: "Mã khuyến mãi", icon: Tag },
    { to: "/vendor/reviews", label: "Đánh giá của khách", icon: Star },
  ],
  [
    { to: "/vendor/revenue", label: "Doanh thu & Đối soát", icon: Wallet },
    { to: "/vendor/payouts", label: "Quyết toán rút tiền", icon: Landmark },
    { to: "/vendor/disputes", label: "Khiếu nại & Hỗ trợ", icon: Scale },
  ],
];

const VENDOR_PAGE_ORDER: Record<string, number> = {
  "/vendor": 0,
  "/vendor/copilot": 0.5,
  "/vendor/analytics": 1,
  "/vendor/reports": 1,
  "/vendor/orders": 2,
  "/vendor/messages": 2.5,
  "/vendor/schedule": 3,
  "/vendor/services": 4,
  "/vendor/equipment": 5,
  "/vendor/services/new": 6,
  "/vendor/promotions": 6,
  "/vendor/reviews": 7,
  "/vendor/revenue": 8,
  "/vendor/payouts": 9,
  "/vendor/disputes": 10,
  "/vendor/profile": 11,
};

const VENDOR_LAYOUT_DEFAULT_NAME = "Đối tác DANASEA";

function getNotificationTarget(notification: NotificationResponse) {
  const entity = notification.relatedEntityType?.toUpperCase();
  const type = notification.type.toUpperCase();
  const id = notification.relatedEntityId?.trim();
  if (entity === "SUB_ORDER" || entity === "ORDER") {
    return {
      path: "/vendor/orders",
      label: entity === "SUB_ORDER" ? "Đơn đặt chỗ" : "Đơn tổng",
      prefix: entity === "SUB_ORDER" ? "SUB" : "ORD",
      orderParam: entity === "SUB_ORDER" ? "subOrderId" : "masterOrderId",
      icon: Ticket,
    };
  }
  if (entity === "DISPUTE" || type.includes("DISPUTE")) {
    return { path: id ? "/vendor/disputes/" + encodeURIComponent(id) : "/vendor/disputes", label: "Khiếu nại", prefix: "DISP", icon: Scale };
  }
  if (entity === "SERVICE" || type.includes("SERVICE")) {
    return { path: "/vendor/services", label: "Dịch vụ", prefix: "SRV", icon: Sailboat };
  }
  if (entity === "PAYOUT" || type.includes("PAYOUT") || type.includes("SETTLEMENT")) {
    return { path: "/vendor/payouts", label: entity === "SETTLEMENT" ? "Đối soát" : "Quyết toán", prefix: entity === "SETTLEMENT" ? "STL" : "PAYV", icon: Wallet };
  }
  if (entity === "REVIEW" || type.includes("REVIEW")) {
    return { path: "/vendor/reviews", label: "Đánh giá", prefix: "REV", icon: Star };
  }
  if (entity === "MESSAGE" || entity === "CONVERSATION" || type.includes("MESSAGE")) {
    return { path: "/vendor/messages", label: "Tin nhắn", icon: MessageSquare };
  }
  if (type.includes("ORDER")) {
    return { path: "/vendor/orders", label: "Đơn đặt chỗ", icon: Ticket };
  }
  if (type.includes("WEATHER") || type.includes("SLOT")) {
    return { path: "/vendor", label: "Ca khởi hành", prefix: "SLOT", icon: CalendarDays };
  }
  return { path: "/vendor", label: "Đối tượng liên quan", icon: Bell };
}

function formatNotificationTime(timestamp: string, fullDate = false): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
  return fullDate ? date.toLocaleString("vi-VN", { ...options, dateStyle: undefined, year: "numeric", month: "2-digit", day: "2-digit" })
    : date.toLocaleTimeString("vi-VN", options);
}


export function VendorLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, accessToken } = useAuthStore();
  const hydrated = useAuthHydrated();
  const isAuthorizedVendor = Boolean(
    hydrated && accessToken && isAuthenticated && user && user.role === "VENDOR"
  );

  const vendorDisplayName = user?.fullName || user?.email || VENDOR_LAYOUT_DEFAULT_NAME;

  useEffect(() => {
    if (!hydrated) return;
    if (!accessToken || !isAuthenticated) {
      const authState = buildUnauthenticatedAuthState(location);
      navigate("/auth", authState ? { replace: true, state: authState } : { replace: true });
      return;
    }
    if (user && user.role === "ADMIN") {
      navigate("/admin", { replace: true });
      return;
    }
    if (user && user.role !== "VENDOR") {
      toast.warning("Tài khoản chưa được kích hoạt quyền Đối tác vận hành.");
      navigate("/profile", { replace: true });
    }
  }, [hydrated, accessToken, isAuthenticated, user, navigate, location]);

  const [prevPath, setPrevPath] = useState(location.pathname);
  const [animationClass, setAnimationClass] = useState("animate-fade-in-up");

  const [isNotiOpen, setIsNotiOpen] = useState(false);
  const [notificationRouteKey, setNotificationRouteKey] = useState(location.key);
  const notificationTrigger = useRef<HTMLButtonElement>(null);
  const notificationPopover = useRef<HTMLDivElement>(null);
  const notificationDialog = useRef<HTMLDialogElement>(null);
  const [selectedNoti, setSelectedNoti] = useState<NotificationResponse | null>(null);
  const [notifications, setNotifications] = useState<NotificationResponse[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const pathnameRef = useRef(location.pathname);
  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);
  const [notificationStatus, setNotificationStatus] = useState<"loading" | "ready" | "error">("loading");
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const notificationLoad = useRef<Promise<void> | null>(null);
  const lastNotificationLoad = useRef(0);
  const notificationRevision = useRef(0);
  const pendingReads = useRef(new Set<string>());
  const [verificationStatus, setVerificationStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | null>(null);

  useEffect(() => {
    if (!isAuthorizedVendor) return;
    let active = true;
    vendorProfileService
      .getProfile()
      .then((profile) => {
        if (!active) return;
        setVerificationStatus(profile?.verificationStatus ?? null);
      })
      .catch(() => {
        if (active) setVerificationStatus(null);
      });
    return () => {
      active = false;
    };
  }, [isAuthorizedVendor]);

  // Click-to-toggle collapsible sidebar state
  const [isExpanded, setIsExpanded] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("danasea_vendor_sidebar_pinned") === "true";
    }
    return false;
  });

  useEffect(() => {
    localStorage.setItem("danasea_vendor_sidebar_pinned", String(isExpanded));
  }, [isExpanded]);

  const loadNotifications = useCallback(() => {
    if (notificationLoad.current) return notificationLoad.current;
    const revision = notificationRevision.current;
    const request = Promise.resolve().then(async () => {
      setNotificationStatus("loading");
      const [list, unread] = await Promise.allSettled([
        notificationService.getMyNotifications(0, 15),
        notificationService.getUnreadCount(),
      ]);
      if (list.status === "fulfilled") {
        if (revision === notificationRevision.current) setNotifications(list.value.content ?? []);
        lastNotificationLoad.current = Date.now();
        setNotificationStatus("ready");
      } else {
        setNotificationStatus("error");
      }
      if (unread.status === "fulfilled" && revision === notificationRevision.current) {
        setUnreadCount(unread.value);
      }
    }).finally(() => {
      notificationLoad.current = null;
    });
    notificationLoad.current = request;
    return request;
  }, []);

  const handleMarkAllAsRead = async () => {
    if (isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      await notificationService.markAllAsRead();
      notificationRevision.current++;
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      toast.success("Đã đánh dấu tất cả thông báo là đã đọc.");
    } catch {
      toast.error("Không thể đánh dấu đã đọc. Vui lòng thử lại sau.");
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleNotificationClick = async (noti: NotificationResponse) => {
    const isChatNotif =
      noti.type?.toUpperCase() === "NEW_CHAT_MESSAGE" ||
      noti.relatedEntityType?.toUpperCase() === "CONVERSATION";
    setIsNotiOpen(false);
    if (isChatNotif) {
      setSelectedNoti(null);
      const convId = noti.relatedEntityId?.trim();
      navigate(
        convId
          ? { pathname: "/vendor/messages", search: `?convId=${encodeURIComponent(convId)}` }
          : "/vendor/messages"
      );
    } else {
      setSelectedNoti(noti);
    }
    if (noti.isRead || isMarkingAll || pendingReads.current.has(noti.id)) return;
    pendingReads.current.add(noti.id);
    try {
      await notificationService.markAsRead(noti.id);
      notificationRevision.current++;
      setNotifications((prev) =>
        prev.map((n) => (n.id === noti.id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      toast.error("Không thể đánh dấu thông báo đã đọc.");
    } finally {
      pendingReads.current.delete(noti.id);
    }
  };

  useEffect(() => {
    if (!isAuthorizedVendor) return;
    void loadNotifications();

    const unsubCreated = realtimeService.subscribe<NotificationResponse>("notification.created", (incoming) => {
      if (!incoming?.id) return;
      const isChatNotif =
        incoming.type?.toUpperCase() === "NEW_CHAT_MESSAGE" ||
        incoming.relatedEntityType?.toUpperCase() === "CONVERSATION";
      notificationRevision.current++;
      setNotifications((prev) => {
        const idx = prev.findIndex((n) => n.id === incoming.id);
        if (idx !== -1) {
          return [incoming, ...prev.filter((n) => n.id !== incoming.id)];
        }
        return [incoming, ...prev];
      });
      if (isChatNotif) {
        void notificationService.getUnreadCount().then((count) => {
          notificationRevision.current++;
          setUnreadCount(count);
        });
        if (pathnameRef.current !== "/vendor/messages") {
          toast.info(`${incoming.title}: ${incoming.body}`);
        }
      } else if (!incoming.isRead) {
        setUnreadCount((prev) => prev + 1);
      }
    });

    const unsubRead = realtimeService.subscribe<{ notificationId?: string; readAll?: boolean }>(
      "notification.read",
      (payload) => {
        if (payload?.readAll) {
          notificationRevision.current++;
          setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
          setUnreadCount(0);
          return;
        }
        if (payload?.notificationId) {
          notificationRevision.current++;
          let wasUnread = false;
          setNotifications((prev) =>
            prev.map((n) => {
              if (n.id === payload.notificationId) {
                if (!n.isRead) wasUnread = true;
                return { ...n, isRead: true };
              }
              return n;
            }),
          );
          if (wasUnread) {
            setUnreadCount((prev) => Math.max(0, prev - 1));
          }
        }
      },
    );

    const unsubConnected = realtimeService.subscribe("connected", () => {
      void loadNotifications();
    });

    const refreshUnreadChats = () => {
      communicationService
        .getConversations(0, 50)
        .then((res) => {
          const total = (res.content ?? []).reduce((sum, c) => sum + (Number(c.unreadCount) || 0), 0);
          setUnreadChatCount(total);
        })
        .catch(() => {});
    };
    refreshUnreadChats();

    const unsubChatMsg = realtimeService.subscribe<MessageItem>("chat.message", (msg) => {
      const currentUserId = useAuthStore.getState().user?.id;
      if (msg && msg.senderId && currentUserId && msg.senderId !== currentUserId) {
        refreshUnreadChats();
      }
    });
    const unsubChatConnected = realtimeService.subscribe("connected", () => {
      refreshUnreadChats();
    });
    const onVendorMessagesRead = () => {
      refreshUnreadChats();
    };
    window.addEventListener("danasea:vendor-messages-read", onVendorMessagesRead);

    return () => {
      unsubCreated();
      unsubRead();
      unsubConnected();
      unsubChatMsg();
      unsubChatConnected();
      window.removeEventListener("danasea:vendor-messages-read", onVendorMessagesRead);
    };
  }, [isAuthorizedVendor, loadNotifications]);

  useEffect(() => {
    if (!isNotiOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const path = event.composedPath();
      const inside = [notificationTrigger.current, notificationPopover.current, notificationDialog.current]
        .some((element) => element && path.includes(element));
      if (!inside) setIsNotiOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setIsNotiOpen(false);
      notificationTrigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isNotiOpen]);

  const hasSelectedNotification = selectedNoti !== null;
  useEffect(() => {
    if (!hasSelectedNotification) return;
    const dialog = notificationDialog.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, [hasSelectedNotification]);

  const closeNotificationDetails = () => {
    notificationDialog.current?.close();
    setSelectedNoti(null);
    notificationTrigger.current?.focus();
  };

  const selectedTarget = selectedNoti ? getNotificationTarget(selectedNoti) : null;
  const selectedEntityId = selectedNoti?.relatedEntityId?.trim();
  const isOrderNotification = selectedTarget?.path === "/vendor/orders";
  const isChatNotification = selectedTarget?.path === "/vendor/messages";
  const openRelatedEntity = () => {
    if (!selectedTarget || !selectedEntityId) return;
    setSelectedNoti(null);
    if (isOrderNotification && selectedTarget.orderParam) {
      const params = new URLSearchParams(location.pathname === "/vendor/orders" ? location.search : "");
      params.delete("subOrderId");
      params.delete("masterOrderId");
      params.set(selectedTarget.orderParam, selectedEntityId);
      navigate({ pathname: selectedTarget.path, search: params.toString() });
    } else if (isChatNotification) {
      navigate({
        pathname: "/vendor/messages",
        search: `?convId=${encodeURIComponent(selectedEntityId)}`,
      });
    } else {
      navigate(selectedTarget.path);
    }
  };

  if (location.key !== notificationRouteKey) {
    setNotificationRouteKey(location.key);
    setIsNotiOpen(false);
    setSelectedNoti(null);
  }

  if (!hydrated) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-600">
        <p className="text-sm font-semibold">Đang khôi phục phiên làm việc…</p>
      </div>
    );
  }

  if (!accessToken || !isAuthenticated || (user && user.role !== "VENDOR")) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-600">
        <p className="text-sm font-semibold">Chuyển hướng xác thực tài khoản đối tác...</p>
      </div>
    );
  }

  if (location.pathname !== prevPath) {
    const prevOrder = VENDOR_PAGE_ORDER[prevPath] ?? 0;
    const currentOrder = VENDOR_PAGE_ORDER[location.pathname] ?? 0;
    setPrevPath(location.pathname);
    if (currentOrder > prevOrder) {
      setAnimationClass("animate-slide-in-right");
    } else if (currentOrder < prevOrder) {
      setAnimationClass("animate-slide-in-left");
    } else {
      setAnimationClass("animate-fade-in-up");
    }
  }

  return (
    <div className="flex h-screen bg-background overflow-hidden print:h-auto print:overflow-visible print:bg-white">
      {/* Spacer so main content matches sidebar width */}
      <div
        className={`shrink-0 transition-all duration-200 ease-in-out print:hidden ${
          isExpanded ? "w-64" : "w-[68px]"
        }`}
      />

      {/* Click-to-Toggle Collapsible Sidebar */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-30 bg-white border-r border-slate-200/80 flex flex-col justify-between select-none print:hidden transition-[width,box-shadow] duration-200 ease-out ${
          isExpanded ? "w-64 shadow-sm" : "w-[68px]"
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* Brand Header + Sidebar Toggle */}
          <div className="h-16 px-3 border-b border-slate-200/80 flex items-center justify-between shrink-0 overflow-hidden">
            {isExpanded ? (
              <>
                <div
                  className="flex items-center gap-3 cursor-pointer shrink-0 pl-0.5"
                  onClick={() => navigate("/vendor")}
                  title="DANASEA Kênh đối tác"
                >
                  <img
                    src="/images/danasea-logo-sm.png"
                    alt="DANASEA Logo"
                    className="w-9 h-9 object-contain rounded-xl shrink-0 shadow-xs"
                  />
                  <div className="flex flex-col">
                    <span className="font-extrabold text-base tracking-tight text-slate-900 leading-none">
                      DANASEA
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium mt-1 whitespace-nowrap">
                      Kênh đối tác
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                  title="Thu gọn thanh bên"
                  aria-label="Thu gọn thanh bên"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsExpanded(true)}
                className="w-10 h-10 flex items-center justify-center mx-auto rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                title="Mở rộng thanh bên"
                aria-label="Mở rộng thanh bên"
              >
                <PanelLeftOpen className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Navigation Links (Locked X/Y-position across collapsed/expanded, hidden scrollbar so rail width never squeezes) */}
          <nav className="p-3 flex flex-col gap-2 overflow-y-auto overflow-x-hidden flex-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {NAV_GROUPS.map((items, gIdx) => (
              <div key={gIdx} className="flex flex-col gap-1">
                {gIdx > 0 && <div className="my-1 mx-2 border-t border-slate-200/70" />}

                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.exact}
                    title={!isExpanded ? item.label : undefined}
                    className={({ isActive }) =>
                      `group flex items-center h-10 px-3 rounded-xl text-sm font-medium transition-colors duration-150 relative ${
                        isExpanded ? "w-full" : "w-11"
                      } ${
                        isActive
                          ? "bg-slate-900 text-white shadow-xs font-semibold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80"
                      }`
                    }
                  >
                    {({ isActive }) => {
                      const showChatBadge = item.to === "/vendor/messages" && unreadChatCount > 0;
                      return (
                        <>
                          <div className="relative shrink-0 flex items-center justify-center">
                            <item.icon
                              className={`w-5 h-5 shrink-0 transition-colors ${
                                isActive ? "text-white" : "text-slate-500 group-hover:text-slate-900"
                              }`}
                              strokeWidth={1.75}
                            />
                            {showChatBadge && !isExpanded && (
                              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
                            )}
                          </div>
                          <span
                            className={`truncate whitespace-nowrap transition-all duration-200 ${
                              isExpanded
                                ? "opacity-100 max-w-[180px] ml-3"
                                : "opacity-0 max-w-0 ml-0 overflow-hidden"
                            }`}
                          >
                            {item.label}
                          </span>
                          {isExpanded && showChatBadge && (
                            <span
                              className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono tabular-nums ${
                                isActive ? "bg-white/20 text-white" : "bg-rose-100 text-rose-700"
                              }`}
                            >
                              {unreadChatCount > 99 ? "99+" : unreadChatCount}
                            </span>
                          )}
                        </>
                      );
                    }}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        </div>

        {/* Footer info: Notifications, Profile & Logout in Sidebar */}
        <div className="p-3 border-t border-slate-200/80 flex flex-col gap-2 shrink-0">
          {/* Notifications in Sidebar */}
          <div className="relative">
            <button
              ref={notificationTrigger}
              type="button"
              aria-label={unreadCount > 0 ? "Thông báo, " + unreadCount + " chưa đọc" : "Thông báo"}
              aria-expanded={isNotiOpen}
              aria-controls={isNotiOpen ? "vendor-notification-popover" : undefined}
              onClick={() => {
                if (!isNotiOpen && Date.now() - lastNotificationLoad.current > 30_000) void loadNotifications();
                setIsNotiOpen(!isNotiOpen);
              }}
              title={!isExpanded ? `Thông báo ${unreadCount > 0 ? `(${unreadCount})` : ''}` : undefined}
              className={`group flex items-center h-10 px-3 rounded-xl text-sm font-medium transition-colors duration-150 cursor-pointer relative ${
                isExpanded ? "w-full" : "w-11"
              } ${
                isNotiOpen
                  ? "bg-slate-900 text-white shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80"
              }`}
            >
              <div className="relative shrink-0 flex items-center justify-center">
                <Bell
                  className={`w-5 h-5 transition-colors ${
                    isNotiOpen ? "text-white" : "text-slate-500 group-hover:text-slate-900"
                  }`}
                  strokeWidth={1.75}
                />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
                )}
              </div>
              <span
                className={`truncate whitespace-nowrap transition-all duration-200 ${
                  isExpanded
                    ? "opacity-100 max-w-[150px] ml-3"
                    : "opacity-0 max-w-0 ml-0 overflow-hidden"
                }`}
              >
                Thông báo
              </span>
              {isExpanded && unreadCount > 0 && (
                <span className="ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono bg-rose-100 text-rose-700">
                  {unreadCount}
                </span>
              )}
            </button>

            {isNotiOpen && createPortal(
              <div
                id="vendor-notification-popover"
                ref={notificationPopover}
                role="region"
                aria-labelledby="vendor-notification-heading"
                className={`fixed inset-x-3 bottom-16 z-50 flex max-h-[min(28rem,calc(100dvh-5rem))] flex-col overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-200 sm:right-auto animate-scale-in ${
                  isExpanded ? "sm:left-[264px] sm:w-[min(24rem,calc(100vw-17.25rem))]" : "sm:left-[74px] sm:w-96"
                }`}
              >
                <header className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-2">
                  <div className="flex items-center gap-2">
                    <h2 id="vendor-notification-heading" className="text-sm font-semibold text-slate-900">Thông báo đối tác</h2>
                    {unreadCount > 0 && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-rose-700" aria-label={unreadCount + " chưa đọc"}>
                        {unreadCount}
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllAsRead}
                      disabled={isMarkingAll || notificationStatus === "loading"}
                      className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md px-1 text-xs font-semibold text-sky-700 hover:underline focus-visible:ring-2 focus-visible:ring-sky-700 disabled:opacity-50"
                    >
                      <CheckCheck className="size-4" aria-hidden="true" />
                      Đọc tất cả
                    </button>
                  )}
                </header>

                <div className="min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100">
                  {notificationStatus === "loading" ? (
                    <p role="status" className="px-4 py-8 text-center text-sm text-slate-600">Đang tải thông báo…</p>
                  ) : notificationStatus === "error" ? (
                    <div className="px-4 py-6 text-center text-sm text-slate-700">
                      <p role="alert">Không thể tải thông báo.</p>
                      <button type="button" onClick={() => void loadNotifications()} className="mt-2 min-h-8 rounded-md px-2 font-semibold text-sky-700 hover:underline focus-visible:ring-2 focus-visible:ring-sky-700">
                        Thử lại
                      </button>
                    </div>
                  ) : notifications.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-slate-600">Chưa có thông báo nào</p>
                  ) : notifications.map((noti) => {
                    const { icon: NotificationIcon } = getNotificationTarget(noti);
                    return (
                      <button
                        key={noti.id}
                        type="button"
                        onClick={() => void handleNotificationClick(noti)}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-700 ${
                          noti.isRead ? "hover:bg-slate-50" : "bg-sky-50/70 hover:bg-sky-100/60"
                        }`}
                      >
                        <NotificationIcon className={`mt-0.5 size-4 shrink-0 ${noti.isRead ? "text-slate-500" : "text-sky-700"}`} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className={`line-clamp-2 text-sm leading-5 text-slate-900 ${noti.isRead ? "font-medium" : "font-semibold"}`}>
                              {noti.title}
                            </span>
                            {noti.createdAt && (
                              <time dateTime={noti.createdAt} title={formatNotificationTime(noti.createdAt, true)} className="shrink-0 text-xs leading-5 tabular-nums text-slate-600">
                                {formatNotificationTime(noti.createdAt)}
                              </time>
                            )}
                          </span>
                          <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-600">{noti.body}</span>
                        </span>
                        {!noti.isRead && (
                          <>
                            <span className="mt-1.5 size-2 shrink-0 rounded-full bg-sky-600" aria-hidden="true" />
                            <span className="sr-only">Chưa đọc</span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>

                <footer className="flex shrink-0 justify-center border-t border-slate-100 px-4 py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsNotiOpen(false);
                      notificationTrigger.current?.focus();
                    }}
                    className="min-h-8 rounded-md px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-sky-700"
                  >
                    Đóng
                  </button>
                </footer>
              </div>,
              document.body,
            )}
          </div>

          {/* Account Profile Card */}
          <div
            onClick={() => navigate("/vendor/profile")}
            title={!isExpanded ? vendorDisplayName : undefined}
            className={`group flex items-center h-12 rounded-xl transition-all duration-150 cursor-pointer ${
              isExpanded 
                ? "px-2.5 w-full bg-slate-50 hover:bg-slate-100/90 border border-slate-200/60" 
                : "w-10 justify-center mx-auto"
            }`}
          >
            <AtlasAvatar name={vendorDisplayName} size="sm" />
            {isExpanded && (
              <div className="flex flex-col min-w-0 ml-2.5 text-left flex-1">
                <span className="text-xs font-bold text-slate-900 truncate leading-tight">
                  {vendorDisplayName}
                </span>
                <span className="text-[10px] text-slate-400 font-medium truncate mt-0.5">
                  Đối tác vận hành
                </span>
              </div>
            )}
          </div>

          {/* Logout Button */}
          <button
            onClick={async () => {
              await logoutSession();
              navigate("/auth", { replace: true });
            }}
            title={!isExpanded ? "Đăng xuất" : undefined}
            className={`group flex items-center h-9 px-3 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors duration-150 cursor-pointer ${
              isExpanded ? "w-full" : "w-11"
            }`}
          >
            <span className="w-5 h-5 flex items-center justify-center shrink-0">
              <LogOut className="w-4 h-4 text-rose-500" strokeWidth={1.75} />
            </span>
            <span
              className={`truncate whitespace-nowrap transition-all duration-200 ${
                isExpanded
                  ? "opacity-100 max-w-[180px] ml-3"
                  : "opacity-0 max-w-0 ml-0 overflow-hidden"
              }`}
            >
              Đăng xuất
            </span>
          </button>
        </div>
      </aside>

      {/* Main dynamic outlet */}
      <div className="flex-1 flex flex-col min-w-0 h-full print:block print:w-full print:m-0 print:p-0">
        {(verificationStatus === "PENDING" || verificationStatus === "REJECTED") && (
          <div
            role="status"
            className={`px-5 py-2.5 text-xs flex items-center justify-between gap-3 border-b shrink-0 print:hidden ${
              verificationStatus === "REJECTED"
                ? "bg-rose-50 border-rose-200 text-rose-900"
                : "bg-amber-50 border-amber-200 text-amber-900"
            }`}
          >
            <span>
              {verificationStatus === "REJECTED"
                ? "Hồ sơ đối tác bị từ chối. Vui lòng cập nhật giấy tờ pháp lý và gửi duyệt lại."
                : "Hồ sơ đối tác đang chờ xét duyệt. Một số tính năng mở bán có thể bị giới hạn."}
            </span>
            <button
              type="button"
              onClick={() => navigate("/vendor/profile")}
              className="font-semibold underline shrink-0 cursor-pointer"
            >
              Mở hồ sơ
            </button>
          </div>
        )}
        <main
          className={`flex-1 print:overflow-visible print:h-auto print:w-full print:m-0 print:p-0 ${
            location.pathname === "/vendor/copilot" || location.pathname === "/vendor/messages"
              ? "flex flex-col overflow-hidden h-full min-h-0"
              : "overflow-y-auto overflow-x-hidden"
          }`}
        >
          <div
            key={location.pathname}
            onAnimationEnd={() => setAnimationClass("")}
            className={`min-h-full flex flex-col ${
              location.pathname === "/vendor/copilot" || location.pathname === "/vendor/messages"
                ? "flex-1 h-full min-h-0 overflow-hidden"
                : animationClass
            }`}
          >
            <Outlet />
          </div>
        </main>
      </div>

      {/* Draggable Floating Copilot Trigger Button */}
      <DraggableFloatingCopilot />

      {/* Vendor Copilot Slide-over Drawer */}
      <VendorCopilotDrawer />


      {selectedNoti && selectedTarget && createPortal(
        <dialog
          ref={notificationDialog}
          aria-labelledby="vendor-notification-title"
          onCancel={(event) => {
            event.preventDefault();
            closeNotificationDetails();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeNotificationDetails();
          }}
          className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100%-2rem))] max-w-none overflow-y-auto rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/45"
        >
          <div className="space-y-4 p-5 sm:p-6">
            <header className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <selectedTarget.icon className="mt-0.5 size-5 shrink-0 text-sky-700" aria-hidden="true" />
                <div>
                  <h2 id="vendor-notification-title" className="break-words text-lg font-semibold leading-6">{selectedNoti.title}</h2>
                  {selectedNoti.createdAt && (
                    <time dateTime={selectedNoti.createdAt} className="mt-1 block text-xs tabular-nums text-slate-600">
                      {formatNotificationTime(selectedNoti.createdAt, true)}
                    </time>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={closeNotificationDetails}
                aria-label="Đóng chi tiết thông báo"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-sky-700"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </header>

            <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-6 text-slate-700">{selectedNoti.body}</p>

            {isOrderNotification && (!selectedEntityId || !selectedTarget.orderParam) ? (
              <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                Thông báo chưa có mã đơn đặt chỗ hoặc mã đơn tổng để mở chi tiết.
              </p>
            ) : selectedEntityId && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
                <span className="font-medium">
                  {selectedTarget.label}{selectedTarget.prefix && (" #" + formatDisplayCode(selectedEntityId, selectedTarget.prefix))}
                </span>
                <button
                  type="button"
                  onClick={openRelatedEntity}
                  className="inline-flex min-h-8 items-center gap-1 rounded-md font-semibold text-sky-800 hover:underline focus-visible:ring-2 focus-visible:ring-sky-700"
                >
                  {isOrderNotification ? "Xem chi tiết đơn" : "Xem chi tiết"}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            )}

            <footer className="flex justify-end">
              <button
                type="button"
                onClick={closeNotificationDetails}
                className="min-h-9 rounded-lg bg-slate-100 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-sky-700"
              >
                Đóng
              </button>
            </footer>
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  );
}
