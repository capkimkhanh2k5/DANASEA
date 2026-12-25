import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X, ArrowUp, RotateCcw, LogIn } from 'lucide-react';
import { useAiModalStore, type AiChatMessage } from '../../store/useAiModalStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { MarkdownText } from '../common/MarkdownText';
import { AssistantCardList } from './AssistantCardList';
import { AttachedContextCard } from './AttachedContextCard';
import { parseMessageAttachment } from '../../utils/messageAttachment';
import { formatTextWithDisplayCodes } from '../../utils/displayCode';
import { DanaseaAiMascot } from './DanaseaAiMascot';

export const AiChatPopup: React.FC = () => {
  const {
    isOpen,
    conversationId,
    messages,
    isGenerating,
    closeAiModal,
    sendMessage,
    clearHistory,
    prepareGuestLoginRedirect,
  } = useAiModalStore();
  const { isAuthenticated, accessToken } = useAuthStore();
  const { language } = useLanguageStore();
  const location = useLocation();
  const isEn = language === 'en';
  const isGuest = !isAuthenticated || !accessToken;
  const returnTo = `${location.pathname}${location.search}`;

  const [inputValue, setInputValue] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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

  // Auto-scroll to bottom when messages update
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, isGenerating]);

  // Auto-focus textarea when opened
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Auto-resize textarea height up to 4 lines
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 108)}px`;
  }, [inputValue, isOpen]);

  // Close popup on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAiModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeAiModal]);

  if (!isOpen) return null;

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputValue.trim() || isGenerating) return;

    const text = inputValue.trim();
    setInputValue('');
    await sendMessage(text);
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
    clearHistory();
  };

  const renderMessageContent = (msg: AiChatMessage) => {
    if (msg.id === 'welcome-msg') {
      return isEn
        ? 'Ask anything about Da Nang marine tours, ocean weather, your bookings, or trip planning.'
        : 'Hỏi bất kỳ điều gì về tour biển Đà Nẵng, thời tiết sóng gió, đơn hàng của bạn hoặc lên lịch trình.';
    }
    return msg.content;
  };

  return (
    <div
      role="dialog"
      aria-label={isEn ? 'DANASEA AI Assistant' : 'Trợ lý AI DANASEA'}
      className="fixed bottom-20 right-3 left-3 sm:left-auto sm:bottom-6 sm:right-[96px] z-50 w-auto h-[66vh] max-h-[520px] sm:w-[376px] sm:h-[520px] bg-white rounded-[20px] border border-slate-200/80 shadow-[0_20px_50px_-12px_rgba(0,40,46,0.18),0_4px_16px_-4px_rgba(0,40,46,0.08)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left"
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

      {/* Body */}
      <div className="flex-1 overflow-y-auto bg-[#f5fafb]">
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
            {visibleMessages.map((msg) => {
              const { attachment, text } = msg.pinnedContext
                ? { attachment: msg.pinnedContext, text: msg.content }
                : parseMessageAttachment(msg.content);

              const aiText = msg.role === 'user' ? '' : renderMessageContent(msg);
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
                <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#3e494a] shadow-[0_1px_2px_rgba(0,40,46,0.04)]">
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#087f8c] animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#087f8c] animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#087f8c] animate-bounce [animation-delay:300ms]" />
                  </span>
                  <span>{isEn ? 'Searching marine data...' : 'Đang tra cứu dữ liệu...'}</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Unified Composer Footer */}
      <div className="px-3.5 py-3 bg-white border-t border-slate-200/70 shrink-0">
        <form onSubmit={handleSend}>
          <div className="rounded-2xl border border-slate-200/90 bg-[#f5fafb] focus-within:bg-white focus-within:border-[#00646f] focus-within:ring-2 focus-within:ring-[#00646f]/15 transition-all px-3 py-2 flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={isEn ? 'Ask anything...' : 'Nhập câu hỏi của bạn...'}
              disabled={isGenerating}
              className="flex-1 bg-transparent text-[13px] text-[#171d1e] placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed py-1 max-h-[108px] overflow-y-auto disabled:opacity-60"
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
        </form>
      </div>
    </div>
  );
};

export default AiChatPopup;
