import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

function outlineAreaSqFt(points) {
  const lat0 = points.reduce((sum, point) => sum + point.latitude, 0) / points.length;
  const metersPerLng = 111320 * Math.cos(lat0 * Math.PI / 180);
  let area = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index], b = points[(index + 1) % points.length];
    area += (a.longitude * metersPerLng) * (b.latitude * 111320) - (b.longitude * metersPerLng) * (a.latitude * 111320);
  }
  return Math.abs(area) / 2 * 10.7639104167;
}

test("Roof footprint union wraps the segment layout instead of one rectangle", async () => {
  const { unionRoofOutline, segmentBoxesFromStats, footprintBoundsFromSegments } = await import("../app/roof-footprint-union.ts");
  // L-shaped house: a wide main box with a wing on its east half.
  const main = { sw: { latitude: 34.21600, longitude: -84.21500 }, ne: { latitude: 34.21610, longitude: -84.21490 } };
  const wing = { sw: { latitude: 34.21610, longitude: -84.21495 }, ne: { latitude: 34.21620, longitude: -84.21490 } };
  const outline = unionRoofOutline([main, wing]);
  assert.equal(outline.length, 6); // an L has six corners — a rectangle would have four
  const area = outlineAreaSqFt(outline);
  assert.ok(area > outlineAreaSqFt(unionRoofOutline([main])), "union covers more than the main box alone");
  const boundingRectangle = unionRoofOutline([{ sw: { latitude: 34.21600, longitude: -84.21500 }, ne: { latitude: 34.21620, longitude: -84.21490 } }]);
  assert.ok(area < outlineAreaSqFt(boundingRectangle), "the notch is cut — the outline is tighter than the bounding rectangle");
  // Disjoint sections: the largest connected component wins, nothing is bridged.
  const big = { sw: { latitude: 34.21700, longitude: -84.21500 }, ne: { latitude: 34.21720, longitude: -84.21480 } };
  const small = { sw: { latitude: 34.21600, longitude: -84.21500 }, ne: { latitude: 34.21605, longitude: -84.21495 } };
  const disjoint = unionRoofOutline([big, small]);
  assert.equal(disjoint.length, 4);
  assert.ok(Math.abs(outlineAreaSqFt(disjoint) - outlineAreaSqFt(unionRoofOutline([big]))) < 1);
  // Degenerate inputs never crash and never invent geometry.
  assert.equal(unionRoofOutline([]), null);
  assert.equal(unionRoofOutline([main]).length, 4);
  assert.equal(segmentBoxesFromStats(undefined).length, 0);
  assert.equal(segmentBoxesFromStats([{ boundingBox: null }, { boundingBox: main }]).length, 1);
  const footprint = footprintBoundsFromSegments([{ boundingBox: main }, { boundingBox: wing }]);
  assert.equal(footprint.polygon.length, 6);
  assert.ok(footprint.sw.latitude <= Math.min(...footprint.polygon.map(point => point.latitude)));
  assert.ok(footprint.ne.longitude >= Math.max(...footprint.polygon.map(point => point.longitude)));
});

test("Scouting overlay defaults to the segment union and never overwrites hand edits", async () => {
  const source = await read("app/ScoutingMap.tsx");
  const route = await read("app/api/scouting/reverse-geocode/route.ts");
  const union = await read("app/roof-footprint-union.ts");
  // The union is built from the segments' own bounding boxes.
  assert.match(union, /export function unionRoofOutline/);
  assert.match(union, /export function segmentBoxesFromStats/);
  assert.match(union, /boundingBox/);
  // The select-time scan already ran the analysis; its segment boxes ride along.
  assert.match(route, /segmentBounds/);
  assert.match(route, /segmentStats/);
  // The map resolves the default through the union, rectangle only as fallback.
  assert.match(source, /from ".\/roof-footprint-union"/);
  assert.match(source, /function defaultBounds\(roofBounds:Bounds\|null\|undefined/);
  assert.match(source, /unionRoofOutline\(segmentBounds\)/);
  assert.match(source, /segmentOutline:true/);
  assert.match(source, /bounds:resolvedBounds,googleBounds:resolvedBounds/);
  // Reset restores the union default (googleBounds), and the card says what the shape is.
  assert.match(source, /function defaultStatus\(bounds:Bounds\|null\|undefined\)/);
  assert.match(source, /roof outline from the scan/);
  // Nov 16 (owner order): the drawn overlay was removed — the create-time
  // outline refresh (and its untouched-guard) no longer exists; the bounds
  // resolution above still runs for the save. Inverted to the new contract.
  assert.doesNotMatch(source, /unionRoofOutline\(segmentBoxesFromStats\(roofData\?\.segmentStats\)\)/);
  assert.doesNotMatch(source, /\/api\/mask-outline/);
});
