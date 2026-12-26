import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Activity, Cpu, Eye, Gauge, RefreshCw, ShieldAlert, Sparkles, Timer } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { AdminButton, AdminFilterTabs, AdminNotice, AdminPagination } from '../../../components/admin/AdminWorkspace';
import { AdminDialog } from '../../../components/admin/AdminDialog';
import { EChartBox } from '../../../components/common/EChartBox';
import {
  adminAiMonitorService,
  getAdminAiMonitorError,
} from '../../../services/adminAiMonitorService';
import { adminAiService, getAdminAiError } from '../../../services/adminAiService';
import type {
  AiMonitorEvent,
  AiMonitorOverview,
  AiMonitorProbeResponse,
} from '../../../types/adminAiMonitor';
import type {
  AssessmentCase,
  AssessmentCaseStatus,
  PlatformDashboardMetrics,
} from '../../../types/adminAi';
import type { AdminOutletContext } from '../Dashboard/dashboardModel';
import {
  buildLatencyChartOption,
  buildRouteBreakdownOption,
  buildStabilityChartOption,
  buildUsageChartOption,
  formatCompactNumber,
  formatDateTimeShort,
  formatLatency,
  getEventStatusMeta,
  getHealthMeta,
  getRouteLabel,
  getWindowLabel,
} from './aiMonitorModel';
import { formatDisplayCode } from '../../../utils/displayCode';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';
import './AdminAiMonitor.css';

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'SUCCESS', label: 'Thành công' },
  { value: 'FALLBACK', label: 'Dự phòng' },
  { value: 'ERROR', label: 'Lỗi' },
  { value: 'MODERATION_BLOCKED', label: 'Chặn kiểm duyệt' },
  { value: 'QUYET_BUSY', label: 'Quyet bận' },
  { value: 'QUYET_COOLDOWN', label: 'Tạm nghỉ Quyet' },
  { value: 'LOGGED', label: 'Ghi nhận (Audit)' },
];

const EVENTS_PAGE_SIZE = 10;
const AUTO_REFRESH_MS = 30_000;

const CASE_STATUS_TABS: { value: AssessmentCaseStatus; label: string }[] = [
  { value: 'NEEDS_REVIEW', label: 'Cần rà soát' },
  { value: 'NO_RULE_SIGNAL', label: 'Không có tín hiệu' },
  { value: 'REVIEWED', label: 'Đã duyệt' },
  { value: 'DISMISSED', label: 'Đã bỏ qua' },
];

const CASE_STATUS_LABELS: Record<string, string> = {
  NEEDS_REVIEW: 'Cần rà soát',
  NO_RULE_SIGNAL: 'Không có tín hiệu',
  REVIEWED: 'Đã duyệt',
  DISMISSED: 'Đã bỏ qua',
};

const CASE_KIND_LABELS: Record<string, string> = {
  TRANSACTION_RISK: 'Rủi ro giao dịch',
  CONTENT_ASSESSMENT: 'Kiểm duyệt nội dung',
};

const DIGEST_PERIODS: { value: string; label: string }[] = [
  { value: 'THIS_MONTH', label: 'Tháng này' },
  { value: 'LAST_30_DAYS', label: '30 ngày qua' },
  { value: 'TODAY', label: 'Hôm nay' },
];

function money(val?: number | null): string {
  return `${Math.round(Number(val ?? 0)).toLocaleString('vi-VN')} đ`;
}

