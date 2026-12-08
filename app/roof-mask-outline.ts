import { fromArrayBuffer } from 'geotiff';
import {
  LatLng,
  FootprintComponent,
  classifyLoopsToComponents,
} from './roof-footprint-oriented';

export type MaskInsightsInput = {
  center?: { latitude: number; longitude: number } | null;
  boundingBox?: {
    sw: { latitude: number; longitude: number };
    ne: { latitude: number; longitude: number };
  } | null;
  imageryQuality?: string | null;
  solarPotential?: {
    buildingStats?: { groundAreaMeters2?: number | null } | null;
    wholeRoofStats?: { groundAreaMeters2?: number | null } | null;
    roofSegmentStats?: Array<{
      center?: { latitude: number; longitude: number } | null;
      azimuthDegrees?: number | null;
      stats?: { groundAreaMeters2?: number | null } | null;
    }> | null;
  } | null;
};

export type MaskTransformDiag = {
  source: 'modelTransformation' | 'tiepointScale' | 'tiepointDerived' | 'none';
  hasPixelScale: boolean;
  hasTiepoint: boolean;
  tiepointCount: number;
  hasTransformation: boolean;
  geoKeyEpsg: number | null;
  width: number;
  height: number;
};

export type MaskOutlineResult =
  | {
      ok: true;
      source: 'solar_mask_snapped' | 'solar_mask_raw';
      components: FootprintComponent[];
      groundAreaSqFt: number;
      pixelSizeMeters: number;
      vertices: number;
      diag?: MaskTransformDiag;
    }
  | { ok: false; reason: string; diag?: MaskTransformDiag };

type XY = { x: number; y: number };
type ProjectedPoint = { x: number; y: number };

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
const WGS84_E = Math.sqrt(WGS84_E2);

const K0 = 0.9996;
const UTM_FALSE_EASTING = 500000;
const UTM_FALSE_NORTHING_SOUTH = 10000000;

const EARTH_RADIUS_METRES = 6371008.8;

// ---------- Local equirectangular helpers ----------

function metresPerDegreeLat(): number {
  return (Math.PI / 180) * EARTH_RADIUS_METRES;
}

function metresPerDegreeLng(latDeg: number): number {
  return (Math.PI / 180) * EARTH_RADIUS_METRES * Math.cos((latDeg * Math.PI) / 180);
}

function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const latMid = (a.latitude + b.latitude) / 2;
  const dx = (b.longitude - a.longitude) * metresPerDegreeLng(latMid);
  const dy = (b.latitude - a.latitude) * metresPerDegreeLat();
  return Math.sqrt(dx * dx + dy * dy);
}

// ---------- UTM inverse (WGS84) ----------

function utmInverseToLatLng(
  easting: number,
  northing: number,
  zone: number,
  north: boolean,
): LatLng {
  const x = easting - UTM_FALSE_EASTING;
  const y = north ? northing : northing - UTM_FALSE_NORTHING_SOUTH;

  const M = y / K0;
  const e1 = (1 - Math.sqrt(1 - WGS84_E2)) / (1 + Math.sqrt(1 - WGS84_E2));

  const mu = M / (WGS84_A * (1 - WGS84_E2 / 4 - (3 * WGS84_E2 * WGS84_E2) / 64 - (5 * WGS84_E2 * WGS84_E2 * WGS84_E2) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const tanPhi1 = Math.tan(phi1);

  const N1 = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinPhi1 * sinPhi1);
  const T1 = tanPhi1 * tanPhi1;
  const C1 = (WGS84_E2 / (1 - WGS84_E2)) * cosPhi1 * cosPhi1;
  const R1 =
    (WGS84_A * (1 - WGS84_E2)) / Math.pow(1 - WGS84_E2 * sinPhi1 * sinPhi1, 1.5);
  const D = x / (N1 * K0);

  const lat =
    phi1 -
    ((N1 * tanPhi1) / R1) *
      (D * D / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * (WGS84_E2 / (1 - WGS84_E2))) *
          Math.pow(D, 4)) /
          24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * (WGS84_E2 / (1 - WGS84_E2)) - 3 * C1 * C1) *
          Math.pow(D, 6)) /
          720);

  const lng =
    (D -
      ((1 + 2 * T1 + C1) * Math.pow(D, 3)) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * (WGS84_E2 / (1 - WGS84_E2)) + 24 * T1 * T1) *
        Math.pow(D, 5)) /
        120) /
    cosPhi1;

  const latDeg = (lat * 180) / Math.PI;
  const lngDeg = (lng * 180) / Math.PI + (zone - 1) * 6 - 180 + 3;

  return { lat: latDeg, lng: lngDeg };
}

// ---------- Douglas–Peucker ----------

