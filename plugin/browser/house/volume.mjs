// Generic prism tests for an injected floor plan. Boxes remain the default.

export function polygonArea(polygon) {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

export function pointInPolygon(point, polygon, epsilon = 1e-6) {
  if (!point || !Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[j];
    const b = polygon[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    if (len2 > 0) {
      const t = ((point.x - a.x) * dx + (point.z - a.z) * dz) / len2;
      if (t >= -epsilon && t <= 1 + epsilon) {
        const px = a.x + dx * Math.min(1, Math.max(0, t));
        const pz = a.z + dz * Math.min(1, Math.max(0, t));
        if ((point.x - px) ** 2 + (point.z - pz) ** 2 <= epsilon * epsilon) return true;
      }
    }
    const intersect = ((a.z > point.z) !== (b.z > point.z))
      && (point.x < ((b.x - a.x) * (point.z - a.z)) / ((b.z - a.z) || 1e-18) + a.x);
    if (intersect) inside = !inside;
  }
  return inside;
}

function orient(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function onSegment(a, b, c) {
  return Math.min(a.x, b.x) - 1e-8 <= c.x && c.x <= Math.max(a.x, b.x) + 1e-8
    && Math.min(a.z, b.z) - 1e-8 <= c.z && c.z <= Math.max(a.z, b.z) + 1e-8;
}

export function segmentsIntersect(a, b, c, d) {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) return true;
  if (Math.abs(o1) <= 1e-10 && onSegment(a, b, c)) return true;
  if (Math.abs(o2) <= 1e-10 && onSegment(a, b, d)) return true;
  if (Math.abs(o3) <= 1e-10 && onSegment(c, d, a)) return true;
  if (Math.abs(o4) <= 1e-10 && onSegment(c, d, b)) return true;
  return false;
}

export function segmentHitsPolygon(from, to, polygon) {
  if (pointInPolygon(from, polygon) || pointInPolygon(to, polygon)) return true;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (segmentsIntersect(from, to, a, b)) return true;
  }
  return false;
}

export function footprintOf(dimensions, id) {
  const footprints = dimensions && dimensions.footprints;
  if (!footprints || !Array.isArray(footprints[id]) || footprints[id].length < 3) return null;
  return footprints[id];
}

export function boxToPolygon(box) {
  return [
    { x: box.minX, z: box.minZ },
    { x: box.maxX, z: box.minZ },
    { x: box.maxX, z: box.maxZ },
    { x: box.minX, z: box.maxZ },
  ];
}
