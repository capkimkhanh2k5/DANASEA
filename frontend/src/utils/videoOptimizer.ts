/**
 * Video Optimization & Adaptive Delivery Utilities for DANASEA
 * Generates bandwidth-aware Cloudinary video transformations, frame-0 poster URLs,
 * and evaluates browser Data Saver / Reduced Motion preferences.
 */

export interface CloudinaryVideoTransformOptions {
  width?: number;
  height?: number;
  aspectRatio?: string;
  crop?: 'limit' | 'fill' | 'scale' | 'fit';
  quality?: 'auto' | 'auto:best' | 'auto:good' | 'auto:eco';
  format?: 'auto:video' | 'mp4' | 'webm';
  videoCodec?: 'auto' | 'h264' | 'vp9' | 'av1';
  fps?: number;
  muted?: boolean;
}

export interface VideoPosterOptions {
  width?: number;
  quality?: 'auto' | 'auto:good' | 'auto:eco' | '10';
  startOffset?: number;
  blur?: number;
}

interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

const VIDEO_EXT_REGEX = /\.(?:mp4|webm|m4v|mov|m3u8)(?:$|[?#])/i;

/**
 * Returns true if the provided URL points to a video asset (by extension or Cloudinary path).
 */
export function isVideoMediaUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') {
    return false;
  }
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    return false;
  }
  if (cleanUrl.includes('/video/upload/') || cleanUrl.includes('/video/authenticated/')) {
    return true;
  }
  return VIDEO_EXT_REGEX.test(cleanUrl);
}

/**
 * Checks whether a URL is an un-signed Cloudinary `/upload/` URL that accepts dynamic transformations.
 */
function splitCloudinaryUploadUrl(url: string, resourceMarker: '/image/upload/' | '/video/upload/' | '/upload/'): {
  prefix: string;
  remainingPath: string;
} | null {
  const idx = url.indexOf(resourceMarker);
  if (idx === -1 || !url.includes('res.cloudinary.com')) {
    return null;
  }

  const uploadToken = '/upload/';
  const uploadIndex = url.indexOf(uploadToken);
  if (uploadIndex === -1) {
    return null;
  }

  const prefix = url.substring(0, uploadIndex + uploadToken.length);
  const rest = url.substring(uploadIndex + uploadToken.length);

  // Strip any existing transformation segments before the version token or public ID
  const match = rest.match(/^(?:(?:[a-z]{1,3}_[a-zA-Z0-9_.:-]+,?)+\/)*(.*)$/);
  const remainingPath = match && match[1] ? match[1] : rest;

  return { prefix, remainingPath };
}

/**
 * Injects Cloudinary dynamic video optimizations (`f_auto:video`, `vc_auto`, `q_auto`, `ac_none`).
 * Non-Cloudinary or local URLs are preserved safely as-is.
 */
export function optimizeCloudinaryVideoUrl(
  url?: string | null,
  options: CloudinaryVideoTransformOptions = {}
): string {
  if (!url || typeof url !== 'string') {
    return '';
  }

  const cleanUrl = url.trim();
  if (!cleanUrl) {
    return '';
  }

  const parsed = splitCloudinaryUploadUrl(cleanUrl, '/video/upload/');
  if (!parsed) {
    return cleanUrl;
  }

  const transforms: string[] = [
    `f_${options.format || 'auto:video'}`,
    `vc_${options.videoCodec || 'auto'}`,
    `q_${options.quality || 'auto:good'}`,
  ];

  if (options.muted !== false) {
    transforms.push('ac_none');
  }
  if (options.aspectRatio) {
    transforms.push(`ar_${options.aspectRatio}`);
  }
  transforms.push(`c_${options.crop || 'limit'}`);
  if (options.width) {
    transforms.push(`w_${options.width}`);
  }
  if (options.height) {
    transforms.push(`h_${options.height}`);
  }
  if (options.fps) {
    transforms.push(`fps_${options.fps}`);
  }

  return `${parsed.prefix}${transforms.join(',')}/${parsed.remainingPath}`;
}

/**
 * Preset for responsive streaming preview video (720p desktop / 480p mobile, muted).
 */
export function getOptimizedPreviewVideoUrl(
  url?: string | null,
  variant: 'desktop' | 'mobile' = 'desktop'
): string {
  if (!url || !url.trim()) {
    return '';
  }
  if (variant === 'mobile') {
    return optimizeCloudinaryVideoUrl(url, {
      width: 480,
      crop: 'limit',
      quality: 'auto:eco',
      fps: 24,
      muted: true,
    });
  }
  return optimizeCloudinaryVideoUrl(url, {
    width: 720,
    crop: 'limit',
    quality: 'auto:good',
    fps: 30,
    muted: true,
  });
}

/**
 * Derives a frame-0 JPEG/WebP/AVIF poster URL directly from a Cloudinary video URL.
 * Returns null when the input is not a Cloudinary `/video/upload/` URL.
 */
export function getCloudinaryVideoPosterUrl(
  url?: string | null,
  options: VideoPosterOptions = {}
): string | null {
  if (!url || typeof url !== 'string') {
    return null;
  }
  const cleanUrl = url.trim();
  const parsed = splitCloudinaryUploadUrl(cleanUrl, '/video/upload/');
  if (!parsed) {
    return null;
  }

  const transforms: string[] = [
    `so_${options.startOffset ?? 0}`,
    'f_auto',
    `q_${options.quality || 'auto:good'}`,
    'c_limit',
    `w_${options.width || 800}`,
  ];

  if (options.blur) {
    transforms.push(`e_blur:${options.blur}`);
  }

  // Strip query string and replace video extension with .jpg so Cloudinary delivers a still image
  const noQuery = parsed.remainingPath.split(/[?#]/)[0];
  const imagePath = /\.[a-z0-9]+$/i.test(noQuery)
    ? noQuery.replace(/\.[a-z0-9]+$/i, '.jpg')
    : `${noQuery}.jpg`;

  return `${parsed.prefix}${transforms.join(',')}/${imagePath}`;
}

/**
 * Respects user accessibility (`prefers-reduced-motion`) and Data Saver / ultra-slow cellular networks.
 */
export function shouldAllowAutoplayVideo(env?: {
  prefersReducedMotion?: boolean;
  connection?: NetworkConnectionLike | null;
}): boolean {
  const prefersReducedMotion =
    env?.prefersReducedMotion ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  if (prefersReducedMotion) {
    return false;
  }

  const navConnection =
    env?.connection !== undefined
      ? env.connection
      : typeof navigator !== 'undefined'
      ? ((navigator as Navigator & { connection?: NetworkConnectionLike }).connection ?? null)
      : null;

  if (navConnection?.saveData) {
    return false;
  }

  const effectiveType = navConnection?.effectiveType?.toLowerCase();
  if (effectiveType === 'slow-2g' || effectiveType === '2g') {
    return false;
  }

  return true;
}
