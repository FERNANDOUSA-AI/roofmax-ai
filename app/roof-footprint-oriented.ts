// Oriented roof footprint for ROTATED houses (Fernando's field test, Nov 14, 2026).
//
// The axis-aligned segment-box union (roof-footprint-union.ts) wraps
// north-aligned houses well, but on a house rotated ~40–45° on its lot it
// balloons: Solar's per-segment bounding boxes are axis-aligned lat/lng
// boxes, and for a diagonal segment the box is far larger than the segment
// itself, so the union inherits the error (Fernando, 4715 Haysboro Way:
// "not even close"). This module reconstructs each segment's TRUE oriented
// rectangle from the products Solar does report — bounding box, center,
// azimuth, pitch, ground area — unions those rectangles in the property's
// own dominant frame, and returns the outline.
//
// The reconstruction is deliberately conservative (independent spec review,
// Nov 14, 2026 — amendments A1–A8). A segment is reconstructed ONLY when the
// solved rectangle reproduces the reported box to 0.25 m on every side AND
// its ground area agrees with Solar's stats ground area within 15%.
// Anything else keeps its axis-aligned box. A property-level sanity gate
// (A2) then compares the finished wrap against Solar's own summed ground
// areas: if the wrap is larger than the axis-aligned union, or lands
// outside ±12% of the summed ground area, the reconstruction is discarded
// for that property and the caller falls back to the axis-aligned union.
// The gates mean this path activates mainly on rectangular-segment (gable)
// roofs; on trapezoid-heavy hip roofs most segments fail the area check by
// design — a trapezoid is not a rectangle, and pretending otherwise is how
// the overlay ends up wrong. See the build report for the measured counts.
//
// Azimuth semantics (A1): Solar's azimuthDegrees is the direction the plane
// faces (down-slope). A segment's orientation is azimuth mod 180°, its eave
// direction is azimuth ± 90°, and its ground-projected slope-side length is
// its slope length × cos(pitchDegrees). Below, p is the ground-projected
// slope side (along the azimuth direction) and q the eave side; the area
// cross-check |p·q − groundArea| is the reviewer's |w·l·cos(pitch) − ground|
// with w = p / cos(pitch) the slope length.
//
// Scope limits (A8): townhouse/attached-row buildings where Solar returns
// segments spanning multiple units are wrapped as Solar returns them —
// unit-splitting is out of scope. Segments under 10 sq ft keep their
// axis-aligned boxes (reconstruction noise exceeds their size).

import type { GeoPoint } from "./roof-line-derivation";

export type OrientedSegmentInput = {
  boundingBox?: { sw: GeoPoint; ne: GeoPoint } | null;
  center?: GeoPoint | null;
  azimuthDegrees?: number | null;
  pitchDegrees?: number | null;
  areaMeters2?: number | null;
  groundAreaMeters2?: number | null;
  areaSqFt?: number | null;
};

export type LatLng = { lat: number; lng: number };
export type LatLngRing = LatLng[];
export type FootprintComponent = { outer: LatLngRing; holes: LatLngRing[] };
export type FootprintOutline = { components: FootprintComponent[]; source: 'oriented' | 'box-union' | 'building-bounds' };

export type OrientedDiagnostics = {
  segments: number;
  reconstructed: number;
  fellBack: number;
  methods: Record<string, number>;
  failures: Record<string, number>;
  sumGroundSqFt: number;
  aabbUnionSqFt: number;
  outlineSqFt: number;
  keptTotalSqFt: number;
  componentsSqFt: number[];
  discarded: string | null;
  /** The simplified outline the oriented stage computed, before the A2 gate
   *  decided whether it may ship (null when no outline was computed). */
  computedOutline: GeoPoint[] | null;
};

const METERS_PER_DEGREE = 111320;
const SQFT_PER_M2 = 10.7639104167;
const REBOX_TOLERANCE_METERS = 0.25; // A1: reconstructed box vs reported box, per side
const AREA_TOLERANCE = 0.15; // A1: |p·q − ground area| ≤ 15% of ground area
const ILL_CONDITIONED_DET = 0.35; // A1: |det| = |cos(2θ)| below this is the ill-conditioned band
const MIN_SEGMENT_SQFT = 10; // A8: smaller segments keep their boxes
const MIN_COMPONENT_SQFT = 25; // A3: smaller union components are dropped (and not counted)
const SNAP_RECONSTRUCTED_METERS = 0.15; // A3: re-tuned snap for oriented rectangles
const SNAP_BOX_METERS = 0.3; // legacy snap for axis-aligned fallback boxes
const FRAME_SNAP_DEGREES = 7; // segments this close to the dominant frame snap onto it
const SIMPLIFY_TOLERANCE_METERS = 0.15;
const EARTH_RADIUS_METERS = 6371008.8;

