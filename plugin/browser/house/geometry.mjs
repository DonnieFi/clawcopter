// Geometry is a provisional estimate, not a survey.

import { createHouseDimensions, DEFAULT_HOUSE, flightCeiling } from "./dimensions.mjs";
import { treeBounds } from "./policy.mjs";

const COLORS = Object.freeze({
  hardwoodFloor: "#b8895a",
  whiteTrim: "#f7f3ea",
  diningWall: "#eadfcd",
  livingWall: "#dde6da",
  otherWall: "#ddd8cf",
  tableWood: "#8b5e3c",
  fireplaceBrick: "#b07a5b",
  cabinetWood: "#6d4c35",
  sofaSouth: "#8a988a",
  sofaNorth: "#788a7d",
  ottomanFabric: "#b9a58b",
  archieFur: "#c49568",
  television: "#1c1c20",
  bayWindowGlass: "#bcd7e6",
  christmasTree: "#2e6b45",
  stairWood: "#a9794f",
  barrierRed: "#d32f2f",
});

const ROOM_DEFS = Object.freeze([
  { id: "dining", zone: "permitted", label: "Dining room", wallColor: COLORS.diningWall },
  { id: "living", zone: "permitted", label: "Living room", wallColor: COLORS.livingWall },
  { id: "kitchen", zone: "prohibited", label: "Kitchen", wallColor: COLORS.otherWall },
  { id: "hallway", zone: "prohibited", label: "Hallway", wallColor: COLORS.otherWall },
  { id: "entrance", zone: "prohibited", label: "Entrance", wallColor: COLORS.otherWall },
  { id: "stairs", zone: "prohibited", label: "Stairs", wallColor: COLORS.otherWall },
]);

const OPENING_LABELS = Object.freeze({
  "living-dining": "Living-dining passage",
  kitchen: "Kitchen doorway",
  hallway: "Hallway doorway",
});

