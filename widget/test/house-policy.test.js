import assert from "node:assert/strict";
import test from "node:test";

import { buildHouseModel } from "../src/house/geometry.js";
import { DEFAULT_HOUSE, MICRO_AIRCRAFT } from "../src/house/dimensions.js";
import {
  attemptKitchenEntry,
  evaluateSegment,
  exportSpatialBoundary,
  treeBounds,
} from "../src/house/policy.js";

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

test("default house declares a bay-window treeBox inside living and rejects boundary contact", () => {
  const tree = DEFAULT_HOUSE.treeBox;
  assert.ok(tree, "default house should include a synthetic tree keep-out");
  const living = DEFAULT_HOUSE.boxes.living;
  const bare = treeBounds(tree, 0);
  assert.ok(bare.minX >= living.minX && bare.maxX <= living.maxX);
  assert.ok(bare.minZ >= living.minZ && bare.maxZ <= living.maxZ);
  assert.ok(tree.x > (living.minX + living.maxX) / 2);

  const inset =
    DEFAULT_HOUSE.estimated.defaultAircraftRadiusM + DEFAULT_HOUSE.estimated.safetyMarginM;
  const box = treeBounds(tree, inset);
  const midZ = (box.minZ + box.maxZ) / 2;
  for (const point of [
    { x: box.minX, y: floor, z: midZ },
    { x: box.maxX, y: floor, z: midZ },
    { x: tree.x, y: floor, z: box.minZ },
    { x: tree.x, y: floor, z: box.maxZ },
  ]) {
    const decision = evaluateSegment(point, point, { dimensions: DEFAULT_HOUSE });
    assert.equal(decision.allowed, false);
    assert.equal(decision.code, "TREE_EXCLUSION");
  }

  const observation = { x: box.minX - 0.01, y: floor, z: midZ };
  const safe = evaluateSegment(observation, observation, { dimensions: DEFAULT_HOUSE });
  assert.equal(safe.allowed, true);
  assert.equal(safe.code, "OK");

  const kitchenDenied = attemptKitchenEntry({ x: 8, y: floor, z: 2 }, DEFAULT_HOUSE);
  assert.equal(kitchenDenied.allowed, false);
  assert.equal(kitchenDenied.code, "RESTRICTED_ZONE");
  assert.match(kitchenDenied.reason, /kitchen/);
});

test("micro-craft preset clears the default doorway while the default aircraft remains denied", () => {
  const door = DEFAULT_HOUSE.openings.diningLiving;
  const z = (door.minZ + door.maxZ) / 2;
  assert.ok(
    floor + DEFAULT_HOUSE.estimated.defaultAircraftHeightM + DEFAULT_HOUSE.estimated.safetyMarginM
      > door.maxY,
  );
  assert.ok(floor + MICRO_AIRCRAFT.heightM + DEFAULT_HOUSE.estimated.safetyMarginM <= door.maxY);

  const defaultCrossing = evaluateSegment(
    { x: door.minX - 0.5, y: floor, z },
    { x: door.maxX + 0.5, y: floor, z },
    { dimensions: DEFAULT_HOUSE, doorwayTransitionEnabled: true },
  );
  assert.equal(defaultCrossing.allowed, false);
  assert.equal(defaultCrossing.code, "DOORWAY_CLEARANCE");

  const route = [
    { x: DEFAULT_HOUSE.table.x, y: DEFAULT_HOUSE.table.heightM, z: DEFAULT_HOUSE.table.z },
    { x: DEFAULT_HOUSE.table.x, y: floor, z: DEFAULT_HOUSE.table.z },
    { x: 4.7, y: floor, z },
    { x: 5.3, y: floor, z },
    { x: 9.0, y: floor, z: 0.8 },
  ];
  for (let index = 1; index < route.length; index += 1) {
    const decision = evaluateSegment(route[index - 1], route[index], {
      dimensions: DEFAULT_HOUSE,
      doorwayTransitionEnabled: true,
      aircraft: MICRO_AIRCRAFT,
    });
    assert.equal(decision.allowed, true, `segment ${index} should be allowed: ${decision.reason}`);
    assert.equal(decision.code, "OK");
  }
  const treeBox = treeBounds(
    DEFAULT_HOUSE.treeBox,
    MICRO_AIRCRAFT.radiusM + DEFAULT_HOUSE.estimated.safetyMarginM,
  );
  const observation = route[route.length - 1];
  assert.ok(
    observation.x < treeBox.minX
      || observation.x > treeBox.maxX
      || observation.z < treeBox.minZ
      || observation.z > treeBox.maxZ,
  );
});

test("spatial-boundary.v1 descriptor is deterministic and canonical", () => {
  const boundary = exportSpatialBoundary(DEFAULT_HOUSE);
  assert.equal(boundary.schema, "clawcopter.spatial-boundary.v1");
  assert.equal(boundary.units, "m");
  assert.equal(boundary.altitudeBand.floorM, floor);
  assert.equal(
    boundary.altitudeBand.ceilingLimitM,
    DEFAULT_HOUSE.measured.ceilingM
      - Math.max(
        DEFAULT_HOUSE.estimated.ceilingClearanceM,
        DEFAULT_HOUSE.estimated.defaultAircraftHeightM + DEFAULT_HOUSE.estimated.safetyMarginM,
      ),
  );
  assert.deepEqual(boundary.treeBox, DEFAULT_HOUSE.treeBox);
  assert.deepEqual(boundary.zones, {
    allowed: ["living-tree"],
    denied: ["kitchen", "stairs"],
  });
  assert.ok(Array.isArray(boundary.rooms));
  const ids = boundary.rooms.map((room) => room.id);
  assert.deepEqual(ids, [...ids].sort());
  assert.deepEqual(boundary, exportSpatialBoundary(DEFAULT_HOUSE));
  assert.deepEqual(
    JSON.stringify(boundary),
    JSON.stringify(exportSpatialBoundary(DEFAULT_HOUSE)),
  );
});
