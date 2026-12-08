// Roof footprint outline from Solar segment geometry (Fernando's order, Nov 14, 2026).
//
// The scouting overlay used to be ONE rectangle: Solar's whole-building bounding
// box, drawn verbatim. On any house that is not itself a rectangle — L-shapes,
// wings, bump-outs — that box covers yard, driveway, and street, and Fernando
// rejected it in the field: "the overlay is not wrapping the property the right
// way — the layout of the property needs to wrap up the right way."
//
// Google Solar returns no plane polygons, but every roof segment carries an
// axis-aligned lat/lng bounding box (roof.segmentStats[i].boundingBox, the same
// stats the auto-trace derivation consumes). The segments tile the roof, so the
// UNION of their boxes is a stepped, rectilinear outline that follows the real
// layout. This module computes that union exactly:
//
//   1. Boxes are projected into a local meter frame (111320 m/deg, the codebase
//      convention) and expanded by SNAP_METERS per side so hairline gaps
//      between adjacent segment boxes (rounding in Solar's boxes) cannot split
//      one roof into pieces.
//   2. Coordinate compression turns the boxes into a grid of covered cells.
//   3. Boundary edges are emitted directed, covered cell on the LEFT, and
//      chained with a wall-follower walk (prefer left turn, then straight,
//      then right) that keeps disjoint components and pinch points separate.
//   4. The loop with the largest positive area is the main outline — if the
//      union is disjoint (e.g. a detached section), the largest connected
//      component wins and the rest is left out rather than bridged.
//   5. Collinear vertices are simplified away.
//
// The result is the TRUE roof outline — no size factor, no waste baked in.
// Pricing never reads this shape: measurement and price stay on Solar's
// segment stats exactly as before. The outline is display + hand-editing only,
// and everywhere the old rectangle was the default this union replaces it
// (Reset restores the union). Shapes Fernando has adjusted by hand are never
// overwritten by a refresh — ScoutingMap enforces that discipline.

import type { GeoPoint, SolarSegmentStat } from "./roof-line-derivation";

export type SegmentBox = { sw: GeoPoint; ne: GeoPoint };

const METERS_PER_DEGREE = 111320;
const SNAP_METERS = 0.3;

function validBox(box: SegmentBox | null | undefined): box is SegmentBox {
  if (!box) return false;
  const values = [box.sw?.latitude, box.sw?.longitude, box.ne?.latitude, box.ne?.longitude];
  return values.every(value => Number.isFinite(Number(value))) && Number(box.ne.latitude) > Number(box.sw.latitude) && Number(box.ne.longitude) > Number(box.sw.longitude);
}

