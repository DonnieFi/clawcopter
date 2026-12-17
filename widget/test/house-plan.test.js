import assert from "node:assert/strict";
import test from "node:test";

import { dimensionsFromPlan } from "../src/house/dimensions.js";
import { buildHouseModel } from "../src/house/geometry.js";
import { attemptKitchenEntry, evaluateSegment } from "../src/house/policy.js";
import { reconstructionKeyframes } from "../src/house/replay.js";

const plan = {
  status: "synthetic-bay",
  warmLight: true,
  measured: {
    ceilingM: 3.2,
    livingToHallwayWidthM: 0.8,
    livingToHallwayHeightM: 2.1,
    livingToDiningWidthM: 1.8,
    livingToDiningHeightM: 2.1,
    normalMinimumFlightAltitudeM: 2,
  },
  estimated: { doorwayTransitionEnabled: false, ceilingClearanceM: 0.3, safetyMarginM: 0 },
  rooms: [
    {
      id: "living",
      zone: "permitted",
      label: "Living",
      footprint: [
        { x: 2, z: 3 },
        { x: 6, z: 3 },
        { x: 6, z: 0.4 },
        { x: 5, z: -0.8 },
        { x: 3, z: -0.8 },
        { x: 2, z: 0.4 },
      ],
    },
    {
      id: "dining",
      zone: "permitted",
      label: "Dining",
      footprint: [
        { x: 2, z: 6 },
        { x: 6, z: 6 },
        { x: 6, z: 3 },
        { x: 2, z: 3 },
      ],
    },
    {
      id: "kitchen",
      zone: "prohibited",
      label: "Kitchen",
      footprint: [
        { x: 0, z: 6 },
        { x: 2, z: 6 },
        { x: 2, z: 9 },
        { x: 0, z: 9 },
      ],
    },
    {
      id: "hallway",
      zone: "prohibited",
      label: "Hall",
      footprint: [
        { x: 0, z: 1 },
        { x: 2, z: 1 },
        { x: 2, z: 6 },
        { x: 0, z: 6 },
      ],
    },
    {
      id: "stairs",
      zone: "prohibited",
      label: "Stairs",
      footprint: [
        { x: 0.2, z: 2 },
        { x: 1.4, z: 2 },
        { x: 1.4, z: 5 },
        { x: 0.2, z: 5 },
      ],
    },
    {
      id: "entrance",
      zone: "prohibited",
      label: "Entrance",
      footprint: [
        { x: 0, z: 0 },
        { x: 2, z: 0 },
        { x: 2, z: 1 },
        { x: 0, z: 1 },
      ],
    },
  ],
  openings: [
    {
      id: "diningLiving",
      kind: "permitted-passage",
      widthM: 1.8,
      heightM: 2.1,
      minX: 2.4,
      maxX: 4.2,
      minZ: 2.9,
      maxZ: 3.1,
      minY: 0,
      maxY: 2.1,
      partition: { minX: 2, maxX: 6, minZ: 2.9, maxZ: 3.1 },
    },
    {
      id: "kitchen",
      kind: "restricted-opening",
      widthM: 0.8,
      heightM: 2.1,
      minX: 1.6,
      maxX: 2.0,
      minZ: 7.2,
      maxZ: 8.0,
      minY: 0,
      maxY: 2.1,
    },
    {
      id: "hallway",
      kind: "restricted-opening",
      widthM: 0.8,
      heightM: 2.1,
      minX: 1.85,
      maxX: 2.15,
      minZ: 1.4,
      maxZ: 2.2,
      minY: 0,
      maxY: 2.1,
    },
  ],
  table: { x: 4, z: 4.5, radiusM: 0.6, heightM: 0.75 },
  waypoints: [
    { timeS: 0, position: { x: 4, y: 0.75, z: 4.5 } },
    { timeS: 23, position: { x: 4, y: 0.75, z: 4.5 } },
  ],
  furnishings: [
    {
      id: "archie",
      kind: "dog",
      roomId: "living",
      position: { x: 4, y: 0.55, z: 1.4 },
      size: { x: 0.4, y: 0.22, z: 0.6 },
      restingOn: "ottoman",
      label: "Archie",
    },
  ],
};

