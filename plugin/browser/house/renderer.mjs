// Self-contained offline WebGL1 renderer for the provisional house estimate.
// No Three.js, no CDN, and no network resources. Hiding overlays is only visual;
// it never changes authorization, which is not decided in this module.

import { formatAltitudeBand } from "./dimensions.mjs";
import { buildHouseModel } from "./geometry.mjs";

const FOV = 0.78;
const NEAR = 0.05;
const FAR = 200;
const CUTAWAY_HEIGHT = 0.55;
const INTERIOR_CUTAWAY_HEIGHT = 0.95;
const TAU = Math.PI * 2;

const DEFAULT_YAW = Math.PI - 0.45;
const DEFAULT_PITCH = 0.85;

const FALLBACK_MESSAGE =
  "Provisional house estimate. WebGL is unavailable, so the interactive 3D house view cannot be shown. " +
  "The layout is an estimate, not a survey; hiding overlays is not authorization.";

const COLORS = Object.freeze({
  floor: "#b8895a",
  wall: "#e3ddd2",
  trim: "#f7f3ea",
  teal: [0.08, 0.72, 0.64, 0.04],
  tealEdge: [0.08, 0.62, 0.56, 0.55],
  noFly: [0.96, 0.08, 0.19, 0.24],
  noFlyEdge: [0.88, 0.03, 0.12, 0.98],
  noFlyStripe: [0.85, 0.03, 0.1, 0.58],
  barrier: "#d32f2f",
  tableBlue: [0.16, 0.43, 0.86, 0.8],
  tableRing: [0.1, 0.3, 0.72, 0.9],
  path: [0.04, 0.64, 0.95, 0.95],
  denial: [1, 0.06, 0.04, 1],
  denialEdge: [0.35, 0.0, 0.0, 1],
  bandEdge: [0.05, 0.8, 1, 0.95],
  aircraft: "#ff8a1f",
  aircraftTrim: [0.97, 0.95, 0.9, 1],
  aircraftDark: [0.16, 0.17, 0.18, 1],
  tree: "#2e6b45",
  treeGold: "#e6be43",
  sofaThrow: "#c27289",
  archieFur: "#c49568",
  archieWhite: [0.97, 0.94, 0.88, 1],
  dark: [0.12, 0.1, 0.09, 1],
  glass: [0.74, 0.84, 0.9, 0.35],
  windowFrame: [0.97, 0.96, 0.93, 0.85],
});

