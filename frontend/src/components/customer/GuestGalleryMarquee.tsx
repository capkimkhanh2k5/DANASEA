import React, { useState, useEffect } from 'react';
import { useLanguageStore } from '../../store/useLanguageStore';
import { apiClient } from '../../services/apiClient';

interface GuestCard {
  customerAvatar?: string;
  guestName: string;
  guestLocation: string;
  activity: string;
  activityEn: string;
  quote: string;
  quoteEn: string;
  rating: number;
  isReal?: boolean;
}

const AVATAR_PALETTES = [
  { bg: 'bg-sky-100', text: 'text-sky-800', border: 'border-sky-200' },
  { bg: 'bg-emerald-100', text: 'text-emerald-800', border: 'border-emerald-200' },
  { bg: 'bg-blue-100', text: 'text-blue-800', border: 'border-blue-200' },
  { bg: 'bg-teal-100', text: 'text-teal-800', border: 'border-teal-200' },
  { bg: 'bg-amber-100', text: 'text-amber-800', border: 'border-amber-200' },
  { bg: 'bg-slate-100', text: 'text-slate-800', border: 'border-slate-200' },
];

const getAvatarPalette = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % AVATAR_PALETTES.length;
  return AVATAR_PALETTES[index];
};

const getInitials = (name: string): string => {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const GuestAvatar: React.FC<{ avatarUrl?: string; name: string }> = ({ avatarUrl, name }) => {
  const [hasError, setHasError] = useState(false);
  const palette = getAvatarPalette(name);

  if (avatarUrl && !hasError) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
        onError={() => setHasError(true)}
      />
    );
  }

  return (
    <div
      className={`w-11 h-11 rounded-full ${palette.bg} ${palette.text} ${palette.border} font-bold text-sm flex items-center justify-center border shrink-0 select-none`}
    >
      {getInitials(name)}
    </div>
  );
};

