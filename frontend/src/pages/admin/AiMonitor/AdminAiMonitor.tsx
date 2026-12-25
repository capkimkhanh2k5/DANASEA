import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  Database,
  Gauge,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Timer,
  Wifi,
} from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import {
  AdminButton,
  AdminFilterTabs,
  AdminNotice,
  AdminPagination,
} from '../../../components/admin/AdminWorkspace';
import { EChartBox } from '../../../components/common/EChartBox';
import {
  adminAiMonitorService,
  getAdminAiMonitorError,
} from '../../../services/adminAiMonitorService';
import type {
  AiMonitorEvent,
  AiMonitorOverview,
  AiMonitorProbeResponse,
  MonitorWindow,
} from '../../../types/adminAiMonitor';
import {
  buildRouteBreakdownOption,
  buildTrafficChartOption,
  formatCompactNumber,
  formatDateTimeShort,
  formatLatency,
  getEventStatusMeta,
  getHealthMeta,
  getRouteLabel,
} from './aiMonitorModel';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';
import './AdminAiMonitor.css';

const WINDOW_ITEMS: { value: MonitorWindow; label: string }[] = [
  { value: '1h', label: '1 giờ' },
  { value: '24h', label: '24 giờ' },
  { value: '7d', label: '7 ngày' },
];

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
const AUTO_REFRESH_MS = 15_000;

function progressBarClass(ratio: number): string {
  if (ratio >= 0.85) return 'ai-monitor-progress-fill ai-monitor-progress-fill--danger';
  if (ratio >= 0.65) return 'ai-monitor-progress-fill ai-monitor-progress-fill--warn';
  return 'ai-monitor-progress-fill';
}

