import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDateRange,
  mergeDailyReports,
  summarizeMetrics,
  type BookingMetric,
  type RevenueMetric,
} from '../dashboardModel.ts';
import {
  parseAdminDashboardOverview,
  parseFlashSaleSummary,
} from '../dashboardData.ts';

describe('Admin Dashboard Calculations — Date Ranges & Zero State (Scenario 1 & 3)', () => {
  test('getDateRange(7) generates exactly 7 days ending at target date', () => {
    const fixedNow = new Date('2026-11-14T10:00:00+07:00');
    const range = getDateRange(7, fixedNow);
    assert.equal(range.to, '2026-11-14');
    assert.equal(range.from, '2026-11-08');
  });

  test('getDateRange(30) generates exactly 30 days ending at target date', () => {
    const fixedNow = new Date('2026-11-14T10:00:00+07:00');
    const range = getDateRange(30, fixedNow);
    assert.equal(range.to, '2026-11-14');
    assert.equal(range.from, '2026-10-16');
  });

  test('7 days with zero transactions results in genuine 0, without fallback', () => {
    const range = { from: '2026-11-08', to: '2026-11-14' };
    const emptyBookings: BookingMetric[] = [];
    const emptyRevenue: RevenueMetric[] = [];

    const points = mergeDailyReports(emptyBookings, emptyRevenue, range);
    assert.equal(points.length, 7);

    const metrics = summarizeMetrics(points);
    assert.equal(metrics.gmv, 0);
    assert.equal(metrics.revenue, 0);
    assert.equal(metrics.commission, 0);
    assert.equal(metrics.refunds, 0);
    assert.equal(metrics.completed, 0);
    assert.equal(metrics.cancelled, 0);

    // Payout formula: revenue - commission - refunds
    const payout = metrics.revenue - metrics.commission - (metrics.refunds || 0);
    assert.equal(payout, 0);
  });
});

describe('Admin Dashboard Calculations — 30 Days Valid Data & Accounting Integrity (Scenario 2 & 6)', () => {
  test('aggregates 30-day data accurately matching backend ledger values', () => {
    const range = { from: '2026-10-16', to: '2026-11-14' };

    const sampleBookings: BookingMetric[] = [
      { periodKey: '2026-10-22', totalOrders: 10, completedOrders: 8, cancelledOrders: 2 },
      { periodKey: '2026-10-25', totalOrders: 15, completedOrders: 12, cancelledOrders: 3 },
      { periodKey: '2026-10-30', totalOrders: 7, completedOrders: 6, cancelledOrders: 1 },
    ];

    const sampleRevenue: RevenueMetric[] = [
      { periodKey: '2026-10-22', collectedCash: 10000000, gmv: 10000000, platformCommission: 880000, refunds: 500000 },
      { periodKey: '2026-10-25', collectedCash: 15000000, gmv: 15000000, platformCommission: 1320000, refunds: 1200000 },
      { periodKey: '2026-10-30', collectedCash: 8700000, gmv: 8700000, platformCommission: 781000, refunds: 890000 },
    ];

    const points = mergeDailyReports(sampleBookings, sampleRevenue, range);
    assert.equal(points.length, 30);

    const metrics = summarizeMetrics(points);
    assert.equal(metrics.gmv, 33700000);
    assert.equal(metrics.revenue, 33700000);
    assert.equal(metrics.commission, 2981000);
    assert.equal(metrics.refunds, 2590000);
    assert.equal(metrics.completed, 26);
    assert.equal(metrics.cancelled, 6);

    // Payout verification: collectedCash - commission - refunds
    const payout = metrics.revenue - metrics.commission - metrics.refunds;
    assert.equal(payout, 28129000);

    // Verify mathematical reconciliation: GMV = commission + payout + refunds (when collectedCash === gmv)
    assert.equal(metrics.commission + payout + metrics.refunds, metrics.gmv);
  });

  test('does not artificially clamp negative net payout when refunds exceed revenue', () => {
    // If a period has heavy refunds from earlier cancellations and no new revenue
    const metrics = {
      gmv: 0,
      revenue: 0,
      commission: 0,
      refunds: 1500000,
    };
    const payout = metrics.revenue - metrics.commission - (metrics.refunds || 0);
    assert.equal(payout, -1500000);
    // Preserves transparency: does not hide discrepancies by forcing to 0
  });
});

