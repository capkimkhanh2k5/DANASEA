import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  BENCHMARK_SAFETY_RULES,
  DEFAULT_SAFETY_RULE_BASELINE,
  evaluateWeatherAgainstRule,
  filterDisplaySafetyRules,
  formatFatalWmoCodesPayload,
  getBenchmarkDraft,
  getThresholdBarSegments,
  hasSafetyRuleChanged,
  MANDATORY_FATAL_WMO_CODES,
  mergeCategoriesWithSafetyRules,
  parseWmoCodes,
  ruleToDraft,
  SAFETY_RULE_BULK_PRESETS,
  splitFatalWmoCodes,
  validateSafetyRuleDraft,
  weatherInfoToSimulationInput,
} from '../safetyRulesModel.ts';
import type { AdminCategoryDto } from '../../../../types/adminCategory.ts';
import type { CategorySafetyRuleResponse } from '../../../../types/adminSetting.ts';

function makeCategory(id: string, slug: string, name: string): AdminCategoryDto {
  return {
    id,
    name,
    nameEn: name,
    slug,
    parentId: null,
    iconUrl: null,
    isActive: true,
    requiresSafetyCert: true,
  };
}

describe('safetyRulesModel — WMO code parsing & mandatory global floor', () => {
  test('parseWmoCodes extracts unique integers in range 0..99', () => {
    assert.deepEqual(parseWmoCodes(' 95, 96, 99, 81, 81, -1, 100, abc '), [95, 96, 99, 81]);
    assert.deepEqual(parseWmoCodes(null), []);
  });

  test('splitFatalWmoCodes always preserves mandatory floor 95,96,99', () => {
    const split = splitFatalWmoCodes('81, 65');
    assert.deepEqual(split.mandatory, [...MANDATORY_FATAL_WMO_CODES]);
    assert.deepEqual(split.supplemental, [65, 81]);
    assert.deepEqual(split.effective, [95, 96, 99, 65, 81]);
  });

  test('formatFatalWmoCodesPayload enforces mandatory floor and deduplicates supplemental codes', () => {
    assert.equal(formatFatalWmoCodesPayload([]), '95,96,99');
    assert.equal(formatFatalWmoCodesPayload([99, 82, 45, 82, 105, -2]), '95,96,99,45,82');
  });
});