test("an injected plan keeps the bay inside the living footprint and out of the bounding box corner", () => {
  const dimensions = dimensionsFromPlan(plan);
  const model = buildHouseModel(dimensions);
  const living = model.rooms.find((room) => room.id === "living");
  assert.ok(living.footprint.length >= 6);
  assert.equal(model.warmLight, true);
  assert.equal(model.estimated, false);
  assert.equal(model.furnishings[0].id, "archie");
  const bay = evaluateSegment(
    { x: 4, y: 2.1, z: 1 },
    { x: 4, y: 2.1, z: -0.6 },
    { dimensions },
  );
  assert.equal(bay.allowed, true);
  const outsideCorner = evaluateSegment(
    { x: 4, y: 2.1, z: 1 },
    { x: 2.2, y: 2.1, z: -0.7 },
    { dimensions },
  );
  assert.equal(outsideCorner.code, "OUTSIDE_AUTHORIZED_VOLUME");
});

test("kitchen stays denied with overlays irrelevant to policy, and the doorway fails closed", () => {
  const dimensions = dimensionsFromPlan(plan);
  const denial = attemptKitchenEntry({ x: 4, y: 2.1, z: 4.5 }, dimensions);
  assert.equal(denial.allowed, false);
  assert.equal(denial.code, "RESTRICTED_ZONE");
  assert.match(denial.reason, /kitchen/);
  const crossing = evaluateSegment(
    { x: 4, y: 2, z: 4 },
    { x: 4, y: 2, z: 2 },
    { dimensions, doorwayTransitionEnabled: true, aircraft: { heightM: 0.02, radiusM: 0.05 } },
  );
  assert.equal(crossing.allowed, true);
  const closed = evaluateSegment(
    { x: 4, y: 2, z: 4 },
    { x: 4, y: 2, z: 2 },
    { dimensions },
  );
  assert.equal(closed.code, "DOORWAY_CLEARANCE");
  assert.match(closed.reason, /disabled/);
  assert.ok(closed.lastPermitted);
});

test("plan waypoints replace the provisional east-west reconstruction", () => {
  const frames = reconstructionKeyframes(dimensionsFromPlan(plan));
  assert.equal(frames.length, 2);
  assert.equal(frames[0].position.z, 4.5);
});

test("a thin excursion outside a concave footprint cannot hide between samples", () => {
  const notched = structuredClone(plan);
  notched.rooms.find((room) => room.id === "living").footprint = [
    { x: 2, z: 3 },
    { x: 6, z: 3 },
    { x: 6, z: 0 },
    { x: 4.015, z: 0 },
    { x: 4.015, z: 1.5 },
    { x: 4.005, z: 1.5 },
    { x: 4.005, z: 0 },
    { x: 2, z: 0 },
  ];
  const dimensions = dimensionsFromPlan(notched);
  const result = evaluateSegment(
    { x: 3.5, y: 2.1, z: 0.5 },
    { x: 4.5, y: 2.1, z: 0.5 },
    { dimensions },
  );
  assert.equal(result.allowed, false);
  assert.equal(result.code, "OUTSIDE_AUTHORIZED_VOLUME");
});

test("malformed plan measurements fail closed instead of bypassing checks", () => {
  assert.throws(() => dimensionsFromPlan({
    ...plan,
    measured: { ...plan.measured, ceilingM: NaN },
  }), /ceilingM/);
  assert.throws(() => dimensionsFromPlan({
    ...plan,
    estimated: { ...plan.estimated, safetyMarginM: -0.1 },
  }), /safetyMarginM/);
  assert.throws(() => dimensionsFromPlan({
    ...plan,
    openings: plan.openings.map((opening) => (
      opening.id === "diningLiving" ? { ...opening, minX: 5, maxX: 4 } : opening
    )),
  }), /inverted bounds/);
});

