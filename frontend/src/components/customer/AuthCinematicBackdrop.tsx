import React, { useEffect, useRef, useState } from 'react';

export interface ImageScene {
  id: string;
  url: string;
  label: string;
}

const AUTH_SCENES: ImageScene[] = [
  {
    id: 'hero',
    url: '/images/scenes/sean-oulashin-KMn4VEeEPR8-unsplash.webp',
    label: 'Bãi biển Mỹ Khê',
  },
  {
    id: 'bays',
    url: '/images/scenes/danny-rienecker-19Dam2dFVC8-unsplash.webp',
    label: 'Vịnh Bán Đảo Sơn Trà',
  },
  {
    id: 'sports',
    url: '/images/scenes/brandon-mcdonald-_oU62drqdho-unsplash.webp',
    label: 'Đại Dương & Thể Thao Biển',
  },
  {
    id: 'sunset',
    url: '/images/scenes/austin-neill-uHD0uyp79Dg-unsplash.webp',
    label: 'Hoàng Hôn Non Nước',
  },
];

interface AuthCinematicBackdropProps {
  autoRotateInterval?: number;
}

export const AuthCinematicBackdrop: React.FC<AuthCinematicBackdropProps> = ({
  autoRotateInterval = 5500,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [loadedSceneIndices, setLoadedSceneIndices] = useState<number[]>([0]);

  // Preload only the upcoming scene lazily shortly before transition so initial load fetches only 1 image
  useEffect(() => {
    const nextIndex = (currentIndex + 1) % AUTH_SCENES.length;
    const delayMs = Math.max(1200, autoRotateInterval - 1500);
    const preloadTimer = window.setTimeout(() => {
      setLoadedSceneIndices((prev) =>
        prev.includes(nextIndex) ? prev : [...prev, nextIndex]
      );
    }, delayMs);

    return () => window.clearTimeout(preloadTimer);
  }, [currentIndex, autoRotateInterval]);

  // 1. Auto-transition interval
  useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % AUTH_SCENES.length);
    }, autoRotateInterval);

    return () => window.clearInterval(timer);
  }, [autoRotateInterval]);

  // 2. Mouse Parallax Drift
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let tx = 0, ty = 0, cx = 0, cy = 0;
    let isRunning = false;
    let rafId: number;

    const tick = () => {
      cx += (tx - cx) * 0.04;
      cy += (ty - cy) * 0.04;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dx = -cx * w * 0.01;
      const dy = -cy * h * 0.01;
      const sc = 1.05;

      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sc})`;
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
    <>
      {/* Full-Page Background Container */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-slate-950 select-none">
        {/* Parallax Container */}
        <div
          ref={containerRef}
          className="absolute inset-0 w-full h-full transition-transform duration-300 ease-out"
          style={{ transformOrigin: '50% 50%' }}
        >
          {AUTH_SCENES.map((scene, idx) => {
            const isActive = idx === currentIndex;
            if (!isActive && !loadedSceneIndices.includes(idx)) {
              return null;
            }

            return (
              <img
                key={scene.id}
                src={scene.url}
                alt=""
                aria-hidden="true"
                loading={idx === 0 ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={idx === 0 ? 'high' : 'low'}
                className={`absolute inset-0 w-full h-full object-cover transition-all duration-1000 ease-in-out ${
                  isActive ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
                }`}
              />
            );
          })}
        </div>

        {/* Optical Contrast Scrim: Flat neutral scrim over photo */}
        <div className="absolute inset-0 bg-slate-950/75 pointer-events-none" />
      </div>
    </>
  );
};

export default AuthCinematicBackdrop;
