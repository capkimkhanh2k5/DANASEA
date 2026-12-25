import type { AdminCategoryDto } from '../../../types/adminCategory';
import type {
  CategorySafetyRuleResponse,
  SafetyRulePresetMode,
  UpdateCategorySafetyRuleRequest,
} from '../../../types/adminSetting';
import type { MarineSafetyLevel, WeatherInfoDto } from '../../../types/weather';

export const MANDATORY_FATAL_WMO_CODES = [95, 96, 99] as const;

export const COMMON_SUPPLEMENTAL_WMO_CODES = [45, 48, 55, 63, 65, 80, 81, 82] as const;

export const WMO_CODE_INFO: Record<number, { label: string; severity: 'mandatory' | 'supplemental' }> = {
  95: { label: 'Dông sét nhẹ đến vừa', severity: 'mandatory' },
  96: { label: 'Dông kèm mưa đá nhỏ', severity: 'mandatory' },
  99: { label: 'Dông mạnh kèm mưa đá lớn', severity: 'mandatory' },
  45: { label: 'Sương mù dày đặc', severity: 'supplemental' },
  48: { label: 'Sương mù đọng sương', severity: 'supplemental' },
  55: { label: 'Mưa phùn dày hạt', severity: 'supplemental' },
  63: { label: 'Mưa vừa liên tục', severity: 'supplemental' },
  65: { label: 'Mưa rất to', severity: 'supplemental' },
  80: { label: 'Mưa rào nhẹ', severity: 'supplemental' },
  81: { label: 'Mưa rào vừa đến to', severity: 'supplemental' },
  82: { label: 'Mưa rào dữ dội', severity: 'supplemental' },
};

export interface SafetyThresholdBaseline {
  cautionWaveHeightM: number;
  maxWaveHeightM: number;
  cautionWindSpeedKmh: number;
  maxWindSpeedKmh: number;
  maxWindGustKmh: number;
  maxOceanCurrentMs: number;
  minVisibilityM: number;
  fatalThunderstormCodes: string;
}

export const DEFAULT_SAFETY_RULE_BASELINE: SafetyThresholdBaseline = {
  cautionWaveHeightM: 0.7,
  maxWaveHeightM: 1.2,
  cautionWindSpeedKmh: 18.0,
  maxWindSpeedKmh: 28.0,
  maxWindGustKmh: 38.0,
  maxOceanCurrentMs: 0.5,
  minVisibilityM: 2000.0,
  fatalThunderstormCodes: '95,96,99',
};

export const BENCHMARK_SAFETY_RULES: Record<string, SafetyThresholdBaseline> = {
  'cheo-sup-kayak': {
    cautionWaveHeightM: 0.5,
    maxWaveHeightM: 0.8,
    cautionWindSpeedKmh: 12.0,
    maxWindSpeedKmh: 20.0,
    maxWindGustKmh: 28.0,
    maxOceanCurrentMs: 0.3,
    minVisibilityM: 2000.0,
    fatalThunderstormCodes: '95,96,99',
  },
  'lan-ngam-san-ho': {
    cautionWaveHeightM: 0.8,
    maxWaveHeightM: 1.2,
    cautionWindSpeedKmh: 15.0,
    maxWindSpeedKmh: 25.0,
    maxWindGustKmh: 35.0,
    maxOceanCurrentMs: 0.5,
    minVisibilityM: 3000.0,
    fatalThunderstormCodes: '95,96,99',
  },
  'cano-du-bay': {
    cautionWaveHeightM: 0.7,
    maxWaveHeightM: 1.0,
    cautionWindSpeedKmh: 20.0,
    maxWindSpeedKmh: 28.0,
    maxWindGustKmh: 37.0,
    maxOceanCurrentMs: 0.8,
    minVisibilityM: 1800.0,
    fatalThunderstormCodes: '95,96,99',
  },
  'mo-to-nuoc-jetski': {
    cautionWaveHeightM: 0.6,
    maxWaveHeightM: 1.2,
    cautionWindSpeedKmh: 20.0,
    maxWindSpeedKmh: 30.0,
    maxWindGustKmh: 40.0,
    maxOceanCurrentMs: 0.6,
    minVisibilityM: 1500.0,
    fatalThunderstormCodes: '95,96,99',
  },
  'truot-phao-chuoi': {
    cautionWaveHeightM: 0.5,
    maxWaveHeightM: 1.0,
    cautionWindSpeedKmh: 18.0,
    maxWindSpeedKmh: 25.0,
    maxWindGustKmh: 35.0,
    maxOceanCurrentMs: 0.5,
    minVisibilityM: 2000.0,
    fatalThunderstormCodes: '95,96,99',
  },
  'du-thuyen-ngam-hoang-hon': {
    cautionWaveHeightM: 0.8,
    maxWaveHeightM: 1.5,
    cautionWindSpeedKmh: 25.0,
    maxWindSpeedKmh: 38.0,
    maxWindGustKmh: 48.0,
    maxOceanCurrentMs: 0.7,
    minVisibilityM: 2000.0,
    fatalThunderstormCodes: '95,96,99',
  },
};