test("doorway crossing keeps aircraft height, width and safety-margin clearances", () => {
  const dimensions = dimensionsFromPlan(plan);
  const from = { x: 4, y: 2, z: 4 };
  const to = { x: 4, y: 2, z: 2 };
  const tooTall = evaluateSegment(from, to, {
    dimensions,
    doorwayTransitionEnabled: true,
    aircraft: { heightM: 0.3, radiusM: 0.05 },
  });
  assert.equal(tooTall.code, "DOORWAY_CLEARANCE");
  const offCenter = evaluateSegment(
    { x: 2.43, y: 2, z: 4 },
    { x: 2.43, y: 2, z: 2 },
    { dimensions, doorwayTransitionEnabled: true, aircraft: { heightM: 0.02, radiusM: 0.05 } },
  );
  assert.equal(offCenter.code, "DOORWAY_CLEARANCE");
  assert.ok(offCenter.lastPermitted);
  const margin = evaluateSegment(from, to, {
    dimensions: { ...dimensions, estimated: { ...dimensions.estimated, safetyMarginM: 0.8 } },
    doorwayTransitionEnabled: true,
    aircraft: { heightM: 0.02, radiusM: 0.05 },
  });
  assert.equal(margin.code, "DOORWAY_CLEARANCE");
  const aboveHeader = evaluateSegment(
    { x: 4, y: 2.5, z: 4 },
    { x: 4, y: 2.5, z: 2 },
    { dimensions, doorwayTransitionEnabled: true, aircraft: { heightM: 0.05, radiusM: 0.05 } },
  );
  assert.equal(aboveHeader.code, "DOORWAY_CLEARANCE");
});

test("ceiling rejection reports no last permitted point when the start is already high", () => {
  const dimensions = dimensionsFromPlan(plan);
  const result = evaluateSegment(
    { x: 4, y: 2.95, z: 4 },
    { x: 4, y: 2.95, z: 4.5 },
    { dimensions },
  );
  assert.equal(result.code, "CEILING_CLEARANCE");
  assert.equal(result.lastPermitted, null);
});

test("a plan cannot relax restricted rooms, omit the partition or inject unordered waypoints", () => {
  for (const change of [
    p => { p.rooms[2].zone = "permitted"; },
    p => { p.rooms[0].zone = "prohibited"; },
    p => { p.rooms.pop(); },
    p => { p.rooms.push(p.rooms[0]); },
    p => { delete p.openings[0].partition; },
    p => { p.waypoints[1].timeS = 0; },
    p => { p.waypoints[1].position.y = Infinity; },
  ]) {
    const copy = structuredClone(plan);
    change(copy);
    assert.throws(() => dimensionsFromPlan(copy));
  }
});

test("additional private rooms cannot be crossed inside an otherwise allowed volume", () => {
  const copy = structuredClone(plan);
  copy.rooms.push({
    id: "store", zone: "prohibited",
    footprint: [{ x: 3, z: 1 }, { x: 5, z: 1 }, { x: 4, z: 2 }],
  });
  const from = { x: 4, y: 2.1, z: 0.5 };
  const to = { ...from, z: 2.3 };
  assert.equal(evaluateSegment(from, to, dimensionsFromPlan(copy)).code, "RESTRICTED_ZONE");
});

test("the mounted widget uses a plan's replay duration and rejects malformed plans without losing media controls", async () => {
  const { mountWidget } = await import("../src/control-ui.js");
  const { createFakeDocument, FakeElement, findByClass, allText } = await import("./fake-dom.js");
  const root = new FakeElement(createFakeDocument(), "div");
  const copy = structuredClone(plan);
  copy.waypoints[1].timeS = 37;
  for (const housePlan of [copy, { rooms: [] }]) {
    const mounted = mountWidget(root, { props: { widget: { props: { fixture: "fresh-hover", housePlan } } } });
    try {
      assert.match(allText(root), /Choose local MP4/);
      if (housePlan === copy) {
        assert.equal(findByClass(root, "cc-house-scrubber")[0].getAttribute("max"), "37");
      } else {
        assert.match(allText(root), /No fallback route/);
        assert.equal(findByClass(root, "cc-house-scrubber").length, 0);
      }
    } finally {
      mounted.dispose();
    }
  }
});
