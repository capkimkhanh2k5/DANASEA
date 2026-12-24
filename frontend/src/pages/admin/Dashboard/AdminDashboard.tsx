import { useMemo, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { ArrowRight, BarChart3, CircleHelp, Download } from 'lucide-react';
import { AdminState } from '../../../components/admin/AdminUI';
import { AtlasDateRangePicker } from '../../../components/common/AtlasDateRangePicker';
import { adminDashboardService, getAdminDashboardError } from '../../../services/adminDashboardService';
import type { AdminExportReportType } from '../../../types/adminDashboard';
import { getPresetDateRange } from '../../../utils/analyticsDateRange';
import '../../../components/admin/admin.css';
import '../../../components/admin/adminInteractions.css';
import './Dashboard.css';
import {
  mergeDailyReports,
  shortDate,
  summarizeMetrics,
  summarizeRevenueComparison,
  type AdminOutletContext,
} from './dashboardModel';
import { useAdminDashboard } from './useAdminDashboard';
import { MarineWeatherPill } from './MarineWeatherPill';
import { ExecutiveDigestBanner } from './ExecutiveDigestBanner';
import { RevenueChart } from './RevenueChart';
import { OrderOutcomeChart } from './OrderOutcomeChart';
import { WorkloadDonut } from './WorkloadDonut';
import { CancellationBreakdownCard } from './CancellationBreakdownCard';
import { BadgeQualityCard } from './BadgeQualityCard';
import { TopVendorsCard } from './TopVendorsCard';
import { PlatformDomainInsightsRow } from './PlatformDomainInsightsRow';

function triggerCsvDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function AdminDashboard() {
  const [searchParams] = useSearchParams();
  const demo = Boolean(import.meta.env.DEV && searchParams.get('demo') === '1');
  const outletCtx = useOutletContext<AdminOutletContext | undefined>();

  const defaultRange = useMemo(() => getPresetDateRange('7d'), []);
  const preset = outletCtx?.preset ?? '7d';
  const range = outletCtx?.range ?? defaultRange;
  const setCustomRange = outletCtx?.setCustomRange ?? (() => {});

  const [exportingType, setExportingType] = useState<AdminExportReportType | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const dashboard = useAdminDashboard(range, demo);
  const data = dashboard.data;
  const loading = dashboard.loading;
  const error = dashboard.error;

  const points = mergeDailyReports(data?.bookings ?? [], data?.revenue ?? [], range);
  const metrics = summarizeMetrics(points);
  const comparison = useMemo(
    () => summarizeRevenueComparison(data?.revenue ?? [], data?.previousRevenue ?? null),
    [data?.revenue, data?.previousRevenue],
  );
  const counts = data?.operations;

  const refresh = () => {
    dashboard.reload();
  };

  const handleQuickExport = async (type: AdminExportReportType) => {
    if (demo) {
      setExportError('Chế độ Demo không gọi API xuất file CSV từ máy chủ.');
      return;
    }
    setExportingType(type);
    setExportError(null);
    try {
      const blob = await adminDashboardService.exportReportCsv({
        type,
        from: range.from,
        to: range.to,
        groupBy: 'day',
      });
      triggerCsvDownload(blob, `danasea-${type}-${range.from}-${range.to}.csv`);
    } catch (err) {
      setExportError(getAdminDashboardError(err, 'Không thể xuất file CSV.'));
    } finally {
      setExportingType(null);
    }
  };

  const rangeLabel = `${shortDate(range.from)} – ${shortDate(range.to)}/${range.to.slice(0, 4)}`;
  const revenueUnavailable = loading || !data?.revenue;

  return (
    <main className="admin-dashboard-container">
      {/* Utility Toolbar: Marine Weather + Custom Range Picker + Quick CSV + Deep Reports */}
      <div className="admin-dashboard-utility-bar">
        <div className="admin-dashboard-utility-left">
          <MarineWeatherPill demo={demo} />
          <span className="admin-range-summary-pill">
            Kỳ: <strong>{rangeLabel}</strong>
          </span>
          {preset === 'custom' && (
            <AtlasDateRangePicker
              from={range.from}
              to={range.to}
              onChange={setCustomRange}
              compact
              align="left"
            />
          )}
        </div>

        <div className="admin-dashboard-utility-right">
          <div className="admin-csv-quick-group" role="group" aria-label="Xuất nhanh báo cáo CSV">
            <button
              type="button"
              className="admin-button admin-button--compact"
              disabled={exportingType !== null}
              onClick={() => void handleQuickExport('revenue')}
            >
              <Download size={13} aria-hidden="true" />
              {exportingType === 'revenue' ? 'Đang xuất…' : 'Doanh thu CSV'}
            </button>
            <button
              type="button"
              className="admin-button admin-button--compact"
              disabled={exportingType !== null}
              onClick={() => void handleQuickExport('bookings')}
            >
              <Download size={13} aria-hidden="true" />
              {exportingType === 'bookings' ? 'Đang xuất…' : 'Đơn hàng CSV'}
            </button>
            <button
              type="button"
              className="admin-button admin-button--compact"
              disabled={exportingType !== null}
              onClick={() => void handleQuickExport('vendors')}
            >
              <Download size={13} aria-hidden="true" />
              {exportingType === 'vendors' ? 'Đang xuất…' : 'Đối tác CSV'}
            </button>
          </div>

          <Link
            to={`/admin/reports${demo ? '?demo=1' : ''}`}
            className="admin-button admin-button--primary admin-button--compact"
          >
            <BarChart3 size={14} aria-hidden="true" />
            Báo cáo chuyên sâu
          </Link>
        </div>
      </div>

      {exportError && (
        <div className="admin-data-banner" role="alert">
          <CircleHelp size={16} aria-hidden="true" />
          <span>{exportError}</span>
          <button type="button" className="admin-button admin-button--text" onClick={() => setExportError(null)}>
            Đóng
          </button>
        </div>
      )}

      {/* Global Connection / Auth Error Banner */}
      {error ? (
        <section className="admin-card">
          <AdminState
            kind="error"
            title="Không thể tải dữ liệu điều khiển"
            description={error}
            action={
              <div style={{ display: 'inline-flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" onClick={refresh} className="admin-button">
                  Thử lại
                </button>
                {import.meta.env.DEV && !demo && (
                  <Link to="/admin?demo=1" className="admin-button">
                    Xem giao diện với dữ liệu demo
                    <ArrowRight size={13} />
                  </Link>
                )}
              </div>
            }
          />
        </section>
      ) : (
        <>
          {data && data.errors && data.errors.length > 0 && (
            <div className="admin-data-banner" role="alert">
              <CircleHelp size={16} aria-hidden="true" />
              <span>Chưa tải được: {data.errors.join(', ')}. Các phần đã tải vẫn hiển thị.</span>
              <button type="button" className="admin-button admin-button--text" onClick={refresh}>
                Thử lại
              </button>
            </div>
          )}

          {/* Tầng 1: 5 KPI Cards với delta kỳ trước */}
          <ExecutiveDigestBanner
            range={range}
            metrics={metrics}
            previousSummary={comparison.previous}
            adminTotals={data?.adminTotals ?? null}
            loading={loading}
            unavailable={revenueUnavailable}
            demo={demo}
          />

          {/* Tầng 2: Combo Chart Xu hướng doanh thu, hoa hồng & hoàn tiền */}
          <RevenueChart
            points={points}
            loading={loading}
            error={!data?.revenue}
            onRetry={refresh}
          />

          {/* Tầng 3: Kết quả đơn hàng 3 trạng thái + Hàng đợi công việc 6 nhóm */}
          <div className="admin-dashboard-row-2">
            <OrderOutcomeChart
              points={points}
              loading={loading}
              error={!data?.bookings}
              onRetry={refresh}
            />
            <WorkloadDonut
              counts={counts}
              loading={loading}
              demo={demo}
            />
          </div>

          {/* Tầng 4: Phân rã lý do hủy + Trung tâm sức khỏe & cảnh báo 3 loại */}
          <div className="admin-dashboard-row-2">
            <CancellationBreakdownCard
              reasons={data?.cancellationReasons}
              totalCancelled={metrics.cancelled}
              loading={loading}
              error={!data?.bookings}
              onRetry={refresh}
            />
            <BadgeQualityCard
              distribution={data?.vendorBadgeDistribution}
              atRiskAlerts={data?.badgeRiskAlerts}
              allAlerts={data?.allAlerts}
              loading={loading}
              demo={demo}
            />
          </div>

          {/* Tầng 5: Top 5 đối tác doanh thu, thị phần, lấp đầy & tỷ lệ hủy */}
          <TopVendorsCard
            vendors={data?.topVendors}
            loading={loading}
            rangeLabel={rangeLabel}
            demo={demo}
          />

          {/* Tầng 6: Domain nâng cao — Cổng thanh toán, Hold hết hạn, Flash Sale & AI Risk */}
          <PlatformDomainInsightsRow
            paymentTelemetry={data?.paymentTelemetry}
            flashSaleSummary={data?.flashSaleSummary}
            loading={loading}
            demo={demo}
          />
        </>
      )}
    </main>
  );
}

export default AdminDashboard;