type XY = { x: number; y: number };
type LngLat = [number, number];

function polygonArea(points: XY[]): number {
  let total = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index], b = points[(index + 1) % points.length];
    total += a.x * b.y - b.x * a.y;
  }
  return Math.abs(total) / 2;
}

function sphericalRingAreaSqMeters(ring: LngLat[]): number {
  if (!Array.isArray(ring) || ring.length < 4) return 0;
  const toRadians = Math.PI / 180;
  let total = 0;
  for (let index = 0; index < ring.length - 1; index++) {
    const a = ring[index];
    const b = ring[index + 1];
    const lat1 = a[1] * toRadians;
    const lat2 = b[1] * toRadians;
    let deltaLng = (b[0] - a[0]) * toRadians;
    if (deltaLng > Math.PI) deltaLng -= 2 * Math.PI;
    else if (deltaLng < -Math.PI) deltaLng += 2 * Math.PI;
    total += deltaLng * (Math.sin(lat1) + Math.sin(lat2));
  }
  return Math.abs(total) * EARTH_RADIUS_METERS * EARTH_RADIUS_METERS / 2;
}

function groundAreaM2(segment: OrientedSegmentInput): number | null {
  if (Number.isFinite(Number(segment.groundAreaMeters2)) && Number(segment.groundAreaMeters2) > 0) return Number(segment.groundAreaMeters2);
  const pitchCos = Math.cos((Number(segment.pitchDegrees) || 0) * Math.PI / 180);
  if (Number.isFinite(Number(segment.areaMeters2)) && Number(segment.areaMeters2) > 0) return Number(segment.areaMeters2) * pitchCos;
  if (Number.isFinite(Number(segment.areaSqFt)) && Number(segment.areaSqFt) > 0) return Number(segment.areaSqFt) / SQFT_PER_M2 * pitchCos;
  return null;
}

type SolvedRect = {
  cx: number; cy: number; // center, world meters relative to the anchor
  ux: number; uy: number; // slope-side direction (azimuth unit vector)
  vx: number; vy: number; // eave-side direction
  p: number; // ground-projected slope side (m) — slope length × cos(pitch)
  q: number; // eave side (m)
  method: "linear" | "area" | "area-swap" | "aabb";
};

