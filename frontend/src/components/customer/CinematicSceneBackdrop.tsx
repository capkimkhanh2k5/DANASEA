import React, { useEffect, useRef } from 'react';

const HERO_SCENE = {
  id: 'hero',
  url: '/images/scenes/sean-oulashin-KMn4VEeEPR8-unsplash.webp',
};

export const CinematicSceneBackdrop: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Mouse Parallax (Stratum Drift)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let tx = 0, ty = 0, cx = 0, cy = 0;
    let isRunning = false;
    let rafId: number;

    const tick = () => {
      cx += (tx - cx) * 0.045;
      cy += (ty - cy) * 0.045;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dx = -cx * w * 0.012;
      const dy = -cy * h * 0.012;
      const cover = 2 * Math.max(Math.abs(dx) / w, Math.abs(dy) / h);
      const sc = 1.04 + cover + 0.01 * Math.max(0, cy);

      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
      }

      if (Math.abs(tx - cx) < 0.0004 && Math.abs(ty - cy) < 0.0004) {
        isRunning = false;
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!isRunning) {
        isRunning = true;
        rafId = requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      tx = (e.clientX / window.innerWidth) * 2 - 1;
      ty = (e.clientY / window.innerHeight) * 2 - 1;
      wake();
    };

    const handlePointerLeave = () => {
      tx = 0;
      ty = 0;
      wake();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-slate-950 select-none">
      <div
        ref={containerRef}
        className="absolute inset-0 w-full h-full"
        style={{ transformOrigin: '50% 50%' }}
      >
        <img
          src={HERO_SCENE.url}
          alt=""
          aria-hidden="true"
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover"
        />
      </div>

      {/* Optical Contrast Scrim: Soft ambient layer protecting text legibility over white foam & harsh sunlight */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-700"
        style={{
          background: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.45) 0%, rgba(0, 0, 0, 0.2) 50%, rgba(0, 0, 0, 0.65) 100%)', // taste-skill-ignore
        }}
      />
    </div>
  );
};

export default CinematicSceneBackdrop;
