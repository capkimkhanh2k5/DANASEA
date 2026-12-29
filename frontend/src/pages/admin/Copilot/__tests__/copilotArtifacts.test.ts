import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatVND,
  formatCompactVND,
  formatPercent,
  parseArtifactsJson,
  extractRevenueChartData,
  extractVendorDiagnosticsData,
  extractCancellationBreakdownData,
  extractPlatformMetricsData,
  extractQueueOverviewData,
  extractOrderRiskAssessmentData,
  extractContentAssessmentData,
  extractVoucherBudgetData,
  formatVendorIssueLabel,
  formatAssessmentStatusLabel,
  formatRiskSignalLabel,
  formatContentReasonLabel,
  formatEvidenceTypeLabel,
} from '../copilotArtifactHelpers.ts';

describe('formatVendorIssueLabel & enum label mappers', () => {
  it('maps known vendor issue enums to Vietnamese labels and humanises unknown ones', () => {
    assert.equal(formatVendorIssueLabel('HIGH_CANCELLATION'), 'Tỷ lệ hủy cao');
    assert.equal(formatVendorIssueLabel('LOW_RATING'), 'Đánh giá thấp');
    assert.equal(formatVendorIssueLabel('UNDERPERFORMING'), 'Hiệu suất thấp');
    assert.equal(formatVendorIssueLabel('OVERLOADED'), 'Quá tải');
    assert.equal(formatVendorIssueLabel('SOME_NEW_ISSUE'), 'Some new issue');
    assert.equal(formatVendorIssueLabel(''), '');
  });

  it('maps assessment statuses, risk signals, content reasons, and evidence types cleanly', () => {
    assert.equal(formatAssessmentStatusLabel('NEEDS_REVIEW'), 'Cần kiểm duyệt');
    assert.equal(formatAssessmentStatusLabel('NO_RULE_SIGNAL'), 'Chưa phát hiện vi phạm');
    assert.equal(formatRiskSignalLabel('THREE_FAILED_PAYMENTS_IN_24H'), '≥ 3 lần thanh toán thất bại trong 24 giờ');
    assert.equal(formatRiskSignalLabel('FIVE_ORDERS_IN_1H'), '≥ 5 đơn hàng trong 1 giờ');
    assert.equal(formatContentReasonLabel('EXTERNAL_CONTACT_DETECTED'), 'Phát hiện thông tin liên hệ ngoài nền tảng');
    assert.equal(formatEvidenceTypeLabel('TEXT_ONLY'), 'Văn bản');
  });
});

