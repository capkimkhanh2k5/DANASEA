import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, ShoppingBag, ExternalLink } from 'lucide-react';
import type { CustomerPinnedContext } from './CustomerContextPinButton';
import { resolveAttachmentDetailUrl, type ParsedAttachment } from '../../utils/messageAttachment';
import { formatDisplayCode } from '../../utils/displayCode';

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
  const rawCode = attachment.code
    ? attachment.code.startsWith('#')
      ? attachment.code
      : `#${attachment.code}`
    : attachment.id
    ? `#${formatDisplayCode(attachment.id, isOrder ? 'ORD' : 'SRV')}`
    : '';
  const displayCode = rawCode;
  const detailUrl = resolveAttachmentDetailUrl(attachment);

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
                ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                : 'bg-slate-100 text-slate-800 border-slate-200/80'
            }`}
          >
            {isOrder ? (
              <ShoppingBag className="w-6 h-6 text-white" strokeWidth={1.75} />
            ) : (
              <Compass className="w-6 h-6 text-slate-800" strokeWidth={1.75} />
            )}
          </div>
        )}

        <div className="flex-1 min-w-0">
          {/* Eyebrow badge */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border tabular-nums ${
                isOrder
                  ? 'bg-slate-100 text-slate-900 border-slate-200/90'
                  : 'bg-slate-100 text-slate-800 border-slate-200/90'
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
            className="text-[11px] font-semibold text-slate-900 hover:text-sky-700 inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <span>{isEn ? 'View detail' : 'Xem chi tiết'}</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </Link>
        </div>
      )}
    </div>
  );
};
