// Provisional downstairs model for the motor-free flight-volume demonstration.
//
// Metres, Y up. +X east, +Z north. Floor is y = 0.
// Values marked measured are from the owner. Everything else is an estimate
// and must stay configurable. This is not a survey and not a private floor plan.
//

export const HOUSE_MODEL_STATUS = "provisional-estimate";

export const MEASURED = Object.freeze({
  ceilingM: 3.2004,
  livingToHallwayWidthM: 0.8128,
  livingToHallwayHeightM: 2.1336,
  livingToDiningWidthM: 1.8288,
  livingToDiningHeightM: 2.1336,
  normalMinimumFlightAltitudeM: 2.0,
});

export const ESTIMATED = Object.freeze({
  wallThicknessM: 0.15,
  diningWidthM: 5.0,
  diningDepthM: 4.2,
  livingWidthM: 5.4,
  livingDepthM: 5.6,
  livingSouthOffsetM: 0.6,
  kitchenWidthM: 3.6,
  kitchenDepthM: 3.2,
  hallwayWidthM: 1.6,
  hallwayDepthM: 3.4,
  entranceDepthM: 1.4,
  stairRunM: 2.6,
  tableHeightM: 0.75,
  tableRadiusM: 0.55,
  ceilingClearanceM: 0.3,
  defaultAircraftHeightM: 0.28,
  defaultAircraftRadiusM: 0.16,
  safetyMarginM: 0.05,
  doorwayTransitionEnabled: false,
});

// Explicit micro-craft for the measured 2.1336 m doorway header: at the
// 2.0 m normal flight floor, 2.0 + 0.02 + 0.05 = 2.07 m fits the header.
export const MICRO_AIRCRAFT = Object.freeze({
  heightM: 0.02,
  radiusM: 0.05,
});

export function createHouseDimensions(overrides = {}) {
  const measured = { ...MEASURED, ...(overrides.measured || {}) };
  const estimated = { ...ESTIMATED, ...(overrides.estimated || {}) };
  const wall = estimated.wallThicknessM;
  const dining = { minX: 0, maxX: estimated.diningWidthM, minZ: 0, maxZ: estimated.diningDepthM };
  const living = {
    minX: dining.maxX,
    maxX: dining.maxX + estimated.livingWidthM,
    minZ: -estimated.livingSouthOffsetM,
    maxZ: -estimated.livingSouthOffsetM + estimated.livingDepthM,
  };
  const diningLivingCenterZ = (dining.minZ + dining.maxZ) / 2;
  const diningLivingOpening = {
    id: "living-dining",
    kind: "permitted-passage",
    measured: true,
    widthM: measured.livingToDiningWidthM,
    heightM: measured.livingToDiningHeightM,
    minX: dining.maxX - wall,
    maxX: dining.maxX + wall,
    minZ: diningLivingCenterZ - measured.livingToDiningWidthM / 2,
    maxZ: diningLivingCenterZ + measured.livingToDiningWidthM / 2,
    minY: 0,
    maxY: measured.livingToDiningHeightM,
  };
  const kitchen = {
    minX: dining.maxX - estimated.kitchenWidthM,
    maxX: dining.maxX,
    minZ: dining.maxZ,
    maxZ: dining.maxZ + estimated.kitchenDepthM,
  };
  const kitchenOpening = {
    id: "kitchen",
    kind: "restricted-opening",
    measured: false,
    widthM: 1.4,
    heightM: measured.livingToDiningHeightM,
    minX: kitchen.minX + 0.4,
    maxX: kitchen.minX + 1.8,
    minZ: dining.maxZ - wall,
    maxZ: dining.maxZ + wall,
    minY: 0,
    maxY: measured.livingToDiningHeightM,
  };
  const hallway = {
    minX: living.minX + 1.2,
    maxX: living.minX + 1.2 + estimated.hallwayWidthM,
    minZ: living.maxZ,
    maxZ: living.maxZ + estimated.hallwayDepthM,
  };
  const hallwayOpening = {
    id: "hallway",
    kind: "restricted-opening",
    measured: true,
    widthM: measured.livingToHallwayWidthM,
    heightM: measured.livingToHallwayHeightM,
    minX: hallway.minX + (estimated.hallwayWidthM - measured.livingToHallwayWidthM) / 2,
    maxX: hallway.minX + (estimated.hallwayWidthM + measured.livingToHallwayWidthM) / 2,
    minZ: living.maxZ - wall,
    maxZ: living.maxZ + wall,
    minY: 0,
    maxY: measured.livingToHallwayHeightM,
  };
  const entrance = {
    minX: hallway.minX,
    maxX: hallway.maxX,
    minZ: hallway.maxZ,
    maxZ: hallway.maxZ + estimated.entranceDepthM,
  };
  const stairs = {
    minX: hallway.minX,
    maxX: hallway.maxX,
    minZ: hallway.minZ + 0.4,
    maxZ: hallway.minZ + 0.4 + estimated.stairRunM,
  };
  const table = {
    x: dining.minX + 1.3,
    z: dining.minZ + 1.5,
    radiusM: estimated.tableRadiusM,
    heightM: estimated.tableHeightM,
  };
  // Synthetic tree keep-out near the living-room bay window, inside the
  // living footprint and clear of the 3D tree furnishing placement.
  const treeBox = {
    x: living.maxX - 0.54,
    z: living.minZ + 0.6,
    halfWidthM: 0.29,
    halfDepthM: 0.29,
  };
  return {
    status: HOUSE_MODEL_STATUS,
    units: "m",
    up: "y",
    measured,
    estimated,
    boxes: { dining, living, kitchen, hallway, entrance, stairs },
    openings: { diningLiving: diningLivingOpening, kitchen: kitchenOpening, hallway: hallwayOpening },
    table,
    treeBox,
    doorwayClearanceAboveFlightFloorM:
      measured.livingToDiningHeightM - measured.normalMinimumFlightAltitudeM,
  };
}