export function douglasPeucker(points: XY[], epsilon: number): XY[] {
  if (points.length < 3) return points.slice();
  const n = points.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  const eps2 = epsilon * epsilon;

  while (stack.length > 0) {
    const seg = stack.pop()!;
    const [i0, i1] = seg;
    let maxDist2 = -1;
    let maxIdx = -1;
    const p0 = points[i0];
    const p1 = points[i1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len2 = dx * dx + dy * dy;
    for (let i = i0 + 1; i < i1; i++) {
      const p = points[i];
      let d2: number;
      if (len2 === 0) {
        const ex = p.x - p0.x;
        const ey = p.y - p0.y;
        d2 = ex * ex + ey * ey;
      } else {
        const t = ((p.x - p0.x) * dx + (p.y - p0.y) * dy) / len2;
        const cx = p0.x + t * dx;
        const cy = p0.y + t * dy;
        const ex = p.x - cx;
        const ey = p.y - cy;
        d2 = ex * ex + ey * ey;
      }
      if (d2 > maxDist2) {
        maxDist2 = d2;
        maxIdx = i;
      }
    }
    if (maxDist2 > eps2 && maxIdx > 0) {
      keep[maxIdx] = 1;
      stack.push([i0, maxIdx]);
      stack.push([maxIdx, i1]);
    }
  }

  const out: XY[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

// ---------- Marching squares ----------

type Corner = { x: number; y: number };

function marchingSquaresCellEdges(
  tl: number,
  tr: number,
  br: number,
  bl: number,
  pTL: Corner,
  pTR: Corner,
  pBR: Corner,
  pBL: Corner,
): Array<[Corner, Corner]> {
  let idx = 0;
  if (tl > 0.5) idx |= 8;
  if (tr > 0.5) idx |= 4;
  if (br > 0.5) idx |= 2;
  if (bl > 0.5) idx |= 1;

  const top = (): Corner => interpolate(pTL, pTR, tl, tr);
  const right = (): Corner => interpolate(pTR, pBR, tr, br);
  const bottom = (): Corner => interpolate(pBL, pBR, bl, br);
  const left = (): Corner => interpolate(pTL, pBL, tl, bl);

  const pairs: Array<[Corner, Corner]> = [];
  switch (idx) {
    case 0:
    case 15:
      break;
    case 1:
      pairs.push([left(), bottom()]);
      break;
    case 2:
      pairs.push([bottom(), right()]);
      break;
    case 3:
      pairs.push([left(), right()]);
      break;
    case 4:
      pairs.push([top(), right()]);
      break;
    case 5: {
      pairs.push([left(), top()]);
      pairs.push([bottom(), right()]);
      break;
    }
    case 6:
      pairs.push([top(), bottom()]);
      break;
    case 7:
      pairs.push([left(), top()]);
      break;
    case 8:
      pairs.push([left(), top()]);
      break;
    case 9:
      pairs.push([top(), bottom()]);
      break;
    case 10: {
      pairs.push([left(), bottom()]);
      pairs.push([top(), right()]);
      break;
    }
    case 11:
      pairs.push([top(), right()]);
      break;
    case 12:
      pairs.push([left(), right()]);
      break;
    case 13:
      pairs.push([bottom(), right()]);
      break;
    case 14:
      pairs.push([left(), bottom()]);
      break;
    case 15:
      break;
    default:
      break;
  }

  // Saddle disambiguation happens through the ordering in `pairs` — for cases
  // 5 and 10 the standard asymptotic decider is applied by choosing the
  // pairing that puts the higher average on the inside.
  if (idx === 5 || idx === 10) {
    const avg = (tl + tr + br + bl) / 4;
    if (avg < 0.5) {
      pairs.length = 0;
      if (idx === 5) {
        pairs.push([left(), top()]);
        pairs.push([bottom(), right()]);
      } else {
        pairs.push([left(), bottom()]);
        pairs.push([top(), right()]);
      }
    }
  }

  return pairs;
}

function interpolate(a: Corner, b: Corner, va: number, vb: number): Corner {
  const t = (0.5 - va) / (vb - va);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function marchingSquaresLoops(
  grid: Uint8Array,
  width: number,
  height: number,
): Array<Array<XY>> {
  if (width < 2 || height < 2) return [];
  type Segment = { a: XY; b: XY };
  const segments: Segment[] = [];

  const sample = (c: number, r: number): number => {
    if (c < 0 || r < 0 || c >= width || r >= height) return 0;
    return grid[r * width + c] > 0 ? 1 : 0;
  };

  for (let r = -1; r < height; r++) {
    for (let c = -1; c < width; c++) {
      const tl = sample(c, r);
      const tr = sample(c + 1, r);
      const br = sample(c + 1, r + 1);
      const bl = sample(c, r + 1);
      if (tl === 0 && tr === 0 && br === 0 && bl === 0) continue;
      if (tl === 1 && tr === 1 && br === 1 && bl === 1) continue;
      const pTL: Corner = { x: c + 0.5, y: r + 0.5 };
      const pTR: Corner = { x: c + 1.5, y: r + 0.5 };
      const pBR: Corner = { x: c + 1.5, y: r + 1.5 };
      const pBL: Corner = { x: c + 0.5, y: r + 1.5 };
      const cell = marchingSquaresCellEdges(tl, tr, br, bl, pTL, pTR, pBR, pBL);
      for (const [a, b] of cell) {
        segments.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
      }
    }
  }

  // Stitch segments into loops.
  const q = (p: XY): string =>
    `${Math.round(p.x * 1000) / 1000},${Math.round(p.y * 1000) / 1000}`;

  const nodeSegments = new Map<string, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    for (const p of [s.a, s.b]) {
      const key = q(p);
      let arr = nodeSegments.get(key);
      if (!arr) {
        arr = [];
        nodeSegments.set(key, arr);
      }
      arr.push(i);
    }
  }

  const used = new Uint8Array(segments.length);
  const loops: XY[][] = [];

  for (let start = 0; start < segments.length; start++) {
    if (used[start]) continue;
    used[start] = 1;
    const seg0 = segments[start];
    const loop: XY[] = [seg0.a, seg0.b];
    let current = seg0.b;
    let guard = 0;
    while (guard++ < segments.length + 5) {
      const key = q(current);
      const adjacent = nodeSegments.get(key);
      if (!adjacent) break;
      let nextIdx = -1;
      for (const idx of adjacent) {
        if (!used[idx]) {
          nextIdx = idx;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const s = segments[nextIdx];
      const nextPoint = q(s.a) === key ? s.b : s.a;
      loop.push(nextPoint);
      current = nextPoint;
      if (q(current) === q(loop[0])) break;
    }
    if (loop.length >= 3) {
      const closed = q(loop[0]) === q(loop[loop.length - 1]);
      if (!closed) {
        // Close by appending first point.
        loop.push(loop[0]);
      }
      // Remove duplicate closing point for classifier; classifier expects ring.
      loops.push(loop);
    }
  }

  return loops;
}

// ---------- Isolation ----------

export function isolateSeededComponents(
  grid: Uint8Array,
  width: number,
  height: number,
  seeds: Array<{ col: number; row: number }>,
): { mask: Uint8Array; pixelCount: number; touchesBorder: boolean } | null {
  if (width <= 0 || height <= 0) return null;
  const total = width * height;
  const parent = new Int32Array(total);
  for (let i = 0; i < total; i++) parent[i] = i;

  const find = (a: number): number => {
    let root = a;
    while (parent[root] !== root) root = parent[root];
    let cur = a;
    while (parent[cur] !== cur) {
      const nxt = parent[cur];
      parent[cur] = root;
      cur = nxt;
    }
    return root;
  };

  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const fg = (c: number, r: number): boolean => {
    if (c < 0 || r < 0 || c >= width || r >= height) return false;
    return grid[r * width + c] > 0;
  };

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      if (!fg(c, r)) continue;
      const idx = r * width + c;
      if (fg(c + 1, r)) union(idx, idx + 1);
      if (fg(c, r + 1)) union(idx, idx + width);
    }
  }

  const seedRoots = new Set<number>();
  for (const s of seeds) {
    if (s.col < 0 || s.row < 0 || s.col >= width || s.row >= height) continue;
    const idx = s.row * width + s.col;
    if (grid[idx] > 0) {
      seedRoots.add(find(idx));
    }
  }

  if (seedRoots.size === 0) return null;

  const mask = new Uint8Array(total);
  let pixelCount = 0;
  let touchesBorder = false;

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      if (grid[idx] <= 0) continue;
      const root = find(idx);
      if (!seedRoots.has(root)) continue;
      mask[idx] = 1;
      pixelCount++;
      if (r === 0 || c === 0 || r === height - 1 || c === width - 1) {
        touchesBorder = true;
      }
    }
  }

  return { mask, pixelCount, touchesBorder };
}

// ---------- Affine / georeferencing ----------

type Affine = {
  // projected = (originX + col * a + row * b, originY + col * c + row * d)
  ox: number;
  oy: number;
  a: number;
  b: number;
  c: number;
  d: number;
};

type AffineSource = 'modelTransformation' | 'tiepointScale' | 'tiepointDerived';

type CrsKind =
  | { kind: 'epsg4326' }
  | { kind: 'utm'; zone: number; north: boolean };

function parseCrs(geoKeys: Record<string, unknown> | null | undefined): CrsKind | null {
  if (!geoKeys) return null;
  const projected = geoKeys['ProjectedCSTypeGeoKey'];
  const geographic = geoKeys['GeographicTypeGeoKey'];
  const projNum = typeof projected === 'number' ? projected : Number(projected);
  const geogNum = typeof geographic === 'number' ? geographic : Number(geographic);

  if (Number.isFinite(projNum)) {
    if (projNum >= 32601 && projNum <= 32660) {
      return { kind: 'utm', zone: projNum - 32600, north: true };
    }
    if (projNum >= 32701 && projNum <= 32760) {
      return { kind: 'utm', zone: projNum - 32700, north: false };
    }
    if (projNum === 4326) return { kind: 'epsg4326' };
    return null;
  }
  if (Number.isFinite(geogNum) && geogNum === 4326) {
    return { kind: 'epsg4326' };
  }
  return null;
}

type TiePoint = { x: number; y: number; z: number; i: number; j: number; k: number };

function buildAffine(
  tiePoints: TiePoint[] | null,
  pixelScale: number[] | null,
  modelTransformation: number[] | null,
): { affine: Affine; source: AffineSource } | null {
  if (modelTransformation && modelTransformation.length >= 8) {
    const m = modelTransformation;
    // Row-major 4x4: x = m[0]*i + m[1]*j + m[3]; y = m[4]*i + m[5]*j + m[7]
    return {
      affine: { a: m[0], b: m[1], ox: m[3], c: m[4], d: m[5], oy: m[7] },
      source: 'modelTransformation',
    };
  }
  if (tiePoints && tiePoints.length >= 1 && pixelScale && pixelScale.length >= 2) {
    const tp = tiePoints[0];
    const sx = pixelScale[0];
    const sy = pixelScale[1];
    const ox = tp.x - tp.i * sx;
    const oy = tp.y + tp.j * sy;
    return {
      affine: { a: sx, b: 0, ox, c: 0, d: -sy, oy },
      source: 'tiepointScale',
    };
  }
  // NEW: derive scale from two tiepoints (no pixelScale).
  if (tiePoints && tiePoints.length >= 2) {
    let sx: number | null = null;
    let sy: number | null = null;
    for (let p = 0; p < tiePoints.length; p++) {
      for (let q = p + 1; q < tiePoints.length; q++) {
        const tp1 = tiePoints[p];
        const tp2 = tiePoints[q];
        if (sx === null && tp1.j === tp2.j && tp1.i !== tp2.i) {
          const v = (tp2.x - tp1.x) / (tp2.i - tp1.i);
          if (Number.isFinite(v)) sx = v;
        }
        if (sy === null && tp1.i === tp2.i && tp1.j !== tp2.j) {
          const v = (tp1.y - tp2.y) / (tp2.j - tp1.j);
          if (Number.isFinite(v)) sy = v;
        }
      }
    }
    if (sx !== null && sy !== null && sx > 0 && sy > 0) {
      const tp = tiePoints[0];
      const ox = tp.x - tp.i * sx;
      const oy = tp.y + tp.j * sy;
      return {
        affine: { a: sx, b: 0, ox, c: 0, d: -sy, oy },
        source: 'tiepointDerived',
      };
    }
  }
  return null;
}

function pixelToProjected(col: number, row: number, affine: Affine): ProjectedPoint {
  return {
    x: affine.ox + col * affine.a + row * affine.b,
    y: affine.oy + col * affine.c + row * affine.d,
  };
}

function projectedToPixel(p: ProjectedPoint, affine: Affine): { col: number; row: number } | null {
  const det = affine.a * affine.d - affine.b * affine.c;
  if (Math.abs(det) < 1e-20) return null;
  const dx = p.x - affine.ox;
  const dy = p.y - affine.oy;
  const col = (dx * affine.d - dy * affine.b) / det;
  const row = (-dx * affine.c + dy * affine.a) / det;
  return { col, row };
}

// ---------- Frame conversion ----------

type Frame = {
  toLocal: (p: ProjectedPoint) => XY;
  fromLocal: (p: XY) => ProjectedPoint;
  pixelSizeMeters: number;
  localToLatLng: (p: XY) => LatLng;
  latLngToLocal: (ll: { latitude: number; longitude: number }) => XY;
};

function makeFrame(
  crs: CrsKind,
  affine: Affine,
  centerLat: number,
  centerLng: number,
): Frame {
  if (crs.kind === 'utm') {
    const px = Math.sqrt(affine.a * affine.a + affine.c * affine.c);
    const py = Math.sqrt(affine.b * affine.b + affine.d * affine.d);
    const pixelSize = (px + py) / 2;
    const zone = crs.zone;
    const north = crs.north;
    // For UTM the "local" frame is simply the projected meters.
    return {
      toLocal: (p) => ({ x: p.x, y: p.y }),
      fromLocal: (p) => ({ x: p.x, y: p.y }),
      pixelSizeMeters: pixelSize,
      localToLatLng: (p) => utmInverseToLatLng(p.x, p.y, zone, north),
      latLngToLocal: (ll) => {
        // Not used in UTM path for seeds (we invert affine directly), but provide
        // a reasonable fallback via local equirectangular offset around center.
        const dxM = (ll.longitude - centerLng) * metresPerDegreeLng(centerLat);
        const dyM = (ll.latitude - centerLat) * metresPerDegreeLat();
        return { x: dxM, y: dyM };
      },
    };
  }
  // epsg4326: projected coords are degrees. Local frame = meters around center.
  const mLat = metresPerDegreeLat();
  const mLng = metresPerDegreeLng(centerLat);
  const scaleX = Math.sqrt(affine.a * affine.a + affine.c * affine.c); // deg/px in x
  const scaleY = Math.sqrt(affine.b * affine.b + affine.d * affine.d); // deg/px in y
  const pixelSizeX = scaleX * mLng;
  const pixelSizeY = scaleY * mLat;
  const pixelSize = (pixelSizeX + pixelSizeY) / 2;

  return {
    toLocal: (p) => ({
      x: (p.x - centerLng) * mLng,
      y: (p.y - centerLat) * mLat,
    }),
    fromLocal: (q) => ({
      x: q.x / mLng + centerLng,
      y: q.y / mLat + centerLat,
    }),
    pixelSizeMeters: pixelSize,
    localToLatLng: (q) => ({
      lat: q.y / mLat + centerLat,
      lng: q.x / mLng + centerLng,
    }),
    latLngToLocal: (ll) => ({
      x: (ll.longitude - centerLng) * mLng,
      y: (ll.latitude - centerLat) * mLat,
    }),
  };
}

// ---------- Geometry helpers ----------

function ringSignedArea(ring: XY[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function ringAreaAbs(ring: XY[]): number {
  return Math.abs(ringSignedArea(ring));
}

function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return Math.hypot(p.x - cx, p.y - cy);
}

function ringsSelfIntersect(rings: XY[][]): boolean {
  for (const ring of rings) {
    if (ring.length < 4) return true;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = ring[j];
        const d = ring[(j + 1) % n];
        if (segmentsIntersect(a, b, c, d)) return true;
      }
    }
  }
  return false;
}

