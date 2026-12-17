import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_HOUSE } from "../src/house/dimensions.js";
import {
  RECONSTRUCTION_DURATION_S,
  RECONSTRUCTION_LABEL,
  RECONSTRUCTION_SOURCE,
  createPlayback,
  reconstructionKeyframes,
  sampleReconstruction,
} from "../src/house/replay.js";

test("keyframes span 23 seconds with table, cruise, living, east side, return and dining", () => {
  const frames = reconstructionKeyframes(DEFAULT_HOUSE);
  assert.equal(frames.length, 7);
  assert.equal(frames[0].timeS, 0);
  assert.equal(frames[frames.length - 1].timeS, RECONSTRUCTION_DURATION_S);
  assert.equal(frames[1].position.y, 2.2);
  assert.equal(frames[3].position.x, Math.max(DEFAULT_HOUSE.boxes.living.minX, DEFAULT_HOUSE.boxes.living.maxX - 0.8));
  for (const frame of frames) {
    assert.ok(frame.position.x >= DEFAULT_HOUSE.boxes.dining.minX);
    assert.ok(Number.isFinite(frame.position.z));
  }
});

test("sample at 0 and 23 is table height", () => {
  const start = sampleReconstruction(0, DEFAULT_HOUSE);
  const end = sampleReconstruction(RECONSTRUCTION_DURATION_S, DEFAULT_HOUSE);
  assert.equal(start.position.y, DEFAULT_HOUSE.table.heightM);
  assert.equal(end.position.y, DEFAULT_HOUSE.table.heightM);
  assert.equal(start.position.x, DEFAULT_HOUSE.table.x);
  assert.equal(end.position.z, DEFAULT_HOUSE.table.z);
  assert.equal(start.source, RECONSTRUCTION_SOURCE);
  assert.equal(start.label, RECONSTRUCTION_LABEL);
});

test("sample at 11.5 lies between living-room center and east-side tree/bay", () => {
  const frames = reconstructionKeyframes(DEFAULT_HOUSE);
  const livingCenter = frames[2].position;
  const eastSide = frames[3].position;
  const sample = sampleReconstruction(11.5, DEFAULT_HOUSE);
  assert.ok(sample.position.x > livingCenter.x);
  assert.ok(sample.position.x < eastSide.x);
  assert.equal(sample.position.y, 2.2);
  assert.equal(sample.position.z, livingCenter.z);
});

test("sampling clamps time and ignores invalid times", () => {
  assert.equal(sampleReconstruction(-5, DEFAULT_HOUSE).timeS, 0);
  assert.equal(sampleReconstruction(999, DEFAULT_HOUSE).timeS, RECONSTRUCTION_DURATION_S);
  assert.equal(sampleReconstruction(Number.NaN, DEFAULT_HOUSE).timeS, 0);
});

test("restart resets time, playing and position", () => {
  const playback = createPlayback(DEFAULT_HOUSE);
  playback.play();
  playback.advance(4);
  assert.ok(playback.getState().timeS > 0);
  playback.restart();
  const state = playback.getState();
  assert.equal(state.timeS, 0);
  assert.equal(state.playing, false);
  assert.equal(state.position.y, DEFAULT_HOUSE.table.heightM);
});

test("advance does not move while paused", () => {
  const playback = createPlayback(DEFAULT_HOUSE);
  const before = playback.getState();
  const after = playback.advance(2);
  assert.equal(after.timeS, 0);
  assert.deepEqual(after.position, before.position);
});

test("advance while playing moves deterministically and respects speed", () => {
  const playback = createPlayback(DEFAULT_HOUSE);
  playback.play();
  playback.setSpeed(2);
  const state = playback.advance(1.5);
  assert.equal(state.timeS, 3);
  assert.equal(state.playing, true);
  assert.equal(state.speed, 2);
  assert.equal(state.source, RECONSTRUCTION_SOURCE);
  assert.equal(state.label, RECONSTRUCTION_LABEL);
});

test("two playbacks with identical advances match", () => {
  const a = createPlayback(DEFAULT_HOUSE);
  const b = createPlayback(DEFAULT_HOUSE);
  for (const playback of [a, b]) {
    playback.play();
    playback.setSpeed(0.5);
    playback.advance(1);
    playback.advance(2.25);
    playback.seek(11.5);
    playback.advance(0.75);
  }
  assert.deepEqual(a.getState(), b.getState());
  assert.equal(a.getState().timeS, 11.5 + 0.75 * 0.5);
});

test("seek clamps and playback stops at the end of the reconstruction", () => {
  const playback = createPlayback(DEFAULT_HOUSE);
  playback.seek(-3);
  assert.equal(playback.getState().timeS, 0);
  playback.seek(100);
  assert.equal(playback.getState().timeS, RECONSTRUCTION_DURATION_S);
  playback.restart();
  playback.play();
  playback.advance(50);
  const state = playback.getState();
  assert.equal(state.timeS, RECONSTRUCTION_DURATION_S);
  assert.equal(state.playing, false);
});
