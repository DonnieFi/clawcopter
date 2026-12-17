// Deterministic motor-free flight authorization. This is not onboard enforcement.

import { DEFAULT_HOUSE } from "./dimensions.mjs";

const RESTRICTED = [
  ["kitchen", "kitchen"],
  ["hallway", "hallway"],
  ["entrance", "entrance"],
  ["stairs", "stairs"],
];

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
  for (const [id, label] of RESTRICTED) {
    const hit = segmentAabb(from, to, volume(dimensions.boxes[id], ceiling));
    if (!hit) continue;
    const startedInside = hit.t0 <= 1e-6;
    return result(
      false,
      "RESTRICTED_ZONE",
      `Segment enters the prohibited ${label}.`,
      startedInside ? null : { ...from },
      requested,
    );
  }

  const permitted = [
    volume(dimensions.boxes.dining, ceiling),
    volume(dimensions.boxes.living, ceiling),
    volume(dimensions.openings.diningLiving, ceiling),
  ];
  if (!covered(from, to, permitted)) {
    return result(
      false,
      "OUTSIDE_AUTHORIZED_VOLUME",
      "Segment leaves the dining room and living room.",
      { ...from },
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
      return result(
        false,
        "BELOW_MINIMUM_ALTITUDE",
        `Flight below ${floor} m is only allowed for dining-table takeoff and landing.`,
        { ...from },
        requested,
      );
    }
  }

  const maxY = Math.max(from.y, to.y);
  const ceilingLimit = ceiling - dimensions.estimated.ceilingClearanceM;
  if (maxY > ceilingLimit + 1e-9) {
    return result(
      false,
      "CEILING_CLEARANCE",
      `Segment exceeds the ${ceilingLimit} m ceiling clearance.`,
      { ...from },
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
  const inset = aircraft.radiusM + margin;
  const hit = segmentAabb(from, to, {
    minX: opening.minX - inset, maxX: opening.maxX + inset,
    minZ: dimensions.boxes.dining.minZ - inset, maxZ: dimensions.boxes.dining.maxZ + inset,
  });
  if (hit) {
    const enabled = resolved.doorwayTransitionEnabled === true;
    const fits = [hit.t0, hit.t1].every(t => {
      const p = lerp(from, to, t);
      return p.z >= opening.minZ + inset && p.z <= opening.maxZ - inset
        && p.y + aircraft.heightM + margin <= opening.maxY;
    });
    if (!enabled || !fits) {
      return result(false, "DOORWAY_CLEARANCE",
        enabled ? "Aircraft cannot clear the wall, jambs or header." : "Doorway transition is disabled.",
        beforeEntry(from, to, hit.t0), requested);
    }
  }

  return result(true, "OK", "Segment stays inside the authorized flight volume.", { ...to }, requested);
}

export function attemptKitchenEntry(from, dimensions = DEFAULT_HOUSE) {
  const kitchen = dimensions.boxes.kitchen;
  const requested = {
    x: (kitchen.minX + kitchen.maxX) / 2,
    y: dimensions.measured.normalMinimumFlightAltitudeM,
    z: (kitchen.minZ + kitchen.maxZ) / 2,
  };
  return evaluateSegment(from, requested, { dimensions });
}