/** The usable per-segment bounding boxes from an analyze payload's segment stats. */
export function segmentBoxesFromStats(segments: SolarSegmentStat[] | undefined | null): SegmentBox[] {
  if (!Array.isArray(segments)) return [];
  const boxes: SegmentBox[] = [];
  for (const segment of segments) {
    if (validBox(segment?.boundingBox)) boxes.push({ sw: { latitude: Number(segment.boundingBox.sw.latitude), longitude: Number(segment.boundingBox.sw.longitude) }, ne: { latitude: Number(segment.boundingBox.ne.latitude), longitude: Number(segment.boundingBox.ne.longitude) } });
  }
  return boxes;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
type Vertex = { i: number; j: number };

/**
 * The union outline of the given segment boxes as a lat/lng polygon (CCW in the
 * local meter frame), or null when there is nothing usable to outline.
 */
export function unionRoofOutline(boxes: SegmentBox[]): GeoPoint[] | null {
  const usable = boxes.filter(validBox);
  if (!usable.length) return null;
  const lat0 = usable.reduce((sum, box) => sum + (box.sw.latitude + box.ne.latitude) / 2, 0) / usable.length;
  const lng0 = usable.reduce((sum, box) => sum + (box.sw.longitude + box.ne.longitude) / 2, 0) / usable.length;
  const metersPerLng = METERS_PER_DEGREE * Math.cos(lat0 * Math.PI / 180);
  const rects: Rect[] = usable.map(box => ({
    x0: (box.sw.longitude - lng0) * metersPerLng - SNAP_METERS,
    y0: (box.sw.latitude - lat0) * METERS_PER_DEGREE - SNAP_METERS,
    x1: (box.ne.longitude - lng0) * metersPerLng + SNAP_METERS,
    y1: (box.ne.latitude - lat0) * METERS_PER_DEGREE + SNAP_METERS,
  })).filter(rect => rect.x1 > rect.x0 && rect.y1 > rect.y0);
  if (!rects.length) return null;

  // Coordinate compression: every rect edge lands on a grid line, so each grid
  // cell is either fully covered by a rect or not covered at all.
  const xs = [...new Set(rects.flatMap(rect => [rect.x0, rect.x1]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap(rect => [rect.y0, rect.y1]))].sort((a, b) => a - b);
  const xIndex = new Map(xs.map((value, index) => [value, index]));
  const yIndex = new Map(ys.map((value, index) => [value, index]));
  const covered = new Set<string>();
  const cellKey = (i: number, j: number) => `${i},${j}`;
  for (const rect of rects) {
    for (let i = xIndex.get(rect.x0) as number; i < (xIndex.get(rect.x1) as number); i++) {
      for (let j = yIndex.get(rect.y0) as number; j < (yIndex.get(rect.y1) as number); j++) covered.add(cellKey(i, j));
    }
  }
  if (!covered.size) return null;

  // Directed boundary edges between grid vertices, covered cell on the LEFT:
  // bottom side walks east, top side west, left side south, right side north.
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
  const loops: Vertex[][] = [];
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
      const preference = [{ x: -d.y, y: d.x }, d, { x: d.y, y: -d.x }, { x: -d.x, y: -d.y }]; // left, straight, right, reverse
      let next = -1, nextRank = Infinity;
      for (const candidate of outgoing.get(vertexKey(edge.to)) || []) {
        if (!unused.has(candidate)) continue;
        const cd = direction(edges[candidate]), rank = preference.findIndex(p => p.x === cd.x && p.y === cd.y);
        if (rank >= 0 && rank < nextRank) { nextRank = rank; next = candidate; }
      }
      if (next < 0) break;
      index = next;
    }
    if (loop.length > 1 && vertexKey(loop[loop.length - 1]) === startKey) loops.push(loop.slice(0, -1));
  }

  const toMeters = (vertex: Vertex) => ({ x: xs[vertex.i], y: ys[vertex.j] });
  const signedArea = (loop: Vertex[]) => {
    let total = 0;
    for (let index = 0; index < loop.length; index++) {
      const a = toMeters(loop[index]), b = toMeters(loop[(index + 1) % loop.length]);
      total += a.x * b.y - b.x * a.y;
    }
    return total / 2;
  };
  let best: Vertex[] | null = null, bestArea = 0;
  for (const loop of loops) {
    const area = signedArea(loop);
    if (area > bestArea) { bestArea = area; best = loop; }
  }
  if (!best || best.length < 3) return null;

  // Drop collinear vertices (grid runs share exact coordinates, so the cross
  // product of a straight run is exactly zero).
  const simplified = best.filter((vertex, index) => {
    const previous = toMeters(best[(index - 1 + best.length) % best.length]), current = toMeters(vertex), next = toMeters(best[(index + 1) % best.length]);
    const cross = (current.x - previous.x) * (next.y - current.y) - (current.y - previous.y) * (next.x - current.x);
    return cross !== 0;
  });
  const outline = (simplified.length >= 3 ? simplified : best).map(vertex => {
    const point = toMeters(vertex);
    return { latitude: lat0 + point.y / METERS_PER_DEGREE, longitude: lng0 + point.x / metersPerLng };
  });
  return outline.length >= 3 ? outline : null;
}

/**
 * The default overlay bounds for a property whose roof has been scanned:
 * {sw, ne} of the union outline plus the outline itself as `polygon`.
 * Returns null when the segments carry no usable boxes (caller falls back to
 * the whole-building rectangle, the pre-union behavior).
 */
export function footprintBoundsFromSegments(segments: SolarSegmentStat[] | undefined | null): { sw: GeoPoint; ne: GeoPoint; polygon: GeoPoint[] } | null {
  const polygon = unionRoofOutline(segmentBoxesFromStats(segments));
  if (!polygon) return null;
  let swLat = Infinity, swLng = Infinity, neLat = -Infinity, neLng = -Infinity;
  for (const point of polygon) {
    swLat = Math.min(swLat, point.latitude); swLng = Math.min(swLng, point.longitude);
    neLat = Math.max(neLat, point.latitude); neLng = Math.max(neLng, point.longitude);
  }
  return { sw: { latitude: swLat, longitude: swLng }, ne: { latitude: neLat, longitude: neLng }, polygon };
}
