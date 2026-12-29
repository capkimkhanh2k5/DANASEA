import { CopilotKnowledgeSources } from '../../../components/common/CopilotKnowledgeSources';
import React, { useMemo, useState } from 'react';
import { EChartBox, type EChartsOption } from '../../../components/common/EChartBox';
import { DANASEA_CHART_COLORS } from '../../../components/common/chartTheme';
import {
  Database,
  BarChart3,
  Building2,
  AlertTriangle,
  Scale,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudRain,
  UserX,
  ShieldAlert,
  Info,
  TicketPercent,
} from 'lucide-react';
import type { CopilotArtifact } from '../../../types/adminAi';
import { formatDisplayCode } from '../../../utils/displayCode';
import {
  formatVND,
  formatCompactVND,
  formatPercent,
  formatNumber,
  formatVendorIssueLabel,
  formatAssessmentStatusLabel,
  formatRiskSignalLabel,
  formatContentReasonLabel,
  formatEvidenceTypeLabel,
  extractRevenueChartData,
  extractVendorDiagnosticsData,
  extractCancellationBreakdownData,
  extractPlatformMetricsData,
  extractQueueOverviewData,
  extractDisputeBriefData,
  extractOrderRiskAssessmentData,
  extractContentAssessmentData,
  extractVoucherBudgetData,
} from './copilotArtifactHelpers';

interface ArtifactRendererProps {
  artifacts?: CopilotArtifact[];
}

export const CopilotArtifactRenderer: React.FC<ArtifactRendererProps> = ({ artifacts }) => {
  if (!artifacts || !Array.isArray(artifacts) || artifacts.length === 0) {
    return null;
  }

  return (
    <div className="admin-copilot-artifacts" role="region" aria-label="Dữ liệu hệ thống">
      {artifacts.map((artifact, index) => {
        const key = `art-${artifact.tool || artifact.type}-${index}`;
        const type = artifact.type || '';
        const tool = artifact.tool || '';

        if (type === "KNOWLEDGE_SOURCES") {
          return <CopilotKnowledgeSources key={key} data={artifact.data} role="admin" />;
        }
        if (type === 'ADMIN_REVENUE_CHART_CARD' || tool === 'admin_revenue_timeseries') {
          return <RevenueChartCard key={key} artifact={artifact} />;
        }
        if (type === 'ADMIN_CRITICAL_VENDORS_TABLE' || tool === 'admin_vendor_diagnostics') {
          return <VendorDiagnosticsTableCard key={key} artifact={artifact} />;
        }
        if (type === 'ADMIN_CANCELLATION_BREAKDOWN_CARD' || tool === 'admin_booking_cancellation_breakdown') {
          return <CancellationBreakdownCard key={key} artifact={artifact} />;
        }
        if (
          type === 'ADMIN_KPI_SUMMARY_CARD' ||
          tool === 'admin_platform_dashboard' ||
          tool === 'admin_risk_and_support_queue_overview'
        ) {
          return <PlatformMetricsCard key={key} artifact={artifact} />;
        }
        if (type === 'ADMIN_VOUCHER_BUDGET_CARD' || tool === 'admin_voucher_budget_summary') {
          return <VoucherBudgetCard key={key} artifact={artifact} />;
        }
        if (type === 'ADMIN_DISPUTE_BRIEF_CARD' || tool === 'admin_dispute_summarize') {
          return <DisputeBriefCard key={key} artifact={artifact} />;
        }
        if (type === 'ADMIN_ORDER_RISK_ASSESSMENT_CARD' || tool === 'admin_order_risk_assessment') {
          return <OrderRiskAssessmentCard key={key} artifact={artifact} />;
        }
        if (type === 'COPILOT_CONTENT_ASSESSMENT_CARD' || tool === 'admin_text_assessment') {
          return <ContentAssessmentCard key={key} artifact={artifact} />;
        }

        return <SafeFallbackCard key={key} artifact={artifact} />;
      })}
    </div>
  );
};

/* =========================================================================
   1. REVENUE TIME-SERIES CHART CARD
   ========================================================================= */
const RevenueChartCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const items = extractRevenueChartData(artifact.data);

  const totalSubsidyTotal = useMemo(
    () => (items ?? []).reduce((sum, i) => sum + (i.platformSubsidy ?? 0), 0),
    [items],
  );

  const option = useMemo<EChartsOption>(() => {
    const safeItems = items ?? [];
    const seriesList: NonNullable<EChartsOption['series']> = [
      {
        name: 'GMV',
        type: 'bar',
        barMaxWidth: 20,
        itemStyle: { color: DANASEA_CHART_COLORS.teal, borderRadius: [4, 4, 0, 0] },
        data: safeItems.map(i => i.gmv),
      },
      {
        name: 'Doanh thu ròng sàn',
        type: 'bar',
        barMaxWidth: 20,
        itemStyle: { color: DANASEA_CHART_COLORS.primary, borderRadius: [4, 4, 0, 0] },
        data: safeItems.map(i => i.netPlatformRevenue ?? i.commission),
      },
    ];
    if (totalSubsidyTotal > 0) {
      seriesList.push({
        name: 'Trợ giá sàn',
        type: 'bar',
        barMaxWidth: 20,
        itemStyle: { color: '#D97706', borderRadius: [4, 4, 0, 0] },
        data: safeItems.map(i => i.platformSubsidy ?? 0),
      });
    }
    return {
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        borderColor: '#334155',
        textStyle: { color: '#F8FAFC', fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const first = list[0] as { dataIndex?: number } | undefined;
          const item = first?.dataIndex != null ? safeItems[first.dataIndex] : undefined;
          if (!item) return '';
          const subsidy = item.platformSubsidy ?? 0;
          const netRev = item.netPlatformRevenue ?? (item.commission - subsidy);
          const flashSub = item.flashSaleSubsidy ?? 0;
          const voucherSub = item.platformVoucherSubsidy ?? 0;
          const rows = [
            `<div style="font-weight:700;margin-bottom:4px;">Kỳ ${item.period}</div>`,
            `<div>GMV: <strong>${formatVND(item.gmv)}</strong></div>`,
            `<div>Hoa hồng gộp: <strong>${formatVND(item.commission)}</strong></div>`,
            `<div>Trợ giá sàn: <strong style="color:#FBBF24;">−${formatVND(subsidy)}</strong></div>`,
          ];
          if (flashSub > 0 || voucherSub > 0) {
            rows.push(
              `<div style="font-size:11px;color:#CBD5E1;">&nbsp;&nbsp;• Flash Sale: −${formatVND(flashSub)} · Voucher sàn: −${formatVND(voucherSub)}</div>`,
            );
          }
          rows.push(
            `<div>Doanh thu ròng sàn: <strong style="color:#38BDF8;">${formatVND(netRev)}</strong></div>`,
            `<div>Payout đối tác: <strong>${formatVND(item.netVendorPayout)}</strong></div>`,
          );
          if (item.refunds > 0) {
            rows.push(`<div style="color:#FDA4AF;">Hoàn tiền: <strong>${formatVND(item.refunds)}</strong></div>`);
          }
          return rows.join('');
        },
      },
      grid: { top: 20, right: 18, bottom: 26, left: 60 },
      xAxis: {
        type: 'category',
        data: safeItems.map(i => i.period),
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisLabel: { color: '#64748B', fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#E2E8F0', type: 'dashed' } },
        axisLabel: {
          color: '#64748B',
          fontSize: 11,
          formatter: (val: number) => formatCompactVND(val),
        },
      },
      series: seriesList,
    };
  }, [items, totalSubsidyTotal]);

  if (!items || items.length === 0) {
    return (
      <div className="copilot-artifact-card">
        <div className="copilot-artifact-header">
          <span className="copilot-artifact-badge">
            <Database size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Doanh thu theo chu kỳ</span>
        </div>
        <div className="copilot-artifact-empty">Không có dữ liệu doanh thu trong khoảng thời gian này.</div>
      </div>
    );
  }

  // Exact aggregates from verified data points
  const totalGmv = items.reduce((sum, i) => sum + i.gmv, 0);
  const totalCommission = items.reduce((sum, i) => sum + i.commission, 0);
  const totalSubsidy = items.reduce((sum, i) => sum + (i.platformSubsidy ?? 0), 0);
  const totalFlashSaleSubsidy = items.reduce((sum, i) => sum + (i.flashSaleSubsidy ?? 0), 0);
  const totalVoucherSubsidy = items.reduce((sum, i) => sum + (i.platformVoucherSubsidy ?? 0), 0);
  const totalNetRevenue = items.reduce(
    (sum, i) => sum + (i.netPlatformRevenue ?? (i.commission - (i.platformSubsidy ?? 0))),
    0,
  );
  const totalPayout = items.reduce((sum, i) => sum + i.netVendorPayout, 0);
  const totalRefunds = items.reduce((sum, i) => sum + i.refunds, 0);

  const firstPeriod = items[0]?.period || '';
  const lastPeriod = items[items.length - 1]?.period || '';

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-header-left">
          <span className="copilot-artifact-badge">
            <BarChart3 size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Doanh thu, Trợ giá & Hoa hồng theo chu kỳ</span>
        </div>
        <div className="copilot-artifact-period">
          Kỳ thực tế: <strong>{firstPeriod}</strong> → <strong>{lastPeriod}</strong> ({items.length} kỳ)
        </div>
      </div>

      {/* Aggregate KPI Grid */}
      <div className="copilot-artifact-stat-grid copilot-artifact-stat-grid--financial">
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Tổng GMV</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--primary">
            {formatVND(totalGmv)}
          </span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Doanh thu ròng sàn</span>
          <span
            className={`copilot-artifact-stat-value ${
              totalNetRevenue < 0 ? 'copilot-artifact-stat-value--danger' : 'copilot-artifact-stat-value--sky'
            }`}
          >
            {formatVND(totalNetRevenue)}
          </span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Hoa hồng gộp</span>
          <span className="copilot-artifact-stat-value">{formatVND(totalCommission)}</span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Trợ giá sàn</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--amber">
            {totalSubsidy > 0 ? `−${formatVND(totalSubsidy)}` : formatVND(0)}
          </span>
          {(totalFlashSaleSubsidy > 0 || totalVoucherSubsidy > 0) && (
            <span className="copilot-artifact-stat-sub">
              Flash Sale: −{formatVND(totalFlashSaleSubsidy)} · Voucher sàn: −{formatVND(totalVoucherSubsidy)}
            </span>
          )}
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Quyết toán đối tác</span>
          <span className="copilot-artifact-stat-value">{formatVND(totalPayout)}</span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Hoàn tiền</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--danger">
            {formatVND(totalRefunds)}
          </span>
        </div>
      </div>

      {/* ECharts Bar Chart */}
      <div className="copilot-chart-wrapper">
        <EChartBox
          option={option}
          className="copilot-chart-svg"
          ariaLabel={`Biểu đồ GMV, doanh thu ròng sàn và trợ giá (${items.length} kỳ)`}
        />
      </div>

      {/* Legend */}
      <div className="copilot-chart-legend">
        <div className="copilot-chart-legend-item">
          <span className="copilot-chart-legend-dot copilot-chart-legend-dot--gmv" />
          <span>GMV ({formatVND(totalGmv)})</span>
        </div>
        <div className="copilot-chart-legend-item">
          <span className="copilot-chart-legend-dot copilot-chart-legend-dot--com" />
          <span>Doanh thu ròng sàn ({formatVND(totalNetRevenue)})</span>
        </div>
        {totalSubsidy > 0 && (
          <div className="copilot-chart-legend-item">
            <span className="copilot-chart-legend-dot copilot-chart-legend-dot--subsidy" />
            <span>Trợ giá sàn ({formatVND(totalSubsidy)})</span>
          </div>
        )}
      </div>
    </div>
  );
};

