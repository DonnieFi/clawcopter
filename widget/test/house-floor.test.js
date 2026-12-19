import assert from "node:assert/strict";
import test from "node:test";
import { mountHouseScene } from "../src/house/renderer.js";
import { createFakeDocument, FakeElement, findByClass } from "./fake-dom.js";

// Inspect the interleaved WebGL vertices, not just the legend or CSS.
function captureScene(model) {
  const canvas = new FakeElement(createFakeDocument(), "canvas");
  const walls = [];
  const gl = new Proxy({
    createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
    getShaderParameter: () => true, getProgramParameter: () => true,
    clear() { walls.length = 0; },
    bufferData(_, vertices) { this.vertices = vertices; },
    TRIANGLES: 4,
    drawArrays(mode) {
      if (mode !== this.TRIANGLES) return;
      for (let i = 0; i < this.vertices.length; i += 10) {
        const [x, y, z, , , , red, green, blue, alpha] = this.vertices.subarray(i, i + 10);
        if (red > 0.7 && green < 0.35 && blue < 0.5 && alpha >= 0.15 && alpha < 1) {
          walls.push({ x, y, z });
        }
      }
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  canvas.getContext = () => gl;
  const scene = mountHouseScene(canvas, { model });
  assert.equal(scene.fallback, false);
  return { scene, walls, canvas };
}

for (const [floor, footprint] of [
  [2, null],
  [1.75, [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 3 }, { x: 2, z: 4 }, { x: 0, z: 3 }]],
]) {
  test(`no-fly volume follows the room outline up to ${floor} m and toggles with Boundaries`, () => {
    const box = { minX: 0, maxX: 4, minY: 0, maxY: 3.2, minZ: 0, maxZ: 4 };
    const { scene, walls, canvas } = captureScene({
      rooms: [{ id: "living", zone: "permitted", box, footprint }],
      flightVolume: { minAltitude: floor, ceiling: 2.87 },
    });
    try {
      assert.ok(walls.length, "visible translucent red no-fly faces missing");
      assert.equal(Math.min(...walls.map(v => v.y)), 0);
      assert.equal(Math.max(...walls.map(v => v.y)), floor);
      const rim = walls.filter(v => v.y === floor);
      if (footprint) {
        assert.ok(rim.some(v => v.x === 2 && v.z === 4));
        assert.ok(!rim.some(v => v.x === 4 && v.z === 4), "extends beyond the bay");
      }
      const label = findByClass(canvas, "cc-house-overlay-floor")[0];
      assert.ok(label.textContent.includes(`NO-FLY BELOW ${floor} m`));
      assert.match(canvas.getAttribute("aria-label"), /takeoff.*landing/i);
      scene.setToggles({ boundaries: false });
      assert.equal(walls.length, 0);
      assert.equal(label.hidden, true);
      scene.setToggles({ boundaries: true });
      assert.ok(walls.length);
      assert.equal(label.hidden, false);
    } finally {
      scene.dispose();
    }
  });
}