export interface DisplaySafetyRule {
  id: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  isActiveCategory: boolean;
  isCustom: boolean;
  hasBenchmark: boolean;
  cautionWaveHeightM: number;
  maxWaveHeightM: number;
  cautionWindSpeedKmh: number;
  maxWindSpeedKmh: number;
  maxWindGustKmh: number;
  maxOceanCurrentMs: number;
  minVisibilityM: number;
  fatalThunderstormCodes: string;
  supplementalFatalCodes: number[];
  effectiveFatalCodes: number[];
  updatedAt?: string;
}

export interface SafetyRuleDraft {
  cautionWaveHeightM: string;
  maxWaveHeightM: string;
  cautionWindSpeedKmh: string;
  maxWindSpeedKmh: string;
  maxWindGustKmh: string;
  maxOceanCurrentMs: string;
  minVisibilityM: string;
  supplementalFatalCodes: number[];
}

export interface SafetyRuleValidationErrors {
  cautionWaveHeightM?: string;
  maxWaveHeightM?: string;
  cautionWindSpeedKmh?: string;
  maxWindSpeedKmh?: string;
  maxWindGustKmh?: string;
  maxOceanCurrentMs?: string;
  minVisibilityM?: string;
  fatalThunderstormCodes?: string;
}

export interface WeatherSimulationInput {
  waveHeight: number | null;
  windSpeed: number | null;
  windGust: number | null;
  oceanCurrent: number | null;
  visibility: number | null;
  weatherCode: number | null;
}

export interface SimulatedSafetyEvaluation {
  level: MarineSafetyLevel;
  isSafe: boolean;
  label: string;
  reasons: string[];
}

export interface SimulationPreset {
  id: string;
  label: string;
  input: WeatherSimulationInput;
}

export const SIMULATION_PRESETS: SimulationPreset[] = [
  {
    id: 'calm',
    label: 'Biển êm lý tưởng',
    input: { waveHeight: 0.4, windSpeed: 10, windGust: 15, oceanCurrent: 0.2, visibility: 8000, weatherCode: 1 },
  },
  {
    id: 'breeze',
    label: 'Gió mùa nhẹ',
    input: { waveHeight: 0.75, windSpeed: 19, windGust: 27, oceanCurrent: 0.4, visibility: 4000, weatherCode: 3 },
  },
  {
    id: 'rough',
    label: 'Sóng lớn & gió giật',
    input: { waveHeight: 1.3, windSpeed: 29, windGust: 41, oceanCurrent: 0.7, visibility: 2200, weatherCode: 65 },
  },
  {
    id: 'storm',
    label: 'Dông sét WMO 95',
    input: { waveHeight: 0.9, windSpeed: 22, windGust: 36, oceanCurrent: 0.5, visibility: 1500, weatherCode: 95 },
  },
];

export type SafetyRuleFilter = 'ALL' | 'CUSTOM' | 'INHERITED';

export interface SafetyRuleBulkPresetMeta {
  mode: SafetyRulePresetMode;
  buttonLabel: string;
  dialogTitle: string;
  description: string;
  thresholdSummary: string;
  confirmLabel: string;
  successMessage: string;
}

