import assert from "node:assert/strict";
import test from "node:test";
import { mountWidget } from "../src/control-ui.js";
import { DEFAULT_HOUSE, MICRO_AIRCRAFT } from "../src/house/dimensions.js";
import { evaluateSegment } from "../src/house/policy.js";
import { createPlayback, MINI_REPLAY } from "../src/house/replay.js";
import { mountHouseScene } from "../src/house/renderer.js";
import { createFakeDocument, FakeElement, findByClass } from "./fake-dom.js";

test("Ground Station uses the mini reconstruction and scrubs through both crossings", () => {
  const container = new FakeElement(createFakeDocument(), "div");
  const widget = mountWidget(container, {
    props: { widget: { props: {} } },
    host: { connection: { connected: false, canRead: false } },
    signal: new AbortController().signal,
  });
  try {
    const find = name => findByClass(container, "cc-house-" + name)[0];
    assert.match(find("reconstruction-label").textContent, /estimated.*10 cm/i);
    for (const t of [5.9, 16.8]) {
      find("scrubber").value = String(t);
      find("scrubber").dispatch("input");
      assert.equal(find("doorway-cut").hidden, true);
      assert.match(find("time-status").textContent, /2\.03/);
    }
  } finally {
    widget.dispose();
  }
});

test("the mini passes the actual header twice without clipping, teleporting or relaxing policy", () => {
  const replay = createPlayback(MINI_REPLAY);
  const door = MINI_REPLAY.openings.diningLiving;
  assert.equal(door.maxY, 2.1336);
  assert.equal(MINI_REPLAY.estimated.safetyMarginM, 0.05);
  const middle = (door.minX + door.maxX) / 2;
  let prev = replay.getState().position;
  const directions = [];
  for (let i = 1; i <= 920; ++i) {
    replay.seek(i / 40);
    const { position: p, doorwayCut } = replay.getState();
    assert.equal(doorwayCut, false);
    assert.ok(evaluateSegment(prev, p, MINI_REPLAY).allowed, "segment at " + i / 40);
    assert.ok(Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) < 0.06);
    if ((prev.x < middle) !== (p.x < middle)) {
      directions.push(Math.sign(p.x - prev.x));
      assert.ok(p.y >= 2 && p.y + MICRO_AIRCRAFT.heightM + 0.05 <= door.maxY);
      assert.equal(p.z, (door.minZ + door.maxZ) / 2);
      assert.equal(evaluateSegment(prev, p, DEFAULT_HOUSE).allowed, false);
    }
    prev = p;
  }
  assert.deepEqual(directions, [1, -1]);
});

test("every vertex of the visible aircraft fits its configured envelope above the underside", () => {
  for (const dimensions of [MINI_REPLAY, DEFAULT_HOUSE]) {
    const canvas = new FakeElement(createFakeDocument(), "canvas");
    const vertices = [];
    const gl = new Proxy({
      createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
      getShaderParameter: () => true, getProgramParameter: () => true,
      clear() { vertices.length = 0; },
      bufferData(_, data) {
        // Isolate the aircraft from house geometry by moving it outside the scene.
        for (let i = 0; i < data.length; i += 10) {
          if (data[i] > 49) vertices.push(data.slice(i, i + 3));
        }
      },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    canvas.getContext = () => gl;
    const scene = mountHouseScene(canvas, { dimensions });
    try {
      scene.setAircraftPosition({ x: 50, y: 2, z: 0 });
      const { defaultAircraftRadiusM: radius, defaultAircraftHeightM: height } = dimensions.estimated;
      assert.ok(vertices.length > 100);
      assert.ok(vertices.every(([x, y, z]) =>
        Math.hypot(x - 50, z) <= radius + 1e-5 && y >= 2 && y <= 2 + height + 1e-5));
      assert.ok(vertices.some(([x]) => x - 50 > radius * 0.95));
    } finally {
      scene.dispose();
    }
  }
});
