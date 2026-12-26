import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bucketHourlyCapacity,
  buildCashflowAllocationModel,
  buildCashflowWaterfallSummary,
  buildContinuousDailyTrend,
  buildRatingDistribution5To1,
  clampOccupancyRate,
  computeNoShowRate,
  parseTimeToMinutes,
  reconcileCrossScreenRevenue,
  resolveServiceRevenueChart,
} from "../vendorAnalyticsHelpers.ts";

describe("vendorAnalyticsHelpers — continuous daily trend & 30d completeness", () => {
  it("generates all 30 continuous calendar days without skipping even days or truncating to 28", () => {
    const range = { from: "2026-10-01", to: "2026-10-30" };
    // Simulate 160 orders distributed across even and odd days
    const revenueItems = Array.from({ length: 30 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, "0");
      return {
        periodKey: `2026-10-${day}`,
        gmv: 1_000_000,
        discountAmount: 0,
        collectedCash: 1_000_000,
        refunds: 0,
        platformCommission: 100_000,
        netVendorPayout: 900_000,
        orderCount: idx < 10 ? 6 : 5, // sums to 160 orders
      };
    });

    const bookingItems = [
      {
        periodKey: "2026-10-02",
        totalOrders: 6,
        completedOrders: 5,
        cancelledOrders: 1,
        cancellationReasonBreakdown: {},
      },
      {
        periodKey: "2026-10-20",
        totalOrders: 5,
        completedOrders: 5,
        cancelledOrders: 0,
        cancellationReasonBreakdown: {},
      },
    ];

    const series = buildContinuousDailyTrend(revenueItems, bookingItems, range);
    assert.equal(series.length, 30);
    // Even days like Oct 02 and Oct 20 are preserved
    const oct02 = series.find((p) => p.date === "2026-10-02");
    const oct20 = series.find((p) => p.date === "2026-10-20");
    assert.equal(oct02?.revenue, 1_000_000);
    assert.equal(oct20?.revenue, 1_000_000);

    const totalRevenue = series.reduce((sum, p) => sum + p.revenue, 0);
    const totalPaidOrders = series.reduce((sum, p) => sum + p.paidOrders, 0);
    assert.equal(totalRevenue, 30_000_000);
    assert.equal(totalPaidOrders, 160);
  });
});

describe("vendorAnalyticsHelpers — minute-accurate hourly bucketing & occupancy clamping", () => {
  it("parses HH:mm and slot range strings into exact minutes", () => {
    assert.equal(parseTimeToMinutes("07:00"), 420);
    assert.equal(parseTimeToMinutes("08:30 - 10:00"), 510);
    assert.equal(parseTimeToMinutes("16:30:00"), 990);
    assert.equal(parseTimeToMinutes("invalid"), null);
  });

  it("buckets real slot times chronologically without hardcoding 6 fixed slots", () => {
    const slots = [
      { time: "16:30 - 18:00", booked: 5, capacity: 10 },
      { time: "07:00 - 08:30", booked: 8, capacity: 10 },
      { time: "08:30 - 10:00", booked: 12, capacity: 10 },
      { time: "08:30 - 10:00", booked: 4, capacity: 10 },
    ];

    const result = bucketHourlyCapacity(slots);
    assert.deepEqual(
      result.map((s) => s.slotTime),
      ["07:00", "08:30", "16:30"],
    );
    assert.equal(result[0].bookedSeats, 8);
    assert.equal(result[0].occupancyRate, 80);
    assert.equal(result[1].bookedSeats, 16);
    assert.equal(result[1].capacity, 20);
    assert.equal(result[1].occupancyRate, 80);
    assert.equal(result[2].bookedSeats, 5);
    assert.equal(result[2].occupancyRate, 50);
  });

  it("clamps occupancyRate strictly within [0, 100]% and handles zero capacity", () => {
    assert.equal(clampOccupancyRate(10, 0), 0);
    assert.equal(clampOccupancyRate(0, 20), 0);
    assert.equal(clampOccupancyRate(15, 20), 75);
    assert.equal(clampOccupancyRate(25, 20), 100);
  });
});

