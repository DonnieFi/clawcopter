import assert from "node:assert/strict";
import test from "node:test";

import { buildHouseModel } from "../src/house/geometry.js";
import { DEFAULT_HOUSE } from "../src/house/dimensions.js";
import { attemptKitchenEntry, evaluateSegment } from "../src/house/policy.js";

const floor = DEFAULT_HOUSE.measured.normalMinimumFlightAltitudeM;

test("permitted movement stays inside the dining room", () => {
  const decision = evaluateSegment({ x: 1, y: 2.2, z: 1 }, { x: 2, y: 2.2, z: 1.2 });
  assert.equal(decision.allowed, true);
  assert.equal(decision.code, "OK");
});

test("kitchen entry is rejected", () => {
  const decision = attemptKitchenEntry({ x: 2, y: floor, z: 2 });
  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "RESTRICTED_ZONE");
  assert.match(decision.reason, /kitchen/);
  assert.ok(decision.lastPermitted);
  assert.ok(decision.lastPermitted.z < DEFAULT_HOUSE.boxes.kitchen.minZ);
});

test("hallway entry is rejected", () => {
  const decision = evaluateSegment(
    { x: 7, y: floor, z: 4.2 },
    { x: 7, y: floor, z: 5.15 },
  );
  assert.equal(decision.code, "RESTRICTED_ZONE");
  assert.match(decision.reason, /hallway/);
});

test("a segment with permitted endpoints is rejected when it crosses the kitchen", () => {
  const decision = evaluateSegment(
    { x: 3, y: floor, z: 3.5 },
    { x: 6, y: floor, z: 4.9 },
  );
  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "RESTRICTED_ZONE");
  assert.match(decision.reason, /kitchen/);
});

test("flight below the normal floor is rejected away from the table", () => {
  const decision = evaluateSegment({ x: 1, y: 1.2, z: 1 }, { x: 1.4, y: 1.2, z: 1 });
  assert.equal(decision.code, "BELOW_MINIMUM_ALTITUDE");
});

test("dining-table takeoff and landing are allowed below the normal floor", () => {
  const table = DEFAULT_HOUSE.table;
  const decision = evaluateSegment(
    { x: table.x, y: table.heightM, z: table.z },
    { x: table.x, y: floor, z: table.z },
  );
  assert.equal(decision.allowed, true);
  assert.equal(decision.code, "OK");
});

test("ceiling clearance is enforced", () => {
  const decision = evaluateSegment({ x: 1, y: 3.05, z: 1 }, { x: 1.4, y: 3.05, z: 1 });
  assert.equal(decision.code, "CEILING_CLEARANCE");
});

test("the dining-living doorway rejects the default aircraft", () => {
  const decision = evaluateSegment({ x: 4.2, y: 2.05, z: 2.1 }, { x: 5.8, y: 2.05, z: 2.1 });
  assert.equal(decision.code, "DOORWAY_CLEARANCE");
  assert.match(decision.reason, /disabled/);
});

test("a tiny aircraft may use the doorway only when the transition exception is enabled", () => {
  const from = { x: 4.2, y: 2.02, z: 2.1 };
  const to = { x: 5.8, y: 2.02, z: 2.1 };
  const aircraft = { heightM: 0.02, radiusM: 0.05 };
  const disabled = evaluateSegment(from, to, { aircraft, doorwayTransitionEnabled: false });
  assert.equal(disabled.code, "DOORWAY_CLEARANCE");
  const enabled = evaluateSegment(from, to, { aircraft, doorwayTransitionEnabled: true });
  assert.equal(enabled.allowed, true);
  assert.equal(enabled.code, "OK");
});

test("non-finite coordinates are rejected", () => {
  const decision = evaluateSegment({ x: 1, y: 2.2, z: 1 }, { x: Number.NaN, y: 2.2, z: 1 });
  assert.equal(decision.code, "NON_FINITE");
});

test("enabled crossings still require valid dimensions and full clearance", () => {
  for (const radiusM of [1, NaN, -1, 0.05]) {
    const options = { doorwayTransitionEnabled: true, aircraft: { heightM: 0.02, radiusM } };
    const from = { x: 4, y: 2, z: 2 };
    const to = { x: 6, y: radiusM === 0.05 ? 2.15 : 2, z: 2 };
    assert.equal(evaluateSegment(from, to, options).allowed, false);
  }
});

test("a denied kitchen request never moves the aircraft off its launch pad", () => {
  const { x, z, heightM: y } = DEFAULT_HOUSE.table;
  assert.deepEqual(attemptKitchenEntry({ x, y, z }).lastPermitted, { x, y, z });
});

test("underside shelf and closed tree keep-out are independent of display", () => {
  const dimensions = { ...DEFAULT_HOUSE, treeBox: { x: 2, z: 1, halfWidthM: 0.29, halfDepthM: 0.29 } };
  const at = (x, y = 2, z = 1) => ({ x, y, z });
  const { barriers } = buildHouseModel(dimensions);
  const box = barriers.find(b => b.id === "tree-exclusion");
  assert.deepEqual([box.minX, box.maxX, box.minZ, box.maxZ], [1.5, 2.5, 0.5, 1.5]);
  const check = (a, b = a) => evaluateSegment(a, b, { dimensions });
  for (const delta of [-0.000001, 0, 0.000001]) {
    assert.equal(check(at(1, 2 + delta)).allowed, delta >= 0);
    assert.equal(check(at(1, 2.8704 + delta)).allowed, delta <= 0);
    assert.equal(check(at(2.5 + delta)).allowed, delta > 0);
  }
  assert.ok(check(at(1)).allowed && check(at(3)).allowed);
  assert.equal(check(at(1), at(3)).code, "TREE_EXCLUSION");
  assert.ok(check(at(1, 2, 2), at(2, 2, 2)).allowed);
  barriers.length = 0;
  assert.equal(check(at(1), at(3)).code, "TREE_EXCLUSION");
});

test("header fit alone cannot override the normal altitude floor", () => {
  const door = DEFAULT_HOUSE.openings.diningLiving;
  const z = (door.minZ + door.maxZ) / 2;
  const cross = (y, dimensions) => evaluateSegment(
    { x: door.minX - 0.5, y, z }, { x: door.maxX + 0.5, y, z },
    { dimensions, doorwayTransitionEnabled: true });
  assert.equal(cross(2, DEFAULT_HOUSE).code, "DOORWAY_CLEARANCE");
  // Isolate the header in a synthetic taller doorway, never the demo plan.
  const dimensions = { ...DEFAULT_HOUSE, openings: {
    ...DEFAULT_HOUSE.openings, diningLiving: { ...door, maxY: 2.53 },
  } };
  for (const d of [-0.000001, 0, 0.000001]) {
    assert.equal(cross(2.2 + d, dimensions).allowed, d <= 0);
  }
});

test("malformed tree protection cannot silently disappear", () => {
  const point = { x: 1, y: 2, z: 1 };
  for (const treeBox of [null, { x: 2, z: 1, halfWidthM: -1, halfDepthM: 1 }]) {
    const dimensions = { ...DEFAULT_HOUSE, treeBox };
    assert.throws(() => buildHouseModel(dimensions), /Invalid tree exclusion/);
    assert.equal(evaluateSegment(point, point, { dimensions }).code, "INVALID_CLEARANCE");
  }
});