export const GuestGalleryMarquee: React.FC = () => {
  const { language } = useLanguageStore();
  const [row1, setRow1] = useState<GuestCard[]>([]);
  const [row2, setRow2] = useState<GuestCard[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    async function loadRealShowcase() {
      try {
        setIsLoading(true);
        const res = await apiClient.get('/services', { params: { size: 12 } });
        const services = res.data?.data?.content || res.data?.content || [];
        if (!Array.isArray(services) || services.length === 0) return;

        const cards: GuestCard[] = [];

        // 1. Gather real reviews from real services (CHỈ LẤY ĐÁNH GIÁ 4-5 SAO)
        for (const s of services) {
          try {
            const revRes = await apiClient.get(`/services/${s.id}/reviews`, { params: { size: 10 } });
            const reviews = revRes.data?.data?.content || revRes.data?.content || [];
            if (Array.isArray(reviews)) {
              for (const r of reviews) {
                const rating = r.rating || 5;
                // Bắt buộc chỉ nhận đánh giá chất lượng cao 4 sao hoặc 5 sao
                if (r.isVisible !== false && r.comment && r.comment.trim() && rating >= 4) {
                  cards.push({
                    customerAvatar: r.customerAvatar?.trim() || undefined,
                    guestName: r.customerName || (language === 'en' ? 'Verified Guest' : 'Du khách DANASEA'),
                    guestLocation: language === 'en' ? 'Verified Experience' : 'Đã trải nghiệm',
                    activity: s.name,
                    activityEn: s.nameEn || s.name,
                    quote: r.comment,
                    quoteEn: r.comment,
                    rating,
                    isReal: true,
                  });
                }
              }
            }
          } catch {
            // Ignore individual service review error
          }
        }

        // Lọc trùng triệt để: loại bỏ các đánh giá trùng lặp nội dung hoặc trùng tên
        const seenQuotes = new Set<string>();
        const uniqueCards: GuestCard[] = [];
        for (const card of cards) {
          const key = card.quote.trim().toLowerCase();
          if (!seenQuotes.has(key)) {
            seenQuotes.add(key);
            uniqueCards.push(card);
          }
        }

        if (isMounted && uniqueCards.length > 0) {
          const newRow1: GuestCard[] = [];
          const newRow2: GuestCard[] = [];

          uniqueCards.forEach((card, idx) => {
            if (idx % 2 === 0) newRow1.push(card);
            else newRow2.push(card);
          });

          // Duplicate cards if needed for seamless infinite marquee loop
          const minCardsPerRow = 6;
          while (newRow1.length > 0 && newRow1.length < minCardsPerRow) {
            newRow1.push(...newRow1);
          }
          while (newRow2.length > 0 && newRow2.length < minCardsPerRow) {
            newRow2.push(...newRow2);
          }

          setRow1(newRow1);
          setRow2(newRow2);
        }
      } catch (err) {
        console.warn('[GuestGalleryMarquee] Lỗi tải dữ liệu thật:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadRealShowcase();
    return () => {
      isMounted = false;
    };
  }, [language]);

  if (isLoading && row1.length === 0) {
    return null;
  }

  if (row1.length === 0 && row2.length === 0) {
    return null;
  }

  return (
    <div className="py-8 sm:py-12 overflow-hidden bg-transparent">
      <style>{`
        @keyframes marquee-scroll-left {
          0% { transform: translate3d(0, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes marquee-scroll-right {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0, 0, 0); }
        }
        .danasea-track-left {
          display: flex;
          width: max-content;
          will-change: transform;
          animation: marquee-scroll-left 50s linear infinite;
        }
        .danasea-track-right {
          display: flex;
          width: max-content;
          will-change: transform;
          animation: marquee-scroll-right 50s linear infinite;
        }
        .danasea-track-left:hover,
        .danasea-track-right:hover {
          animation-play-state: paused;
        }
      `}</style>

      {/* Row 1: Left */}
      <div className="flex overflow-hidden mb-4 sm:mb-6">
        <div className="danasea-track-left flex gap-4 sm:gap-6 pl-4">
          {[...row1, ...row1].map((card, idx) => (
            <div
              key={`r1-${idx}`}
              className="w-72 sm:w-80 shrink-0 bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs hover:border-slate-300 transition-colors duration-200"
            >
              <div className="flex items-center gap-3 mb-3">
                <GuestAvatar avatarUrl={card.customerAvatar} name={card.guestName} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{card.guestName}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {language === 'en' ? (card.activityEn || card.guestLocation) : (card.activity || card.guestLocation)}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 text-amber-500 font-bold text-xs">
                  <span className="material-symbols-outlined text-[16px]" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                  <span>{card.rating}</span>
                </div>
              </div>
              <p className="text-xs text-slate-600 line-clamp-2 italic leading-relaxed">
                “{language === 'en' ? card.quoteEn : card.quote}”
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Row 2: Right */}
      <div className="flex overflow-hidden">
        <div className="danasea-track-right flex gap-4 sm:gap-6 pl-4">
          {[...row2, ...row2].map((card, idx) => (
            <div
              key={`r2-${idx}`}
              className="w-72 sm:w-80 shrink-0 bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs hover:border-slate-300 transition-colors duration-200"
            >
              <div className="flex items-center gap-3 mb-3">
                <GuestAvatar avatarUrl={card.customerAvatar} name={card.guestName} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{card.guestName}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {language === 'en' ? (card.activityEn || card.guestLocation) : (card.activity || card.guestLocation)}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 text-amber-500 font-bold text-xs">
                  <span className="material-symbols-outlined text-[16px]" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                  <span>{card.rating}</span>
                </div>
              </div>
              <p className="text-xs text-slate-600 line-clamp-2 italic leading-relaxed">
                “{language === 'en' ? card.quoteEn : card.quote}”
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default GuestGalleryMarquee;
