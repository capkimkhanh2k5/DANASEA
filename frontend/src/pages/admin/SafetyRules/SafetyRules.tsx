import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Pencil,
  RotateCcw,
  Search,
  ShieldCheck,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { adminCategoryService } from '../../../services/adminCategoryService';
import {
  adminSettingService,
  getAdminSettingError,
} from '../../../services/adminSettingService';
import { weatherService } from '../../../services/weatherService';
import type { AdminCategoryDto } from '../../../types/adminCategory';
import type {
  CategorySafetyRuleResponse,
  SafetyRulePresetMode,
} from '../../../types/adminSetting';
import type { MarineSafetySummary, WeatherInfoDto } from '../../../types/weather';
import { SafetyRuleEditDialog } from './SafetyRuleEditDialog';
import {
  filterDisplaySafetyRules,
  getThresholdBarSegments,
  MANDATORY_FATAL_WMO_CODES,
  mergeCategoriesWithSafetyRules,
  SAFETY_RULE_BULK_PRESETS,
  type DisplaySafetyRule,
  type SafetyRuleFilter,
} from './safetyRulesModel';
import './SafetyRules.css';

interface LiveWeatherState {
  loading: boolean;
  error: boolean;
  data: WeatherInfoDto | null;
  safety: MarineSafetySummary | null;
}

