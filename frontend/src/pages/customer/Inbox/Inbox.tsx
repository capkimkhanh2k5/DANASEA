import React, { useState, useEffect, useRef, useCallback } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { notificationService } from "../../../services/notificationService";
import type { NotificationResponse } from "../../../types/notification";
import { communicationService, type ConversationItem, type MessageItem } from "../../../services/communicationService";
import { disputeService } from "../../../services/disputeService";
import { realtimeService } from "../../../services/realtimeService";
import { useAuthStore } from "../../../store/useAuthStore";
import { useAuthHydrated } from "../../../hooks/useAuthHydrated";
import { buildUnauthenticatedAuthState } from "../../../services/sessionEvents";
import { useLanguageStore } from "../../../store/useLanguageStore";
import { toast } from "../../../store/useToastStore";
import {
  localizeNotificationTitle,
  localizeNotificationBody,
  resolveNotificationTargetUrl,
} from "../../../utils/notificationLocalization";
import { formatDisplayCode } from "../../../utils/displayCode";
import {
  MessageSquare,
  Bell,
  Search,
  Send,
  ArrowRight,
  ArrowLeft,
  Loader2,
  BellOff,
  CalendarCheck,
  Store,
  ThumbsUp,
  Check,
  CheckCheck,
  Paperclip,
  Image as ImageIcon,
  ShoppingBag,
  Compass,
  X,
} from "lucide-react";
import { CustomerContextPinButton, type CustomerPinnedContext } from "../../../components/customer/CustomerContextPinButton";
import { AttachedContextCard } from "../../../components/customer/AttachedContextCard";
import { parseMessageAttachment } from "../../../utils/messageAttachment";

