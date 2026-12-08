import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const SQFT = 10.7639104167;
const LAT0 = 34.2161, LNG0 = -84.2149;
const MPD = 111320;
const MPLNG = MPD * Math.cos(LAT0 * Math.PI / 180);

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polyArea(pts) {
  let total = 0;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    total += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(total) / 2;
}

function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let k = 0; k < pts.length; k++) {
    const [x1, y1] = pts[k], [x2, y2] = pts[(k + 1) % pts.length];
    const cross = x1 * y2 - x2 * y1;
    a += cross; cx += (x1 + x2) * cross; cy += (y1 + y2) * cross;
  }
  a /= 2;
  return [cx / (6 * a), cy / (6 * a)];
}

/** Build Solar-style segment stats from truth polygons (meters, unrotated).
 *  noise=1 perturbs every box edge ±0.4 m and every azimuth ±2° (A4). */
function makeStats(truthPolys, azimuths, pitches, rotDeg, seed, noise) {
  const rnd = mulberry32(seed);
  const th = -rotDeg * Math.PI / 180, cr = Math.cos(th), sr = Math.sin(th);
  const stats = [], truth = [];
  truthPolys.forEach((poly, index) => {
    const rotated = poly.map(([x, y]) => [x * cr - y * sr, x * sr + y * cr]);
    truth.push(rotated);
    const area = polyArea(rotated);
    const [cenX, cenY] = centroid(rotated);
    const xs = rotated.map(p => p[0]), ys = rotated.map(p => p[1]);
    const jitter = () => (rnd() * 2 - 1) * 0.4 * noise;
    const west = Math.min(...xs) + jitter(), east = Math.max(...xs) + jitter();
    const south = Math.min(...ys) + jitter(), north = Math.max(...ys) + jitter();
    const pitch = pitches[index];
    stats.push({
      boundingBox: {
        sw: { latitude: LAT0 + south / MPD, longitude: LNG0 + west / MPLNG },
        ne: { latitude: LAT0 + north / MPD, longitude: LNG0 + east / MPLNG },
      },
      center: { latitude: LAT0 + cenY / MPD, longitude: LNG0 + cenX / MPLNG },
      azimuthDegrees: (((azimuths[index] + rotDeg + (rnd() * 2 - 1) * 2 * noise) % 360) + 360) % 360,
      pitchDegrees: pitch,
      areaMeters2: area / Math.cos(pitch * Math.PI / 180),
      groundAreaMeters2: area,
      areaSqFt: area / Math.cos(pitch * Math.PI / 180) * SQFT,
    });
  });
  return { stats, truth };
}

function outlineMeters(polygon) {
  return polygon.map(point => [(point.lng - LNG0) * MPLNG, (point.lat - LAT0) * MPD]);
}

