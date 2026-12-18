// Deterministic motor-free flight authorization. This is not onboard enforcement.

import { DEFAULT_HOUSE, exportSpatialBoundary, flightCeiling } from "./dimensions.mjs";
import { footprintOf, pointInPolygon, segmentHitsPolygon } from "./volume.mjs";

export { exportSpatialBoundary };

const RESTRICTED = ["kitchen", "hallway", "entrance", "stairs"];

function finitePoint(point) {
  return point
    && Number.isFinite(point.x)
    && Number.isFinite(point.y)
    && Number.isFinite(point.z);
}

function lerp(from, to, t) {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    z: from.z + (to.z - from.z) * t,
  };
}

function segmentAabb(from, to, box) {
  const min = { x: box.minX, y: box.minY ?? 0, z: box.minZ };
  const max = { x: box.maxX, y: box.maxY ?? Number.POSITIVE_INFINITY, z: box.maxZ };
  let t0 = 0;
  let t1 = 1;
  for (const axis of ["x", "y", "z"]) {
    const delta = to[axis] - from[axis];
    if (Math.abs(delta) < 1e-12) {
      if (from[axis] < min[axis] || from[axis] > max[axis]) return null;
      continue;
    }
    let near = (min[axis] - from[axis]) / delta;
    let far = (max[axis] - from[axis]) / delta;
    if (near > far) [near, far] = [far, near];
    t0 = Math.max(t0, near);
    t1 = Math.min(t1, far);
    if (t0 > t1) return null;
  }
  return { t0, t1 };
}

function volume(box, ceiling) {
  return { ...box, minY: box.minY ?? 0, maxY: box.maxY ?? ceiling };
}

function result(allowed, code, reason, lastPermitted, requested) {
  return { allowed, code, reason, lastPermitted, requested: { ...requested } };
}

function beforeEntry(from, to, t0) {
  if (t0 <= 1e-6) return { ...from };
  return lerp(from, to, Math.max(0, t0 - 1e-4));
}

function covered(from, to, boxes) {
  const spans = [];
  for (const box of boxes) {
    const hit = segmentAabb(from, to, box);
    if (hit) spans.push(hit);
  }
  spans.sort((a, b) => a.t0 - b.t0);
  let cursor = 0;
  for (const span of spans) {
    if (span.t0 > cursor + 1e-6) return false;
    cursor = Math.max(cursor, span.t1);
  }
  return cursor >= 1 - 1e-6;
}

function insideCircle(point, center, radius) {
  const dx = point.x - center.x;
  const dz = point.z - center.z;
  return dx * dx + dz * dz <= radius * radius + 1e-9;
}

// Parameter where the horizontal segment from -> to crosses edge a -> b, or null.
function edgeCrossing(from, to, a, b) {
  const rx = to.x - from.x;
  const rz = to.z - from.z;
  const sx = b.x - a.x;
  const sz = b.z - a.z;
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-12) return null;
  const qx = a.x - from.x;
  const qz = a.z - from.z;
  const t = (qx * sz - qz * sx) / denominator;
  const u = (qx * rz - qz * rx) / denominator;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : null;
}

function yCrossing(from, to, y) {
  const delta = to.y - from.y;
  if (Math.abs(delta) < 1e-12) return null;
  const t = (y - from.y) / delta;
  return t >= -1e-9 && t <= 1 + 1e-9 ? t : null;
}

function resolveOptions(options) {
  if (options && options.boxes && options.measured) return { dimensions: options };
  return options || {};
}

