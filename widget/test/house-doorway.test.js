import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_HOUSE } from "../src/house/dimensions.js";
import { evaluateSegment } from "../src/house/policy.js";
import { createPlayback, sampleReconstruction } from "../src/house/replay.js";
import { mountFlightPanel } from "../src/house/panel.js";
import { createFakeDocument, FakeElement, findByClass } from "./fake-dom.js";

test("both replay directions stop before the trim, then cut to a separate room", () => {
  const replay = createPlayback();
  replay.setSpeed(2);
  replay.play();
  let previous = replay.getState();
  let cuts = 0;
  for (let i = 0; i < 460; i++) {
    const state = replay.advance(0.025);
    const { position } = state;
    assert.ok(evaluateSegment(position, position).allowed, "invalid camera position at " + state.timeS);
    if (state.doorwayCut && !previous.doorwayCut) cuts++;
    if (previous.doorwayCut && state.doorwayCut) assert.deepEqual(position, previous.position);
    if (!evaluateSegment(previous.position, position).allowed) {
      assert.ok(previous.doorwayCut && !state.doorwayCut, "unmarked crossing at " + state.timeS);
    }
    previous = state;
  }
  assert.equal(cuts, 2);
  for (const t of [16.8, 5.9]) {
    replay.seek(t);
    assert.equal(replay.getState().doorwayCut, true);
    assert.deepEqual(sampleReconstruction(t).position, replay.getState().position);
  }
  replay.restart();
  assert.equal(replay.getState().doorwayCut, false);
});

test("the scene path omits blocked spans and scrubbing exposes the cut, not a fly-through", () => {
  const host = new FakeElement(createFakeDocument(), "div");
  let sections;
  const panel = mountFlightPanel(host, {
    evaluateSegment,
    mountHouseScene(_, options) { sections = options.pathSections; return {}; },
  });
  try {
    assert.equal(sections.length, 3);
    for (const section of sections) {
      for (let i = 1; i < section.length; ++i) {
        assert.ok(evaluateSegment(section[i - 1], section[i]).allowed);
      }
    }
    const slider = findByClass(host, "cc-house-scrubber")[0];
    const cut = findByClass(host, "cc-house-doorway-cut")[0];
    for (const t of [5.9, 11, 16.8, 22]) {
      slider.value = String(t);
      slider.dispatch("input");
      assert.equal(cut.hidden, t === 11 || t === 22);
    }
  } finally {
    panel.dispose();
  }
});

test("a permitted doorway remains continuous for a configured aircraft that fits", () => {
  const dims = structuredClone(DEFAULT_HOUSE);
  dims.estimated.doorwayTransitionEnabled = true;
  dims.openings.diningLiving.maxY = 2.7;
  const replay = createPlayback(dims);
  replay.seek(5.9);
  assert.equal(replay.getState().doorwayCut, false);
  assert.ok(Math.abs(replay.getState().position.x - 5) < 0.02);
});