describe("vendorAnalyticsHelpers — Phase 3 rating bars, service breakdown mode & cashflow waterfall", () => {
  it("buildRatingDistribution5To1 always outputs 5★ down to 1★ buckets accurately", () => {
    const empty = buildRatingDistribution5To1([]);
    assert.deepEqual(empty.map((b) => b.star), [5, 4, 3, 2, 1]);
    assert.ok(empty.every((b) => b.count === 0 && b.percentage === 0));

    const dist = buildRatingDistribution5To1([5, 5, 4, 3, 2, 1, 4.7, 5]);
    assert.deepEqual(dist.map((b) => b.star), [5, 4, 3, 2, 1]);
    assert.equal(dist[0].count, 4); // three 5s + 4.7 rounded to 5
    assert.equal(dist[0].percentage, 50);
    assert.equal(dist[1].count, 1);
    assert.equal(dist[2].count, 1);
    assert.equal(dist[3].count, 1);
    assert.equal(dist[4].count, 1);
  });

  it("resolveServiceRevenueChart keeps donut (<=4 slices) for <=4 services and switches to horizontal_bar for >4 services", () => {
    const fourServices = [
      { name: "Dù bay", rev: 5_000_000 },
      { name: "Jetski", rev: 3_000_000 },
      { name: "Lặn san hô", rev: 2_000_000 },
      { name: "SUP", rev: 0 },
    ];
    const smallModel = resolveServiceRevenueChart(fourServices, (s) => s.name, (s) => s.rev);
    assert.equal(smallModel.mode, "donut");
    assert.equal(smallModel.donutSlices.length, 3);
    assert.equal(smallModel.totalRevenue, 10_000_000);

    const sixServices = [
      { name: "A", rev: 6_000_000 },
      { name: "B", rev: 4_000_000 },
      { name: "C", rev: 3_000_000 },
      { name: "D", rev: 2_000_000 },
      { name: "E", rev: 1_500_000 },
      { name: "F", rev: 500_000 },
    ];
    const largeModel = resolveServiceRevenueChart(sixServices, (s) => s.name, (s) => s.rev);
    assert.equal(largeModel.mode, "horizontal_bar");
    assert.equal(largeModel.positiveCount, 6);
    assert.equal(largeModel.donutSlices.length, 4);
    assert.equal(
      largeModel.donutSlices.reduce((sum, s) => sum + s.value, 0),
      17_000_000,
    );
    assert.equal(largeModel.sortedBars[0].label, "A");
  });

  it("buildCashflowWaterfallSummary computes accurate 7-step cashflow bases and netAfterDeductions", () => {
    const summary = buildCashflowWaterfallSummary({
      gmv: 20_000_000,
      discount: 1_000_000,
      collectedCash: 19_000_000,
      refunds: 2_000_000,
      commission: 1_700_000,
      inEscrow: 4_500_000,
      available: 10_800_000,
    });

    assert.equal(summary.steps.length, 7);
    assert.deepEqual(
      summary.steps.map((s) => s.key),
      ["gmv", "discount", "collectedCash", "refunds", "commission", "inEscrow", "available"],
    );
    assert.equal(summary.steps[0].barValue, 20_000_000);
    assert.equal(summary.steps[1].base, 19_000_000);
    assert.equal(summary.steps[1].barValue, 1_000_000);
    assert.equal(summary.steps[3].base, 17_000_000);
    assert.equal(summary.steps[3].barValue, 2_000_000);
    assert.equal(summary.steps[4].base, 15_300_000);
    assert.equal(summary.steps[4].barValue, 1_700_000);
    assert.equal(summary.netAfterDeductions, 15_300_000);
    assert.equal(summary.steps[5].barValue, 4_500_000);
    assert.equal(summary.steps[6].barValue, 10_800_000);
  });
});

describe("vendorAnalyticsHelpers — Phase 4 No-Show rate & cross-screen 0 VND reconciliation", () => {
  it("computeNoShowRate calculates accurate clamped [0, 100]% rates and safe zero denominators", () => {
    assert.equal(computeNoShowRate(0, 0), 0);
    assert.equal(computeNoShowRate(10, 0), 0);
    assert.equal(computeNoShowRate(3, 1), 25);
    assert.equal(computeNoShowRate(9, 1), 10);
    assert.equal(computeNoShowRate(0, 5), 100);
  });

  it("reconcileCrossScreenRevenue guarantees 0 VND diff across Revenue report & Breakdown SSOT", () => {
    const items = [
      {
        periodKey: "2026-10-01",
        gmv: 5_000_000,
        discountAmount: 200_000,
        collectedCash: 4_800_000,
        refunds: 300_000,
        platformCommission: 450_000,
        netVendorPayout: 4_050_000,
        orderCount: 8,
      },
      {
        periodKey: "2026-10-02",
        gmv: 7_000_000,
        discountAmount: 0,
        collectedCash: 7_000_000,
        refunds: 0,
        platformCommission: 700_000,
        netVendorPayout: 6_300_000,
        orderCount: 12,
      },
    ];

    const ok = reconcileCrossScreenRevenue({
      revenueReportItems: items,
      breakdownCollectedCash: 11_800_000,
      breakdownNetPayout: 10_350_000,
    });
    assert.equal(ok.collectedDiff, 0);
    assert.equal(ok.netDiff, 0);
    assert.equal(ok.isReconciled, true);

    const drift = reconcileCrossScreenRevenue({
      revenueReportItems: items,
      breakdownCollectedCash: 11_799_000,
      breakdownNetPayout: 10_350_000,
    });
    assert.equal(drift.collectedDiff, 1_000);
    assert.equal(drift.isReconciled, false);
  });
});