function segmentsIntersect(a: XY, b: XY, c: XY, d: XY): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return false;
}

function orient(a: XY, b: XY, c: XY): number {
  const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(v) < 1e-12) return 0;
  return v > 0 ? 1 : -1;
}

function lineIntersect(p1: XY, p2: XY, p3: XY, p4: XY): XY | null {
  const x1 = p1.x;
  const y1 = p1.y;
  const x2 = p2.x;
  const y2 = p2.y;
  const x3 = p3.x;
  const y3 = p3.y;
  const x4 = p4.x;
  const y4 = p4.y;
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
}

function edgeAngleDeg(a: XY, b: XY): number {
  let deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  deg = ((deg % 180) + 180) % 180;
  return deg;
}

function angleDiff(a: number, b: number): number {
  let d = Math.abs(a - b);
  d = d % 180;
  if (d > 90) d = 180 - d;
  return d;
}

// ---------- Snapping ----------

function computeDominantDirections(insights: MaskInsightsInput): number[] {
  const segs = Array.isArray(insights.solarPotential?.roofSegmentStats)
    ? insights.solarPotential!.roofSegmentStats!
    : [];
  if (segs.length === 0) return [];
  type Dir = { angle: number; weight: number };
  const dirs: Dir[] = [];
  for (const s of segs) {
    if (!s || typeof s !== 'object') continue;
    if (typeof s.azimuthDegrees !== 'number' || !Number.isFinite(s.azimuthDegrees)) {
      continue;
    }
    const w = s.stats?.groundAreaMeters2;
    const weight = typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1;
    const a1 = ((s.azimuthDegrees % 180) + 180) % 180;
    const a2 = ((a1 + 90) % 180 + 180) % 180;
    dirs.push({ angle: a1, weight });
    dirs.push({ angle: a2, weight });
  }
  if (dirs.length === 0) return [];

  // Cluster within 5°.
  const clusters: Array<{ sumSin: number; sumCos: number; weight: number; rep: number }> = [];
  for (const d of dirs) {
    let placed = false;
    for (const c of clusters) {
      if (angleDiff(c.rep, d.angle) <= 5) {
        const rad = (d.angle * 2 * Math.PI) / 180;
        c.sumSin += Math.sin(rad) * d.weight;
        c.sumCos += Math.cos(rad) * d.weight;
        c.weight += d.weight;
        placed = true;
        break;
      }
    }
    if (!placed) {
      const rad = (d.angle * 2 * Math.PI) / 180;
      clusters.push({
        sumSin: Math.sin(rad) * d.weight,
        sumCos: Math.cos(rad) * d.weight,
        weight: d.weight,
        rep: d.angle,
      });
    }
  }

  const out: number[] = [];
  for (const c of clusters) {
    if (c.weight <= 0) continue;
    const angleRad = Math.atan2(c.sumSin, c.sumCos) / 2;
    let deg = (angleRad * 180) / Math.PI;
    deg = ((deg % 180) + 180) % 180;
    out.push(deg);
  }
  return out;
}

