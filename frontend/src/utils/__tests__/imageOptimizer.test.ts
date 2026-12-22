import test from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeCloudinaryUrl,
  getHeroImageUrl,
  getStageCardImageUrl,
  getLightboxImageUrl,
  getCloudinarySrcSet,
  getAvatarImageUrl,
  FALLBACK_HERO_IMAGE,
} from '../imageOptimizer.ts';

test('optimizeCloudinaryUrl strips multi-letter transform keys like ar_16:9 and dpr_2.0 without duplication', () => {
  const raw = 'https://res.cloudinary.com/xmxguqpi/image/upload/v1797920812/services/1/reef.jpg';
  const hero = getHeroImageUrl(raw);
  assert.ok(hero.includes('ar_16:9'));
  assert.ok(hero.includes('q_auto:good'));

  const reoptimized = optimizeCloudinaryUrl(
    'https://res.cloudinary.com/xmxguqpi/image/upload/f_auto,q_auto:best,ar_16:9,dpr_2.0,c_fill,w_1920/v1797920812/services/1/reef.jpg',
    { width: 600, aspectRatio: '4:3', crop: 'fill', quality: 'auto:good' }
  );

  assert.equal(
    reoptimized,
    'https://res.cloudinary.com/xmxguqpi/image/upload/f_auto,q_auto:good,ar_4:3,c_fill,g_auto,w_600/v1797920812/services/1/reef.jpg'
  );
  assert.equal(FALLBACK_HERO_IMAGE.endsWith('.webp'), true);
});

test('image presets use q_auto:good for hero/stage cards and reserve q_auto:best for lightbox', () => {
  const raw = 'https://res.cloudinary.com/xmxguqpi/image/upload/v1/services/photo.jpg';
  assert.ok(getHeroImageUrl(raw).includes('q_auto:good'));
  assert.ok(getStageCardImageUrl(raw).includes('q_auto:good'));
  assert.ok(getLightboxImageUrl(raw).includes('q_auto:best'));
});

test('getCloudinarySrcSet and getAvatarImageUrl build responsive and face-cropped URLs safely', () => {
  const raw = 'https://res.cloudinary.com/xmxguqpi/image/upload/v1/users/avatar.jpg';
  const srcSet = getCloudinarySrcSet(raw, [480, 768, 1200], { crop: 'limit' });
  assert.ok(srcSet);
  assert.equal(srcSet.split(', ').length, 3);
  assert.ok(srcSet.includes('w_480') && srcSet.includes('480w'));
  assert.ok(srcSet.includes('w_1200') && srcSet.includes('1200w'));
  assert.equal(getCloudinarySrcSet('/images/local.webp'), undefined);

  const avatar = getAvatarImageUrl(raw, 96);
  assert.ok(avatar.includes('g_face'));
  assert.ok(avatar.includes('w_96,h_96'));
  assert.equal(getAvatarImageUrl(''), '');
  assert.equal(getAvatarImageUrl('https://lh3.googleusercontent.com/a/avatar'), 'https://lh3.googleusercontent.com/a/avatar');
});
