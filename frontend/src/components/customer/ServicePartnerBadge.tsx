import { useEffect, useId, useRef, useState } from 'react';
import { BadgeCheck, Crown } from 'lucide-react';
import { getBadgeTierLabel, normalizeBadgeTier } from '../../utils/badgeTier';

interface ServicePartnerBadgeProps {
  tier?: string | null;
  isEn: boolean;
}

export function ServicePartnerBadge({ tier, isEn }: ServicePartnerBadgeProps) {
  const badgeTier = normalizeBadgeTier(tier);
  const tooltipId = useId();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [visibility, setVisibility] = useState<'hidden' | 'preview' | 'pinned'>('hidden');
  const open = visibility !== 'hidden' && badgeTier !== 'NONE';

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePress = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapperRef.current?.contains(event.target)) {
        setVisibility('hidden');
      }
    };

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setVisibility('hidden');
    };

    document.addEventListener('pointerdown', closeOnOutsidePress, true);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress, true);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  if (badgeTier === 'NONE') return null;

  const topRated = badgeTier === 'TOP_RATED';
  const label = isEn ? (topRated ? 'Top Partner' : 'Verified') : getBadgeTierLabel(badgeTier);
  const showPreview = () => {
    setVisibility((current) => current === 'hidden' ? 'preview' : current);
  };

  return (
    <span
      ref={wrapperRef}
      className="relative inline-flex shrink-0 items-center"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') showPreview();
      }}
      onPointerLeave={() => {
        if (!buttonRef.current?.matches(':focus-visible')) {
          setVisibility((current) => current === 'preview' ? 'hidden' : current);
        }
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-describedby={open ? tooltipId : undefined}
        className="relative inline-flex cursor-help items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 after:absolute after:-inset-x-[3px] after:-inset-y-2"
        onFocus={showPreview}
        onBlur={() => setVisibility('hidden')}
        onClick={() => setVisibility((current) => current === 'pinned' ? 'hidden' : 'pinned')}
      >
        {topRated
          ? <Crown size={20} strokeWidth={2} className="text-amber-600" aria-hidden="true" />
          : <BadgeCheck color="#0284C7" size={18} strokeWidth={2} />}
      </button>
      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className="absolute left-0 top-full z-20 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-sm"
        >
          {label}
        </span>
      )}
    </span>
  );
}
