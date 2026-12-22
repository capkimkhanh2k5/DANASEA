import React, { useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import { useAiModalStore } from '../../store/useAiModalStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useLanguageStore } from '../../store/useLanguageStore';
import { AiChatPopup } from './AiChatPopup';
import { MessagesPopup } from './MessagesPopup';
import { DanaseaAiMascot } from './DanaseaAiMascot';

interface FloatingCustomerDeckProps {
  unreadMessagesCount?: number;
}

export const FloatingCustomerDeck: React.FC<FloatingCustomerDeckProps> = ({
  unreadMessagesCount = 0,
}) => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isEn = useLanguageStore((s) => s.language === 'en');
  const { isOpen: isAiOpen, toggleAiModal, closeAiModal } = useAiModalStore();
  const [isMessagesOpen, setIsMessagesOpen] = useState(false);
  const [isBubbleDismissed, setIsBubbleDismissed] = useState(false);

  const handleOpenAiAssistant = () => {
    if (isMessagesOpen) {
      setIsMessagesOpen(false);
    }
    toggleAiModal();
  };

  const handleOpenMessages = () => {
    if (isAiOpen) {
      closeAiModal();
    }
    setIsMessagesOpen((prev) => !prev);
  };

  return (
    <>
      <style>{`
        @keyframes dolphinPopIn {
          0% { opacity: 0; transform: translateY(28px) scale(0.7); }
          65% { opacity: 1; transform: translateY(-5px) scale(1.06); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes aiWaveRing {
          0% { transform: scale(0.72); opacity: 0.85; }
          70% { transform: scale(1.75); opacity: 0; }
          100% { transform: scale(1.75); opacity: 0; }
        }
      `}</style>
      {/* Cửa sổ Pop-up Trợ lý Hải Trình */}
      <AiChatPopup />

      {/* Cửa sổ Pop-up Tin nhắn & Hỗ trợ (chỉ hiện khi đã đăng nhập) */}
      {isAuthenticated && (
        <MessagesPopup isOpen={isMessagesOpen} onClose={() => setIsMessagesOpen(false)} />
      )}

      {/* Floating Action Stack */}
      <aside
        data-ui="customer-floating-deck"
        aria-label="Tiện ích hỗ trợ và tư vấn dịch vụ"
        className="fixed bottom-6 right-6 z-40 flex flex-col items-end gap-3 select-none"
      >
        {/* Nút 1 (Phía trên): Tin nhắn hỗ trợ (chỉ hiện khi đã đăng nhập) */}
        {isAuthenticated && (
          <div className="relative group/chat flex items-center">
          {/* Tooltip hover */}
          <span className="absolute right-full mr-3 px-2.5 py-1 rounded-lg bg-slate-900/90 text-white text-xs font-medium whitespace-nowrap opacity-0 group-hover/chat:opacity-100 transition-opacity duration-150 pointer-events-none shadow-md">
            Tin nhắn hỗ trợ
          </span>

          <button
            type="button"
            onClick={handleOpenMessages}
            aria-label="Tin nhắn & Hỗ trợ bãi biển"
            className={`relative w-12 h-12 rounded-full flex items-center justify-center border shadow-md transition-all duration-150 cursor-pointer active:scale-95 ${
              isMessagesOpen
                ? 'bg-slate-900 text-white border-slate-900 shadow-slate-900/20'
                : 'bg-white text-slate-700 border-slate-200/90 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            <MessageSquare className="w-5 h-5 transition-transform duration-150 group-hover/chat:scale-105" />

            {/* Badge số tin nhắn chưa đọc */}
            {unreadMessagesCount > 0 && !isMessagesOpen && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white font-bold text-[10px] flex items-center justify-center ring-2 ring-white tabular-nums">
                {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
              </span>
            )}
          </button>
        </div>
        )}

        {/* Nút 2 (Phía dưới): Trợ lý AI DANASEA theo thiết kế mascot và hộp thoại truyện tranh */}
        <div className="relative group/ai flex items-end">
          {/* Lời thoại phong cách truyện tranh */}
          {!isAiOpen && !isBubbleDismissed && (
            <div
              onClick={handleOpenAiAssistant}
              style={{ animationDelay: '350ms', animationFillMode: 'both' }}
              className="absolute right-full mr-4 bottom-2 bg-white text-slate-900 border-2 border-slate-900 rounded-2xl shadow-md px-3.5 py-2.5 w-max max-w-[215px] sm:max-w-[250px] cursor-pointer transition-transform duration-150 hover:-translate-y-0.5 animate-in fade-in slide-in-from-right-2 duration-300"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleOpenAiAssistant();
                }
              }}
              aria-label={isEn ? 'Open DANASEA AI Assistant' : 'Mở Trợ lý AI DANASEA'}
            >
              {/* Nút tắt lời thoại */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsBubbleDismissed(true);
                }}
                aria-label={isEn ? 'Close message' : 'Đóng lời thoại'}
                className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>

              <p className="pr-4 font-bold text-[13px] text-slate-900 leading-snug tracking-tight">
                {isEn ? 'Book sea tours fast with AI!' : 'Đặt lịch tour biển nhanh cùng AI!'}
              </p>

              {/* Đuôi lời thoại vẽ nét mực kiểu truyện tranh */}
              <svg
                width="16"
                height="18"
                viewBox="0 0 16 18"
                fill="none"
                aria-hidden="true"
                className="absolute -right-[14px] bottom-2.5 pointer-events-none"
              >
                <path
                  d="M0 2 L14 9 L0 15 Z"
                  fill="#ffffff"
                />
                <path
                  d="M1 2 L14 9 L1 15"
                  stroke="#0f172a"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}

          {/* Mascot AI Button với hiệu ứng trồi lên lúc vào web + xung nhịp tỏa sóng */}
          <button
            type="button"
            onClick={handleOpenAiAssistant}
            aria-label={isEn ? 'DANASEA AI Assistant' : 'Trợ lý AI DANASEA'}
            className="relative flex items-center justify-center transition-transform duration-150 cursor-pointer active:scale-95 group-hover/ai:scale-105 focus:outline-hidden animate-[dolphinPopIn_500ms_cubic-bezier(0.22,1,0.36,1)_both] motion-reduce:animate-none"
          >
            {!isAiOpen && (
              <>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-1 rounded-full border-[1.5px] border-sky-500/80 animate-[aiWaveRing_2.2s_ease-out_500ms_infinite] motion-reduce:animate-none"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-1 rounded-full border-[1.5px] border-cyan-500/70 animate-[aiWaveRing_2.2s_ease-out_1.6s_infinite] motion-reduce:animate-none"
                />
              </>
            )}
            {/* Mascot Avatar SVG */}
            <DanaseaAiMascot
              size={58}
              className="relative z-10 drop-shadow-lg animate-[floatSlow_3.2s_ease-in-out_550ms_infinite] motion-reduce:animate-none"
            />
          </button>
        </div>
      </aside>
    </>
  );
};

export default FloatingCustomerDeck;
