import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import {
  getCloudinaryVideoPosterUrl,
  getOptimizedPreviewVideoUrl,
  shouldAllowAutoplayVideo,
} from '../../utils/videoOptimizer';
import { activeVideoManager } from '../../utils/activeVideoManager';
import {
  FALLBACK_CARD_IMAGE,
  getCloudinarySrcSet,
  type CloudinaryTransformOptions,
} from '../../utils/imageOptimizer';

export interface SmartPreviewVideoProps {
  videoUrl?: string | null;
  fallbackVideoUrl?: string | null;
  posterUrl?: string | null;
  fallbackPosterUrl?: string | null;
  posterSizes?: string;
  posterCropOptions?: Omit<CloudinaryTransformOptions, 'width' | 'height'>;
  alt: string;
  mode?: 'viewport' | 'hover-or-tap';
  isActive?: boolean;
  preloadRootMargin?: string;
  playThreshold?: number;
  posterFetchPriority?: 'high' | 'low' | 'auto';
  posterLoading?: 'eager' | 'lazy';
  className?: string;
  mediaClassName?: string;
  showPreviewBadge?: boolean;
  manualPlayLabel?: string;
}

export const SmartPreviewVideo: React.FC<SmartPreviewVideoProps> = ({
  videoUrl,
  fallbackVideoUrl,
  posterUrl,
  fallbackPosterUrl,
  posterSizes = '(max-width: 768px) 100vw, 50vw',
  posterCropOptions,
  alt,
  mode = 'viewport',
  isActive = true,
  preloadRootMargin = '600px 0px',
  playThreshold = 0.25,
  posterFetchPriority = 'auto',
  posterLoading,
  className = '',
  mediaClassName = 'w-full h-full object-cover',
  showPreviewBadge = false,
  manualPlayLabel = 'Phát video xem trước',
}) => {
  const playerId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [allowAutoplay, setAllowAutoplay] = useState<boolean>(() => shouldAllowAutoplayVideo());
  const [shouldAttachSource, setShouldAttachSource] = useState<boolean>(false);
  const [isInView, setIsInView] = useState<boolean>(false);
  const [isHoverActive, setIsHoverActive] = useState<boolean>(false);
  const [userRequestedPlay, setUserRequestedPlay] = useState<boolean>(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [useFallbackVideo, setUseFallbackVideo] = useState<boolean>(false);
  const [hasVideoError, setHasVideoError] = useState<boolean>(false);
  const [posterAttemptIndex, setPosterAttemptIndex] = useState<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mqWidth = window.matchMedia('(max-width: 767px)');
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const syncViewport = () => setIsMobileViewport(mqWidth.matches);
    const syncAutoplay = () => setAllowAutoplay(shouldAllowAutoplayVideo());

    syncViewport();
    syncAutoplay();

    mqWidth.addEventListener('change', syncViewport);
    mqMotion.addEventListener('change', syncAutoplay);
    return () => {
      mqWidth.removeEventListener('change', syncViewport);
      mqMotion.removeEventListener('change', syncAutoplay);
    };
  }, []);

  const variant = isMobileViewport ? 'mobile' : 'desktop';

  const primarySrc = useMemo(
    () => getOptimizedPreviewVideoUrl(videoUrl, variant),
    [videoUrl, variant]
  );
  const backupSrc = useMemo(
    () => (fallbackVideoUrl ? getOptimizedPreviewVideoUrl(fallbackVideoUrl, variant) : ''),
    [fallbackVideoUrl, variant]
  );

  const activeVideoSrc = useMemo(() => {
    if (hasVideoError) return '';
    if (!useFallbackVideo && primarySrc) return primarySrc;
    if (backupSrc && backupSrc !== primarySrc) return backupSrc;
    return useFallbackVideo ? '' : primarySrc;
  }, [hasVideoError, useFallbackVideo, primarySrc, backupSrc]);

  const posterCandidates = useMemo(() => {
    const derivedCloudinaryPoster = getCloudinaryVideoPosterUrl(videoUrl, {
      width: isMobileViewport ? 600 : 900,
      quality: 'auto:good',
    });
    const raw = [
      posterUrl?.trim() || '',
      derivedCloudinaryPoster || '',
      fallbackPosterUrl?.trim() || '',
      FALLBACK_CARD_IMAGE,
    ].filter(Boolean);
    return Array.from(new Set(raw));
  }, [posterUrl, videoUrl, isMobileViewport, fallbackPosterUrl]);

  const resolvedPoster =
    posterCandidates[Math.min(posterAttemptIndex, posterCandidates.length - 1)] || FALLBACK_CARD_IMAGE;

  const posterSrcSet = useMemo(() => {
    if (!resolvedPoster || resolvedPoster.includes('/video/upload/')) {
      return undefined;
    }
    return getCloudinarySrcSet(resolvedPoster, [480, 768, 1200], {
      crop: 'limit',
      quality: 'auto:good',
      ...posterCropOptions,
    });
  }, [resolvedPoster, posterCropOptions]);

  useEffect(() => {
    setUseFallbackVideo(false);
    setHasVideoError(false);
    setIsVideoPlaying(false);
  }, [videoUrl, fallbackVideoUrl]);

  useEffect(() => {
    setPosterAttemptIndex(0);
  }, [posterUrl, fallbackPosterUrl, videoUrl]);

  // Viewport observers for buffering ahead and playing only while visible
  useEffect(() => {
    if (mode !== 'viewport') return;
    const container = containerRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') {
      setShouldAttachSource(true);
      setIsInView(true);
      return;
    }

    const preloadObserver = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldAttachSource(true);
          preloadObserver.disconnect();
        }
      },
      { rootMargin: preloadRootMargin }
    );

    const playObserver = new IntersectionObserver(
      ([entry]) => {
        setIsInView(entry.isIntersecting);
      },
      { threshold: playThreshold }
    );

    preloadObserver.observe(container);
    playObserver.observe(container);

    return () => {
      preloadObserver.disconnect();
      playObserver.disconnect();
    };
  }, [mode, preloadRootMargin, playThreshold]);

  // Register hover-or-tap preview players with global singleton (leave viewport players independent)
  useEffect(() => {
    if (mode !== 'hover-or-tap') {
      return () => {
        if (hoverTimerRef.current !== null) {
          window.clearTimeout(hoverTimerRef.current);
        }
      };
    }

    activeVideoManager.register(playerId, {
      pause: () => {
        const el = videoRef.current;
        if (el && !el.paused) {
          el.pause();
        }
        setIsHoverActive(false);
        setUserRequestedPlay(false);
        setIsVideoPlaying(false);
      },
    });
    return () => {
      activeVideoManager.unregister(playerId);
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, [playerId, mode]);

  const shouldLoadElement =
    Boolean(activeVideoSrc) &&
    isActive &&
    (mode === 'viewport'
      ? shouldAttachSource && (allowAutoplay || userRequestedPlay)
      : isHoverActive || userRequestedPlay);

  const shouldPlay =
    Boolean(activeVideoSrc) &&
    isActive &&
    (mode === 'viewport'
      ? isInView && (allowAutoplay || userRequestedPlay)
      : isHoverActive || userRequestedPlay);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !shouldLoadElement) return;

    if (shouldPlay) {
      if (mode === 'hover-or-tap') {
        activeVideoManager.requestPlay(playerId);
      }
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          setAutoplayBlocked(true);
          setIsVideoPlaying(false);
        });
      }
    } else {
      if (!el.paused) {
        el.pause();
      }
      if (mode === 'hover-or-tap') {
        activeVideoManager.notifyPaused(playerId);
        setIsVideoPlaying(false);
      }
    }
  }, [shouldPlay, shouldLoadElement, activeVideoSrc, mode, playerId]);

  // Pause viewport videos when document tab goes hidden
  useEffect(() => {
    if (mode !== 'viewport' || typeof document === 'undefined') return;
    const handleVisibility = () => {
      const el = videoRef.current;
      if (!el) return;
      if (document.visibilityState === 'hidden') {
        el.pause();
      } else if (shouldPlay) {
        el.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [mode, shouldPlay]);

  const handleMouseEnter = () => {
    if (mode !== 'hover-or-tap' || !activeVideoSrc || !allowAutoplay) return;
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setIsHoverActive(true);
    }, 200);
  };

  const handleMouseLeave = () => {
    if (mode !== 'hover-or-tap') return;
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setIsHoverActive(false);
    setUserRequestedPlay(false);
    setIsVideoPlaying(false);
  };

  const handleManualPlayClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setAutoplayBlocked(false);
    if (mode === 'hover-or-tap' && userRequestedPlay) {
      setUserRequestedPlay(false);
      setIsVideoPlaying(false);
      activeVideoManager.notifyPaused(playerId);
      return;
    }
    setShouldAttachSource(true);
    setUserRequestedPlay(true);
    if (mode === 'hover-or-tap') {
      activeVideoManager.requestPlay(playerId);
    }
  };

  const handleVideoError = () => {
    if (!useFallbackVideo && backupSrc && backupSrc !== activeVideoSrc) {
      setUseFallbackVideo(true);
      setIsVideoPlaying(false);
      return;
    }
    setHasVideoError(true);
    setIsVideoPlaying(false);
  };

  const effectiveLoading =
    posterLoading ?? (posterFetchPriority === 'high' ? 'eager' : 'lazy');

  const needsManualButton =
    Boolean(activeVideoSrc) &&
    ((mode === 'viewport' && (!allowAutoplay || autoplayBlocked) && !isVideoPlaying) ||
      (mode === 'hover-or-tap' && showPreviewBadge));

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`relative overflow-hidden bg-slate-900 ${className}`}
    >
      <img
        src={resolvedPoster}
        srcSet={posterSrcSet}
        sizes={posterSrcSet ? posterSizes : undefined}
        alt={alt}
        loading={effectiveLoading}
        fetchPriority={posterFetchPriority}
        decoding="async"
        onError={() => {
          setPosterAttemptIndex((prev) => (prev + 1 < posterCandidates.length ? prev + 1 : prev));
        }}
        className={`absolute inset-0 ${mediaClassName}`}
      />

      {shouldLoadElement && activeVideoSrc && (
        <video
          ref={videoRef}
          src={activeVideoSrc}
          preload={shouldPlay ? 'auto' : 'metadata'}
          loop
          muted
          playsInline
          disablePictureInPicture
          onPlaying={() => {
            setAutoplayBlocked(false);
            setIsVideoPlaying(true);
          }}
          onCanPlay={() => {
            const el = videoRef.current;
            if (el && !el.paused) {
              setIsVideoPlaying(true);
            }
          }}
          onError={handleVideoError}
          aria-label={alt}
          className={`relative z-10 transition-opacity duration-500 ease-out pointer-events-none ${mediaClassName} ${
            isVideoPlaying ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {needsManualButton && (
        <button
          type="button"
          onClick={handleManualPlayClick}
          aria-label={manualPlayLabel}
          className="absolute bottom-2.5 left-2.5 z-30 w-9 h-9 rounded-xl bg-slate-950/75 hover:bg-slate-950/90 border border-white/30 text-white flex items-center justify-center transition-colors cursor-pointer backdrop-blur-xs"
        >
          <Play className={`w-4 h-4 fill-white ${isVideoPlaying ? 'opacity-60' : 'opacity-100'}`} />
        </button>
      )}
    </div>
  );
};

export default SmartPreviewVideo;
