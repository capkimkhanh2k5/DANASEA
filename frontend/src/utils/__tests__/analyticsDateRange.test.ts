import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addDaysIso,
  computePreviousRange,
  diffDaysInclusive,
  enumerateIsoDates,
  formatPeriodDelta,
  formatVietnamIsoDate,
  getPresetDateRange,
  groupTopNWithOther,
  isValidIsoDateRange,
} from "../analyticsDateRange.ts";

describe("analyticsDateRange — Vietnam timezone & preset ranges", () => {
  it("formats timestamps crossing UTC midnight into Asia/Ho_Chi_Minh date", () => {
    // 2026-12-24 18:30:00 UTC === 2026-12-25 01:30:00 Asia/Ho_Chi_Minh
    const utcEvening = new Date("2026-12-24T18:30:00Z");
    assert.equal(formatVietnamIsoDate(utcEvening), "2026-12-25");
  });

  it("computes exact inclusive spans for today, 7d, 30d, 90d, and 12m", () => {
    const fixedNow = new Date("2026-11-14T10:00:00+07:00");

    const today = getPresetDateRange("today", fixedNow);
    assert.deepEqual(today, { from: "2026-11-14", to: "2026-11-14" });
    assert.equal(diffDaysInclusive(today.from, today.to), 1);

    const week = getPresetDateRange("7d", fixedNow);
    assert.deepEqual(week, { from: "2026-11-08", to: "2026-11-14" });
    assert.equal(diffDaysInclusive(week.from, week.to), 7);

    const month = getPresetDateRange("30d", fixedNow);
    assert.deepEqual(month, { from: "2026-10-16", to: "2026-11-14" });
    assert.equal(diffDaysInclusive(month.from, month.to), 30);

    const quarter = getPresetDateRange("90d", fixedNow);
    assert.equal(diffDaysInclusive(quarter.from, quarter.to), 90);

    const year = getPresetDateRange("12m", fixedNow);
    assert.equal(diffDaysInclusive(year.from, year.to), 365);
  });
});

describe("analyticsDateRange — previous period & validation", () => {
  it("computes preceding period across month and leap-year boundaries", () => {
    assert.deepEqual(
      computePreviousRange({ from: "2026-11-08", to: "2026-11-14" }),
      { from: "2026-11-01", to: "2026-11-07" },
    );

    // Leap year: 2024-02 had 29 days
    assert.deepEqual(
      computePreviousRange({ from: "2024-03-01", to: "2024-03-07" }),
      { from: "2024-02-23", to: "2024-02-29" },
    );

    // Custom 10-day span
    const customPrev = computePreviousRange({ from: "2026-05-10", to: "2026-05-19" });
    assert.deepEqual(customPrev, { from: "2026-04-30", to: "2026-05-09" });
    assert.equal(diffDaysInclusive(customPrev.from, customPrev.to), 10);
  });

  it("validates ISO calendar dates, ordering, and maxDate bounds", () => {
    assert.equal(isValidIsoDateRange("2026-11-01", "2026-11-14", "2026-11-14"), true);
    assert.equal(isValidIsoDateRange("2026-11-15", "2026-11-14"), false);
    assert.equal(isValidIsoDateRange("2026-11-01", "2026-11-15", "2026-11-14"), false);
    assert.equal(isValidIsoDateRange("2026-02-30", "2026-03-05"), false);
    assert.equal(addDaysIso("2026-01-01", -1), "2025-12-31");
  });

  it("enumerates continuous calendar days without skipping", () => {
    const days = enumerateIsoDates({ from: "2026-10-30", to: "2026-11-02" });
    assert.deepEqual(days, ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    assert.deepEqual(enumerateIsoDates({ from: "2026-11-05", to: "2026-11-01" }), []);
  });
});

describe("analyticsDateRange — period delta & donut slice capping", () => {
  it("formats positive, negative, flat, and missing previous-period deltas", () => {
    const up = formatPeriodDelta(125, 100);
    assert.equal(up.direction, "up");
    assert.equal(up.percentChange, 25);
    assert.equal(up.label, "+25% so với kỳ trước");

    const down = formatPeriodDelta(80, 100);
    assert.equal(down.direction, "down");
    assert.equal(down.percentChange, -20);
    assert.equal(down.label, "-20% so với kỳ trước");

    const flat = formatPeriodDelta(100, 100);
    assert.equal(flat.direction, "flat");
    assert.equal(flat.percentChange, 0);
    assert.equal(flat.label, "0% so với kỳ trước");

    const zeroPrev = formatPeriodDelta(500, 0);
    assert.equal(zeroPrev.direction, "none");
    assert.equal(zeroPrev.percentChange, null);
    assert.equal(zeroPrev.label, undefined);

    const nullPrev = formatPeriodDelta(500, null);
    assert.equal(nullPrev.direction, "none");
    assert.equal(nullPrev.label, undefined);
  });

  it("groups top slices + other while preserving exact total sum and max 4 slices", () => {
    assert.deepEqual(
      groupTopNWithOther([], (x: { name: string }) => x.name, () => 0),
      [],
    );

    const three = [
      { name: "Tour A", rev: 100 },
      { name: "Tour B", rev: 300 },
      { name: "Tour C", rev: 200 },
    ];
    const res3 = groupTopNWithOther(three, (x) => x.name, (x) => x.rev);
    assert.equal(res3.length, 3);
    assert.deepEqual(
      res3.map((s) => s.label),
      ["Tour B", "Tour C", "Tour A"],
    );
    assert.equal(res3.every((s) => !s.isOther), true);

    const four = [...three, { name: "Tour D", rev: 50 }];
    const res4 = groupTopNWithOther(four, (x) => x.name, (x) => x.rev);
    assert.equal(res4.length, 4);
    assert.equal(res4.every((s) => !s.isOther), true);

    const seven = [
      { name: "S1", rev: 1000 },
      { name: "S2", rev: 800 },
      { name: "S3", rev: 600 },
      { name: "S4", rev: 400 },
      { name: "S5", rev: 300 },
      { name: "S6", rev: 200 },
      { name: "S7", rev: 0 },
      { name: "S8", rev: -10 },
    ];
    const res7 = groupTopNWithOther(seven, (x) => x.name, (x) => x.rev, 3, "Khác");
    assert.equal(res7.length, 4);
    assert.equal(res7[3].isOther, true);
    assert.equal(res7[3].label, "Khác");
    assert.equal(res7[3].value, 900);
    assert.equal(res7[3].items.length, 3);
    const totalSum = res7.reduce((sum, s) => sum + s.value, 0);
    assert.equal(totalSum, 3300);
  });
});