function polygonBounds(polygon) {
  const xs = polygon.map((point) => point.x);
  const zs = polygon.map((point) => point.z);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

function asPoint(point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
    throw new Error("Plan footprint points must be finite {x, z} metres");
  }
  return { x: point.x, z: point.z };
}

function requireNumber(value, name, { min = -Infinity, positive = false } = {}) {
  if (!Number.isFinite(value) || (positive ? value <= 0 : value < min)) {
    throw new Error(`Plan ${name} must be a ${positive ? "positive " : ""}finite number`);
  }
  return value;
}

// Injected plan. Precise surveys stay outside tracked assets.
// Doorway passage stays disabled unless the plan explicitly enables it.
export function dimensionsFromPlan(plan) {
  if (!plan || !Array.isArray(plan.rooms) || plan.rooms.length === 0) {
    throw new Error("A plan needs at least one room footprint");
  }
  const measured = { ...MEASURED, ...(plan.measured || {}) };
  const estimated = {
    ...ESTIMATED,
    ...(plan.estimated || {}),
    doorwayTransitionEnabled: plan.estimated?.doorwayTransitionEnabled === true,
  };
  requireNumber(measured.ceilingM, "ceilingM", { positive: true });
  requireNumber(measured.normalMinimumFlightAltitudeM, "normalMinimumFlightAltitudeM", { min: 0 });
  if (measured.normalMinimumFlightAltitudeM >= measured.ceilingM) {
    throw new Error("Plan normalMinimumFlightAltitudeM must be below ceilingM");
  }
  requireNumber(measured.livingToDiningWidthM, "livingToDiningWidthM", { positive: true });
  requireNumber(measured.livingToDiningHeightM, "livingToDiningHeightM", { positive: true });
  requireNumber(measured.livingToHallwayWidthM, "livingToHallwayWidthM", { positive: true });
  requireNumber(measured.livingToHallwayHeightM, "livingToHallwayHeightM", { positive: true });
  for (const key of ["ceilingClearanceM", "safetyMarginM"]) {
    requireNumber(estimated[key], `estimated.${key}`, { min: 0 });
  }
  if (estimated.ceilingClearanceM >= measured.ceilingM) {
    throw new Error("Plan ceiling clearance leaves no flightable ceiling height");
  }
  for (const key of ["defaultAircraftHeightM", "defaultAircraftRadiusM"]) {
    requireNumber(estimated[key], `estimated.${key}`, { positive: true });
  }
  const footprints = {};
  const boxes = {};
  const roomMeta = [];
  for (const room of plan.rooms) {
    if (!room || typeof room.id !== "string" || !Array.isArray(room.footprint) || room.footprint.length < 3) {
      throw new Error("Each plan room needs an id and a footprint of at least 3 points");
    }
    if (!/^[a-z][a-z0-9_-]*$/i.test(room.id) || room.id in footprints) {
      throw new Error("Invalid or repeated room id");
    }
    const permitted = room.id === "living" || room.id === "dining";
    if (room.zone !== (permitted ? "permitted" : "prohibited")) {
      throw new Error("Only the dining and living rooms may be permitted");
    }
    const footprint = room.footprint.map(asPoint);
    footprints[room.id] = footprint;
    boxes[room.id] = polygonBounds(footprint);
    roomMeta.push({
      id: room.id,
      zone: room.zone === "permitted" ? "permitted" : "prohibited",
      label: room.label || room.id,
      wallColor: room.wallColor,
      floorColor: room.floorColor,
      trimColor: room.trimColor,
    });
  }
  for (const id of ["living", "dining", "kitchen", "hallway", "stairs", "entrance"]) {
    if (!Object.hasOwn(footprints, id)) throw new Error("Missing required room: " + id);
  }
  const openings = {};
  for (const opening of plan.openings || []) {
    if (!opening || typeof opening.id !== "string") throw new Error("Plan openings need ids");
    if (opening.id in openings) throw new Error("Repeated opening id");
    for (const key of ["minX", "maxX", "minZ", "maxZ", "minY", "maxY"]) {
      if (!Number.isFinite(opening[key])) throw new Error(`Opening ${opening.id} is missing ${key}`);
    }
    if (opening.minX >= opening.maxX || opening.minZ >= opening.maxZ || opening.minY >= opening.maxY) {
      throw new Error(`Opening ${opening.id} has inverted bounds`);
    }
    if (opening.id === "diningLiving") {
      const wall = opening.partition;
      if (!wall || ![wall.minX, wall.maxX, wall.minZ, wall.maxZ].every(Number.isFinite) ||
          wall.minX > opening.minX || wall.maxX < opening.maxX ||
          wall.minZ > opening.minZ || wall.maxZ < opening.maxZ) {
        throw new Error("Dining partition must contain the opening");
      }
    }
    openings[opening.id] = { ...opening, measured: opening.measured !== false };
  }
  if (!openings.diningLiving || !openings.kitchen || !openings.hallway) {
    throw new Error("Plan must name diningLiving, kitchen and hallway openings");
  }
  if (plan.waypoints != null) {
    if (!Array.isArray(plan.waypoints) || plan.waypoints.length < 2) {
      throw new Error("A replay requires at least two waypoints");
    }
    for (const [i, frame] of plan.waypoints.entries()) {
      const p = frame?.position;
      if (!p || ![p.x, p.y, p.z, frame.timeS].every(Number.isFinite) ||
          (i === 0 ? frame.timeS !== 0 : frame.timeS <= plan.waypoints[i - 1].timeS)) {
        throw new Error("Waypoints need finite positions and increasing times from zero");
      }
    }
  }
  const table = plan.table || {};
  if (![table.x, table.z, table.radiusM, table.heightM].every(Number.isFinite)) {
    throw new Error("Plan table needs x, z, radiusM and heightM");
  }
  if (table.radiusM <= 0 || table.heightM < 0) {
    throw new Error("Plan table radius must be positive and height non-negative");
  }
  return {
    status: plan.status || "injected-plan",
    units: "m",
    up: "y",
    measured,
    estimated,
    boxes,
    openings,
    table: { x: table.x, z: table.z, radiusM: table.radiusM, heightM: table.heightM },
    footprints,
    roomMeta,
    treeBox: plan.treeBox,
    furnishings: Array.isArray(plan.furnishings) ? plan.furnishings : [],
    waypoints: Array.isArray(plan.waypoints) ? plan.waypoints : null,
    warmLight: plan.warmLight === true,
    doorwayClearanceAboveFlightFloorM:
      measured.livingToDiningHeightM - measured.normalMinimumFlightAltitudeM,
  };
}