function solveSegment(segment: OrientedSegmentInput, lat0: number, lng0: number, metersPerLng: number, failures: Record<string, number>): SolvedRect | null {
  const box = segment?.boundingBox;
  if (!box) { failures["no-box"] = (failures["no-box"] || 0) + 1; return null; }
  const values = [box.sw?.latitude, box.sw?.longitude, box.ne?.latitude, box.ne?.longitude];
  if (!values.every(value => Number.isFinite(Number(value))) || Number(box.ne.latitude) <= Number(box.sw.latitude) || Number(box.ne.longitude) <= Number(box.sw.longitude)) {
    failures["no-box"] = (failures["no-box"] || 0) + 1; return null;
  }
  const width = (Number(box.ne.longitude) - Number(box.sw.longitude)) * metersPerLng;
  const height = (Number(box.ne.latitude) - Number(box.sw.latitude)) * METERS_PER_DEGREE;
  const boxX = ((Number(box.sw.longitude) + Number(box.ne.longitude)) / 2 - lng0) * metersPerLng;
  const boxY = ((Number(box.sw.latitude) + Number(box.ne.latitude)) / 2 - lat0) * METERS_PER_DEGREE;
  const aabb: SolvedRect = { cx: boxX, cy: boxY, ux: 1, uy: 0, vx: 0, vy: 1, p: width, q: height, method: "aabb" };
  const ground = groundAreaM2(segment);
  const sqft = ground !== null ? ground * SQFT_PER_M2 : (Number(segment.areaSqFt) || 0);
  if (sqft > 0 && sqft < MIN_SEGMENT_SQFT) { failures["small"] = (failures["small"] || 0) + 1; return aabb; }
  const azimuth = Number(segment.azimuthDegrees);
  if (!Number.isFinite(azimuth)) { failures["no-azimuth"] = (failures["no-azimuth"] || 0) + 1; return aabb; }
  // Anchor at the segment's REPORTED center (A1), not the box center.
  let cx = boxX, cy = boxY;
  if (segment.center && Number.isFinite(Number(segment.center.longitude)) && Number.isFinite(Number(segment.center.latitude))) {
    cx = (Number(segment.center.longitude) - lng0) * metersPerLng;
    cy = (Number(segment.center.latitude) - lat0) * METERS_PER_DEGREE;
  }
  const phi = azimuth * Math.PI / 180;
  const ux = Math.sin(phi), uy = Math.cos(phi); // azimuth unit vector (east, north)
  const vx = Math.cos(phi), vy = -Math.sin(phi); // eave unit vector (azimuth + 90°)
  const s = Math.abs(Math.sin(phi)), c = Math.abs(Math.cos(phi));
  const det = s * s - c * c; // = −cos(2φ); |det| is the conditioning measure
  const west = boxX - width / 2, east = boxX + width / 2, south = boxY - height / 2, north = boxY + height / 2;
  const reboxOk = (p: number, q: number) => {
    const wp = p * s + q * c, hp = p * c + q * s;
    return Math.abs(cx - wp / 2 - west) <= REBOX_TOLERANCE_METERS && Math.abs(cx + wp / 2 - east) <= REBOX_TOLERANCE_METERS
      && Math.abs(cy - hp / 2 - south) <= REBOX_TOLERANCE_METERS && Math.abs(cy + hp / 2 - north) <= REBOX_TOLERANCE_METERS;
  };
  const areaOk = (p: number, q: number) => {
    if (ground === null) return Math.abs(det) >= ILL_CONDITIONED_DET; // no area data: only well-conditioned solves pass on re-box alone
    return Math.abs(p * q - ground) <= AREA_TOLERANCE * ground;
  };
  const sane = (p: number, q: number) => p >= 0.3 && p <= 100 && q >= 0.3 && q <= 100;
  const candidates: Array<{ p: number; q: number; method: SolvedRect["method"] }> = [];
  if (Math.abs(det) > 1e-9) {
    candidates.push({ p: (s * width - c * height) / det, q: (s * height - c * width) / det, method: "linear" });
  }
  if (ground !== null) {
    const sum = (width + height) / (s + c); // exact for p + q at any angle
    const discriminant = sum * sum - 4 * ground;
    if (discriminant >= 0) {
      const root = Math.sqrt(discriminant);
      candidates.push({ p: (sum - root) / 2, q: (sum + root) / 2, method: "area" }); // eave-long first
      candidates.push({ p: (sum + root) / 2, q: (sum - root) / 2, method: "area-swap" });
    }
  }
  if (Math.abs(det) < ILL_CONDITIONED_DET) {
    candidates.sort((a, b) => (a.method.startsWith("area") ? 0 : 1) - (b.method.startsWith("area") ? 0 : 1));
  }
  let failRebox = false, failArea = false, anySane = false;
  for (const candidate of candidates) {
    if (!sane(candidate.p, candidate.q)) continue;
    anySane = true;
    const rb = reboxOk(candidate.p, candidate.q), ar = areaOk(candidate.p, candidate.q);
    if (rb && ar) return { cx, cy, ux, uy, vx, vy, p: candidate.p, q: candidate.q, method: candidate.method };
    if (!rb) failRebox = true;
    if (!ar) failArea = true;
  }
  const failureClass = !anySane ? "no-sane-candidate" : failRebox && failArea ? "rebox+area" : failRebox ? "rebox" : "area";
  failures[failureClass] = (failures[failureClass] || 0) + 1;
  return aabb;
}

function rectCorners(rect: SolvedRect, expand: number): XY[] {
  const p = rect.p + 2 * expand, q = rect.q + 2 * expand;
  const corners: XY[] = [];
  for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const) {
    corners.push({
      x: rect.cx + a * p / 2 * rect.ux + b * q / 2 * rect.vx,
      y: rect.cy + a * p / 2 * rect.uy + b * q / 2 * rect.vy,
    });
  }
  return corners;
}

/**
 * Union of convex polygons on a coordinate-compression grid (cell centers
 * decide coverage, so polygons whose edges are not grid lines — off-frame
 * segments — rasterize by their true corners instead of being re-boxed).
 * Returns every boundary loop (meter coords), largest positive area first.
 * The walk is the same directed-edge wall follower as roof-footprint-union.
 */