const VERTEX_SHADER = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec4 aColor;
uniform mat4 uMvp;
uniform float uWarm;
varying vec4 vColor;
void main() {
  vec3 n = normalize(aNormal);
  float ndl = abs(dot(n, normalize(vec3(0.35, 0.9, 0.28))));
  float light = uWarm > 0.5 ? (0.48 + 0.52 * ndl) : (0.72 + 0.28 * ndl);
  vec3 tint = uWarm > 0.5 ? vec3(1.08, 0.95, 0.82) : vec3(1.0);
  vColor = vec4(aColor.rgb * light * tint, aColor.a);
  gl_Position = uMvp * vec4(aPos, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
}
`;

// ---------------------------------------------------------------------------
// Small math/helpers

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isFinitePoint(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
}

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vNormalize(a) {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (!Number.isFinite(len) || len < 1e-9) return [0, 1, 0];
  return [a[0] / len, a[1] / len, a[2] / len];
}

function vDist2(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

function parseColor(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 3) {
    const r = Number(value[0]);
    const g = Number(value[1]);
    const b = Number(value[2]);
    const a = value.length >= 4 ? Number(value[3]) : 1;
    if (![r, g, b, a].every(Number.isFinite)) return null;
    const scale = r > 1 || g > 1 || b > 1 ? 1 / 255 : 1;
    return [clamp(r * scale, 0, 1), clamp(g * scale, 0, 1), clamp(b * scale, 0, 1), clamp(a, 0, 1)];
  }
  if (typeof value === "string") {
    let raw = value.trim();
    if (raw.startsWith("#")) raw = raw.slice(1);
    if (raw.length === 3) raw = raw.split("").map((ch) => ch + ch).join("");
    if (/^[0-9a-fA-F]{6}$/.test(raw)) {
      return [
        parseInt(raw.slice(0, 2), 16) / 255,
        parseInt(raw.slice(2, 4), 16) / 255,
        parseInt(raw.slice(4, 6), 16) / 255,
        1,
      ];
    }
    return null;
  }
  if (typeof value === "object") {
    if (value.r != null || value.g != null || value.b != null) {
      return parseColor([value.r, value.g, value.b, value.a == null ? 1 : value.a]);
    }
  }
  return null;
}

function rgba(value, alpha, fallback) {
  const c = parseColor(value) || parseColor(fallback) || [0.8, 0.8, 0.8, 1];
  return [c[0], c[1], c[2], alpha == null ? c[3] : clamp(alpha, 0, 1)];
}

function shade(color, factor) {
  return [
    clamp(color[0] * factor, 0, 1),
    clamp(color[1] * factor, 0, 1),
    clamp(color[2] * factor, 0, 1),
    color[3],
  ];
}

// ---------------------------------------------------------------------------
// Model normalization

function listFromCollection(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item != null);
  if (typeof value === "object") {
    if (typeof value.length === "number" && typeof value !== "string" && !Array.isArray(value)) {
      try {
        return Array.from(value).filter((item) => item != null);
      } catch {
        // fall through to keyed object handling
      }
    }
    return Object.entries(value)
      .map(([key, item]) => {
        if (item && typeof item === "object" && item.id == null) return { ...item, id: key };
        if (item != null && typeof item !== "object") {
          return { id: key, value: item };
        }
        return item;
      })
      .filter((item) => item != null);
  }
  return [];
}

function readRoomBox(room, model) {
  if (!room || typeof room !== "object") return null;
  const b = room.box || room.bounds || room;
  const defaultCeiling = finite(model && model.measured && model.measured.ceilingM, 3.2);
  let minX = finite(b.minX, finite(b.xMin, NaN));
  let maxX = finite(b.maxX, finite(b.xMax, NaN));
  let minZ = finite(b.minZ, finite(b.zMin, NaN));
  let maxZ = finite(b.maxZ, finite(b.zMax, NaN));
  if ((!Number.isFinite(minX) || !Number.isFinite(maxX)) && b.x != null && b.width != null) {
    minX = finite(b.x, 0);
    maxX = minX + finite(b.width, 1);
  }
  if ((!Number.isFinite(minZ) || !Number.isFinite(maxZ)) && b.z != null && b.depth != null) {
    minZ = finite(b.z, 0);
    maxZ = minZ + finite(b.depth, 1);
  }
  if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) return null;
  if (maxX <= minX) maxX = minX + 0.01;
  if (maxZ <= minZ) maxZ = minZ + 0.01;
  const minY = finite(b.minY, finite(b.yMin, 0));
  const rawHeight = b.height != null ? b.height : b.ySize;
  let maxY = finite(b.maxY, finite(b.yMax, NaN));
  if (!Number.isFinite(maxY)) {
    maxY = rawHeight != null ? minY + finite(rawHeight, defaultCeiling) : Math.max(minY + 0.1, defaultCeiling);
  }
  if (maxY <= minY) maxY = minY + 0.1;
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function readPoint(value, fallbackY) {
  if (!value) return null;
  if (Array.isArray(value)) {
    const x = finite(value[0], NaN);
    const y = finite(value[1], fallbackY);
    const z = finite(value[2], NaN);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return { x, y, z };
    return null;
  }
  if (typeof value === "object") {
    const p = value.position && value.x == null && value.z == null ? value.position : value;
    const x = finite(p.x, NaN);
    const y = finite(p.y, fallbackY);
    const z = finite(p.z, NaN);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return { x, y, z };
  }
  return null;
}

function normalizePath(value) {
  let source = value;
  if (source && !Array.isArray(source) && typeof source === "object") {
    if (Array.isArray(source.points)) source = source.points;
    else if (Array.isArray(source.path)) source = source.path;
    else source = [];
  }
  if (!Array.isArray(source)) return [];
  const out = [];
  const push = (point) => {
    if (!point) return;
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - point.x) < 1e-6 && Math.abs(last.y - point.y) < 1e-6 && Math.abs(last.z - point.z) < 1e-6) {
      return;
    }
    out.push({ x: point.x, y: point.y, z: point.z });
  };
  for (const entry of source) {
    if (!entry) continue;
    if (entry.from && entry.to) {
      push(readPoint(entry.from, NaN));
      push(readPoint(entry.to, NaN));
      continue;
    }
    if (entry.from && entry.position && entry.toPosition) {
      push(readPoint(entry.from, NaN));
      push(readPoint(entry.toPosition, NaN));
      continue;
    }
    push(readPoint(entry, NaN));
  }
  return out;
}

function readItemBox(item) {
  if (!item || typeof item !== "object") return null;
  const pos = item.position || item.center;
  const size = item.size || item.dimensions || item.dims;
  if (pos && typeof pos === "object") {
    const cx = finite(pos.x, finite(pos[0], NaN));
    const cy = finite(pos.y, finite(pos[1], NaN));
    const cz = finite(pos.z, finite(pos[2], NaN));
    if (Number.isFinite(cx) && Number.isFinite(cz)) {
      let sx = size ? finite(size.x, finite(size[0], NaN)) : NaN;
      let sy = size ? finite(size.y, finite(size[1], NaN)) : NaN;
      let sz = size ? finite(size.z, finite(size[2], NaN)) : NaN;
      if (!Number.isFinite(sx)) sx = finite(item.width, NaN);
      if (!Number.isFinite(sy)) sy = finite(item.height, NaN);
      if (!Number.isFinite(sz)) sz = finite(item.depth, NaN);
      if (!Number.isFinite(sx)) sx = 0.4;
      if (!Number.isFinite(sy)) sy = 0.4;
      if (!Number.isFinite(sz)) sz = 0.4;
      sx = Math.max(0.02, Math.abs(sx));
      sy = Math.max(0.02, Math.abs(sy));
      sz = Math.max(0.02, Math.abs(sz));
      const centerY = Number.isFinite(cy) ? cy : sy / 2;
      return {
        minX: cx - sx / 2,
        maxX: cx + sx / 2,
        minY: centerY - sy / 2,
        maxY: centerY + sy / 2,
        minZ: cz - sz / 2,
        maxZ: cz + sz / 2,
        cx,
        cy: centerY,
        cz,
        sx,
        sy,
        sz,
      };
    }
  }
  const b = item.bounds || item;
  let minX = finite(b.minX, finite(b.xMin, NaN));
  let maxX = finite(b.maxX, finite(b.xMax, NaN));
  let minZ = finite(b.minZ, finite(b.zMin, NaN));
  let maxZ = finite(b.maxZ, finite(b.zMax, NaN));
  if ((!Number.isFinite(minX) || !Number.isFinite(maxX)) && b.x != null && b.width != null) {
    const centerX = finite(b.x, 0);
    minX = centerX - finite(b.width, 0.4) / 2;
    maxX = centerX + finite(b.width, 0.4) / 2;
  }
  if ((!Number.isFinite(minZ) || !Number.isFinite(maxZ)) && b.z != null && b.depth != null) {
    const centerZ = finite(b.z, 0);
    minZ = centerZ - finite(b.depth, 0.4) / 2;
    maxZ = centerZ + finite(b.depth, 0.4) / 2;
  }
  if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) return null;
  const minY = finite(b.minY, finite(b.yMin, 0));
  const maxY = finite(b.maxY, finite(b.yMax, finite(b.height != null ? minY + finite(b.height, 0.4) : NaN, minY + 0.4)));
  return {
    minX: Math.min(minX, maxX - 0.01),
    maxX: Math.max(maxX, minX + 0.01),
    minY: Math.min(minY, maxY - 0.01),
    maxY: Math.max(maxY, minY + 0.01),
    minZ: Math.min(minZ, maxZ - 0.01),
    maxZ: Math.max(maxZ, minZ + 0.01),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    cz: (minZ + maxZ) / 2,
    sx: Math.max(0.02, Math.abs(maxX - minX)),
    sy: Math.max(0.02, Math.abs(maxY - minY)),
    sz: Math.max(0.02, Math.abs(maxZ - minZ)),
  };
}

function readOpeningBox(opening) {
  if (!opening || typeof opening !== "object") return null;
  const b = opening.box || opening.bounds || opening;
  let minX = finite(b.minX, finite(b.xMin, NaN));
  let maxX = finite(b.maxX, finite(b.xMax, NaN));
  let minZ = finite(b.minZ, finite(b.zMin, NaN));
  let maxZ = finite(b.maxZ, finite(b.zMax, NaN));
  if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) return null;
  if (maxX <= minX) maxX = minX + 0.01;
  if (maxZ <= minZ) maxZ = minZ + 0.01;
  const minY = finite(b.minY, finite(b.yMin, 0));
  const maxY = finite(b.maxY, finite(b.yMax, finite(b.heightM, 2.13)));
  return { minX, maxX, minY, maxY: Math.max(minY + 0.05, maxY), minZ, maxZ };
}

function makeHouse(rawModel) {
  let model = rawModel;
  let roomItems = listFromCollection(model && model.rooms);
  if (!roomItems.length) {
    try {
      const dims = model && typeof model === "object" ? model.dimensions : undefined;
      model = buildHouseModel(dims);
      roomItems = listFromCollection(model.rooms);
    } catch {
      model = model && typeof model === "object" ? model : {};
      roomItems = [];
    }
  }

  const rooms = [];
  roomItems.forEach((room, index) => {
    if (!room || typeof room !== "object") return;
    const box = readRoomBox(room, model);
    if (!box) return;
    rooms.push({
      id: String(room.id != null ? room.id : `room-${index}`),
      zone: typeof room.zone === "string" ? room.zone : null,
      label: room.label || room.name || null,
      box,
      wallColor: room.wallColor,
      trimColor: room.trimColor,
      floorColor: room.floorColor,
      floor: room.floor,
      footprint: Array.isArray(room.footprint) && room.footprint.length >= 3 ? room.footprint : null,
      raw: room,
    });
  });

  const openingSource = listFromCollection(model.openings);
  const openings = openingSource
    .map((opening) => ({ raw: opening, box: readOpeningBox(opening) }))
    .filter((entry) => entry.box);

  const furnishingSource = listFromCollection(model.furnishings);
  const furnishings = [];
  for (const raw of furnishingSource) {
    if (!raw || typeof raw !== "object") continue;
    const box = readItemBox(raw);
    if (!box) continue;
    furnishings.push({ raw, box });
  }

  let barrierSource = listFromCollection(model.barriers);
  if (!barrierSource.length) {
    barrierSource = [];
    for (const entry of openings) {
      const kind = String(entry.raw.kind || entry.raw.type || "").toLowerCase();
      if (kind.includes("restricted")) barrierSource.push(entry.raw);
      else if (entry.raw.restricted === true || entry.raw.permitted === false) barrierSource.push(entry.raw);
    }
  }
  const barriers = [];
  for (const raw of barrierSource) {
    if (!raw || typeof raw !== "object") continue;
    const box = readOpeningBox(raw);
    if (!box) continue;
    barriers.push({ raw, box });
  }

  const fvRaw = model.flightVolume && typeof model.flightVolume === "object" && !Array.isArray(model.flightVolume)
    ? model.flightVolume
    : {};
  let maxRoomY = -Infinity;
  let minRoomY = Infinity;
  for (const room of rooms) {
    maxRoomY = Math.max(maxRoomY, room.box.maxY);
    minRoomY = Math.min(minRoomY, room.box.minY);
  }
  if (!Number.isFinite(maxRoomY)) maxRoomY = 3.2;
  if (!Number.isFinite(minRoomY)) minRoomY = 0;

  const measured = model.measured && typeof model.measured === "object" ? model.measured : {};
  const minAltitude = finite(
    fvRaw.minAltitude,
    finite(fvRaw.minY, finite(measured.normalMinimumFlightAltitudeM, finite(model.normalMinimumFlightAltitudeM, 2.0))),
  );
  let ceiling = finite(
    fvRaw.ceiling,
    finite(fvRaw.maxY, Math.max(minAltitude + 0.3, maxRoomY - 0.3)),
  );
  if (ceiling <= minAltitude + 0.02) ceiling = minAltitude + 0.3;

  const permittedIds = Array.isArray(fvRaw.permittedRoomIds)
    ? fvRaw.permittedRoomIds.map(String)
    : [];
  const hasPermittedZone = rooms.some((room) => room.zone === "permitted");
  const isPermitted = (room) => {
    if (room.zone === "permitted") return true;
    if (permittedIds.includes(room.id)) return true;
    if (hasPermittedZone) return false;
    if (permittedIds.length) return false;
    return true;
  };
  const permittedRooms = rooms.filter(isPermitted);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const room of rooms) {
    minX = Math.min(minX, room.box.minX);
    maxX = Math.max(maxX, room.box.maxX);
    minZ = Math.min(minZ, room.box.minZ);
    maxZ = Math.max(maxZ, room.box.maxZ);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    minX = 0;
    maxX = 10;
    minZ = 0;
    maxZ = 8;
  }
  const bounds = {
    minX,
    maxX,
    minY: minRoomY,
    maxY: maxRoomY,
    minZ,
    maxZ,
  };

  const tableEntry = furnishings.find((entry) => {
    const id = String(entry.raw.id || "").toLowerCase();
    const kind = String(entry.raw.kind || entry.raw.type || "").toLowerCase();
    return id === "table" || kind.includes("table");
  });
  let table = null;
  if (tableEntry && !model.table) {
    const b = tableEntry.box;
    let radius = Math.max(0.08, Math.min(b.sx, b.sz) / 2);
    if (Number.isFinite(Number(tableEntry.raw.radiusM))) {
      radius = Math.max(0.08, Number(tableEntry.raw.radiusM));
    }
    table = {
      x: b.cx,
      z: b.cz,
      top: b.maxY,
      radius,
      raw: tableEntry.raw,
      box: b,
    };
  } else if (model.table && typeof model.table === "object") {
    const t = model.table;
    table = {
      x: finite(t.x, (minX + maxX) / 2),
      z: finite(t.z, (minZ + maxZ) / 2),
      top: finite(t.heightM, 0.75),
      radius: Math.max(0.08, finite(t.radiusM, 0.55)),
      raw: null,
      box: null,
    };
  }

  const entryId = (entry) => String(entry.raw.id || "").toLowerCase();
  const entryKind = (entry) => String(entry.raw.kind || entry.raw.type || entry.raw.id || "").toLowerCase();
  const archieEntry = furnishings.find((entry) => entryId(entry) === "archie");
  const hasOttoman =
    furnishings.some((entry) => entryKind(entry).includes("ottoman")) ||
    (archieEntry && archieEntry.raw.restingOn
      ? furnishings.some((entry) => entryId(entry) === String(archieEntry.raw.restingOn).toLowerCase())
      : false);

  return {
    model,
    rooms,
    openings,
    furnishings,
    barriers,
    flightVolume: fvRaw,
    permittedRooms,
    minAltitude,
    ceiling,
    bounds,
    center: [(minX + maxX) / 2, clamp((minRoomY + maxRoomY) / 2, 0.6, 1.4), (minZ + maxZ) / 2],
    table,
    archieEntry,
    hasArchie: Boolean(archieEntry),
    hasOttoman,
    warmLight: model.warmLight === true,
  };
}

function isNestedRoom(room, rooms) {
  const b = room.box;
  const area = Math.max(0.0001, (b.maxX - b.minX) * (b.maxZ - b.minZ));
  return rooms.some((other) => {
    if (other === room) return false;
    const o = other.box;
    const otherArea = (o.maxX - o.minX) * (o.maxZ - o.minZ);
    if (otherArea <= area + 0.001) return false;
    const eps = 0.02;
    return (
      o.minX <= b.minX + eps &&
      o.maxX >= b.maxX - eps &&
      o.minZ <= b.minZ + eps &&
      o.maxZ >= b.maxZ - eps &&
      o.minY <= b.minY + eps
    );
  });
}

// ---------------------------------------------------------------------------
// Mesh builder

function createBuilder() {
  const opaque = [];
  const translucent = [];
  const lines = [];

  function addTriangle(p1, p2, p3, color, normal) {
    const n = normal && Number.isFinite(normal[0] + normal[1] + normal[2])
      ? vNormalize(normal)
      : vNormalize(vCross(vSub(p2, p1), vSub(p3, p1)));
    const face = {
      p1,
      p2,
      p3,
      n,
      c: color,
      center: [
        (p1[0] + p2[0] + p3[0]) / 3,
        (p1[1] + p2[1] + p3[1]) / 3,
        (p1[2] + p2[2] + p3[2]) / 3,
      ],
    };
    if (color[3] < 0.995) translucent.push(face);
    else opaque.push(face);
  }

  function addQuad(p1, p2, p3, p4, color, normal) {
    addTriangle(p1, p2, p3, color, normal);
    addTriangle(p1, p3, p4, color, normal);
  }

  function addBox(x0, x1, y0, y1, z0, z1, color, options) {
    const opts = options || {};
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    addQuad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], color, [0, 1, 0]);
    if (!opts.skipBottom) {
      addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, [0, -1, 0]);
    }
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [0, 0, 1]);
    addQuad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], color, [0, 0, -1]);
    addQuad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], color, [1, 0, 0]);
    addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [-1, 0, 0]);
  }

  function addCenterBox(position, size, color, options) {
    const x0 = position.x - size.x / 2;
    const x1 = position.x + size.x / 2;
    const y0 = position.y - size.y / 2;
    const y1 = position.y + size.y / 2;
    const z0 = position.z - size.z / 2;
    const z1 = position.z + size.z / 2;
    addBox(x0, x1, y0, y1, z0, z1, color, options);
  }

  function addCylinder(cx, cz, y0, y1, radius, color, segments, options) {
    const opts = options || {};
    if (y0 > y1) [y0, y1] = [y1, y0];
    const r = Math.max(0.001, Math.abs(radius));
    const seg = Math.max(6, Math.floor(segments || 16));
    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * TAU;
      const a1 = ((i + 1) / seg) * TAU;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const p0 = [cx + c0 * r, y0, cz + s0 * r];
      const p1 = [cx + c1 * r, y0, cz + s1 * r];
      const p2 = [cx + c1 * r, y1, cz + s1 * r];
      const p3 = [cx + c0 * r, y1, cz + s0 * r];
      const am = (a0 + a1) / 2;
      addQuad(p0, p1, p2, p3, color, [Math.cos(am), 0, Math.sin(am)]);
    }
    if (opts.top !== false) {
      for (let i = 0; i < seg; i += 1) {
        const a0 = (i / seg) * TAU;
        const a1 = ((i + 1) / seg) * TAU;
        addTriangle(
          [cx, y1, cz],
          [cx + Math.cos(a1) * r, y1, cz + Math.sin(a1) * r],
          [cx + Math.cos(a0) * r, y1, cz + Math.sin(a0) * r],
          opts.topColor || color,
          [0, 1, 0],
        );
      }
    }
    if (opts.bottom) {
      for (let i = 0; i < seg; i += 1) {
        const a0 = (i / seg) * TAU;
        const a1 = ((i + 1) / seg) * TAU;
        addTriangle(
          [cx, y0, cz],
          [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r],
          [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r],
          color,
          [0, -1, 0],
        );
      }
    }
  }

  function addCone(cx, cz, yBase, yApex, radius, color, segments) {
    const r = Math.max(0.001, Math.abs(radius));
    const seg = Math.max(6, Math.floor(segments || 16));
    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * TAU;
      const a1 = ((i + 1) / seg) * TAU;
      addTriangle(
        [cx + Math.cos(a0) * r, yBase, cz + Math.sin(a0) * r],
        [cx + Math.cos(a1) * r, yBase, cz + Math.sin(a1) * r],
        [cx, yApex, cz],
        color,
      );
    }
  }

  function addLine(a, b, color) {
    if (vDist2(a, b) < 1e-12) return;
    lines.push({ a, b, c: color });
  }

  function addEdgeBox(x0, x1, y0, y1, z0, z1, color) {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    const corners = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    for (const [i, j] of edges) addLine(corners[i], corners[j], color);
  }

  function build(eye) {
    const stride = 10;
    const opaqueData = new Float32Array(opaque.length * 3 * stride);
    let k = 0;
    for (const f of opaque) {
      for (const p of [f.p1, f.p2, f.p3]) {
        opaqueData[k++] = p[0]; opaqueData[k++] = p[1]; opaqueData[k++] = p[2];
        opaqueData[k++] = f.n[0]; opaqueData[k++] = f.n[1]; opaqueData[k++] = f.n[2];
        opaqueData[k++] = f.c[0]; opaqueData[k++] = f.c[1]; opaqueData[k++] = f.c[2]; opaqueData[k++] = f.c[3];
      }
    }
    const sorted = translucent.slice().sort((a, b) => vDist2(b.center, eye) - vDist2(a.center, eye));
    const translucentData = new Float32Array(sorted.length * 3 * stride);
    k = 0;
    for (const f of sorted) {
      for (const p of [f.p1, f.p2, f.p3]) {
        translucentData[k++] = p[0]; translucentData[k++] = p[1]; translucentData[k++] = p[2];
        translucentData[k++] = f.n[0]; translucentData[k++] = f.n[1]; translucentData[k++] = f.n[2];
        translucentData[k++] = f.c[0]; translucentData[k++] = f.c[1]; translucentData[k++] = f.c[2]; translucentData[k++] = f.c[3];
      }
    }
    const lineData = new Float32Array(lines.length * 2 * stride);
    k = 0;
    for (const line of lines) {
      for (const p of [line.a, line.b]) {
        lineData[k++] = p[0]; lineData[k++] = p[1]; lineData[k++] = p[2];
        lineData[k++] = 0; lineData[k++] = 1; lineData[k++] = 0;
        lineData[k++] = line.c[0]; lineData[k++] = line.c[1]; lineData[k++] = line.c[2]; lineData[k++] = line.c[3];
      }
    }
    return { opaqueData, translucentData, lineData };
  }

  return {
    addTriangle,
    addQuad,
    addBox,
    addCenterBox,
    addCylinder,
    addCone,
    addLine,
    addEdgeBox,
    build,
  };
}

// ---------------------------------------------------------------------------
// House geometry

function addFootprintShell(builder, room, rooms, openings, toggles, roomIndex) {
  const poly = room.footprint;
  const b = room.box;
  const floorColor = rgba(room.floorColor, 1, COLORS.floor);
  const wallColor = rgba(room.wallColor, 1, COLORS.wall);
  const trimColor = rgba(room.trimColor, 1, COLORS.trim);
  let cx = 0;
  let cz = 0;
  for (const point of poly) {
    cx += point.x;
    cz += point.z;
  }
  cx /= poly.length;
  cz /= poly.length;
  const y = b.minY + 0.012 + roomIndex * 0.0004;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    builder.addTriangle([cx, y, cz], [p.x, y, p.z], [q.x, y, q.z], floorColor, [0, 1, 0]);
  }
  const eps = 0.02;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.04) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
    const inward = mid.x * nx + mid.z * nz > cx * nx + cz * nz ? -1 : 1;
    const shift = 0.006 + roomIndex * 0.0008;
    const cuts = [];
    const axisAligned = Math.abs(dx) < 0.02 || Math.abs(dz) < 0.02;
    if (axisAligned) {
      for (const opening of openings) {
        const ob = opening.box;
        const horizontal = Math.abs(dz) < 0.02;
        const across = horizontal ? mid.z : mid.x;
        if (across < (horizontal ? ob.minZ : ob.minX) - eps ||
            across > (horizontal ? ob.maxZ : ob.maxX) + eps) continue;
        const start = horizontal ? p.x : p.z;
        const delta = horizontal ? dx : dz;
        const a = ((horizontal ? ob.minX : ob.minZ) - start) / delta;
        const end = ((horizontal ? ob.maxX : ob.maxZ) - start) / delta;
        const t0 = Math.max(0, Math.min(a, end));
        const t1 = Math.min(1, Math.max(a, end));
        if (t1 > t0) cuts.push({ t0, t1, yTop: ob.maxY });
      }
    }
    const outward = { x: mid.x + nx * inward * -0.12, z: mid.z + nz * inward * -0.12 };
    let exterior = true;
    for (const other of rooms) {
      if (other === room) continue;
      const ob = other.box;
      if (outward.x > ob.minX - eps && outward.x < ob.maxX + eps && outward.z > ob.minZ - eps && outward.z < ob.maxZ + eps) {
        exterior = false;
        break;
      }
    }
    let top = b.maxY;
    if (toggles.cutaway) top = Math.min(top, b.minY + (exterior ? CUTAWAY_HEIGHT : INTERIOR_CUTAWAY_HEIGHT));
    const spans = [{ t0: 0, t1: 1, yLow: b.minY, yHigh: top }];
    for (const cut of cuts) {
      const next = [];
      for (const span of spans) {
        if (cut.t1 <= span.t0 || cut.t0 >= span.t1) {
          next.push(span);
          continue;
        }
        if (cut.t0 > span.t0) next.push({ ...span, t1: cut.t0 });
        if (span.yHigh - cut.yTop > 0.015) next.push({ t0: Math.max(span.t0, cut.t0), t1: Math.min(span.t1, cut.t1), yLow: cut.yTop, yHigh: span.yHigh });
        if (cut.t1 < span.t1) next.push({ ...span, t0: cut.t1 });
      }
      spans.length = 0;
      spans.push(...next);
    }
    for (const span of spans) {
      if (span.t1 - span.t0 < 0.01 || span.yHigh - span.yLow < 0.015) continue;
      const a = { x: p.x + dx * span.t0, z: p.z + dz * span.t0 };
      const c = { x: p.x + dx * span.t1, z: p.z + dz * span.t1 };
      const ox = nx * inward * shift;
      const oz = nz * inward * shift;
      builder.addQuad(
        [a.x + ox, span.yLow, a.z + oz],
        [a.x + ox, span.yHigh, a.z + oz],
        [c.x + ox, span.yHigh, c.z + oz],
        [c.x + ox, span.yLow, c.z + oz],
        wallColor,
      );
      if (span.yLow <= b.minY + 0.02 && span.yHigh > b.minY + 0.14) {
        const trimTop = b.minY + Math.min(0.1, span.yHigh - b.minY - 0.03);
        const tx = nx * inward * (shift + 0.012);
        const tz = nz * inward * (shift + 0.012);
        builder.addQuad(
          [a.x + tx, b.minY + 0.004, a.z + tz],
          [a.x + tx, trimTop, a.z + tz],
          [c.x + tx, trimTop, c.z + tz],
          [c.x + tx, b.minY + 0.004, c.z + tz],
          trimColor,
        );
      }
    }
  }
}

function addHouseFloorsAndWalls(builder, house, toggles) {
  const nested = new Set(house.rooms.filter((room) => isNestedRoom(room, house.rooms)));
  const rooms = house.rooms.filter((room) => !nested.has(room));

  rooms.forEach((room, index) => {
    if (room.footprint) {
      addFootprintShell(builder, room, rooms, house.openings, toggles, index);
      return;
    }
    const b = room.box;
    const floorColor = rgba(room.floorColor, 1, COLORS.floor);
    const y = b.minY + 0.012 + index * 0.0004;
    builder.addQuad(
      [b.minX, y, b.minZ],
      [b.minX, y, b.maxZ],
      [b.maxX, y, b.maxZ],
      [b.maxX, y, b.minZ],
      floorColor,
      [0, 1, 0],
    );
  });

  const seenWalls = new Set();
  const eps = 0.02;

  rooms.forEach((room, roomIndex) => {
    const rb = room.box;
    const wallColor = rgba(room.wallColor, 1, COLORS.wall);
    const trimColor = rgba(room.trimColor, 1, COLORS.trim);
    const edges = [
      { axis: "x", fixed: rb.minZ, a: rb.minX, b: rb.maxX, across: -1 },
      { axis: "x", fixed: rb.maxZ, a: rb.minX, b: rb.maxX, across: 1 },
      { axis: "z", fixed: rb.minX, a: rb.minZ, b: rb.maxZ, across: -1 },
      { axis: "z", fixed: rb.maxX, a: rb.minZ, b: rb.maxZ, across: 1 },
    ];

    for (const edge of edges) {
      if (edge.b - edge.a < 0.02) continue;
      const key = `${edge.axis}:${edge.fixed.toFixed(4)}:${Math.min(edge.a, edge.b).toFixed(4)}:${Math.max(edge.a, edge.b).toFixed(4)}`;
      if (seenWalls.has(key)) continue;
      seenWalls.add(key);

      const cuts = [];
      const breaks = [edge.a, edge.b];

      for (const opening of house.openings) {
        const ob = opening.box;
        let s;
        let e;
        if (edge.axis === "x") {
          if (edge.fixed < ob.minZ - eps || edge.fixed > ob.maxZ + eps) continue;
          s = Math.max(edge.a, ob.minX);
          e = Math.min(edge.b, ob.maxX);
        } else {
          if (edge.fixed < ob.minX - eps || edge.fixed > ob.maxX + eps) continue;
          s = Math.max(edge.a, ob.minZ);
          e = Math.min(edge.b, ob.maxZ);
        }
        if (e - s > 0.005) {
          cuts.push({ s, e, yTop: clamp(ob.maxY, rb.minY, rb.maxY) });
          breaks.push(s, e);
        }
      }

      for (const other of house.rooms) {
        if (other === room) continue;
        const ob = other.box;
        if (edge.axis === "x") {
          if (edge.fixed < ob.minZ - 0.2 || edge.fixed > ob.maxZ + 0.2) continue;
          for (const v of [ob.minX, ob.maxX]) {
            if (v > edge.a + 0.004 && v < edge.b - 0.004) breaks.push(v);
          }
        } else {
          if (edge.fixed < ob.minX - 0.2 || edge.fixed > ob.maxX + 0.2) continue;
          for (const v of [ob.minZ, ob.maxZ]) {
            if (v > edge.a + 0.004 && v < edge.b - 0.004) breaks.push(v);
          }
        }
      }

      breaks.sort((p, q) => p - q);
      const uniqueBreaks = [];
      for (const value of breaks) {
        const last = uniqueBreaks[uniqueBreaks.length - 1];
        if (last == null || value - last > 0.003) uniqueBreaks.push(value);
      }

      // A small inward shift avoids z-fighting between coincident partial walls.
      const inward = 0.006 + roomIndex * 0.0008;
      const shiftedFixed = edge.fixed - edge.across * inward;
      const trimFixed = edge.fixed - edge.across * (inward + 0.012);

      for (let i = 0; i < uniqueBreaks.length - 1; i += 1) {
        const s = uniqueBreaks[i];
        const e = uniqueBreaks[i + 1];
        if (e - s < 0.004) continue;
        const mid = (s + e) / 2;

        let yLow = rb.minY;
        let yHigh = rb.maxY;
        const cut = cuts.find((c) => mid >= c.s - 0.001 && mid <= c.e + 0.001);
        if (cut) {
          yLow = cut.yTop;
          if (yHigh - yLow < 0.015) continue;
        }
        if (!Number.isFinite(yLow) || yHigh - yLow < 0.015) continue;

        const acrossPoint = edge.axis === "x"
          ? [mid, rb.minY + 0.4, edge.fixed + edge.across * 0.12]
          : [edge.fixed + edge.across * 0.12, rb.minY + 0.4, mid];
        let interior = false;
        for (const other of house.rooms) {
          if (other === room) continue;
          const ob = other.box;
          if (
            acrossPoint[0] > ob.minX - eps &&
            acrossPoint[0] < ob.maxX + eps &&
            acrossPoint[2] > ob.minZ - eps &&
            acrossPoint[2] < ob.maxZ + eps
          ) {
            interior = true;
            break;
          }
        }
        const exterior = !interior;
        let top = yHigh;
        if (toggles.cutaway) {
          top = Math.min(top, rb.minY + (exterior ? CUTAWAY_HEIGHT : INTERIOR_CUTAWAY_HEIGHT));
        }
        if (top - yLow < 0.015) continue;

        if (edge.axis === "x") {
          builder.addQuad(
            [s, yLow, shiftedFixed],
            [s, top, shiftedFixed],
            [e, top, shiftedFixed],
            [e, yLow, shiftedFixed],
            wallColor,
          );
          if (yLow <= rb.minY + 0.02 && top > rb.minY + 0.14) {
            const trimTop = rb.minY + Math.min(0.1, top - rb.minY - 0.03);
            builder.addQuad(
              [s, rb.minY + 0.004, trimFixed],
              [s, trimTop, trimFixed],
              [e, trimTop, trimFixed],
              [e, rb.minY + 0.004, trimFixed],
              trimColor,
            );
          }
        } else {
          builder.addQuad(
            [shiftedFixed, yLow, s],
            [shiftedFixed, yLow, e],
            [shiftedFixed, top, e],
            [shiftedFixed, top, s],
            wallColor,
          );
          if (yLow <= rb.minY + 0.02 && top > rb.minY + 0.14) {
            const trimTop = rb.minY + Math.min(0.1, top - rb.minY - 0.03);
            builder.addQuad(
              [trimFixed, rb.minY + 0.004, s],
              [trimFixed, rb.minY + 0.004, e],
              [trimFixed, trimTop, e],
              [trimFixed, trimTop, s],
              trimColor,
            );
          }
        }
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Furnishings

function itemText(item) {
  return `${String(item.id || "")} ${String(item.kind || "")} ${String(item.type || "")}`.toLowerCase();
}

function drawDog(builder, b, raw) {
  const tan = rgba(raw.color, 1, COLORS.archieFur);
  const whiter = COLORS.archieWhite;
  const dark = COLORS.dark;
  const cx = b.cx;
  const cz = b.cz;
  const base = b.minY;
  const sx = b.sx;
  const sy = b.sy;
  const sz = b.sz;

  // Lying small dog: tan body and head, white chest, muzzle and paws.
  builder.addCenterBox(
    { x: cx, y: base + sy * 0.38, z: cz - sz * 0.04 },
    { x: sx * 0.7, y: sy * 0.42, z: sz * 0.62 },
    tan,
    { skipBottom: true },
  );
  builder.addCenterBox(
    { x: cx, y: base + sy * 0.43, z: cz + sz * 0.18 },
    { x: sx * 0.54, y: sy * 0.4, z: sz * 0.25 },
    whiter,
    { skipBottom: true },
  );
  const headY = base + sy * 0.74;
  const headZ = cz + sz * 0.25;
  builder.addCenterBox(
    { x: cx, y: headY, z: headZ },
    { x: sx * 0.66, y: sy * 0.4, z: sz * 0.35 },
    tan,
    { skipBottom: true },
  );
  builder.addCenterBox(
    { x: cx, y: headY - sy * 0.05, z: headZ + sz * 0.2 },
    { x: sx * 0.42, y: sy * 0.22, z: sz * 0.16 },
    whiter,
    { skipBottom: true },
  );
  builder.addCenterBox(
    { x: cx, y: headY - sy * 0.03, z: headZ + sz * 0.29 },
    { x: sx * 0.14, y: sy * 0.1, z: 0.035 },
    dark,
    { skipBottom: true },
  );
  for (const side of [-1, 1]) {
    builder.addCenterBox(
      { x: cx + side * sx * 0.28, y: base + sy * 0.94, z: headZ - sz * 0.03 },
      { x: sx * 0.16, y: sy * 0.2, z: sz * 0.15 },
      shade(tan, 0.84),
      { skipBottom: true },
    );
    builder.addCenterBox(
      { x: cx + side * sx * 0.2, y: base + sy * 0.08, z: cz + sz * 0.3 },
      { x: sx * 0.17, y: sy * 0.14, z: sz * 0.22 },
      whiter,
      { skipBottom: true },
    );
    builder.addCenterBox(
      { x: cx + side * sx * 0.2, y: base + sy * 0.14, z: cz - sz * 0.26 },
      { x: sx * 0.17, y: sy * 0.18, z: sz * 0.2 },
      whiter,
      { skipBottom: true },
    );
  }
  builder.addCenterBox(
    { x: cx + sx * 0.26, y: base + sy * 0.47, z: cz - sz * 0.4 },
    { x: sx * 0.16, y: sy * 0.18, z: sz * 0.24 },
    tan,
    { skipBottom: true },
  );
}

function drawTree(builder, b, raw) {
  const green = rgba(raw.color, 1, COLORS.tree);
  const gold = rgba("#e6be43", 1, COLORS.treeGold);
  const cx = b.cx;
  const cz = b.cz;
  const H = b.sy;
  const R = Math.max(0.1, Math.max(b.sx, b.sz) / 2) * 0.92;
  const trunk = rgba("#6b4a32", 1, "#6b4a32");
  builder.addCylinder(cx, cz, b.minY, b.minY + H * 0.16, Math.max(0.04, R * 0.16), trunk, 10);
  // Layered evergreen silhouette adapted from the supplied procedural house.
  const tiers = [
    [0.08, 0.36, 1],
    [0.24, 0.54, 0.82],
    [0.4, 0.71, 0.64],
    [0.56, 0.86, 0.46],
    [0.7, 0.99, 0.3],
  ];
  for (let i = 0; i < tiers.length; i += 1) {
    const [base, apex, radius] = tiers[i];
    builder.addCone(
      cx, cz,
      b.minY + H * base, b.minY + H * apex,
      R * radius,
      shade(green, i % 2 === 0 ? 1 : 0.9),
      18 - i,
    );
  }
  builder.addCenterBox(
    { x: cx, y: b.minY + H + Math.max(0.03, H * 0.025), z: cz },
    { x: 0.08, y: Math.max(0.05, H * 0.05), z: 0.08 },
    gold,
    { skipBottom: true },
  );
  const ornaments = [
    [0.86, 0.16, 0.13, 1],
    [0.95, 0.75, 0.2, 1],
    [0.2, 0.45, 0.85, 1],
    [0.95, 0.66, 0.15, 1],
  ];
  for (let i = 0; i < 12; i += 1) {
    const t = (i + 0.5) / 12;
    const frac = 0.16 + t * 0.66;
    const ring = R * Math.max(0.16, 1 - frac * 0.86) * 0.8;
    const angle = i * 2.399 + 0.4;
    builder.addCenterBox(
      {
        x: cx + Math.cos(angle) * ring,
        y: b.minY + H * frac,
        z: cz + Math.sin(angle) * ring,
      },
      { x: 0.06, y: 0.06, z: 0.06 },
      ornaments[i % ornaments.length],
      { skipBottom: true },
    );
  }
}

function drawSofa(builder, b, raw, house) {
  const color = rgba(raw.color, 1, "#8a988a");
  const backColor = shade(color, 0.88);
  const room = raw.roomId
    ? house.rooms.find((entry) => entry.id === String(raw.roomId))
    : house.rooms.find((entry) => b.cx >= entry.box.minX && b.cx <= entry.box.maxX && b.cz >= entry.box.minZ && b.cz <= entry.box.maxZ);
  const rcX = room ? (room.box.minX + room.box.maxX) / 2 : house.center[0];
  const rcZ = room ? (room.box.minZ + room.box.maxZ) / 2 : house.center[2];
  const seatTop = b.minY + b.sy * 0.56;
  const longX = b.sx >= b.sz;
  const backT = longX ? clamp(b.sz * 0.28, 0.1, 0.22) : clamp(b.sx * 0.28, 0.1, 0.22);
  const armT = longX ? clamp(b.sx * 0.12, 0.08, 0.16) : clamp(b.sz * 0.12, 0.08, 0.16);

  if (longX) {
    const backAtMax = b.cz - rcZ >= 0;
    const bz0 = backAtMax ? b.maxZ - backT : b.minZ;
    const bz1 = backAtMax ? b.maxZ : b.minZ + backT;
    const sz0 = backAtMax ? b.minZ : b.minZ + backT;
    const sz1 = backAtMax ? b.maxZ - backT : b.maxZ;
    builder.addBox(b.minX + armT, b.maxX - armT, b.minY, seatTop, sz0, sz1, color, { skipBottom: true });
    builder.addBox(b.minX, b.maxX, b.minY, b.maxY, bz0, bz1, backColor, { skipBottom: true });
    builder.addBox(b.minX, b.minX + armT, b.minY, seatTop + b.sy * 0.16, sz0, sz1, color, { skipBottom: true });
    builder.addBox(b.maxX - armT, b.maxX, b.minY, seatTop + b.sy * 0.16, sz0, sz1, color, { skipBottom: true });
    const inner0 = b.minX + armT + 0.02;
    const inner1 = b.maxX - armT - 0.02;
    const split = (inner0 + inner1) / 2;
    const cushion = Math.min(0.07, b.sy * 0.14);
    builder.addBox(inner0, split - 0.02, seatTop, seatTop + cushion, sz0, sz1, shade(color, 1.08), { skipBottom: true });
    builder.addBox(split + 0.02, inner1, seatTop, seatTop + cushion, sz0, sz1, shade(color, 1.08), { skipBottom: true });
    const throwSpan = Math.min(inner1 - inner0, Math.max(0.25, (inner1 - inner0) * 0.24));
    builder.addBox(
      inner0, inner0 + throwSpan,
      seatTop + cushion, b.maxY + 0.01,
      backAtMax ? bz0 : bz1 - 0.03, backAtMax ? bz0 + 0.03 : bz1,
      rgba("#c27289", 1, COLORS.sofaThrow),
      { skipBottom: true },
    );
  } else {
    const backAtMax = b.cx - rcX >= 0;
    const bx0 = backAtMax ? b.maxX - backT : b.minX;
    const bx1 = backAtMax ? b.maxX : b.minX + backT;
    const sx0 = backAtMax ? b.minX : b.minX + backT;
    const sx1 = backAtMax ? b.maxX - backT : b.maxX;
    builder.addBox(sx0, sx1, b.minY, seatTop, b.minZ + armT, b.maxZ - armT, color, { skipBottom: true });
    builder.addBox(bx0, bx1, b.minY, b.maxY, b.minZ, b.maxZ, backColor, { skipBottom: true });
    builder.addBox(sx0, sx1, b.minY, seatTop + b.sy * 0.16, b.minZ, b.minZ + armT, color, { skipBottom: true });
    builder.addBox(sx0, sx1, b.minY, seatTop + b.sy * 0.16, b.maxZ - armT, b.maxZ, color, { skipBottom: true });
    const inner0 = b.minZ + armT + 0.02;
    const inner1 = b.maxZ - armT - 0.02;
    const split = (inner0 + inner1) / 2;
    const cushion = Math.min(0.07, b.sy * 0.14);
    builder.addBox(sx0, sx1, seatTop, seatTop + cushion, inner0, split - 0.02, shade(color, 1.08), { skipBottom: true });
    builder.addBox(sx0, sx1, seatTop, seatTop + cushion, split + 0.02, inner1, shade(color, 1.08), { skipBottom: true });
    const throwSpan = Math.min(inner1 - inner0, Math.max(0.25, (inner1 - inner0) * 0.24));
    builder.addBox(
      backAtMax ? bx0 : bx1 - 0.03, backAtMax ? bx0 + 0.03 : bx1,
      seatTop + cushion, b.maxY + 0.01,
      inner0, inner0 + throwSpan,
      rgba("#c27289", 1, COLORS.sofaThrow),
      { skipBottom: true },
    );
  }
}

function drawFireplace(builder, b, raw, house) {
  const color = rgba(raw.color, 1, "#b07a5b");
  builder.addBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, color, { skipBottom: true });
  const room = raw.roomId
    ? house.rooms.find((entry) => entry.id === String(raw.roomId))
    : house.rooms.find((entry) => b.cx >= entry.box.minX && b.cx <= entry.box.maxX && b.cz >= entry.box.minZ && b.cz <= entry.box.maxZ);
  const rcX = room ? (room.box.minX + room.box.maxX) / 2 : house.center[0];
  const sign = rcX >= b.cx ? 1 : -1;
  const x0 = sign > 0 ? b.maxX + 0.006 : b.minX - 0.05;
  const x1 = sign > 0 ? b.maxX + 0.05 : b.minX - 0.006;
  builder.addBox(
    x0, x1,
    b.minY + b.sy * 0.14, b.minY + b.sy * 0.68,
    b.minZ + b.sz * 0.22, b.minZ + b.sz * 0.78,
    COLORS.dark,
    { skipBottom: true },
  );
  const mantelY = b.minY + b.sy * 0.7;
  const mantelDepth = Math.max(0.06, b.sx * 0.14);
  builder.addBox(
    sign > 0 ? b.minX : b.minX - mantelDepth,
    sign > 0 ? b.maxX + mantelDepth : b.maxX,
    mantelY, mantelY + Math.min(0.1, b.sy * 0.08),
    b.minZ - 0.02, b.maxZ + 0.02,
    rgba("#6f4021", 1, "#6f4021"),
    { skipBottom: true },
  );
}

function drawTable(builder, b, raw) {
  const wood = rgba(raw.color, 1, "#8b5e3c");
  const radius = Math.max(0.12, Math.min(b.sx, b.sz) / 2);
  const topT = clamp(b.sy * 0.1, 0.035, 0.07);
  builder.addCylinder(b.cx, b.cz, b.maxY - topT, b.maxY, radius, wood, 22);
  builder.addCylinder(
    b.cx, b.cz, b.minY, b.maxY - topT,
    Math.max(0.035, radius * 0.13), shade(wood, 0.82), 12,
  );
}

function drawOttoman(builder, b, raw) {
  const color = rgba(raw.color, 1, "#b9a58b");
  const cushion = Math.min(0.11, b.sy * 0.3);
  builder.addBox(b.minX, b.maxX, b.minY, b.maxY - cushion, b.minZ, b.maxZ, shade(color, 0.9), { skipBottom: true });
  builder.addBox(
    b.minX - 0.012, b.maxX + 0.012,
    b.maxY - cushion, b.maxY,
    b.minZ - 0.012, b.maxZ + 0.012,
    shade(color, 1.06),
    { skipBottom: true },
  );
}

function addFurnishings(builder, house) {
  for (const entry of house.furnishings) {
    const raw = entry.raw;
    const b = entry.box;
    const text = itemText(raw);
    const id = String(raw.id || "").toLowerCase();
    const kind = String(raw.kind || raw.type || "").toLowerCase();
    const color = rgba(raw.color, 1, "#a98b74");

    if (id === "archie" || kind === "dog") {
      drawDog(builder, b, raw);
    } else if (text.includes("table")) {
      drawTable(builder, b, raw);
    } else if (text.includes("ottoman")) {
      drawOttoman(builder, b, raw);
    } else if (text.includes("tree") || text.includes("christmas")) {
      drawTree(builder, b, raw);
    } else if (kind.includes("sofa") || kind.includes("couch")) {
      drawSofa(builder, b, raw, house);
    } else if (text.includes("fireplace")) {
      drawFireplace(builder, b, raw, house);
    } else if (text.includes("bay-window") || kind.includes("window")) {
      const glass = rgba(raw.color, 0.35, COLORS.glass);
      builder.addBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, glass, { skipBottom: true });
      builder.addEdgeBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, COLORS.windowFrame);
    } else {
      builder.addBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, color, { skipBottom: true });
    }
  }

  // If the model contains archie but omitted the supporting ottoman, draw one.
  if (house.hasArchie && !house.hasOttoman && house.archieEntry) {
    const ab = house.archieEntry.box;
    const top = ab.minY >= 0.15 ? ab.minY : 0.38;
    const halfX = Math.max(0.4, ab.sx * 1.3);
    const halfZ = Math.max(0.28, ab.sz * 0.66);
    drawOttoman(
      builder,
      {
        ...ab,
        minX: ab.cx - halfX,
        maxX: ab.cx + halfX,
        minZ: ab.cz - halfZ,
        maxZ: ab.cz + halfZ,
        minY: 0,
        maxY: top,
        sx: halfX * 2,
        sy: top,
        sz: halfZ * 2,
      },
      { color: "#b9a58b" },
    );
  }
}

// ---------------------------------------------------------------------------
// Boundaries, overlays and aircraft

function addRoomBands(builder, room, house) {
  const b = room.box;
  const floor = clamp(house.minAltitude, b.minY, b.maxY);
  const ceiling = Math.min(house.ceiling, b.maxY);
  const poly = room.footprint ?? [
    { x: b.minX, z: b.minZ }, { x: b.maxX, z: b.minZ },
    { x: b.maxX, z: b.maxZ }, { x: b.minX, z: b.maxZ },
  ];
  const cx = poly.reduce((sum, p) => sum + p.x, 0) / poly.length;
  const cz = poly.reduce((sum, p) => sum + p.z, 0) / poly.length;
  for (let i = 0; i < poly.length; i += 1) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const floorP = [p.x, floor, p.z];
    const floorQ = [q.x, floor, q.z];
    if (ceiling > floor) {
      const highP = [p.x, ceiling, p.z];
      const highQ = [q.x, ceiling, q.z];
      builder.addTriangle([cx, floor, cz], floorP, floorQ, COLORS.teal, [0, 1, 0]);
      builder.addTriangle([cx, ceiling, cz], highQ, highP, COLORS.teal, [0, 1, 0]);
      builder.addQuad(floorP, floorQ, highQ, highP, COLORS.teal);
      builder.addLine(floorP, highP, COLORS.tealEdge);
      builder.addLine(highP, highQ, COLORS.bandEdge);
    }
    if (floor <= b.minY) {
      builder.addLine(floorP, floorQ, COLORS.tealEdge);
      continue;
    }

    // Keep the shared boundary open at the table. Shade the floor under
    // the furniture, not a lid through the takeoff/landing column.
    const base = Math.min(b.minY + 0.02, floor);
    builder.addTriangle([cx, base, cz], [p.x, base, p.z], [q.x, base, q.z], COLORS.noFly, [0, 1, 0]);
    builder.addQuad([p.x, b.minY, p.z], [q.x, b.minY, q.z], floorQ, floorP, COLORS.noFly);
    builder.addLine(floorP, floorQ, COLORS.noFlyEdge);
    builder.addLine([p.x, b.minY, p.z], floorP, COLORS.noFlyEdge);

    // A diagonal hatch makes the restriction legible without color.
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const stripes = clamp(Math.ceil(Math.hypot(dx, dz) / 0.6), 1, 32);
    for (let j = 0; j < stripes; j += 1) {
      builder.addLine(
        [p.x + dx * j / stripes, b.minY, p.z + dz * j / stripes],
        [p.x + dx * (j + 1) / stripes, floor, p.z + dz * (j + 1) / stripes],
        COLORS.noFlyStripe,
      );
    }
  }
}

function addBoundaries(builder, house) {
  for (const room of house.permittedRooms) addRoomBands(builder, room, house);

  for (const barrier of house.barriers) {
    const b = barrier.box;
    const raw = barrier.raw || {};
    const opacity = clamp(finite(raw.opacity, finite(raw.alpha, 0.36)), 0.18, 0.6);
    const color = rgba(raw.color, opacity, COLORS.barrier);
    const edge = [clamp(color[0] * 0.72, 0, 1), clamp(color[1] * 0.72, 0, 1), clamp(color[2] * 0.72, 0, 1), 0.88];
    const y0 = Math.max(0, b.minY);
    const y1 = Math.max(y0 + 0.05, b.maxY);
    const dx = b.maxX - b.minX;
    const dz = b.maxZ - b.minZ;
    if (dx <= dz) {
      const x = (b.minX + b.maxX) / 2;
      builder.addQuad([x, y0, b.minZ], [x, y0, b.maxZ], [x, y1, b.maxZ], [x, y1, b.minZ], color, [1, 0, 0]);
      builder.addLine([x, y0, b.minZ], [x, y1, b.minZ], edge);
      builder.addLine([x, y0, b.maxZ], [x, y1, b.maxZ], edge);
      builder.addLine([x, y0, b.minZ], [x, y0, b.maxZ], edge);
      builder.addLine([x, y1, b.minZ], [x, y1, b.maxZ], edge);
    } else {
      const z = (b.minZ + b.maxZ) / 2;
      builder.addQuad([b.minX, y0, z], [b.maxX, y0, z], [b.maxX, y1, z], [b.minX, y1, z], color, [0, 0, 1]);
      builder.addLine([b.minX, y0, z], [b.minX, y1, z], edge);
      builder.addLine([b.maxX, y0, z], [b.maxX, y1, z], edge);
      builder.addLine([b.minX, y0, z], [b.maxX, y0, z], edge);
      builder.addLine([b.minX, y1, z], [b.maxX, y1, z], edge);
    }
  }

  if (house.table) {
    const t = house.table;
    builder.addCylinder(t.x, t.z, t.top + 0.012, t.top + 0.04, t.radius, COLORS.tableBlue, 24);
    const seg = 28;
    const pad = t.top + 0.043;
    const rim = (angle, y) => [t.x + Math.cos(angle) * t.radius, y, t.z + Math.sin(angle) * t.radius];
    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * TAU;
      const a1 = ((i + 1) / seg) * TAU;
      builder.addLine(rim(a0, pad), rim(a1, pad), COLORS.tableRing);
      if (house.minAltitude > pad) {
        builder.addLine(rim(a0, house.minAltitude), rim(a1, house.minAltitude), COLORS.tableRing);
        if (i % (seg / 4) === 0) builder.addLine(rim(a0, pad), rim(a0, house.minAltitude), COLORS.tableRing);
      }
    }
  }
}

function addAircraft(builder, pos) {
  if (!isFinitePoint(pos)) return;
  const body = rgba(COLORS.aircraft, 1, COLORS.aircraft);
  const trim = COLORS.aircraftTrim;
  const dark = COLORS.aircraftDark;
  builder.addCenterBox({ x: pos.x, y: pos.y, z: pos.z }, { x: 0.25, y: 0.09, z: 0.25 }, body);
  builder.addCenterBox({ x: pos.x, y: pos.y + 0.055, z: pos.z }, { x: 0.12, y: 0.035, z: 0.12 }, trim);
  builder.addCenterBox({ x: pos.x, y: pos.y, z: pos.z }, { x: 0.46, y: 0.028, z: 0.055 }, dark);
  builder.addCenterBox({ x: pos.x, y: pos.y, z: pos.z }, { x: 0.055, y: 0.028, z: 0.46 }, dark);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      builder.addCylinder(pos.x + sx * 0.2, pos.z + sz * 0.2, pos.y + 0.03, pos.y + 0.06, 0.082, trim, 10);
    }
  }
  builder.addCenterBox(
    { x: pos.x, y: pos.y + 0.11, z: pos.z - 0.1 },
    { x: 0.03, y: 0.11, z: 0.03 },
    body,
  );
}

function addPath(builder, points) {
  if (!points || points.length < 2) return;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    builder.addLine([a.x, a.y, a.z], [b.x, b.y, b.z], COLORS.path);
  }
  for (const p of points) {
    builder.addCenterBox({ x: p.x, y: p.y, z: p.z }, { x: 0.055, y: 0.055, z: 0.055 }, COLORS.path, { skipBottom: true });
  }
}

function addDenial(builder, denial, aircraft) {
  if (!denial) return;
  const requested = denial.requestedPoint;
  if (!isFinitePoint(requested)) return;
  const start = isFinitePoint(denial.lastPermittedPoint) ? denial.lastPermittedPoint : aircraft;
  if (isFinitePoint(start)) {
    const a = [start.x, start.y, start.z];
    const b = [requested.x, requested.y, requested.z];
    addTube(builder, a, b, 0.055, COLORS.denial, 14);
    builder.addLine(a, b, [1, 0.97, 0.94, 1]);
  }
  // High-contrast denied destination marker: white-edged red cube, vertical
  // beacon and arrow that read clearly on compressed 1080p video.
  builder.addCenterBox(
    { x: requested.x, y: requested.y + 0.42, z: requested.z },
    { x: 0.055, y: 0.62, z: 0.055 },
    COLORS.denial,
    { skipBottom: true },
  );
  builder.addCone(
    requested.x,
    requested.z,
    requested.y + 0.73,
    requested.y + 1.0,
    0.17,
    COLORS.denial,
    14,
  );
  builder.addCenterBox(
    { x: requested.x, y: requested.y, z: requested.z },
    { x: 0.34, y: 0.34, z: 0.34 },
    [1, 0.96, 0.92, 1],
    { skipBottom: true },
  );
  builder.addCenterBox(
    { x: requested.x, y: requested.y, z: requested.z },
    { x: 0.25, y: 0.25, z: 0.25 },
    COLORS.denial,
    { skipBottom: true },
  );
  builder.addEdgeBox(
    requested.x - 0.19, requested.x + 0.19,
    requested.y - 0.19, requested.y + 0.19,
    requested.z - 0.19, requested.z + 0.19,
    COLORS.denialEdge,
  );
}

function addTube(builder, a, b, radius, color, segments = 10) {
  if (!isFinitePoint({ x: a[0], y: a[1], z: a[2] }) || !isFinitePoint({ x: b[0], y: b[1], z: b[2] })) {
    return;
  }
  const dir = vNormalize(vSub(b, a));
  let side = vCross(dir, [0, 1, 0]);
  if (Math.hypot(side[0], side[1], side[2]) < 1e-6) side = vCross(dir, [1, 0, 0]);
  side = vNormalize(side);
  const up = vNormalize(vCross(side, dir));
  const steps = Math.max(1, Math.floor(segments));
  const ring = [];
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * TAU;
    const offset = vAdd(
      vScale(side, Math.cos(angle) * radius),
      vScale(up, Math.sin(angle) * radius),
    );
    ring.push(offset);
  }
  for (let i = 0; i < steps; i += 1) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const p0 = vAdd(a, vScale(vSub(b, a), t0));
    const p1 = vAdd(a, vScale(vSub(b, a), t1));
    for (let j = 0; j < 4; j += 1) {
      const r0 = ring[j];
      const r1 = ring[(j + 1) % 4];
      builder.addQuad(
        vAdd(p0, r0),
        vAdd(p1, r0),
        vAdd(p1, r1),
        vAdd(p0, r1),
        color,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Matrices and WebGL

function multiplyMatrices(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function perspectiveMatrix(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function lookAtMatrix(eye, target, up) {
  const z = vNormalize(vSub(eye, target));
  const x = vNormalize(vCross(up, z));
  const y = vCross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
    -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]),
    -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]),
    1,
  ]);
}

function initGl(canvas) {
  if (!canvas || typeof canvas.getContext !== "function") return null;
  let gl = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      depth: true,
      powerPreference: "low-power",
    });
    if (!gl) {
      gl = canvas.getContext("experimental-webgl", {
        alpha: false,
        antialias: true,
        depth: true,
      });
    }
  } catch {
    gl = null;
  }
  if (!gl) return null;

  let program = null;
  let vs = null;
  let fs = null;
  let buffer = null;
  try {
    vs = gl.createShader(gl.VERTEX_SHADER);
    fs = gl.createShader(gl.FRAGMENT_SHADER);
    program = gl.createProgram();
    if (!program || !vs || !fs) return null;
    gl.shaderSource(vs, VERTEX_SHADER);
    gl.shaderSource(fs, FRAGMENT_SHADER);
    gl.compileShader(vs);
    gl.compileShader(fs);
    if (
      typeof gl.getShaderParameter === "function" &&
      gl.COMPILE_STATUS !== undefined &&
      (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) || !gl.getShaderParameter(fs, gl.COMPILE_STATUS))
    ) {
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (
      typeof gl.getProgramParameter === "function" &&
      gl.LINK_STATUS !== undefined &&
      !gl.getProgramParameter(program, gl.LINK_STATUS)
    ) {
      return null;
    }
    buffer = gl.createBuffer();
    if (typeof gl.useProgram === "function") gl.useProgram(program);
    if (typeof gl.enable === "function") gl.enable(gl.DEPTH_TEST);
    if (typeof gl.depthFunc === "function") gl.depthFunc(gl.LEQUAL);
    if (typeof gl.disable === "function") gl.disable(gl.CULL_FACE);
    const aPos = gl.getAttribLocation(program, "aPos");
    const aNormal = gl.getAttribLocation(program, "aNormal");
    const aColor = gl.getAttribLocation(program, "aColor");
    const uMvp = gl.getUniformLocation(program, "uMvp");
    const uWarm = gl.getUniformLocation(program, "uWarm");
    return { gl, program, vs, fs, buffer, aPos, aNormal, aColor, uMvp, uWarm };
  } catch {
    return null;
  }
}

function svgNode(doc, tag, attrs = {}) {
  const node =
    doc && typeof doc.createElementNS === "function"
      ? doc.createElementNS("http://www.w3.org/2000/svg", tag)
      : doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (typeof node.setAttribute === "function") node.setAttribute(name, String(value));
  }
  return node;
}

function fallbackLabelForRoom(id) {
  if (id === "dining") return { text: "DINING (ALLOWED)", zone: "allowed", size: 2.2 };
  if (id === "living") return { text: "LIVING (ALLOWED)", zone: "allowed", size: 2.2 };
  if (id === "kitchen") return { text: "KITCHEN (DENIED)", zone: "denied", size: 2.2 };
  if (id === "stairs") return { text: "STAIRS (EXCLUDED)", zone: "excluded", size: 1.85 };
  if (id === "hallway") return { text: "HALL", zone: "excluded", size: 1.7 };
  if (id === "entrance") return { text: "ENTRY", zone: "excluded", size: 1.7 };
  return null;
}

function buildFallbackSchematic(doc, house) {
  const width = 100;
  const height = 72;
  const pad = 4;
  const b = house.bounds;
  const spanX = Math.max(0.5, b.maxX - b.minX);
  const spanZ = Math.max(0.5, b.maxZ - b.minZ);
  const mapPoint = (point) => [
    pad + ((point.x - b.minX) / spanX) * (width - pad * 2),
    pad + ((b.maxZ - point.z) / spanZ) * (height - pad * 2),
  ];
  const svg = svgNode(doc, "svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label":
      `Compact 2D schematic of the provisional house estimate. ${formatAltitudeBand(house.minAltitude, house.ceiling)}. ` +
      "DINING (ALLOWED), LIVING (ALLOWED), KITCHEN (DENIED), STAIRS (EXCLUDED), TREE KEEP-OUT.",
  });
  if (typeof svg.setAttribute === "function") svg.setAttribute("class", "cc-house-schematic");
  svg.appendChild(
    svgNode(doc, "rect", {
      x: 0,
      y: 0,
      width,
      height,
      rx: 2,
      fill: "#f8fafc",
      stroke: "#cbd5e1",
      "stroke-width": 0.4,
    }),
  );

  for (const room of house.rooms) {
    const info = fallbackLabelForRoom(room.id);
    const palette = info?.zone === "allowed"
      ? { fill: "#d1fae5", stroke: "#047857" }
      : info?.zone === "denied"
        ? { fill: "#fee2e2", stroke: "#b91c1c" }
        : room.id === "stairs"
          ? { fill: "#e2e8f0", stroke: "#334155" }
          : { fill: "#f1f5f9", stroke: "#64748b" };
    const footprint = Array.isArray(room.footprint) && room.footprint.length >= 3
      ? room.footprint
      : [
          { x: room.box.minX, z: room.box.minZ },
          { x: room.box.maxX, z: room.box.minZ },
          { x: room.box.maxX, z: room.box.maxZ },
          { x: room.box.minX, z: room.box.maxZ },
        ];
    const mapped = footprint.map((point) => mapPoint(point));
    if (Array.isArray(room.footprint) && room.footprint.length >= 3) {
      const polygon = svgNode(doc, "polygon", {
        points: mapped.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" "),
        fill: palette.fill,
        stroke: palette.stroke,
        "stroke-width": 0.65,
      });
      svg.appendChild(polygon);
    } else {
      const xs = mapped.map(([x]) => x);
      const ys = mapped.map(([, y]) => y);
      const x0 = Math.min(...xs);
      const y0 = Math.min(...ys);
      svg.appendChild(
        svgNode(doc, "rect", {
          x: x0,
          y: y0,
          width: Math.max(0.5, Math.max(...xs) - x0),
          height: Math.max(0.5, Math.max(...ys) - y0),
          fill: palette.fill,
          stroke: palette.stroke,
          "stroke-width": 0.65,
        }),
      );
    }
    if (info) {
      const cx = mapped.reduce((sum, [x]) => sum + x, 0) / mapped.length;
      const cy = mapped.reduce((sum, [, y]) => sum + y, 0) / mapped.length;
      const label = svgNode(doc, "text", {
        x: cx.toFixed(2),
        y: (cy + info.size * 0.35).toFixed(2),
        "text-anchor": "middle",
        "font-size": info.size,
        "font-weight": 800,
        "font-family": "system-ui, sans-serif",
        fill: info.zone === "denied" ? "#991b1b" : info.zone === "allowed" ? "#065f46" : "#1f2937",
        stroke: "#ffffff",
        "stroke-width": 0.45,
        "paint-order": "stroke",
      });
      label.textContent = info.text;
      svg.appendChild(label);
    }
  }

  const tree = house.furnishings.find((entry) => {
    const text = `${entry.raw?.id ?? ""} ${entry.raw?.kind ?? ""} ${entry.raw?.type ?? ""}`.toLowerCase();
    return text.includes("tree") || text.includes("christmas");
  });
  if (tree) {
    const box = tree.box;
    const center = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
    const [tx, ty] = mapPoint(center);
    const radius = Math.max(3.2, ((box.maxX - box.minX) / 2 / spanX) * (width - pad * 2));
    svg.appendChild(
      svgNode(doc, "circle", {
        cx: tx.toFixed(2),
        cy: ty.toFixed(2),
        r: radius.toFixed(2),
        fill: "rgba(251, 146, 60, 0.32)",
        stroke: "#c2410c",
        "stroke-width": 0.7,
        "stroke-dasharray": "1.4 0.9",
      }),
    );
    const treeLabel = svgNode(doc, "text", {
      x: tx.toFixed(2),
      y: Math.min(height - 2, ty + radius + 2.6).toFixed(2),
      "text-anchor": "middle",
      "font-size": 2.0,
      "font-weight": 800,
      "font-family": "system-ui, sans-serif",
      fill: "#7c2d12",
      stroke: "#ffffff",
      "stroke-width": 0.45,
      "paint-order": "stroke",
    });
    treeLabel.textContent = "TREE KEEP-OUT";
    svg.appendChild(treeLabel);
  }

  const denialGroup = svgNode(doc, "g", { class: "cc-house-fallback-denial-layer", display: "none" });
  const denialLine = svgNode(doc, "line", {
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    stroke: "#dc2626",
    "stroke-width": 1.6,
    "stroke-linecap": "round",
  });
  const denialPoint = svgNode(doc, "circle", {
    cx: 0,
    cy: 0,
    r: 2.1,
    fill: "#dc2626",
    stroke: "#ffffff",
    "stroke-width": 0.6,
  });
  const denialLabel = svgNode(doc, "text", {
    x: 0,
    y: 0,
    "text-anchor": "middle",
    "font-size": 2.3,
    "font-weight": 900,
    "font-family": "system-ui, sans-serif",
    fill: "#7f1d1d",
    stroke: "#ffffff",
    "stroke-width": 0.5,
    "paint-order": "stroke",
  });
  denialLabel.textContent = "DENIED";
  denialGroup.appendChild(denialLine);
  denialGroup.appendChild(denialPoint);
  denialGroup.appendChild(denialLabel);
  svg.appendChild(denialGroup);

  return { svg, mapPoint, denialGroup, denialLine, denialPoint, denialLabel };
}

function noFlyText(house) {
  if (house.minAltitude <= house.bounds.minY) return "";
  return `NO-FLY BELOW ${house.minAltitude} m · dining-table takeoff/landing only`;
}

function fallbackHandle(canvas, host, doc, opts = {}) {
  const parent = canvas && canvas.parentElement ? canvas.parentElement : host;
  const noop = () => {};
  if (canvas && typeof canvas.setAttribute === "function") {
    canvas.setAttribute("hidden", "");
    if (canvas.style) canvas.style.display = "none";
  }
  if (host && typeof host.setAttribute === "function") {
    host.setAttribute("data-fallback", "true");
  }
  let wrap = null;
  let schematic = null;
  let denialStatus = null;
  let house = null;
  try {
    house = makeHouse(opts.model ?? buildHouseModel(opts.dimensions));
  } catch {
    house = null;
  }
  if (doc && typeof doc.createElement === "function") {
    wrap = doc.createElement("div");
    wrap.className = "cc-house-fallback";
    if (typeof wrap.setAttribute === "function") {
      wrap.setAttribute("role", "group");
      wrap.setAttribute("aria-label", FALLBACK_MESSAGE);
    }
    const status = doc.createElement("p");
    status.className = "cc-house-fallback-status";
    status.textContent =
      "WEBGL UNAVAILABLE — COMPACT 2D SCHEMATIC · provisional house estimate, not a survey.";
    wrap.appendChild(status);
    if (house) {
      schematic = buildFallbackSchematic(doc, house);
      wrap.appendChild(schematic.svg);
      const band = doc.createElement("p");
      band.className = "cc-house-fallback-band";
      band.textContent = [formatAltitudeBand(house.minAltitude, house.ceiling), noFlyText(house),
        "green allowed · red denied · grey excluded · orange tree keep-out"].filter(Boolean).join(" · ");
      wrap.appendChild(band);
      denialStatus = doc.createElement("p");
      denialStatus.className = "cc-house-fallback-denial";
      denialStatus.hidden = true;
      wrap.appendChild(denialStatus);
    } else {
      const message = doc.createElement("p");
      message.className = "cc-house-fallback-status";
      message.textContent = FALLBACK_MESSAGE;
      wrap.appendChild(message);
    }
    const destination = parent && typeof parent.appendChild === "function" ? parent : null;
    if (destination) destination.appendChild(wrap);
  }

  function showDenial(denial) {
    if (!schematic) return;
    if (!denial || typeof denial !== "object") {
      schematic.denialGroup.setAttribute("display", "none");
      if (denialStatus) denialStatus.hidden = true;
      return;
    }
    const requestedSource =
      denial.requested !== undefined
        ? denial.requested
        : denial.requestedDestination !== undefined
          ? denial.requestedDestination
          : denial.destination !== undefined
            ? denial.destination
            : denial.target !== undefined
              ? denial.target
              : null;
    const requested = readPoint(requestedSource, NaN);
    if (!requested) return;
    const [rx, ry] = schematic.mapPoint(requested);
    const startSource =
      denial.lastPermitted !== undefined
        ? denial.lastPermitted
        : denial.lastPermittedPosition !== undefined
          ? denial.lastPermittedPosition
          : denial.permittedPosition !== undefined
            ? denial.permittedPosition
            : null;
    const start = readPoint(startSource, NaN);
    if (start) {
      const [sx, sy] = schematic.mapPoint(start);
      schematic.denialLine.setAttribute("x1", sx.toFixed(2));
      schematic.denialLine.setAttribute("y1", sy.toFixed(2));
      schematic.denialLine.setAttribute("x2", rx.toFixed(2));
      schematic.denialLine.setAttribute("y2", ry.toFixed(2));
      schematic.denialLine.setAttribute("display", "inline");
    } else {
      schematic.denialLine.setAttribute("display", "none");
    }
    schematic.denialPoint.setAttribute("cx", rx.toFixed(2));
    schematic.denialPoint.setAttribute("cy", ry.toFixed(2));
    schematic.denialLabel.setAttribute("x", rx.toFixed(2));
    schematic.denialLabel.setAttribute("y", Math.max(3, ry - 3).toFixed(2));
    schematic.denialGroup.setAttribute("display", "inline");
    if (denialStatus) {
      denialStatus.hidden = false;
      denialStatus.textContent =
        `KITCHEN ENTRY DENIED · ${denial.code ?? "RESTRICTED_ZONE"} — ${denial.reason ?? "prohibited room"}`;
    }
  }

  function dispose() {
    if (wrap && typeof wrap.remove === "function") wrap.remove();
    else if (wrap && wrap.parentNode && typeof wrap.parentNode.removeChild === "function") {
      wrap.parentNode.removeChild(wrap);
    }
  }

  return {
    fallback: true,
    setView: noop,
    setToggles: noop,
    setAircraftPosition: noop,
    setPath: noop,
    showDenial,
    resize: noop,
    dispose,
    sync: noop,
  };
}

function buildHouseLabelSpecs(house) {
  const labels = {
    dining: { text: "DINING (ALLOWED)", zone: "allowed" },
    living: { text: "LIVING (ALLOWED)", zone: "allowed" },
    kitchen: { text: "KITCHEN (DENIED)", zone: "denied" },
    stairs: { text: "STAIRS (EXCLUDED)", zone: "excluded" },
  };
  const specs = [];
  for (const room of house.rooms) {
    const label = labels[room.id];
    if (!label) continue;
    let cx = (room.box.minX + room.box.maxX) / 2;
    let cz = (room.box.minZ + room.box.maxZ) / 2;
    if (Array.isArray(room.footprint) && room.footprint.length >= 3) {
      cx = room.footprint.reduce((sum, point) => sum + point.x, 0) / room.footprint.length;
      cz = room.footprint.reduce((sum, point) => sum + point.z, 0) / room.footprint.length;
    }
    specs.push({
      id: room.id,
      text: label.text,
      shortText: label.text.split(" (")[0],
      zone: label.zone,
      position: {
        x: cx,
        y: clamp(
          label.zone === "allowed" ? (house.minAltitude + house.ceiling) / 2 : house.minAltitude * 0.8,
          room.box.minY + 0.35,
          Math.max(room.box.minY + 0.35, room.box.maxY - 0.15),
        ),
        z: cz,
      },
    });
  }
  const tree = house.furnishings.find((entry) => {
    const text = `${entry.raw?.id ?? ""} ${entry.raw?.kind ?? ""} ${entry.raw?.type ?? ""}`.toLowerCase();
    return text.includes("tree") || text.includes("christmas");
  });
  if (tree) {
    specs.push({
      id: "tree",
      text: "TREE KEEP-OUT",
      zone: "keep-out",
      position: {
        x: (tree.box.minX + tree.box.maxX) / 2,
        y: clamp(tree.box.maxY + 0.2, 0.6, house.ceiling),
        z: (tree.box.minZ + tree.box.maxZ) / 2,
      },
    });
  }
  return specs;
}

function projectPoint(point, mvp, width, height) {
  const x = point.x;
  const y = point.y;
  const z = point.z;
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
  if (!Number.isFinite(cw) || cw <= 0.05) return null;
  const nx = cx / cw;
  const ny = cy / cw;
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  return {
    x: (nx * 0.5 + 0.5) * width,
    y: (1 - (ny * 0.5 + 0.5)) * height,
  };
}

// ---------------------------------------------------------------------------
// Public entry point

export function mountHouseScene(target, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const doc =
    (target && target.ownerDocument) ||
    (typeof document !== "undefined" ? document : null);

  let canvas = null;
  let host = null;
  let createdCanvas = false;

  if (target && typeof target.getContext === "function") {
    canvas = target;
    host = target.parentElement || target;
  } else if (target && doc && typeof doc.createElement === "function") {
    host = target;
    canvas = doc.createElement("canvas");
    createdCanvas = true;
    if (canvas.className !== undefined) canvas.className = "cc-house-canvas";
    if (typeof canvas.setAttribute === "function") canvas.setAttribute("role", "img");
    if (host && typeof host.appendChild === "function") host.appendChild(canvas);
  }

  let glInfo = null;
  try {
    glInfo = canvas ? initGl(canvas) : null;
  } catch {
    glInfo = null;
  }
  if (!glInfo) {
    return fallbackHandle(canvas, host, doc, opts);
  }

  const { gl, program, vs, fs, buffer, aPos, aNormal, aColor, uMvp, uWarm } = glInfo;

  // ----- House and view state -----
  const house = makeHouse(opts.model ?? buildHouseModel(opts.dimensions));
  const overlay = doc && typeof doc.createElement === "function" ? doc.createElement("div") : null;
  const overlayLabels = [];
  let floorLabel = null;
  if (overlay) {
    overlay.className = "cc-house-overlay";
    overlay.setAttribute("aria-hidden", "true");
    const band = doc.createElement("div");
    band.className = "cc-house-overlay-band";
    band.textContent = formatAltitudeBand(house.minAltitude, house.ceiling);
    const key = doc.createElement("div");
    key.className = "cc-house-overlay-key";
    key.appendChild(band);
    const floorText = noFlyText(house);
    if (floorText) {
      floorLabel = doc.createElement("div");
      floorLabel.className = "cc-house-overlay-floor";
      floorLabel.textContent = floorText;
      key.appendChild(floorLabel);
    }
    overlay.appendChild(key);
    for (const spec of buildHouseLabelSpecs(house)) {
      const label = doc.createElement("div");
      label.className = "cc-house-label";
      label.textContent = spec.text;
      label.setAttribute("data-zone", spec.zone);
      label.setAttribute("data-label", spec.id);
      overlay.appendChild(label);
      overlayLabels.push({ spec, label });
    }
    if (host && typeof host.appendChild === "function") host.appendChild(overlay);
  }
  const toggles = { boundaries: true, path: true, furnishings: true, cutaway: true };
  function applyTogglePatch(patch) {
    if (!patch || typeof patch !== "object") return;
    if ("boundaries" in patch) toggles.boundaries = Boolean(patch.boundaries);
    if (floorLabel) floorLabel.hidden = !toggles.boundaries;
    if ("furnishings" in patch) toggles.furnishings = Boolean(patch.furnishings);
    if ("cutaway" in patch) toggles.cutaway = Boolean(patch.cutaway);
    if ("path" in patch) toggles.path = Boolean(patch.path);
    else if ("flightPath" in patch) toggles.path = Boolean(patch.flightPath);
  }
  applyTogglePatch(opts.toggles);

  let pathSections = (opts.pathSections ?? [opts.path ?? opts.pathSegments]).map(normalizePath);

  function initialAircraft() {
    const direct = readPoint(opts.aircraft, NaN) || readPoint(opts.position, NaN);
    if (direct) return direct;
    try {
      const playbackState = opts.playback && typeof opts.playback.getState === "function" ? opts.playback.getState() : null;
      const playingPoint = readPoint(playbackState && playbackState.position, NaN);
      if (playingPoint) return playingPoint;
    } catch {
      // ignore playback read failure
    }
    if (pathSections[0]?.length) return { ...pathSections[0][0] };
    if (house.table) {
      const launch = house.table.raw ? readPoint(house.table.raw.launchPoint, NaN) : null;
      if (launch) return launch;
      return { x: house.table.x, y: house.table.top, z: house.table.z };
    }
    return {
      x: house.center[0],
      y: Math.min(house.bounds.maxY - 0.4, house.minAltitude + 0.3),
      z: house.center[2],
    };
  }

  const state = {
    aircraft: initialAircraft(),
    denial: null,
    view: "orbit",
  };

  const view = {
    name: "orbit",
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
    distance: 0,
    target: [house.center[0], house.center[1], house.center[2]],
    followOffset: [0, 0, 0],
  };

  let disposed = false;
  let createdNote = null;
  let canvasCssWidth = 0;
  let canvasCssHeight = 0;
  let bufferWidth = 0;
  let bufferHeight = 0;

  const listeners = [];
  let drag = null;

  function listen(element, type, handler, listenerOptions) {
    if (!element || typeof element.addEventListener !== "function") return;
    element.addEventListener(type, handler, listenerOptions);
    listeners.push([element, type, handler, listenerOptions]);
  }

  function dpr() {
    return clamp(finite(globalThis.devicePixelRatio, 1), 1, 2);
  }

  function measure() {
    const el = canvas === target ? canvas : host;
    let rect = null;
    try {
      rect = el && typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
    } catch {
      rect = null;
    }
    const cssW =
      rect && rect.width > 0
        ? rect.width
        : (el && el.clientWidth > 0 ? el.clientWidth : (canvasCssWidth || (canvas && canvas.width ? canvas.width / dpr() : 0) || 640));
    const cssH =
      rect && rect.height > 0
        ? rect.height
        : (el && el.clientHeight > 0 ? el.clientHeight : (canvasCssHeight || (canvas && canvas.height ? canvas.height / dpr() : 0) || 360));
    return {
      width: Math.max(1, Math.floor(Math.max(320, cssW) * dpr())),
      height: Math.max(1, Math.floor(Math.max(220, cssH) * dpr())),
      cssW: Math.max(320, cssW),
      cssH: Math.max(220, cssH),
    };
  }

  function applySize(force) {
    if (disposed) return false;
    const size = measure();
    if (!force && size.width === bufferWidth && size.height === bufferHeight) return false;
    bufferWidth = size.width;
    bufferHeight = size.height;
    canvasCssWidth = size.cssW;
    canvasCssHeight = size.cssH;
    // The full zone names stay in the legend even in a compact tile.
    for (const { spec, label } of overlayLabels) {
      label.textContent = Math.min(size.cssW, size.cssH) < 430 ? spec.shortText ?? spec.text : spec.text;
    }
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    if (canvas.style) {
      if (createdCanvas) {
        canvas.style.display = "block";
        canvas.style.width = "100%";
        canvas.style.height = `${size.cssH}px`;
      }
      canvas.style.touchAction = "none";
    }
    if (typeof gl.viewport === "function") gl.viewport(0, 0, size.width, size.height);
    return true;
  }

  function defaultDistance() {
    const b = house.bounds;
    const extentX = Math.max(1, b.maxX - b.minX);
    const extentZ = Math.max(1, b.maxZ - b.minZ);
    const aspect = Math.max(0.5, (canvas.width || 640) / Math.max(1, canvas.height || 360));
    const fitRadius = 0.68 * Math.max(extentX, extentZ) + 0.6;
    const vertical = fitRadius / Math.tan(FOV / 2);
    const horizontal = vertical / aspect;
    return clamp(Math.max(vertical, horizontal) * 1.03, 4, 90);
  }

  function windowResize() {
    if (disposed) return;
    resize();
  }

  function resize() {
    if (disposed) return;
    applySize(true);
    if (view.name !== "follow") view.distance = defaultDistance();
    render();
  }

  function setOrbitDefaults() {
    view.name = "orbit";
    view.yaw = DEFAULT_YAW;
    view.pitch = DEFAULT_PITCH;
    view.distance = defaultDistance();
    view.target = [house.center[0], house.center[1], house.center[2]];
    view.followOffset = [0, 0, 0];
    state.view = "orbit";
  }

  function setView(name) {
    if (disposed) return;
    const requested = String(name == null ? "orbit" : name).trim().toLowerCase();
    const previous = view.name;
    if (requested === "reset") {
      setOrbitDefaults();
      render();
      return;
    }
    if (requested === "orbit") {
      if (previous !== "orbit") setOrbitDefaults();
      view.name = "orbit";
      state.view = "orbit";
    } else if (requested === "overhead") {
      view.name = "overhead";
      view.yaw = Math.PI;
      view.pitch = 1.45;
      view.distance = defaultDistance() * 1.02;
      view.target = [house.center[0], house.center[1], house.center[2]];
      view.followOffset = [0, 0, 0];
      state.view = "overhead";
    } else if (requested === "isometric") {
      view.name = "isometric";
      view.yaw = Math.PI + 0.55;
      view.pitch = 0.72;
      view.distance = defaultDistance();
      view.target = [house.center[0], house.center[1], house.center[2]];
      view.followOffset = [0, 0, 0];
      state.view = "isometric";
    } else if (requested === "drone fpv") {
      view.name = state.view = requested;
      view.pitch = 0.18;
      view.yaw = 0;
    } else if (requested === "follow") {
      view.name = "follow";
      view.followOffset = [0, 0, 0];
      if (previous === "overhead" || previous === "isometric") {
        view.pitch = 0.52;
        view.yaw = DEFAULT_YAW;
      }
      view.pitch = clamp(view.pitch, 0.12, 1.2);
      view.distance = clamp(view.distance || defaultDistance(), 3.5, 9);
      state.view = "follow";
    } else {
      if (previous !== "orbit") setOrbitDefaults();
      view.name = "orbit";
      state.view = "orbit";
    }
    render();
  }

  function setToggles(next) {
    if (disposed) return;
    applyTogglePatch(next);
    render();
  }

  function setAircraftPosition(point) {
    if (disposed) return;
    const p = readPoint(point, NaN);
    if (!p) return;
    state.aircraft = p;
    render();
  }

  function setPath(points) {
    if (disposed) return;
    pathSections = [normalizePath(points)];
    render();
  }

  function showDenial(denial) {
    if (disposed) return;
    if (!denial || typeof denial !== "object") {
      state.denial = null;
      render();
      return;
    }
    const requestedSource =
      denial.requested !== undefined
        ? denial.requested
        : denial.requestedDestination !== undefined
          ? denial.requestedDestination
          : denial.destination !== undefined
            ? denial.destination
            : denial.target !== undefined
              ? denial.target
              : null;
    const lastPermittedSource =
      denial.lastPermitted !== undefined
        ? denial.lastPermitted
        : denial.lastPermittedPosition !== undefined
          ? denial.lastPermittedPosition
          : denial.permittedPosition !== undefined
            ? denial.permittedPosition
            : null;
    const requestedPoint = readPoint(requestedSource, state.aircraft.y);
    const lastPermittedPoint = readPoint(lastPermittedSource, NaN);
    state.denial = {
      requestedPoint,
      lastPermittedPoint,
      reason: denial.reason !== undefined ? denial.reason : denial.message,
    };
    render();
  }

  function sync(stateOrPosition) {
    if (disposed) return;
    const source = stateOrPosition && stateOrPosition.position ? stateOrPosition.position : stateOrPosition;
    const p = readPoint(source, NaN);
    if (!p) return;
    state.aircraft = p;
    render();
  }

  // ----- Camera, input and rendering -----

  function cameraTarget() {
    if (view.name === "follow") {
      return [
        state.aircraft.x + view.followOffset[0],
        state.aircraft.y + view.followOffset[1],
        state.aircraft.z + view.followOffset[2],
      ];
    }
    return view.target;
  }

  function cameraState() {
    if (view.name === "drone fpv") {
      // Reconstructed heading, not measured yaw. Turn during the living-room pan.
      const { x, y, z } = state.aircraft;
      const time = opts.playback?.getState().timeS ?? 0;
      const turn = clamp((time - 10) / 4, 0, 1);
      const yaw = view.yaw + Math.PI * turn;
      const eye = [x, y + 0.1, z];
      return { eye, target: vAdd(eye, [Math.cos(yaw), -Math.tan(view.pitch), Math.sin(yaw)]) };
    }
    const target = cameraTarget();
    const cp = Math.cos(view.pitch);
    const eye = [
      target[0] + Math.sin(view.yaw) * cp * view.distance,
      target[1] + Math.sin(view.pitch) * view.distance,
      target[2] + Math.cos(view.yaw) * cp * view.distance,
    ];
    return { target, eye };
  }

  function panBy(dx, dy) {
    const cam = cameraState();
    const forward = vNormalize(vSub(cam.target, cam.eye));
    const right = vNormalize(vCross(forward, [0, 1, 0]));
    const up = vCross(right, forward);
    const unitsPerPixel = (2 * view.distance * Math.tan(FOV / 2)) / Math.max(1, canvas.height || bufferHeight || 360);
    const delta = vAdd(vScale(right, -dx * unitsPerPixel), vScale(up, dy * unitsPerPixel));
    if (view.name === "follow") {
      view.followOffset = vAdd(view.followOffset, delta);
    } else {
      view.target = vAdd(view.target, delta);
    }
  }

  function rotateBy(dx, dy) {
    if (view.name === "overhead" || view.name === "isometric") {
      view.name = "orbit";
      state.view = "orbit";
    }
    if (view.name === "drone fpv") {
      view.yaw -= dx * 0.008;
      view.pitch = clamp(view.pitch - dy * 0.008, -1.4, 1.4);
      return;
    }
    view.yaw -= dx * 0.008;
    view.pitch = clamp(view.pitch + dy * 0.008, 0.06, 1.45);
  }

  function zoomBy(deltaY) {
    const factor = Math.exp(clamp(finite(deltaY, 0), -600, 600) * 0.0012);
    view.distance = clamp(view.distance * factor, 2.2, 90);
  }

  function onPointerDown(event) {
    if (disposed || !event) return;
    const isPan = event.button === 2 || event.button === 1 || Boolean(event.shiftKey);
    const x = finite(event.clientX, 0);
    const y = finite(event.clientY, 0);
    drag = {
      mode: isPan ? "pan" : "rotate",
      pointerId: event.pointerId == null ? null : event.pointerId,
      lastX: x,
      lastY: y,
    };
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (canvas && typeof canvas.setPointerCapture === "function" && event.pointerId != null) {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // pointer capture can fail without an active pointer
      }
    }
  }

  function onPointerMove(event) {
    if (disposed || !event) return;
    if (!drag) {
      // Support simple pointermove-based dragging if pointerdown was not seen.
      if (!event.buttons) return;
      drag = {
        mode: event.button === 2 || event.buttons === 2 || event.shiftKey ? "pan" : "rotate",
        pointerId: event.pointerId == null ? null : event.pointerId,
        lastX: finite(event.clientX, 0),
        lastY: finite(event.clientY, 0),
      };
      // First move only establishes the drag origin.
      drag.lastX = finite(event.clientX, 0) - finite(event.movementX, 0);
      drag.lastY = finite(event.clientY, 0) - finite(event.movementY, 0);
    }
    if (drag.pointerId != null && event.pointerId != null && event.pointerId !== drag.pointerId) return;
    const x = finite(event.clientX, drag.lastX);
    const y = finite(event.clientY, drag.lastY);
    const dx = x - drag.lastX;
    const dy = y - drag.lastY;
    drag.lastX = x;
    drag.lastY = y;
    if (dx === 0 && dy === 0) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (drag.mode === "pan") panBy(dx, dy);
    else rotateBy(dx, dy);
    render();
  }

  function endDrag(event) {
    if (!drag) return;
    if (event && drag.pointerId != null && event.pointerId != null && event.pointerId !== drag.pointerId) return;
    if (canvas && typeof canvas.releasePointerCapture === "function" && drag.pointerId != null) {
      try {
        canvas.releasePointerCapture(drag.pointerId);
      } catch {
        // ignore
      }
    }
    drag = null;
  }

  function onWheel(event) {
    if (disposed || !event) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    const raw = finite(event.deltaY, 0);
    const delta = event.deltaMode === 1 ? raw * 16 : event.deltaMode === 2 ? raw * 240 : raw;
    zoomBy(delta);
    render();
  }

  function onContextMenu(event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
  }

  function drawTriangles(data) {
    if (!data || data.length === 0) return;
    if (typeof gl.bindBuffer === "function") gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (typeof gl.bufferData === "function") gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    const stride = 10 * 4;
    if (aPos >= 0) {
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
    }
    if (aNormal >= 0) {
      gl.enableVertexAttribArray(aNormal);
      gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 12);
    }
    if (aColor >= 0) {
      gl.enableVertexAttribArray(aColor);
      gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, stride, 24);
    }
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 10);
  }

  function drawLines(data) {
    if (!data || data.length === 0) return;
    if (typeof gl.bindBuffer === "function") gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (typeof gl.bufferData === "function") gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    const stride = 10 * 4;
    if (aPos >= 0) {
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
    }
    if (aNormal >= 0) {
      gl.enableVertexAttribArray(aNormal);
      gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 12);
    }
    if (aColor >= 0) {
      gl.enableVertexAttribArray(aColor);
      gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, stride, 24);
    }
    gl.drawArrays(gl.LINES, 0, data.length / 10);
  }

  function updateOverlayLabels(mvp) {
    if (!overlay) return;
    const width = Math.max(1, canvasCssWidth || canvas.width || 640);
    const height = Math.max(1, canvasCssHeight || canvas.height || 360);
    for (const { spec, label } of overlayLabels) {
      const projected = projectPoint(spec.position, mvp, width, height);
      const visible =
        projected &&
        projected.x >= 4 &&
        projected.x <= width - 4 &&
        projected.y >= 4 &&
        projected.y <= height - 4;
      label.setAttribute("data-visible", visible ? "true" : "false");
      if (label.style) {
        label.style.visibility = visible ? "visible" : "hidden";
        if (visible) {
          label.style.left = `${((projected.x / width) * 100).toFixed(2)}%`;
          label.style.top = `${((projected.y / height) * 100).toFixed(2)}%`;
        }
      } else if (visible) {
        label.setAttribute("data-x", ((projected.x / width) * 100).toFixed(2));
        label.setAttribute("data-y", ((projected.y / height) * 100).toFixed(2));
      }
    }
  }

  function render() {
    if (disposed) return;
    applySize(false);
    if (typeof gl.isContextLost === "function" && gl.isContextLost()) return;

    const cam = cameraState();
    const aspect = Math.max(0.1, (canvas.width || bufferWidth || 640) / Math.max(1, canvas.height || bufferHeight || 360));
    const viewMatrix = lookAtMatrix(cam.eye, cam.target, [0, 1, 0]);
    const projMatrix = perspectiveMatrix(view.name === "drone fpv" ? 1.22 : FOV, aspect, NEAR, FAR);
    const mvp = multiplyMatrices(projMatrix, viewMatrix);
    updateOverlayLabels(mvp);

    const builder = createBuilder();
    const fpv = view.name === "drone fpv";
    addHouseFloorsAndWalls(builder, house, fpv ? { ...toggles, cutaway: false } : toggles);
    if (toggles.furnishings) addFurnishings(builder, house);
    if (!fpv) addAircraft(builder, state.aircraft);
    if (toggles.boundaries) addBoundaries(builder, house);
    if (toggles.path && !fpv) {
      for (const section of pathSections) addPath(builder, section);
    }
    if (state.denial) addDenial(builder, state.denial, state.aircraft);
    const geometry = builder.build(cam.eye);

    gl.clearColor(0.93, 0.945, 0.945, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniformMatrix4fv(uMvp, false, mvp);
    if (uWarm) gl.uniform1f(uWarm, house.warmLight ? 1 : 0);
    if (typeof gl.enable === "function") gl.enable(gl.DEPTH_TEST);
    if (typeof gl.depthFunc === "function") gl.depthFunc(gl.LEQUAL);
    if (typeof gl.disable === "function") gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    if (typeof gl.disable === "function") gl.disable(gl.BLEND);

    drawTriangles(geometry.opaqueData);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    drawTriangles(geometry.translucentData);
    drawLines(geometry.lineData);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    drag = null;
    for (const [element, type, handler, listenerOptions] of listeners) {
      if (element && typeof element.removeEventListener === "function") {
        element.removeEventListener(type, handler, listenerOptions);
      }
    }
    listeners.length = 0;
    try {
      if (gl && buffer && typeof gl.deleteBuffer === "function") gl.deleteBuffer(buffer);
      if (gl && program && typeof gl.deleteProgram === "function") gl.deleteProgram(program);
      if (gl && vs && typeof gl.deleteShader === "function") gl.deleteShader(vs);
      if (gl && fs && typeof gl.deleteShader === "function") gl.deleteShader(fs);
      if (gl && typeof gl.getExtension === "function") {
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose && typeof lose.loseContext === "function") lose.loseContext();
      }
    } catch {
      // context may already be lost
    }
    if (createdNote && createdNote.parentNode && typeof createdNote.parentNode.removeChild === "function") {
      createdNote.parentNode.removeChild(createdNote);
    }
    if (overlay && typeof overlay.remove === "function") overlay.remove();
    else if (overlay && overlay.parentNode && typeof overlay.parentNode.removeChild === "function") {
      overlay.parentNode.removeChild(overlay);
    }
  }

  // ----- Initial setup -----
  applySize(true);
  if (typeof canvas.setAttribute === "function") {
    const hasLabel = typeof canvas.getAttribute === "function" && canvas.getAttribute("aria-label");
    if (!hasLabel) {
      canvas.setAttribute(
        "aria-label",
        `Provisional estimate of the downstairs house. ${formatAltitudeBand(house.minAltitude, house.ceiling)}. ${noFlyText(house)} ` +
        "Drag to orbit, shift-drag or right-drag to pan, wheel to zoom. Not a survey and not authorization.",
      );
    }
  }

  listen(canvas, "pointerdown", onPointerDown);
  listen(canvas, "pointermove", onPointerMove);
  listen(canvas, "pointerup", endDrag);
  listen(canvas, "pointercancel", endDrag);
  listen(canvas, "lostpointercapture", endDrag);
  listen(canvas, "wheel", onWheel, { passive: false });
  listen(canvas, "contextmenu", onContextMenu);
  if (typeof globalThis.addEventListener === "function") {
    listen(globalThis, "resize", windowResize);
  }

  const initialView = opts.view ? String(opts.view).toLowerCase() : "orbit";
  if (initialView === "overhead" || initialView === "isometric" || initialView === "follow" || initialView === "drone fpv") {
    setView(initialView);
  } else {
    setOrbitDefaults();
  }
  render();

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(windowResize) : null;
  observer?.observe(target);
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      if (!disposed) resize();
    });
  }

  return {
    fallback: false,
    setView,
    setToggles,
    setAircraftPosition,
    setPath,
    showDenial,
    resize,
    dispose,
    sync,
  };
}
