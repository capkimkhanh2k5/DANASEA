import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchUrl,
  formatLocalDateIso,
  getDefaultSearchDateIso,
  isSearchTimeSlotPast,
  normalizeCategorySlug,
  normalizeTimeSlotParam,
  parseAreaListParam,
  parseCategoryListParam,
} from '../searchQuery.ts';

test('buildSearchUrl from Home search params preserves location, date, time, guests without copying location into q', () => {
  const url = buildSearchUrl({
    location: ['Mỹ Khê'],
    date: '2026-12-22',
    time: '08:00',
    guests: 2,
  });

  const parsed = new URL(url, 'http://localhost');
  assert.equal(parsed.pathname, '/search');
  assert.equal(parsed.searchParams.get('location'), 'Mỹ Khê');
  assert.equal(parsed.searchParams.get('q'), null);
  assert.equal(parsed.searchParams.get('date'), '2026-12-22');
  assert.equal(parsed.searchParams.get('time'), '08:00');
  assert.equal(parsed.searchParams.get('guests'), '2');
});

test('buildSearchUrl omits empty time, blank q, and null guests', () => {
  assert.equal(buildSearchUrl({}), '/search');
  assert.equal(
    buildSearchUrl({
      location: ['Sơn Trà'],
      q: '   ',
      time: '',
      guests: null,
    }),
    '/search?location=S%C6%A1n+Tr%C3%A0',
  );
});

test('parseAreaListParam canonicalizes bilingual aliases and preserves custom locations cleanly', () => {
  assert.deepEqual(
    parseAreaListParam('My Khe, Bãi biển Sơn Trà, Non Nuoc, Bai Rang, Mỹ Khê'),
    ['Mỹ Khê', 'Sơn Trà', 'Non Nước', 'Bãi Rạng'],
  );
  assert.deepEqual(
    parseAreaListParam('Cù Lao Chàm, cu lao cham,  Bãi Nam '),
    ['Cù Lao Chàm', 'Sơn Trà'],
  );
  assert.deepEqual(parseAreaListParam('  , '), []);
});

test('parseCategoryListParam and normalizeCategorySlug map legacy aliases to DB slugs', () => {
  assert.equal(normalizeCategorySlug('jetski-mo-to-nuoc'), 'mo-to-nuoc-jetski');
  assert.equal(normalizeCategorySlug('du-thuyen-hoang-hon'), 'du-thuyen-ngam-hoang-hon');
  assert.equal(normalizeCategorySlug('  LAN-NGAM-SAN-HO  '), 'lan-ngam-san-ho');
  assert.deepEqual(
    parseCategoryListParam('jetski-mo-to-nuoc, mo-to-nuoc-jetski, du-thuyen-hoang-hon'),
    ['mo-to-nuoc-jetski', 'du-thuyen-ngam-hoang-hon'],
  );
});

test('normalizeTimeSlotParam validates HH:mm and HH:mm:ss and rejects invalid input', () => {
  assert.equal(normalizeTimeSlotParam('05:30'), '05:30');
  assert.equal(normalizeTimeSlotParam('08:00:00'), '08:00');
  assert.equal(normalizeTimeSlotParam('23:59'), '23:59');
  assert.equal(normalizeTimeSlotParam('25:00'), '');
  assert.equal(normalizeTimeSlotParam('abc'), '');
  assert.equal(normalizeTimeSlotParam(null), '');
});

test('formatLocalDateIso formats local calendar date as YYYY-MM-DD', () => {
  const sample = new Date(2026, 11, 22, 0, 15, 0);
  assert.equal(formatLocalDateIso(sample), '2026-12-22');
});

test('getDefaultSearchDateIso picks today before 17:00 and tomorrow (with month/year rollover) at >= 17:00', () => {
  assert.equal(
    getDefaultSearchDateIso(new Date(2026, 11, 22, 16, 59, 0)),
    '2026-12-22',
  );
  assert.equal(
    getDefaultSearchDateIso(new Date(2026, 11, 22, 17, 0, 0)),
    '2026-12-23',
  );
  assert.equal(
    getDefaultSearchDateIso(new Date(2026, 11, 31, 19, 30, 0)),
    '2027-01-01',
  );
});

test('isSearchTimeSlotPast compares slot timestamp in +07:00 against nowMs', () => {
  const now = Date.parse('2026-12-26T14:15:00+07:00');
  assert.equal(isSearchTimeSlotPast('2026-12-26', '05:30', now), true);
  assert.equal(isSearchTimeSlotPast('2026-12-26', '14:15', now), true);
  assert.equal(isSearchTimeSlotPast('2026-12-26', '15:00', now), false);
  assert.equal(isSearchTimeSlotPast('2026-12-27', '05:30', now), false);
  assert.equal(isSearchTimeSlotPast('', '05:30', now), false);
  assert.equal(isSearchTimeSlotPast('2026-12-26', '', now), false);
  assert.equal(isSearchTimeSlotPast('invalid', '05:30', now), false);
  assert.equal(isSearchTimeSlotPast('2026-12-26', '99:00', now), false);
});