describe('safetyRulesModel — Category merging (12 categories vs 6 DB rules)', () => {
  test('merges persisted rules and inherited categories with benchmark or default baseline', () => {
    const categories: AdminCategoryDto[] = [
      makeCategory('cat-sup', 'cheo-sup-kayak', 'Chèo SUP & Kayak'),
      makeCategory('cat-yacht', 'du-thuyen-ngam-hoang-hon', 'Du thuyền ngắm hoàng hôn'),
      makeCategory('cat-fish', 'cau-ca-bien', 'Câu cá biển'),
    ];

    const rules: CategorySafetyRuleResponse[] = [
      {
        id: 'rule-sup',
        categoryId: 'cat-sup',
        categorySlug: 'cheo-sup-kayak',
        categoryName: 'Chèo SUP & Kayak',
        cautionWaveHeightM: 0.45,
        maxWaveHeightM: 0.75,
        cautionWindSpeedKmh: 11,
        maxWindSpeedKmh: 19,
        maxWindGustKmh: 27,
        maxOceanCurrentMs: 0.3,
        minVisibilityM: 2100,
        fatalThunderstormCodes: '95,96,99,82',
      },
    ];

    const merged = mergeCategoriesWithSafetyRules(categories, rules);
    assert.equal(merged.length, 3);

    const sup = merged.find(r => r.categorySlug === 'cheo-sup-kayak')!;
    assert.equal(sup.isCustom, true);
    assert.equal(sup.cautionWaveHeightM, 0.45);
    assert.deepEqual(sup.supplementalFatalCodes, [82]);

    const yacht = merged.find(r => r.categorySlug === 'du-thuyen-ngam-hoang-hon')!;
    assert.equal(yacht.isCustom, false);
    assert.equal(yacht.hasBenchmark, true);
    assert.equal(yacht.maxWaveHeightM, BENCHMARK_SAFETY_RULES['du-thuyen-ngam-hoang-hon'].maxWaveHeightM);

    const fish = merged.find(r => r.categorySlug === 'cau-ca-bien')!;
    assert.equal(fish.isCustom, false);
    assert.equal(fish.hasBenchmark, false);
    assert.equal(fish.maxWaveHeightM, DEFAULT_SAFETY_RULE_BASELINE.maxWaveHeightM);
  });

  test('marks backend registry fallback rows (null id/categoryId) as not custom while attaching categoryId', () => {
    const categories = [makeCategory('cat-sup', 'cheo-sup-kayak', 'Chèo SUP & Kayak')];
    const fallbackRules: CategorySafetyRuleResponse[] = [
      {
        id: '',
        categoryId: '',
        categorySlug: 'cheo-sup-kayak',
        categoryName: 'SUP and Kayaking',
        cautionWaveHeightM: 0.5,
        maxWaveHeightM: 0.8,
        cautionWindSpeedKmh: 12,
        maxWindSpeedKmh: 20,
        maxWindGustKmh: 28,
        maxOceanCurrentMs: 0.3,
        minVisibilityM: 2000,
        fatalThunderstormCodes: '95,96,99',
      },
    ];
    const merged = mergeCategoriesWithSafetyRules(categories, fallbackRules);
    assert.equal(merged[0].isCustom, false);
    assert.equal(merged[0].categoryId, 'cat-sup');
  });
});

describe('safetyRulesModel — Validation & Change detection', () => {
  test('validates valid draft and produces canonical payload', () => {
    const draft = getBenchmarkDraft('cano-du-bay');
    draft.supplementalFatalCodes = [81, 65];
    const res = validateSafetyRuleDraft(draft);
    assert.equal(res.valid, true);
    assert.ok(res.payload);
    assert.equal(res.payload!.maxWindGustKmh, 37);
    assert.equal(res.payload!.fatalThunderstormCodes, '95,96,99,65,81');
  });

  test('rejects caution > max, gust < maxWind, and negative values', () => {
    const draft = getBenchmarkDraft('cheo-sup-kayak');
    draft.cautionWaveHeightM = '1.0';
    draft.maxWaveHeightM = '0.8';
    draft.cautionWindSpeedKmh = '25';
    draft.maxWindSpeedKmh = '20';
    draft.maxWindGustKmh = '18';
    draft.minVisibilityM = '-10';

    const res = validateSafetyRuleDraft(draft);
    assert.equal(res.valid, false);
    assert.ok(res.errors.cautionWaveHeightM);
    assert.ok(res.errors.cautionWindSpeedKmh);
    assert.ok(res.errors.maxWindGustKmh);
    assert.ok(res.errors.minVisibilityM);
  });

  test('allows saving inherited rules without numeric edits to materialize custom DB rule', () => {
    const [inherited] = mergeCategoriesWithSafetyRules(
      [makeCategory('cat-fish', 'cau-ca-bien', 'Câu cá biển')],
      []
    );
    const validation = validateSafetyRuleDraft(ruleToDraft(inherited));
    assert.equal(validation.valid, true);
    assert.equal(hasSafetyRuleChanged(inherited, validation.payload!), true);
  });
});