function rasterMetrics(outline, truthPolys) {
  const allX = [...truthPolys.flatMap(p => p.map(q => q[0])), ...outline.map(p => p[0])];
  const allY = [...truthPolys.flatMap(p => p.map(q => q[1])), ...outline.map(p => p[1])];
  const x0 = Math.min(...allX) - 1, x1 = Math.max(...allX) + 1, y0 = Math.min(...allY) - 1, y1 = Math.max(...allY) + 1;
  const insideConvex = (px, py, poly) => {
    let pos = true, neg = true;
    for (let k = 0; k < poly.length; k++) {
      const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
      const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      if (cross < -1e-9) pos = false;
      if (cross > 1e-9) neg = false;
    }
    return pos || neg;
  };
  const insideOutline = (px, py) => {
    let inside = false;
    for (let k = 0; k < outline.length; k++) {
      const [ax, ay] = outline[k], [bx, by] = outline[(k + 1) % outline.length];
      if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  };
  const cell = 0.1;
  let truthArea = 0, covered = 0, excess = 0;
  for (let y = y0; y < y1; y += cell) {
    for (let x = x0; x < x1; x += cell) {
      const px = x + cell / 2, py = y + cell / 2;
      const inTruth = truthPolys.some(poly => insideConvex(px, py, poly));
      const inOutline = insideOutline(px, py);
      if (inTruth) { truthArea += cell * cell; if (inOutline) covered += cell * cell; }
      else if (inOutline) excess += cell * cell;
    }
  }
  return { coverage: covered / truthArea, excess: excess / truthArea };
}

const GABLE_TRUTH = [
  [[-8, 0], [8, 0], [8, 4.5], [-8, 4.5]],
  [[-8, -4.5], [8, -4.5], [8, 0], [-8, 0]],
  [[8, 0], [13, 0], [13, 3], [8, 3]],
  [[8, -3], [13, -3], [13, 0], [8, 0]],
  [[-4, -6.5], [2, -6.5], [2, -4.5], [-4, -4.5]],
];
const GABLE_AZ = [0, 180, 0, 180, 180];
const GABLE_PITCH = [35, 35, 35, 35, 15];
const HIP_TRUTH = [
  [[-6, 0], [6, 0], [4, 4], [-4, 4]],
  [[-4, 0], [4, 0], [6, -4], [-6, -4]],
  [[-6, -4], [-6, 4], [-4, 0]],
  [[4, 0], [6, 4], [6, -4]],
];
const HIP_AZ = [0, 180, 270, 90];
const HIP_PITCH = [40, 40, 40, 40];

test("Oriented reconstruction wraps a rotated gable house tightly (exact Solar products)", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  const { stats, truth } = makeStats(GABLE_TRUTH, GABLE_AZ, GABLE_PITCH, 40, 42, 0);
  const { footprint, diagnostics } = analyzeOrientedFootprint(stats);
  assert.ok(footprint, `expected a footprint, got discard: ${diagnostics.discarded}`);
  assert.equal(diagnostics.reconstructed, 5);
  assert.equal(diagnostics.discarded, null);
  assert.ok(diagnostics.outlineSqFt < 0.75 * diagnostics.aabbUnionSqFt,
    `oriented ${diagnostics.outlineSqFt} should be far under the axis-aligned union ${diagnostics.aabbUnionSqFt}`);
  const metrics = rasterMetrics(outlineMeters(footprint.components[0].outer), truth);
  assert.ok(metrics.coverage >= 0.97, `coverage ${metrics.coverage}`);
  assert.ok(metrics.excess <= 0.08, `excess ${metrics.excess}`);
  // A7(i): auto-orient heading from the outline vs the house's true long axis (130°).
  const outline = outlineMeters(footprint.components[0].outer);
  let best = -1, heading = 0;
  for (let k = 0; k < outline.length; k++) {
    const [x1, y1] = outline[k], [x2, y2] = outline[(k + 1) % outline.length];
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length > best) { best = length; heading = ((Math.atan2(x2 - x1, y2 - y1) * 180 / Math.PI) % 180 + 180) % 180; }
  }
  assert.ok(Math.abs(heading - 130) <= 5, `heading ${heading} vs true 130`);
});

test("Exactly-diagonal (45°) gable with consistent products also reconstructs", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  const { stats } = makeStats(GABLE_TRUTH, GABLE_AZ, GABLE_PITCH, 45, 43, 0);
  const { footprint, diagnostics } = analyzeOrientedFootprint(stats);
  assert.ok(footprint, `45° exact-products case discarded: ${diagnostics.discarded}`);
  assert.equal(diagnostics.reconstructed, 5);
});

test("Under A4 MEDIUM noise the A1 gates + A2 discard honestly instead of shipping a bad wrap", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  const gable = makeStats(GABLE_TRUTH, GABLE_AZ, GABLE_PITCH, 40, 1040, 1);
  const gableResult = analyzeOrientedFootprint(gable.stats);
  assert.equal(gableResult.footprint, null);
  assert.match(gableResult.diagnostics.discarded || "", /A2/);
  const hip = makeStats(HIP_TRUTH, HIP_AZ, HIP_PITCH, 40, 2040, 1);
  const hipResult = analyzeOrientedFootprint(hip.stats);
  assert.equal(hipResult.footprint, null);
  assert.equal(hipResult.diagnostics.reconstructed, 0); // trapezoids + triangles are not rectangles
});

