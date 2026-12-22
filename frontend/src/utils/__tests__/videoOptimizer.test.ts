import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isVideoMediaUrl,
  optimizeCloudinaryVideoUrl,
  getOptimizedPreviewVideoUrl,
  getCloudinaryVideoPosterUrl,
  shouldAllowAutoplayVideo,
} from '../videoOptimizer.ts';

test('isVideoMediaUrl identifies video extensions and Cloudinary video paths', () => {
  assert.equal(isVideoMediaUrl('/videos/danasea_ocean_10s_720p.mp4'), true);
  assert.equal(isVideoMediaUrl('https://cdn.example.com/clip.webm?v=2'), true);
  assert.equal(isVideoMediaUrl('https://res.cloudinary.com/xmxguqpi/video/upload/v1/danasea/clip'), true);
  assert.equal(isVideoMediaUrl('https://res.cloudinary.com/xmxguqpi/image/upload/v1/danasea/photo.webp'), false);
  assert.equal(isVideoMediaUrl(null), false);
  assert.equal(isVideoMediaUrl('   '), false);
});

test('optimizeCloudinaryVideoUrl injects transforms once and leaves local URLs untouched', () => {
  const raw = 'https://res.cloudinary.com/xmxguqpi/video/upload/v1797920812/danasea/home/spotlights/son-tra-ocean.mp4';
  const optimized = optimizeCloudinaryVideoUrl(raw, { width: 720, fps: 30, quality: 'auto:good' });
  assert.equal(
    optimized,
    'https://res.cloudinary.com/xmxguqpi/video/upload/f_auto:video,vc_auto,q_auto:good,ac_none,c_limit,w_720,fps_30/v1797920812/danasea/home/spotlights/son-tra-ocean.mp4'
  );

  // Prevents double-injecting transformations on already transformed URL
  const reoptimized = getOptimizedPreviewVideoUrl(optimized, 'mobile');
  assert.equal(
    reoptimized,
    'https://res.cloudinary.com/xmxguqpi/video/upload/f_auto:video,vc_auto,q_auto:eco,ac_none,c_limit,w_480,fps_24/v1797920812/danasea/home/spotlights/son-tra-ocean.mp4'
  );

  assert.equal(
    optimizeCloudinaryVideoUrl('/videos/danasea_ocean_10s_720p.mp4'),
    '/videos/danasea_ocean_10s_720p.mp4'
  );
});

test('getCloudinaryVideoPosterUrl generates frame-0 still image URL', () => {
  const raw = 'https://res.cloudinary.com/xmxguqpi/video/upload/v1797920812/danasea/home/spotlights/son-tra-ocean.mp4';
  assert.equal(
    getCloudinaryVideoPosterUrl(raw, { width: 800 }),
    'https://res.cloudinary.com/xmxguqpi/video/upload/so_0,f_auto,q_auto:good,c_limit,w_800/v1797920812/danasea/home/spotlights/son-tra-ocean.jpg'
  );
  assert.equal(getCloudinaryVideoPosterUrl('/videos/local.mp4'), null);
});

test('shouldAllowAutoplayVideo respects reduced-motion, saveData, and 2G networks', () => {
  assert.equal(shouldAllowAutoplayVideo({ prefersReducedMotion: true, connection: null }), false);
  assert.equal(shouldAllowAutoplayVideo({ prefersReducedMotion: false, connection: { saveData: true } }), false);
  assert.equal(shouldAllowAutoplayVideo({ prefersReducedMotion: false, connection: { effectiveType: '2g' } }), false);
  assert.equal(shouldAllowAutoplayVideo({ prefersReducedMotion: false, connection: { effectiveType: 'slow-2g' } }), false);
  assert.equal(shouldAllowAutoplayVideo({ prefersReducedMotion: false, connection: { saveData: false, effectiveType: '4g' } }), true);
});