describe('safetyRulesModel — WeatherRuleEngine simulation & filtering', () => {
  const [supRule] = mergeCategoriesWithSafetyRules(
    [makeCategory('cat-sup', 'cheo-sup-kayak', 'Chèo SUP & Kayak')],
    [
      {
        id: 'r1',
        categoryId: 'cat-sup',
        categorySlug: 'cheo-sup-kayak',
        categoryName: 'Chèo SUP & Kayak',
        ...BENCHMARK_SAFETY_RULES['cheo-sup-kayak'],
        fatalThunderstormCodes: '95,96,99,82',
      },
    ]
  );

  test('evaluates GREEN, YELLOW, RED (wave/wind/gust/current/visibility/WMO) accurately', () => {
    const green = evaluateWeatherAgainstRule(supRule, {
      waveHeight: 0.4,
      windSpeed: 10,
      windGust: 15,
      oceanCurrent: 0.2,
      visibility: 5000,
      weatherCode: 1,
    });
    assert.equal(green.level, 'GREEN');
    assert.equal(green.isSafe, true);

    const yellow = evaluateWeatherAgainstRule(supRule, {
      waveHeight: 0.6,
      windSpeed: 15,
      windGust: 20,
      oceanCurrent: 0.2,
      visibility: 5000,
      weatherCode: 2,
    });
    assert.equal(yellow.level, 'YELLOW');
    assert.equal(yellow.isSafe, true);

    const redByWmo = evaluateWeatherAgainstRule(supRule, {
      waveHeight: 0.3,
      windSpeed: 8,
      windGust: 12,
      oceanCurrent: 0.1,
      visibility: 8000,
      weatherCode: 82,
    });
    assert.equal(redByWmo.level, 'RED');
    assert.equal(redByWmo.isSafe, false);

    const redByVisibility = evaluateWeatherAgainstRule(supRule, {
      waveHeight: 0.3,
      windSpeed: 8,
      windGust: 12,
      oceanCurrent: 0.1,
      visibility: 1200,
      weatherCode: 45,
    });
    assert.equal(redByVisibility.level, 'RED');
    assert.equal(redByVisibility.isSafe, false);
  });

  test('maps WeatherInfoDto and computes bar segments and filters', () => {
    const sim = weatherInfoToSimulationInput({
      latitude: 16.08,
      longitude: 108.25,
      weather: { temperature: 28, windSpeed: 14, windGust: 21, visibility: 6000, weatherCode: 2 },
      marine: { waveHeight: 0.5, oceanCurrentVelocity: 0.25 },
    });
    assert.deepEqual(sim, {
      waveHeight: 0.5,
      windSpeed: 14,
      windGust: 21,
      oceanCurrent: 0.25,
      visibility: 6000,
      weatherCode: 2,
    });

    const segments = getThresholdBarSegments(0.5, 0.8, 2.0);
    assert.equal(segments.greenPct, 25);
    assert.equal(segments.yellowPct, 15);
    assert.equal(segments.redPct, 60);

    const filtered = filterDisplaySafetyRules([supRule], 'sup', 'CUSTOM');
    assert.equal(filtered.length, 1);
    assert.equal(filterDisplaySafetyRules([supRule], 'sup', 'INHERITED').length, 0);
  });

  test('SAFETY_RULE_BULK_PRESETS defines all 3 preset modes and MAX_OPEN_BOOKING passes harsh weather', () => {
    assert.deepEqual(Object.keys(SAFETY_RULE_BULK_PRESETS), [
      'MAX_OPEN_BOOKING',
      'MIN_STRICT',
      'DEFAULT_BENCHMARK',
    ]);

    const openEvaluation = evaluateWeatherAgainstRule(
      {
        cautionWaveHeightM: 99,
        maxWaveHeightM: 99,
        cautionWindSpeedKmh: 300,
        maxWindSpeedKmh: 300,
        maxWindGustKmh: 350,
        maxOceanCurrentMs: 20,
        minVisibilityM: 0,
        effectiveFatalCodes: [95, 96, 99],
      },
      {
        waveHeight: 1.74,
        windSpeed: 26.7,
        windGust: 52.9,
        oceanCurrent: 0.1,
        visibility: 100,
        weatherCode: 51,
      }
    );
    assert.equal(openEvaluation.level, 'GREEN');
    assert.equal(openEvaluation.isSafe, true);
  });
});