describe('Copilot Artifact Helpers & Safety Handlers', () => {
  describe('formatVND & formatCompactVND', () => {
    it('formats numbers into Vietnamese Dong safely', () => {
      assert.ok(formatVND(1500000).includes('1.500.000'));
      assert.ok(formatVND(0).includes('0'));
      assert.equal(formatVND(null), '0\u00a0₫');
      assert.equal(formatVND(undefined), '0\u00a0₫');
      assert.equal(formatVND(NaN), '0\u00a0₫');
    });

    it('formats compact values for chart axes', () => {
      assert.equal(formatCompactVND(15_000_000), '15 tr');
      assert.equal(formatCompactVND(500_000), '500 k');
      assert.equal(formatCompactVND(0), '0 ₫');
    });
  });

  describe('formatPercent', () => {
    it('preserves percentage units and missing values', () => {
      assert.equal(formatPercent(0.125), '0.125%');
      assert.equal(formatPercent(15), '15.0%');
      assert.equal(formatPercent(0), '0%');
      assert.equal(formatPercent(null), '—');
      assert.equal(formatPercent(undefined), '—');
    });
  });

  describe('parseArtifactsJson', () => {
    it('returns undefined for null, empty or invalid input', () => {
      assert.equal(parseArtifactsJson(null), undefined);
      assert.equal(parseArtifactsJson(undefined), undefined);
      assert.equal(parseArtifactsJson(''), undefined);
      assert.equal(parseArtifactsJson('[]'), undefined);
      assert.equal(parseArtifactsJson('{ invalid json }'), undefined);
    });

    it('parses valid JSON string array of artifacts', () => {
      const raw = JSON.stringify([
        {
          tool: 'admin_revenue_timeseries',
          type: 'ADMIN_REVENUE_CHART_CARD',
          data: [{ period: '2026-10-15', gmv: 5000000 }],
        },
      ]);
      const parsed = parseArtifactsJson(raw);
      assert.ok(parsed);
      assert.equal(parsed.length, 1);
      assert.equal(parsed[0].tool, 'admin_revenue_timeseries');
    });

    it('accepts already parsed array of artifacts', () => {
      const arr = [
        {
          tool: 'admin_platform_dashboard',
          type: 'ADMIN_KPI_SUMMARY_CARD',
          data: { totalGmv: 1000000 },
        },
      ];
      const res = parseArtifactsJson(arr);
      assert.ok(res);
      assert.equal(res.length, 1);
    });
  });

  describe('extractRevenueChartData', () => {
    it('extracts real time-series items and ignores invalid points', () => {
      const rawData = [
        {
          period: '2026-10-10',
          gmv: 12000000,
          collectedCash: 12000000,
          refunds: 0,
          commission: 1200000,
          netVendorPayout: 10800000,
        },
        null,
        { period: '2026-10-11', gmv: '8000000', commission: 800000 },
      ];

      const extracted = extractRevenueChartData(rawData);
      assert.ok(extracted);
      assert.equal(extracted.length, 2);
      assert.equal(extracted[0].period, '2026-10-10');
      assert.equal(extracted[0].gmv, 12000000);
      assert.equal(extracted[1].period, '2026-10-11');
      assert.equal(extracted[1].gmv, 8000000);
    });

    it('returns null if data is not an array', () => {
      assert.equal(extractRevenueChartData(null), null);
      assert.equal(extractRevenueChartData({}), null);
    });
  });

  describe('extractVendorDiagnosticsData', () => {
    it('safely normalizes vendor items and severity', () => {
      const raw = [
        {
          vendorId: 'v-123',
          businessName: 'Cty Tour Son Tra',
          gmv: 45000000,
          totalBookings: 32,
          cancellationRate: 0.25,
          slotOccupancyRate: 0.78,
          ratingAvg: 3.8,
          ratingCount: 15,
          severity: 'critical',
          issueTypes: ['Tỷ lệ hủy cao', 'Đánh giá giảm'],
        },
      ];
      const res = extractVendorDiagnosticsData(raw);
      assert.ok(res);
      assert.equal(res.length, 1);
      assert.equal(res[0].businessName, 'Cty Tour Son Tra');
      assert.equal(res[0].severity, 'CRITICAL');
      assert.equal(res[0].cancellationRate, 0.25);
    });

    it('returns null for invalid data', () => {
      assert.equal(extractVendorDiagnosticsData('not an array'), null);
    });
  });

  describe('extractCancellationBreakdownData', () => {
    it('extracts breakdown counts without inventing numbers', () => {
      const raw = {
        totalBookings: 150,
        completedBookings: 120,
        totalCancelled: 30,
        weatherCancellations: 18,
        vendorFaultCancellations: 6,
        customerCancellations: 4,
        adminOverrideCancellations: 1,
        disputeCancellations: 1,
      };
      const res = extractCancellationBreakdownData(raw);
      assert.ok(res);
      assert.equal(res.totalBookings, 150);
      assert.equal(res.totalCancelled, 30);
      assert.equal(res.weatherCancellations, 18);
    });

    it('returns null when given empty object or non-object', () => {
      assert.equal(extractCancellationBreakdownData(null), null);
      assert.equal(extractCancellationBreakdownData({ foo: 'bar' }), null);
    });
  });

  describe('extractPlatformMetricsData & QueueOverview', () => {
    it('extracts platform metrics accurately', () => {
      const raw = {
        totalGmv: 150000000,
        netPayout: 135000000,
        platformCommission: 15000000,
        totalBookings: 420,
        activeServices: 28,
        activeVendors: 14,
        criticalVendorsCount: 2,
        operationalAlerts: ['2 vendor có tỷ lệ hủy trên 20%'],
      };
      const res = extractPlatformMetricsData(raw);
      assert.ok(res);
      assert.equal(res.totalGmv, 150000000);
      assert.equal(res.criticalVendorsCount, 2);
      assert.equal(res.operationalAlerts.length, 1);
    });

    it('extracts queue overview accurately', () => {
      const raw = {
        pendingRiskCasesCount: 3,
        pendingSupportRequestsCount: 7,
        openDisputesCount: 2,
      };
      const res = extractQueueOverviewData(raw);
      assert.ok(res);
      assert.equal(res.pendingRiskCasesCount, 3);
      assert.equal(res.openDisputesCount, 2);
    });
  });

  describe('Edge cases and missing fields safety', () => {
    it('handles partially populated revenue items without NaN or crash', () => {
      const partial = [
        { period: '2026-11-01' }, // all financial fields omitted
        { period: '2026-11-02', gmv: 'invalid_number' },
      ];
      const res = extractRevenueChartData(partial);
      assert.ok(res);
      assert.equal(res.length, 2);
      assert.equal(res[0].gmv, 0);
      assert.equal(res[0].commission, 0);
      assert.equal(res[1].gmv, 0);
    });

    it('handles non-array JSON string safely in parseArtifactsJson', () => {
      assert.equal(parseArtifactsJson('{"not":"an_array"}'), undefined);
      assert.equal(parseArtifactsJson('   '), undefined);
      assert.equal(parseArtifactsJson('true'), undefined);
      assert.equal(parseArtifactsJson('12345'), undefined);
    });

    it('safely handles vendor items with undefined metrics', () => {
      const partialVendor = [{ vendorId: 'v-test' }];
      const res = extractVendorDiagnosticsData(partialVendor);
      assert.ok(res);
      assert.equal(res.length, 1);
      assert.equal(res[0].businessName, 'Đối tác chưa đặt tên');
      assert.equal(res[0].severity, 'HEALTHY');
      assert.equal(res[0].gmv, 0);
      assert.equal(res[0].cancellationRate, null);
    });

    it('extracts order risk assessment and content moderation artifacts safely', () => {
      const risk = extractOrderRiskAssessmentData({
        orderId: 'order-123',
        caseId: null,
        status: 'NEEDS_REVIEW',
        limitations: 'Thiếu dữ liệu',
        riskSignals: ['HIGH_VELOCITY'],
        fraudConfirmed: false,
        newCaseCreated: false,
      });
      assert.ok(risk);
      assert.equal(risk.ruleVersion, '');
      assert.deepEqual(risk.limitations, ['Thiếu dữ liệu']);
      assert.deepEqual(extractOrderRiskAssessmentData({ orderId: 'x', limitations: ['a', 'b'] })?.limitations, ['a', 'b']);
      assert.equal(risk.fraudConfirmed, false);
      assert.equal(risk.newCaseCreated, false);
      assert.deepEqual(risk.riskSignals, ['HIGH_VELOCITY']);

      const mod = extractContentAssessmentData({
        status: 'NEEDS_REVIEW',
        reasonCodes: ['EXTERNAL_CONTACT_OR_LINK'],
        contactMatches: ['https://phuotdanang.vn/dat-tour'],
        publicationAuthorized: false,
        evidenceType: 'TEXT_ONLY',
        negatedWarningOnly: false,
      });
      assert.ok(mod);
      assert.equal(mod.publicationAuthorized, false);
      assert.equal(mod.status, 'NEEDS_REVIEW');
    });

    it('extracts subsidy breakdown, netPlatformRevenue, and voucher budget summary artifacts', () => {
      const chart = extractRevenueChartData([
        {
          period: '2026-12-20',
          gmv: 10000000,
          collectedCash: 9200000,
          refunds: 0,
          commission: 1000000,
          netVendorPayout: 8500000,
          flashSaleSubsidy: 300000,
          platformVoucherSubsidy: 200000,
          platformSubsidy: 500000,
          netPlatformRevenue: 500000,
        },
      ]);
      assert.ok(chart);
      assert.equal(chart[0].platformSubsidy, 500000);
      assert.equal(chart[0].flashSaleSubsidy, 300000);
      assert.equal(chart[0].platformVoucherSubsidy, 200000);
      assert.equal(chart[0].netPlatformRevenue, 500000);

      const metrics = extractPlatformMetricsData({
        totalGmv: 20000000,
        netPayout: 17000000,
        platformCommission: 2000000,
        flashSaleSubsidy: 400000,
        platformVoucherSubsidy: 100000,
        platformSubsidy: 500000,
        netPlatformRevenue: 1500000,
        totalBookings: 20,
      });
      assert.ok(metrics);
      assert.equal(metrics.platformSubsidy, 500000);
      assert.equal(metrics.netPlatformRevenue, 1500000);

      const voucherSummary = extractVoucherBudgetData({
        totalPlatformVouchers: 3,
        activePlatformVouchers: 2,
        cappedPlatformVouchers: 1,
        exhaustedPlatformVouchers: 1,
        totalPlatformSpentBudget: 600000,
        totalPlatformAllocatedBudget: 500000,
        cappedPlatformSpentBudget: 500000,
        remainingAllocatedBudget: 0,
        vouchers: [
          {
            id: 'v-1',
            code: 'TEST50',
            scope: 'PLATFORM',
            sponsorType: 'PLATFORM',
            discountType: 'FIXED',
            discountValue: 50000,
            maxUses: 10,
            usedCount: 10,
            totalBudget: 500000,
            spentBudget: 500000,
            remainingBudget: 0,
            active: false,
            budgetExhausted: true,
          },
        ],
      });
      assert.ok(voucherSummary);
      assert.equal(voucherSummary.activePlatformVouchers, 2);
      assert.equal(voucherSummary.exhaustedPlatformVouchers, 1);
      assert.equal(voucherSummary.vouchers[0].code, 'TEST50');
      assert.equal(voucherSummary.vouchers[0].budgetExhausted, true);
      assert.equal(extractVoucherBudgetData(null), null);
    });
  });
});