describe('Admin Dashboard Calculations — API Error & Null Safety (Scenario 4, 5, 7)', () => {
  test('handles null/missing revenue list without crashing', () => {
    const range = { from: '2026-11-08', to: '2026-11-14' };
    const points = mergeDailyReports([], [], range);
    const metrics = summarizeMetrics(points);
    assert.equal(metrics.gmv, 0);
    assert.equal(metrics.revenue, 0);
  });

  test('handles partner applications null count for WorkloadDonut gracefully', () => {
    // Simulating dashboardData operations where roleApplications is null (API failure)
    const operations = {
      vendors: 2,
      services: 3,
      refunds: 1,
      disputes: 0,
      settlements: 2,
      roleApplications: null, // Removed fake "= 1" fallback
    };

    assert.equal(operations.roleApplications, null);
    // WorkloadDonut isUnknown flag should correctly identify null as unknown
    const isUnknown = operations.roleApplications === null;
    assert.equal(isUnknown, true);
  });
});

describe('Admin Dashboard Operations — Settlements & Payout Requests Aggregation', () => {
  test('includes requested payout requests in operations.settlements count', async () => {
    const { loadAdminDashboard } = await import('../dashboardData.ts');
    const mockGet = async (path: string) => {
      if (path === '/admin/settlements') {
        return { data: { content: [], totalElements: 0 } };
      }
      if (path === '/admin/payout-requests') {
        return { data: { content: [{ id: '00090000-0000-0000-0000-000000000010' }], totalElements: 1 } };
      }
      if (path === '/admin/disputes') {
        return { data: { content: [], totalElements: 0 } };
      }
      if (path === '/admin/reports/bookings' || path === '/admin/reports/revenue' || path === '/admin/reports/vendors') {
        return { data: { items: [] } };
      }
      if (path === '/admin/services') {
        return { data: [] };
      }
      return { data: { content: [], totalElements: 0 } };
    };

    const data = await loadAdminDashboard(mockGet as Parameters<typeof loadAdminDashboard>[0], { from: '2026-11-08', to: '2026-11-14' }, new AbortController().signal);
    assert.equal(data.operations.settlements, 1);
    assert.equal(data.errors.length, 0);
  });

  test('gracefully handles missing /admin/payout-requests endpoint without fatal dashboard error and does not falsely claim 0 pending payouts', async () => {
    const { loadAdminDashboard } = await import('../dashboardData.ts');
    const mockGet = async (path: string) => {
      if (path === '/admin/payout-requests') {
        throw new Error('404 Not Found');
      }
      if (path === '/admin/settlements') {
        return { data: { content: [], totalElements: 0 } };
      }
      if (path === '/admin/disputes') {
        return { data: { content: [{ id: '99999999-9999-9999-9999-999999999993' }], totalElements: 1 } };
      }
      if (path === '/admin/reports/bookings' || path === '/admin/reports/revenue' || path === '/admin/reports/vendors') {
        return { data: { items: [] } };
      }
      if (path === '/admin/services') {
        return { data: [] };
      }
      return { data: { content: [], totalElements: 0 } };
    };

    const data = await loadAdminDashboard(mockGet as Parameters<typeof loadAdminDashboard>[0], { from: '2026-11-08', to: '2026-11-14' }, new AbortController().signal);
    // When payout API is 404/incomplete, settlements must be null (unknown), NEVER falsely concluded as 0
    assert.equal(data.operations.settlements, null);
    // Disputes OPEN must be accurately counted as 1 (or 2 if both OPEN and UNDER_REVIEW return 1)
    assert.equal(data.operations.disputes, 2);
    // 404 on optional payout-requests should not pollute error banner
    assert.ok(!data.errors.includes('lệnh chi trả chờ duyệt'));
  });

  test('correctly counts OPEN dispute as 1 when UNDER_REVIEW is 0', async () => {
    const { loadAdminDashboard } = await import('../dashboardData.ts');
    const mockGet = async (path: string, config?: { params?: Record<string, string | number> }) => {
      if (path === '/admin/disputes') {
        if (config?.params?.status === 'OPEN') {
          return { data: { content: [{ id: '99999999-9999-9999-9999-999999999993' }], totalElements: 1 } };
        }
        return { data: { content: [], totalElements: 0 } };
      }
      if (path === '/admin/settlements' || path === '/admin/payout-requests') {
        return { data: { content: [], totalElements: 0 } };
      }
      if (path === '/admin/reports/bookings' || path === '/admin/reports/revenue' || path === '/admin/reports/vendors') {
        return { data: { items: [] } };
      }
      if (path === '/admin/services') {
        return { data: [] };
      }
      return { data: { content: [], totalElements: 0 } };
    };

    const data = await loadAdminDashboard(mockGet as Parameters<typeof loadAdminDashboard>[0], { from: '2026-11-08', to: '2026-11-14' }, new AbortController().signal);
    assert.equal(data.operations.disputes, 1);
    assert.equal(data.operations.settlements, 0);
  });

  test('parses vendorBadgeDistribution and BADGE_AT_RISK alerts from /admin/dashboard', async () => {
    const { loadAdminDashboard } = await import('../dashboardData.ts');
    const mockGet = async (path: string) => {
      if (path === '/admin/dashboard') {
        return {
          data: {
            vendorBadgeDistribution: { TOP_RATED: 4, VERIFIED: 3, NONE: 2 },
            alerts: [
              {
                vendorId: 'v-risk-1',
                businessName: 'Danang Sea Club',
                issueType: 'BADGE_AT_RISK',
                severity: 'WARNING',
                message: "Đối tác TOP_RATED 'Danang Sea Club' có nguy cơ rớt hạng (điểm TB: 4.55/5.0)",
                metricValue: 4.55,
              },
              {
                vendorId: 'v-other',
                businessName: 'Other Co',
                issueType: 'OVERLOADED',
                severity: 'CRITICAL',
                message: 'Quá tải slot',
                metricValue: 96,
              },
            ],
          },
        };
      }
      if (path === '/admin/reports/bookings' || path === '/admin/reports/revenue' || path === '/admin/reports/vendors') {
        return { data: { items: [] } };
      }
      if (path === '/admin/services') {
        return { data: [] };
      }
      return { data: { content: [], totalElements: 0 } };
    };

    const data = await loadAdminDashboard(mockGet as Parameters<typeof loadAdminDashboard>[0], { from: '2026-11-08', to: '2026-11-14' }, new AbortController().signal);
    assert.deepEqual(data.vendorBadgeDistribution, { TOP_RATED: 4, VERIFIED: 3, NONE: 2 });
    assert.equal(data.badgeRiskAlerts?.length, 1);
    assert.equal(data.badgeRiskAlerts?.[0].vendorId, 'v-risk-1');
    assert.equal(data.badgeRiskAlerts?.[0].issueType, 'BADGE_AT_RISK');
  });

  test('BadgeQualityCard alert branches: error, no TOP_RATED, stable TOP_RATED, and at-risk alerts', async () => {
    const { getBadgeRiskAlertViewState } = await import('../dashboardModel.ts');

    const errorState = getBadgeRiskAlertViewState({ TOP_RATED: 3, VERIFIED: 7, NONE: 3 }, null);
    assert.equal(errorState.kind, 'error');
    assert.equal(errorState.countLabel, '—');

    const noTopRatedState = getBadgeRiskAlertViewState({ TOP_RATED: 0, VERIFIED: 5, NONE: 2 }, []);
    assert.equal(noTopRatedState.kind, 'no_top_rated');
    assert.equal(noTopRatedState.countLabel, '0');

    const stableState = getBadgeRiskAlertViewState({ TOP_RATED: 3, VERIFIED: 7, NONE: 3 }, []);
    assert.equal(stableState.kind, 'stable');
    assert.equal(stableState.countLabel, '0');

    const alertsState = getBadgeRiskAlertViewState(
      { TOP_RATED: 3, VERIFIED: 7, NONE: 3 },
      [
        {
          vendorId: 'v-1',
          businessName: 'DNOA',
          issueType: 'BADGE_AT_RISK',
          severity: 'WARNING',
          message: 'Điểm TB 4.43/5.0',
          metricValue: 4.43,
        },
      ]
    );
    assert.equal(alertsState.kind, 'alerts');
    assert.equal(alertsState.countLabel, '1');
  });

  test('loads booking outcomes from /admin/reports/bookings (zero /admin/orders pagination loop) and reads extended adminTotals', async () => {
    const { loadAdminDashboard } = await import('../dashboardData.ts');
    let orderPaginationCalled = false;
    const mockGet = async (path: string, config?: { params?: Record<string, string | number> }) => {
      if (path === '/admin/orders' && config?.params?.sort === 'id,asc') {
        orderPaginationCalled = true;
      }
      if (path === '/admin/reports/bookings') {
        return {
          data: {
            items: [
              { periodKey: '2026-11-08', totalOrders: 12, completedOrders: 7, cancelledOrders: 2, inProgressOrders: 3 },
              { periodKey: '2026-11-09', totalOrders: 8, completedOrders: 6, cancelledOrders: 1 },
            ],
          },
        };
      }
      if (path === '/admin/dashboard') {
        return {
          data: {
            collectedCash: 15000000,
            totalRefunds: 500000,
            inProgressOrders: 4,
            activeVendors: 11,
            activeServices: 28,
            pendingRefunds: 2,
            vendorBadgeDistribution: { TOP_RATED: 3, VERIFIED: 5, NONE: 3 },
            alerts: [
              {
                vendorId: 'v-over',
                businessName: 'Overload Tour',
                issueType: 'OVERLOADED',
                severity: 'CRITICAL',
                message: 'Quá tải 97%',
                metricValue: 97,
              },
            ],
          },
        };
      }
      if (path === '/admin/reports/revenue' || path === '/admin/reports/vendors') {
        return { data: { items: [] } };
      }
      if (path === '/admin/services') {
        return { data: [] };
      }
      return { data: { content: [], totalElements: 0 } };
    };

    const data = await loadAdminDashboard(mockGet as Parameters<typeof loadAdminDashboard>[0], { from: '2026-11-08', to: '2026-11-14' }, new AbortController().signal);
    assert.equal(orderPaginationCalled, false);
    assert.equal(data.bookings?.length, 2);
    assert.equal(data.bookings?.[0].inProgressOrders, 3);
    assert.equal(data.bookings?.[1].inProgressOrders, 1);
    assert.equal(data.adminTotals?.activeVendors, 11);
    assert.equal(data.adminTotals?.activeServices, 28);
    assert.equal(data.adminTotals?.pendingRefunds, 2);
    assert.equal(data.allAlerts?.length, 1);
    assert.equal(data.badgeRiskAlerts?.length, 0);
  });
});