function tracePolygonUnion(polygons: XY[][]): XY[][] {
  if (!polygons.length) return [];
  const xs = [...new Set(polygons.flatMap(polygon => polygon.map(point => point.x)))].sort((a, b) => a - b);
  const ys = [...new Set(polygons.flatMap(polygon => polygon.map(point => point.y)))].sort((a, b) => a - b);
  if (xs.length < 2 || ys.length < 2) return [];
  const inside = (px: number, py: number, polygon: XY[]) => {
    let positive = true, negative = true;
    for (let index = 0; index < polygon.length; index++) {
      const a = polygon[index], b = polygon[(index + 1) % polygon.length];
      const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
      if (cross < -1e-9) positive = false;
      if (cross > 1e-9) negative = false;
    }
    return positive || negative;
  };
  const covered = new Set<string>();
  const cellKey = (i: number, j: number) => `${i},${j}`;
  for (const polygon of polygons) {
    const minX = Math.min(...polygon.map(point => point.x)), maxX = Math.max(...polygon.map(point => point.x));
    const minY = Math.min(...polygon.map(point => point.y)), maxY = Math.max(...polygon.map(point => point.y));
    let i0 = xs.findIndex(value => value >= minX) - 1; if (i0 < 0) i0 = 0;
    let j0 = ys.findIndex(value => value >= minY) - 1; if (j0 < 0) j0 = 0;
    for (let i = i0; i < xs.length - 1 && xs[i] < maxX; i++) {
      for (let j = j0; j < ys.length - 1 && ys[j] < maxY; j++) {
        if (covered.has(cellKey(i, j))) continue;
        if (inside((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, polygon)) covered.add(cellKey(i, j));
      }
    }
  }
  if (!covered.size) return [];
  type Vertex = { i: number; j: number };
  type Edge = { from: Vertex; to: Vertex };
  const edges: Edge[] = [];
  const outgoing = new Map<string, number[]>();
  const vertexKey = (vertex: Vertex) => `${vertex.i},${vertex.j}`;
  const addEdge = (from: Vertex, to: Vertex) => {
    const key = vertexKey(from), list = outgoing.get(key) || [];
    list.push(edges.length); outgoing.set(key, list); edges.push({ from, to });
  };
  for (const key of covered) {
    const [i, j] = key.split(",").map(Number);
    if (!covered.has(cellKey(i, j - 1))) addEdge({ i, j }, { i: i + 1, j });
    if (!covered.has(cellKey(i, j + 1))) addEdge({ i: i + 1, j: j + 1 }, { i, j: j + 1 });
    if (!covered.has(cellKey(i - 1, j))) addEdge({ i, j: j + 1 }, { i, j });
    if (!covered.has(cellKey(i + 1, j))) addEdge({ i: i + 1, j }, { i: i + 1, j: j + 1 });
  }
  const direction = (edge: Edge) => ({ x: Math.sign(edge.to.i - edge.from.i), y: Math.sign(edge.to.j - edge.from.j) });
  const unused = new Set(edges.map((_, index) => index));
  const loops: XY[][] = [];
  while (unused.size) {
    const startIndex = unused.values().next().value as number;
    const start = edges[startIndex].from, startKey = vertexKey(start);
    const loop: Vertex[] = [start];
    let index = startIndex, guard = edges.length + 1;
    while (guard-- > 0) {
      unused.delete(index);
      const edge = edges[index];
      loop.push(edge.to);
      if (vertexKey(edge.to) === startKey) break;
      const d = direction(edge);
      const preference = [{ x: -d.y, y: d.x }, d, { x: d.y, y: -d.x }, { x: -d.x, y: -d.y }];
      let next = -1, nextRank = Infinity;
      for (const candidate of outgoing.get(vertexKey(edge.to)) || []) {
        if (!unused.has(candidate)) continue;
        const cd = direction(edges[candidate]), rank = preference.findIndex(p => p.x === cd.x && p.y === cd.y);
        if (rank >= 0 && rank < nextRank) { nextRank = rank; next = candidate; }
      }
      if (next < 0) break;
      index = next;
    }
    if (loop.length > 1 && vertexKey(loop[loop.length - 1]) === startKey) {
      loops.push(loop.slice(0, -1).map(vertex => ({ x: xs[vertex.i], y: ys[vertex.j] })));
    }
  }
  return loops
    .map(loop => ({ loop, area: polygonArea(loop) }))
    .filter(entry => entry.area > 0)
    .sort((a, b) => b.area - a.area)
    .map(entry => entry.loop);
}

/** Douglas–Peucker simplification of a closed polygon (meter coords). */
function simplifyClosed(points: XY[], tolerance: number): XY[] {
  if (points.length < 5) return points;
  const distance = (point: XY, a: XY, b: XY) => {
    const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
    if (!length2) return Math.hypot(point.x - a.x, point.y - a.y);
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
  };
  const open = (pts: XY[]): XY[] => {
    if (pts.length <= 2) return pts;
    let far = 0, farIndex = 0;
    for (let index = 1; index < pts.length - 1; index++) {
      const value = distance(pts[index], pts[0], pts[pts.length - 1]);
      if (value > far) { far = value; farIndex = index; }
    }
    if (far <= tolerance) return [pts[0], pts[pts.length - 1]];
    return [...open(pts.slice(0, farIndex + 1)).slice(0, -1), ...open(pts.slice(farIndex))];
  };
  const reference = polygonArea(points);
  for (const tol of [tolerance, tolerance * 0.7, tolerance * 0.4]) {
    let split = 1, bestDistance = -1;
    for (let index = 1; index < points.length; index++) {
      const value = Math.hypot(points[index].x - points[0].x, points[index].y - points[0].y);
      if (value > bestDistance) { bestDistance = value; split = index; }
    }
    const candidate = [...open(points.slice(0, split + 1)).slice(0, -1), ...open([...points.slice(split), points[0]]).slice(0, -1)];
    if (candidate.length >= 4 && Math.abs(polygonArea(candidate) - reference) / reference <= 0.02) return candidate;
  }
  return points;
}

// ---------------------------------------------------------------------------
// Classification pass (Step 1)
// ---------------------------------------------------------------------------

function validateRing(ring: LatLngRing): LatLngRing | null {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  const cleaned: LatLng[] = [];
  for (const p of ring) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
    if (p.lat < -90 || p.lat > 90 || p.lng < -180 || p.lng > 180) return null;
    if (cleaned.length > 0) {
      const last = cleaned[cleaned.length - 1];
      if (Math.abs(last.lat - p.lat) < 1e-9 && Math.abs(last.lng - p.lng) < 1e-9) continue;
    }
    cleaned.push({ lat: p.lat, lng: p.lng });
  }
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.abs(first.lat - last.lat) < 1e-9 && Math.abs(first.lng - last.lng) < 1e-9) {
      cleaned.pop();
    }
  }
  if (cleaned.length < 3) return null;
  const distinct = new Set(cleaned.map(p => `${p.lat},${p.lng}`));
  if (distinct.size < 3) return null;
  return cleaned;
}

