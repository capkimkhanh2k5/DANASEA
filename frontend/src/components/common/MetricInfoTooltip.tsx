import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { METRIC_DEFINITIONS, type MetricDefinitionKey } from '../../utils/metricDefinitions';

interface MetricInfoTooltipProps {
  metricKey: MetricDefinitionKey;
  align?: 'left' | 'center' | 'right';
}

export const MetricInfoTooltip: React.FC<MetricInfoTooltipProps> = ({
  metricKey,
  align = 'right',
}) => {
  const def = METRIC_DEFINITIONS[metricKey];
  const tooltipId = useId();
  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [shiftX, setShiftX] = useState(0);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinned(false);
        setOpen(false);
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setPinned(false);
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setShiftX(0);
      return;
    }
    const popover = popoverRef.current;
    if (!popover || typeof window === 'undefined') return;
    popover.style.transform = align === 'center' ? 'translateX(-50%)' : 'translateX(0px)';
    const rect = popover.getBoundingClientRect();
    const vw = window.innerWidth;
    const margin = 12;
    let delta = 0;
    if (rect.right > vw - margin) {
      delta -= rect.right - (vw - margin);
    }
    if (rect.left + delta < margin) {
      delta += margin - (rect.left + delta);
    }
    setShiftX(Math.round(delta));
  }, [open, align]);

  const baseTranslate = align === 'center' ? '-50%' : '0px';
  const horizontalPosition: React.CSSProperties =
    align === 'left'
      ? { left: 0, transform: `translateX(${shiftX}px)` }
      : align === 'center'
        ? { left: '50%', transform: `translateX(calc(${baseTranslate} + ${shiftX}px))` }
        : { right: 0, transform: `translateX(${shiftX}px)` };

  return (
    <span
      ref={wrapperRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        verticalAlign: 'middle',
      }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) setOpen(false);
      }}
      onBlur={event => {
        if (!wrapperRef.current?.contains(event.relatedTarget as Node)) {
          setPinned(false);
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-label={`Giải thích ${def.label}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onFocus={() => setOpen(true)}
        onClick={event => {
          event.preventDefault();
          event.stopPropagation();
          setPinned(prev => {
            const next = !prev;
            setOpen(next);
            return next;
          });
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 20,
          height: 20,
          padding: 0,
          marginLeft: 2,
          border: 'none',
          borderRadius: 999,
          background: open ? '#E4F1F6' : 'transparent',
          color: open ? '#0B5D6F' : '#647D8B',
          cursor: 'pointer',
          transition: 'background 0.15s ease, color 0.15s ease',
        }}
      >
        <HelpCircle size={14} aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={popoverRef}
          id={tooltipId}
          role="tooltip"
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
          }}
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            zIndex: 60,
            width: 'min(276px, calc(100vw - 24px))',
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px solid #D3E2EA',
            backgroundColor: '#FFFFFF',
            boxShadow: '0 10px 26px rgba(15, 36, 48, 0.14)',
            textAlign: 'left',
            whiteSpace: 'normal',
            lineHeight: 1.45,
            ...horizontalPosition,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#0F2430', marginBottom: 4 }}>
            {def.label}
          </div>
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: '#0B5D6F',
              backgroundColor: '#EFF7FA',
              borderRadius: 6,
              padding: '4px 7px',
              marginBottom: 6,
            }}
          >
            {def.formula}
          </div>
          <div style={{ fontSize: 12, color: '#475F6C' }}>{def.description}</div>
          {def.example && (
            <div style={{ fontSize: 11, color: '#647D8B', marginTop: 4 }}>{def.example}</div>
          )}
        </div>
      )}
    </span>
  );
};