export function SafetyRules() {
  const [rules, setRules] = useState<CategorySafetyRuleResponse[]>([]);
  const [categories, setCategories] = useState<AdminCategoryDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [liveWeather, setLiveWeather] = useState<LiveWeatherState>({
    loading: true,
    error: false,
    data: null,
    safety: null,
  });

  // Search, filter & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [ruleFilter, setRuleFilter] = useState<SafetyRuleFilter>('ALL');
  const PAGE_SIZE = 8;
  const [currentPage, setCurrentPage] = useState(1);

  // Edit modal, bulk preset dialog & notice
  const [editingRule, setEditingRule] = useState<DisplaySafetyRule | null>(null);
  const [pendingPresetMode, setPendingPresetMode] = useState<SafetyRulePresetMode | null>(null);
  const [isApplyingPreset, setIsApplyingPreset] = useState(false);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRulesData = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const sig = signal || new AbortController().signal;
      const [rulesData, categoriesData] = await Promise.all([
        adminSettingService.getCategorySafetyRules(sig),
        adminCategoryService.getCategories(sig).catch(() => [] as AdminCategoryDto[]),
      ]);
      setRules(rulesData);
      setCategories(categoriesData);
    } catch (err) {
      if (signal?.aborted) return;
      const { message } = getAdminSettingError(err);
      setFetchError(message);
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  const loadLiveWeather = useCallback(async (forceRefresh = false) => {
    setLiveWeather(prev => ({ ...prev, loading: true, error: false }));
    try {
      const data = await weatherService.getCurrentWeather(undefined, undefined, forceRefresh);
      setLiveWeather({
        loading: false,
        error: false,
        data,
        safety: weatherService.evaluateSafety(data),
      });
    } catch {
      setLiveWeather({
        loading: false,
        error: true,
        data: null,
        safety: null,
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadRulesData(controller.signal);
    loadLiveWeather(false);
    return () => controller.abort();
  }, [loadRulesData, loadLiveWeather]);

  const mergedRules = useMemo(
    () => mergeCategoriesWithSafetyRules(categories, rules),
    [categories, rules]
  );

  const customCount = useMemo(
    () => mergedRules.filter(item => item.isCustom).length,
    [mergedRules]
  );
  const inheritedCount = mergedRules.length - customCount;

  const filteredRules = useMemo(
    () => filterDisplaySafetyRules(mergedRules, searchQuery, ruleFilter),
    [mergedRules, searchQuery, ruleFilter]
  );

  const totalPages = Math.max(1, Math.ceil(filteredRules.length / PAGE_SIZE));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedRules = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRules.slice(start, start + PAGE_SIZE);
  }, [filteredRules, currentPage]);

  const handleSavedRule = (updated: CategorySafetyRuleResponse, createdNew: boolean) => {
    setRules(prev => {
      const idx = prev.findIndex(
        item =>
          (updated.id && item.id === updated.id) ||
          (updated.categoryId && item.categoryId === updated.categoryId) ||
          (updated.categorySlug &&
            item.categorySlug?.toLowerCase() === updated.categorySlug.toLowerCase())
      );
      if (idx >= 0) {
        return prev.map((item, i) => (i === idx ? { ...item, ...updated } : item));
      }
      return [...prev, updated];
    });
    const targetName = editingRule?.categoryName || updated.categoryName || updated.categorySlug || 'danh mục';
    setEditingRule(null);
    setNotice(
      createdNew
        ? `Đã thiết lập ngưỡng an toàn riêng cho "${targetName}" và xóa cache hệ thống.`
        : `Đã cập nhật ngưỡng an toàn cho "${targetName}" và xóa cache hệ thống.`
    );
  };

  const handleOpenPresetDialog = (mode: SafetyRulePresetMode) => {
    setPresetError(null);
    setPendingPresetMode(mode);
  };

  const handleConfirmApplyPreset = async () => {
    if (!pendingPresetMode) return;
    setIsApplyingPreset(true);
    setPresetError(null);
    try {
      const updatedList = await adminSettingService.applySafetyRulePreset(pendingPresetMode);
      setRules(updatedList);
      setNotice(SAFETY_RULE_BULK_PRESETS[pendingPresetMode].successMessage);
      setPendingPresetMode(null);
    } catch (err) {
      const { message } = getAdminSettingError(err, true);
      setPresetError(message);
    } finally {
      setIsApplyingPreset(false);
    }
  };

  const filterTabItems = useMemo(
    () => [
      { value: 'ALL', label: 'Tất cả danh mục', count: mergedRules.length },
      { value: 'CUSTOM', label: 'Đã tùy chỉnh', count: customCount },
      { value: 'INHERITED', label: 'Kế thừa mặc định', count: inheritedCount },
    ],
    [mergedRules.length, customCount, inheritedCount]
  );

  const liveToneClass =
    liveWeather.safety?.level === 'RED'
      ? 'safety-live-status--red'
      : liveWeather.safety?.level === 'YELLOW'
        ? 'safety-live-status--yellow'
        : liveWeather.safety?.level === 'GREEN'
          ? 'safety-live-status--green'
          : 'safety-live-status--neutral';

  return (
    <main className="admin-workspace-page admin-safety-rules-page" aria-label="Trang cài đặt an toàn thời tiết">
      {isLoading ? (
        <AdminState kind="loading" title="Đang tải quy tắc an toàn thời tiết biển…" />
      ) : fetchError ? (
        <AdminState
          kind="error"
          title="Không thể tải bảng quy tắc an toàn thời tiết"
          description={fetchError}
          action={
            <AdminButton variant="secondary" onClick={() => loadRulesData()}>
              Thử tải lại
            </AdminButton>
          }
        />
      ) : mergedRules.length === 0 ? (
        <AdminState
          kind="empty"
          title="Chưa có danh mục hoặc quy tắc an toàn nào"
          description="Hệ thống chưa tìm thấy danh mục dịch vụ hoặc bộ ngưỡng tham chiếu."
          action={
            <AdminButton variant="primary" onClick={() => loadRulesData()}>
              Tải lại dữ liệu
            </AdminButton>
          }
        />
      ) : (
        <div className="safety-page-stack">
          {/* KHỐI 1A: DẢI THỜI TIẾT BIỂN THỰC TẾ */}
          <section className="safety-live-banner" aria-label="Tình hình thời tiết biển Đà Nẵng hiện tại">
            <div className="safety-live-main">
              {liveWeather.loading ? (
                <span className="safety-live-status safety-live-status--neutral">
                  <Waves size={14} aria-hidden="true" />
                  Đang đọc dữ liệu biển Sơn Trà…
                </span>
              ) : liveWeather.error || !liveWeather.data || !liveWeather.safety ? (
                <span className="safety-live-status safety-live-status--neutral">
                  <AlertTriangle size={14} aria-hidden="true" />
                  Chưa có tín hiệu thời tiết trực tiếp
                </span>
              ) : (
                <>
                  <span className={`safety-live-status ${liveToneClass}`}>
                    {liveWeather.safety.level === 'GREEN' ? (
                      <ShieldCheck size={14} aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={14} aria-hidden="true" />
                    )}
                    {liveWeather.safety.statusLabel}
                  </span>
                  <span className="safety-live-location">Biển Sơn Trà · Đà Nẵng</span>
                  <div className="safety-live-metrics">
                    <span className="safety-live-metric-chip">
                      <Waves size={13} aria-hidden="true" />
                      Sóng <strong>{liveWeather.data.marine?.waveHeight?.toFixed(2) ?? '—'} m</strong>
                    </span>
                    <span className="safety-live-metric-chip">
                      <Wind size={13} aria-hidden="true" />
                      Gió <strong>{liveWeather.data.weather?.windSpeed?.toFixed(1) ?? '—'} km/h</strong>
                    </span>
                    <span className="safety-live-metric-chip">
                      Giật <strong>{liveWeather.data.weather?.windGust?.toFixed(1) ?? '—'} km/h</strong>
                    </span>
                    <span className="safety-live-metric-chip">
                      Hải lưu <strong>{liveWeather.data.marine?.oceanCurrentVelocity?.toFixed(2) ?? '—'} m/s</strong>
                    </span>
                    <span className="safety-live-metric-chip">
                      Tầm nhìn{' '}
                      <strong>
                        {liveWeather.data.weather?.visibility != null
                          ? `${Math.round(liveWeather.data.weather.visibility)} m`
                          : '—'}
                      </strong>
                    </span>
                    <span className="safety-live-metric-chip">
                      WMO <strong>{liveWeather.data.weather?.weatherCode ?? '—'}</strong>
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="safety-live-actions">
              <AdminButton
                variant="primary"
                className="safety-action-compact"
                onClick={() => handleOpenPresetDialog('MAX_OPEN_BOOKING')}
              >
                <ShieldCheck size={14} aria-hidden="true" />
                Tối đa
              </AdminButton>
              <AdminButton
                variant="secondary"
                className="safety-action-compact"
                onClick={() => handleOpenPresetDialog('DEFAULT_BENCHMARK')}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Khôi phục chuẩn
              </AdminButton>
            </div>
          </section>

          {/* MA TRẬN NGƯỠNG AN TOÀN THEO DANH MỤC */}
          <section className="safety-matrix-section" aria-labelledby="safety-matrix-heading">
            <div className="safety-matrix-header">
              <h2 id="safety-matrix-heading" className="safety-matrix-title">
                Ma trận ngưỡng an toàn theo danh mục
              </h2>

              <div className="safety-matrix-search-wrap" role="search">
                <div className="admin-search-field" style={{ maxWidth: 'none' }}>
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Tìm theo tên danh mục, slug hoặc mã WMO…"
                    value={searchQuery}
                    onChange={e => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Tìm kiếm quy tắc an toàn theo danh mục"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="safety-search-clear-btn"
                      onClick={() => {
                        setSearchQuery('');
                        setCurrentPage(1);
                      }}
                      aria-label="Xóa từ khóa tìm kiếm"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <AdminFilterTabs
              label="Lọc danh mục theo nguồn quy tắc"
              value={ruleFilter}
              items={filterTabItems}
              onChange={val => {
                setRuleFilter(val as SafetyRuleFilter);
                setCurrentPage(1);
              }}
            />

            {filteredRules.length === 0 ? (
              <AdminState
                compact
                kind="empty"
                title="Không tìm thấy danh mục phù hợp"
                description="Không có danh mục nào khớp với bộ lọc hoặc từ khóa tìm kiếm hiện tại."
                action={
                  <AdminButton
                    variant="secondary"
                    onClick={() => {
                      setSearchQuery('');
                      setRuleFilter('ALL');
                      setCurrentPage(1);
                    }}
                  >
                    Đặt lại bộ lọc
                  </AdminButton>
                }
              />
            ) : (
              <div className="admin-table-responsive">
                <table className="safety-matrix-table" aria-label="Bảng ngưỡng an toàn thời tiết theo danh mục">
                  <thead>
                    <tr>
                      <th scope="col">Danh mục</th>
                      <th scope="col">Chiều cao sóng (Vàng / Đỏ)</th>
                      <th scope="col">Gió duy trì (Vàng / Đỏ)</th>
                      <th scope="col">Gió giật tối đa</th>
                      <th scope="col">Hải lưu &amp; Tầm nhìn</th>
                      <th scope="col">Mã WMO chặn</th>
                      <th scope="col" className="safety-col-source">Nguồn</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedRules.map(rule => {
                      const waveBars = getThresholdBarSegments(
                        rule.cautionWaveHeightM,
                        rule.maxWaveHeightM,
                        2.5
                      );
                      const windBars = getThresholdBarSegments(
                        rule.cautionWindSpeedKmh,
                        rule.maxWindSpeedKmh,
                        55
                      );

                      return (
                        <tr key={rule.categoryId}>
                          <td>
                            <div className="safety-cat-cell">
                              <span className="safety-cat-name">{rule.categoryName}</span>
                              <span className="safety-cat-slug">{rule.categorySlug}</span>
                            </div>
                          </td>

                          <td>
                            <div className="safety-threshold-cell">
                              <div className="safety-threshold-nums">
                                <span className="safety-num-caution">
                                  {rule.cautionWaveHeightM.toFixed(2)} m
                                </span>
                                <span className="safety-num-sep">/</span>
                                <span className="safety-num-danger">
                                  {rule.maxWaveHeightM.toFixed(2)} m
                                </span>
                              </div>
                              <div className="safety-bar-track" aria-hidden="true">
                                <span
                                  className="safety-bar-green"
                                  style={{ width: `${waveBars.greenPct}%` }}
                                />
                                <span
                                  className="safety-bar-yellow"
                                  style={{ width: `${waveBars.yellowPct}%` }}
                                />
                                <span
                                  className="safety-bar-red"
                                  style={{ width: `${waveBars.redPct}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          <td>
                            <div className="safety-threshold-cell">
                              <div className="safety-threshold-nums">
                                <span className="safety-num-caution">
                                  {rule.cautionWindSpeedKmh.toFixed(1)}
                                </span>
                                <span className="safety-num-sep">/</span>
                                <span className="safety-num-danger">
                                  {rule.maxWindSpeedKmh.toFixed(1)} km/h
                                </span>
                              </div>
                              <div className="safety-bar-track" aria-hidden="true">
                                <span
                                  className="safety-bar-green"
                                  style={{ width: `${windBars.greenPct}%` }}
                                />
                                <span
                                  className="safety-bar-yellow"
                                  style={{ width: `${windBars.yellowPct}%` }}
                                />
                                <span
                                  className="safety-bar-red"
                                  style={{ width: `${windBars.redPct}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          <td>
                            <span className="safety-single-metric">
                              {rule.maxWindGustKmh.toFixed(1)} km/h
                            </span>
                          </td>

                          <td>
                            <span className="safety-single-metric">
                              ≤ {rule.maxOceanCurrentMs.toFixed(2)} m/s
                            </span>
                            <span className="safety-sub-metric">
                              Tầm nhìn ≥ {Math.round(rule.minVisibilityM)} m
                            </span>
                          </td>

                          <td>
                            <div className="safety-wmo-chips">
                              {MANDATORY_FATAL_WMO_CODES.map(code => (
                                <span
                                  key={code}
                                  className="safety-wmo-chip safety-wmo-chip--mandatory"
                                >
                                  {code}
                                </span>
                              ))}
                              {rule.supplementalFatalCodes.map(code => (
                                <span
                                  key={code}
                                  className="safety-wmo-chip safety-wmo-chip--extra"
                                >
                                  +{code}
                                </span>
                              ))}
                            </div>
                          </td>

                          <td className="safety-col-source">
                            <div className="safety-status-stack">
                              <AdminBadge tone={rule.isCustom ? 'teal' : 'neutral'}>
                                {rule.isCustom
                                  ? 'Riêng'
                                  : rule.hasBenchmark
                                    ? 'Chuẩn'
                                    : 'Mặc định'}
                              </AdminBadge>
                            </div>
                          </td>

                          <td>
                            <button
                              type="button"
                              className={`safety-edit-btn ${
                                rule.isCustom ? '' : 'safety-edit-btn--setup'
                              }`}
                              onClick={() => setEditingRule(rule)}
                              aria-label={`${rule.isCustom ? 'Chỉnh sửa' : 'Thiết lập'} ngưỡng an toàn cho ${rule.categoryName}`}
                            >
                              <Pencil size={13} aria-hidden="true" />
                              <span>{rule.isCustom ? 'Sửa' : 'Thiết lập'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <AdminPagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalRecords={filteredRules.length}
              pageSize={PAGE_SIZE}
              recordLabel="danh mục"
              onPageChange={setCurrentPage}
              hideOnSinglePage={false}
            />
          </section>
        </div>
      )}

      <SafetyRuleEditDialog
        rule={editingRule}
        liveWeather={liveWeather.data}
        onClose={() => setEditingRule(null)}
        onSaved={handleSavedRule}
      />

      {pendingPresetMode && (
        <AdminDialog
          open={Boolean(pendingPresetMode)}
          title={SAFETY_RULE_BULK_PRESETS[pendingPresetMode].dialogTitle}
          description={`Áp dụng đồng thời cho toàn bộ ${mergedRules.length} danh mục dịch vụ hiện có.`}
          onClose={() => !isApplyingPreset && setPendingPresetMode(null)}
          footer={
            <>
              <AdminButton
                variant="secondary"
                onClick={() => setPendingPresetMode(null)}
                disabled={isApplyingPreset}
              >
                Hủy bỏ
              </AdminButton>
              <AdminButton
                variant={pendingPresetMode === 'MAX_OPEN_BOOKING' ? 'primary' : 'secondary'}
                onClick={handleConfirmApplyPreset}
                loading={isApplyingPreset}
                disabled={isApplyingPreset}
              >
                {SAFETY_RULE_BULK_PRESETS[pendingPresetMode].confirmLabel}
              </AdminButton>
            </>
          }
        >
          <div className="safety-preset-confirm-body">
            <p className="safety-preset-confirm-desc">
              {SAFETY_RULE_BULK_PRESETS[pendingPresetMode].description}
            </p>
            <div className="safety-preset-summary-box">
              <span className="safety-preset-summary-label">Bộ thông số sẽ áp dụng:</span>
              <span className="safety-preset-summary-text">
                {SAFETY_RULE_BULK_PRESETS[pendingPresetMode].thresholdSummary}
              </span>
            </div>
            {presetError && (
              <p className="safety-field-error" role="alert">
                {presetError}
              </p>
            )}
          </div>
        </AdminDialog>
      )}

      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />
    </main>
  );
}
export default SafetyRules;