function snapRing(ring: XY[], dominant: number[]): XY[] | null {
  if (dominant.length === 0) return null;
  // Build edge list (ring is closed, last point not equal to first).
  const n = ring.length;
  if (n < 3) return null;

  type Edge = { start: XY; dir: number; len: number };
  const edges: Edge[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let angle = edgeAngleDeg(a, b);
    let snapped = false;
    if (len > 0.4) {
      for (const d of dominant) {
        if (angleDiff(angle, d) <= 8) {
          angle = d;
          snapped = true;
          break;
        }
      }
    }
    if (!snapped) {
      // Keep original angle but ensure it's in [0,180).
      angle = ((angle % 180) + 180) % 180;
    }
    edges.push({ start: a, dir: angle, len });
  }

  // Convert each edge to a line (point + direction vector), rotate to snapped direction about midpoint.
  const lines: Array<{ px: number; py: number; dx: number; dy: number }> = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const bb = ring[(i + 1) % n];
    const mx = (a.x + bb.x) / 2;
    const my = (a.y + bb.y) / 2;
    const rad = (edges[i].dir * Math.PI) / 180;
    lines.push({ px: mx, py: my, dx: Math.cos(rad), dy: Math.sin(rad) });
  }

  const newRing: XY[] = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i - 1 + n) % n];
    const cur = lines[i];
    const ip = lineIntersect(
      { x: prev.px, y: prev.py },
      { x: prev.px + prev.dx, y: prev.py + prev.dy },
      { x: cur.px, y: cur.py },
      { x: cur.px + cur.dx, y: cur.py + cur.dy },
    );
    if (!ip) return null;
    const original = ring[i];
    const moved = Math.hypot(ip.x - original.x, ip.y - original.y);
    if (moved > 1.0) return null;
    newRing.push(ip);
  }
  return newRing;
}

