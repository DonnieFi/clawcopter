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
  return {
    status: HOUSE_MODEL_STATUS,
    units: "m",
    up: "y",
    measured,
    estimated,
    boxes: { dining, living, kitchen, hallway, entrance, stairs },
    openings: { diningLiving: diningLivingOpening, kitchen: kitchenOpening, hallway: hallwayOpening },
    table,
    doorwayClearanceAboveFlightFloorM:
      measured.livingToDiningHeightM - measured.normalMinimumFlightAltitudeM,
  };
}

export const DEFAULT_HOUSE = createHouseDimensions();