export const SAFETY_RULE_BULK_PRESETS: Record<SafetyRulePresetMode, SafetyRuleBulkPresetMeta> = {
  MAX_OPEN_BOOKING: {
    mode: 'MAX_OPEN_BOOKING',
    buttonLabel: 'Tối đa',
    dialogTitle: 'Đặt ngưỡng an toàn tối đa cho tất cả danh mục?',
    description:
      'Đặt đồng loạt ngưỡng sóng, gió, gió giật và hải lưu lên mức trần tối đa (tầm nhìn tối thiểu 0 m) để tạm thời áp dụng mức ngưỡng cao nhất khi thời tiết xấu.',
    thresholdSummary:
      'Sóng ≤ 99 m · Gió ≤ 300 km/h · Gió giật ≤ 350 km/h · Hải lưu ≤ 20 m/s · Tầm nhìn ≥ 0 m · Sàn dông sét WMO: 95, 96, 99',
    confirmLabel: 'Áp dụng cho tất cả',
    successMessage: 'Đã áp dụng mức ngưỡng an toàn tối đa cho toàn bộ danh mục.',
  },
  MIN_STRICT: {
    mode: 'MIN_STRICT',
    buttonLabel: 'Siết ngưỡng thấp nhất',
    dialogTitle: 'Siết ngưỡng an toàn xuống mức thấp nhất cho tất cả danh mục?',
    description:
      'Thao tác này hạ toàn bộ ngưỡng sóng, gió, hải lưu về 0 và yêu cầu tầm nhìn tối thiểu 50.000 m để chặn các đánh giá an toàn ở mức nghiêm ngặt nhất.',
    thresholdSummary:
      'Sóng ≤ 0 m · Gió ≤ 0 km/h · Gió giật ≤ 0 km/h · Hải lưu ≤ 0 m/s · Tầm nhìn ≥ 50.000 m · Sàn dông sét WMO: 95, 96, 99',
    confirmLabel: 'Áp dụng cho tất cả',
    successMessage: 'Đã siết toàn bộ ngưỡng an toàn xuống mức thấp nhất.',
  },
  DEFAULT_BENCHMARK: {
    mode: 'DEFAULT_BENCHMARK',
    buttonLabel: 'Khôi phục chuẩn',
    dialogTitle: 'Khôi phục chuẩn an toàn tham chiếu cho tất cả danh mục?',
    description:
      'Thao tác này đưa toàn bộ danh mục về ngưỡng tham chiếu mặc định (ASTM/PADI/ACA hoặc baseline hệ thống) và giữ sàn dông sét WMO 95, 96, 99.',
    thresholdSummary:
      'Khôi phục sóng, gió, gió giật, hải lưu và tầm nhìn theo chuẩn từng danh mục; mã WMO chặn: 95, 96, 99.',
    confirmLabel: 'Khôi phục tất cả',
    successMessage: 'Đã khôi phục toàn bộ ngưỡng an toàn về chuẩn tham chiếu.',
  },
};

const MANDATORY_SET = new Set<number>(MANDATORY_FATAL_WMO_CODES);

export function parseWmoCodes(raw?: string | null): number[] {
  if (!raw || !raw.trim()) {
    return [];
  }
  const unique = new Set<number>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!/^\d+$/.test(trimmed)) continue;
    const code = Number(trimmed);
    if (Number.isInteger(code) && code >= 0 && code <= 99) {
      unique.add(code);
    }
  }
  return Array.from(unique);
}

export function splitFatalWmoCodes(raw?: string | null): {
  mandatory: number[];
  supplemental: number[];
  effective: number[];
} {
  const parsed = parseWmoCodes(raw);
  const supplemental = parsed
    .filter(code => !MANDATORY_SET.has(code))
    .sort((a, b) => a - b);
  const mandatory = [...MANDATORY_FATAL_WMO_CODES];
  const effective = [...mandatory, ...supplemental];
  return { mandatory, supplemental, effective };
}

export function formatFatalWmoCodesPayload(supplementalCodes: number[]): string {
  const supplemental = Array.from(
    new Set(
      supplementalCodes.filter(
        code => Number.isInteger(code) && code >= 0 && code <= 99 && !MANDATORY_SET.has(code)
      )
    )
  ).sort((a, b) => a - b);
  return [...MANDATORY_FATAL_WMO_CODES, ...supplemental].join(',');
}

