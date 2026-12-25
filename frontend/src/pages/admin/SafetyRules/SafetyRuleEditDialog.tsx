import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Info,
  Lock,
  Navigation,
  Plus,
  RotateCcw,
  ShieldCheck,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { AdminBadge } from '../../../components/admin/AdminUI';
import { AdminButton } from '../../../components/admin/AdminWorkspace';
import {
  adminSettingService,
  getAdminSettingError,
} from '../../../services/adminSettingService';
import type { CategorySafetyRuleResponse } from '../../../types/adminSetting';
import type { WeatherInfoDto } from '../../../types/weather';
import {
  COMMON_SUPPLEMENTAL_WMO_CODES,
  evaluateWeatherAgainstRule,
  getBenchmarkDraft,
  getThresholdBarSegments,
  hasSafetyRuleChanged,
  MANDATORY_FATAL_WMO_CODES,
  ruleToDraft,
  validateSafetyRuleDraft,
  weatherInfoToSimulationInput,
  WMO_CODE_INFO,
  type DisplaySafetyRule,
  type SafetyRuleDraft,
  type SafetyRuleValidationErrors,
} from './safetyRulesModel';

interface SafetyRuleEditDialogProps {
  rule: DisplaySafetyRule | null;
  liveWeather: WeatherInfoDto | null;
  onClose: () => void;
  onSaved: (updated: CategorySafetyRuleResponse, createdNew: boolean) => void;
}

function ThresholdPreviewBar({
  cautionRaw,
  maxRaw,
  defaultScaleMax,
  unit,
}: {
  cautionRaw: string;
  maxRaw: string;
  defaultScaleMax: number;
  unit: string;
}) {
  const caution = Number(cautionRaw);
  const max = Number(maxRaw);
  const isInvalid =
    !Number.isFinite(caution) || !Number.isFinite(max) || caution < 0 || max < 0 || caution > max;

  if (isInvalid) {
    return (
      <div className="safety-bar-legend">
        <span>Cần đảm bảo giá trị hợp lệ và ngưỡng thận trọng không vượt ngưỡng nguy hiểm.</span>
      </div>
    );
  }

  const scaleMax = Math.max(defaultScaleMax, max * 1.35);
  const segments = getThresholdBarSegments(caution, max, scaleMax);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div className="safety-bar-track" aria-hidden="true">
        <span className="safety-bar-green" style={{ width: `${segments.greenPct}%` }} />
        <span className="safety-bar-yellow" style={{ width: `${segments.yellowPct}%` }} />
        <span className="safety-bar-red" style={{ width: `${segments.redPct}%` }} />
      </div>
      <div className="safety-bar-legend">
        <span>Xanh: ≤ {caution} {unit}</span>
        <span>Vàng: &gt; {caution} – {max} {unit}</span>
        <span>Đỏ: &gt; {max} {unit}</span>
      </div>
    </div>
  );
}