function toClosedLngLatRing(ring: LatLngRing): LngLat[] | null {
  if (!Array.isArray(ring)) return null;
  const cleaned: LngLat[] = [];
  for (const p of ring) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
    const point: LngLat = [p.lng, p.lat];
    if (cleaned.length > 0) {
      const last = cleaned[cleaned.length - 1];
      if (Math.abs(last[0] - point[0]) < 1e-9 && Math.abs(last[1] - point[1]) < 1e-9) continue;
    }
    cleaned.push(point);
  }
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9) {
      cleaned.pop();
    }
  }
  if (cleaned.length < 3) return null;
  const distinct = new Set(cleaned.map(([lng, lat]) => `${lng},${lat}`));
  if (distinct.size < 3) return null;
  return [...cleaned, [cleaned[0][0], cleaned[0][1]]];
}

function projectRing(ring: LatLngRing, lat0: number, lng0: number, metersPerLng: number): XY[] {
  return ring.map(p => ({
    x: (p.lng - lng0) * metersPerLng,
    y: (p.lat - lat0) * METERS_PER_DEGREE,
  }));
}

function pointInPolygon(p: XY, poly: XY[]): -1 | 0 | 1 {
  const eps = 1e-9;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(cross) < eps) {
      const minX = Math.min(a.x, b.x) - eps;
      const maxX = Math.max(a.x, b.x) + eps;
      const minY = Math.min(a.y, b.y) - eps;
      const maxY = Math.max(a.y, b.y) + eps;
      if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) {
        return 0;
      }
    }
    const intersect = ((a.y > p.y) !== (b.y > p.y)) &&
      (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x);
    if (intersect) inside = !inside;
  }
  return inside ? 1 : -1;
}