test("A6 regression: the real Bayberry and Belcrest scans keep the axis-aligned union", async (t) => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  let bayberry, belcrest;
  try {
    bayberry = JSON.parse(await readFile(new URL("../../roofmax-ai-study/measurement-4920-bayberry-2026-11-14.json", import.meta.url), "utf8"));
    belcrest = JSON.parse(await readFile(new URL("../../roofmax-ai-study/measurement-4625-belcrest-2026-11-14.json", import.meta.url), "utf8"));
  } catch { t.skip("study fixtures unavailable"); return; }
  const bay = analyzeOrientedFootprint(bayberry.roof.segmentStats);
  assert.ok(Math.abs(bay.diagnostics.sumGroundSqFt - 1538) < 40, `Bayberry summed ground ${bay.diagnostics.sumGroundSqFt}`);
  assert.ok(Math.abs(bay.diagnostics.aabbUnionSqFt - 2135) < 70, `Bayberry AABB union ${bay.diagnostics.aabbUnionSqFt}`);
  assert.equal(bay.footprint, null); // trapezoid fills 0.49–0.82 fail the 15% area check; A2 discards
  assert.ok(bay.diagnostics.reconstructed <= 2, `Bayberry reconstructed ${bay.diagnostics.reconstructed}`);
  const bel = analyzeOrientedFootprint(belcrest.roof.segmentStats);
  assert.ok(Math.abs(bel.diagnostics.sumGroundSqFt - 2571) < 60, `Belcrest summed ground ${bel.diagnostics.sumGroundSqFt}`);
  assert.ok(Math.abs(bel.diagnostics.aabbUnionSqFt - 3057) < 80, `Belcrest AABB union ${bel.diagnostics.aabbUnionSqFt}`);
  assert.equal(bel.footprint, null);
  assert.equal(bel.diagnostics.reconstructed, 0);
});

function rectStat(cx, cy, p, q, az, pitch = 35) {
  const phi = az * Math.PI / 180;
  const u = [Math.sin(phi), Math.cos(phi)], v = [Math.cos(phi), -Math.sin(phi)];
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [
    cx + a * p / 2 * u[0] + b * q / 2 * v[0],
    cy + a * p / 2 * u[1] + b * q / 2 * v[1],
  ]);
  const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
  const area = p * q;
  return {
    boundingBox: {
      sw: { latitude: LAT0 + Math.min(...ys) / MPD, longitude: LNG0 + Math.min(...xs) / MPLNG },
      ne: { latitude: LAT0 + Math.max(...ys) / MPD, longitude: LNG0 + Math.max(...xs) / MPLNG },
    },
    center: { latitude: LAT0 + cy / MPD, longitude: LNG0 + cx / MPLNG },
    azimuthDegrees: az, pitchDegrees: pitch,
    areaMeters2: area / Math.cos(pitch * Math.PI / 180),
    groundAreaMeters2: area,
    areaSqFt: area / Math.cos(pitch * Math.PI / 180) * SQFT,
  };
}

test("A3: detached garage at a different azimuth is kept and flagged, never silently dropped", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  const stats = [
    rectStat(-3, 2.25, 4.5, 16, 20), rectStat(-3, -2.25, 4.5, 16, 200),
    rectStat(14, 1.5, 3, 6, 65), rectStat(14, -1.5, 3, 6, 245),
  ];
  const { footprint, diagnostics } = analyzeOrientedFootprint(stats);
  assert.ok(footprint, `garage fixture discarded: ${diagnostics.discarded}`);
  assert.equal(diagnostics.componentsSqFt.length, 2);
  assert.equal(footprint.components.length - 1, 1);
});