export function AdminAiMonitor() {
  const outletCtx = useOutletContext<AdminOutletContext | undefined>();
  const windowRange = outletCtx?.aiMonitorWindow ?? '7d';
  const windowLabel = getWindowLabel(windowRange);

  const [overview, setOverview] = useState<AiMonitorOverview | null>(null);
  const [events, setEvents] = useState<AiMonitorEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [routeSearch, setRouteSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [probeResult, setProbeResult] = useState<AiMonitorProbeResponse | null>(null);
  const [probing, setProbing] = useState(false);

  const [digestPeriod, setDigestPeriod] = useState('THIS_MONTH');
  const [digest, setDigest] = useState<PlatformDashboardMetrics | null>(null);
  const [digestLoading, setDigestLoading] = useState(false);

  const [caseStatus, setCaseStatus] = useState<AssessmentCaseStatus>('NEEDS_REVIEW');
  const [cases, setCases] = useState<AssessmentCase[]>([]);
  const [casesLoading, setCasesLoading] = useState(false);
  const [selectedCase, setSelectedCase] = useState<AssessmentCase | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolvingCase, setResolvingCase] = useState(false);

  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [riskOrderId, setRiskOrderId] = useState('');
  const [riskComplaint, setRiskComplaint] = useState('');
  const [creatingRisk, setCreatingRisk] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);

  const loadDigest = useCallback(async (period: string) => {
    setDigestLoading(true);
    try {
      const res = await adminAiService.getExecutiveDigest(period);
      setDigest(res);
    } catch (err) {
      setNotice(`Lỗi tải tóm tắt điều hành: ${getAdminAiError(err)}`);
    } finally {
      setDigestLoading(false);
    }
  }, []);

  const loadCases = useCallback(async (status: AssessmentCaseStatus) => {
    setCasesLoading(true);
    try {
      const list = await adminAiService.listAssessmentCases(status, 50);
      setCases(list);
    } catch (err) {
      setNotice(`Lỗi tải hàng đợi kiểm duyệt AI: ${getAdminAiError(err)}`);
    } finally {
      setCasesLoading(false);
    }
  }, []);

  const handleRunProbe = async (includeCompletion: boolean) => {
    if (probing) return;
    setProbing(true);
    try {
      const res = await adminAiMonitorService.runProbe(includeCompletion);
      setProbeResult(res);
      setNotice(
        res.cached
          ? `Đã dùng kết quả kiểm tra gần nhất (chờ ${res.cooldownSeconds}s cho lần kiểm tra mới).`
          : 'Đã kiểm tra kết nối trực tiếp tới CLI Proxy, Quyet và RAG.',
      );
    } catch (err) {
      setNotice(`Kiểm tra kết nối thất bại: ${getAdminAiMonitorError(err, 'Không thể kết nối tới bộ kiểm tra AI.')}`);
    } finally {
      setProbing(false);
    }
  };

  const handleCreateRiskCase = async () => {
    const trimmedOrderId = riskOrderId.trim();
    if (!trimmedOrderId || creatingRisk) return;
    setCreatingRisk(true);
    try {
      const created = await adminAiService.createRiskCase({
        orderId: trimmedOrderId,
        complaint: riskComplaint.trim() || null,
      });
      setRiskModalOpen(false);
      setRiskOrderId('');
      setRiskComplaint('');
      setNotice(`Đã tạo phân tích rủi ro #${formatDisplayCode(created.id, 'RSK')} (${created.status}).`);
      setCaseStatus(created.status);
      await loadCases(created.status);
    } catch (err) {
      setNotice(`Lỗi tạo phân tích rủi ro: ${getAdminAiError(err)}`);
    } finally {
      setCreatingRisk(false);
    }
  };

  const handleResolveCase = async (resolution: 'REVIEWED' | 'DISMISSED') => {
    if (!selectedCase || resolvingCase) return;
    const trimmedNote = resolveNote.trim();
    if (!trimmedNote) {
      setNotice('Vui lòng nhập ghi chú xử lý trước khi xác nhận.');
      return;
    }
    setResolvingCase(true);
    try {
      const updated = await adminAiService.resolveAssessmentCase(selectedCase.id, {
        resolution,
        note: trimmedNote,
      });
      setSelectedCase(updated);
      setNotice(`Đã cập nhật hồ sơ #${formatDisplayCode(updated.id, 'RSK')} sang ${updated.status}.`);
      await loadCases(caseStatus);
    } catch (err) {
      setNotice(`Lỗi cập nhật hồ sơ: ${getAdminAiError(err)}`);
    } finally {
      setResolvingCase(false);
    }
  };

  const fetchData = useCallback(
    async (background = false) => {
      if (!background) {
        setLoading(true);
      }
      setErrorMessage(null);
      try {
        const [overviewRes, eventsRes] = await Promise.all([
          adminAiMonitorService.getOverview(windowRange),
          adminAiMonitorService.getEvents({
            limit: 100,
            status: statusFilter || undefined,
            route: routeSearch || undefined,
          }),
        ]);
        setOverview(overviewRes);
        setEvents(eventsRes.events ?? []);
      } catch (err) {
        setErrorMessage(getAdminAiMonitorError(err, 'Không thể tải dữ liệu giám sát hệ thống AI.'));
      } finally {
        setLoading(false);
      }
    },
    [windowRange, statusFilter, routeSearch],
  );

  useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  useEffect(() => {
    void loadDigest(digestPeriod);
  }, [digestPeriod, loadDigest]);

  useEffect(() => {
    void loadCases(caseStatus);
  }, [caseStatus, loadCases]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void fetchData(true);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [fetchData]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, routeSearch, windowRange]);

  const usageOption = useMemo(
    () => buildUsageChartOption(overview?.timeseries ?? []),
    [overview?.timeseries],
  );

  const stabilityOption = useMemo(
    () => buildStabilityChartOption(overview?.timeseries ?? []),
    [overview?.timeseries],
  );

  const latencyOption = useMemo(
    () => buildLatencyChartOption(overview?.timeseries ?? []),
    [overview?.timeseries],
  );

  const routeBreakdownOption = useMemo(
    () => buildRouteBreakdownOption(overview?.byRoute ?? {}),
    [overview?.byRoute],
  );

  const hasTimeseries = Boolean(overview && overview.timeseries.length > 0);
  const hasRouteBreakdown = useMemo(
    () => Boolean(overview && Object.values(overview.byRoute ?? {}).some((v) => v > 0)),
    [overview],
  );

  const totalPages = Math.max(1, Math.ceil(events.length / EVENTS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedEvents = useMemo(() => {
    const start = (safePage - 1) * EVENTS_PAGE_SIZE;
    return events.slice(start, start + EVENTS_PAGE_SIZE);
  }, [events, safePage]);

  const blockedOrBusyTotal = overview
    ? overview.kpi.moderationBlockedCount + overview.kpi.quyetBusyCount
    : 0;

  return (
    <main className="ai-monitor-page">
      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />
      {loading && !overview ? (
        <div className="admin-card">
          <AdminState kind="loading" title="Đang tải trạng thái hệ thống AI..." />
        </div>
      ) : errorMessage && !overview ? (
        <div className="admin-card">
          <AdminState
            kind="error"
            title="Không tải được dữ liệu giám sát"
            description={errorMessage}
            action={
              <AdminButton variant="primary" onClick={() => void fetchData(false)}>
                Thử lại
              </AdminButton>
            }
          />
        </div>
      ) : overview ? (
        <>
          {errorMessage && (
            <div className="admin-data-banner" role="alert">
              <span>{errorMessage}</span>
              <button
                type="button"
                className="admin-button--text"
                onClick={() => void fetchData(true)}
              >
                Tải lại
              </button>
            </div>
          )}

          {/* Engine Health & Probe Section */}
          <section className="admin-card ai-monitor-chart-card" aria-label="Tình trạng dịch vụ AI và kiểm tra kết nối">
            <div className="ai-monitor-card-head ai-monitor-card-head--split">
              <h2>
                <Activity size={16} aria-hidden="true" />
                <span>Tình trạng dịch vụ AI &amp; Kiểm tra kết nối trực tiếp</span>
              </h2>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <AdminButton loading={probing} onClick={() => void handleRunProbe(false)}>
                  <RefreshCw size={14} aria-hidden="true" /> Kiểm tra kết nối
                </AdminButton>
                <AdminButton variant="primary" loading={probing} onClick={() => void handleRunProbe(true)}>
                  <Sparkles size={14} aria-hidden="true" /> Thử phản hồi LLM
                </AdminButton>
              </div>
            </div>

            <div className="ai-monitor-health-grid">
              {[
                {
                  name: 'CLI Proxy (LLM)',
                  status: probeResult?.cliProxy.status ?? overview.cliProxy.status,
                  latency: probeResult?.cliProxy.latencyMs ?? overview.cliProxy.latencyMs,
                  detail: probeResult?.cliProxy.detail ?? `${overview.cliProxy.model} · ${overview.cliProxy.detail}`,
                },
                {
                  name: 'Quyet Decision Worker',
                  status: probeResult?.quyet.status ?? overview.quyet.status,
                  latency: probeResult?.quyet.latencyMs ?? overview.quyet.latencyMs,
                  detail: probeResult?.quyet.detail ?? `${overview.quyet.model} (${overview.quyet.compressionMode}) · ${overview.quyet.detail}`,
                },
                {
                  name: 'Knowledge RAG (Postgres)',
                  status: probeResult?.rag.status ?? overview.rag.status,
                  latency: probeResult?.rag.latencyMs ?? null,
                  detail: probeResult?.rag.detail ?? `${overview.rag.documentCount} tài liệu · ${overview.rag.sectionCount} mục`,
                },
                {
                  name: 'Tài nguyên & Hàng đợi',
                  status: overview.resources.needsReviewCases > 0 ? 'DEGRADED' : 'UP',
                  latency: null,
                  detail: `Heap ${overview.resources.jvmHeapUsedMb}/${overview.resources.jvmHeapMaxMb} MB · ${overview.resources.needsReviewCases} ca chờ rà soát`,
                },
              ].map((engine) => {
                const meta = getHealthMeta(engine.status);
                return (
                  <div key={engine.name} className="ai-monitor-health-card">
                    <div className="ai-monitor-health-top">
                      <strong>{engine.name}</strong>
                      <AdminBadge tone={meta.tone}>{meta.label}</AdminBadge>
                    </div>
                    <p className="ai-monitor-health-detail">{engine.detail}</p>
                    <small className="ai-monitor-health-latency">
                      {engine.latency != null ? `Độ trễ: ${formatLatency(engine.latency)}` : 'Đang đồng bộ theo chu kỳ'}
                    </small>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2x2 Charts Grid */}
          <section className="ai-monitor-charts-grid" aria-label="Biểu đồ giám sát AI">
            <article className="admin-card ai-monitor-chart-card">
              <div className="ai-monitor-card-head ai-monitor-card-head--split">
                <h2>
                  <Activity size={16} aria-hidden="true" />
                  <span>Token LLM, Lượt gọi &amp; Chặn tắc nghẽn</span>
                </h2>
                <div className="ai-monitor-chart-pills">
                  <span className="ai-monitor-stat-pill ai-monitor-stat-pill--teal">
                    Lượt gọi {formatCompactNumber(overview.kpi.windowRequests)}
                  </span>
                  <span className="ai-monitor-stat-pill">
                    Token {formatCompactNumber(overview.kpi.totalTokens)}
                  </span>
                  <span className="ai-monitor-stat-pill">
                    Chặn &amp; Tắc nghẽn {formatCompactNumber(blockedOrBusyTotal)}
                  </span>
                </div>
              </div>
              {hasTimeseries ? (
                <EChartBox
                  option={usageOption}
                  className="ai-monitor-chart-canvas"
                  ariaLabel="Biểu đồ Token LLM, Lượt gọi và Chặn tắc nghẽn"
                />
              ) : (
                <AdminState
                  compact
                  kind="empty"
                  title="Chưa có dữ liệu lưu lượng"
                  description="Số liệu lượt gọi, token và chặn tắc nghẽn sẽ hiển thị tại đây."
                />
              )}
            </article>

            <article className="admin-card ai-monitor-chart-card">
              <div className="ai-monitor-card-head ai-monitor-card-head--split">
                <h2>
                  <Gauge size={16} aria-hidden="true" />
                  <span>Độ ổn định hệ thống</span>
                </h2>
                <div className="ai-monitor-chart-pills">
                  <span className="ai-monitor-stat-pill ai-monitor-stat-pill--teal">
                    Ổn định {overview.kpi.successRate}%
                  </span>
                  <span className="ai-monitor-stat-pill">
                    Dự phòng {formatCompactNumber(overview.kpi.fallbackCount)}
                  </span>
                  <span className="ai-monitor-stat-pill">
                    Lỗi {formatCompactNumber(overview.kpi.errorCount)}
                  </span>
                </div>
              </div>
              {hasTimeseries ? (
                <EChartBox
                  option={stabilityOption}
                  className="ai-monitor-chart-canvas"
                  ariaLabel="Biểu đồ độ ổn định hệ thống AI"
                />
              ) : (
                <AdminState
                  compact
                  kind="empty"
                  title="Chưa có dữ liệu ổn định"
                  description="Số liệu ổn định sẽ hiển thị khi có lưu lượng AI."
                />
              )}
            </article>

            <article className="admin-card ai-monitor-chart-card">
              <div className="ai-monitor-card-head ai-monitor-card-head--split">
                <h2>
                  <Timer size={16} aria-hidden="true" />
                  <span>Độ trễ phản hồi AI</span>
                </h2>
                <div className="ai-monitor-chart-pills">
                  <span className="ai-monitor-stat-pill ai-monitor-stat-pill--teal">
                    p50 {formatLatency(overview.kpi.p50LatencyMs)}
                  </span>
                  <span className="ai-monitor-stat-pill">
                    p95 {formatLatency(overview.kpi.p95LatencyMs)}
                  </span>
                  <span className="ai-monitor-stat-pill">
                    TB {formatLatency(overview.kpi.avgLatencyMs)}
                  </span>
                </div>
              </div>
              {hasTimeseries ? (
                <EChartBox
                  option={latencyOption}
                  className="ai-monitor-chart-canvas"
                  ariaLabel="Biểu đồ độ trễ p50, p95 và trung bình AI"
                />
              ) : (
                <AdminState
                  compact
                  kind="empty"
                  title="Chưa có dữ liệu độ trễ"
                  description="Số liệu p50, p95 và trung bình sẽ hiển thị khi có lượt gọi AI."
                />
              )}
            </article>

            <article className="admin-card ai-monitor-chart-card">
              <div className="ai-monitor-card-head ai-monitor-card-head--split">
                <h2>
                  <Cpu size={16} aria-hidden="true" />
                  <span>Phân bố theo kênh &amp; tác vụ AI</span>
                </h2>
                <span className="ai-monitor-stat-pill">Kỳ {windowLabel}</span>
              </div>
              {hasRouteBreakdown ? (
                <EChartBox
                  option={routeBreakdownOption}
                  className="ai-monitor-chart-canvas"
                  ariaLabel="Biểu đồ phân bố lượt gọi theo kênh AI"
                />
              ) : (
                <AdminState
                  compact
                  kind="empty"
                  title="Chưa ghi nhận phân bố tác vụ"
                  description="Số liệu sẽ cập nhật khi có lượt chat, copilot hoặc phân loại Quyet."
                />
              )}
            </article>
          </section>

          {/* Events Table */}
          <section className="admin-card ai-monitor-events-card" aria-label="Nhật ký sự kiện AI">
            <div className="ai-monitor-events-head">
              <div className="ai-monitor-card-head">
                <h2>Nhật ký kỹ thuật AI gần đây</h2>
                <p className="ai-monitor-card-caption">
                  Chỉ lưu metadata kỹ thuật (tối đa 100 bản ghi), không chứa hội thoại hay PII.
                </p>
              </div>

              <div className="ai-monitor-events-filters">
                <select
                  className="ai-monitor-select"
                  aria-label="Lọc theo trạng thái sự kiện"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  {STATUS_FILTERS.map((opt) => (
                    <option key={opt.value || 'all'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  className="ai-monitor-input"
                  aria-label="Lọc theo kênh hoặc tác vụ"
                  placeholder="Lọc kênh (vd: Công cụ, risk)..."
                  value={routeSearch}
                  onChange={(e) => setRouteSearch(e.target.value)}
                />
              </div>
            </div>

            {pagedEvents.length === 0 ? (
              <AdminState
                compact
                kind="empty"
                title="Không có sự kiện khớp bộ lọc"
                description="Thay đổi bộ lọc trạng thái hoặc tên kênh để xem thêm nhật ký."
              />
            ) : (
              <>
                <div className="ai-monitor-table-wrap">
                  <table className="ai-monitor-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Nguồn</th>
                        <th>Kênh / Tác vụ</th>
                        <th>Engine / Model</th>
                        <th>Trạng thái</th>
                        <th>Độ trễ</th>
                        <th>Token</th>
                        <th>Mã lỗi / Khóa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedEvents.map((ev) => {
                        const statusMeta = getEventStatusMeta(ev.status);
                        return (
                          <tr key={ev.id}>
                            <td>{formatDateTimeShort(ev.timestamp)}</td>
                            <td>
                              <span className="ai-monitor-mono">{ev.source}</span>
                            </td>
                            <td>{getRouteLabel(ev.route)}</td>
                            <td>
                              <span className="ai-monitor-mono">
                                {ev.engine}
                                {ev.model ? ` · ${ev.model}` : ''}
                              </span>
                            </td>
                            <td>
                              <AdminBadge tone={statusMeta.tone}>{statusMeta.label}</AdminBadge>
                            </td>
                            <td>{ev.source === 'AUDIT' ? '—' : formatLatency(ev.latencyMs)}</td>
                            <td>
                              {ev.totalTokens > 0
                                ? `${formatCompactNumber(ev.totalTokens)} (${formatCompactNumber(ev.promptTokens)}/${formatCompactNumber(ev.completionTokens)})`
                                : '—'}
                            </td>
                            <td>
                              <span className="ai-monitor-mono">
                                {ev.errorCode || ev.keyMasked || '—'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <AdminPagination
                  currentPage={safePage}
                  totalPages={totalPages}
                  totalRecords={events.length}
                  pageSize={EVENTS_PAGE_SIZE}
                  recordLabel="sự kiện"
                  onPageChange={setCurrentPage}
                />
              </>
            )}
          </section>

          {/* Executive Digest Section */}
          <section className="admin-card ai-monitor-chart-card" aria-label="Tóm tắt điều hành nền tảng">
            <div className="ai-monitor-card-head ai-monitor-card-head--split">
              <h2>
                <Sparkles size={16} aria-hidden="true" />
                <span>Tóm tắt điều hành hệ thống</span>
              </h2>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  className="ai-monitor-select"
                  aria-label="Chọn kỳ tóm tắt điều hành"
                  value={digestPeriod}
                  onChange={(e) => setDigestPeriod(e.target.value)}
                >
                  {DIGEST_PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
                <AdminButton loading={digestLoading} onClick={() => void loadDigest(digestPeriod)}>
                  Cập nhật số liệu
                </AdminButton>
              </div>
            </div>

            {digest ? (
              <>
                <div className="ai-monitor-health-grid">
                  <div className="ai-monitor-health-card">
                    <small className="ai-monitor-health-latency">Tổng GMV</small>
                    <strong style={{ fontSize: 16 }}>{money(digest.totalGmv)}</strong>
                  </div>
                  <div className="ai-monitor-health-card">
                    <small className="ai-monitor-health-latency">Hoa hồng sàn</small>
                    <strong style={{ fontSize: 16 }}>{money(digest.platformCommission)}</strong>
                  </div>
                  <div className="ai-monitor-health-card">
                    <small className="ai-monitor-health-latency">Đơn &amp; Dịch vụ</small>
                    <strong style={{ fontSize: 16 }}>{digest.totalBookings} đơn · {digest.activeServices} dịch vụ</strong>
                  </div>
                  <div className="ai-monitor-health-card">
                    <small className="ai-monitor-health-latency">Đối tác hoạt động</small>
                    <strong style={{ fontSize: 16 }}>{digest.activeVendors} ({digest.criticalVendorsCount} cảnh báo)</strong>
                  </div>
                </div>
                {digest.operationalAlerts?.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {digest.operationalAlerts.map((alertText, idx) => (
                      <div key={idx} className="admin-detail-note" style={{ margin: 0 }}>
                        {alertText}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <AdminState compact kind="loading" title="Đang tổng hợp số liệu điều hành..." />
            )}
          </section>

          {/* Risk & Assessment Cases Section */}
          <section className="admin-card ai-monitor-events-card" aria-label="Hàng đợi kiểm duyệt rủi ro AI">
            <div className="ai-monitor-events-head">
              <div className="ai-monitor-card-head">
                <h2>Hồ sơ đánh giá rủi ro &amp; kiểm duyệt AI</h2>
                <p className="ai-monitor-card-caption">
                  Các giao dịch hoặc nội dung được Quyet chấm điểm và chuyển sang hàng đợi kiểm tra.
                </p>
              </div>
              <div className="ai-monitor-events-filters">
                <AdminButton variant="primary" onClick={() => setRiskModalOpen(true)}>
                  <ShieldAlert size={14} aria-hidden="true" /> Phân tích rủi ro đơn hàng
                </AdminButton>
              </div>
            </div>

            <div style={{ padding: '12px 18px 0' }}>
              <AdminFilterTabs
                label="Lọc hồ sơ đánh giá AI"
                value={caseStatus}
                onChange={(next) => setCaseStatus(next as AssessmentCaseStatus)}
                items={CASE_STATUS_TABS}
              />
            </div>

            {casesLoading ? (
              <AdminState compact kind="loading" title="Đang tải danh sách hồ sơ AI..." />
            ) : cases.length === 0 ? (
              <AdminState
                compact
                kind="empty"
                title="Không có hồ sơ nào trong trạng thái này"
                description="Bấm Phân tích rủi ro đơn hàng để kiểm tra thủ công một đơn nghi ngờ."
              />
            ) : (
              <div className="admin-table-wrap ai-monitor-table-wrap">
                <table className="ai-monitor-table">
                  <thead>
                    <tr>
                      <th>Mã hồ sơ</th>
                      <th>Loại</th>
                      <th>Đối tượng nguồn</th>
                      <th>Trạng thái</th>
                      <th>Thời gian tạo</th>
                      <th>Ghi chú xử lý</th>
                      <th><span className="sr-only">Chi tiết</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {cases.map((item) => (
                      <tr key={item.id}>
                        <td><strong>#{formatDisplayCode(item.id, 'RSK')}</strong></td>
                        <td><span>{CASE_KIND_LABELS[item.kind] ?? item.kind}</span></td>
                        <td><code>#{formatDisplayCode(item.sourceId, 'ORD')}</code></td>
                        <td>
                          <AdminBadge tone={item.status === 'NEEDS_REVIEW' ? 'rose' : item.status === 'REVIEWED' ? 'teal' : 'neutral'}>
                            {CASE_STATUS_LABELS[item.status] ?? item.status}
                          </AdminBadge>
                        </td>
                        <td>{formatDateTimeShort(item.createdAt)}</td>
                        <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.resolutionNote || '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-action-icon-btn"
                            aria-label={`Xem hồ sơ rủi ro #${formatDisplayCode(item.id, 'RSK')}`}
                            onClick={() => {
                              setSelectedCase(item);
                              setResolveNote(item.resolutionNote || '');
                            }}
                          >
                            <Eye size={15} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      <AdminDialog
        open={riskModalOpen}
        onClose={() => setRiskModalOpen(false)}
        variant="modal"
        title="Phân tích rủi ro giao dịch đơn hàng"
        description="Gửi yêu cầu chấm điểm vận tốc giao dịch và mô hình Quyet cho một đơn hàng"
        footer={
          <>
            <AdminButton disabled={creatingRisk} onClick={() => setRiskModalOpen(false)}>
              Hủy bỏ
            </AdminButton>
            <AdminButton
              variant="primary"
              loading={creatingRisk}
              disabled={!riskOrderId.trim()}
              onClick={() => void handleCreateRiskCase()}
            >
              Chạy phân tích
            </AdminButton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="admin-field">
            <span>Mã UUID đơn hàng</span>
            <input
              type="text"
              value={riskOrderId}
              onChange={(e) => setRiskOrderId(e.target.value)}
              placeholder="Ví dụ: 550e8400-e29b-41d4-a716-446655440000"
            />
          </label>
          <label className="admin-field">
            <span>Nội dung khiếu nại / ghi chú bổ sung</span>
            <textarea
              rows={3}
              maxLength={1800}
              value={riskComplaint}
              onChange={(e) => setRiskComplaint(e.target.value)}
              placeholder="Nhập dấu hiệu bất thường cần kiểm tra (tùy chọn)..."
            />
          </label>
        </div>
      </AdminDialog>

      <AdminDialog
        open={Boolean(selectedCase)}
        onClose={() => setSelectedCase(null)}
        variant="drawer"
        title={selectedCase ? `Hồ sơ AI #${formatDisplayCode(selectedCase.id, 'RSK')}` : 'Chi tiết hồ sơ AI'}
        description="Bằng chứng hệ thống, kết quả đánh giá Quyet và ghi chú quyết định của quản trị viên"
        footer={
          selectedCase && (
            <div className="admin-drawer-actions">
              {!selectedCase.resolvedBy && (
                <>
                  <AdminButton
                    variant="primary"
                    loading={resolvingCase}
                    onClick={() => void handleResolveCase('REVIEWED')}
                  >
                    Xác nhận đã rà soát
                  </AdminButton>
                  <AdminButton
                    variant="secondary"
                    loading={resolvingCase}
                    onClick={() => void handleResolveCase('DISMISSED')}
                  >
                    Bỏ qua cảnh báo
                  </AdminButton>
                </>
              )}
              <AdminButton disabled={resolvingCase} onClick={() => setSelectedCase(null)}>
                Đóng
              </AdminButton>
            </div>
          )
        }
      >
        {selectedCase && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <section className="admin-detail-section">
              <dl className="admin-detail-grid">
                <div><dt>Loại hồ sơ</dt><dd>{CASE_KIND_LABELS[selectedCase.kind] ?? selectedCase.kind}</dd></div>
                <div><dt>Trạng thái</dt><dd><AdminBadge tone={selectedCase.status === 'NEEDS_REVIEW' ? 'rose' : 'teal'}>{CASE_STATUS_LABELS[selectedCase.status] ?? selectedCase.status}</AdminBadge></dd></div>
                <div><dt>Nguồn liên kết</dt><dd><code>{selectedCase.sourceId}</code></dd></div>
                <div><dt>Thời gian tạo</dt><dd>{formatDateTimeShort(selectedCase.createdAt)}</dd></div>
              </dl>
            </section>
            <section className="admin-detail-section">
              <h4>Bằng chứng hệ thống ghi nhận</h4>
              <pre style={{ margin: 0, padding: 12, borderRadius: 8, background: '#f8fafc', fontSize: 12, overflowX: 'auto' }}>
                {JSON.stringify(selectedCase.evidence ?? {}, null, 2)}
              </pre>
            </section>
            <section className="admin-detail-section">
              <h4>Phân tích của mô hình AI</h4>
              <pre style={{ margin: 0, padding: 12, borderRadius: 8, background: '#f8fafc', fontSize: 12, overflowX: 'auto' }}>
                {JSON.stringify(selectedCase.decisions ?? {}, null, 2)}
              </pre>
            </section>
            <section className="admin-detail-section">
              <label className="admin-field">
                <span>Ghi chú quyết định của quản trị viên</span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  disabled={Boolean(selectedCase.resolvedBy)}
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  placeholder="Nhập kết luận rà soát hoặc lý do bỏ qua (bắt buộc)..."
                />
              </label>
            </section>
          </div>
        )}
      </AdminDialog>
    </main>
  );
}
