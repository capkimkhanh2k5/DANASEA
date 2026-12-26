import React, { useState, useRef, useEffect } from 'react';
import { 
  Sparkles, 
  X, 
  RotateCcw, 
  Clock, 
  Pin, 
  Trash2, 
  MoreVertical,
  Plus,
  FileText,
  AlertCircle,
  Pencil,
  Archive,
} from 'lucide-react';
import { useVendorCopilotStore } from '../../../store/useVendorCopilotStore';
import { CopilotArtifactCard } from './CopilotArtifactCard';
import { ContextPreviewCard } from './ContextPreviewCard';
import { MarkdownText } from '../../common/MarkdownText';
import { VendorCopilotActionDeck } from './VendorCopilotActionDeck';
import { formatTextWithDisplayCodes } from '../../../utils/displayCode';

const QUICK_SUGGESTIONS = [
  'Doanh thu & đơn hôm nay?',
  'Phân tích đánh giá review?',
  'Ca tour vắng khách 7 ngày tới?',
  'Tối ưu bài đăng dịch vụ?',
];

export const VendorCopilotDrawer: React.FC = () => {
  const {
    isOpen,
    closeCopilot,
    activeConversationId,
    conversations,
    messages,
    isLoading,
    isSessionsLoading,
    error,
    selectConversation,
    startNewConversation,
    sendMessage,
    deleteConversation,
    togglePinConversation,
    renameConversation,
    archiveConversation,
  } = useVendorCopilotStore();

  const [showSessions, setShowSessions] = useState(false);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const commitRename = (id: string) => {
    const trimmed = renamingTitle.trim();
    setRenamingId(null);
    if (trimmed) {
      void renameConversation(id, trimmed);
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenuId(null);
      }
    };
    if (activeMenuId) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [activeMenuId]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, isLoading]);

  if (!isOpen) return null;

  const handleSuggestionClick = async (suggestion: string) => {
    if (isLoading) return;
    await sendMessage(suggestion);
  };

  return (
    <div
      role="dialog"
      aria-label="Cửa sổ Trợ lý kinh doanh DANASEA Copilot"
      className="fixed bottom-20 right-3 left-3 sm:left-auto sm:bottom-6 sm:right-[96px] z-50 w-auto sm:w-[400px] h-[540px] max-h-[calc(100vh-80px)] bg-white rounded-2xl border border-slate-200/90 shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-left print:hidden select-none"
    >
      {/* Top Header */}
      <div className="px-3.5 py-2.5 bg-white text-slate-900 flex items-center justify-between border-b border-slate-100 shadow-2xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-sky-600 shrink-0" strokeWidth={1.75} />
          <h3 className="font-semibold text-xs sm:text-[13px] text-slate-900 truncate leading-snug">
            DANASEA Copilot
          </h3>
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-2">
          <button
            type="button"
            onClick={() => setShowSessions(!showSessions)}
            title="Lịch sử đoạn chat"
            className={`w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer ${
              showSessions ? 'bg-slate-100 text-slate-900 font-bold' : ''
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={startNewConversation}
            title="Làm mới / Đoạn chat mới"
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={closeCopilot}
            title="Đóng"
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sessions Menu Dropdown */}
      {showSessions && (
        <div className="border-b border-slate-200 bg-slate-50 p-2.5 max-h-48 overflow-y-auto shrink-0 flex flex-col gap-1 shadow-inner">
          <div className="flex items-center justify-between pb-1 text-xs font-semibold text-slate-500">
            <span>Phiên hội thoại</span>
            <button
              onClick={() => { startNewConversation(); setShowSessions(false); }}
              className="text-sky-600 hover:text-sky-700 font-semibold cursor-pointer text-[11px] flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              <span>Mới</span>
            </button>
          </div>

          {isSessionsLoading ? (
            <div className="py-2 text-center text-xs text-slate-400">Đang tải...</div>
          ) : conversations.length === 0 ? (
            <div className="py-2 text-center text-xs text-slate-400">Chưa có phiên chat nào</div>
          ) : (
            conversations.map((c) => {
              const isActive = c.id === activeConversationId;
              return (
                <div
                  key={c.id}
                  onClick={() => {
                    selectConversation(c.id);
                    setShowSessions(false);
                  }}
                  className={`group flex items-center justify-between p-1.5 px-2 rounded-lg cursor-pointer text-xs transition-colors relative ${
                    isActive 
                      ? 'bg-white border border-slate-200 text-slate-900 font-semibold shadow-2xs' 
                      : 'hover:bg-slate-200/60 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {c.pinned && <Pin className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" />}
                    {renamingId === c.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={renamingTitle}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenamingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitRename(c.id);
                          } else if (e.key === 'Escape') {
                            setRenamingId(null);
                          }
                        }}
                        onBlur={() => commitRename(c.id)}
                        aria-label="Tên mới cho hội thoại"
                        className="w-full px-1.5 py-0.5 text-[11px] bg-white border border-sky-400 rounded focus:outline-none"
                      />
                    ) : (
                      <span className="truncate text-[11px]">{formatTextWithDisplayCodes(c.title) || 'Đoạn chat không tên'}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 ml-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMenuId(activeMenuId === c.id ? null : c.id);
                      }}
                      className={`p-0.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded transition-colors cursor-pointer ${
                        activeMenuId === c.id ? 'opacity-100 bg-slate-200/60 text-slate-700' : 'opacity-0 group-hover:opacity-100'
                      }`}
                      title="Tùy chọn"
                    >
                      <MoreVertical className="w-3 h-3" />
                    </button>
                  </div>

                  {activeMenuId === c.id && (
                    <div
                      ref={menuRef}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-2 top-7 z-30 w-32 bg-white rounded-lg shadow-lg border border-slate-200/90 py-1 text-xs animate-in fade-in zoom-in-95 duration-100"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          togglePinConversation(c.id, c.pinned);
                          setActiveMenuId(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-left flex items-center gap-1.5 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer text-[11px] font-normal"
                      >
                        <Pin className="w-3 h-3 text-slate-400" />
                        <span>{c.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(c.id);
                          setRenamingTitle(c.title || '');
                          setActiveMenuId(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-left flex items-center gap-1.5 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer text-[11px] font-normal"
                      >
                        <Pencil className="w-3 h-3 text-slate-400" />
                        <span>Đổi tên</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void archiveConversation(c.id);
                          setActiveMenuId(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-left flex items-center gap-1.5 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer text-[11px] font-normal"
                      >
                        <Archive className="w-3 h-3 text-slate-400" />
                        <span>Lưu trữ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          deleteConversation(c.id);
                          setActiveMenuId(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-left flex items-center gap-1.5 text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer text-[11px] font-normal"
                      >
                        <Trash2 className="w-3 h-3 text-rose-500" />
                        <span>Xóa hội thoại</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div role="alert" className="px-3.5 py-2 bg-rose-50 border-b border-rose-200 text-rose-700 text-[11px] flex items-center gap-2 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{error}</span>
        </div>
      )}

      {/* Messages Thread */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/60">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-center items-center text-center p-4">
            <p className="text-xs text-slate-600 font-medium mb-1">Trợ lý dữ liệu kinh doanh DANASEA</p>
            <p className="text-[11px] text-slate-400 max-w-[260px] leading-relaxed">
              Chọn câu hỏi nhanh bên dưới hoặc nhập yêu cầu để kiểm tra số liệu gian hàng.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isUser = m.role === 'user';
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} animate-in fade-in duration-100`}
              >
                {isUser ? (
                  <div className="flex flex-col items-end max-w-[90%]">
                    {m.context && (
                      <div className="mb-1.5 self-end w-full flex justify-end">
                        <ContextPreviewCard context={m.context} />
                      </div>
                    )}
                    {m.media && m.media.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap gap-1.5 justify-end">
                        {m.media.map((med) => (
                          <div key={med.id} className="rounded-lg overflow-hidden border border-slate-200/80 bg-slate-50 max-w-[160px] shadow-2xs">
                            {med.type === 'image' && (med.previewUrl || med.url) ? (
                              <img
                                src={med.previewUrl || med.url}
                                alt={med.name}
                                className="w-full max-h-[110px] object-cover cursor-pointer hover:opacity-90 transition-opacity"
                                onClick={() => window.open(med.url || med.previewUrl, '_blank')}
                              />
                            ) : (
                              <div className="p-1.5 text-[10px] font-mono text-slate-700 truncate max-w-[130px] flex items-center gap-1">
                                <FileText className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{med.name}</span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="w-full bg-sky-700 text-white rounded-xl rounded-tr-xs px-3.5 py-2.5 text-xs font-normal leading-relaxed shadow-xs">
                      {formatTextWithDisplayCodes(m.content)}
                    </div>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200/90 text-slate-800 rounded-xl rounded-tl-xs px-3.5 py-2.5 max-w-[92%] text-xs leading-relaxed shadow-xs">
                    <MarkdownText content={m.content} />

                    {m.artifacts && m.artifacts.length > 0 && (
                      <div className="flex flex-col gap-2 mt-2">
                        {m.artifacts.map((art, aIdx) => (
                          <CopilotArtifactCard key={aIdx} artifact={art} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {isLoading && (
          <div className="flex items-start animate-in fade-in duration-100">
            <div className="bg-white border border-slate-200/90 rounded-xl px-3 py-2 text-xs text-slate-500 shadow-xs space-y-1.5 min-w-[180px]">
              <div className="h-2.5 w-32 rounded bg-slate-200 animate-pulse" />
              <div className="h-2.5 w-24 rounded bg-slate-100 animate-pulse" />
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Quick Suggestion Chips */}
      <div className="px-3 py-2 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
        {QUICK_SUGGESTIONS.map((suggestion, idx) => (
          <button
            key={idx}
            type="button"
            disabled={isLoading}
            onClick={() => handleSuggestionClick(suggestion)}
            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-[11px] font-medium text-slate-700 whitespace-nowrap transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            {suggestion}
          </button>
        ))}
      </div>

      {/* Messenger-Style Input Action Deck */}
      <div className="p-3 bg-white border-t border-slate-200/90 shrink-0">
        <VendorCopilotActionDeck isCompact={true} />
      </div>
    </div>
  );
};
