import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  MessageSquare, 
  Send, 
  Search, 
  Loader2, 
  Ticket,
  ThumbsUp,
  Image as ImageIcon,
  Check,
  CheckCheck,
  X,
  Phone,
  Mail,
  Calendar,
  Users,
  ExternalLink,
} from 'lucide-react';
import { useAuthStore } from '../../../store/useAuthStore';
import { communicationService, type ConversationItem, type MessageItem } from '../../../services/communicationService';
import { disputeService } from '../../../services/disputeService';
import { realtimeService } from '../../../services/realtimeService';
import { vendorOrderService } from '../../../services/vendorOrderService';
import type { VendorSubOrderDto } from '../../../types/vendorOrder';
import { formatDisplayCode } from '../../../utils/displayCode';
import { parseMessageAttachment } from '../../../utils/messageAttachment';
import { toast } from '../../../store/useToastStore';

const SUB_ORDER_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  HOLD: { label: 'Đang giữ chỗ', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  PENDING: { label: 'Chờ xác nhận', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  PENDING_PAYMENT: { label: 'Chờ thanh toán', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  CONFIRMED: { label: 'Đã xác nhận', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  CHECKED_IN: { label: 'Đã soát vé', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  IN_PROGRESS: { label: 'Đang thực hiện', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  COMPLETED: { label: 'Hoàn thành', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  NO_SHOW: { label: 'Khách không đến', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  REJECTED: { label: 'Đã từ chối', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  CANCELLED: { label: 'Đã hủy', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  REFUNDED: { label: 'Đã hoàn tiền', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  PARTIALLY_REFUNDED: { label: 'Hoàn tiền một phần', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
};

function formatVnd(amount?: number | null): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '0 đ';
  return `${Math.round(num).toLocaleString('vi-VN')} đ`;
}

function getCustomerInitials(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return 'KH';
  if (trimmed.startsWith('Khách hàng #')) return 'KH';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function VendorMessages() {
  const { user } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const convIdQuery = searchParams.get('convId');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [defaultConvId, setDefaultConvId] = useState<string | null>(null);
  const activeConvId = convIdQuery ?? defaultConvId;
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const activeMessages = messages.filter((message) => message.conversationId === activeConvId);
  const [inputMessage, setInputMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [customerNames, setCustomerNames] = useState<Record<string, string>>({});
  const [ordersByMasterId, setOrdersByMasterId] = useState<Record<string, VendorSubOrderDto[]>>({});
  const [orderBySubId, setOrderBySubId] = useState<Record<string, VendorSubOrderDto>>({});
  const [orderModalMasterId, setOrderModalMasterId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeConvIdRef = useRef<string | null>(activeConvId);
  const conversationRequest = useRef(0);
  const cancelConversationRequest = useCallback(() => { conversationRequest.current++; }, []);
  const ordersByMasterIdRef = useRef<Record<string, VendorSubOrderDto[]>>({});
  const enrichedOrderIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    activeConvIdRef.current = activeConvId;
  }, [activeConvId]);
  useEffect(() => {
    ordersByMasterIdRef.current = ordersByMasterId;
  }, [ordersByMasterId]);
  const lastSequenceRef = useRef<number>(0);

  // Close order detail popup with Escape key
  useEffect(() => {
    if (!orderModalMasterId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOrderModalMasterId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [orderModalMasterId]);

  // Load Vendor Conversations & enrich real customer names + order details via /vendor/sub-orders/{id}
  const loadConversations = useCallback(async (silent = false) => {
    const request = ++conversationRequest.current;
    try {
      if (!silent) setLoading(true);
      setLoadError(null);
      const items = await communicationService.listWithTarget(convIdQuery);
      if (request !== conversationRequest.current) return;
      setConversations(items);
      setDefaultConvId((prev) => prev ?? items[0]?.id ?? null);

      const neededMasterIds = new Set(
        items
          .map((c) => c.masterOrderId)
          .filter((id): id is string => Boolean(id))
      );
      const hasMissingMaster = Array.from(neededMasterIds).some(
        (id) => !ordersByMasterIdRef.current[id]?.length
      );

      if (!silent || hasMissingMaster) {
        try {
          const orderRes = await vendorOrderService.getVendorOrders(0, 50);
          const summaryOrders = orderRes.content || [];
          const toFetch = summaryOrders.filter((so) => !enrichedOrderIdsRef.current.has(so.id));
          const fetchedDetails: VendorSubOrderDto[] = [];
          const matchedMasterIds = new Set(Object.keys(ordersByMasterIdRef.current));

          const BATCH_SIZE = 8;
          for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
            const batch = toFetch.slice(i, i + BATCH_SIZE);
            const settled = await Promise.allSettled(
              batch.map((so) => vendorOrderService.getSubOrder(so.id))
            );
            settled.forEach((res, idx) => {
              const id = batch[idx].id;
              if (res.status === 'fulfilled' && res.value) {
                enrichedOrderIdsRef.current.add(id);
                fetchedDetails.push(res.value);
                if (res.value.masterOrderId) {
                  matchedMasterIds.add(res.value.masterOrderId);
                }
              }
            });
            const allNeededMatched =
              neededMasterIds.size > 0 &&
              Array.from(neededMasterIds).every((id) => matchedMasterIds.has(id));
            if (silent && allNeededMatched) break;
          }

          if (fetchedDetails.length > 0) {
            setCustomerNames((prev) => {
              const next = { ...prev };
              fetchedDetails.forEach((detail) => {
                if (!detail.customerName) return;
                if (detail.masterOrderId) next[detail.masterOrderId] = detail.customerName;
                if (detail.id) next[detail.id] = detail.customerName;
                if (detail.customerId) next[detail.customerId] = detail.customerName;
              });
              return next;
            });

            setOrderBySubId((prev) => {
              const next = { ...prev };
              fetchedDetails.forEach((detail) => {
                next[detail.id] = detail;
              });
              return next;
            });

            setOrdersByMasterId((prev) => {
              const next: Record<string, VendorSubOrderDto[]> = { ...prev };
              fetchedDetails.forEach((detail) => {
                if (!detail.masterOrderId) return;
                const existing = next[detail.masterOrderId] || [];
                const filtered = existing.filter((x) => x.id !== detail.id);
                next[detail.masterOrderId] = [...filtered, detail];
              });
              return next;
            });
          }
        } catch {
          // Keep conversation list usable even if order enrichment fails
        }
      }
    } catch {
      if (!silent && request === conversationRequest.current) {
        setConversations([]);
        setLoadError('Không thể tải danh sách hội thoại. Vui lòng thử lại.');
      }
    } finally {
      if (request === conversationRequest.current) setLoading(false);
    }
  }, [convIdQuery]);

  useEffect(() => {
    void loadConversations(false);
    const interval = setInterval(() => {
      if (realtimeService.isConnected()) return;
      if (document.visibilityState === 'visible') {
        void loadConversations(true);
      }
    }, 15000);

    const unsubChat = realtimeService.subscribe<MessageItem>('chat.message', (incoming) => {
      if (!incoming?.id || !incoming.conversationId) return;
      let knownConv = false;
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== incoming.conversationId) return c;
          knownConv = true;
          return {
            ...c,
            lastMessage: incoming,
            updatedAt: incoming.createdAt,
            unreadCount:
              incoming.conversationId !== activeConvIdRef.current && incoming.senderId !== user?.id
                ? (Number(c.unreadCount) || 0) + 1
                : c.unreadCount,
          };
        }),
      );
      if (!knownConv) {
        void loadConversations(true);
      }
      if (incoming.conversationId === activeConvIdRef.current && !document.hidden) {
        lastSequenceRef.current = Math.max(lastSequenceRef.current, Number(incoming.sequence) || 0);
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        if (incoming.senderId !== user?.id) {
          void communicationService.markMessageRead(incoming.conversationId, incoming.id).then(() => {
            window.dispatchEvent(new CustomEvent('danasea:vendor-messages-read'));
          }).catch(() => {});
        }
      }
    });

    const unsubConnected = realtimeService.subscribe('connected', () => {
      void loadConversations(true);
    });

    return () => {
      cancelConversationRequest();
      clearInterval(interval);
      unsubChat();
      unsubConnected();
    };
  }, [loadConversations, user?.id, cancelConversationRequest]);

  // Load message history (supports incremental delta via afterSequence and guards stale switches)
  const loadMessages = useCallback(async (convId: string, incremental = false) => {
    try {
      if (incremental && lastSequenceRef.current > 0) {
        const delta = await communicationService.getMessages(convId, {
          afterSequence: lastSequenceRef.current,
        });
        if (activeConvIdRef.current !== convId) return;
        if (Array.isArray(delta) && delta.length > 0) {
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...delta.filter((m) => !seen.has(m.id))];
          });
          lastSequenceRef.current = delta.reduce(
            (max, m) => Math.max(max, Number(m.sequence) || 0),
            lastSequenceRef.current
          );
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
          );
          window.dispatchEvent(new CustomEvent('danasea:vendor-messages-read'));
        }
        return;
      }

      const collected = await communicationService.getMessageHistory(convId);
      if (activeConvIdRef.current !== convId) return;
      setMessages(collected);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
      );
      window.dispatchEvent(new CustomEvent('danasea:vendor-messages-read'));
      lastSequenceRef.current = collected.reduce(
        (max, m) => Math.max(max, Number(m.sequence) || 0),
        0
      );
    } catch {
      if (!incremental && activeConvIdRef.current === convId) {
        toast.error('Không thể tải tin nhắn hội thoại.');
      }
    }
  }, []);

  // Polling for live incoming customer messages every 3.5s
  useEffect(() => {
    if (!activeConvId) return;

    lastSequenceRef.current = 0;
    void loadMessages(activeConvId, false);

    const interval = setInterval(() => {
      if (realtimeService.isConnected()) return;
      if (document.visibilityState === 'visible') {
        void loadMessages(activeConvId, true);
      }
    }, 3500);

    const unsubConnected = realtimeService.subscribe('connected', () => {
      if (activeConvIdRef.current === activeConvId) {
        void loadMessages(activeConvId, true);
      }
    });

    return () => {
      clearInterval(interval);
      unsubConnected();
    };
  }, [activeConvId, loadMessages]);

  // Auto-scroll to bottom on message change (only scrolls internal container, never jumps page)
  useEffect(() => {
    if (activeConvId && messages.length > 0 && chatScrollContainerRef.current) {
      chatScrollContainerRef.current.scrollTop = chatScrollContainerRef.current.scrollHeight;
    }
  }, [activeConvId, messages.length]);

  const activeConversation = conversations.find((c) => c.id === activeConvId);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim() || !activeConvId || sending) return;

    const textToSend = inputMessage.trim();
    setInputMessage('');
    setSending(true);

    try {
      const saved = await communicationService.sendMessage(activeConvId, textToSend);
      lastSequenceRef.current = Math.max(lastSequenceRef.current, Number(saved.sequence) || 0);
      setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
      // Update snippet in conversation list
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConvId
            ? { ...c, lastMessage: saved, updatedAt: saved.createdAt }
            : c
        )
      );
    } catch {
      setInputMessage(textToSend);
      toast.error('Không thể gửi tin nhắn. Vui lòng thử lại.');
    } finally {
      setSending(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const handleSendLike = async () => {
    if (!activeConvId || sending) return;
    setSending(true);
    try {
      const saved = await communicationService.sendMessage(activeConvId, '\u{1F44D}'); // taste-skill-ignore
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
      toast.error('Không thể gửi biểu cảm. Vui lòng thử lại.');
    } finally {
      setSending(false);
    }
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId || sending || uploadingImage) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('Kích thước ảnh tối đa là 5MB');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploadingImage(true);
    try {
      const uploadRes = await disputeService.uploadEvidence(file);
      const attachmentUrl = uploadRes.fileUrl;
      if (!attachmentUrl) {
        toast.error('Tải ảnh thất bại. Vui lòng thử lại.');
        return;
      }

      const textPayload = inputMessage.trim() || '[Hình ảnh]';
      setInputMessage('');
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
      toast.error('Tải ảnh thất bại. Vui lòng thử lại.');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const formatMessageTime = (isoString?: string) => {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  };

  const getCustomerLabel = (conv: ConversationItem) => {
    if (conv.masterOrderId && customerNames[conv.masterOrderId]) {
      return customerNames[conv.masterOrderId];
    }
    if (conv.customerId && customerNames[conv.customerId]) {
      return customerNames[conv.customerId];
    }
    return conv.customerId
      ? `Khách hàng #${formatDisplayCode(conv.customerId, 'USR')}`
      : 'Khách hàng';
  };

  const filteredConversations = conversations.filter((c) => {
    const label = getCustomerLabel(c).toLowerCase();
    const orderRef = (c.masterOrderId || '').toLowerCase();
    const q = searchQuery.toLowerCase();
    return label.includes(q) || orderRef.includes(q);
  });

  return (
    <div className="flex-1 flex h-full min-h-0 bg-white">
      {/* Left Column: Conversations List */}
      <div className="w-80 lg:w-96 border-r border-slate-200/80 flex flex-col shrink-0 h-full min-h-0 bg-slate-50/50">
        {/* Search header - Fixed at top */}
        <div className="h-14 px-4 border-b border-slate-200/80 flex items-center shrink-0 bg-white">
          <div className="relative w-full">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm khách hàng, mã đơn..."
              className="w-full bg-slate-100 hover:bg-slate-100/80 focus:bg-white border border-transparent focus:border-sky-500 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none transition-all"
            />
          </div>
        </div>

        {/* List items - Scrollable */}
        <div className="flex-1 overflow-y-auto min-h-0 p-2 space-y-1">
          {loading && conversations.length === 0 ? (
            <div className="p-3 space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-start gap-3 p-3 bg-white rounded-xl border border-slate-100 animate-pulse">
                  <div className="w-10 h-10 rounded-xl bg-slate-200 shrink-0" />
                  <div className="flex-1 space-y-1.5 pt-1">
                    <div className="h-3.5 bg-slate-200 rounded w-2/3" />
                    <div className="h-2.5 bg-slate-100 rounded w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center p-8 text-center min-h-[300px]">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600 mb-2">
                <MessageSquare className="w-6 h-6 stroke-[1.5]" />
              </div>
              <p className="text-xs font-semibold text-slate-800">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadConversations(false)}
                className="mt-3 px-4 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center min-h-[300px] select-none">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                <MessageSquare className="w-6 h-6 stroke-[1.5]" />
              </div>
              <p className="text-xs font-semibold text-slate-700">Chưa có hội thoại nào</p>
              <p className="text-[11px] text-slate-400 mt-1 max-w-[200px]">
                Tin nhắn từ khách hàng đặt dịch vụ sẽ hiển thị tại đây.
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = conv.id === activeConvId;
              const customerLabel = getCustomerLabel(conv);
              const parsedLast = parseMessageAttachment(conv.lastMessage?.content || '');
              const lastSnippet =
                parsedLast.text ||
                parsedLast.attachment?.code ||
                parsedLast.attachment?.title ||
                'Chưa có tin nhắn';
              const timeStr = formatMessageTime(conv.lastMessage?.createdAt || conv.updatedAt);

              return (
                <button
                  key={conv.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setSearchParams((previous) => {
                      const next = new URLSearchParams(previous);
                      next.set('convId', conv.id);
                      return next;
                    });
                  }}
                  className={`w-full p-3 text-left rounded-xl cursor-pointer transition-colors flex items-center gap-3 border ${
                    isActive
                      ? 'bg-white border-slate-200'
                      : 'border-transparent hover:bg-white hover:border-slate-100'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-100 text-sky-800 flex items-center justify-center font-bold text-xs shrink-0">
                    {getCustomerInitials(customerLabel)}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {customerLabel}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0 ml-1">
                        {timeStr}
                      </span>
                    </div>

                    {conv.masterOrderId && (
                      <div className="flex items-center gap-1 text-[10px] text-sky-700 font-mono mb-0.5">
                        <Ticket className="w-3 h-3 shrink-0" />
                        <span className="truncate">#{formatDisplayCode(conv.masterOrderId, 'ORD')}</span>
                      </div>
                    )}

                    <p className={`text-xs truncate ${conv.unreadCount && conv.unreadCount > 0 ? 'font-bold text-slate-900' : 'text-slate-500'}`}>
                      {lastSnippet}
                    </p>
                  </div>

                  {conv.unreadCount && conv.unreadCount > 0 ? (
                    <span className="w-5 h-5 rounded-full bg-sky-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      {conv.unreadCount}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: Active Conversation Stream */}
      <div className="flex-1 flex flex-col bg-white h-full min-h-0 min-w-0 overflow-hidden">
        {!activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 select-none">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
              <MessageSquare className="w-6 h-6 stroke-[1.5]" />
            </div>
            <p className="text-sm font-semibold text-slate-700">Chọn một hội thoại để xem trao đổi</p>
            <p className="text-xs text-slate-400 mt-1">Danh sách hội thoại với du khách nằm ở cột bên trái</p>
          </div>
        ) : (
          <>
            {/* Chat Thread Header - FROZEN STICKY TOP */}
            <div className="h-14 px-6 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0 bg-white sticky top-0 z-10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 flex items-center justify-center font-bold text-xs shrink-0">
                  {getCustomerInitials(getCustomerLabel(activeConversation))}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 truncate">
                      {getCustomerLabel(activeConversation)}
                    </h3>
                    {activeConversation.masterOrderId && (
                      <span className="font-mono text-[10px] text-sky-700 bg-sky-50 border border-sky-200/80 px-1.5 py-0.5 rounded-md font-semibold shrink-0">
                        #{formatDisplayCode(activeConversation.masterOrderId, 'ORD')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {activeConversation.masterOrderId && (
                <button
                  type="button"
                  onClick={() => setOrderModalMasterId(activeConversation.masterOrderId!)}
                  className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                >
                  <Ticket className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                  <span>Xem thông tin đơn</span>
                </button>
              )}
            </div>

            {/* Message Thread - ONLY THIS CONTAINER SCROLLS */}
            <div 
              ref={chatScrollContainerRef} 
              className="flex-1 overflow-y-auto min-h-0 w-full overscroll-contain p-6 flex flex-col gap-3 bg-white"
            >
              {activeMessages.length === 0 ? (
                <div className="my-auto flex flex-col items-center justify-center py-12 text-center select-none">
                  <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-600 mb-3 shadow-2xs">
                    <MessageSquare className="w-6 h-6" strokeWidth={1.75} />
                  </div>
                  <h3 className="font-bold text-base text-slate-800 tracking-tight">
                    {getCustomerLabel(activeConversation)}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm leading-relaxed">
                    Chưa có trao đổi trong phiên này. Nhập tin nhắn bên dưới để hướng dẫn và hỗ trợ du khách.
                  </p>
                </div>
              ) : (
                activeMessages.map((m) => {
                  const isVendor = m.senderId === user?.id;
                  const { attachment, text: displayContent } = parseMessageAttachment(m.content);
                  const isLikeEmoji = !attachment && displayContent === '\u{1F44D}'; // taste-skill-ignore
                  const matchedOrder =
                    attachment?.type === 'ORDER' && attachment.id
                      ? ordersByMasterId[attachment.id]?.[0] || orderBySubId[attachment.id]
                      : undefined;
                  const targetModalMasterId =
                    matchedOrder?.masterOrderId ||
                    (attachment?.type === 'ORDER' ? attachment.id : undefined) ||
                    activeConversation.masterOrderId ||
                    null;

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isVendor ? 'items-end' : 'items-start'}`}
                    >
                      {isLikeEmoji ? (
                        <span className="p-2 bg-sky-50 rounded-xl inline-flex items-center justify-center select-none" aria-label="Like">
                          <ThumbsUp className="w-5 h-5 text-sky-600 fill-sky-600" />
                        </span>
                      ) : (
                        <div
                          className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed ${
                            isVendor
                              ? 'bg-slate-900 text-white rounded-tr-xs font-normal'
                              : 'bg-slate-100/90 text-slate-900 rounded-tl-xs'
                          }`}
                        >
                          {attachment && (() => {
                            const rawTitle = (matchedOrder?.serviceName || matchedOrder?.serviceTitle || attachment.title || '').trim();
                            const isGenericFallback =
                              rawTitle === 'Trải nghiệm biển' || rawTitle === 'Marine Activity';
                            const resolvedTitle =
                              rawTitle && !(isGenericFallback && attachment.code) ? rawTitle : '';

                            return attachment.type === 'ORDER' ? (
                              <button
                                type="button"
                                onClick={() => targetModalMasterId && setOrderModalMasterId(targetModalMasterId)}
                                className={`block w-full text-left rounded-xl border px-2.5 py-1.5 cursor-pointer transition-colors ${
                                  displayContent ? 'mb-1.5' : ''
                                } ${
                                  isVendor
                                    ? 'bg-white/10 border-white/25 hover:bg-white/20 text-white'
                                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-900'
                                }`}
                              >
                                <div className={`inline-flex items-center gap-1 text-[11px] font-semibold font-mono tabular-nums ${isVendor ? 'text-sky-200' : 'text-sky-700'}`}>
                                  <Ticket className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>{attachment.code || resolvedTitle}</span>
                                </div>
                                {resolvedTitle && resolvedTitle !== attachment.code && (
                                  <p className="mt-0.5 text-xs font-bold leading-snug">{resolvedTitle}</p>
                                )}
                              </button>
                            ) : (
                              <div
                                className={`rounded-xl border px-2.5 py-1.5 ${
                                  displayContent ? 'mb-1.5' : ''
                                } ${
                                  isVendor
                                    ? 'bg-white/10 border-white/25 text-white'
                                    : 'bg-white border-slate-200 text-slate-900'
                                }`}
                              >
                                {attachment.code && (
                                  <div className={`text-[11px] font-semibold font-mono tabular-nums ${isVendor ? 'text-sky-200' : 'text-sky-700'}`}>
                                    {attachment.code}
                                  </div>
                                )}
                                {resolvedTitle && resolvedTitle !== attachment.code && (
                                  <p className={`${attachment.code ? 'mt-0.5 ' : ''}text-xs font-bold leading-snug`}>
                                    {resolvedTitle}
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                          {displayContent && (
                            <p className="whitespace-pre-wrap break-words">{displayContent}</p>
                          )}
                          {m.attachmentUrl && (
                            <div className="mt-2 rounded-xl overflow-hidden border border-slate-200/50 bg-slate-100 max-w-[280px]">
                              <img
                                src={m.attachmentUrl}
                                alt="Ảnh đính kèm"
                                className="w-full max-h-[220px] object-cover cursor-pointer hover:opacity-90 transition-opacity"
                                onClick={() => window.open(m.attachmentUrl!, '_blank')}
                              />
                            </div>
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-1 px-1 font-mono tabular-nums">
                        <span>{formatMessageTime(m.createdAt)}</span>
                        {isVendor && (
                          m.isRead
                            ? <CheckCheck className="w-3.5 h-3.5 text-sky-600" aria-label="Đã đọc" />
                            : <Check className="w-3 h-3 text-slate-400" aria-label="Đã gửi" />
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Input Area - FROZEN STICKY BOTTOM */}
            <div className="py-3 px-6 border-t border-slate-200/80 bg-white shrink-0 w-full sticky bottom-0 z-10">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                onChange={handleImageSelect}
                className="hidden"
              />
              <form onSubmit={handleSendMessage} className="flex items-center gap-2.5 w-full">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingImage || sending}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                  title="Gửi hình ảnh"
                  aria-label="Gửi hình ảnh"
                >
                  {uploadingImage ? (
                    <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                  ) : (
                    <ImageIcon className="w-4 h-4" />
                  )}
                </button>

                <div className="flex-1 relative flex items-center">
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    placeholder="Nhập tin nhắn phản hồi cho khách..."
                    className="w-full bg-slate-100 hover:bg-slate-100/80 focus:bg-white border border-transparent focus:border-sky-500 rounded-xl px-3.5 h-10 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-all"
                  />
                </div>

                {inputMessage.trim() ? (
                  <button
                    type="submit"
                    disabled={sending}
                    title="Gửi phản hồi"
                    aria-label="Gửi phản hồi"
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 shadow-2xs"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <span>Gửi</span>
                        <Send className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendLike}
                    disabled={sending}
                    className="w-10 h-10 rounded-xl hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0 text-slate-700"
                    title="Thích"
                  >
                    <ThumbsUp className="w-4 h-4" />
                  </button>
                )}
              </form>
            </div>
          </>
        )}
      </div>

      {/* Order Detail Popup */}
      {orderModalMasterId && (() => {
        const modalOrders =
          ordersByMasterId[orderModalMasterId] ??
          (orderBySubId[orderModalMasterId] ? [orderBySubId[orderModalMasterId]] : []);
        const primary = modalOrders[0];

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
            onClick={() => setOrderModalMasterId(null)}
            role="presentation"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="vendor-chat-order-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="max-w-lg w-full rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Ticket className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
                  <h2 id="vendor-chat-order-modal-title" className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    Thông tin đơn hàng #{formatDisplayCode(orderModalMasterId, 'ORD')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOrderModalMasterId(null)}
                  aria-label="Đóng"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-sm">
                {modalOrders.length === 0 ? (
                  <p className="text-slate-600 text-sm py-6 text-center">
                    Không tìm thấy chi tiết đơn hàng này trong danh sách đơn gần đây của bạn.
                  </p>
                ) : (
                  <>
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5 text-xs">
                      <p className="text-sm font-bold text-slate-900">
                        {primary.customerName || 'Chưa cập nhật tên khách'}
                      </p>
                      {primary.customerPhone && (
                        <p className="flex items-center gap-2 text-slate-700 tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                          <span>{primary.customerPhone}</span>
                        </p>
                      )}
                      {primary.customerEmail && (
                        <p className="flex items-center gap-2 text-slate-700 break-all">
                          <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                          <span>{primary.customerEmail}</span>
                        </p>
                      )}
                      {primary.customerNotes && (
                        <p className="pt-1 text-slate-600">
                          <span className="font-semibold text-slate-800">Ghi chú:</span> {primary.customerNotes}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {modalOrders.map((so) => {
                        const statusMeta = SUB_ORDER_STATUS_META[so.status] ?? {
                          label: so.status,
                          badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                        };
                        const timeLabel =
                          so.bookingTime && so.endTime
                            ? `${so.bookingTime.slice(0, 5)} - ${so.endTime.slice(0, 5)}`
                            : so.bookingTime
                              ? so.bookingTime.slice(0, 5)
                              : 'Chưa cập nhật';
                        const totalVal = so.finalAmount ?? so.subtotalAmount;

                        return (
                          <div
                            key={so.id}
                            className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 text-sm">
                                  {so.serviceName || so.serviceTitle || 'Dịch vụ biển'}
                                </p>
                                {so.optionName && (
                                  <p className="text-slate-500 mt-0.5">{so.optionName}</p>
                                )}
                              </div>
                              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${statusMeta.badgeClass}`}>
                                {statusMeta.label}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                {so.bookingDate || 'Chưa cập nhật'} · {timeLabel}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Users className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                {so.quantity} khách
                              </span>
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                              <span className="text-slate-600">
                                Tổng đơn: <strong className="text-slate-900">{formatVnd(totalVal)}</strong>
                              </span>
                              {so.vendorPayoutAmount != null && (
                                <span className="text-slate-600">
                                  Thực nhận: <strong className="text-emerald-700">{formatVnd(so.vendorPayoutAmount)}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOrderModalMasterId(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  Đóng
                </button>
                <Link
                  to="/vendor/orders"
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Mở trang Đơn hàng</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default VendorMessages;