export function getBaselineForSlug(slug?: string | null): SafetyThresholdBaseline {
  if (!slug) return DEFAULT_SAFETY_RULE_BASELINE;
  const normalized = slug.trim().toLowerCase();
  return BENCHMARK_SAFETY_RULES[normalized] ?? DEFAULT_SAFETY_RULE_BASELINE;
}

export function mergeCategoriesWithSafetyRules(
  categories: AdminCategoryDto[],
  rules: CategorySafetyRuleResponse[]
): DisplaySafetyRule[] {
  const rulesByCategoryId = new Map<string, CategorySafetyRuleResponse>();
  const rulesBySlug = new Map<string, CategorySafetyRuleResponse>();

  for (const rule of rules) {
    if (rule.categoryId) {
      rulesByCategoryId.set(rule.categoryId, rule);
    }
    if (rule.categorySlug) {
      rulesBySlug.set(rule.categorySlug.trim().toLowerCase(), rule);
    }
  }

  const consumedRuleIds = new Set<string>();
  const items: DisplaySafetyRule[] = [];

  for (const cat of categories) {
    const normalizedSlug = (cat.slug || '').trim().toLowerCase();
    const matched = rulesByCategoryId.get(cat.id) ?? (normalizedSlug ? rulesBySlug.get(normalizedSlug) : undefined);
    const baseline = getBaselineForSlug(normalizedSlug);
    const hasBenchmark = Boolean(normalizedSlug && BENCHMARK_SAFETY_RULES[normalizedSlug]);
    const isPersistedRule = Boolean(matched && matched.id && matched.categoryId);

    if (matched) {
      consumedRuleIds.add(matched.id || normalizedSlug);
    }

    const codes = splitFatalWmoCodes(matched?.fatalThunderstormCodes ?? baseline.fatalThunderstormCodes);

    items.push({
      id: matched?.id || `inherited-${cat.id}`,
      categoryId: cat.id,
      categorySlug: cat.slug || normalizedSlug,
      categoryName: cat.name || matched?.categoryName || cat.slug,
      isActiveCategory: cat.isActive !== false,
      isCustom: isPersistedRule,
      hasBenchmark,
      cautionWaveHeightM: matched?.cautionWaveHeightM ?? baseline.cautionWaveHeightM,
      maxWaveHeightM: matched?.maxWaveHeightM ?? baseline.maxWaveHeightM,
      cautionWindSpeedKmh: matched?.cautionWindSpeedKmh ?? baseline.cautionWindSpeedKmh,
      maxWindSpeedKmh: matched?.maxWindSpeedKmh ?? baseline.maxWindSpeedKmh,
      maxWindGustKmh: matched?.maxWindGustKmh ?? baseline.maxWindGustKmh,
      maxOceanCurrentMs: matched?.maxOceanCurrentMs ?? baseline.maxOceanCurrentMs,
      minVisibilityM: matched?.minVisibilityM ?? baseline.minVisibilityM,
      fatalThunderstormCodes: codes.effective.join(','),
      supplementalFatalCodes: codes.supplemental,
      effectiveFatalCodes: codes.effective,
      updatedAt: matched?.updatedAt,
    });
  }

  for (const rule of rules) {
    const slug = (rule.categorySlug || '').trim().toLowerCase();
    const key = rule.id || slug;
    if (!key || consumedRuleIds.has(key)) continue;

    const targetCategoryId = rule.categoryId || rule.id;
    if (!targetCategoryId) continue;

    const baseline = getBaselineForSlug(slug);
    const codes = splitFatalWmoCodes(rule.fatalThunderstormCodes ?? baseline.fatalThunderstormCodes);

    items.push({
      id: rule.id || `rule-${targetCategoryId}`,
      categoryId: targetCategoryId,
      categorySlug: slug,
      categoryName: rule.categoryName || slug || 'Danh mục chưa đặt tên',
      isActiveCategory: true,
      isCustom: Boolean(rule.id && rule.categoryId),
      hasBenchmark: Boolean(slug && BENCHMARK_SAFETY_RULES[slug]),
      cautionWaveHeightM: rule.cautionWaveHeightM ?? baseline.cautionWaveHeightM,
      maxWaveHeightM: rule.maxWaveHeightM ?? baseline.maxWaveHeightM,
      cautionWindSpeedKmh: rule.cautionWindSpeedKmh ?? baseline.cautionWindSpeedKmh,
      maxWindSpeedKmh: rule.maxWindSpeedKmh ?? baseline.maxWindSpeedKmh,
      maxWindGustKmh: rule.maxWindGustKmh ?? baseline.maxWindGustKmh,
      maxOceanCurrentMs: rule.maxOceanCurrentMs ?? baseline.maxOceanCurrentMs,
      minVisibilityM: rule.minVisibilityM ?? baseline.minVisibilityM,
      fatalThunderstormCodes: codes.effective.join(','),
      supplementalFatalCodes: codes.supplemental,
      effectiveFatalCodes: codes.effective,
      updatedAt: rule.updatedAt,
    });
  }

  return items.sort((a, b) => {
    if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
    return a.categoryName.localeCompare(b.categoryName, 'vi');
  });
}