export const DEFAULT_HOUSE = createHouseDimensions();

// Deterministic canonical spatial boundary descriptor shared by the widget
// and mission-facing tooling. Pure: it never mutates the dimensions object.
export function exportSpatialBoundary(dimensions = DEFAULT_HOUSE) {
  const boxes = dimensions.boxes || {};
  const footprints = dimensions.footprints || {};
  const allowedRooms = new Set(["dining", "living"]);
  const rooms = Object.keys(boxes)
    .sort()
    .map((id) => {
      const box = boxes[id];
      const room = {
        id,
        zone: allowedRooms.has(id) ? "allowed" : "denied",
        bounds: {
          minX: box.minX,
          minZ: box.minZ,
          maxX: box.maxX,
          maxZ: box.maxZ,
        },
      };
      const footprint = footprints[id];
      if (Array.isArray(footprint)) {
        room.footprint = footprint.map((point) => ({ x: point.x, z: point.z }));
      }
      return room;
    });
  const treeBox = dimensions.treeBox
    ? {
        x: dimensions.treeBox.x,
        z: dimensions.treeBox.z,
        halfWidthM: dimensions.treeBox.halfWidthM,
        halfDepthM: dimensions.treeBox.halfDepthM,
      }
    : null;
  return {
    schema: "clawcopter.spatial-boundary.v1",
    units: "m",
    rooms,
    altitudeBand: {
      floorM: dimensions.measured.normalMinimumFlightAltitudeM,
      ceilingLimitM: flightCeiling(dimensions.measured, dimensions.estimated),
    },
    treeBox,
    zones: {
      allowed: ["living-tree"],
      denied: ["kitchen", "stairs"],
    },
  };
}

// Reference point is the underside. Preserve both existing and envelope limits.
export function formatAltitudeBand(minimum, ceiling) {
  if (!Number.isFinite(minimum) || !Number.isFinite(ceiling)) return "ALTITUDE BAND (unavailable)";
  const floor = Number.isInteger(minimum) ? minimum.toFixed(1) : String(minimum);
  return `ALTITUDE BAND (${floor}–${ceiling.toFixed(2)} m)`;
}

export function flightCeiling(measured, estimated, height = estimated.defaultAircraftHeightM) {
  return measured.ceilingM - Math.max(estimated.ceilingClearanceM, height + estimated.safetyMarginM);
}
