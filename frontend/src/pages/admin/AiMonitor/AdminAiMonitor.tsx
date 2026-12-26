import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Activity, Cpu, Gauge, Timer } from 'lucide-react';
import { AdminBadge, AdminState } from '../../../components/admin/AdminUI';
import { AdminButton, AdminPagination } from '../../../components/admin/AdminWorkspace';
import { EChartBox } from '../../../components/common/EChartBox';
import {
  adminAiMonitorService,
  getAdminAiMonitorError,
} from '../../../services/adminAiMonitorService';
import type { AiMonitorEvent, AiMonitorOverview } from '../../../types/adminAiMonitor';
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
  getRouteLabel,
  getWindowLabel,
} from './aiMonitorModel';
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
                  placeholder="Lọc theo tên tác vụ hoặc mã kênh (vd: relevance, llm_tools)..."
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