export function SafetyRuleEditDialog({
  rule,
  liveWeather,
  onClose,
  onSaved,
}: SafetyRuleEditDialogProps) {
  const [draft, setDraft] = useState<SafetyRuleDraft>(() =>
    rule ? ruleToDraft(rule) : getBenchmarkDraft(null)
  );
  const [customWmoInput, setCustomWmoInput] = useState('');
  const [customWmoError, setCustomWmoError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SafetyRuleValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!rule) return;
    setDraft(ruleToDraft(rule));
    setCustomWmoInput('');
    setCustomWmoError(null);
    setFieldErrors({});
    setSubmitError(null);
    setIsSaving(false);
  }, [rule]);

  const liveInput = useMemo(() => weatherInfoToSimulationInput(liveWeather), [liveWeather]);

  const draftPreviewEvaluation = useMemo(() => {
    if (!liveInput || !rule) return null;
    const validation = validateSafetyRuleDraft(draft);
    if (!validation.valid || !validation.payload) return null;

    const effectiveCodes = [
      ...MANDATORY_FATAL_WMO_CODES,
      ...draft.supplementalFatalCodes,
    ];

    return evaluateWeatherAgainstRule(
      {
        cautionWaveHeightM: validation.payload.cautionWaveHeightM ?? rule.cautionWaveHeightM,
        maxWaveHeightM: validation.payload.maxWaveHeightM ?? rule.maxWaveHeightM,
        cautionWindSpeedKmh: validation.payload.cautionWindSpeedKmh ?? rule.cautionWindSpeedKmh,
        maxWindSpeedKmh: validation.payload.maxWindSpeedKmh ?? rule.maxWindSpeedKmh,
        maxWindGustKmh: validation.payload.maxWindGustKmh ?? rule.maxWindGustKmh,
        maxOceanCurrentMs: validation.payload.maxOceanCurrentMs ?? rule.maxOceanCurrentMs,
        minVisibilityM: validation.payload.minVisibilityM ?? rule.minVisibilityM,
        effectiveFatalCodes: effectiveCodes,
      },
      liveInput
    );
  }, [draft, liveInput, rule]);

  const extraSelectedCodes = useMemo(() => {
    const commonSet = new Set<number>(COMMON_SUPPLEMENTAL_WMO_CODES);
    return draft.supplementalFatalCodes.filter(code => !commonSet.has(code));
  }, [draft.supplementalFatalCodes]);

  if (!rule) {
    return null;
  }

  const updateField = (key: keyof Omit<SafetyRuleDraft, 'supplementalFatalCodes'>, value: string) => {
    setDraft(prev => ({ ...prev, [key]: value }));
    setFieldErrors(prev => ({ ...prev, [key]: undefined }));
    setSubmitError(null);
  };

  const toggleSupplementalCode = (code: number) => {
    setDraft(prev => {
      const exists = prev.supplementalFatalCodes.includes(code);
      const nextCodes = exists
        ? prev.supplementalFatalCodes.filter(c => c !== code)
        : [...prev.supplementalFatalCodes, code].sort((a, b) => a - b);
      return { ...prev, supplementalFatalCodes: nextCodes };
    });
    setFieldErrors(prev => ({ ...prev, fatalThunderstormCodes: undefined }));
    setSubmitError(null);
  };

  const handleAddCustomWmoCode = () => {
    const trimmed = customWmoInput.trim();
    if (!trimmed) {
      setCustomWmoError('Nhập mã WMO từ 0 đến 99.');
      return;
    }
    if (!/^\d+$/.test(trimmed)) {
      setCustomWmoError('Mã WMO phải là số nguyên.');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 99) {
      setCustomWmoError('Mã WMO hợp lệ nằm trong khoảng 0–99.');
      return;
    }
    if ((MANDATORY_FATAL_WMO_CODES as readonly number[]).includes(parsed)) {
      setCustomWmoError(`Mã ${parsed} đã nằm trong sàn bắt buộc toàn cục.`);
      return;
    }
    if (!draft.supplementalFatalCodes.includes(parsed)) {
      setDraft(prev => ({
        ...prev,
        supplementalFatalCodes: [...prev.supplementalFatalCodes, parsed].sort((a, b) => a - b),
      }));
    }
    setCustomWmoInput('');
    setCustomWmoError(null);
    setSubmitError(null);
  };

  const handleRestoreBenchmark = () => {
    setDraft(getBenchmarkDraft(rule.categorySlug));
    setFieldErrors({});
    setCustomWmoError(null);
    setSubmitError(null);
  };

  const handleSubmit = async () => {
    const validation = validateSafetyRuleDraft(draft);
    if (!validation.valid || !validation.payload) {
      setFieldErrors(validation.errors);
      return;
    }

    if (!hasSafetyRuleChanged(rule, validation.payload)) {
      onClose();
      return;
    }

    setIsSaving(true);
    setSubmitError(null);

    try {
      const updated = await adminSettingService.updateCategorySafetyRule(
        rule.categoryId,
        validation.payload
      );
      onSaved(updated, !rule.isCustom);
    } catch (err) {
      const { message } = getAdminSettingError(err, true);
      setSubmitError(message);
    } finally {
      setIsSaving(false);
    }
  };

  const previewTone =
    draftPreviewEvaluation?.level === 'RED'
      ? 'red'
      : draftPreviewEvaluation?.level === 'YELLOW'
        ? 'yellow'
        : 'green';

  return (
    <AdminDialog
      open={Boolean(rule)}
      className="safety-dialog-wide"
      title={
        rule.isCustom
          ? `Chỉnh sửa ngưỡng an toàn: ${rule.categoryName}`
          : `Thiết lập ngưỡng riêng: ${rule.categoryName}`
      }
      description={`Mã danh mục: ${rule.categorySlug}${rule.isCustom ? ' · Đang dùng cấu hình riêng' : ' · Đang kế thừa chuẩn mặc định'}`}
      onClose={() => !isSaving && onClose()}
      footer={
        <div className="safety-dialog-footer-wrap">
          <AdminButton
            variant="secondary"
            onClick={handleRestoreBenchmark}
            disabled={isSaving}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Khôi phục chuẩn tham chiếu
          </AdminButton>
          <div className="safety-dialog-footer-right">
            <AdminButton
              variant="secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              Hủy bỏ
            </AdminButton>
            <AdminButton
              variant="primary"
              onClick={handleSubmit}
              loading={isSaving}
              disabled={isSaving}
            >
              Lưu thay đổi
            </AdminButton>
          </div>
        </div>
      }
    >
      <form
        className="safety-dialog-sections"
        onSubmit={e => {
          e.preventDefault();
          handleSubmit();
        }}
      >
        {/* Nhóm 1: Chiều cao sóng */}
        <section className="safety-dialog-group" aria-labelledby="safety-group-wave">
          <div className="safety-dialog-group-head">
            <h3 id="safety-group-wave" className="safety-dialog-group-title">
              <Waves size={15} aria-hidden="true" />
              Ngưỡng chiều cao sóng (m)
            </h3>
            <AdminBadge tone="neutral">2 cấp cảnh báo</AdminBadge>
          </div>

          <div className="safety-dialog-2col">
            <div className="safety-field-group">
              <label htmlFor="safety-caution-wave" className="safety-field-label">
                Ngưỡng thận trọng (Vàng)
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-caution-wave"
                  type="number"
                  step="0.05"
                  min="0"
                  max="999.99"
                  value={draft.cautionWaveHeightM}
                  onChange={e => updateField('cautionWaveHeightM', e.target.value)}
                  className={fieldErrors.cautionWaveHeightM ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">m</span>
              </div>
              {fieldErrors.cautionWaveHeightM && (
                <p className="safety-field-error">{fieldErrors.cautionWaveHeightM}</p>
              )}
            </div>

            <div className="safety-field-group">
              <label htmlFor="safety-max-wave" className="safety-field-label">
                Ngưỡng nguy hiểm (Đỏ)
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-max-wave"
                  type="number"
                  step="0.05"
                  min="0"
                  max="999.99"
                  value={draft.maxWaveHeightM}
                  onChange={e => updateField('maxWaveHeightM', e.target.value)}
                  className={fieldErrors.maxWaveHeightM ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">m</span>
              </div>
              {fieldErrors.maxWaveHeightM && (
                <p className="safety-field-error">{fieldErrors.maxWaveHeightM}</p>
              )}
            </div>
          </div>

          <ThresholdPreviewBar
            cautionRaw={draft.cautionWaveHeightM}
            maxRaw={draft.maxWaveHeightM}
            defaultScaleMax={2.5}
            unit="m"
          />
        </section>

        {/* Nhóm 2: Gió duy trì */}
        <section className="safety-dialog-group" aria-labelledby="safety-group-wind">
          <div className="safety-dialog-group-head">
            <h3 id="safety-group-wind" className="safety-dialog-group-title">
              <Wind size={15} aria-hidden="true" />
              Ngưỡng tốc độ gió duy trì (km/h)
            </h3>
            <AdminBadge tone="neutral">2 cấp cảnh báo</AdminBadge>
          </div>

          <div className="safety-dialog-2col">
            <div className="safety-field-group">
              <label htmlFor="safety-caution-wind" className="safety-field-label">
                Ngưỡng thận trọng (Vàng)
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-caution-wind"
                  type="number"
                  step="0.5"
                  min="0"
                  max="999.99"
                  value={draft.cautionWindSpeedKmh}
                  onChange={e => updateField('cautionWindSpeedKmh', e.target.value)}
                  className={fieldErrors.cautionWindSpeedKmh ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">km/h</span>
              </div>
              {fieldErrors.cautionWindSpeedKmh && (
                <p className="safety-field-error">{fieldErrors.cautionWindSpeedKmh}</p>
              )}
            </div>

            <div className="safety-field-group">
              <label htmlFor="safety-max-wind" className="safety-field-label">
                Ngưỡng nguy hiểm (Đỏ)
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-max-wind"
                  type="number"
                  step="0.5"
                  min="0"
                  max="999.99"
                  value={draft.maxWindSpeedKmh}
                  onChange={e => updateField('maxWindSpeedKmh', e.target.value)}
                  className={fieldErrors.maxWindSpeedKmh ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">km/h</span>
              </div>
              {fieldErrors.maxWindSpeedKmh && (
                <p className="safety-field-error">{fieldErrors.maxWindSpeedKmh}</p>
              )}
            </div>
          </div>

          <ThresholdPreviewBar
            cautionRaw={draft.cautionWindSpeedKmh}
            maxRaw={draft.maxWindSpeedKmh}
            defaultScaleMax={55}
            unit="km/h"
          />
        </section>

        {/* Nhóm 3: Giới hạn Đỏ tức thời */}
        <section className="safety-dialog-group" aria-labelledby="safety-group-hard-limits">
          <div className="safety-dialog-group-head">
            <h3 id="safety-group-hard-limits" className="safety-dialog-group-title">
              <Navigation size={15} aria-hidden="true" />
              Giới hạn Đỏ tức thời
            </h3>
            <AdminBadge tone="rose">Vượt ngưỡng chặn ngay</AdminBadge>
          </div>

          <div className="safety-dialog-3col">
            <div className="safety-field-group">
              <label htmlFor="safety-max-gust" className="safety-field-label">
                Gió giật tối đa
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-max-gust"
                  type="number"
                  step="0.5"
                  min="0"
                  max="999.99"
                  value={draft.maxWindGustKmh}
                  onChange={e => updateField('maxWindGustKmh', e.target.value)}
                  className={fieldErrors.maxWindGustKmh ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">km/h</span>
              </div>
              {fieldErrors.maxWindGustKmh ? (
                <p className="safety-field-error">{fieldErrors.maxWindGustKmh}</p>
              ) : (
                <p className="safety-field-hint">Tối thiểu bằng gió duy trì tối đa.</p>
              )}
            </div>

            <div className="safety-field-group">
              <label htmlFor="safety-max-current" className="safety-field-label">
                Dòng hải lưu tối đa
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-max-current"
                  type="number"
                  step="0.05"
                  min="0"
                  max="999.99"
                  value={draft.maxOceanCurrentMs}
                  onChange={e => updateField('maxOceanCurrentMs', e.target.value)}
                  className={fieldErrors.maxOceanCurrentMs ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">m/s</span>
              </div>
              {fieldErrors.maxOceanCurrentMs && (
                <p className="safety-field-error">{fieldErrors.maxOceanCurrentMs}</p>
              )}
            </div>

            <div className="safety-field-group">
              <label htmlFor="safety-min-visibility" className="safety-field-label">
                Tầm nhìn tối thiểu
              </label>
              <div className="safety-input-box">
                <input
                  id="safety-min-visibility"
                  type="number"
                  step="100"
                  min="0"
                  max="99999.99"
                  value={draft.minVisibilityM}
                  onChange={e => updateField('minVisibilityM', e.target.value)}
                  className={fieldErrors.minVisibilityM ? 'is-invalid' : undefined}
                />
                <span className="safety-input-unit" aria-hidden="true">m</span>
              </div>
              {fieldErrors.minVisibilityM ? (
                <p className="safety-field-error">{fieldErrors.minVisibilityM}</p>
              ) : (
                <p className="safety-field-hint">
                  <Eye size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} aria-hidden="true" />
                  Thấp hơn mức này chuyển Đỏ.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Nhóm 4: Mã thời tiết WMO nguy hiểm */}
        <section className="safety-dialog-group" aria-labelledby="safety-group-wmo">
          <div className="safety-dialog-group-head">
            <h3 id="safety-group-wmo" className="safety-dialog-group-title">
              <AlertTriangle size={15} aria-hidden="true" />
              Mã thời tiết nguy hiểm (WMO 0–99)
            </h3>
            <AdminBadge tone="rose">Sàn 95, 96, 99 luôn khóa</AdminBadge>
          </div>

          <div className="safety-wmo-locked-row">
            {MANDATORY_FATAL_WMO_CODES.map(code => (
              <span key={code} className="safety-wmo-locked-chip">
                <Lock size={12} aria-hidden="true" />
                <span>{code} · {WMO_CODE_INFO[code]?.label}</span>
              </span>
            ))}
          </div>
          <p className="safety-field-hint">
            Ba mã dông sét 95, 96, 99 là sàn an toàn toàn cục không thể tắt. Có thể bổ sung thêm mã thời tiết cần chặn riêng cho danh mục này:
          </p>

          <div className="safety-wmo-toggle-grid" role="group" aria-label="Mã WMO bổ sung phổ biến">
            {COMMON_SUPPLEMENTAL_WMO_CODES.map(code => {
              const selected = draft.supplementalFatalCodes.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  className="safety-wmo-toggle-btn"
                  aria-pressed={selected}
                  onClick={() => toggleSupplementalCode(code)}
                >
                  <span>{code} · {WMO_CODE_INFO[code]?.label}</span>
                </button>
              );
            })}
            {extraSelectedCodes.map(code => (
              <button
                key={code}
                type="button"
                className="safety-wmo-toggle-btn"
                aria-pressed={true}
                onClick={() => toggleSupplementalCode(code)}
              >
                <span>Mã WMO {code}</span>
                <X size={12} aria-hidden="true" />
              </button>
            ))}
          </div>

          <div className="safety-wmo-custom-row">
            <input
              type="number"
              min="0"
              max="99"
              step="1"
              className="safety-wmo-custom-input"
              placeholder="Thêm mã (0–99)"
              aria-label="Nhập thêm mã WMO cần chặn (0–99)"
              value={customWmoInput}
              onChange={e => {
                setCustomWmoInput(e.target.value);
                setCustomWmoError(null);
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomWmoCode();
                }
              }}
            />
            <AdminButton variant="secondary" onClick={handleAddCustomWmoCode}>
              <Plus size={14} aria-hidden="true" />
              Thêm mã
            </AdminButton>
            {customWmoError && <p className="safety-field-error">{customWmoError}</p>}
            {fieldErrors.fatalThunderstormCodes && (
              <p className="safety-field-error">{fieldErrors.fatalThunderstormCodes}</p>
            )}
          </div>
        </section>

        {/* Xem trước tác động dựa trên thời tiết hiện tại */}
        <div
          className={`safety-impact-box ${
            draftPreviewEvaluation ? `safety-impact-box--${previewTone}` : ''
          }`}
          role="status"
          aria-live="polite"
        >
          <div className="safety-impact-head">
            <span className="safety-impact-title">
              <ShieldCheck size={15} aria-hidden="true" />
              Đối chiếu nhanh với thời tiết biển Đà Nẵng hiện tại
            </span>
            {draftPreviewEvaluation ? (
              <AdminBadge
                tone={
                  draftPreviewEvaluation.level === 'RED'
                    ? 'rose'
                    : draftPreviewEvaluation.level === 'YELLOW'
                      ? 'amber'
                      : 'teal'
                }
              >
                {draftPreviewEvaluation.label}
              </AdminBadge>
            ) : (
              <AdminBadge tone="neutral">Chưa khả dụng</AdminBadge>
            )}
          </div>

          {draftPreviewEvaluation && liveInput ? (
            <>
              <p className="safety-field-hint">
                Thực tế hiện tại: Sóng {liveInput.waveHeight?.toFixed(2) ?? '—'} m · Gió{' '}
                {liveInput.windSpeed?.toFixed(1) ?? '—'} km/h · Giật{' '}
                {liveInput.windGust?.toFixed(1) ?? '—'} km/h · Hải lưu{' '}
                {liveInput.oceanCurrent?.toFixed(2) ?? '—'} m/s · Tầm nhìn{' '}
                {liveInput.visibility != null ? Math.round(liveInput.visibility) : '—'} m · WMO{' '}
                {liveInput.weatherCode ?? '—'}
              </p>
              <ul className="safety-impact-reasons">
                {draftPreviewEvaluation.reasons.map(reason => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="safety-field-hint">
              {liveWeather
                ? 'Hoàn thiện các trường số hợp lệ để xem trước mức đánh giá.'
                : 'Chưa tải được tín hiệu thời tiết trực tiếp để đối chiếu.'}
            </p>
          )}
        </div>

        <div className="safety-cache-note">
          <Info size={15} aria-hidden="true" />
          <span>
            Khi lưu thay đổi, hệ thống xóa cache quy tắc và áp dụng ngưỡng mới cho các lần đánh giá tiếp theo; các bản đánh giá ca trước đó vẫn giữ dấu vết phiên bản cũ.
          </span>
        </div>

        {submitError && (
          <p className="safety-field-error" role="alert">
            {submitError}
          </p>
        )}
      </form>
    </AdminDialog>
  );
}