function segmentsProperlyIntersect(a1: XY, a2: XY, b1: XY, b2: XY): boolean {
  const orient = (a: XY, b: XY, c: XY) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const o1 = orient(a1, a2, b1);
  const o2 = orient(a1, a2, b2);
  const o3 = orient(b1, b2, a1);
  const o4 = orient(b1, b2, a2);
  const eps = 1e-9;
  return (o1 * o2 < -eps) && (o3 * o4 < -eps);
}

function encloses(A: XY[], B: XY[]): 'encloses' | 'siblings' | 'invalid' {
  let insideCount = 0;
  let outsideCount = 0;
  let boundaryVertices = 0;
  let boundaryMidpoints = 0;

  for (const p of B) {
    const res = pointInPolygon(p, A);
    if (res === 1) insideCount++;
    else if (res === -1) outsideCount++;
    else boundaryVertices++;
  }

  for (let i = 0; i < B.length; i++) {
    const a = B[i];
    const b = B[(i + 1) % B.length];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const res = pointInPolygon(mid, A);
    if (res === 1) insideCount++;
    else if (res === -1) outsideCount++;
    else boundaryMidpoints++;
  }

  if (outsideCount > 0) return 'siblings';
  if (boundaryVertices === 0 && boundaryMidpoints === 0) return 'encloses';
  if (boundaryVertices === 1 && boundaryMidpoints === 0) return 'encloses';
  return 'invalid';
}

export function classifyLoopsToComponents(loops: LatLngRing[]): { components: FootprintComponent[]; netAreaSqFt: number } | null {
  if (!Array.isArray(loops) || loops.length === 0) {
    return { components: [], netAreaSqFt: 0 };
  }

  const validRings: LatLngRing[] = [];
  const validClosedRings: LngLat[][] = [];
  for (const ring of loops) {
    const cleaned = validateRing(ring);
    if (!cleaned) return null;
    const closed = toClosedLngLatRing(cleaned);
    if (!closed) return null;
    validRings.push(cleaned);
    validClosedRings.push(closed);
  }

  let sumLat = 0, sumLng = 0, count = 0;
  for (const ring of validRings) {
    for (const p of ring) {
      sumLat += p.lat;
      sumLng += p.lng;
      count++;
    }
  }
  const lat0 = sumLat / count;
  const lng0 = sumLng / count;
  const metersPerLng = METERS_PER_DEGREE * Math.cos(lat0 * Math.PI / 180);

  const items = validRings.map((ring, index) => {
    const xy = projectRing(ring, lat0, lng0, metersPerLng);
    const areaSqM = sphericalRingAreaSqMeters(validClosedRings[index]);
    return { ring, xy, areaSqM, originalIndex: index };
  });

  items.sort((a, b) => b.areaSqM - a.areaSqM);

  const n = items.length;

  for (let i = 0; i < n; i++) {
    const A = items[i].xy;
    for (let j = i + 1; j < n; j++) {
      const B = items[j].xy;
      for (let ai = 0; ai < A.length; ai++) {
        const a1 = A[ai];
        const a2 = A[(ai + 1) % A.length];
        for (let bi = 0; bi < B.length; bi++) {
          const b1 = B[bi];
          const b2 = B[(bi + 1) % B.length];
          if (segmentsProperlyIntersect(a1, a2, b1, b2)) {
            return null;
          }
        }
      }
    }
  }

  const depth: number[] = new Array(n).fill(0);
  const parent: (number | null)[] = new Array(n).fill(null);

  for (let j = 1; j < n; j++) {
    const enclosing: number[] = [];
    for (let i = 0; i < j; i++) {
      const res = encloses(items[i].xy, items[j].xy);
      if (res === 'invalid') return null;
      if (res === 'encloses') {
        enclosing.push(i);
      }
    }
    depth[j] = enclosing.length;
    if (enclosing.length > 0) {
      parent[j] = enclosing[enclosing.length - 1];
    }
  }

  const components: FootprintComponent[] = [];
  const componentIndex: number[] = new Array(n).fill(-1);

  for (let j = 0; j < n; j++) {
    if (depth[j] % 2 === 0) {
      const comp: FootprintComponent = { outer: items[j].ring, holes: [] };
      componentIndex[j] = components.length;
      components.push(comp);
    }
  }

  for (let j = 0; j < n; j++) {
    if (depth[j] % 2 === 1) {
      const p = parent[j];
      if (p === null) return null;
      const compIdx = componentIndex[p];
      if (compIdx < 0) return null;
      components[compIdx].holes.push(items[j].ring);
    }
  }

  let netAreaSqM = 0;
  for (let j = 0; j < n; j++) {
    if (depth[j] % 2 === 0) {
      netAreaSqM += items[j].areaSqM;
    } else {
      netAreaSqM -= items[j].areaSqM;
    }
  }
  const netAreaSqFt = netAreaSqM * SQFT_PER_M2;

  return { components, netAreaSqFt };
}

