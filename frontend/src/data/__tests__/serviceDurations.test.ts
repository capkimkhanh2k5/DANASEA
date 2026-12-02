import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanServiceDescription } from '../serviceDurations.ts';

test('cleanServiceDescription preserves paragraph breaks and bullet lists while collapsing horizontal spaces', () => {
  const raw = [
    'Khám phá   rạn san hô Sơn Trà trong ngày.',
    '',
    'Điểm nổi bật:',
    '- Lặn ống thở cùng   hướng dẫn viên bản địa',
    '- Trang bị áo phao, kính lặn và ống thở',
  ].join('\n');

  const cleaned = cleanServiceDescription(raw);

  assert.equal(
    cleaned,
    [
      'Khám phá rạn san hô Sơn Trà trong ngày.',
      '',
      'Điểm nổi bật:',
      '- Lặn ống thở cùng hướng dẫn viên bản địa',
      '- Trang bị áo phao, kính lặn và ống thở',
    ].join('\n')
  );
});

test('cleanServiceDescription purges internal survey notes without flattening remaining paragraphs', () => {
  const raw =
    'Trải nghiệm dù bay trên bãi biển Mỹ Khê. Địa chỉ văn phòng hiện tại không được dùng thay bến bãi.\n\nĐiểm nổi bật:\n- Bay đơn hoặc bay đôi an toàn.';
  const cleaned = cleanServiceDescription(raw);

  assert.equal(
    cleaned,
    'Trải nghiệm dù bay trên bãi biển Mỹ Khê.\n\nĐiểm nổi bật:\n- Bay đơn hoặc bay đôi an toàn.'
  );
});