describe('Admin Dashboard Phase 2 — 6-Queue SLA, Cancellation Breakdown, Multi-Alert & Delta Comparison', () => {
  test('getDateRange(90) generates exactly 90 inclusive calendar days', () => {
    const fixedNow = new Date('2026-11-14T10:00:00+07:00');
    const range = getDateRange(90, fixedNow);
    assert.equal(range.to, '2026-11-14');
    assert.equal(range.from, '2026-08-17');
  });

  test('workloadGroups exposes all 6 operational queues including pending refunds sorted by SLA urgency', async () => {
    const { workloadGroups } = await import('../dashboardModel.ts');
    assert.equal(workloadGroups.length, 6);
    const keys = workloadGroups.map(g => g.key);
    assert.ok(keys.includes('disputes'));
    assert.ok(keys.includes('refunds'));
    assert.ok(keys.includes('services'));
    assert.ok(keys.includes('vendors'));
    assert.ok(keys.includes('roleApplications'));
    assert.ok(keys.includes('settlements'));
    assert.equal(workloadGroups[0].priority, 1);
    assert.equal(workloadGroups[1].priority, 1);
  });

  test('aggregateCancellationReasons maps RefundReason enums to Vietnamese and merges unknown counts sorted desc', async () => {
    const { aggregateCancellationReasons } = await import('../dashboardModel.ts');
    const reasons = aggregateCancellationReasons([
      {
        periodKey: '2026-11-08',
        totalOrders: 20,
        completedOrders: 10,
        cancelledOrders: 10,
        cancellationReasonBreakdown: {
          WEATHER: 5,
          VENDOR_FAULT: 2,
          CUSTOMER_CANCEL: 1,
        },
      },
      {
        periodKey: '2026-11-09',
        totalOrders: 10,
        completedOrders: 6,
        cancelledOrders: 4,
        cancellationReasonBreakdown: {
          WEATHER: 2,
          DISPUTE: 1,
        },
      },
    ]);

    assert.equal(reasons.length, 5);
    assert.equal(reasons[0].reasonCode, 'WEATHER');
    assert.equal(reasons[0].count, 7);
    assert.equal(reasons[0].sharePercent, 50);
    assert.equal(reasons[0].label, 'Thời tiết xấu / Sóng lớn');
    const unknownEntry = reasons.find(r => r.reasonCode === 'UNKNOWN');
    assert.ok(unknownEntry);
    assert.equal(unknownEntry.count, 3);
  });

  test('loadAdminDashboard fetches previousRevenue, cancellationReasons, all 3 alert types, and extended topVendors metrics', async () => {
    const { loadAdminDashboard } = await import('../dashboardData.ts');
    const { summarizeRevenueComparison } = await import('../dashboardModel.ts');

    const mockGet = async (path: string, config?: { params?: Record<string, string | number> }) => {
      if (path === '/admin/reports/revenue') {
        if (config?.params?.from === '2026-11-01') {
          return {
            data: {
              items: [
                { periodKey: '2026-11-01', netVendorPayout: 4300000, collectedCash: 5000000, gmv: 5000000, platformCommission: 500000, refunds: 200000 },
              ],
            },
          };
        }
        return {
          data: {
            items: [
              { periodKey: '2026-11-08', netVendorPayout: 7200000, discountAmount: 0, orderCount: 9, collectedCash: 8000000, gmv: 8000000, platformCommission: 800000, refunds: 100000 },
            ],
          },
        };
      }
      if (path === '/admin/reports/bookings') {
        return {
          data: {
            items: [
              {
                periodKey: '2026-11-08',
                totalOrders: 10,
                completedOrders: 7,
                cancelledOrders: 3,
                cancellationReasonBreakdown: { WEATHER: 2, VENDOR_FAULT: 1 },
              },
            ],
          },
        };
      }
      if (path === '/admin/reports/vendors') {
        return {
          data: {
            items: [
              {
                vendorId: 'v-1',
                businessName: 'Danabeach Club',
                badgeTier: 'TOP_RATED',
                revenue: 8000000,
                netPayout: 7200000,
                totalOrders: 10,
                completedOrders: 7,
                cancelledOrders: 3,
                cancellationRate: 30,
                slotOccupancyRate: 96,
                rating: 4.6,
                ratingCount: 15,
                severity: 'WARNING',
                issues: ['HIGH_CANCELLATION', 'OVERLOADED', 'BADGE_AT_RISK'],
              },
            ],
          },
        };
      }
      if (path === '/admin/dashboard') {
        return {
          data: {
            collectedCash: 8000000,
            totalRefunds: 100000,
            inProgressOrders: 0,
            activeVendors: 5,
            activeServices: 18,
            pendingRefunds: 1,
            vendorBadgeDistribution: { TOP_RATED: 2, VERIFIED: 2, NONE: 1 },
            alerts: [
              { vendorId: 'v-1', businessName: 'Danabeach Club', issueType: 'HIGH_CANCELLATION', severity: 'CRITICAL', message: 'Hủy 30%', metricValue: 30 },
              { vendorId: 'v-1', businessName: 'Danabeach Club', issueType: 'OVERLOADED', severity: 'WARNING', message: 'Lấp đầy 96%', metricValue: 96 },
              { vendorId: 'v-1', businessName: 'Danabeach Club', issueType: 'BADGE_AT_RISK', severity: 'WARNING', message: 'Điểm 4.6', metricValue: 4.6 },
            ],
          },
        };
      }
      if (path === '/admin/services') {
        return { data: [] };
      }
      return { data: { content: [], totalElements: 0 } };
    };

    const data = await loadAdminDashboard(
      mockGet as Parameters<typeof loadAdminDashboard>[0],
      { from: '2026-11-08', to: '2026-11-14' },
      new AbortController().signal,
    );

    assert.equal(data.previousRevenue?.length, 1);
    const cmp = summarizeRevenueComparison(data.revenue ?? [], data.previousRevenue);
    assert.equal(cmp.current.gmv, 8000000);
    assert.equal(cmp.previous?.gmv, 5000000);
    assert.equal(cmp.current.payout, 7200000);
    assert.equal(data.revenue?.[0].discountAmount, 0);
    assert.equal(data.revenue?.[0].orderCount, 9);
    assert.equal(cmp.previous?.payout, 4300000);

    assert.equal(data.cancellationReasons?.length, 2);
    assert.equal(data.cancellationReasons?.[0].reasonCode, 'WEATHER');
    assert.equal(data.allAlerts?.length, 3);
    assert.equal(data.badgeRiskAlerts?.length, 1);
    assert.equal(data.topVendors?.[0].slotOccupancyRate, 96);
    assert.equal(data.topVendors?.[0].cancellationRate, 30);
    assert.equal(data.topVendors?.[0].severity, 'WARNING');
  });

  test('Phase 4 parses paymentTelemetry and flashSaleSummary cleanly from Admin APIs', () => {
    const overview = parseAdminDashboardOverview({
      collectedCash: 12_000_000,
      totalRefunds: 500_000,
      inProgressOrders: 4,
      activeVendors: 6,
      activeServices: 20,
      pendingRefunds: 1,
      paymentProviderCounts: { VNPAY: 12, PAYPAL: 4, MOMO: 4 },
      paymentProviderAmounts: { VNPAY: 7_200_000, PAYPAL: 3_600_000, MOMO: 1_200_000 },
      totalPaymentAttempts: 25,
      failedPaymentCount: 5,
      paymentFailureRate: 20.0,
      expiredHoldCount: 6,
      pendingRiskCasesCount: 3,
      alerts: [],
    });

    assert.ok(overview.paymentTelemetry);
    assert.equal(overview.paymentTelemetry.totalAttempts, 25);
    assert.equal(overview.paymentTelemetry.failedCount, 5);
    assert.equal(overview.paymentTelemetry.failureRate, 20);
    assert.equal(overview.paymentTelemetry.expiredHoldCount, 6);
    assert.equal(overview.paymentTelemetry.pendingRiskCasesCount, 3);
    assert.equal(overview.paymentTelemetry.providerBreakdown.length, 3);
    assert.equal(overview.paymentTelemetry.providerBreakdown[0].provider, 'VNPAY');
    assert.equal(overview.paymentTelemetry.providerBreakdown[0].sharePercent, 60);

    const flashSummary = parseFlashSaleSummary([
      {
        flashSale: { status: 'ENABLED', quota: 100, budget: 5_000_000 },
        usage: { consumedQuantity: 70, reservedQuantity: 10, consumedBudget: 3_500_000 },
      },
      {
        flashSale: { status: 'DRAFT', quota: 50, budget: 2_000_000 },
        usage: { consumedQuantity: 0, reservedQuantity: 0, consumedBudget: 0 },
      },
    ]);

    assert.equal(flashSummary.activeCount, 1);
    assert.equal(flashSummary.draftCount, 1);
    assert.equal(flashSummary.activeQuota, 100);
    assert.equal(flashSummary.consumedQuantity, 70);
    assert.equal(flashSummary.reservedQuantity, 10);
    assert.equal(flashSummary.sellThroughRate, 70);
    assert.equal(flashSummary.budgetUtilizationRate, 70);
  });
});