function normalizeDimensions(dimensions) {
  if (
    dimensions &&
    typeof dimensions === "object" &&
    dimensions.boxes &&
    dimensions.openings &&
    dimensions.measured &&
    dimensions.estimated &&
    dimensions.table
  ) {
    return dimensions;
  }
  return createHouseDimensions(dimensions && typeof dimensions === "object" ? dimensions : {});
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function openingLabel(id) {
  return OPENING_LABELS[id] || `Opening ${id}`;
}

function furnishing({ id, kind, roomId, position, size, color, label, ...rest }) {
  return {
    id,
    kind,
    roomId,
    position,
    size,
    color,
    estimated: true,
    label,
    ...rest,
  };
}

export function buildHouseModel(dimensions = DEFAULT_HOUSE) {
  const house = normalizeDimensions(dimensions);
  const { boxes, measured, estimated, table } = house;
  const ceiling = measured.ceilingM;

  const roomDefs = Array.isArray(house.roomMeta) && house.roomMeta.length
    ? house.roomMeta
    : ROOM_DEFS.filter((definition) => boxes[definition.id]);
  const rooms = roomDefs.map((definition) => {
    const footprint = boxes[definition.id];
    if (!footprint) return null;
    const polygon = house.footprints && house.footprints[definition.id];
    return {
      id: definition.id,
      zone: definition.zone,
      box: {
        minX: footprint.minX,
        maxX: footprint.maxX,
        minY: 0,
        maxY: ceiling,
        minZ: footprint.minZ,
        maxZ: footprint.maxZ,
      },
      footprint: Array.isArray(polygon) ? polygon.map((point) => ({ x: point.x, z: point.z })) : null,
      label: definition.label,
      estimated: !house.footprints,
      floor: "hardwood",
      floorColor: definition.floorColor || COLORS.hardwoodFloor,
      wallColor: definition.wallColor || COLORS.otherWall,
      trim: "white",
      trimColor: definition.trimColor || COLORS.whiteTrim,
    };
  }).filter(Boolean);

  const openings = Object.values(house.openings).map((opening) => ({
    ...opening,
    label: openingLabel(opening.id),
  }));

  const barriers = openings
    .filter((opening) => opening.kind === "restricted-opening")
    .map((opening) => ({
      ...opening,
      purpose: "restricted",
      description: `Translucent red no-flight barrier into the prohibited ${opening.id} area`,
      color: COLORS.barrierRed,
      opacity: 0.35,
      translucent: true,
    }));

  if (house.treeBox !== undefined) {
    const bounds = treeBounds(house.treeBox, estimated.defaultAircraftRadiusM + estimated.safetyMarginM);
    if (!bounds) throw new Error("Invalid tree exclusion.");
    barriers.push({
      id: "tree-exclusion", purpose: "restricted", minY: 0, maxY: measured.ceilingM,
      ...bounds,
      color: COLORS.barrierRed, opacity: 0.15, translucent: true,
    });
  }

  if (house.footprints) {
    return {
      status: house.status,
      estimated: false,
      warmLight: house.warmLight === true,
      table,
      rooms,
      openings,
      furnishings: Array.isArray(house.furnishings) ? house.furnishings : [],
      barriers,
      flightVolume: {
        minAltitude: measured.normalMinimumFlightAltitudeM,
        ceiling: flightCeiling(measured, estimated),
        permittedRoomIds: rooms.filter((room) => room.zone === "permitted").map((room) => room.id),
      },
    };
  }

  const dining = boxes.dining;
  const living = boxes.living;
  const stairs = boxes.stairs;
  const diningWidth = dining.maxX - dining.minX;
  const diningDepth = dining.maxZ - dining.minZ;
  const livingWidth = living.maxX - living.minX;
  const livingDepth = living.maxZ - living.minZ;

  const fireplaceDepth = Math.min(0.45, diningWidth * 0.15);
  const fireplaceWidth = Math.min(clamp(diningDepth * 0.32, 0.8, 1.6), diningDepth * 0.8);
  const fireplaceHeight = Math.min(1.25, ceiling * 0.45);
  const fireplace = furnishing({
    id: "fireplace",
    kind: "fireplace",
    roomId: "dining",
    position: {
      x: dining.minX + fireplaceDepth / 2,
      y: fireplaceHeight / 2,
      z: dining.minZ + diningDepth / 2,
    },
    size: { x: fireplaceDepth, y: fireplaceHeight, z: fireplaceWidth },
    color: COLORS.fireplaceBrick,
    label: "Fireplace on dining west wall",
  });

  const cabinetWidth = Math.min(clamp(diningWidth * 0.3, 1.0, 1.8), diningWidth * 0.8);
  const cabinetDepth = Math.min(0.4, diningDepth * 0.15);
  const cabinetHeight = Math.min(1.8, ceiling * 0.58);
  const displayCabinet = furnishing({
    id: "display-cabinet",
    kind: "cabinet",
    roomId: "dining",
    position: {
      x: dining.maxX - cabinetWidth / 2 - Math.min(0.3, diningWidth * 0.06),
      y: cabinetHeight / 2,
      z: dining.minZ + cabinetDepth / 2,
    },
    size: { x: cabinetWidth, y: cabinetHeight, z: cabinetDepth },
    color: COLORS.cabinetWood,
    label: "Display cabinet on dining south wall",
  });

  const diningTable = furnishing({
    id: "table",
    kind: "table",
    roomId: "dining",
    shape: "cylinder",
    position: { x: table.x, y: table.heightM / 2, z: table.z },
    size: { x: table.radiusM * 2, y: table.heightM, z: table.radiusM * 2 },
    color: COLORS.tableWood,
    label: "Dining table",
    launchPoint: { x: table.x, y: table.heightM, z: table.z },
  });

  const sofaLength = Math.min(clamp(livingWidth * 0.42, 1.4, 2.4), livingWidth * 0.6);
  const sofaDepth = Math.min(clamp(livingDepth * 0.16, 0.65, 0.95), livingDepth * 0.3);
  const sofaHeight = Math.min(0.8, ceiling * 0.25);
  const southSofa = furnishing({
    id: "living-sofa-south",
    kind: "sofa",
    roomId: "living",
    position: {
      x: living.minX + livingWidth * 0.55,
      y: sofaHeight / 2,
      z: living.minZ + sofaDepth / 2,
    },
    size: { x: sofaLength, y: sofaHeight, z: sofaDepth },
    color: COLORS.sofaSouth,
    label: "Sofa along living south wall",
  });

  const northSofa = furnishing({
    id: "living-sofa-north",
    kind: "sofa",
    roomId: "living",
    position: {
      x: living.maxX - sofaLength / 2 - Math.min(0.3, livingWidth * 0.06),
      y: sofaHeight / 2,
      z: living.maxZ - sofaDepth / 2,
    },
    size: { x: sofaLength, y: sofaHeight, z: sofaDepth },
    color: COLORS.sofaNorth,
    label: "Sofa along living north wall",
  });

  const ottomanWidth = Math.min(clamp(livingWidth * 0.2, 0.7, 1.1), livingWidth * 0.4);
  const ottomanDepth = Math.min(clamp(livingDepth * 0.14, 0.55, 0.8), livingDepth * 0.3);
  const ottomanHeight = Math.min(0.42, ceiling * 0.14);
  const ottomanPosition = {
    x: (southSofa.position.x + northSofa.position.x) / 2,
    y: ottomanHeight / 2,
    z: living.minZ + livingDepth / 2,
  };
  const ottoman = furnishing({
    id: "living-ottoman",
    kind: "ottoman",
    roomId: "living",
    position: ottomanPosition,
    size: { x: ottomanWidth, y: ottomanHeight, z: ottomanDepth },
    color: COLORS.ottomanFabric,
    label: "Living room ottoman",
  });

  const archieHeight = Math.min(0.26, ottomanHeight * 0.7);
  const archie = furnishing({
    id: "archie",
    kind: "dog",
    roomId: "living",
    position: {
      x: ottomanPosition.x,
      y: ottomanHeight + archieHeight / 2,
      z: ottomanPosition.z,
    },
    size: {
      x: Math.min(0.28, ottomanWidth * 0.5),
      y: archieHeight,
      z: Math.min(0.46, ottomanDepth * 0.8),
    },
    color: COLORS.archieFur,
    label: "Archie resting on the ottoman",
    restingOn: "living-ottoman",
  });

  const televisionDepth = Math.min(0.08, livingWidth * 0.05);
  const televisionHeight = Math.min(clamp(ceiling * 0.28, 0.6, 0.95), ceiling * 0.5);
  const televisionWidth = Math.min(1.5, livingWidth * 0.4);
  const television = furnishing({
    id: "living-television",
    kind: "television",
    roomId: "living",
    position: {
      x: living.maxX - televisionDepth / 2,
      y: Math.min(1.55, ceiling * 0.55),
      z: living.maxZ - televisionWidth / 2 - Math.min(0.35, livingDepth * 0.08),
    },
    size: { x: televisionDepth, y: televisionHeight, z: televisionWidth },
    color: COLORS.television,
    label: "Television on living east wall",
  });

  const bayDepth = Math.min(0.12, livingWidth * 0.05);
  const bayWidth = Math.min(1.8, livingDepth * 0.32);
  const bayHeight = Math.min(1.5, ceiling * 0.48);
  const bayWindow = furnishing({
    id: "living-bay-window",
    kind: "bay-window",
    roomId: "living",
    position: {
      x: living.maxX - bayDepth / 2,
      y: Math.min(1.5, ceiling * 0.5),
      z: living.minZ + livingDepth * 0.26,
    },
    size: { x: bayDepth, y: bayHeight, z: bayWidth },
    color: COLORS.bayWindowGlass,
    label: "Bay window on living east wall",
  });

  const treeRadius = Math.min(0.36, livingWidth * 0.08, livingDepth * 0.1);
  const treeHeight = Math.min(1.9, ceiling * 0.6);
  const christmasTree = furnishing({
    id: "christmas-tree",
    kind: "tree",
    roomId: "living",
    position: {
      x: living.maxX - treeRadius - Math.min(0.18, livingWidth * 0.06),
      y: treeHeight / 2,
      z: living.minZ + treeRadius + Math.min(0.12, livingDepth * 0.04),
    },
    size: { x: treeRadius * 2, y: treeHeight, z: treeRadius * 2 },
    color: COLORS.christmasTree,
    label: "Decorated Christmas tree near the bay window",
    decorated: true,
  });

  const stairsWidth = stairs.maxX - stairs.minX;
  const stairsDepth = stairs.maxZ - stairs.minZ;
  const stepCount = 6;
  const stepWidth = Math.min(1.2, stairsWidth * 0.78);
  const stepRun = stairsDepth / stepCount;
  const totalRise = Math.min(1.08, ceiling * 0.34);
  const stepRise = totalRise / stepCount;
  const stairSteps = Array.from({ length: stepCount }, (_, index) => {
    const stepHeight = stepRise * (index + 1);
    return furnishing({
      id: `stair-step-${index + 1}`,
      kind: "stair-step",
      roomId: "stairs",
      position: {
        x: stairs.minX + stairsWidth / 2,
        y: stepHeight / 2,
        z: stairs.minZ + stepRun * (index + 0.5),
      },
      size: { x: stepWidth, y: stepHeight, z: stepRun },
      color: COLORS.stairWood,
      label: `Stair step ${index + 1}`,
    });
  });

  const kitchen = boxes.kitchen;
  const width = kitchen.maxX - kitchen.minX;
  const counter = width - 0.8;
  const fixtures = [
    ["fridge", 0.4, 0.95, 0.76, 1.9, 0.7, "#bcc9cf"],
    ["cabinets", 0.8 + counter / 2, 0.42, counter, 0.84, 0.6, "#557577"],
    ["counter", 0.8 + counter / 2, 0.87, counter, 0.06, 0.66, "#f6ede2"],
    ["sink", 0.8 + counter / 2, 0.91, 0.65, 0.02, 0.44, "#8399a4"],
  ].map(([kind, x, y, span, height, depth, color]) => furnishing({
    id: kind, kind, roomId: "kitchen", label: kind, color,
    position: { x: kitchen.minX + x, y, z: kitchen.maxZ - 0.38 },
    size: { x: span, y: height, z: depth },
  }));

  const furnishings = [
    ...fixtures,
    diningTable,
    fireplace,
    displayCabinet,
    southSofa,
    northSofa,
    ottoman,
    archie,
    television,
    bayWindow,
    christmasTree,
    ...stairSteps,
  ];

  return {
    status: house.status,
    estimated: true,
    rooms,
    openings,
    furnishings,
    barriers,
    flightVolume: {
      minAltitude: measured.normalMinimumFlightAltitudeM,
      ceiling: flightCeiling(measured, estimated),
      permittedRoomIds: rooms.filter((room) => room.zone === "permitted").map((room) => room.id),
    },
  };
}