/* =========================================================================
   2. VENDOR DIAGNOSTICS & CRITICAL TABLE
   ========================================================================= */
const VendorDiagnosticsTableCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const vendors = extractVendorDiagnosticsData(artifact.data);

  if (!vendors || vendors.length === 0) {
    return (
      <div className="copilot-artifact-card">
        <div className="copilot-artifact-header">
          <span className="copilot-artifact-badge">
            <Building2 size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Chẩn đoán hoạt động đối tác</span>
        </div>
        <div className="copilot-artifact-empty">Không có dữ liệu đối tác trong kỳ tra cứu.</div>
      </div>
    );
  }

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-header-left">
          <span className="copilot-artifact-badge">
            <Building2 size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Chẩn đoán sức khỏe & Xếp hạng đối tác</span>
        </div>
        <div className="copilot-artifact-period">
          {artifact.period?.from && artifact.period?.to
            ? `Kỳ: ${artifact.period.from} - ${artifact.period.to} (${vendors.length} đối tác)`
            : `${vendors.length} đối tác ghi nhận`}
        </div>
      </div>

      <div className="copilot-table-container">
        <table className="copilot-data-table">
          <thead>
            <tr>
              <th style={{ width: '40px', textAlign: 'center' }}>#</th>
              <th>Đối tác</th>
              <th style={{ textAlign: 'right' }}>GMV</th>
              <th style={{ textAlign: 'center' }}>Số đơn</th>
              <th style={{ textAlign: 'center' }}>Tỷ lệ hủy</th>
              <th style={{ textAlign: 'center' }}>Lấp đầy slot</th>
              <th style={{ textAlign: 'center' }}>Đánh giá</th>
              <th style={{ textAlign: 'center' }}>Trạng thái</th>
              <th>Vấn đề ghi nhận</th>
            </tr>
          </thead>
          <tbody>
            {vendors.map((v, idx) => {
              const isCritical = v.severity === 'CRITICAL';
              const isWarning = v.severity === 'WARNING';

              return (
                <tr key={v.vendorId || idx} className={isCritical ? 'copilot-table-row--critical' : ''}>
                  <td style={{ textAlign: 'center', fontWeight: 600, color: '#64748b' }}>
                    {idx + 1}
                  </td>
                  <td>
                    <div className="copilot-table-vendor-name">{v.businessName}</div>
                    {v.vendorId && (
                      <div className="copilot-table-vendor-id" title={v.vendorId}>
                        ID: #{formatDisplayCode(v.vendorId, 'VEN')}
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatVND(v.gmv)}</td>
                  <td style={{ textAlign: 'center' }}>{formatNumber(v.totalBookings)}</td>
                  <td
                    style={{
                      textAlign: 'center',
                      fontWeight: 600,
                      color: isCritical || (v.cancellationRate != null && v.cancellationRate > 15) ? '#dc2626' : 'inherit',
                    }}
                  >
                    {formatPercent(v.cancellationRate)}
                  </td>
                  <td style={{ textAlign: 'center' }}>{formatPercent(v.slotOccupancyRate)}</td>
                  <td style={{ textAlign: 'center' }}>
                    {v.ratingAvg > 0 ? (
                      <span>
                        {v.ratingAvg.toFixed(1)} sao <small>({v.ratingCount})</small>
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>Chưa có</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {isCritical ? (
                      <span className="copilot-badge-severity copilot-badge-severity--critical">
                        Báo động đỏ
                      </span>
                    ) : isWarning ? (
                      <span className="copilot-badge-severity copilot-badge-severity--warning">
                        Cần lưu ý
                      </span>
                    ) : (
                      <span className="copilot-badge-severity copilot-badge-severity--healthy">
                        Ổn định
                      </span>
                    )}
                  </td>
                  <td>
                    {v.issueTypes && v.issueTypes.length > 0 ? (
                      <div className="copilot-issue-tag-group">
                        {v.issueTypes.map((issue, iIdx) => (
                          <span key={iIdx} className="copilot-issue-tag" title={issue}>
                            {formatVendorIssueLabel(issue)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: '#94a3b8', fontSize: '11px' }}>Không có vi phạm</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* =========================================================================
   3. CANCELLATION BREAKDOWN CARD
   ========================================================================= */
const CancellationBreakdownCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const data = extractCancellationBreakdownData(artifact.data);

  if (!data) {
    return (
      <div className="copilot-artifact-card">
        <div className="copilot-artifact-header">
          <span className="copilot-artifact-badge">
            <AlertTriangle size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Phân tích cấu trúc hủy đơn</span>
        </div>
        <div className="copilot-artifact-empty">Không có dữ liệu hủy đơn.</div>
      </div>
    );
  }

  const total = data.totalBookings;
  const cancelled = data.totalCancelled;
  const cancelRate = total > 0 ? ((cancelled / total) * 100).toFixed(1) : '0';

  const breakdownRows = [
    {
      label: 'Thời tiết biển nguy hiểm',
      count: data.weatherCancellations,
      icon: CloudRain,
      color: '#0284c7',
    },
    {
      label: 'Lỗi do phía đối tác',
      count: data.vendorFaultCancellations,
      icon: UserX,
      color: '#dc2626',
    },
    {
      label: 'Khách hàng tự yêu cầu hủy',
      count: data.customerCancellations,
      icon: Info,
      color: '#d97706',
    },
    {
      label: 'Tranh chấp khiếu nại bồi hoàn',
      count: data.disputeCancellations,
      icon: ShieldAlert,
      color: '#e11d48',
    },
    {
      label: 'Can thiệp từ Quản trị viên sàn',
      count: data.adminOverrideCancellations,
      icon: Scale,
      color: '#475569',
    },
  ];

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-header-left">
          <span className="copilot-artifact-badge">
            <AlertTriangle size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Phân tích cấu trúc lý do hủy đơn</span>
        </div>
        <div className="copilot-artifact-period">
          Tỷ lệ hủy sàn: <strong>{cancelRate}%</strong>
        </div>
      </div>

      <div className="copilot-artifact-stat-grid">
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Tổng lượt đặt</span>
          <span className="copilot-artifact-stat-value">{formatNumber(data.totalBookings)}</span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Hoàn thành tốt</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--primary">
            {formatNumber(data.completedBookings)}
          </span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Tổng đơn đã hủy</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--danger">
            {formatNumber(data.totalCancelled)}
          </span>
        </div>
      </div>

      {/* Breakdown Rows */}
      <div className="copilot-breakdown-list">
        {breakdownRows.map((row, idx) => {
          const pct = cancelled > 0 ? ((row.count / cancelled) * 100).toFixed(1) : '0';
          const Icon = row.icon;

          return (
            <div key={idx} className="copilot-breakdown-row">
              <div className="copilot-breakdown-row-label">
                <Icon size={13} style={{ color: row.color, flexShrink: 0 }} />
                <span>{row.label}</span>
              </div>

              <div className="copilot-breakdown-row-bar-box">
                <div
                  className="copilot-breakdown-row-bar"
                  style={{
                    width: `${Math.min(Number(pct), 100)}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>

              <div className="copilot-breakdown-row-count">
                <strong>{formatNumber(row.count)}</strong> đơn{' '}
                <span className="copilot-breakdown-row-pct">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* =========================================================================
   4. PLATFORM METRICS OR QUEUE OVERVIEW CARD
   ========================================================================= */
const PlatformMetricsCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const metrics = extractPlatformMetricsData(artifact.data);
  const queue = extractQueueOverviewData(artifact.data);

  if (metrics) {
    return (
      <div className="copilot-artifact-card">
        <div className="copilot-artifact-header">
          <span className="copilot-artifact-badge">
            <Database size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Tổng quan vận hành sàn</span>
        </div>

        <div className="copilot-artifact-stat-grid copilot-artifact-stat-grid--financial">
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Tổng GMV sàn</span>
            <span className="copilot-artifact-stat-value copilot-artifact-stat-value--primary">
              {formatVND(metrics.totalGmv)}
            </span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Doanh thu ròng sàn</span>
            <span
              className={`copilot-artifact-stat-value ${
                (metrics.netPlatformRevenue ?? metrics.platformCommission) < 0
                  ? 'copilot-artifact-stat-value--danger'
                  : 'copilot-artifact-stat-value--sky'
              }`}
            >
              {formatVND(metrics.netPlatformRevenue ?? metrics.platformCommission)}
            </span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Hoa hồng gộp</span>
            <span className="copilot-artifact-stat-value">{formatVND(metrics.platformCommission)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Trợ giá sàn</span>
            <span className="copilot-artifact-stat-value copilot-artifact-stat-value--amber">
              {(metrics.platformSubsidy ?? 0) > 0
                ? `−${formatVND(metrics.platformSubsidy ?? 0)}`
                : formatVND(0)}
            </span>
            {((metrics.flashSaleSubsidy ?? 0) > 0 || (metrics.platformVoucherSubsidy ?? 0) > 0) && (
              <span className="copilot-artifact-stat-sub">
                Flash Sale: −{formatVND(metrics.flashSaleSubsidy ?? 0)} · Voucher sàn: −{formatVND(metrics.platformVoucherSubsidy ?? 0)}
              </span>
            )}
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Net Payout đối tác</span>
            <span className="copilot-artifact-stat-value">{formatVND(metrics.netPayout)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Tổng lượt đặt</span>
            <span className="copilot-artifact-stat-value">{formatNumber(metrics.totalBookings)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Đối tác hoạt động</span>
            <span className="copilot-artifact-stat-value">{formatNumber(metrics.activeVendors)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Dịch vụ mở bán</span>
            <span className="copilot-artifact-stat-value">{formatNumber(metrics.activeServices)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Đối tác báo động</span>
            <span
              className={`copilot-artifact-stat-value ${
                metrics.criticalVendorsCount > 0 ? 'copilot-artifact-stat-value--danger' : ''
              }`}
            >
              {formatNumber(metrics.criticalVendorsCount)}
            </span>
          </div>
        </div>

        {metrics.operationalAlerts && metrics.operationalAlerts.length > 0 && (
          <div className="copilot-artifact-alerts">
            <div className="copilot-artifact-alerts-title">
              <AlertTriangle size={13} /> Cảnh báo vận hành cần xử lý:
            </div>
            <ul className="copilot-artifact-alerts-list">
              {metrics.operationalAlerts.map((alert, idx) => (
                <li key={idx}>{alert}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  if (queue) {
    return (
      <div className="copilot-artifact-card">
        <div className="copilot-artifact-header">
          <span className="copilot-artifact-badge">
            <Database size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Hàng đợi kiểm duyệt & Hỗ trợ</span>
        </div>

        <div className="copilot-artifact-stat-grid">
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Ca rủi ro cần xem xét</span>
            <span className="copilot-artifact-stat-value">{formatNumber(queue.pendingRiskCasesCount)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Yêu cầu hỗ trợ chờ duyệt</span>
            <span className="copilot-artifact-stat-value">{formatNumber(queue.pendingSupportRequestsCount)}</span>
          </div>
          <div className="copilot-artifact-stat-item">
            <span className="copilot-artifact-stat-label">Khiếu nại đang mở</span>
            <span className="copilot-artifact-stat-value copilot-artifact-stat-value--danger">
              {formatNumber(queue.openDisputesCount)}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return <SafeFallbackCard artifact={artifact} />;
};

/* =========================================================================
   4B. PLATFORM VOUCHER BUDGET SUMMARY CARD
   ========================================================================= */
const VoucherBudgetCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const summary = extractVoucherBudgetData(artifact.data);
  if (!summary) return <SafeFallbackCard artifact={artifact} />;

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-header-left">
          <span className="copilot-artifact-badge">
            <TicketPercent size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Ngân sách Voucher toàn sàn</span>
        </div>
        <div className="copilot-artifact-period">
          {formatNumber(summary.activePlatformVouchers)}/{formatNumber(summary.totalPlatformVouchers)} mã đang chạy
        </div>
      </div>

      <div className="copilot-artifact-stat-grid copilot-artifact-stat-grid--financial">
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Mã sàn đang chạy</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--primary">
            {formatNumber(summary.activePlatformVouchers)} / {formatNumber(summary.totalPlatformVouchers)}
          </span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Ngân sách sàn đã chi</span>
          <span className="copilot-artifact-stat-value copilot-artifact-stat-value--amber">
            {formatVND(summary.totalPlatformSpentBudget)}
          </span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Tổng trần ({summary.cappedPlatformVouchers} mã)</span>
          <span className="copilot-artifact-stat-value">
            {summary.cappedPlatformVouchers > 0 ? formatVND(summary.totalPlatformAllocatedBudget) : 'Chưa đặt trần'}
          </span>
        </div>
        <div className="copilot-artifact-stat-item">
          <span className="copilot-artifact-stat-label">Ngân sách còn lại</span>
          <span
            className={`copilot-artifact-stat-value ${
              summary.exhaustedPlatformVouchers > 0
                ? 'copilot-artifact-stat-value--danger'
                : 'copilot-artifact-stat-value--sky'
            }`}
          >
            {summary.cappedPlatformVouchers > 0 ? formatVND(summary.remainingAllocatedBudget) : '—'}
          </span>
          {summary.exhaustedPlatformVouchers > 0 && (
            <span className="copilot-artifact-stat-sub">
              {formatNumber(summary.exhaustedPlatformVouchers)} mã đã hết ngân sách
            </span>
          )}
        </div>
      </div>

      {summary.vouchers.length > 0 && (
        <div className="copilot-table-container">
          <table className="copilot-data-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Mức giảm</th>
                <th>Lượt dùng</th>
                <th>Ngân sách đã chi / Trần</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {summary.vouchers.map((v) => {
                const statusBadge = v.budgetExhausted
                  ? { label: 'Hết ngân sách', cls: 'copilot-badge-severity--critical' }
                  : v.active
                    ? { label: 'Đang chạy', cls: 'copilot-badge-severity--healthy' }
                    : { label: 'Tạm tắt / Hết hạn', cls: 'copilot-badge-severity--warning' };
                return (
                  <tr
                    key={v.id || v.code}
                    className={v.budgetExhausted ? 'copilot-table-row--critical' : undefined}
                  >
                    <td>
                      <div className="copilot-table-vendor-name">{v.code}</div>
                      <div className="copilot-table-vendor-id">
                        {v.scope === 'VENDOR' ? 'Theo đối tác' : 'Toàn sàn'}
                      </div>
                    </td>
                    <td>
                      {v.discountType === 'PERCENTAGE'
                        ? `${v.discountValue}%`
                        : formatVND(v.discountValue)}
                    </td>
                    <td>
                      {formatNumber(v.usedCount)} / {v.maxUses != null ? formatNumber(v.maxUses) : '∞'}
                    </td>
                    <td>
                      {formatVND(v.spentBudget)}{' '}
                      <span className="copilot-table-vendor-id">
                        / {v.totalBudget != null ? formatVND(v.totalBudget) : 'Không đặt trần'}
                      </span>
                    </td>
                    <td>
                      <span className={`copilot-badge-severity ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   5. DISPUTE BRIEF CARD
   ========================================================================= */
const DisputeBriefCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const dispute = extractDisputeBriefData(artifact.data);

  if (!dispute) {
    return <SafeFallbackCard artifact={artifact} />;
  }

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-header-left">
          <span className="copilot-artifact-badge">
            <Scale size={12} />
            Dữ liệu hệ thống
          </span>
          <span className="copilot-artifact-title">Tóm tắt hồ sơ khiếu nại</span>
        </div>
        <div className="copilot-artifact-period">Mã: #{formatDisplayCode(dispute.disputeId, 'DISP')}</div>
      </div>

      <div className="copilot-dispute-info-grid">
        <div>
          <span className="copilot-info-label">Khách hàng:</span>{' '}
          <strong>{dispute.customerName || '—'}</strong>
        </div>
        <div>
          <span className="copilot-info-label">Đối tác:</span>{' '}
          <strong>{dispute.vendorBusinessName || '—'}</strong>
        </div>
        <div>
          <span className="copilot-info-label">Dịch vụ:</span>{' '}
          <strong>{dispute.serviceTitle || '—'}</strong>
        </div>
        <div>
          <span className="copilot-info-label">Lý do tranh chấp:</span>{' '}
          <span>{dispute.disputeReason || '—'}</span>
        </div>
      </div>

      {dispute.objectiveSystemFacts && dispute.objectiveSystemFacts.length > 0 && (
        <div className="copilot-dispute-facts">
          <div className="copilot-dispute-facts-title">Bằng chứng hệ thống xác thực:</div>
          <ul className="copilot-dispute-facts-list">
            {dispute.objectiveSystemFacts.map((fact, idx) => (
              <li key={idx}>
                <CheckCircle2 size={13} className="copilot-icon-check" />
                <span>{fact}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {dispute.recommendedResolution && (
        <div className="copilot-dispute-recommendation">
          <div className="copilot-dispute-rec-header">
            <span>Khuyến nghị trọng tài:</span>
            <span className="copilot-badge-rec">
              {dispute.recommendedResolution === 'RESOLVED_REFUND'
                ? `Hoàn tiền ${dispute.recommendedRefundPercent ?? 100}%`
                : dispute.recommendedResolution === 'RESOLVED_REJECTED'
                ? 'Từ chối hoàn tiền'
                : dispute.recommendedResolution}
            </span>
          </div>
          {dispute.recommendationReason && (
            <p className="copilot-dispute-rec-reason">{dispute.recommendationReason}</p>
          )}
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   6. ORDER RISK ASSESSMENT CARD (A34) & CONTENT MODERATION CARD (A31/A32)
   ========================================================================= */
const OrderRiskAssessmentCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const risk = extractOrderRiskAssessmentData(artifact.data);
  if (!risk) return <SafeFallbackCard artifact={artifact} />;

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-title-group">
          <span className="copilot-artifact-badge copilot-artifact-badge--red">
            <ShieldAlert size={12} />
            Đánh giá rủi ro
          </span>
          <span className="copilot-artifact-title">Đơn #{formatDisplayCode(risk.orderId, 'ORD')}</span>
        </div>
        <div className="copilot-artifact-period" title={risk.status}>
          {risk.ruleVersion && risk.ruleVersion + ' · '}{formatAssessmentStatusLabel(risk.status)}
        </div>
      </div>

      <div className="copilot-dispute-info-grid">
        <div>
          <span className="copilot-info-label">Chế độ đọc:</span>{' '}
          <strong>{risk.newCaseCreated ? 'Đã tạo case mới' : 'Chỉ đọc (không tạo case)'}</strong>
        </div>
        <div>
          <span className="copilot-info-label">Kết luận gian lận:</span>{' '}
          <strong>{risk.fraudConfirmed ? 'Đã xác nhận' : 'Chưa tự kết luận gian lận'}</strong>
        </div>
        {risk.caseId && (
          <div>
            <span className="copilot-info-label">Mã case:</span>{' '}
            <code>#{formatDisplayCode(risk.caseId, 'CASE')}</code>
          </div>
        )}
      </div>

      {risk.riskSignals.length > 0 && (
        <div className="copilot-dispute-facts">
          <div className="copilot-dispute-facts-title">Tín hiệu rủi ro ghi nhận:</div>
          <ul className="copilot-dispute-facts-list">
            {risk.riskSignals.map((sig, idx) => (
              <li key={idx} title={sig}>
                <AlertTriangle size={13} className="copilot-icon-warn" />
                <span>{formatRiskSignalLabel(sig)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {risk.limitations.length > 0 && (
        <div className="copilot-dispute-recommendation">
          <div className="copilot-dispute-rec-header">
            <span>Giới hạn thẩm định:</span>
            <span className="copilot-badge-rec">{risk.limitations.join(', ')}</span>
          </div>
        </div>
      )}
    </div>
  );
};

const ContentAssessmentCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const assessment = extractContentAssessmentData(artifact.data);
  if (!assessment) return <SafeFallbackCard artifact={artifact} />;

  return (
    <div className="copilot-artifact-card">
      <div className="copilot-artifact-header">
        <div className="copilot-artifact-title-group">
          <span className="copilot-artifact-badge copilot-artifact-badge--amber">
            <ShieldAlert size={12} />
            Kiểm duyệt nội dung
          </span>
          <span className="copilot-artifact-title" title={assessment.status}>
            {formatAssessmentStatusLabel(assessment.status)}
          </span>
        </div>
        <div className="copilot-artifact-period" title={assessment.evidenceType}>
          {formatEvidenceTypeLabel(assessment.evidenceType)} · Không tự duyệt xuất bản
        </div>
      </div>

      <div className="copilot-dispute-info-grid">
        {assessment.serviceId && (
          <div>
            <span className="copilot-info-label">Dịch vụ:</span>{' '}
            <code>#{formatDisplayCode(assessment.serviceId, 'SRV')}</code>
          </div>
        )}
        {assessment.suggestedCategory && (
          <div>
            <span className="copilot-info-label">Gợi ý danh mục (Quyet):</span>{' '}
            <strong>{assessment.suggestedCategory}</strong>
          </div>
        )}
        {assessment.negatedWarningOnly && (
          <div>
            <span className="copilot-info-label">Ngữ cảnh câu cảnh báo:</span>{' '}
            <strong>Phủ định giao dịch ngoài nền tảng</strong>
          </div>
        )}
      </div>

      {assessment.reasonCodes.length > 0 && (
        <div className="copilot-dispute-facts">
          <div className="copilot-dispute-facts-title">Mã lý do & tín hiệu:</div>
          <ul className="copilot-dispute-facts-list">
            {assessment.reasonCodes.map((code) => (
              <li key={code} title={code}>
                <Info size={13} />
                <span>{formatContentReasonLabel(code)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   7. SAFE FALLBACK CARD (Never breaks, no raw JSON dump by default)
   ========================================================================= */
const SafeFallbackCard: React.FC<{ artifact: CopilotArtifact }> = ({ artifact }) => {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <div className="copilot-artifact-card copilot-artifact-card--fallback">
      <div className="copilot-artifact-header">
        <span className="copilot-artifact-badge">
          <Database size={12} />
          Dữ liệu hệ thống
        </span>
        <span className="copilot-artifact-title">
          Kết quả công cụ: <code>{artifact.tool || artifact.type || 'Chưa định danh'}</code>
        </span>
        <button
          type="button"
          onClick={() => setShowDetails((prev) => !prev)}
          className="copilot-artifact-toggle-btn"
        >
          {showDetails ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          <span>{showDetails ? 'Thu gọn' : 'Xem thông số kỹ thuật'}</span>
        </button>
      </div>

      {showDetails && (
        <pre className="copilot-artifact-raw-box">
          {JSON.stringify(artifact.data, null, 2)}
        </pre>
      )}
    </div>
  );
};