/**
 * The oriented footprint for one property's segment stats, or null when the
 * reconstruction does not survive the A1/A2 gates (the caller then uses the
 * axis-aligned union). Diagnostics always describe what happened and why.
 */
export function analyzeOrientedFootprint(segments: OrientedSegmentInput[] | undefined | null): { footprint: FootprintOutline | null; diagnostics: OrientedDiagnostics } {
  const diagnostics: OrientedDiagnostics = {
    segments: 0, reconstructed: 0, fellBack: 0, methods: {}, failures: {},
    sumGroundSqFt: 0, aabbUnionSqFt: 0, outlineSqFt: 0, keptTotalSqFt: 0, componentsSqFt: [], discarded: null,
    computedOutline: null,
  };
  const list = Array.isArray(segments) ? segments.filter(segment => segment?.boundingBox) : [];
  diagnostics.segments = list.length;
  if (!list.length) { diagnostics.discarded = "no segment boxes"; return { footprint: null, diagnostics }; }
  const lat0 = list.reduce((sum, segment) => sum + (Number(segment.boundingBox!.sw.latitude) + Number(segment.boundingBox!.ne.latitude)) / 2, 0) / list.length;
  const lng0 = list.reduce((sum, segment) => sum + (Number(segment.boundingBox!.sw.longitude) + Number(segment.boundingBox!.ne.longitude)) / 2, 0) / list.length;
  const metersPerLng = METERS_PER_DEGREE * Math.cos(lat0 * Math.PI / 180);

  const solved: Array<{ segment: OrientedSegmentInput; rect: SolvedRect }> = [];
  for (const segment of list) {
    const rect = solveSegment(segment, lat0, lng0, metersPerLng, diagnostics.failures);
    if (rect) {
      solved.push({ segment, rect });
      diagnostics.methods[rect.method] = (diagnostics.methods[rect.method] || 0) + 1;
    }
  }
  diagnostics.reconstructed = solved.filter(entry => entry.rect.method !== "aabb").length;
  diagnostics.fellBack = solved.length - diagnostics.reconstructed;

  const sumGroundM2 = list.reduce((sum, segment) => sum + (groundAreaM2(segment) || 0), 0);
  diagnostics.sumGroundSqFt = sumGroundM2 * SQFT_PER_M2;
  const boxPolygons = list.map(segment => {
    const box = segment.boundingBox!;
    const x0 = (Number(box.sw.longitude) - lng0) * metersPerLng - SNAP_BOX_METERS;
    const x1 = (Number(box.ne.longitude) - lng0) * metersPerLng + SNAP_BOX_METERS;
    const y0 = (Number(box.sw.latitude) - lat0) * METERS_PER_DEGREE - SNAP_BOX_METERS;
    const y1 = (Number(box.ne.latitude) - lat0) * METERS_PER_DEGREE + SNAP_BOX_METERS;
    return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  });
  const aabbComponents = tracePolygonUnion(boxPolygons);
  const aabbAreaM2 = aabbComponents.length ? polygonArea(aabbComponents[0]) : 0;
  diagnostics.aabbUnionSqFt = aabbAreaM2 * SQFT_PER_M2;

  if (!solved.length || diagnostics.reconstructed === 0) {
    diagnostics.discarded = "no segment reconstructed";
    return { footprint: null, diagnostics };
  }

  let sumX = 0, sumY = 0, bestWeight = -1, bestAzimuth = 0;
  for (const { segment } of solved) {
    const azimuth = Number(segment.azimuthDegrees);
    if (!Number.isFinite(azimuth)) continue;
    const weight = groundAreaM2(segment) || Number(segment.areaSqFt) || 1;
    const b = azimuth * Math.PI / 180;
    sumX += weight * Math.cos(4 * b); sumY += weight * Math.sin(4 * b);
    if (weight > bestWeight) { bestWeight = weight; bestAzimuth = azimuth; }
  }
  const framePhi = Math.hypot(sumX, sumY) < 1e-9 ? bestAzimuth * Math.PI / 180 : 0.25 * Math.atan2(sumY, sumX);
  const axisX = Math.sin(framePhi), axisY = Math.cos(framePhi);
  const frameAngle = Math.atan2(axisY, axisX);
  const toFrame = (point: XY): XY => ({ x: point.x * axisX + point.y * axisY, y: -point.x * axisY + point.y * axisX });
  const toWorld = (point: XY): XY => ({ x: axisX * point.x - axisY * point.y, y: axisY * point.x + axisX * point.y });

  const framePolygons: XY[][] = [];
  for (const { rect } of solved) {
    let oriented = rect;
    const angle = Math.atan2(rect.uy, rect.ux);
    const d = ((angle - frameAngle) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2);
    const devSigned = d <= Math.PI / 4 ? d : d - Math.PI / 2;
    const deviation = Math.min(d, Math.PI / 2 - d);
    if (deviation * 180 / Math.PI <= FRAME_SNAP_DEGREES) {
      const cos = Math.cos(-devSigned), sin = Math.sin(-devSigned);
      oriented = {
        ...rect,
        ux: rect.ux * cos - rect.uy * sin, uy: rect.ux * sin + rect.uy * cos,
        vx: rect.vx * cos - rect.vy * sin, vy: rect.vx * sin + rect.vy * cos,
      };
    }
    const expand = rect.method === "aabb" ? SNAP_BOX_METERS : SNAP_RECONSTRUCTED_METERS;
    framePolygons.push(rectCorners(oriented, expand).map(toFrame));
  }

  const components = tracePolygonUnion(framePolygons)
    .map(loop => loop.map(toWorld))
    .map(loop => ({ polygon: loop, areaM2: polygonArea(loop) }))
    .sort((a, b) => b.areaM2 - a.areaM2);
  diagnostics.componentsSqFt = components.map(component => component.areaM2 * SQFT_PER_M2);
  const kept = components.filter(component => component.areaM2 * SQFT_PER_M2 >= MIN_COMPONENT_SQFT);
  if (!kept.length) { diagnostics.discarded = "no component at least 25 sq ft"; return { footprint: null, diagnostics }; }
  const keptTotalM2 = kept.reduce((sum, component) => sum + component.areaM2, 0);
  diagnostics.keptTotalSqFt = keptTotalM2 * SQFT_PER_M2;
  const outline = simplifyClosed(kept[0].polygon, SIMPLIFY_TOLERANCE_METERS);
  diagnostics.outlineSqFt = polygonArea(outline) * SQFT_PER_M2;
  diagnostics.computedOutline = outline.map(point => ({
    latitude: lat0 + point.y / METERS_PER_DEGREE,
    longitude: lng0 + point.x / metersPerLng,
  }));

  if (keptTotalM2 > aabbAreaM2 + 1e-9) {
    diagnostics.discarded = "A2: wrap larger than the axis-aligned union";
    return { footprint: null, diagnostics };
  }
  if (sumGroundM2 > 0 && Math.abs(keptTotalM2 - sumGroundM2) > 0.12 * sumGroundM2) {
    diagnostics.discarded = "A2: wrap outside ±12% of the summed Solar ground area";
    return { footprint: null, diagnostics };
  }

  const loops: LatLngRing[] = kept.map(component => component.polygon.map(point => ({
    lat: lat0 + point.y / METERS_PER_DEGREE,
    lng: lng0 + point.x / metersPerLng,
  })));
  const classified = classifyLoopsToComponents(loops);
  if (!classified) {
    diagnostics.discarded = "invalid topology in classification";
    return { footprint: null, diagnostics };
  }
  const footprint: FootprintOutline = {
    components: classified.components,
    source: 'oriented',
  };
  return { footprint, diagnostics };
}

/** Convenience wrapper: just the footprint (null = use the axis-aligned union). */
export function orientedFootprintFromStats(segments: OrientedSegmentInput[] | undefined | null): FootprintOutline | null {
  return analyzeOrientedFootprint(segments).footprint;
}