export function AdminAiMonitor() {
  const [windowRange, setWindowRange] = useState<MonitorWindow>('24h');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [overview, setOverview] = useState<AiMonitorOverview | null>(null);
  const [events, setEvents] = useState<AiMonitorEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<AiMonitorProbeResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [routeSearch, setRouteSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const fetchData = useCallback(
    async (background = false) => {
      if (background) {
        setRefreshing(true);
      } else {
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
        setRefreshing(false);
      }
    },
    [windowRange, statusFilter, routeSearch],
  );

  useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = window.setInterval(() => {
      void fetchData(true);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, fetchData]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, routeSearch, windowRange]);

  const handleProbe = async () => {
    setProbing(true);
    setNotice(null);
    try {
      const result = await adminAiMonitorService.runProbe(false);
      setProbeResult(result);
      setNotice(
        result.cached
          ? `Sử dụng kết quả kiểm tra gần nhất (chống spam ${result.cooldownSeconds}s).`
          : 'Đã kiểm tra kết nối trực tiếp tới CLI Proxy, Quyet Worker và RAG FTS.',
      );
      await fetchData(true);
    } catch (err) {
      setErrorMessage(getAdminAiMonitorError(err, 'Kiểm tra kết nối AI thất bại.'));
    } finally {
      setProbing(false);
    }
  };

  const trafficOption = useMemo(
    () => buildTrafficChartOption(overview?.timeseries ?? []),
    [overview?.timeseries],
  );

  const routeBreakdownOption = useMemo(
    () => buildRouteBreakdownOption(overview?.byRoute ?? {}),
    [overview?.byRoute],
  );

  const hasTrafficInWindow = Boolean(overview && overview.kpi.windowRequests > 0);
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

  const cliMeta = overview ? getHealthMeta(overview.cliProxy.status) : null;
  const quyetMeta = overview ? getHealthMeta(overview.quyet.status) : null;
  const ragMeta = overview ? getHealthMeta(overview.rag.status) : null;

  const semaphoreRatio =
    overview && overview.resources.maxConcurrentRequests > 0
      ? overview.resources.activeConcurrentRequests / overview.resources.maxConcurrentRequests
      : 0;
  const heapRatio = overview ? overview.resources.jvmHeapUsagePercent / 100 : 0;

  return (
    <main className="ai-monitor-page">
      <section className="ai-monitor-toolbar" aria-label="Điều khiển giám sát AI">
        <div className="ai-monitor-toolbar-left">
          <AdminFilterTabs
            label="Chọn khoảng thời gian"
            value={windowRange}
            items={WINDOW_ITEMS}
            onChange={(val) => setWindowRange(val as MonitorWindow)}
          />
          {overview && (
            <span className="ai-monitor-updated-at">
              Cập nhật: {formatDateTimeShort(overview.generatedAt)}
            </span>
          )}
        </div>

        <div className="ai-monitor-toolbar-right">
          <button
            type="button"
            className="ai-monitor-toggle-btn"
            aria-pressed={autoRefresh}
            aria-label="Bật tắt tự động làm mới mỗi 15 giây"
            onClick={() => setAutoRefresh((prev) => !prev)}
          >
            <Timer size={15} aria-hidden="true" />
            <span>Tự làm mới 15s: {autoRefresh ? 'Bật' : 'Tắt'}</span>
          </button>

          <AdminButton
            loading={refreshing}
            onClick={() => void fetchData(true)}
            aria-label="Làm mới số liệu"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>Làm mới</span>
          </AdminButton>

          <AdminButton
            variant="primary"
            loading={probing}
            onClick={() => void handleProbe()}
            aria-label="Kiểm tra kết nối AI ngay"
          >
            <Wifi size={15} aria-hidden="true" />
            <span>Kiểm tra kết nối AI</span>
          </AdminButton>
        </div>
      </section>

      <AdminNotice message={notice} onDismiss={() => setNotice(null)} />

      {probeResult && (
        <section className="admin-card ai-monitor-probe-panel" aria-label="Kết quả kiểm tra trực tiếp">
          <div className="ai-monitor-probe-head">
            <h2>
              <Wifi size={16} aria-hidden="true" />
              <span>Kết quả kiểm tra kết nối trực tiếp ({formatDateTimeShort(probeResult.probedAt)})</span>
            </h2>
            <AdminBadge tone={probeResult.cached ? 'neutral' : 'teal'}>
              {probeResult.cached ? `Cache (${probeResult.cooldownSeconds}s)` : 'Đo mới'}
            </AdminBadge>
          </div>
          <div className="ai-monitor-probe-grid">
            {[
              { name: 'CLI Proxy LLM', item: probeResult.cliProxy },
              { name: 'Quyet Worker', item: probeResult.quyet },
              { name: 'RAG PostgreSQL FTS', item: probeResult.rag },
            ].map(({ name, item }) => {
              const meta = getHealthMeta(item.status);
              return (
                <div key={name} className="ai-monitor-probe-item">
                  <div className="ai-monitor-probe-top">
                    <span>{name}</span>
                    <AdminBadge tone={meta.tone}>{meta.label}</AdminBadge>
                  </div>
                  <p className="ai-monitor-probe-detail">{item.detail}</p>
                  <span className="ai-monitor-probe-latency">
                    Độ trễ đo: {formatLatency(item.latencyMs)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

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

          {/* 4 Health & Resource Cards */}
          <section className="ai-monitor-health-grid" aria-label="Tình trạng thành phần AI">
            <article className="admin-card ai-monitor-health-card">
              <div className="ai-monitor-health-head">
                <div className="ai-monitor-health-title">
                  <span className="ai-monitor-health-icon">
                    <Sparkles size={17} aria-hidden="true" />
                  </span>
                  <h2>CLI Proxy LLM</h2>
                </div>
                {cliMeta && <AdminBadge tone={cliMeta.tone}>{cliMeta.label}</AdminBadge>}
              </div>
              <ul className="ai-monitor-meta-list">
                <li className="ai-monitor-meta-row">
                  <span>Model chính</span>
                  <strong>{overview.cliProxy.model}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Dự phòng</span>
                  <strong>{overview.cliProxy.fallbackModel}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Độ trễ /models</span>
                  <strong>{formatLatency(overview.cliProxy.latencyMs)}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Điểm cuối</span>
                  <strong className="ai-monitor-mono">{overview.cliProxy.baseUrlMasked || '—'}</strong>
                </li>
              </ul>
              <p className="ai-monitor-health-note">{overview.cliProxy.detail}</p>
            </article>

            <article className="admin-card ai-monitor-health-card">
              <div className="ai-monitor-health-head">
                <div className="ai-monitor-health-title">
                  <span className="ai-monitor-health-icon">
                    <Cpu size={17} aria-hidden="true" />
                  </span>
                  <h2>Quyet Worker</h2>
                </div>
                {quyetMeta && <AdminBadge tone={quyetMeta.tone}>{quyetMeta.label}</AdminBadge>}
              </div>
              <ul className="ai-monitor-meta-list">
                <li className="ai-monitor-meta-row">
                  <span>Chế độ nén RAM</span>
                  <strong>{overview.quyet.compressionMode}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Cooldown</span>
                  <strong>{overview.quyet.inCooldown ? 'Đang tạm nghỉ' : 'Bình thường'}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Lỗi liên tiếp</span>
                  <strong>{overview.quyet.consecutiveFailures}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Độ trễ /health</span>
                  <strong>{formatLatency(overview.quyet.latencyMs)}</strong>
                </li>
              </ul>
              <p className="ai-monitor-health-note">{overview.quyet.detail}</p>
            </article>

            <article className="admin-card ai-monitor-health-card">
              <div className="ai-monitor-health-head">
                <div className="ai-monitor-health-title">
                  <span className="ai-monitor-health-icon">
                    <Database size={17} aria-hidden="true" />
                  </span>
                  <h2>RAG PostgreSQL FTS</h2>
                </div>
                {ragMeta && <AdminBadge tone={ragMeta.tone}>{ragMeta.label}</AdminBadge>}
              </div>
              <ul className="ai-monitor-meta-list">
                <li className="ai-monitor-meta-row">
                  <span>Tài liệu / Mục</span>
                  <strong>
                    {formatCompactNumber(overview.rag.documentCount)} /{' '}
                    {formatCompactNumber(overview.rag.sectionCount)}
                  </strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Phiên bản corpus</span>
                  <strong className="ai-monitor-mono">{overview.rag.corpusVersion || '—'}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Đồng bộ cuối</span>
                  <strong>{formatDateTimeShort(overview.rag.lastSyncedAt)}</strong>
                </li>
                <li className="ai-monitor-meta-row">
                  <span>Timeout truy vấn</span>
                  <strong>{overview.rag.retrievalTimeoutMs} ms</strong>
                </li>
              </ul>
              <p className="ai-monitor-health-note">
                Cổng bật: Customer {overview.rag.customerEnabled ? 'Bật' : 'Tắt'} · Vendor{' '}
                {overview.rag.vendorEnabled ? 'Bật' : 'Tắt'} · Admin{' '}
                {overview.rag.adminEnabled ? 'Bật' : 'Tắt'}
              </p>
            </article>

            <article className="admin-card ai-monitor-health-card">
              <div className="ai-monitor-health-head">
                <div className="ai-monitor-health-title">
                  <span className="ai-monitor-health-icon">
                    <Server size={17} aria-hidden="true" />
                  </span>
                  <h2>Tài nguyên &amp; Hàng đợi</h2>
                </div>
                <AdminBadge tone={overview.resources.needsReviewCases > 0 ? 'amber' : 'teal'}>
                  {formatCompactNumber(overview.resources.needsReviewCases)} chờ duyệt
                </AdminBadge>
              </div>
              <div className="ai-monitor-meta-list">
                <div className="ai-monitor-progress-block">
                  <div className="ai-monitor-meta-row">
                    <span>Luồng suy luận AI</span>
                    <strong>
                      {overview.resources.activeConcurrentRequests} /{' '}
                      {overview.resources.maxConcurrentRequests}
                    </strong>
                  </div>
                  <div className="ai-monitor-progress-track">
                    <div
                      className={progressBarClass(semaphoreRatio)}
                      style={{ width: `${Math.min(100, Math.round(semaphoreRatio * 100))}%` }}
                    />
                  </div>
                </div>

                <div className="ai-monitor-progress-block">
                  <div className="ai-monitor-meta-row">
                    <span>JVM Heap Backend</span>
                    <strong>
                      {overview.resources.jvmHeapUsedMb} / {overview.resources.jvmHeapMaxMb} MB (
                      {overview.resources.jvmHeapUsagePercent}%)
                    </strong>
                  </div>
                  <div className="ai-monitor-progress-track">
                    <div
                      className={progressBarClass(heapRatio)}
                      style={{ width: `${Math.min(100, Math.round(heapRatio * 100))}%` }}
                    />
                  </div>
                </div>

                <div className="ai-monitor-meta-row">
                  <span>Hồ sơ NEEDS_REVIEW</span>
                  <strong>
                    {formatCompactNumber(overview.resources.needsReviewCases)} /{' '}
                    {formatCompactNumber(overview.resources.totalAssessmentCases)}
                  </strong>
                </div>
                <div className="ai-monitor-meta-row">
                  <span>Audit log (24h)</span>
                  <strong>{formatCompactNumber(overview.resources.recentAuditLogs24h)}</strong>
                </div>
              </div>
            </article>
          </section>

          {/* 5 KPI Cards */}
          <section className="ai-monitor-kpi-grid" aria-label="Chỉ số vận hành AI">
            <div className="admin-card ai-monitor-kpi-card">
              <div className="ai-monitor-kpi-label">
                <span>Lượt gọi ({overview.window})</span>
                <Activity size={15} aria-hidden="true" />
              </div>
              <strong className="ai-monitor-kpi-value">
                {formatCompactNumber(overview.kpi.windowRequests)}
              </strong>
              <p className="ai-monitor-kpi-sub">
                Tích lũy từ lúc khởi động: {formatCompactNumber(overview.kpi.lifetimeRequests)}
              </p>
            </div>

            <div className="admin-card ai-monitor-kpi-card">
              <div className="ai-monitor-kpi-label">
                <span>Tỷ lệ ổn định</span>
                <Gauge size={15} aria-hidden="true" />
              </div>
              <strong className="ai-monitor-kpi-value">{overview.kpi.successRate}%</strong>
              <p className="ai-monitor-kpi-sub">
                Lỗi: {formatCompactNumber(overview.kpi.errorCount)} · Dự phòng:{' '}
                {formatCompactNumber(overview.kpi.fallbackCount)}
              </p>
            </div>

            <div className="admin-card ai-monitor-kpi-card">
              <div className="ai-monitor-kpi-label">
                <span>Độ trễ p50 / p95</span>
                <Timer size={15} aria-hidden="true" />
              </div>
              <strong className="ai-monitor-kpi-value">
                {formatLatency(overview.kpi.p50LatencyMs)} / {formatLatency(overview.kpi.p95LatencyMs)}
              </strong>
              <p className="ai-monitor-kpi-sub">
                Trung bình: {formatLatency(overview.kpi.avgLatencyMs)}
              </p>
            </div>

            <div className="admin-card ai-monitor-kpi-card">
              <div className="ai-monitor-kpi-label">
                <span>Token LLM ({overview.window})</span>
                <Sparkles size={15} aria-hidden="true" />
              </div>
              <strong className="ai-monitor-kpi-value">
                {formatCompactNumber(overview.kpi.totalTokens)}
              </strong>
              <p className="ai-monitor-kpi-sub">
                In: {formatCompactNumber(overview.kpi.promptTokens)} · Out:{' '}
                {formatCompactNumber(overview.kpi.completionTokens)}
              </p>
            </div>

            <div className="admin-card ai-monitor-kpi-card">
              <div className="ai-monitor-kpi-label">
                <span>Chặn &amp; Tắc nghẽn</span>
                <ShieldAlert size={15} aria-hidden="true" />
              </div>
              <strong className="ai-monitor-kpi-value">
                {formatCompactNumber(
                  overview.kpi.moderationBlockedCount + overview.kpi.quyetBusyCount,
                )}
              </strong>
              <p className="ai-monitor-kpi-sub">
                Kiểm duyệt: {formatCompactNumber(overview.kpi.moderationBlockedCount)} · Quyet bận:{' '}
                {formatCompactNumber(overview.kpi.quyetBusyCount)}
              </p>
            </div>
          </section>

          {/* Charts */}
          <section className="ai-monitor-charts-grid" aria-label="Biểu đồ lưu lượng AI">
            <article className="admin-card ai-monitor-chart-card">
              <div className="ai-monitor-card-head">
                <h2>
                  <Activity size={16} aria-hidden="true" />
                  <span>Lưu lượng &amp; Sự cố theo thời gian</span>
                </h2>
                <p className="ai-monitor-card-caption">
                  Số lượt gọi, dự phòng và lỗi trong cửa sổ {overview.window}.
                </p>
              </div>
              {hasTrafficInWindow ? (
                <EChartBox
                  option={trafficOption}
                  className="ai-monitor-chart-canvas"
                  ariaLabel="Biểu đồ lưu lượng và lỗi AI theo thời gian"
                />
              ) : (
                <AdminState
                  compact
                  kind="empty"
                  title="Chưa có lưu lượng AI trong cửa sổ này"
                  description="Số liệu sẽ tự động cập nhật khi có lượt chat, copilot hoặc phân loại Quyet."
                />
              )}
            </article>

            <article className="admin-card ai-monitor-chart-card">
              <div className="ai-monitor-card-head">
                <h2>
                  <Cpu size={16} aria-hidden="true" />
                  <span>Phân bố theo kênh &amp; tác vụ AI</span>
                </h2>
                <p className="ai-monitor-card-caption">
                  Nhóm kênh và tác vụ phát sinh nhiều yêu cầu nhất.
                </p>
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
                  description="Thử gọi trợ lý AI hoặc kiểm tra kết nối để khởi tạo dữ liệu thống kê."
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
                  Chỉ hiển thị metadata kỹ thuật (tối đa 100 bản ghi), không chứa nội dung hội thoại hay PII.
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
                  placeholder="Lọc kênh (vd: assistant_chat, risk)..."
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
        </>
      ) : null}
    </main>
  );
}