export function Inbox() {
  const LIKE_REACTION = String.fromCodePoint(0x1f44d);
  const location = useLocation();
  const hydrated = useAuthHydrated();
  const { language } = useLanguageStore();
  const isEn = language === 'en';
  const [searchParams, setSearchParams] = useSearchParams();
  const tabQuery = searchParams.get("tab");
  const convIdQuery = searchParams.get("convId");
  const activeTab = tabQuery === "notifications" ? "notifications" : "messages";
  const setActiveTab = (tab: "messages" | "notifications") => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("tab", tab);
      return next;
    });
  };

  const { user, isAuthenticated } = useAuthStore();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [vendorNames, setVendorNames] = useState<Record<string, string>>({});
  const [defaultConvId, setDefaultConvId] = useState<string | null>();
  const activeConvId = convIdQuery ?? defaultConvId ?? null;
  const selectConversation = (id: string | null) => {
    setDefaultConvId(id);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("tab", "messages");
      if (id) next.set("convId", id);
      else next.delete("convId");
      return next;
    });
  };
  const conversationRequest = useRef(0);
  const cancelConversationRequest = useCallback(() => { conversationRequest.current++; }, []);
  const activeConvIdRef = useRef<string | null>(activeConvId);
  useEffect(() => {
    activeConvIdRef.current = activeConvId;
  }, [activeConvId]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const activeMessages = messages.filter((message) => message.conversationId === activeConvId);
  const lastSequenceRef = useRef<number>(0);
  const [inputMessage, setInputMessage] = useState("");
  const [pinnedContext, setPinnedContext] = useState<CustomerPinnedContext | null>(null);
  const [loadingConv, setLoadingConv] = useState(false);
  const [convError, setConvError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");
  const [notifications, setNotifications] = useState<NotificationResponse[]>([]);
  const [activeNotifId, setActiveNotifId] = useState<string | null>(null);
  const [notifSearch, setNotifSearch] = useState("");
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [notifRetryNonce, setNotifRetryNonce] = useState(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load notifications whenever authenticated so unread badge is always accurate
  useEffect(() => {
    let ignore = false;
    const run = async () => {
      if (isAuthenticated) {
        setLoadingNotifs(true);
        setNotifError(null);
        try {
          const res = await notificationService.getMyNotifications(0, 50);
          if (!ignore) {
            const list = res.content || [];
            setNotifications(list);
            setActiveNotifId((prev) => prev || (list.length > 0 ? list[0].id : null));
          }
        } catch {
          if (!ignore) {
            setNotifications([]);
            setNotifError(isEn ? "Could not load notifications." : "Không thể tải thông báo hệ thống.");
          }
        } finally {
          if (!ignore) setLoadingNotifs(false);
        }
      }
    };
    run();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, isEn, notifRetryNonce]);

  // Include the linked conversation even when it falls outside the first page.
  const loadConversations = useCallback(async () => {
    if (!isAuthenticated) return;
    const request = ++conversationRequest.current;
    try {
      setLoadingConv(true);
      setConvError(null);
      const items = await communicationService.listWithTarget(convIdQuery);
      if (request !== conversationRequest.current) return;
      setConversations(items);

      setDefaultConvId((prev) => prev === undefined ? items[0]?.id ?? null : prev);

      // Fetch vendor names independently so 1 failing vendor never breaks the list
      const namesMap: Record<string, string> = {};
      await Promise.allSettled(
        items.map(async (c) => {
          if (!namesMap[c.vendorId]) {
            const info = await communicationService.getVendorInfo(c.vendorId);
            namesMap[c.vendorId] = info.businessName;
          }
        })
      );
      if (request === conversationRequest.current) setVendorNames((prev) => ({ ...prev, ...namesMap }));
    } catch {
      if (request === conversationRequest.current) {
        setConvError(isEn ? "Could not load conversations." : "Không thể tải danh sách hội thoại.");
      }
    } finally {
      if (request === conversationRequest.current) setLoadingConv(false);
    }
  }, [isAuthenticated, convIdQuery, isEn]);

  useEffect(() => {
    if (isAuthenticated) {
      loadConversations();
    }
    return cancelConversationRequest;
  }, [isAuthenticated, loadConversations, cancelConversationRequest]);

  // Load messages for active conversation (supports incremental delta via afterSequence)
  const loadMessages = useCallback(async (convId: string, incremental = false) => {
    try {
      const params =
        incremental && lastSequenceRef.current > 0
          ? { afterSequence: lastSequenceRef.current }
          : undefined;
      const msgs = params
        ? await communicationService.getMessages(convId, params)
        : await communicationService.getMessageHistory(convId);
      if (activeConvIdRef.current !== convId) return;
      if (incremental && lastSequenceRef.current > 0) {
        if (msgs.length > 0) {
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...msgs.filter((m) => !seen.has(m.id))];
          });
        }
      } else {
        setMessages(msgs);
        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
        );
        window.dispatchEvent(new CustomEvent('danasea:messages-read'));
      }
      const maxSeq = msgs.reduce((max, m) => Math.max(max, Number(m.sequence) || 0), lastSequenceRef.current);
      lastSequenceRef.current = maxSeq;
    } catch {
      // Non-fatal during polling
    }
  }, []);

  // Polling for live messages while chat is open and tab is visible
  useEffect(() => {
    if (!activeConvId || activeTab !== "messages") return;

    lastSequenceRef.current = 0;
    void loadMessages(activeConvId, false);

    const pollIfVisible = () => {
      if (realtimeService.isConnected()) return;
      if (typeof document !== "undefined" && document.hidden) return;
      void loadMessages(activeConvId, true);
    };

    const interval = setInterval(pollIfVisible, 3500);
    const handleVisibility = () => {
      if (!document.hidden) void loadMessages(activeConvId, true);
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const unsubChat = realtimeService.subscribe<MessageItem>("chat.message", (incoming) => {
      if (!incoming?.id || !incoming.conversationId) return;
      setConversations((prev) =>
        prev.map((c) =>
          c.id === incoming.conversationId
            ? {
                ...c,
                lastMessage: incoming,
                updatedAt: incoming.createdAt,
                unreadCount:
                  incoming.conversationId !== activeConvIdRef.current && incoming.senderId !== user?.id
                    ? (Number(c.unreadCount) || 0) + 1
                    : c.unreadCount,
              }
            : c,
        ),
      );
      if (incoming.conversationId === activeConvIdRef.current && !document.hidden) {
        lastSequenceRef.current = Math.max(lastSequenceRef.current, Number(incoming.sequence) || 0);
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        if (incoming.senderId !== user?.id) {
          void communicationService.markMessageRead(incoming.conversationId, incoming.id).then(() => {
            window.dispatchEvent(new CustomEvent("danasea:messages-read"));
          }).catch(() => {});
        }
      }
    });

    const unsubConnected = realtimeService.subscribe("connected", () => {
      if (activeConvIdRef.current) {
        void loadMessages(activeConvIdRef.current, true);
      }
    });

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      unsubChat();
      unsubConnected();
    };
  }, [activeConvId, activeTab, loadMessages, user?.id]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const unsubNotif = realtimeService.subscribe<NotificationResponse>("notification.created", (incoming) => {
      if (!incoming?.id) return;
      setNotifications((prev) => [incoming, ...prev.filter((n) => n.id !== incoming.id)]);
    });
    const unsubRead = realtimeService.subscribe<{ notificationId?: string; readAll?: boolean }>(
      "notification.read",
      ({ notificationId, readAll }) => {
        setNotifications((prev) => prev.map((n) => readAll || n.id === notificationId ? { ...n, isRead: true } : n));
      },
    );
    return () => {
      unsubNotif();
      unsubRead();
    };
  }, [isAuthenticated]);

  const handleMarkNotificationRead = async (notifId: string) => {
    try {
      await notificationService.markAsRead(notifId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n))
      );
    } catch {
      // Keep UI responsive
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      toast.error(isEn ? "Could not mark all notifications as read." : "Không thể đánh dấu tất cả đã đọc.");
    }
  };

  // Auto-scroll on new messages (internal container only)
  useEffect(() => {
    if (activeConvId && messages.length > 0 && chatScrollContainerRef.current) {
      chatScrollContainerRef.current.scrollTop = chatScrollContainerRef.current.scrollHeight;
    }
  }, [activeConvId, messages.length]);

  const activeConversation = conversations.find((c) => c.id === activeConvId);
  const activeVendorName = activeConversation
    ? vendorNames[activeConversation.vendorId] || (isEn ? "Tour Operator" : "Nhà điều hành tour")
    : (isEn ? "Chat" : "Đoạn chat");

  if (!hydrated) {
    return <main className="min-h-screen bg-slate-50 pt-24 pb-16" />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/auth" replace state={buildUnauthenticatedAuthState(location)} />;
  }

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!inputMessage.trim() && !pinnedContext) || !activeConvId || sending) return;

    const prevInput = inputMessage;
    const prevPinned = pinnedContext;
    const trimmed = prevInput.trim();
    const textToSend = prevPinned
      ? `[Đính kèm ${prevPinned.type === 'ORDER' ? 'Đơn hàng' : 'Dịch vụ'}: ${prevPinned.title || prevPinned.label} (ID: ${prevPinned.id})]${trimmed ? `\n${trimmed}` : ''}`
      : trimmed;
    setInputMessage("");
    setPinnedContext(null);
    setSending(true);

    try {
      const saved = await communicationService.sendMessage(activeConvId, textToSend);
      setMessages((prev) => [...prev, saved]);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConvId
            ? { ...c, lastMessage: saved, updatedAt: saved.createdAt }
            : c
        )
      );
    } catch {
      setInputMessage(prevInput);
      setPinnedContext(prevPinned);
      toast.error(isEn ? "Could not send message. Please try again." : "Không thể gửi tin nhắn. Vui lòng thử lại.");
    } finally {
      setSending(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const handleSendLike = async () => {
    if (!activeConvId || sending) return;
    setSending(true);
    try {
      const saved = await communicationService.sendMessage(activeConvId, LIKE_REACTION);
      setMessages((prev) => [...prev, saved]);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConvId
            ? { ...c, lastMessage: saved, updatedAt: saved.createdAt }
            : c
        )
      );
    } catch {
      toast.error(isEn ? "Could not send reaction. Please try again." : "Không thể gửi biểu cảm. Vui lòng thử lại.");
    } finally {
      setSending(false);
    }
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId || sending || uploadingImage) return;

    const allowedTypes = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);
    if (!allowedTypes.has(file.type)) {
      toast.error(isEn ? "Please choose a JPG, PNG, or WebP image." : "Vui lòng chọn ảnh định dạng JPG, PNG hoặc WebP.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(isEn ? "Maximum image size is 5MB." : "Kích thước ảnh tối đa là 5MB.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setUploadingImage(true);
    try {
      const uploadRes = await disputeService.uploadEvidence(file);
      const attachmentUrl = uploadRes.fileUrl;
      if (!attachmentUrl) {
        toast.error(isEn ? "Image upload failed. Please try again." : "Tải ảnh thất bại. Vui lòng thử lại.");
        return;
      }

      const textPayload = inputMessage.trim() || (isEn ? "[Image]" : "[Hình ảnh]");
      setInputMessage("");
      const saved = await communicationService.sendMessage(activeConvId, textPayload, attachmentUrl);
      lastSequenceRef.current = Math.max(lastSequenceRef.current, Number(saved.sequence) || 0);
      setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConvId
            ? { ...c, lastMessage: saved, updatedAt: saved.createdAt }
            : c
        )
      );
    } catch {
      toast.error(isEn ? "Image upload failed. Please try again." : "Tải ảnh thất bại. Vui lòng thử lại.");
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const formatMessageTime = (isoString?: string) => {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  };

  const filteredConversations = conversations.filter((c) => {
    const name = (vendorNames[c.vendorId] || "").toLowerCase();
    const orderRef = (c.masterOrderId || "").toLowerCase();
    const q = searchFilter.toLowerCase();
    return name.includes(q) || orderRef.includes(q);
  });

  const filteredNotifications = notifications.filter((n) => {
    const q = notifSearch.trim().toLowerCase();
    if (!q) return true;
    const title = localizeNotificationTitle(n.title, language).toLowerCase();
    const body = localizeNotificationBody(n.body, language).toLowerCase();
    return title.includes(q) || body.includes(q);
  });

  const activeNotification =
    filteredNotifications.find((n) => n.id === activeNotifId) ||
    notifications.find((n) => n.id === activeNotifId) ||
    null;

  const hasActiveDetail =
    activeTab === "messages" ? Boolean(activeConversation) : Boolean(activeNotification);
  const unreadMessagesTotal = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
  const unreadNotificationsTotal = notifications.filter((n) => !n.isRead).length;
  const hasUnreadNotifs = unreadNotificationsTotal > 0;

  return (
    <main className="w-full pt-[64px] sm:pt-[72px] h-screen bg-white flex flex-col overflow-hidden">
      <div className="flex-1 min-h-0 flex border-t border-slate-200/80">
        {/* PERSISTENT LEFT PANE: TAB SWITCHER, SEARCH & LIST */}
        <aside
          className={`${
            hasActiveDetail ? "hidden md:flex" : "flex"
          } w-full md:w-[320px] lg:w-[360px] shrink-0 border-r border-slate-200/80 flex-col min-h-0 bg-white`}
        >
          {/* Persistent Top Bar (never moves when switching tabs) */}
          <div className="p-3 border-b border-slate-100 space-y-2.5 shrink-0">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/60">
              <button
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === "messages"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => setActiveTab("messages")}
                type="button"
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>{isEn ? "Messages" : "Tin nhắn"}</span>
                {unreadMessagesTotal > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-[#0084ff] text-white text-[10px] font-bold tabular-nums">
                    {unreadMessagesTotal > 99 ? "99+" : unreadMessagesTotal}
                  </span>
                )}
              </button>
              <button
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === "notifications"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => setActiveTab("notifications")}
                type="button"
              >
                <Bell className="w-3.5 h-3.5 shrink-0" />
                <span>{isEn ? "Notifications" : "Thông báo"}</span>
                {unreadNotificationsTotal > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-[#0084ff] text-white text-[10px] font-bold tabular-nums">
                    {unreadNotificationsTotal > 99 ? "99+" : unreadNotificationsTotal}
                  </span>
                )}
              </button>
            </div>
            <div className="relative w-full">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#f0f2f5] border-0 text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition-colors"
                placeholder={
                  activeTab === "messages"
                    ? (isEn ? "Search operators or orders..." : "Tìm kiếm đối tác hoặc mã đơn...")
                    : (isEn ? "Search notifications..." : "Tìm kiếm thông báo...")
                }
                type="text"
                value={activeTab === "messages" ? searchFilter : notifSearch}
                onChange={(e) =>
                  activeTab === "messages"
                    ? setSearchFilter(e.target.value)
                    : setNotifSearch(e.target.value)
                }
              />
            </div>
            {activeTab === "notifications" && hasUnreadNotifs && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleMarkAllNotificationsRead()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 text-[11px] font-semibold text-sky-700 transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEn ? "Mark all read" : "Đánh dấu đã đọc hết"}</span>
                </button>
              </div>
            )}
          </div>

          {/* Scrollable List Area */}
          {activeTab === "messages" ? (
            <div className="flex flex-col overflow-y-auto p-2 space-y-1 flex-1 min-h-0">
              {loadingConv && conversations.length === 0 ? (
                <div className="p-2 space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="flex items-start gap-3 p-2.5 bg-slate-50 rounded-xl border border-slate-100 animate-pulse">
                      <div className="w-11 h-11 rounded-full bg-slate-200 shrink-0" />
                      <div className="flex-1 space-y-1.5 pt-1">
                        <div className="h-3 bg-slate-200 rounded w-2/3" />
                        <div className="h-2.5 bg-slate-100 rounded w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : convError ? (
                <div className="flex flex-col items-center justify-center p-8 text-center flex-1 gap-3">
                  <p className="text-xs font-semibold text-rose-700">{convError}</p>
                  <button
                    type="button"
                    onClick={() => void loadConversations()}
                    className="px-3.5 h-8 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {isEn ? "Retry" : "Thử lại"}
                  </button>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center flex-1">
                  <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                    <Store className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700">{isEn ? "No conversations yet" : "Chưa có hội thoại nào"}</p>
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isActive = conv.id === activeConvId;
                  const vendorName = vendorNames[conv.vendorId] || (isEn ? "Tour Operator" : "Nhà điều hành tour");
                  const parsedLast = parseMessageAttachment(conv.lastMessage?.content || "");
                  const lastSnippet = parsedLast.text
                    ? parsedLast.text
                    : parsedLast.attachment
                      ? (parsedLast.attachment.type === "ORDER"
                          ? (isEn ? "Attached an order" : "Đã đính kèm đơn hàng")
                          : (isEn ? "Attached a service" : "Đã đính kèm dịch vụ"))
                      : (isEn ? "No messages yet" : "Chưa có tin nhắn");
                  const timeStr = formatMessageTime(conv.lastMessage?.createdAt || conv.updatedAt);

                  return (
                    <button
                      key={conv.id}
                      type="button"
                      aria-pressed={isActive}
                      className={`flex w-full items-center gap-3 p-2.5 text-left rounded-xl cursor-pointer transition-colors ${
                        isActive
                          ? "bg-[#eef2f6]"
                          : "hover:bg-slate-50"
                      }`}
                      onClick={() => {
                        selectConversation(conv.id);
                      }}
                    >
                      <div className="relative shrink-0">
                        <div className="w-11 h-11 rounded-full bg-sky-50 border border-sky-200 text-sky-800 flex items-center justify-center font-bold text-sm">
                          {vendorName.slice(0, 2).toUpperCase()}
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-1 mb-0.5">
                          <span className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                            {vendorName}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                            {timeStr}
                          </span>
                        </div>
                        {conv.masterOrderId && (
                          <p className="text-[11px] font-mono text-sky-700 truncate">
                            {isEn ? `Order #${formatDisplayCode(conv.masterOrderId, 'ORD')}` : `Đơn #${formatDisplayCode(conv.masterOrderId, 'ORD')}`}
                          </p>
                        )}
                        <p className={`text-xs truncate mt-0.5 ${conv.unreadCount && conv.unreadCount > 0 ? "font-bold text-slate-900" : "text-slate-500"}`}>
                          {lastSnippet}
                        </p>
                      </div>

                      {conv.unreadCount && conv.unreadCount > 0 ? (
                        <span className="w-5 h-5 rounded-full bg-[#0084ff] text-white text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {conv.unreadCount}
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="flex flex-col overflow-y-auto p-2 space-y-1 flex-1 min-h-0">
              {loadingNotifs && notifications.length === 0 ? (
                <div className="p-2 space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="flex items-start gap-3 p-2.5 bg-slate-50 rounded-xl border border-slate-100 animate-pulse">
                      <div className="w-11 h-11 rounded-xl bg-slate-200 shrink-0" />
                      <div className="flex-1 space-y-1.5 pt-1">
                        <div className="h-3 bg-slate-200 rounded w-2/3" />
                        <div className="h-2.5 bg-slate-100 rounded w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : notifError ? (
                <div className="flex flex-col items-center justify-center p-8 text-center flex-1 gap-3">
                  <p className="text-xs font-semibold text-rose-700">{notifError}</p>
                  <button
                    type="button"
                    onClick={() => setNotifRetryNonce((n) => n + 1)}
                    className="px-3.5 h-8 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {isEn ? "Retry" : "Thử lại"}
                  </button>
                </div>
              ) : filteredNotifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center flex-1">
                  <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                    <BellOff className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700">
                    {isEn ? "No notifications found" : "Chưa có thông báo nào"}
                  </p>
                </div>
              ) : (
                filteredNotifications.map((notif) => {
                  const isActive = notif.id === activeNotification?.id;
                  const isProposal = notif.type === "RESCHEDULE_PROPOSAL" || notif.type === "DISRUPTION_DECISION";
                  const isReviewReply = notif.type === "REVIEW_REPLY";
                  const notifTitle = localizeNotificationTitle(notif.title, language);
                  const notifBody = localizeNotificationBody(notif.body, language);
                  const timeStr = formatMessageTime(notif.createdAt);

                  return (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => {
                        if (notif.type === "NEW_CHAT_MESSAGE" || notif.relatedEntityType === "CONVERSATION") {
                          selectConversation(notif.relatedEntityId ?? null);
                          return;
                        }
                        setActiveNotifId(notif.id);
                        if (!notif.isRead) void handleMarkNotificationRead(notif.id);
                      }}
                      className={`w-full text-left flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-colors ${
                        isActive ? "bg-[#eef2f6]" : "hover:bg-slate-50"
                      }`}
                    >
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                          isProposal
                            ? "bg-amber-100 text-amber-800"
                            : isReviewReply
                            ? "bg-sky-100 text-sky-800"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {isProposal ? <CalendarCheck className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-1 mb-0.5">
                          <span className={`text-xs sm:text-sm truncate ${!notif.isRead ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>
                            {notifTitle}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                            {timeStr}
                          </span>
                        </div>
                        <p className={`text-xs truncate ${!notif.isRead ? "font-medium text-slate-700" : "text-slate-500"}`}>
                          {notifBody}
                        </p>
                      </div>

                      {!notif.isRead && (
                        <span className="w-2 h-2 rounded-full bg-[#0084ff] shrink-0" aria-label={isEn ? "Unread" : "Chưa đọc"} />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </aside>

        {/* PERSISTENT RIGHT PANE: CHAT WINDOW OR NOTIFICATION DETAIL */}
        <section
          className={`${
            hasActiveDetail ? "flex" : "hidden md:flex"
          } flex-1 min-w-0 flex-col min-h-0 bg-white relative`}
        >
          {activeTab === "messages" ? (
            !activeConversation ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                <MessageSquare className="w-12 h-12 stroke-[1.5] text-slate-300 mb-2" />
                <p className="text-sm font-semibold text-slate-700">{isEn ? "Select a conversation to start chatting" : "Chọn một hội thoại để trao đổi"}</p>
              </div>
            ) : (
              <>
                {/* Chat Top Header */}
                <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0 bg-white">
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => selectConversation(null)}
                      aria-label={isEn ? "Back to conversations" : "Quay lại danh sách"}
                      className="md:hidden w-8 h-8 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="relative shrink-0">
                      <div className="w-10 h-10 rounded-full bg-sky-50 border border-sky-200 text-sky-800 flex items-center justify-center font-bold text-sm">
                        {activeVendorName.slice(0, 2).toUpperCase()}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-bold text-sm sm:text-base text-slate-900 truncate">
                        {activeVendorName}
                      </h2>
                      {activeConversation.masterOrderId && (
                        <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                          {isEn ? `Order #${formatDisplayCode(activeConversation.masterOrderId, 'ORD')}` : `Đơn #${formatDisplayCode(activeConversation.masterOrderId, 'ORD')}`}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Chat Messages Log */}
                <div ref={chatScrollContainerRef} className="flex-1 min-h-0 overflow-y-auto p-4 sm:px-6 flex flex-col gap-2.5 bg-white">
                      {activeMessages.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-400 flex flex-col items-center justify-center my-auto">
                          <div className="w-16 h-16 rounded-full bg-sky-50 text-[#0084ff] flex items-center justify-center mb-3">
                            <MessageSquare className="w-8 h-8" />
                          </div>
                          <p className="font-semibold text-slate-700 text-sm">{isEn ? "No messages yet" : "Chưa có tin nhắn nào"}</p>
                          <p className="text-slate-400 text-xs mt-1">{isEn ? `Start a conversation with ${activeVendorName}!` : `Hãy bắt đầu cuộc trò chuyện với ${activeVendorName}!`}</p>
                        </div>
                      ) : (
                        activeMessages.map((m) => {
                          const isUser = m.senderId === user?.id;
                          const isLikeEmoji = m.content === LIKE_REACTION;
                          const { attachment, text: displayText } = parseMessageAttachment(m.content || "");

                          return (
                            <div
                              key={m.id}
                              className={`flex items-end gap-2 max-w-[75%] ${
                                isUser ? "self-end flex-row-reverse" : "self-start"
                              }`}
                            >
                              {!isUser && (
                                <div className="w-7 h-7 rounded-full bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center text-[10px] font-bold shrink-0 mb-1">
                                  {activeVendorName.slice(0, 1).toUpperCase()}
                                </div>
                              )}

                              <div className={`flex flex-col gap-0.5 ${isUser ? "items-end" : "items-start"}`}>
                                {isLikeEmoji ? (
                                  <span className="text-3xl py-1 px-2 select-none" role="img" aria-label="Like">
                                    👍 {/* taste-skill-ignore */}
                                  </span>
                                ) : (
                                  <>
                                    {attachment && (
                                      <AttachedContextCard attachment={attachment} language={isEn ? 'en' : 'vi'} />
                                    )}
                                    {(displayText || m.attachmentUrl) && (
                                      <div
                                        className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm shadow-2xs leading-relaxed ${
                                          isUser
                                            ? "bg-[#0084ff] text-white rounded-br-xs font-normal"
                                            : "bg-[#f0f2f5] text-slate-900 rounded-bl-xs"
                                        }`}
                                      >
                                        {displayText && <p className="whitespace-pre-wrap break-words">{displayText}</p>}
                                        {m.attachmentUrl && (
                                          /\.(png|jpe?g|webp|gif)(\?|$)/i.test(m.attachmentUrl) ? (
                                            <a href={m.attachmentUrl} target="_blank" rel="noopener noreferrer" className="block mt-2">
                                              <img
                                                src={m.attachmentUrl}
                                                alt={isEn ? "Message attachment" : "Ảnh đính kèm"}
                                                className="max-w-[240px] max-h-60 rounded-xl object-cover border border-black/10"
                                                loading="lazy"
                                              />
                                            </a>
                                          ) : (
                                            <a
                                              href={m.attachmentUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className={`mt-1.5 inline-flex items-center gap-1.5 text-xs underline ${isUser ? "text-white" : "text-sky-700"}`}
                                            >
                                              <Paperclip className="w-3.5 h-3.5 shrink-0" />
                                              <span>{isEn ? "Open attachment" : "Mở tệp đính kèm"}</span>
                                            </a>
                                          )
                                        )}
                                      </div>
                                    )}
                                  </>
                                )}
                                <div className="flex items-center gap-1 text-[10px] text-slate-400 px-1 font-mono">
                                  <span>{formatMessageTime(m.createdAt)}</span>
                                  {isUser && (
                                    m.isRead
                                      ? <CheckCheck className="w-3.5 h-3.5 text-[#0084ff]" />
                                      : <Check className="w-3 h-3 text-slate-400" />
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                      <div ref={messagesEndRef} />
                    </div>

                    {/* Pinned Context Preview */}
                    {pinnedContext && (
                      <div className="px-4 pt-2.5 pb-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {pinnedContext.imageUrl ? (
                            <img
                              src={pinnedContext.imageUrl}
                              alt=""
                              className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-200"
                            />
                          ) : (
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                                pinnedContext.type === 'ORDER'
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-slate-100 text-slate-800 border-slate-200/80'
                              }`}
                            >
                              {pinnedContext.type === 'ORDER' ? (
                                <ShoppingBag className="w-4 h-4 text-white" strokeWidth={1.75} />
                              ) : (
                                <Compass className="w-4 h-4 text-slate-800" strokeWidth={1.75} />
                              )}
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="text-[11px] font-bold text-slate-900 block">
                              {pinnedContext.type === 'ORDER'
                                ? isEn ? 'Attached Order' : 'Đính kèm đơn hàng'
                                : isEn ? 'Attached Activity' : 'Đính kèm hoạt động'}
                            </span>
                            <p className="text-xs font-semibold text-slate-800 truncate">
                              {pinnedContext.title || pinnedContext.label}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPinnedContext(null)}
                          className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          aria-label={isEn ? 'Remove attachment' : 'Gỡ đính kèm'}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Chat Composer */}
                    <div className="p-3 bg-white border-t border-slate-200/80 shrink-0">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        onChange={handleImageSelect}
                        className="hidden"
                      />
                      <form className="flex items-center gap-2" onSubmit={handleSendMessage}>
                        <CustomerContextPinButton
                          pinned={pinnedContext}
                          onPin={setPinnedContext}
                          language={isEn ? 'en' : 'vi'}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploadingImage || sending}
                          className="w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          aria-label={isEn ? "Send image" : "Gửi hình ảnh"}
                        >
                          {uploadingImage ? (
                            <Loader2 className="w-4 h-4 animate-spin text-[#0084ff]" />
                          ) : (
                            <ImageIcon className="w-4 h-4" />
                          )}
                        </button>
                        <div className="flex-1 relative flex items-center">
                          <input
                            ref={inputRef}
                            className="w-full h-10 px-4 rounded-xl bg-[#f0f2f5] text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 outline-none focus:bg-[#e4e6eb] transition-colors border-0"
                            placeholder={isEn ? "Message marine operator..." : "Nhắn tin cho nhà điều hành biển..."}
                            type="text"
                            value={inputMessage}
                            onChange={(e) => setInputMessage(e.target.value)}
                          />
                        </div>

                        {inputMessage.trim() || pinnedContext ? (
                          <button
                            className="w-10 h-10 rounded-xl bg-[#0084ff] hover:bg-[#0073e6] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                            type="submit"
                            disabled={sending}
                            aria-label={isEn ? "Send" : "Gửi"}
                          >
                            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleSendLike}
                            disabled={sending}
                            className="w-10 h-10 rounded-xl text-[#0084ff] hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            aria-label={isEn ? "Like" : "Thích"}
                          >
                            <ThumbsUp className="w-5 h-5 fill-[#0084ff]" />
                          </button>
                        )}
                      </form>
                    </div>
                  </>
                )
          ) : (() => {
            if (loadingNotifs && notifications.length === 0) {
              return (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                  <p className="text-xs font-medium text-slate-500">
                    {isEn ? "Loading notifications..." : "Đang tải thông báo..."}
                  </p>
                </div>
              );
            }
            if (!activeNotification) {
              return (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                  <Bell className="w-12 h-12 stroke-[1.5] text-slate-300 mb-2" />
                  <p className="text-sm font-semibold text-slate-700">
                    {isEn ? "Select a notification to view details" : "Chọn một thông báo để xem chi tiết"}
                  </p>
                </div>
              );
            }
            const isProposal =
              activeNotification.type === "RESCHEDULE_PROPOSAL" ||
              activeNotification.type === "DISRUPTION_DECISION";
            const isReviewReply = activeNotification.type === "REVIEW_REPLY";
            const badgeLabel = isProposal
              ? (isEn ? "RESCHEDULE PROPOSAL" : "ĐỀ XUẤT ĐỔI CA")
              : isReviewReply
              ? (isEn ? "REVIEW REPLY" : "PHẢN HỒI ĐÁNH GIÁ")
              : (isEn ? "NOTIFICATION" : "THÔNG BÁO");
            const actionHref = resolveNotificationTargetUrl(activeNotification);
            const actionLabel = isProposal
              ? (isEn ? "Review Proposal" : "Xem đề xuất")
              : isReviewReply
              ? (isEn ? "View Review & Reply" : "Xem phản hồi đánh giá")
              : (isEn ? "View Order & Reply" : "Xem đơn & Phản hồi");
            const createdDate = new Date(activeNotification.createdAt);
            const fullTimestamp = `${createdDate.toLocaleTimeString(isEn ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit" })} • ${createdDate.toLocaleDateString(isEn ? "en-US" : "vi-VN")}`;

            return (
              <>
                <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0 bg-white">
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveNotifId(null)}
                      aria-label={isEn ? "Back to notifications" : "Quay lại danh sách"}
                      className="md:hidden w-8 h-8 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isProposal
                          ? "bg-amber-100 text-amber-800"
                          : isReviewReply
                          ? "bg-sky-100 text-sky-800"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {isProposal ? <CalendarCheck className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isProposal
                              ? "bg-amber-200 text-amber-900"
                              : isReviewReply
                              ? "bg-sky-100 text-sky-900"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {badgeLabel}
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {fullTimestamp}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-6 sm:p-8 bg-white">
                  <div className="max-w-2xl space-y-5">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                      {localizeNotificationTitle(activeNotification.title, language)}
                    </h2>
                    <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
                      {localizeNotificationBody(activeNotification.body, language)}
                    </p>
                    <div className="pt-2">
                      <Link
                        to={actionHref}
                        onClick={() => {
                          if (!activeNotification.isRead) {
                            void handleMarkNotificationRead(activeNotification.id);
                          }
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      >
                        <span>{actionLabel}</span>
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </section>
      </div>
    </main>
  );
}

export default Inbox;
