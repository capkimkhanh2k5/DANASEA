import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, ShoppingBag, ExternalLink } from 'lucide-react';
import type { CustomerPinnedContext } from './CustomerContextPinButton';
import type { ParsedAttachment } from '../../utils/messageAttachment';

interface AttachedContextCardProps {
  attachment: CustomerPinnedContext | ParsedAttachment;
  language?: 'vi' | 'en';
}

export const AttachedContextCard: React.FC<AttachedContextCardProps> = ({
  attachment,
  language = 'vi',
}) => {
  const isEn = language === 'en';
  const isOrder = attachment.type === 'ORDER';
  const displayCode = attachment.code || (attachment.id ? `#${attachment.id}` : '');
  const rawId = (attachment.id || '').replace(/^#/, '');
  const detailUrl = !isOrder && rawId ? `/tour/${rawId}` : (isOrder ? '/customer/orders' : undefined);

  return (
    <div
      data-ui="attached-context-card"
      className="w-full max-w-[280px] sm:max-w-[320px] rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden text-left mb-1.5 transition-colors hover:border-slate-300"
    >
      <div className="p-2.5 flex items-start gap-2.5">
        {/* Thumbnail or Fallback Icon */}
        {attachment.imageUrl ? (
          <img
            src={attachment.imageUrl}
            alt={attachment.title || ('label' in attachment ? (attachment as CustomerPinnedContext).label : attachment.code || '')}
            className="w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-100 bg-slate-100"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ) : (
          <div
            className={`w-14 h-14 rounded-xl flex items-center justify-center shrink-0 border ${
              isOrder
                ? 'bg-amber-50 text-amber-700 border-amber-200/80'
                : 'bg-sky-50 text-sky-700 border-sky-200/80'
            }`}
          >
            {isOrder ? <ShoppingBag className="w-6 h-6" /> : <Compass className="w-6 h-6" />}
          </div>
        )}

        <div className="flex-1 min-w-0">
          {/* Eyebrow badge */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border tabular-nums ${
                isOrder
                  ? 'bg-amber-50 text-amber-800 border-amber-200/80'
                  : 'bg-sky-50 text-sky-800 border-sky-200/80'
              }`}
            >
              {isOrder ? (isEn ? 'Order' : 'Đơn hàng') : (isEn ? 'Activity' : 'Hoạt động')}
              {displayCode ? ` • ${displayCode}` : ''}
            </span>
          </div>

          {/* Title */}
          <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2 mt-1">
            {attachment.title || ('label' in attachment ? attachment.label : '')}
          </h4>

          {/* Subtitle / Price */}
          {attachment.price ? (
            <p className="text-[11px] font-bold text-[#991b1b] tabular-nums mt-0.5">
              {attachment.price.toLocaleString('vi-VN')} ₫
            </p>
          ) : attachment.subtitle ? (
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              {attachment.subtitle}
            </p>
          ) : null}
        </div>
      </div>

      {detailUrl && (
        <div className="px-2.5 py-1.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between">
          <span className="text-[10px] text-slate-400 font-medium">
            {isEn ? 'DANASEA Marine' : 'DANASEA Trải nghiệm'}
          </span>
          <Link
            to={detailUrl}
            className="text-[11px] font-semibold text-sky-700 hover:text-sky-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{isEn ? 'View detail' : 'Xem chi tiết'}</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      )}
    </div>
  );
};
