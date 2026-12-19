// Deterministic, motor-free reconstruction of the recorded dining-table flight.
// This is an approximation only: no altitude or coordinates came from video.

import { createHouseDimensions, DEFAULT_HOUSE, MICRO_AIRCRAFT } from "./dimensions.mjs";
import { evaluateSegment } from "./policy.mjs";

export const RECONSTRUCTION_DURATION_S = 23;
export const RECONSTRUCTION_SOURCE = "reconstructed-motion";
export const RECONSTRUCTION_LABEL =
  "Approximate reconstruction of the recorded dining-table flight. No altitude or coordinates were recovered from video. This playback is not authorization and is not live telemetry.";

const CRUISE_ALTITUDE_M = 2.2;
const EAST_SIDE_MARGIN_M = 0.8;
const OPENING_BACK_MARGIN_M = 0.6;

// Only the built-in recorded-flight reconstruction has this estimated craft.
// Supplied house plans and the default policy retain their own clearance rules.
function miniReplay() {
  const dimensions = createHouseDimensions({
    estimated: {
      defaultAircraftHeightM: MICRO_AIRCRAFT.heightM,
      defaultAircraftRadiusM: MICRO_AIRCRAFT.radiusM,
      doorwayTransitionEnabled: true,
    },
  });
  const { table, openings: { diningLiving: door }, treeBox } = dimensions;
  const center = (door.minZ + door.maxZ) / 2;
  const crossing = dimensions.measured.normalMinimumFlightAltitudeM + 0.03;
  const pad = freezePosition(table.x, table.heightM, table.z);
  const launch = freezePosition(table.x, CRUISE_ALTITUDE_M, table.z);
  const approach = freezePosition(door.minX - 0.4, crossing, center);
  const exit = freezePosition(door.maxX + 0.4, crossing, center);
  const lookout = freezePosition(treeBox.x - 1.3, CRUISE_ALTITUDE_M, treeBox.z + 0.85);
  dimensions.waypoints = [
    { timeS: 0, position: pad },
    { timeS: 3, position: launch },
    { timeS: 5.3, position: approach },
    { timeS: 6.5, position: exit },
    { timeS: 11, position: lookout },
    { timeS: 12, position: lookout },
    { timeS: 16.2, position: exit },
    { timeS: 17.4, position: approach },
    { timeS: 20, position: launch },
    { timeS: 23, position: pad },
  ];
  return dimensions;
}

export const MINI_REPLAY = miniReplay();

// Reconstructed camera motion only, not a cue to steer the aircraft.
export function reconstructionView(dimensions, timeS) {
  const progress = (start, end) => Math.max(0, Math.min(1, (timeS - start) / (end - start)));
  if (dimensions !== MINI_REPLAY) {
    return { yaw: Math.PI * progress(10, 14), pitch: 0 };
  }
  // Look down at the tree from the observation point before turning home.
  const turn = progress(12, 15.8);
  const focus = progress(6.5, 11) * (1 - turn);
  return { yaw: -0.58 * focus - Math.PI * turn, pitch: 0.34 * focus };
}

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
  const living = boxes.living;

  const rackX = table.x;
  const rackZ = table.z;
  const livingCenterX = (living.minX + living.maxX) / 2;
  const livingCenterZ = (living.minZ + living.maxZ) / 2;

  const eastX = Math.max(living.minX, living.maxX - EAST_SIDE_MARGIN_M);
  const backTowardDiningX = Math.min(living.maxX, living.minX + OPENING_BACK_MARGIN_M);

  const frames = [
    { timeS: 0, position: freezePosition(rackX, table.heightM, rackZ) },
    { timeS: 3, position: freezePosition(rackX, CRUISE_ALTITUDE_M, rackZ) },
    { timeS: 8, position: freezePosition(livingCenterX, CRUISE_ALTITUDE_M, livingCenterZ) },
    { timeS: 12, position: freezePosition(eastX, CRUISE_ALTITUDE_M, livingCenterZ) },
    { timeS: 16, position: freezePosition(backTowardDiningX, CRUISE_ALTITUDE_M, livingCenterZ) },
    // Finish the return above the pad before descending below the flight floor.
    { timeS: 20, position: freezePosition(rackX, CRUISE_ALTITUDE_M, rackZ) },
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

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// Clip from both ends using the policy's aircraft clearance, never a
// hard-coded door axis or timestamp. Leave a readable pause around the cut.
function replayTimeline(dimensions) {
  const route = reconstructionKeyframes(dimensions);
  const frames = [route[0]];
  for (let i = 1; i < route.length; i++) {
    const from = route[i - 1];
    const to = route[i];
    const a = from.position;
    const b = to.position;
    const forward = evaluateSegment(a, b, dimensions);
    if (forward.code === "DOORWAY_CLEARANCE") {
      const reverse = evaluateSegment(b, a, dimensions);
      const duration = to.timeS - from.timeS;
      const length = distance(a, b);
      const padding = 0.7 / duration;
      const stop = length ? Math.max(0, distance(a, forward.lastPermitted) / length - padding) : 0;
      const resume = length ? Math.min(1, 1 - distance(b, reverse.lastPermitted) / length + padding) : 1;
      if (stop > 0) {
        frames.push({ timeS: from.timeS + duration * stop, position: interpolatePosition(a, b, stop) });
      }
      frames.push({
        timeS: from.timeS + duration * resume,
        position: interpolatePosition(a, b, resume),
        cutBefore: true,
      });
      if (resume === 1) continue;
    }
    frames.push(to);
  }
  return frames;
}

function sampleTimeline(clamped, frames) {

  let index = frames.length - 1;
  for (let i = 1; i < frames.length; i += 1) {
    if (clamped < frames[i].timeS) {
      index = i;
      break;
    }
  }

  const current = frames[Math.max(0, index - 1)];
  const next = frames[index];
  const doorwayCut = next.cutBefore === true && clamped < next.timeS;
  let position;
  if (clamped >= frames[frames.length - 1].timeS) {
    position = { ...frames[frames.length - 1].position };
  } else if (doorwayCut) {
    position = { ...current.position };
  } else {
    const span = next.timeS - current.timeS;
    const alpha = span > 0 ? (clamped - current.timeS) / span : 0;
    position = interpolatePosition(current.position, next.position, alpha);
  }

  return {
    timeS: clamped,
    position,
    doorwayCut,
    source: RECONSTRUCTION_SOURCE,
    label: RECONSTRUCTION_LABEL,
  };
}

export function sampleReconstruction(timeS, dimensions = DEFAULT_HOUSE) {
  return sampleTimeline(clampTime(timeS, dimensions), replayTimeline(dimensions));
}

export function createPlayback(dimensions = DEFAULT_HOUSE) {
  const frames = replayTimeline(dimensions);
  const pathSections = [[]];
  for (const frame of frames) {
    if (frame.cutBefore) pathSections.push([]);
    pathSections.at(-1).push(frame.position);
  }
  let timeS = 0;
  let playing = false;
  let speed = 1;

  function getState() {
    return { ...sampleTimeline(timeS, frames), playing, speed };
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

  return { play, pause, restart, seek, setSpeed, getState, advance, pathSections };
}
