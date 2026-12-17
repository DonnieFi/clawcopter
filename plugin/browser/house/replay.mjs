// Deterministic, motor-free reconstruction of the recorded dining-table flight.
// This is an approximation only: no altitude or coordinates came from video.

import { DEFAULT_HOUSE } from "./dimensions.mjs";

export const RECONSTRUCTION_DURATION_S = 23;
export const RECONSTRUCTION_SOURCE = "reconstructed-motion";
export const RECONSTRUCTION_LABEL =
  "Approximate reconstruction of the recorded dining-table flight. No altitude or coordinates were recovered from video. This playback is not authorization and is not live telemetry.";

const CRUISE_ALTITUDE_M = 2.2;
const EAST_SIDE_MARGIN_M = 0.8;
const OPENING_BACK_MARGIN_M = 0.6;

export function replayDuration(dimensions) {
  return dimensions.waypoints?.at(-1)?.timeS ?? RECONSTRUCTION_DURATION_S;
}

function clampTime(timeS, dimensions) {
  const numeric = Number.isFinite(timeS) ? timeS : 0;
  if (numeric < 0) return 0;
  if (numeric > replayDuration(dimensions)) return replayDuration(dimensions);
  return numeric;
}

function freezePosition(x, y, z) {
  return Object.freeze({ x, y, z });
}

export function reconstructionKeyframes(dimensions = DEFAULT_HOUSE) {
  if (Array.isArray(dimensions.waypoints) && dimensions.waypoints.length >= 2) {
    return Object.freeze(dimensions.waypoints.map((frame) => Object.freeze({
      timeS: frame.timeS,
      position: freezePosition(frame.position.x, frame.position.y, frame.position.z),
    })));
  }
  const { boxes, table } = dimensions;
  const dining = boxes.dining;
  const living = boxes.living;

  const rackX = table.x;
  const rackZ = table.z;
  const livingCenterX = (living.minX + living.maxX) / 2;
  const livingCenterZ = (living.minZ + living.maxZ) / 2;
  const diningCenterX = (dining.minX + dining.maxX) / 2;
  const diningCenterZ = (dining.minZ + dining.maxZ) / 2;

  const eastX = Math.max(living.minX, living.maxX - EAST_SIDE_MARGIN_M);
  const backTowardDiningX = Math.min(living.maxX, living.minX + OPENING_BACK_MARGIN_M);

  const frames = [
    { timeS: 0, position: freezePosition(rackX, table.heightM, rackZ) },
    { timeS: 3, position: freezePosition(rackX, CRUISE_ALTITUDE_M, rackZ) },
    { timeS: 8, position: freezePosition(livingCenterX, CRUISE_ALTITUDE_M, livingCenterZ) },
    { timeS: 12, position: freezePosition(eastX, CRUISE_ALTITUDE_M, livingCenterZ) },
    { timeS: 16, position: freezePosition(backTowardDiningX, CRUISE_ALTITUDE_M, livingCenterZ) },
    { timeS: 20, position: freezePosition(diningCenterX, CRUISE_ALTITUDE_M, diningCenterZ) },
    { timeS: 23, position: freezePosition(rackX, table.heightM, rackZ) },
  ];

  return Object.freeze(frames.map((frame) => Object.freeze(frame)));
}

function interpolatePosition(from, to, alpha) {
  return {
    x: from.x + (to.x - from.x) * alpha,
    y: from.y + (to.y - from.y) * alpha,
    z: from.z + (to.z - from.z) * alpha,
  };
}

export function sampleReconstruction(timeS, dimensions = DEFAULT_HOUSE) {
  const clamped = clampTime(timeS, dimensions);
  const frames = reconstructionKeyframes(dimensions);

  let index = frames.length - 1;
  for (let i = 1; i < frames.length; i += 1) {
    if (clamped <= frames[i].timeS) {
      index = i;
      break;
    }
  }

  const current = frames[Math.max(0, index - 1)];
  const next = frames[index];
  let position;
  if (clamped <= frames[0].timeS) {
    position = { ...frames[0].position };
  } else if (clamped >= frames[frames.length - 1].timeS) {
    position = { ...frames[frames.length - 1].position };
  } else {
    const span = next.timeS - current.timeS;
    const alpha = span > 0 ? (clamped - current.timeS) / span : 0;
    position = interpolatePosition(current.position, next.position, alpha);
  }

  return {
    timeS: clamped,
    position,
    source: RECONSTRUCTION_SOURCE,
    label: RECONSTRUCTION_LABEL,
  };
}

export function createPlayback(dimensions = DEFAULT_HOUSE) {
  let timeS = 0;
  let playing = false;
  let speed = 1;

  function getState() {
    const sample = sampleReconstruction(timeS, dimensions);
    return {
      timeS: sample.timeS,
      playing,
      speed,
      position: sample.position,
      source: sample.source,
      label: sample.label,
    };
  }

  function play() {
    playing = true;
  }

  function pause() {
    playing = false;
  }

  function seek(nextTimeS) {
    timeS = clampTime(Number(nextTimeS), dimensions);
  }

  function restart() {
    timeS = 0;
    playing = false;
  }

  function setSpeed(multiplier) {
    const numeric = Number(multiplier);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    speed = numeric;
  }

  function advance(dtSeconds) {
    if (!playing) return getState();
    const dt = Number(dtSeconds);
    if (!Number.isFinite(dt) || dt <= 0) return getState();
    timeS = clampTime(timeS + dt * speed, dimensions);
    if (timeS >= replayDuration(dimensions)) {
      timeS = replayDuration(dimensions);
      playing = false;
    }
    return getState();
  }

  return { play, pause, restart, seek, setSpeed, getState, advance };
}