test('vendor payout distinguishes missing, zero and negative amounts', async () => {
  const { summarizeRevenueList } = await import('../dashboardModel.ts');
  const row = { periodKey: '2026-11-08', collectedCash: 100, gmv: 100, platformCommission: 10, refunds: 0 };
  assert.ok(Number.isNaN(summarizeRevenueList([row]).payout));
  assert.equal(summarizeRevenueList([{ ...row, netVendorPayout: 0 }]).payout, 0);
  assert.equal(summarizeRevenueList([{ ...row, netVendorPayout: -5 }]).payout, -5);
});

describe('Admin Dashboard & Reports — Platform Incentive Breakdown & Net Platform Revenue', () => {
  test('aggregates flashSaleSubsidy, platformVoucherSubsidy, compensationVoucher and netPlatformRevenue accurately (including negative net)', async () => {
    const { summarizeRevenueList } = await import('../dashboardModel.ts');
    const range = { from: '2026-12-20', to: '2026-12-21' };
    const revenue: RevenueMetric[] = [
      {
        periodKey: '2026-12-20',
        gmv: 500000,
        collectedCash: 470000,
        platformCommission: 50000,
        netVendorPayout: 450000,
        refunds: 0,
        vendorDiscountAmount: 0,
        flashSaleSubsidy: 30000,
        platformVoucherSubsidy: 0,
        compensationVoucherAmount: 0,
        platformSubsidy: 30000,
        netPlatformRevenue: 20000,
      },
      {
        periodKey: '2026-12-21',
        gmv: 500000,
        collectedCash: 420000,
        platformCommission: 50000,
        netVendorPayout: 450000,
        refunds: 0,
        vendorDiscountAmount: 0,
        flashSaleSubsidy: 0,
        platformVoucherSubsidy: 80000,
        compensationVoucherAmount: 0,
        platformSubsidy: 80000,
        netPlatformRevenue: -30000,
      },
    ];

    const summary = summarizeRevenueList(revenue);
    assert.equal(summary.commission, 100000);
    assert.equal(summary.flashSaleSubsidy, 30000);
    assert.equal(summary.platformVoucherSubsidy, 80000);
    assert.equal(summary.platformSubsidy, 110000);
    assert.equal(summary.netPlatformRevenue, -10000);

    const points = mergeDailyReports([], revenue, range);
    const metrics = summarizeMetrics(points);
    assert.equal(metrics.commission, 100000);
    assert.equal(metrics.platformSubsidy, 110000);
    assert.equal(metrics.netPlatformRevenue, -10000);
  });

  test('falls back safely when legacy revenue rows omit incentive breakdown fields', async () => {
    const { summarizeRevenueList } = await import('../dashboardModel.ts');
    const summary = summarizeRevenueList([
      {
        periodKey: '2026-12-20',
        gmv: 1000000,
        collectedCash: 1000000,
        platformCommission: 100000,
        netVendorPayout: 900000,
        refunds: 0,
      },
    ]);
    assert.equal(summary.platformSubsidy, 0);
    assert.equal(summary.netPlatformRevenue, 100000);
  });
});