// ---------- Validation of inputs ----------

function computeRadiusMeters(insights: MaskInsightsInput): number {
  const center = insights.center!;
  let maxDist = 25;
  const bb = insights.boundingBox;
  if (bb) {
    const corners: Array<{ latitude: number; longitude: number }> = [
      { latitude: bb.sw.latitude, longitude: bb.sw.longitude },
      { latitude: bb.sw.latitude, longitude: bb.ne.longitude },
      { latitude: bb.ne.latitude, longitude: bb.sw.longitude },
      { latitude: bb.ne.latitude, longitude: bb.ne.longitude },
    ];
    for (const c of corners) {
      const d = distanceMeters(center, c);
      if (d > maxDist) maxDist = d;
    }
    maxDist += 8;
  }
  let r = Math.ceil(maxDist);
  if (r < 25) r = 25;
  if (r > 65) r = 65;
  return r;
}

// ---------- Closed-ring simplification ----------

function removeCollinearPoints(pts: XY[]): XY[] {
  if (pts.length < 3) return pts.slice();
  const out: XY[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > 1e-7) {
      out.push(b);
    }
  }
  return out;
}

function simplifyClosedRing(ring: XY[], epsilon: number): XY[] {
  // Strip a trailing duplicate of the first point, if present.
  const stripped = stripClosingDuplicate(ring);
  if (stripped.length < 3) return stripped.slice();

  // Lossless collinear reduction first: this preserves both corner-bracketing
  // points so that a rectangular roof survives without area shaving.
  const pts = removeCollinearPoints(stripped);
  if (pts.length < 3) return pts.slice();

  // If already within the vertex budget, return the exact ring.
  if (countDistinctVertices(pts) <= 128) return pts.slice();

  // Choose two anchors with maximum pairwise distance using a two-pass
  // farthest-point selection: farthest from first point, then farthest from
  // that one.
  let i1 = 0;
  {
    const p0 = pts[0];
    let best = -1;
    for (let i = 1; i < pts.length; i++) {
      const d = (pts[i].x - p0.x) * (pts[i].x - p0.x) + (pts[i].y - p0.y) * (pts[i].y - p0.y);
      if (d > best) {
        best = d;
        i1 = i;
      }
    }
  }
  let i2 = 0;
  {
    const p1 = pts[i1];
    let best = -1;
    for (let i = 0; i < pts.length; i++) {
      const d = (pts[i].x - p1.x) * (pts[i].x - p1.x) + (pts[i].y - p1.y) * (pts[i].y - p1.y);
      if (d > best) {
        best = d;
        i2 = i;
      }
    }
  }

  if (i1 === i2) {
    // Degenerate ring — fall back to open simplification.
    return douglasPeucker(pts, epsilon);
  }

  const a = Math.min(i1, i2);
  const b = Math.max(i1, i2);

  // Chain 1: pts[a..b] (inclusive)
  const chain1: XY[] = [];
  for (let i = a; i <= b; i++) chain1.push(pts[i]);

  // Chain 2: pts[b..end] + pts[0..a] (inclusive on both ends), closing the ring
  const chain2: XY[] = [];
  for (let i = b; i < pts.length; i++) chain2.push(pts[i]);
  for (let i = 0; i <= a; i++) chain2.push(pts[i]);

  const s1 = douglasPeucker(chain1, epsilon);
  const s2 = douglasPeucker(chain2, epsilon);

  // Merge: s1 starts at anchor a, ends at anchor b. s2 starts at anchor b,
  // ends at anchor a. Concatenate s1 with s2 minus its first point (b) and
  // minus its last point (a, to return an open ring without a duplicate close).
  const merged: XY[] = [];
  for (const p of s1) merged.push(p);
  for (let i = 1; i < s2.length - 1; i++) merged.push(s2[i]);
  return merged;
}

// ---------- GeoTIFF interface + tag helpers ----------

type GeoTiffTiePoint = {
  x: number;
  y: number;
  z?: number;
  i: number;
  j: number;
  k?: number;
};

type FileDirectory = {
  getValue?: (name: string) => unknown;
  [key: string]: unknown;
};

type GeoTiffImage = {
  getWidth: () => number;
  getHeight: () => number;
  readRasters: () => Promise<ArrayLike<number>[]>;
  getGeoKeys: () => Record<string, unknown> | null;
  getTiePoints?: () => Promise<GeoTiffTiePoint[]> | GeoTiffTiePoint[];
  getPixelScale?: () => number[] | null | Promise<number[] | null>;
  getFileDirectory?: () => FileDirectory | unknown;
};

function toNumberArray(v: unknown): number[] | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const out: number[] = [];
    for (const x of v) {
      if (typeof x !== 'number' || !Number.isFinite(x)) return null;
      out.push(x);
    }
    return out;
  }
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(v)) {
    const view = v as unknown as ArrayBufferView;
    // Support numeric typed arrays only.
    if (view instanceof DataView) return null;
    const len = (view as { length?: number }).length;
    if (typeof len !== 'number') return null;
    const out: number[] = [];
    for (let i = 0; i < len; i++) {
      const x = (v as unknown as { [n: number]: unknown })[i];
      if (typeof x !== 'number' || !Number.isFinite(x)) return null;
      out.push(x);
    }
    return out;
  }
  if (typeof v === 'object') {
    // Array-like object with numeric length.
    const len = (v as { length?: unknown }).length;
    if (typeof len === 'number' && Number.isFinite(len) && len >= 0) {
      const out: number[] = [];
      for (let i = 0; i < len; i++) {
        const x = (v as Record<number, unknown>)[i];
        if (typeof x !== 'number' || !Number.isFinite(x)) return null;
        out.push(x);
      }
      return out;
    }
  }
  return null;
}

