import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  X,
  ArrowUp,
  RotateCcw,
  LogIn,
  ShoppingBag,
  History,
  Pencil,
  Trash2,
  Check,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useAiModalStore, type AiChatMessage } from '../../store/useAiModalStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { toast } from '../../store/useToastStore';
import { aiService, type AssistantConversationSummary } from '../../services/aiService';
import { MarkdownText } from '../common/MarkdownText';
import { AssistantCardList } from './AssistantCardList';
import { AttachedContextCard } from './AttachedContextCard';
import type { CustomerPinnedContext } from './CustomerContextPinButton';
import { orderService } from '../../services/orderService';
import { parseMessageAttachment } from '../../utils/messageAttachment';
import { formatDisplayCode, formatTextWithDisplayCodes } from '../../utils/displayCode';
import { DanaseaAiMascot } from './DanaseaAiMascot';
import { sanitizeCustomerAssistantText } from './sanitizeCustomerText';

export const AiChatPopup: React.FC = () => {
  const {
    isOpen,
    conversationId,
    messages,
    isGenerating,
    guestRemainingTurns,
    closeAiModal,
    sendMessage,
    clearHistory,
    prepareGuestLoginRedirect,
    selectConversation,
    renameConversation,
    deleteConversation,
  } = useAiModalStore();
  const { isAuthenticated, accessToken } = useAuthStore();
  const { language } = useLanguageStore();
  const location = useLocation();
  const isEn = language === 'en';
  const isGuest = !isAuthenticated || !accessToken;
  const returnTo = `${location.pathname}${location.search}`;

  const [inputValue, setInputValue] = useState('');
  const [pinnedOrder, setPinnedOrder] = useState<CustomerPinnedContext | null>(null);
  const [isOrderPickerOpen, setIsOrderPickerOpen] = useState(false);
  const [orders, setOrders] = useState<CustomerPinnedContext[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [historyList, setHistoryList] = useState<AssistantConversationSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);

  const hasUserOrRealMessages = messages.some(
    (m) => m.role === 'user' || (m.id !== 'welcome-msg' && !m.id.startsWith('welcome-'))
  );
  const isResetWelcome =
    !hasUserOrRealMessages &&
    messages.length === 1 &&
    messages[0].id.startsWith('welcome-') &&
    messages[0].id !== 'welcome-msg';
  const visibleMessages = hasUserOrRealMessages
    ? messages.filter((m) => m.id !== 'welcome-msg' && !m.id.startsWith('welcome-'))
    : messages;

  const loadConversations = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await aiService.listConversations(20, false);
      setHistoryList(list);
    } catch {
      setHistoryError(
        isEn ? 'Could not load conversations.' : 'Không thể tải lịch sử hội thoại.'
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [isEn]);

  const handleToggleHistory = () => {
    const next = !showHistory;
    setShowHistory(next);
    setEditingConvId(null);
    if (next && !isGuest) {
      void loadConversations();
    }
  };

  const handleSelectConversation = async (id: string) => {
    try {
      await selectConversation(id);
      setShowHistory(false);
    } catch {
      toast.error(isEn ? 'Could not open conversation.' : 'Không thể mở cuộc trò chuyện.');
    }
  };

  const handleSaveRename = async (id: string) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) return;
    try {
      await renameConversation(id, trimmed);
      setHistoryList((prev) => prev.map((c) => (c.id === id ? { ...c, title: trimmed } : c)));
      setEditingConvId(null);
    } catch {
      toast.error(isEn ? 'Could not rename conversation.' : 'Không thể đổi tên hội thoại.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConversation(id);
      setHistoryList((prev) => prev.filter((c) => c.id !== id));
    } catch {
      toast.error(isEn ? 'Could not delete conversation.' : 'Không thể xóa hội thoại.');
    }
  };

  // Auto-scroll inside message container without scrolling the outer dialog shell
  useEffect(() => {
    if (isOpen && !showHistory && messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages, isOpen, isGenerating, showHistory]);

  // Auto-focus textarea when opened
  useEffect(() => {
    if (isOpen && !showHistory) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isOpen, showHistory]);

  // Auto-resize textarea height up to 4 lines
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 108)}px`;
  }, [inputValue, isOpen]);

  // Close order picker on outside click
  useEffect(() => {
    if (!isOrderPickerOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setIsOrderPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOrderPickerOpen]);

  // Close order picker / history first, otherwise close popup on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isOrderPickerOpen) {
          setIsOrderPickerOpen(false);
        } else if (showHistory) {
          setShowHistory(false);
        } else {
          closeAiModal();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isOrderPickerOpen, showHistory, closeAiModal]);

  // Reset order selection and history panel if user logs out or loses auth
  useEffect(() => {
    if (isGuest) {
      setPinnedOrder(null);
      setIsOrderPickerOpen(false);
      setShowHistory(false);
    }
  }, [isGuest]);

  if (!isOpen) return null;

  const handleToggleOrderPicker = async () => {
    if (isGuest || isGenerating) return;
    const nextOpen = !isOrderPickerOpen;
    setIsOrderPickerOpen(nextOpen);
    if (!nextOpen) return;

    setIsLoadingOrders(true);
    try {
      const res = await orderService.getMyOrders(0, 15).catch(() => null);
      const list = res?.content || [];
      setOrders(
        list.map((o) => {
          const subOrders = o.items || o.subOrders || [];
          const firstItem = subOrders[0];
          const resolvedServiceName =
            firstItem?.serviceName ||
            (isEn ? 'Marine Activity' : 'Trải nghiệm biển');
          const extraCount = subOrders.length > 1 ? ` (+${subOrders.length - 1})` : '';
          const title = `${resolvedServiceName}${extraCount}`;
          const codeStr = formatDisplayCode(o.id, 'ORD');
          const amountStr = `${o.totalAmount?.toLocaleString('vi-VN') || 0} ₫`;

          return {
            type: 'ORDER',
            id: o.id,
            label: `${title} (#${codeStr})`,
            title,
            subtitle: `#${codeStr} · ${amountStr}`,
            imageUrl: firstItem?.serviceThumbnail,
            price: o.totalAmount,
            code: codeStr,
          };
        })
      );
    } finally {
      setIsLoadingOrders(false);
    }
  };

  const handleSelectOrder = (order: CustomerPinnedContext) => {
    setPinnedOrder(order);
    setIsOrderPickerOpen(false);
    textareaRef.current?.focus();
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputValue.trim() || isGenerating) return;

    const text = inputValue.trim();
    const ctx = pinnedOrder;
    setInputValue('');
    setPinnedOrder(null);
    setIsOrderPickerOpen(false);
    await sendMessage(text, ctx);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleQuickPrompt = async (prompt: string) => {
    if (isGenerating || !prompt.trim()) return;
    await sendMessage(prompt);
  };

  const handleReset = () => {
    setInputValue('');
    setPinnedOrder(null);
    setIsOrderPickerOpen(false);
    setShowHistory(false);
    clearHistory();
  };

  const renderMessageContent = (msg: AiChatMessage, userContext?: string) => {
    if (msg.id === 'welcome-msg') {
      return isEn
        ? 'Ask anything about Da Nang marine tours, ocean weather, your bookings, or trip planning.'
        : 'Hỏi bất kỳ điều gì về tour biển Đà Nẵng, thời tiết sóng gió, đơn hàng của bạn hoặc lên lịch trình.';
    }
    return sanitizeCustomerAssistantText(msg.content, userContext);
  };

  return (
    <div
      role="dialog"
      aria-label={isEn ? 'DANASEA AI Assistant' : 'Trợ lý AI DANASEA'}
      className="fixed bottom-20 right-3 left-3 sm:left-auto sm:bottom-6 sm:right-[96px] z-50 w-auto h-[66vh] max-h-[520px] sm:w-[376px] sm:h-[520px] bg-white rounded-[20px] border border-slate-200/80 shadow-[0_20px_50px_-12px_rgba(0,40,46,0.18),0_4px_16px_-4px_rgba(0,40,46,0.08)] flex flex-col overflow-clip animate-in fade-in zoom-in-95 duration-150 text-left"
    >
      {/* Header */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200/70 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#eff4f5] ring-1 ring-[#00646f]/15 flex items-center justify-center shrink-0">
            <DanaseaAiMascot size={24} />
          </div>
          <h3 className="text-[14px] font-semibold text-[#171d1e] tracking-tight truncate leading-tight">
            {isEn ? 'DANASEA AI Assistant' : 'Trợ lý AI DANASEA'}
          </h3>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isGuest && (
            <button
              type="button"
              onClick={handleToggleHistory}
              title={isEn ? 'Conversation history' : 'Lịch sử hội thoại'}
              aria-label={isEn ? 'Conversation history' : 'Lịch sử hội thoại'}
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                showHistory
                  ? 'bg-[#00646f]/10 text-[#00646f]'
                  : 'text-slate-500 hover:text-[#00646f] hover:bg-[#eff4f5]'
              }`}
            >
              <History className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            title={isEn ? 'New conversation' : 'Cuộc trò chuyện mới'}
            aria-label={isEn ? 'New conversation' : 'Cuộc trò chuyện mới'}
            className="w-8 h-8 rounded-lg text-slate-500 hover:text-[#00646f] hover:bg-[#eff4f5] flex items-center justify-center transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={closeAiModal}
            title={isEn ? 'Close' : 'Đóng'}
            aria-label={isEn ? 'Close' : 'Đóng'}
            className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body: History List or Messages Thread */}
      {showHistory && !isGuest ? (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[#f5fafb]">
          <div className="flex items-center justify-between gap-2 pb-1">
            <span className="text-xs font-semibold text-[#171d1e]">
              {isEn ? 'Recent conversations' : 'Hội thoại gần đây'}
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#00646f] hover:bg-[#087f8c] text-white text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>{isEn ? 'New' : 'Mới'}</span>
            </button>
          </div>

          {historyLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-11 rounded-xl bg-slate-200/70" />
              ))}
            </div>
          ) : historyError ? (
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-4 text-center space-y-2">
              <p className="text-xs text-rose-800 font-medium">{historyError}</p>
              <button
                type="button"
                onClick={() => void loadConversations()}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{isEn ? 'Retry' : 'Thử lại'}</span>
              </button>
            </div>
          ) : historyList.length === 0 ? (
            <p className="text-xs text-[#3e494a] text-center py-10">
              {isEn ? 'No conversations yet.' : 'Chưa có hội thoại nào.'}
            </p>
          ) : (
            <div className="space-y-1.5">
              {historyList.map((conv) => {
                const isActive = conv.id === conversationId;
                const isEditing = editingConvId === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`rounded-xl border px-2.5 py-2 flex items-center gap-1.5 transition-colors ${
                      isActive
                        ? 'bg-[#00646f]/10 border-[#00646f]/30'
                        : 'bg-white border-slate-200/80 hover:border-slate-300'
                    }`}
                  >
                    {isEditing ? (
                      <>
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveRename(conv.id);
                            if (e.key === 'Escape') setEditingConvId(null);
                          }}
                          className="flex-1 min-w-0 h-7 px-2 rounded-lg border border-[#00646f] text-xs text-[#171d1e] bg-white focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename(conv.id)}
                          aria-label={isEn ? 'Save' : 'Lưu'}
                          className="w-6 h-6 rounded-lg text-emerald-700 hover:bg-emerald-50 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingConvId(null)}
                          aria-label={isEn ? 'Cancel' : 'Hủy'}
                          className="w-6 h-6 rounded-lg text-slate-400 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleSelectConversation(conv.id)}
                          className="flex-1 min-w-0 text-left text-xs font-medium text-[#171d1e] truncate cursor-pointer"
                        >
                          {conv.title || (isEn ? 'Untitled conversation' : 'Hội thoại mới')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingConvId(conv.id);
                            setEditingTitle(conv.title || '');
                          }}
                          aria-label={isEn ? 'Rename' : 'Đổi tên'}
                          className="w-6 h-6 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteConversation(conv.id)}
                          aria-label={isEn ? 'Delete' : 'Xóa'}
                          className="w-6 h-6 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          <div
            ref={messagesContainerRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#f5fafb]"
          >
            {!hasUserOrRealMessages ? (
              <div className="h-full flex flex-col items-center justify-center px-6 py-8 text-center">
                <div className="w-16 h-16 rounded-2xl bg-white border border-[#00646f]/12 shadow-xs flex items-center justify-center mb-4">
                  <DanaseaAiMascot size={46} />
                </div>
                <h4 className="text-[15px] font-semibold text-[#171d1e] tracking-tight">
                  {isResetWelcome
                    ? isEn
                      ? 'Conversation reset'
                      : 'Cuộc trò chuyện đã được làm mới'
                    : isEn
                      ? 'DANASEA Marine Assistant'
                      : 'Trợ lý biển DANASEA sẵn sàng'}
                </h4>
                <p className="mt-1.5 text-[13px] text-[#3e494a] leading-relaxed max-w-[290px]">
                  {isEn
                    ? 'Ask anything about Da Nang marine tours, ocean weather, your bookings, or trip planning.'
                    : 'Hỏi bất kỳ điều gì về tour biển Đà Nẵng, thời tiết sóng gió, đơn hàng của bạn hoặc lên lịch trình.'}
                </p>
              </div>
            ) : (
              <div className="px-4 py-4 space-y-4">
                {visibleMessages.map((msg, msgIndex) => {
                  const { attachment, text } = msg.pinnedContext
                    ? { attachment: msg.pinnedContext, text: msg.content }
                    : parseMessageAttachment(msg.content);

                  let precedingUserText: string | undefined;
                  if (msg.role !== 'user') {
                    for (let j = msgIndex - 1; j >= 0; j--) {
                      if (visibleMessages[j]?.role === 'user') {
                        precedingUserText = visibleMessages[j].content;
                        break;
                      }
                    }
                  }
                  const aiText = msg.role === 'user' ? '' : renderMessageContent(msg, precedingUserText);
                  if (
                    msg.role !== 'user' &&
                    !aiText.trim() &&
                    (!msg.cards || msg.cards.length === 0) &&
                    !(isGuest && msg.requiresLogin)
                  ) {
                    return null;
                  }

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} animate-in fade-in duration-100`}
                    >
                      {msg.role === 'user' ? (
                        <div className="flex flex-col items-end max-w-[85%]">
                          {attachment && (
                            <AttachedContextCard attachment={attachment} language={isEn ? 'en' : 'vi'} />
                          )}
                          {text && (
                            <div className="bg-[#00646f] text-white rounded-2xl rounded-br-sm px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs whitespace-pre-wrap break-words">
                              {formatTextWithDisplayCodes(text)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col items-start max-w-[94%] w-full">
                          <div className="flex items-center gap-1.5 mb-1 pl-0.5">
                            <DanaseaAiMascot size={18} />
                            <span className="text-[11px] font-semibold text-[#00646f]">DANASEA AI</span>
                          </div>
                          <div className="bg-white border border-slate-200/80 text-[#171d1e] rounded-2xl rounded-tl-sm px-3.5 py-3 w-full text-[13px] leading-relaxed shadow-[0_1px_2px_rgba(0,40,46,0.04)]">
                            <MarkdownText content={aiText} className="text-[13px] text-[#171d1e]" />
                            {msg.responseStatus === 'PARTIAL' && msg.cards?.length ? (
                              <p className="mt-2 text-xs text-[#3e494a]">{isEn ? 'Partial result' : 'Kết quả một phần'}</p>
                            ) : null}
                            <AssistantCardList
                              cards={msg.cards}
                              conversationId={conversationId}
                              language={isEn ? 'en' : 'vi'}
                              onQuickPrompt={handleQuickPrompt}
                            />
                            {isGuest && msg.requiresLogin && (
                              <div className="mt-2.5 pt-2.5 border-t border-slate-100">
                                <Link
                                  to="/auth"
                                  state={{ returnTo }}
                                  onClick={prepareGuestLoginRedirect}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00646f] hover:bg-[#087f8c] text-white font-semibold text-[11px] transition-colors"
                                >
                                  <LogIn className="w-3.5 h-3.5" />
                                  <span>{isEn ? 'Sign in to DANASEA' : 'Đăng nhập tài khoản'}</span>
                                </Link>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {isGenerating && (
                  <div className="flex flex-col items-start animate-in fade-in duration-100">
                    <div className="flex items-center gap-1.5 mb-1 pl-0.5">
                      <DanaseaAiMascot size={18} />
                      <span className="text-[11px] font-semibold text-[#00646f]">DANASEA AI</span>
                    </div>
                    <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm px-3.5 py-2.5 space-y-1.5 w-48 shadow-[0_1px_2px_rgba(0,40,46,0.04)]">
                      <div className="h-2.5 w-3/4 rounded bg-slate-200/80" />
                      <div className="h-2.5 w-1/2 rounded bg-slate-100" />
                      <span className="sr-only">{isEn ? 'Searching marine data...' : 'Đang tra cứu dữ liệu...'}</span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Guest remaining turns indicator */}
          {isGuest && (
            <div className="px-3.5 py-1.5 bg-[#f5fafb] border-t border-slate-200/70 flex items-center justify-between text-[11px] text-[#3e494a] shrink-0">
              <span>
                {isEn
                  ? `${Math.max(0, guestRemainingTurns)} free message${guestRemainingTurns === 1 ? '' : 's'} remaining`
                  : `Còn ${Math.max(0, guestRemainingTurns)} lượt trò chuyện miễn phí`}
              </span>
              <Link
                to="/auth"
                state={{ returnTo }}
                onClick={prepareGuestLoginRedirect}
                className="font-semibold text-[#00646f] hover:text-[#087f8c]"
              >
                {isEn ? 'Sign in' : 'Đăng nhập'}
              </Link>
            </div>
          )}

          {/* Unified Composer Footer */}
          <div className="px-3.5 py-3 bg-white border-t border-slate-200/70 shrink-0">
            <form onSubmit={handleSend}>
              <div
                ref={composerRef}
                className="relative rounded-2xl border border-slate-200/90 bg-[#f5fafb] focus-within:bg-white focus-within:border-[#00646f] focus-within:ring-2 focus-within:ring-[#00646f]/15 transition-colors"
              >
                {/* Order Picker Popover (Signed-in users only) */}
                {!isGuest && isOrderPickerOpen && (
                  <div className="absolute bottom-full mb-2 left-0 right-0 z-20 bg-white rounded-2xl border border-slate-200/90 shadow-[0_12px_32px_-8px_rgba(0,40,46,0.18)] overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-100 bg-[#f5fafb] flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#171d1e]">
                        <ShoppingBag className="w-3.5 h-3.5 text-[#00646f]" />
                        <span>{isEn ? 'My Orders' : 'Đơn hàng của tôi'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsOrderPickerOpen(false)}
                        title={isEn ? 'Close' : 'Đóng'}
                        aria-label={isEn ? 'Close' : 'Đóng'}
                        className="w-6 h-6 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="p-1.5 max-h-52 overflow-y-auto space-y-0.5">
                      {isLoadingOrders ? (
                        <div className="space-y-1.5 p-1">
                          <div className="h-11 rounded-xl bg-slate-100" />
                          <div className="h-11 rounded-xl bg-slate-100" />
                          <div className="h-11 rounded-xl bg-slate-100" />
                        </div>
                      ) : orders.length === 0 ? (
                        <p className="text-xs text-[#3e494a] text-center py-5">
                          {isEn ? 'You have no orders yet.' : 'Bạn chưa có đơn hàng nào.'}
                        </p>
                      ) : (
                        orders.map((item) => {
                          const isSelected = pinnedOrder?.id === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleSelectOrder(item)}
                              className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#00646f]/10 ring-1 ring-[#00646f]/25'
                                  : 'hover:bg-[#f5fafb]'
                              }`}
                            >
                              {item.imageUrl ? (
                                <img
                                  src={item.imageUrl}
                                  alt=""
                                  className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200/80 bg-slate-100"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-lg bg-[#eff4f5] text-[#00646f] flex items-center justify-center shrink-0">
                                  <ShoppingBag className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-[#171d1e] truncate">
                                  {item.title}
                                </p>
                                {item.subtitle && (
                                  <p className="text-[11px] text-[#3e494a] tabular-nums truncate mt-0.5">
                                    {item.subtitle}
                                  </p>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Slim Pinned Order Pill */}
                {pinnedOrder && (
                  <div className="px-2.5 pt-2 pb-0.5">
                    <span className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg bg-[#00646f]/10 text-[#00646f] text-[11px] font-medium">
                      <ShoppingBag className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        #{pinnedOrder.code} · {pinnedOrder.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPinnedOrder(null)}
                        title={isEn ? 'Remove order' : 'Gỡ đơn hàng'}
                        aria-label={isEn ? 'Remove order' : 'Gỡ đơn hàng'}
                        className="ml-0.5 rounded hover:bg-[#00646f]/15 p-0.5 transition-colors cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                )}

                {/* Input Row */}
                <div className="px-2.5 py-2 flex items-end gap-1.5">
                  {!isGuest && (
                    <button
                      type="button"
                      onClick={handleToggleOrderPicker}
                      disabled={isGenerating}
                      title={isEn ? 'Select an order to ask about' : 'Chọn đơn hàng để hỏi'}
                      aria-label={isEn ? 'Select an order to ask about' : 'Chọn đơn hàng để hỏi'}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 ${
                        isOrderPickerOpen || pinnedOrder
                          ? 'bg-[#00646f]/10 text-[#00646f]'
                          : 'text-slate-500 hover:text-[#00646f] hover:bg-[#eff4f5]'
                      }`}
                    >
                      <ShoppingBag className="w-4 h-4" />
                    </button>
                  )}
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    maxLength={1800}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleTextareaKeyDown}
                    placeholder={isEn ? 'Ask anything...' : 'Nhập câu hỏi của bạn...'}
                    readOnly={isGenerating}
                    aria-busy={isGenerating}
                    className="flex-1 bg-transparent text-[13px] text-[#171d1e] placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed py-1 max-h-[108px] overflow-y-auto read-only:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isGenerating || !inputValue.trim()}
                    title={isEn ? 'Send message' : 'Gửi câu hỏi'}
                    aria-label={isEn ? 'Send message' : 'Gửi câu hỏi'}
                    className="w-8 h-8 rounded-xl bg-[#00646f] hover:bg-[#087f8c] text-white flex items-center justify-center transition-colors disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    <ArrowUp className="w-4 h-4" strokeWidth={2.25} />
                  </button>
                </div>
              </div>
            </form>
          </div>
        </>
      )}
    </div>
  );
};

export default AiChatPopup;