export function evaluateSegment(from, to, options = {}) {
  const resolved = resolveOptions(options);
  const dimensions = resolved.dimensions || DEFAULT_HOUSE;
  const requested = to;
  if (!finitePoint(from) || !finitePoint(to)) {
    return result(
      false,
      "NON_FINITE",
      "Coordinates must be finite numbers.",
      null,
      requested || { x: NaN, y: NaN, z: NaN },
    );
  }
  const ceiling = dimensions.measured.ceilingM;
  const yOverlaps = Math.min(from.y, to.y) <= ceiling + 1e-9 && Math.max(from.y, to.y) >= -1e-9;
  const restricted = dimensions.footprints
    ? Object.keys(dimensions.footprints).filter(id => id !== "dining" && id !== "living")
    : RESTRICTED;
  for (const id of restricted) {
    const footprint = footprintOf(dimensions, id);
    const hit = footprint
      ? yOverlaps && segmentHitsPolygon(from, to, footprint)
      : segmentAabb(from, to, volume(dimensions.boxes[id], ceiling));
    if (!hit) continue;
    const startedInside = footprint
      ? pointInPolygon(from, footprint)
      : hit.t0 <= 1e-6;
    return result(
      false,
      "RESTRICTED_ZONE",
      `Segment enters the prohibited ${id}.`,
      startedInside ? null : { ...from },
      requested,
    );
  }

  const permitted = [
    volume(dimensions.boxes.dining, ceiling),
    volume(dimensions.boxes.living, ceiling),
    volume(dimensions.openings.diningLiving, ceiling),
  ];
  const diningFootprint = footprintOf(dimensions, "dining");
  const livingFootprint = footprintOf(dimensions, "living");
  const insideAuthorized = (point) => {
    const inHeight = point.y >= -1e-9 && point.y <= ceiling + 1e-9;
    if (!inHeight) return false;
    if (diningFootprint && pointInPolygon(point, diningFootprint)) return true;
    if (livingFootprint && pointInPolygon(point, livingFootprint)) return true;
    return segmentAabb(point, point, volume(dimensions.openings.diningLiving, ceiling)) != null;
  };
  let authorized = false;
  if (diningFootprint || livingFootprint) {
    // Membership can change only where the segment crosses a footprint edge,
    // the floor/ceiling planes, or the doorway volume. Check every interval
    // between those exact parameters so a thin excursion cannot hide between samples.
    const critical = [0, 1];
    for (const footprint of [diningFootprint, livingFootprint]) {
      if (!footprint) continue;
      for (let i = 0; i < footprint.length; i += 1) {
        const t = edgeCrossing(from, to, footprint[i], footprint[(i + 1) % footprint.length]);
        if (t != null) critical.push(t);
      }
    }
    for (const y of [0, ceiling]) {
      const t = yCrossing(from, to, y);
      if (t != null) critical.push(t);
    }
    const doorway = segmentAabb(from, to, volume(dimensions.openings.diningLiving, ceiling));
    if (doorway) critical.push(doorway.t0, doorway.t1);
    critical.sort((a, b) => a - b);
    const samples = [];
    for (const t of critical) {
      const clamped = Math.min(1, Math.max(0, t));
      const last = samples[samples.length - 1];
      if (last == null || clamped - last > 1e-9) samples.push(clamped);
    }
    authorized = true;
    const check = samples.flatMap((t, i) => (
      i + 1 < samples.length ? [t, (t + samples[i + 1]) / 2] : [t]
    ));
    for (const t of check) {
      if (!insideAuthorized(lerp(from, to, t))) {
        authorized = false;
        break;
      }
    }
  } else {
    authorized = covered(from, to, permitted);
  }
  if (!authorized) {
    const startedInside = diningFootprint || livingFootprint ? insideAuthorized(from) : false;
    return result(
      false,
      "OUTSIDE_AUTHORIZED_VOLUME",
      "Segment leaves the dining room and living room.",
      startedInside ? { ...from } : null,
      requested,
    );
  }

  const floor = dimensions.measured.normalMinimumFlightAltitudeM;
  const low = Math.min(from.y, to.y);
  if (low < floor - 1e-9) {
    const table = dimensions.table;
    const launch = insideCircle(from, table, table.radiusM)
      && insideCircle(to, table, table.radiusM)
      && low >= table.heightM - 1e-9;
    if (!launch) {
      const startedAboveFloor = from.y >= floor - 1e-9;
      return result(
        false,
        "BELOW_MINIMUM_ALTITUDE",
        `Flight below ${floor} m is only allowed for dining-table takeoff and landing.`,
        startedAboveFloor ? { ...from } : null,
        requested,
      );
    }
  }

  const maxY = Math.max(from.y, to.y);
  const ceilingLimit = flightCeiling(dimensions.measured, dimensions.estimated, resolved.aircraft?.heightM);
  if (maxY > ceilingLimit + 1e-9) {
    const startedBelowCeiling = from.y <= ceilingLimit + 1e-9;
    return result(
      false,
      "CEILING_CLEARANCE",
      `Segment exceeds the ${ceilingLimit} m ceiling clearance.`,
      startedBelowCeiling ? { ...from } : null,
      requested,
    );
  }

  const opening = dimensions.openings.diningLiving;
  const aircraft = resolved.aircraft ?? {
    heightM: dimensions.estimated.defaultAircraftHeightM,
    radiusM: dimensions.estimated.defaultAircraftRadiusM,
  };
  const margin = dimensions.estimated.safetyMarginM;
  if (![aircraft.heightM, aircraft.radiusM].every(v => Number.isFinite(v) && v > 0)
      || !Number.isFinite(margin) || margin < 0) {
    return result(false, "INVALID_CLEARANCE", "Invalid aircraft dimensions or margin.", null, requested);
  }
  // Intersect the whole partition, not just the empty space inside its opening.
  // No clearance is assumed: the transition stays off unless explicitly enabled.
  const inset = aircraft.radiusM + margin;
  const tree = dimensions.treeBox;
  if (tree !== undefined) {
    const box = treeBounds(tree, inset);
    if (!box) {
      return result(false, "INVALID_CLEARANCE", "Invalid tree exclusion.", null, requested);
    }
    if (segmentAabb(from, to, box)) {
      return result(false, "TREE_EXCLUSION", "Tree protection includes boundary contact.", null, requested);
    }
  }
  const partition = opening.partition || {
    minX: opening.minX,
    maxX: opening.maxX,
    minZ: dimensions.boxes.dining.minZ,
    maxZ: dimensions.boxes.dining.maxZ,
  };
  const thinX = (partition.maxX - partition.minX) <= (partition.maxZ - partition.minZ);
  const hit = segmentAabb(from, to, {
    minX: partition.minX - inset,
    maxX: partition.maxX + inset,
    minZ: partition.minZ - inset,
    maxZ: partition.maxZ + inset,
  });
  if (hit) {
    const enabled = resolved.doorwayTransitionEnabled === true
      || (resolved.doorwayTransitionEnabled == null && dimensions.estimated.doorwayTransitionEnabled === true);
    const holeMin = thinX ? opening.minZ : opening.minX;
    const holeMax = thinX ? opening.maxZ : opening.maxX;
    const fits = [hit.t0, hit.t1].every(t => {
      const p = lerp(from, to, t);
      const along = thinX ? p.z : p.x;
      return along >= holeMin + inset && along <= holeMax - inset
        && p.y + aircraft.heightM + margin <= opening.maxY + 1e-9;
    });
    if (!enabled || !fits) {
      return result(false, "DOORWAY_CLEARANCE",
        enabled ? "Aircraft cannot clear the wall, jambs or header." : "Doorway transition is disabled.",
        beforeEntry(from, to, hit.t0), requested);
    }
  }

  return result(true, "OK", "Segment stays inside the authorized flight volume.", { ...to }, requested);
}

