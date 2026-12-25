import assert from "node:assert/strict";
import test from "node:test";
import { summarizeFleet } from "../fleetStats.ts";

const jet = { id: "1", name: "Jet", compatibilityGroup: "JET_SKI", capacity: 2 };
const boat = { ...jet, id: "2", name: "Boat", compatibilityGroup: "SPEEDBOAT" };

test("readiness counts equipment, not seats; maintenance is not inspection", () => {
  const stats = summarizeFleet([{ ...jet, status: "OPERATIONAL" }, { ...boat, status: "MAINTENANCE" }]);
  assert.deepEqual(stats, {
    total: 2, operational: 1, maintenance: 1, inspection: null,
    jetskiReady: 1, jetskiTotal: 1, boatReady: 0, boatTotal: 1,
  });
});

test("missing and unknown statuses never imply readiness or inspection", () => {
  for (const status of [undefined, null, "", "UNKNOWN"]) {
    const stats = summarizeFleet([{ ...jet, status }, { ...boat, status }]);
    assert.equal(stats.operational, null);
    assert.equal(stats.maintenance, null);
    assert.equal(stats.inspection, null);
    assert.equal(stats.jetskiReady + stats.boatReady, 0);
  }
});

test("unavailable inventory differs from an empty fleet", () => {
  assert.equal(summarizeFleet(null).operational, null);
  assert.equal(summarizeFleet([]).operational, 0);
});