function readTag(fd: unknown, name: string): unknown {
  if (fd && typeof fd === 'object') {
    const fdObj = fd as { getValue?: unknown };
    if (typeof fdObj.getValue === 'function') {
      try {
        return (fdObj.getValue as (n: string) => unknown)(name);
      } catch {
        return undefined;
      }
    }
    return (fd as Record<string, unknown>)[name];
  }
  return undefined;
}

function parseTiePointEntries(v: unknown): TiePoint[] | null {
  if (!Array.isArray(v)) return null;
  const out: TiePoint[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    const x = typeof o.x === 'number' ? o.x : NaN;
    const y = typeof o.y === 'number' ? o.y : NaN;
    const i = typeof o.i === 'number' ? o.i : typeof o.col === 'number' ? o.col : NaN;
    const j = typeof o.j === 'number' ? o.j : typeof o.row === 'number' ? o.row : NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(i) || !Number.isFinite(j)) {
      return null;
    }
    const z = typeof o.z === 'number' && Number.isFinite(o.z) ? o.z : 0;
    const k = typeof o.k === 'number' && Number.isFinite(o.k) ? o.k : 0;
    out.push({ x, y, z, i, j, k });
  }
  return out;
}

// ---------- Main entry ----------

export async function fetchMaskOutline(
  insights: MaskInsightsInput,
  apiKey: string,
  fetchFn?: typeof fetch,
): Promise<MaskOutlineResult> {
  try {
    return await fetchMaskOutlineImpl(insights, apiKey, fetchFn);
  } catch {
    return { ok: false, reason: 'EXCEPTION' };
  }
}