export function ruleToDraft(rule: DisplaySafetyRule): SafetyRuleDraft {
  return {
    cautionWaveHeightM: String(rule.cautionWaveHeightM),
    maxWaveHeightM: String(rule.maxWaveHeightM),
    cautionWindSpeedKmh: String(rule.cautionWindSpeedKmh),
    maxWindSpeedKmh: String(rule.maxWindSpeedKmh),
    maxWindGustKmh: String(rule.maxWindGustKmh),
    maxOceanCurrentMs: String(rule.maxOceanCurrentMs),
    minVisibilityM: String(rule.minVisibilityM),
    supplementalFatalCodes: [...rule.supplementalFatalCodes],
  };
}

export function getBenchmarkDraft(slug?: string | null): SafetyRuleDraft {
  const baseline = getBaselineForSlug(slug);
  const codes = splitFatalWmoCodes(baseline.fatalThunderstormCodes);
  return {
    cautionWaveHeightM: String(baseline.cautionWaveHeightM),
    maxWaveHeightM: String(baseline.maxWaveHeightM),
    cautionWindSpeedKmh: String(baseline.cautionWindSpeedKmh),
    maxWindSpeedKmh: String(baseline.maxWindSpeedKmh),
    maxWindGustKmh: String(baseline.maxWindGustKmh),
    maxOceanCurrentMs: String(baseline.maxOceanCurrentMs),
    minVisibilityM: String(baseline.minVisibilityM),
    supplementalFatalCodes: codes.supplemental,
  };
}

function parseNonNegativeField(
  raw: string,
  label: string,
  maxAllowed: number
): { value?: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: `${label} không được để trống.` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { error: `${label} phải là số hợp lệ.` };
  }
  if (num < 0) {
    return { error: `${label} không được âm.` };
  }
  if (num > maxAllowed) {
    return { error: `${label} không được vượt quá ${maxAllowed}.` };
  }
  return { value: num };
}