describe("vendorAnalyticsHelpers — 2-tier 100% Cashflow Allocation model", () => {
  it("computes accurate Tier 1 GMV composition and Tier 2 pending settlement shares for live Danabeach-like period", () => {
    const model = buildCashflowAllocationModel({
      gmv: 2_300_000,
      discount: 165_000,
      collectedCash: 2_135_000,
      refunds: 0,
      commission: 230_000,
      netPayout: 1_905_000,
      inEscrow: 0,
      available: 0,
    });

    assert.equal(model.netRetentionRate, 82.8);
    assert.equal(model.gmvComposition.total, 2_300_000);
    assert.deepEqual(
      model.gmvComposition.segments.map((s) => [s.key, s.amount, s.pct]),
      [
        ["net", 1_905_000, 82.8],
        ["commission", 230_000, 10],
        ["discount", 165_000, 7.2],
        ["refunds", 0, 0],
      ],
    );
    assert.equal(model.pendingSettlement, 1_905_000);
    assert.equal(model.settlementStatus.total, 1_905_000);
    assert.deepEqual(
      model.settlementStatus.segments.map((s) => [s.key, s.amount, s.pct]),
      [
        ["available", 0, 0],
        ["pendingSettlement", 1_905_000, 100],
        ["inEscrow", 0, 0],
      ],
    );
  });

  it("handles mixed wallet state with available balance, escrow, and refunds", () => {
    const model = buildCashflowAllocationModel({
      gmv: 20_000_000,
      discount: 1_000_000,
      collectedCash: 19_000_000,
      refunds: 2_000_000,
      commission: 1_700_000,
      inEscrow: 4_500_000,
      available: 5_000_000,
    });

    assert.equal(model.netPayout, 15_300_000);
    assert.equal(model.netRetentionRate, 76.5);
    assert.equal(model.pendingSettlement, 10_800_000);
    assert.equal(model.settlementStatus.total, 20_300_000);
    assert.deepEqual(
      model.gmvComposition.segments.map((s) => [s.key, s.pct]),
      [
        ["net", 76.5],
        ["commission", 8.5],
        ["discount", 5],
        ["refunds", 10],
      ],
    );
    assert.deepEqual(
      model.settlementStatus.segments.map((s) => [s.key, s.amount, s.pct]),
      [
        ["available", 5_000_000, 24.6],
        ["pendingSettlement", 10_800_000, 53.2],
        ["inEscrow", 4_500_000, 22.2],
      ],
    );
  });

  it("returns zero percentages without NaN on an empty zero-transaction period", () => {
    const model = buildCashflowAllocationModel({
      gmv: 0,
      discount: 0,
      collectedCash: 0,
      refunds: 0,
      commission: 0,
      netPayout: 0,
      inEscrow: 0,
      available: 0,
    });

    assert.equal(model.netRetentionRate, 0);
    assert.equal(model.gmvComposition.total, 0);
    assert.equal(model.settlementStatus.total, 0);
    assert.ok(model.gmvComposition.segments.every((s) => s.pct === 0 && !Number.isNaN(s.pct)));
    assert.ok(model.settlementStatus.segments.every((s) => s.pct === 0 && !Number.isNaN(s.pct)));
  });

  it("handles platform-subsidized voucher (Danabeach 6.210.000 GMV / 16.000 subsidy -> 5.899.500 netPayout)", () => {
    const model = buildCashflowAllocationModel({
      gmv: 6_210_000,
      discount: 16_000,
      collectedCash: 6_194_000,
      refunds: 0,
      commission: 310_500,
      netPayout: 5_899_500,
      inEscrow: 0,
      available: 0,
    });

    assert.equal(model.netPayout, 5_899_500);
    assert.equal(model.platformSubsidy, 16_000);
    assert.equal(model.vendorDiscount, 0);
    assert.equal(model.netRetentionRate, 95);
    assert.deepEqual(
      model.gmvComposition.segments.map((s) => [s.key, s.amount, s.pct]),
      [
        ["net", 5_899_500, 95],
        ["commission", 310_500, 5],
        ["discount", 0, 0],
        ["refunds", 0, 0],
      ],
    );
  });
});
