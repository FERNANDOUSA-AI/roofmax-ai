// Auto-trace derivation for Roof Lines (Fernando's order, Nov 14, 2026).
//
// Google Solar buildingInsights does NOT return roof plane polygons. Per segment it
// returns pitch, azimuth, surface area, the segment center, an axis-aligned lat/lng
// bounding box, and the plane height at the center. That is enough to reconstruct each
// segment's 3D plane:  h(p) = hc - tan(pitch) * ((p - c) . d),  where d is the downslope
// unit vector (sin azimuth, cos azimuth) in a local meter frame (x east, y north).
//
// Two adjacent planes meet along the plan-view line where their heights are equal.
// For every segment pair this module computes that intersection line, clips it to the
// overlap of the two segments' bounding boxes (expanded 0.75 m, because the boxes are
// approximations of the true plane outlines), and classifies the join:
//
//   - Both planes RISE toward the line (the line sits higher than both segment
//     centers): a convex join. If the planes face each other (azimuth difference
//     >= 130 deg) and the line is near level (height slope along it <= 0.35), it is a
//     RIDGE; otherwise it is a HIP (a convex join that descends as it runs).
//   - Both planes FALL toward the line (the line sits lower than both centers):
//     a concave join — a VALLEY.
//   - Anything else (one plane rises, the other falls — a height step, e.g. a lower
//     roof abutting a wall) is not a ridge/hip/valley and is skipped.
//
// Pairs are also skipped when the segment centers lie on the same side of the join
// line, when the clipped overlap is shorter than 1 m, when a segment is a sliver
// (< 10 sq ft) or near-flat (< 2 deg pitch). Footprint boundary edges (eaves) are
// never emitted — only plane-to-plane joins produce lines. These are DRAFT lines:
// segment boxes are approximations, so Fernando corrects them by hand; the merge
// discipline in mergeAutoLines below protects every line he has touched.

export type GeoPoint = { latitude: number; longitude: number };
export type AutoLineType = "ridge" | "hip" | "valley";
export type SolarSegmentStat = {
  areaSqFt?: number | null;
  pitchDegrees?: number | null;
  azimuthDegrees?: number | null;
  center?: GeoPoint | null;
  boundingBox?: { sw: GeoPoint; ne: GeoPoint } | null;
  planeHeightAtCenterMeters?: number | null;
};
export type DerivedRoofLine = { type: AutoLineType; points: [GeoPoint, GeoPoint]; key: string };
export type MergeableLine = { type: string; points: GeoPoint[]; auto?: boolean; autoKey?: string };

const METERS_PER_DEGREE = 111320;
const EXPAND_METERS = 0.75;
const MIN_LINE_METERS = 1.0;
const MIN_SEGMENT_SQFT = 10;
const MIN_PITCH_DEGREES = 2;
const MAX_PITCH_DEGREES = 85;
const SIDE_EPSILON_METERS = 0.05;
const CONVEX_EPSILON_METERS = 0.05;
const RIDGE_MIN_AZIMUTH_DIFF = 130;
const RIDGE_MAX_HEIGHT_SLOPE = 0.35;
const MERGE_MAX_ANGLE_DEGREES = 8;
const MERGE_MAX_PERP_METERS = 0.6;
const MERGE_MAX_GAP_METERS = 0.75;

// Stable identity for an auto line, derived from its geometry only (never its type,
// so relabeling cannot change it). Endpoints are quantized to 1e-5 degrees (~1.1 m)
// and sorted, so the key is direction-independent. The derivation is deterministic
// for a given Solar response, so the same physical join re-derives the same key.
export function autoLineKey(points: GeoPoint[]): string {
  const quantize = (point: GeoPoint) => `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`;
  const [first, second] = points.map(quantize).sort();
  return `${first}|${second}`;
}