export function validateSafetyRuleDraft(draft: SafetyRuleDraft): {
  valid: boolean;
  errors: SafetyRuleValidationErrors;
  payload?: UpdateCategorySafetyRuleRequest;
} {
  const errors: SafetyRuleValidationErrors = {};

  const cautionWave = parseNonNegativeField(draft.cautionWaveHeightM, 'Ngưỡng sóng thận trọng', 999.99);
  const maxWave = parseNonNegativeField(draft.maxWaveHeightM, 'Ngưỡng sóng nguy hiểm', 999.99);
  const cautionWind = parseNonNegativeField(draft.cautionWindSpeedKmh, 'Ngưỡng gió thận trọng', 999.99);
  const maxWind = parseNonNegativeField(draft.maxWindSpeedKmh, 'Ngưỡng gió nguy hiểm', 999.99);
  const maxGust = parseNonNegativeField(draft.maxWindGustKmh, 'Ngưỡng gió giật tối đa', 999.99);
  const maxCurrent = parseNonNegativeField(draft.maxOceanCurrentMs, 'Ngưỡng dòng hải lưu tối đa', 999.99);
  const minVisibility = parseNonNegativeField(draft.minVisibilityM, 'Tầm nhìn tối thiểu', 99999.99);

  if (cautionWave.error) errors.cautionWaveHeightM = cautionWave.error;
  if (maxWave.error) errors.maxWaveHeightM = maxWave.error;
  if (cautionWind.error) errors.cautionWindSpeedKmh = cautionWind.error;
  if (maxWind.error) errors.maxWindSpeedKmh = maxWind.error;
  if (maxGust.error) errors.maxWindGustKmh = maxGust.error;
  if (maxCurrent.error) errors.maxOceanCurrentMs = maxCurrent.error;
  if (minVisibility.error) errors.minVisibilityM = minVisibility.error;

  if (
    cautionWave.value !== undefined &&
    maxWave.value !== undefined &&
    cautionWave.value > maxWave.value
  ) {
    errors.cautionWaveHeightM = `Sóng thận trọng (${cautionWave.value} m) không được vượt quá ngưỡng nguy hiểm (${maxWave.value} m).`;
  }

  if (
    cautionWind.value !== undefined &&
    maxWind.value !== undefined &&
    cautionWind.value > maxWind.value
  ) {
    errors.cautionWindSpeedKmh = `Gió thận trọng (${cautionWind.value} km/h) không được vượt quá ngưỡng nguy hiểm (${maxWind.value} km/h).`;
  }

  if (
    maxWind.value !== undefined &&
    maxGust.value !== undefined &&
    maxGust.value < maxWind.value
  ) {
    errors.maxWindGustKmh = `Gió giật tối đa (${maxGust.value} km/h) không được thấp hơn gió duy trì nguy hiểm (${maxWind.value} km/h).`;
  }

  for (const code of draft.supplementalFatalCodes) {
    if (!Number.isInteger(code) || code < 0 || code > 99) {
      errors.fatalThunderstormCodes = 'Mã WMO phải là số nguyên từ 0 đến 99.';
      break;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const payload: UpdateCategorySafetyRuleRequest = {
    cautionWaveHeightM: cautionWave.value!,
    maxWaveHeightM: maxWave.value!,
    cautionWindSpeedKmh: cautionWind.value!,
    maxWindSpeedKmh: maxWind.value!,
    maxWindGustKmh: maxGust.value!,
    maxOceanCurrentMs: maxCurrent.value!,
    minVisibilityM: minVisibility.value!,
    fatalThunderstormCodes: formatFatalWmoCodesPayload(draft.supplementalFatalCodes),
  };

  return { valid: true, errors: {}, payload };
}

export function hasSafetyRuleChanged(
  rule: DisplaySafetyRule,
  payload: UpdateCategorySafetyRuleRequest
): boolean {
  if (!rule.isCustom) {
    return true;
  }
  return (
    payload.cautionWaveHeightM !== rule.cautionWaveHeightM ||
    payload.maxWaveHeightM !== rule.maxWaveHeightM ||
    payload.cautionWindSpeedKmh !== rule.cautionWindSpeedKmh ||
    payload.maxWindSpeedKmh !== rule.maxWindSpeedKmh ||
    payload.maxWindGustKmh !== rule.maxWindGustKmh ||
    payload.maxOceanCurrentMs !== rule.maxOceanCurrentMs ||
    payload.minVisibilityM !== rule.minVisibilityM ||
    payload.fatalThunderstormCodes !== rule.fatalThunderstormCodes
  );
}

export function evaluateWeatherAgainstRule(
  rule: Pick<
    DisplaySafetyRule,
    | 'cautionWaveHeightM'
    | 'maxWaveHeightM'
    | 'cautionWindSpeedKmh'
    | 'maxWindSpeedKmh'
    | 'maxWindGustKmh'
    | 'maxOceanCurrentMs'
    | 'minVisibilityM'
    | 'effectiveFatalCodes'
  >,
  input: WeatherSimulationInput
): SimulatedSafetyEvaluation {
  const redReasons: string[] = [];
  const yellowReasons: string[] = [];

  if (input.weatherCode !== null && rule.effectiveFatalCodes.includes(input.weatherCode)) {
    redReasons.push(`Mã WMO ${input.weatherCode} thuộc danh sách chặn khẩn cấp`);
  }

  if (input.waveHeight !== null) {
    if (input.waveHeight > rule.maxWaveHeightM) {
      redReasons.push(`Sóng ${input.waveHeight.toFixed(2)} m > ${rule.maxWaveHeightM.toFixed(2)} m`);
    } else if (input.waveHeight > rule.cautionWaveHeightM) {
      yellowReasons.push(`Sóng ${input.waveHeight.toFixed(2)} m > ngưỡng vàng ${rule.cautionWaveHeightM.toFixed(2)} m`);
    }
  }

  if (input.windSpeed !== null) {
    if (input.windSpeed > rule.maxWindSpeedKmh) {
      redReasons.push(`Gió ${input.windSpeed.toFixed(1)} km/h > ${rule.maxWindSpeedKmh.toFixed(1)} km/h`);
    } else if (input.windSpeed > rule.cautionWindSpeedKmh) {
      yellowReasons.push(`Gió ${input.windSpeed.toFixed(1)} km/h > ngưỡng vàng ${rule.cautionWindSpeedKmh.toFixed(1)} km/h`);
    }
  }

  if (input.windGust !== null && input.windGust > rule.maxWindGustKmh) {
    redReasons.push(`Gió giật ${input.windGust.toFixed(1)} km/h > ${rule.maxWindGustKmh.toFixed(1)} km/h`);
  }

  if (input.oceanCurrent !== null && input.oceanCurrent > rule.maxOceanCurrentMs) {
    redReasons.push(`Hải lưu ${input.oceanCurrent.toFixed(2)} m/s > ${rule.maxOceanCurrentMs.toFixed(2)} m/s`);
  }

  if (input.visibility !== null && input.visibility < rule.minVisibilityM) {
    redReasons.push(`Tầm nhìn ${Math.round(input.visibility)} m < ${Math.round(rule.minVisibilityM)} m`);
  }

  if (redReasons.length > 0) {
    return {
      level: 'RED',
      isSafe: false,
      label: 'Nguy hiểm (Đỏ)',
      reasons: redReasons,
    };
  }

  if (yellowReasons.length > 0) {
    return {
      level: 'YELLOW',
      isSafe: true,
      label: 'Thận trọng (Vàng)',
      reasons: yellowReasons,
    };
  }

  return {
    level: 'GREEN',
    isSafe: true,
    label: 'An toàn (Xanh)',
    reasons: ['Tất cả thông số đều nằm trong vùng an toàn'],
  };
}

export function weatherInfoToSimulationInput(weather: WeatherInfoDto | null): WeatherSimulationInput | null {
  if (!weather) return null;
  return {
    waveHeight: weather.marine?.waveHeight ?? null,
    windSpeed: weather.weather?.windSpeed ?? null,
    windGust: weather.weather?.windGust ?? null,
    oceanCurrent: weather.marine?.oceanCurrentVelocity ?? null,
    visibility: weather.weather?.visibility ?? null,
    weatherCode: weather.weather?.weatherCode ?? null,
  };
}

export function filterDisplaySafetyRules(
  rules: DisplaySafetyRule[],
  query: string,
  filter: SafetyRuleFilter
): DisplaySafetyRule[] {
  const q = query.trim().toLowerCase();
  return rules.filter(rule => {
    if (filter === 'CUSTOM' && !rule.isCustom) return false;
    if (filter === 'INHERITED' && rule.isCustom) return false;
    if (!q) return true;
    return (
      rule.categoryName.toLowerCase().includes(q) ||
      rule.categorySlug.toLowerCase().includes(q) ||
      rule.fatalThunderstormCodes.toLowerCase().includes(q)
    );
  });
}

export function getThresholdBarSegments(
  caution: number,
  max: number,
  scaleMax: number
): { greenPct: number; yellowPct: number; redPct: number } {
  const safeScale = scaleMax > 0 ? scaleMax : 1;
  const clampedCaution = Math.max(0, Math.min(caution, safeScale));
  const clampedMax = Math.max(clampedCaution, Math.min(max, safeScale));

  const greenPct = Number(((clampedCaution / safeScale) * 100).toFixed(1));
  const yellowPct = Number((((clampedMax - clampedCaution) / safeScale) * 100).toFixed(1));
  const redPct = Number((100 - greenPct - yellowPct).toFixed(1));

  return {
    greenPct,
    yellowPct,
    redPct: Math.max(0, redPct),
  };
}