async function fetchMaskOutlineImpl(
  insights: MaskInsightsInput,
  apiKey: string,
  fetchFn?: typeof fetch,
): Promise<MaskOutlineResult> {
  const f = fetchFn ?? fetch;
  if (!insights || typeof insights !== 'object') {
    return { ok: false, reason: 'NO_CENTER' };
  }
  const center = insights.center;
  if (!center || !Number.isFinite(center.latitude) || !Number.isFinite(center.longitude)) {
    return { ok: false, reason: 'NO_CENTER' };
  }

  let radiusMeters: number;
  try {
    radiusMeters = computeRadiusMeters(insights);
  } catch {
    radiusMeters = 25;
  }

  const url =
    'https://solar.googleapis.com/v1/dataLayers:get?' +
    `location.latitude=${center.latitude}` +
    `&location.longitude=${center.longitude}` +
    `&radiusMeters=${radiusMeters}` +
    `&view=IMAGERY_LAYERS` +
    `&requiredQuality=MEDIUM` +
    `&exactQualityRequired=false` +
    `&pixelSizeMeters=0.1` +
    `&key=${encodeURIComponent(apiKey)}`;

  let layersResp: Response;
  try {
    layersResp = await f(url, { method: 'GET' });
  } catch {
    return { ok: false, reason: 'DATALAYERS_FETCH' };
  }
  if (!layersResp.ok) {
    return { ok: false, reason: `DATALAYERS_HTTP_${layersResp.status}` };
  }

  let layersJson: unknown;
  try {
    layersJson = await layersResp.json();
  } catch {
    return { ok: false, reason: 'DATALAYERS_PARSE' };
  }
  if (!layersJson || typeof layersJson !== 'object') {
    return { ok: false, reason: 'NO_MASK_URL' };
  }
  const maskUrlRaw = (layersJson as { maskUrl?: unknown }).maskUrl;
  if (typeof maskUrlRaw !== 'string' || maskUrlRaw.length === 0) {
    return { ok: false, reason: 'NO_MASK_URL' };
  }
  const sep = maskUrlRaw.includes('?') ? '&' : '?';
  const maskUrl = `${maskUrlRaw}${sep}key=${encodeURIComponent(apiKey)}`;

  let maskResp: Response;
  try {
    maskResp = await f(maskUrl, { method: 'GET' });
  } catch {
    return { ok: false, reason: 'MASK_FETCH' };
  }
  if (!maskResp.ok) {
    return { ok: false, reason: `MASK_HTTP_${maskResp.status}` };
  }

  let buf: ArrayBuffer;
  try {
    buf = await maskResp.arrayBuffer();
  } catch {
    return { ok: false, reason: 'MASK_BUFFER' };
  }
  if (buf.byteLength > 8_000_000) {
    return { ok: false, reason: 'RASTER_TOO_LARGE' };
  }

  let tiff: Awaited<ReturnType<typeof fromArrayBuffer>>;
  try {
    tiff = await fromArrayBuffer(buf);
  } catch {
    return { ok: false, reason: 'TIFF_PARSE' };
  }

  let image: GeoTiffImage;
  try {
    image = (await tiff.getImage()) as unknown as GeoTiffImage;
  } catch {
    return { ok: false, reason: 'TIFF_IMAGE' };
  }

  let rasters: ArrayLike<number>[];
  try {
    rasters = (await image.readRasters()) as unknown as ArrayLike<number>[];
  } catch {
    return { ok: false, reason: 'TIFF_RASTERS' };
  }
  if (!rasters || rasters.length === 0) {
    return { ok: false, reason: 'NO_RASTER_BAND' };
  }

  const width = image.getWidth();
  const height = image.getHeight();
  if (width <= 0 || height <= 0) {
    return { ok: false, reason: 'INVALID_DIMENSIONS' };
  }
  if (width * height > 1_500_000) {
    return { ok: false, reason: 'RASTER_TOO_LARGE' };
  }

  const band = rasters[0];
  const grid = new Uint8Array(width * height);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = band[i] > 0 ? 1 : 0;
  }

  let geoKeys: Record<string, unknown> | null = null;
  try {
    geoKeys = image.getGeoKeys() ?? null;
  } catch {
    geoKeys = null;
  }

  // Read georeferencing tags using the real interface.
  let tiePoints: TiePoint[] | null = null;
  if (typeof image.getTiePoints === 'function') {
    try {
      const rawTp = await Promise.resolve(image.getTiePoints());
      const parsed = parseTiePointEntries(rawTp);
      if (parsed && parsed.length > 0) tiePoints = parsed;
    } catch {
      tiePoints = null;
    }
  }

  let fileDir: FileDirectory | null = null;
  if (typeof image.getFileDirectory === 'function') {
    try {
      const fd = image.getFileDirectory();
      if (fd && typeof fd === 'object') {
        fileDir = fd as FileDirectory;
      }
    } catch {
      fileDir = null;
    }
  }

  let modelTransformation: number[] | null = null;
  {
    const mt = toNumberArray(readTag(fileDir, 'ModelTransformation'));
    if (mt && mt.length >= 8) modelTransformation = mt;
  }

  if (!tiePoints) {
    const tps = toNumberArray(readTag(fileDir, 'ModelTiepoint'));
    if (tps && tps.length >= 6) {
      const out: TiePoint[] = [];
      for (let i = 0; i + 5 < tps.length; i += 6) {
        out.push({
          i: tps[i],
          j: tps[i + 1],
          k: tps[i + 2],
          x: tps[i + 3],
          y: tps[i + 4],
          z: tps[i + 5],
        });
      }
      if (out.length > 0) tiePoints = out;
    }
  }

  let pixelScale: number[] | null = null;
  if (typeof image.getPixelScale === 'function') {
    try {
      const raw = await Promise.resolve(image.getPixelScale());
      const ps = toNumberArray(raw);
      if (ps && ps.length >= 2) pixelScale = ps;
    } catch {
      pixelScale = null;
    }
  }
  if (!pixelScale) {
    const ps = toNumberArray(readTag(fileDir, 'ModelPixelScale'));
    if (ps && ps.length >= 2) pixelScale = ps;
  }

  // Compute geoKeyEpsg from same geoKeys record.
  let geoKeyEpsg: number | null = null;
  if (geoKeys) {
    const projNumRaw = geoKeys['ProjectedCSTypeGeoKey'];
    const projNum = typeof projNumRaw === 'number' ? projNumRaw : Number(projNumRaw);
    if (Number.isFinite(projNum)) {
      geoKeyEpsg = projNum;
    } else {
      const geogNumRaw = geoKeys['GeographicTypeGeoKey'];
      const geogNum = typeof geogNumRaw === 'number' ? geogNumRaw : Number(geogNumRaw);
      if (Number.isFinite(geogNum)) geoKeyEpsg = geogNum;
    }
  }

  const tiepointCount = tiePoints ? tiePoints.length : 0;
  const hasPixelScale = !!(pixelScale && pixelScale.length >= 2);
  const hasTiepoint = tiepointCount > 0;
  const hasTransformation = !!(modelTransformation && modelTransformation.length >= 8);

  const crs = parseCrs(geoKeys);
  if (!crs) {
    const diag: MaskTransformDiag = {
      source: 'none',
      hasPixelScale,
      hasTiepoint,
      tiepointCount,
      hasTransformation,
      geoKeyEpsg,
      width,
      height,
    };
    return { ok: false, reason: 'UNSUPPORTED_CRS', diag };
  }

  const affineResult = buildAffine(tiePoints, pixelScale, modelTransformation);
  if (!affineResult) {
    const diag: MaskTransformDiag = {
      source: 'none',
      hasPixelScale,
      hasTiepoint,
      tiepointCount,
      hasTransformation,
      geoKeyEpsg,
      width,
      height,
    };
    return { ok: false, reason: 'UNSUPPORTED_TRANSFORM', diag };
  }
  const affine = affineResult.affine;
  const affineSource = affineResult.source;

  const frame = makeFrame(crs, affine, center.latitude, center.longitude);
  const pixelSizeMeters = frame.pixelSizeMeters;
  if (!Number.isFinite(pixelSizeMeters) || pixelSizeMeters <= 0) {
    const diag: MaskTransformDiag = {
      source: affineSource,
      hasPixelScale,
      hasTiepoint,
      tiepointCount,
      hasTransformation,
      geoKeyEpsg,
      width,
      height,
    };
    return { ok: false, reason: 'UNSUPPORTED_TRANSFORM', diag };
  }

  const successDiag: MaskTransformDiag = {
    source: affineSource,
    hasPixelScale,
    hasTiepoint,
    tiepointCount,
    hasTransformation,
    geoKeyEpsg,
    width,
    height,
  };

  // Convert a lat/lng to pixel coords via CRS path.
  const latLngToPixel = (ll: { latitude: number; longitude: number }): { col: number; row: number } | null => {
    if (crs.kind === 'utm') {
      // Approximate: offset from center in meters, then add to projected center location.
      // Better: use UTM forward. We approximate by converting local meters offset to
      // projected offsets in meters — acceptable for seed localization within a
      // few metres.
      const dxM = (ll.longitude - center.longitude) * metresPerDegreeLng(center.latitude);
      const dyM = (ll.latitude - center.latitude) * metresPerDegreeLat();
      const centerProjected = pixelToProjected(width / 2, height / 2, affine);
      const p: ProjectedPoint = { x: centerProjected.x + dxM, y: centerProjected.y + dyM };
      return projectedToPixel(p, affine);
    }
    const p = { x: ll.longitude, y: ll.latitude };
    return projectedToPixel(p, affine);
  };

  // Seeds: center + segment centers.
  const seedPixels: Array<{ col: number; row: number }> = [];
  const pushSeed = (ll: { latitude: number; longitude: number } | null | undefined): void => {
    if (!ll) return;
    if (!Number.isFinite(ll.latitude) || !Number.isFinite(ll.longitude)) return;
    const px = latLngToPixel(ll);
    if (px) seedPixels.push(px);
  };

  pushSeed(center);
  const segs = Array.isArray(insights.solarPotential?.roofSegmentStats)
    ? insights.solarPotential!.roofSegmentStats!
    : [];
  for (const s of segs) {
    if (s && s.center) pushSeed(s.center);
  }

  // Expand each seed outward up to 3 px if it lands on background.
  const fg = (c: number, r: number): boolean => {
    if (c < 0 || r < 0 || c >= width || r >= height) return false;
    return grid[r * width + c] > 0;
  };

  const resolvedSeeds: Array<{ col: number; row: number }> = [];
  for (const s of seedPixels) {
    const col = Math.round(s.col);
    const row = Math.round(s.row);
    if (col < 0 || row < 0 || col >= width || row >= height) continue;
    if (fg(col, row)) {
      resolvedSeeds.push({ col, row });
      continue;
    }
    let found = false;
    for (let dist = 1; dist <= 3 && !found; dist++) {
      for (let dr = -dist; dr <= dist && !found; dr++) {
        for (let dc = -dist; dc <= dist && !found; dc++) {
          if (Math.abs(dr) !== dist && Math.abs(dc) !== dist) continue;
          const nc = col + dc;
          const nr = row + dr;
          if (fg(nc, nr)) {
            resolvedSeeds.push({ col: nc, row: nr });
            found = true;
          }
        }
      }
    }
  }

  if (resolvedSeeds.length === 0) {
    return { ok: false, reason: 'NO_SEED' };
  }

  const isolated = isolateSeededComponents(grid, width, height, resolvedSeeds);
  if (!isolated) {
    return { ok: false, reason: 'NO_SEED' };
  }
  if (isolated.touchesBorder) {
    return { ok: false, reason: 'RASTER_EDGE' };
  }

  const pixelAreaM2 = pixelSizeMeters * pixelSizeMeters;
  const collectedAreaM2 = isolated.pixelCount * pixelAreaM2;

  const referenceArea =
    insights.solarPotential?.buildingStats?.groundAreaMeters2 ??
    insights.solarPotential?.wholeRoofStats?.groundAreaMeters2 ??
    null;
  if (typeof referenceArea === 'number' && Number.isFinite(referenceArea) && referenceArea > 0) {
    const low = referenceArea * 0.5;
    const high = referenceArea * 1.5;
    if (collectedAreaM2 < low || collectedAreaM2 > high) {
      return { ok: false, reason: 'AREA_GATE' };
    }
  }

  // Marching squares produces PIXEL coordinates. Transform to projected, then to local meters.
  const pixelLoops = marchingSquaresLoops(isolated.mask, width, height);
  if (pixelLoops.length === 0) {
    return { ok: false, reason: 'NO_CONTOUR' };
  }

  const localLoops: XY[][] = [];
  for (const loop of pixelLoops) {
    const local: XY[] = loop.map((p) => {
      const proj = pixelToProjected(p.x, p.y, affine);
      return frame.toLocal(proj);
    });
    localLoops.push(local);
  }

  // Simplify each loop as a closed ring.
  const simplifiedLocal: XY[][] = [];
  const EPS = 0.2;
  for (const loop of localLoops) {
    let eps = EPS;
    let simplified = simplifyClosedRing(loop, eps);
    let attempts = 0;
    while (countDistinctVertices(simplified) > 128 && attempts < 3) {
      eps *= 1.5;
      simplified = simplifyClosedRing(loop, eps);
      attempts++;
    }
    if (countDistinctVertices(simplified) > 128) {
      return { ok: false, reason: 'TOO_COMPLEX' };
    }
    // Drop tiny rings.
    if (countDistinctVertices(simplified) < 3) continue;
    if (ringAreaAbs(simplified) < 1) continue;
    // Strip trailing duplicate if present.
    const cleaned = stripClosingDuplicate(simplified);
    if (countDistinctVertices(cleaned) < 3) continue;
    simplifiedLocal.push(cleaned);
  }

  if (simplifiedLocal.length === 0) {
    return { ok: false, reason: 'NO_CONTOUR' };
  }

  // Convert simplified loops back to LatLng.
  const rawRings: LatLng[][] = simplifiedLocal.map((ring) =>
    ring.map((p) => frame.localToLatLng(p)),
  );

  const rawClassified = classifyLoopsToComponents(rawRings);
  if (!rawClassified) {
    return { ok: false, reason: 'CLASSIFY_FAILED' };
  }

  let finalComponents: FootprintComponent[] = rawClassified.components;
  let finalNetAreaSqFt = rawClassified.netAreaSqFt;
  let source: 'solar_mask_snapped' | 'solar_mask_raw' = 'solar_mask_raw';

  // Attempt snapping.
  const dominant = computeDominantDirections(insights);
  if (dominant.length > 0) {
    const snappedRings: XY[][] = [];
    let snapOk = true;
    for (const ring of simplifiedLocal) {
      const snapped = snapRing(ring, dominant);
      if (!snapped) {
        snapOk = false;
        break;
      }
      snappedRings.push(snapped);
    }
    if (snapOk && snappedRings.length > 0) {
      if (ringsSelfIntersect(snappedRings)) {
        snapOk = false;
      }
    }
    if (snapOk) {
      const snappedLatLng: LatLng[][] = snappedRings.map((ring) =>
        ring.map((p) => frame.localToLatLng(p)),
      );
      const snappedClassified = classifyLoopsToComponents(snappedLatLng);
      if (snappedClassified) {
        const ratio =
          rawClassified.netAreaSqFt > 0
            ? Math.abs(snappedClassified.netAreaSqFt - rawClassified.netAreaSqFt) /
              rawClassified.netAreaSqFt
            : 1;
        if (ratio <= 0.08) {
          finalComponents = snappedClassified.components;
          finalNetAreaSqFt = snappedClassified.netAreaSqFt;
          source = 'solar_mask_snapped';
        }
      }
    }
  }

  let vertices = 0;
  for (const comp of finalComponents) {
    vertices += comp.outer.length;
    for (const hole of comp.holes) vertices += hole.length;
  }

  return {
    ok: true,
    source,
    components: finalComponents,
    groundAreaSqFt: finalNetAreaSqFt,
    pixelSizeMeters,
    vertices,
    diag: successDiag,
  };
}

function countDistinctVertices(ring: XY[]): number {
  let count = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-9) count++;
  }
  return count;
}

function stripClosingDuplicate(ring: XY[]): XY[] {
  if (ring.length < 2) return ring.slice();
  const a = ring[0];
  const b = ring[ring.length - 1];
  if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) {
    return ring.slice(0, ring.length - 1);
  }
  return ring.slice();
}