test("A3: a wing touching the main roof only at a corner merges under the re-tuned snap", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  const stats = [rectStat(0, 0, 8, 12, 0), rectStat(10, 6, 4, 8, 0)];
  const { footprint, diagnostics } = analyzeOrientedFootprint(stats);
  assert.ok(footprint, `corner-wing fixture discarded: ${diagnostics.discarded}`);
  assert.equal(diagnostics.componentsSqFt.length, 1);
  assert.equal(footprint.components.length - 1, 0);
});

test("A8 scope: 1-segment and 2-segment properties, solve-failure fallback, tiny segments", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  // One solvable rectangle, rotated.
  const single = analyzeOrientedFootprint([rectStat(0, 0, 5, 11, 30)]);
  assert.ok(single.footprint, `single segment discarded: ${single.diagnostics.discarded}`);
  assert.ok(single.footprint.components[0].outer.length >= 4);
  // One segment whose stats describe a triangle-ish plane (ground area far
  // below any rectangle through its box): the solve must fail and the
  // property falls back (null) rather than inventing a rectangle.
  const bad = rectStat(0, 0, 10, 10, 0);
  bad.groundAreaMeters2 = 40; bad.areaMeters2 = 40 / Math.cos(35 * Math.PI / 180); bad.areaSqFt = bad.areaMeters2 * SQFT;
  const failed = analyzeOrientedFootprint([bad]);
  assert.equal(failed.footprint, null);
  assert.equal(failed.diagnostics.reconstructed, 0);
  // Two rectangles forming one roof.
  const pair = analyzeOrientedFootprint([rectStat(0, 2, 4, 12, 10), rectStat(0, -2, 4, 12, 190)]);
  assert.ok(pair.footprint, `two-segment discarded: ${pair.diagnostics.discarded}`);
  // A sub-10-sq-ft segment keeps its box and is counted, never reconstructed.
  const withTiny = analyzeOrientedFootprint([rectStat(0, 2, 4, 12, 10), rectStat(0, -2, 4, 12, 190), rectStat(9, 0, 0.8, 0.8, 10)]);
  assert.ok((withTiny.diagnostics.failures.small || 0) >= 1);
});

test("A7(iii) + wiring: refresh is deterministic and ScoutingMap tries oriented first under the untouched guard", async () => {
  const { analyzeOrientedFootprint } = await import("../app/roof-footprint-oriented.ts");
  const { stats } = makeStats(GABLE_TRUTH, GABLE_AZ, GABLE_PITCH, 40, 42, 0);
  const first = analyzeOrientedFootprint(stats).footprint;
  const second = analyzeOrientedFootprint(stats).footprint;
  assert.equal(JSON.stringify(first), JSON.stringify(second)); // re-running refresh cannot churn the polygon
  const source = await read("app/ScoutingMap.tsx");
  assert.match(source, /orientedFootprintFromStats\(segmentStats\)/);
  // Nov 16 (owner order): the drawn roof outline was removed from the
  // scouting map. create() no longer refreshes an outline from the fresh
  // analysis and the client never calls the mask endpoint; the oriented
  // resolution survives only inside defaultBounds (bounds data for the
  // save — never drawn). The three wiring assertions that pinned the
  // removed refresh are inverted to the new contract.
  assert.doesNotMatch(source, /orientedFootprintFromStats\(roofData\?\.segmentStats\)/);
  assert.doesNotMatch(source, /unionRoofOutline\(segmentBoxesFromStats\(roofData\?\.segmentStats\)\)/);
  assert.doesNotMatch(source, /\/api\/mask-outline/);
  assert.match(source, /extraSections/);
  const route = await read("app/api/scouting/reverse-geocode/route.ts");
  assert.match(route, /segmentStats/);
  assert.match(route, /groundAreaMeters2/);
  assert.match(route, /azimuthDegrees/);
});
