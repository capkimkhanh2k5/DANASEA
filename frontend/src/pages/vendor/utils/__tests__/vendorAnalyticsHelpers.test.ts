import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bucketHourlyCapacity,
  buildContinuousDailyTrend,
  clampOccupancyRate,
  parseTimeToMinutes,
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