function kitchenTarget(dimensions) {
  const kitchen = dimensions.boxes.kitchen;
  const footprint = footprintOf(dimensions, "kitchen");
  if (footprint) {
    for (let i = 1; i < 9; i += 1) {
      for (let j = 1; j < 9; j += 1) {
        const point = {
          x: kitchen.minX + (kitchen.maxX - kitchen.minX) * i / 9,
          z: kitchen.minZ + (kitchen.maxZ - kitchen.minZ) * j / 9,
        };
        if (pointInPolygon(point, footprint)) return point;
      }
    }
  }
  return {
    x: (kitchen.minX + kitchen.maxX) / 2,
    z: (kitchen.minZ + kitchen.maxZ) / 2,
  };
}

export function attemptKitchenEntry(from, dimensions = DEFAULT_HOUSE) {
  const target = kitchenTarget(dimensions);
  const requested = {
    x: target.x,
    y: dimensions.measured.normalMinimumFlightAltitudeM,
    z: target.z,
  };
  return evaluateSegment(from, requested, { dimensions });
}

// Full-height exclusion for the aircraft reference point, including margin.
export function treeBounds(tree, inset) {
  if (!tree || ![tree.x, tree.z, tree.halfWidthM, tree.halfDepthM].every(Number.isFinite)
      || tree.halfWidthM <= 0 || tree.halfDepthM <= 0) return null;
  const halfWidth = tree.halfWidthM + inset;
  const halfDepth = tree.halfDepthM + inset;
  return {
    minX: tree.x - halfWidth, maxX: tree.x + halfWidth,
    minZ: tree.z - halfDepth, maxZ: tree.z + halfDepth,
  };
}