type Plane = {
  index: number;
  tanPitch: number;
  azimuthDegrees: number;
  downX: number;
  downY: number;
  centerX: number;
  centerY: number;
  heightAtCenter: number;
  constant: number; // K = hc + tan(pitch) * (c . d); height(p) = K - tan(pitch) * (p . d)
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

function clipInterval(origin: { x: number; y: number }, direction: { x: number; y: number }, plane: Plane, expand: number): [number, number] | null {
  let low = -Infinity, high = Infinity;
  const axes: Array<[number, number, number]> = [
    [direction.x, plane.minX - expand - origin.x, plane.maxX + expand - origin.x],
    [direction.y, plane.minY - expand - origin.y, plane.maxY + expand - origin.y],
  ];
  for (const [component, min, max] of axes) {
    if (Math.abs(component) < 1e-12) {
      if (min > 0 || max < 0) return null;
    } else {
      const a = min / component, b = max / component;
      low = Math.max(low, Math.min(a, b));
      high = Math.min(high, Math.max(a, b));
      if (low > high) return null;
    }
  }
  return [low, high];
}

export function deriveAutoRoofLines(segments: SolarSegmentStat[] | undefined | null): DerivedRoofLine[] {
  if (!Array.isArray(segments) || segments.length < 2) return [];
  const valid = segments.filter((segment) =>
    segment && Number.isFinite(segment.areaSqFt) && (segment.areaSqFt as number) >= MIN_SEGMENT_SQFT &&
    Number.isFinite(segment.pitchDegrees) && (segment.pitchDegrees as number) >= MIN_PITCH_DEGREES && (segment.pitchDegrees as number) <= MAX_PITCH_DEGREES &&
    Number.isFinite(segment.azimuthDegrees) && Number.isFinite(segment.planeHeightAtCenterMeters) &&
    segment.center && Number.isFinite(segment.center.latitude) && Number.isFinite(segment.center.longitude) &&
    segment.boundingBox && Number.isFinite(segment.boundingBox.sw.latitude) && Number.isFinite(segment.boundingBox.sw.longitude) &&
    Number.isFinite(segment.boundingBox.ne.latitude) && Number.isFinite(segment.boundingBox.ne.longitude));
  if (valid.length < 2) return [];
  const originLat = valid.reduce((sum, segment) => sum + (segment.center as GeoPoint).latitude, 0) / valid.length;
  const originLng = valid.reduce((sum, segment) => sum + (segment.center as GeoPoint).longitude, 0) / valid.length;
  const metersPerLng = METERS_PER_DEGREE * Math.cos(originLat * Math.PI / 180);
  const toXY = (point: GeoPoint) => ({ x: (point.longitude - originLng) * metersPerLng, y: (point.latitude - originLat) * METERS_PER_DEGREE });
  const toPoint = (x: number, y: number): GeoPoint => ({ latitude: originLat + y / METERS_PER_DEGREE, longitude: originLng + x / metersPerLng });
  const planes: Plane[] = valid.map((segment, index) => {
    const center = toXY(segment.center as GeoPoint);
    const sw = toXY((segment.boundingBox as { sw: GeoPoint; ne: GeoPoint }).sw);
    const ne = toXY((segment.boundingBox as { sw: GeoPoint; ne: GeoPoint }).ne);
    const azimuth = (segment.azimuthDegrees as number) * Math.PI / 180;
    const tanPitch = Math.tan((segment.pitchDegrees as number) * Math.PI / 180);
    const downX = Math.sin(azimuth), downY = Math.cos(azimuth);
    return {
      index, tanPitch, azimuthDegrees: segment.azimuthDegrees as number, downX, downY,
      centerX: center.x, centerY: center.y, heightAtCenter: segment.planeHeightAtCenterMeters as number,
      constant: (segment.planeHeightAtCenterMeters as number) + tanPitch * (center.x * downX + center.y * downY),
      minX: sw.x, minY: sw.y, maxX: ne.x, maxY: ne.y,
    };
  });
  const heightAt = (plane: Plane, x: number, y: number) => plane.constant - plane.tanPitch * (x * plane.downX + y * plane.downY);
  type Draft = { type: AutoLineType; ax: number; ay: number; bx: number; by: number };
  const drafts: Draft[] = [];
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      const a = planes[i], b = planes[j];
      // Join line: g . p = rhs with g = tb*db - ta*da, rhs = Kb - Ka.
      const gx = b.tanPitch * b.downX - a.tanPitch * a.downX;
      const gy = b.tanPitch * b.downY - a.tanPitch * a.downY;
      const gLength = Math.hypot(gx, gy);
      if (gLength < 1e-6) continue; // near-parallel planes: no well-defined join
      const rhs = b.constant - a.constant;
      const origin = { x: gx * rhs / (gLength * gLength), y: gy * rhs / (gLength * gLength) };
      const direction = { x: -gy / gLength, y: gx / gLength };
      const clipA = clipInterval(origin, direction, a, EXPAND_METERS);
      const clipB = clipInterval(origin, direction, b, EXPAND_METERS);
      if (!clipA || !clipB) continue;
      const start = Math.max(clipA[0], clipB[0]), end = Math.min(clipA[1], clipB[1]);
      if (end - start < MIN_LINE_METERS) continue;
      // The two segment centers must sit on opposite sides of their join line.
      const sideA = gx * a.centerX + gy * a.centerY - rhs;
      const sideB = gx * b.centerX + gy * b.centerY - rhs;
      if (Math.abs(sideA) < SIDE_EPSILON_METERS || Math.abs(sideB) < SIDE_EPSILON_METERS || (sideA > 0) === (sideB > 0)) continue;
      const startPoint = { x: origin.x + direction.x * start, y: origin.y + direction.y * start };
      const endPoint = { x: origin.x + direction.x * end, y: origin.y + direction.y * end };
      const midX = (startPoint.x + endPoint.x) / 2, midY = (startPoint.y + endPoint.y) / 2;
      const riseA = a.heightAtCenter - heightAt(a, midX, midY);
      const riseB = b.heightAtCenter - heightAt(b, midX, midY);
      let type: AutoLineType;
      if (riseA < -CONVEX_EPSILON_METERS && riseB < -CONVEX_EPSILON_METERS) {
        let azimuthDiff = Math.abs(a.azimuthDegrees - b.azimuthDegrees) % 360;
        azimuthDiff = Math.min(azimuthDiff, 360 - azimuthDiff);
        const heightSlope = Math.abs(heightAt(a, endPoint.x, endPoint.y) - heightAt(a, startPoint.x, startPoint.y)) / (end - start);
        type = azimuthDiff >= RIDGE_MIN_AZIMUTH_DIFF && heightSlope <= RIDGE_MAX_HEIGHT_SLOPE ? "ridge" : "hip";
      } else if (riseA > CONVEX_EPSILON_METERS && riseB > CONVEX_EPSILON_METERS) {
        type = "valley";
      } else {
        continue; // height step or ambiguous join: never invent a line
      }
      drafts.push({ type, ax: startPoint.x, ay: startPoint.y, bx: endPoint.x, by: endPoint.y });
    }
  }
  // Merge collinear same-type drafts (one physical join split by a middle segment)
  // into a single line spanning the union of both intervals.
  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < drafts.length && !mergedAny; i++) {
      for (let j = i + 1; j < drafts.length; j++) {
        const first = drafts[i], second = drafts[j];
        if (first.type !== second.type) continue;
        const firstLength = Math.hypot(first.bx - first.ax, first.by - first.ay);
        const ux = (first.bx - first.ax) / firstLength, uy = (first.by - first.ay) / firstLength;
        const secondLength = Math.hypot(second.bx - second.ax, second.by - second.ay);
        const vx = (second.bx - second.ax) / secondLength, vy = (second.by - second.ay) / secondLength;
        if (Math.abs(ux * vx + uy * vy) < Math.cos(MERGE_MAX_ANGLE_DEGREES * Math.PI / 180)) continue;
        const secondMidX = (second.ax + second.bx) / 2, secondMidY = (second.ay + second.by) / 2;
        const perpendicular = Math.abs((secondMidX - first.ax) * uy - (secondMidY - first.ay) * ux);
        if (perpendicular > MERGE_MAX_PERP_METERS) continue;
        const tA = (second.ax - first.ax) * ux + (second.ay - first.ay) * uy;
        const tB = (second.bx - first.ax) * ux + (second.by - first.ay) * uy;
        const low = Math.min(tA, tB), high = Math.max(tA, tB);
        if (low > firstLength + MERGE_MAX_GAP_METERS || high < -MERGE_MAX_GAP_METERS) continue;
        const unionLow = Math.min(0, low), unionHigh = Math.max(firstLength, high);
        first.bx = first.ax + ux * unionHigh; first.by = first.ay + uy * unionHigh;
        first.ax = first.ax + ux * unionLow; first.ay = first.ay + uy * unionLow;
        drafts.splice(j, 1);
        mergedAny = true;
        break;
      }
    }
  }
  return drafts.map((draft) => {
    const points: [GeoPoint, GeoPoint] = [toPoint(draft.ax, draft.ay), toPoint(draft.bx, draft.by)];
    return { type: draft.type, points, key: autoLineKey(points) };
  });
}

// Regeneration discipline. Re-deriving a property's auto lines must:
//   - keep every hand-drawn line untouched;
//   - keep Fernando's version of any auto line he has edited / relabeled / moved
//     (its key is in touchedKeys) and suppress the fresh copy of that join;
//   - never resurrect an auto line he deleted (its key is in deletedKeys);
//   - replace every untouched auto line with the fresh derivation, so re-measuring
//     can never stack duplicate auto lines.
export function mergeAutoLines<T extends MergeableLine>(existing: T[], derived: DerivedRoofLine[], touchedKeys: string[], deletedKeys: string[], makeLine: (draft: DerivedRoofLine) => T): T[] {
  const touched = new Set(touchedKeys), deleted = new Set(deletedKeys);
  const result: T[] = [];
  for (const line of existing) {
    if (!line.auto) { result.push(line); continue; }
    if (line.autoKey && touched.has(line.autoKey)) result.push(line);
    // Untouched auto lines fall away here; the fresh derivation below replaces them.
  }
  for (const draft of derived) {
    if (deleted.has(draft.key) || touched.has(draft.key)) continue;
    result.push(makeLine(draft));
  }
  return result;
}
