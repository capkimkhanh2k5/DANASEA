import React, { useState, useRef, useEffect } from 'react';
import {
  Paperclip,
  Send,
  X,
  Loader2,
  ChevronRight,
  Image as ImageIcon,
  FileText,
} from 'lucide-react';
import { useVendorCopilotStore, type VendorContextType } from '../../../store/useVendorCopilotStore';
import { disputeService } from '../../../services/disputeService';
import { toast } from '../../../store/useToastStore';
import { VendorContextPinModal } from './VendorContextPinModal';
import { CATEGORY_OPTIONS } from './vendorContextCategories';

interface ActionDeckProps {
  onSend?: (text: string) => void;
  placeholder?: string;
  disabled?: boolean;
  isCompact?: boolean;
}

export const VendorCopilotActionDeck: React.FC<ActionDeckProps> = ({
  onSend,
  placeholder,
  disabled = false,
}) => {
  const {
    isLoading,
    attachedContext,
    attachedMedia,
    setAttachedContext,
    clearAttachedContext,
    addAttachedMedia,
    removeAttachedMedia,
    sendMessage,
  } = useVendorCopilotStore();

  const [input, setInput] = useState('');
  const [showPinModal, setShowPinModal] = useState(false);
  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<VendorContextType>('ORDER');
  const textInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pinButtonRef = useRef<HTMLButtonElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isUploadingMedia) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Kích thước tệp tối đa là 5MB.');
      return;
    }
    setIsUploadingMedia(true);
    try {
      const uploaded = await disputeService.uploadEvidence(file);
      const isImage = file.type.startsWith('image/');
      addAttachedMedia({
        id: `media-${Date.now()}`,
        type: isImage ? 'image' : 'file',
        name: file.name,
        url: uploaded.fileUrl,
        size: file.size,
        previewUrl: isImage ? uploaded.fileUrl : undefined,
      });
    } catch {
      toast.error('Không thể tải tệp đính kèm. Vui lòng thử lại.');
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // Close category dropdown on outside click
  useEffect(() => {
    if (!isCategoryMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        pinButtonRef.current &&
        !pinButtonRef.current.contains(target)
      ) {
        setIsCategoryMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isCategoryMenuOpen]);

  const handleSelectCategory = (catType: VendorContextType) => {
    setSelectedCategory(catType);
    setIsCategoryMenuOpen(false);
    setShowPinModal(true);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = input.trim();
    if (!clean) return;
    if (isLoading || disabled) return;

    setInput('');
    if (onSend) {
      onSend(clean);
    } else {
      sendMessage(clean);
    }
  };

  return (
    <div className="w-full relative flex flex-col gap-2">
      {/* Modal: Ghim đối tượng theo danh mục đã chọn */}
      <VendorContextPinModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        initialType={selectedCategory}
        onSelectContext={(ctx) => {
          setAttachedContext(ctx);
          textInputRef.current?.focus();
        }}
      />

      {/* Category Dropdown Menu */}
      {isCategoryMenuOpen && (
        <div
          ref={menuRef}
          className="absolute bottom-full mb-2 left-0 z-40 w-56 bg-white rounded-2xl border border-slate-200/90 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="p-1.5 max-h-80 overflow-y-auto space-y-0.5">
            {CATEGORY_OPTIONS.map((cat) => (
              <button
                key={cat.type}
                type="button"
                onClick={() => handleSelectCategory(cat.type)}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-slate-50 transition-colors cursor-pointer group"
              >
                <div className="w-7 h-7 rounded-lg bg-slate-100 group-hover:bg-sky-50 text-slate-600 group-hover:text-sky-700 flex items-center justify-center shrink-0 transition-colors">
                  {cat.icon}
                </div>
                <span className="text-xs font-semibold text-slate-900 group-hover:text-sky-800 transition-colors flex-1 truncate">
                  {cat.label}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-600 shrink-0 transition-colors" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Pinned Context & Attached Media Chips */}
      {(attachedContext || attachedMedia.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 px-1">
          {attachedContext && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200/80 text-sky-800 text-xs font-medium shadow-2xs">
              <Paperclip className="w-3 h-3 text-sky-600 shrink-0" />
              <span className="truncate max-w-[240px]">{attachedContext.label}</span>
              <button
                type="button"
                onClick={clearAttachedContext}
                className="text-sky-400 hover:text-sky-700 p-0.5 rounded transition-colors cursor-pointer ml-0.5"
                title="Gỡ ngữ cảnh"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          {attachedMedia.map((med) => (
            <div
              key={med.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-700 text-xs font-medium shadow-2xs"
            >
              {med.type === 'image' ? (
                <ImageIcon className="w-3 h-3 text-slate-500 shrink-0" />
              ) : (
                <FileText className="w-3 h-3 text-slate-500 shrink-0" />
              )}
              <span className="truncate max-w-[160px]">{med.name}</span>
              <button
                type="button"
                onClick={() => removeAttachedMedia(med.id)}
                className="text-slate-400 hover:text-rose-600 p-0.5 rounded transition-colors cursor-pointer ml-0.5"
                title="Gỡ tệp"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main Input Row */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 w-full">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={handleFileSelect}
        />

        {/* Kẹp ghim (Paperclip) - Mở menu chọn danh mục */}
        <button
          ref={pinButtonRef}
          type="button"
          onClick={() => setIsCategoryMenuOpen((prev) => !prev)}
          className={`p-2.5 rounded-xl border transition-colors cursor-pointer shrink-0 shadow-2xs ${
            isCategoryMenuOpen || attachedContext
              ? 'bg-sky-50 border-sky-300 text-sky-700'
              : 'bg-white border-slate-200/80 text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }`}
          title="Ghim ngữ cảnh (Chọn danh mục: Đơn hàng, dịch vụ, ca tour...)"
          aria-expanded={isCategoryMenuOpen}
        >
          <Paperclip className={`w-4 h-4 ${isCategoryMenuOpen || attachedContext ? 'text-sky-600' : 'text-slate-500'}`} />
        </button>

        {/* Upload ảnh / PDF đính kèm */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploadingMedia || isLoading || disabled}
          className="p-2.5 rounded-xl border border-slate-200/80 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 shadow-2xs disabled:opacity-40"
          title="Đính kèm ảnh hoặc tệp PDF (tối đa 5MB)"
          aria-label="Đính kèm ảnh hoặc tệp PDF"
        >
          {isUploadingMedia ? (
            <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
          ) : (
            <ImageIcon className="w-4 h-4" />
          )}
        </button>

        {/* Text Input */}
        <input
          ref={textInputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            placeholder ||
            (attachedContext
              ? `Hỏi Copilot về ${attachedContext.label}...`
              : 'Hỏi doanh thu, đơn hàng hôm nay, ca tour vắng...')
          }
          disabled={isLoading || disabled}
          className="flex-1 text-xs bg-slate-50 border border-slate-200/90 rounded-xl px-4 py-2.5 text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:border-sky-500 placeholder-slate-400 transition-all shadow-2xs"
        />

        {/* Send Button */}
        <button
          type="submit"
          disabled={!input.trim() || isLoading || disabled}
          className="p-2.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0 shadow-xs"
          title="Gửi câu hỏi"
        >
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Send className="w-4 h-4" />}
        </button>
      </form>
    </div>
  );
};
