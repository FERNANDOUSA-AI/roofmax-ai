import test from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Executed PANEL + OUTLINE coverage (Nov 16, 2026) — coordinator-authored.
//
// Fernando's field reports (production a96ca4b, 13:55 ET):
//  A) The saved-property panel (6080 Pattingham Dr, Re-Roof) clips on his
//     phone: the comparison rows and the CHANGE SERVICE row show, and the
//     row below them — where the panel's Unselect button lives — is ~90%
//     cut off at the map footer and cannot be tapped. The unselect FUNCTION
//     is verified working (pivot-unselect.test.mjs); the button is
//     physically unreachable in the phone viewport.
//     Diagnosis (CSS/DOM level): the panel element (.saved-canvass-card)
//     declares NO height/scroll rule of its own. Its only cap comes from
//     the generic .scouting-modal>aside rule written for the job-card list:
//     max-height 36vh, and just 27vh at <=700px (with overflow:auto). The panel's
//     stacked content (address + figure lines, quote-binding, change-service
//     menu, Unselect, Close — in that DOM order) runs ~360-390px, well past
//     27vh (~228px at an 844px viewport), so the last blocks — Unselect
//     first — sit in the overflow region at the footer line.
//  B) Fernando's direct order: remove the roof outline overlay entirely.
//     Some outlines come back good, some erroneous; the app works by
//     selecting the property and using the measurements from Google Solar
//     and the other sources. Required end state: no roof outline polygons
//     drawn anywhere (selection footprint, mask swap, saved history), the
//     tap path never calls /api/mask-outline, saved properties render as
//     circle markers in their canvass service color, and the polygon-area
//     footprint readout is gone.
//
// Proof labels: the enhanceTap fetch-spy and the drawHistory rendering
// tests EXECUTE the real extracted functions against recording fakes.
// The no-Polygon-constructor / no-mask-URL / readout-removal checks are
// SOURCE-LEVEL (labeled as such in their names). The Issue A panel proof
// is CSS-LEVEL: this harness has no DOM/layout engine, so live-device
// layout at 390x844 was NOT executable here — the test proves the declared
// constraint (a saved-canvass-card rule carrying a viewport-relative
// max-height + overflow-y) and the DOM order (Unselect inside the panel's
// scroll container, after the change-service menu).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scoutingSrc = readFileSync(path.join(root, "app", "ScoutingMap.tsx"), "utf8");
const cssSrc = readFileSync(path.join(root, "app", "scouting-map.css"), "utf8");

// ---------- source extraction (same extractor as pivot-unselect) ----------

function extractSource(src, marker) {
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `extraction marker not found: ${marker}`);
  let bodyStart;
  if (marker.includes("function")) {
    const parenStart = src.indexOf("(", start);
    let parenDepth = 0;
    let p = parenStart;
    let pState = "code";
    while (p < src.length) {
      const c = src[p];
      if (pState === "code") {
        if (c === "'") pState = "sq";
        else if (c === '"') pState = "dq";
        else if (c === "`") pState = "tpl";
        else if (c === "(") parenDepth++;
        else if (c === ")") { parenDepth--; if (parenDepth === 0) break; }
      } else if (pState === "sq") { if (c === "\\") p++; else if (c === "'") pState = "code"; }
      else if (pState === "dq") { if (c === "\\") p++; else if (c === '"') pState = "code"; }
      else if (pState === "tpl") { if (c === "\\") p++; else if (c === "`") pState = "code"; }
      p++;
    }
    let angleDepth = 0;
    let q = p + 1;
    while (q < src.length) {
      const c = src[q];
      if (c === "<") angleDepth++;
      else if (c === ">") angleDepth--;
      else if (c === "{" && angleDepth === 0) break;
      q++;
    }
    bodyStart = q;
  } else {
    bodyStart = src.indexOf("{", start);
  }
  let i = bodyStart;
  assert.ok(i > start, `no opening brace after: ${marker}`);
  let depth = 0;
  let state = "code";
  const tplStack = [];
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (state === "code") {
      if (c === "/" && n === "/") { state = "line"; i += 2; continue; }
      if (c === "/" && n === "*") { state = "block"; i += 2; continue; }
      if (c === "'") { state = "sq"; i++; continue; }
      if (c === '"') { state = "dq"; i++; continue; }
      if (c === "`") { state = "tpl"; i++; continue; }
      if (c === "{") { depth++; i++; continue; }
      if (c === "}") {
        depth--; i++;
        if (tplStack.length && depth === tplStack[tplStack.length - 1]) { tplStack.pop(); state = "tpl"; continue; }
        if (depth === 0) return src.slice(start, i);
        continue;
      }
      i++; continue;
    }
    if (state === "sq") { if (c === "\\") { i += 2; continue; } if (c === "'") state = "code"; i++; continue; }
    if (state === "dq") { if (c === "\\") { i += 2; continue; } if (c === '"') state = "code"; i++; continue; }
    if (state === "line") { if (c === "\n") state = "code"; i++; continue; }
    if (state === "block") { if (c === "*" && n === "/") { state = "code"; i += 2; continue; } i++; continue; }
    if (state === "tpl") {
      if (c === "\\") { i += 2; continue; }
      if (c === "`") { state = "code"; i++; continue; }
      if (c === "$" && n === "{") { tplStack.push(depth); depth++; state = "code"; i += 2; continue; }
      i++; continue;
    }
  }
  throw new Error(`unterminated extraction: ${marker}`);
}

// ---------- recording fake maps API ----------

function makeFakeMaps() {
  const polygons = [];
  const circles = [];
  const markers = [];
  class FakePolygon {
    constructor(opts) { this.opts = { ...opts }; this.mapValue = opts.map ?? null; polygons.push(this); }
    setMap(m) { this.mapValue = m; }
    setOptions(o) { Object.assign(this.opts, o); }
    setPaths(p) { this.paths = p; }
  }
  class FakeCircle {
    constructor(opts) { this.opts = { ...opts }; this.mapValue = opts.map ?? null; circles.push(this); }
    setMap(m) { this.mapValue = m; }
    setOptions(o) { Object.assign(this.opts, o); }
  }
  class FakeMarker {
    constructor(opts) { this.opts = { ...opts }; this.mapValue = opts.map ?? null; markers.push(this); }
    setMap(m) { this.mapValue = m; }
    setOptions(o) { Object.assign(this.opts, o); }
    setPosition() {}
  }
  const mapsApi = { Polygon: FakePolygon, Circle: FakeCircle, Marker: FakeMarker, SymbolPath: { CIRCLE: 0 } };
  const mapApi = { getBounds: () => null };
  return { mapsApi, mapApi, polygons, circles, markers };
}

// ---------- (a) EXECUTED: the tap/enhance path calls analyze, never mask ----------

test("enhance path (executed): one /api/analyze call, ZERO /api/mask-outline calls, analysis cached on the job", async () => {
  const parts = [
    extractSource(scoutingSrc, "function paths("),
    extractSource(scoutingSrc, "function cornersOf("),
    extractSource(scoutingSrc, "function bboxOf("),
    extractSource(scoutingSrc, "function polygonAreaSqFt("),
    extractSource(scoutingSrc, "async function enhanceTap("),
  ];
  const stripped = stripTypeScriptTypes(parts.join("\n"), { mode: "strip" });

  const calls = [];
  const roof = {
    areaSqFt: 1792, squares: 17.92, segments: 11, averagePitchRatio: "6.5/12", averagePitchDegrees: 28.6,
    segmentStats: [{ areaMeters2: 166.5, pitchDegrees: 28.6 }],
    buildingInsights: { fake: true },
  };
  const spyFetch = async (url, init = {}) => {
    calls.push(String(url));
    if (String(url) === "/api/analyze") {
      return { ok: true, status: 200, json: async () => ({ address: "1 Panel Way", location: { latitude: 34.1, longitude: -84.2 }, roof, materials: { wastePercent: 18 } }) };
    }
    if (String(url) === "/api/mask-outline") {
      return { ok: true, status: 200, json: async () => ({ ok: true, source: "test", components: [{ outer: [{ lat: 34.1, lng: -84.2 }, { lat: 34.101, lng: -84.2 }, { lat: 34.101, lng: -84.199 }, { lat: 34.1, lng: -84.199 }], holes: [] }], groundAreaSqFt: 1000, pixelSizeMeters: 1, vertices: 4 }) };
    }
    throw new Error(`unexpected fetch in enhance test: ${url}`);
  };

  const fake = makeFakeMaps();
  const job = {
    id: "job-enhance-1",
    address: "1 Panel Way",
    bounds: { sw: { latitude: 34.0998, longitude: -84.2002 }, ne: { latitude: 34.1002, longitude: -84.1998 } },
    polygon: { setPaths() {}, setOptions() {}, setMap() {} },
  };
  const jobsRef = { current: [job] };
  const updates = [];
  const factory = new Function(
    "fetch", "jobsRef", "adjustingIdRef", "update", "maps",
    `${stripped}\nreturn { enhanceTap };`,
  );
  const fns = factory(spyFetch, jobsRef, { current: null }, (id, patch) => updates.push({ id, patch }), { current: fake.mapsApi });

  await fns.enhanceTap(job.id, job.address, undefined);

  const analyzeCalls = calls.filter((u) => u === "/api/analyze");
  const maskCalls = calls.filter((u) => u === "/api/mask-outline");
  assert.equal(analyzeCalls.length, 1, "the enhance path must still perform its /api/analyze call (measurement path unchanged)");
  assert.equal(maskCalls.length, 0, "the tap/enhance path must perform ZERO /api/mask-outline calls — the outline was display-only and is removed");
  assert.ok(job.tapAnalysis, "the analysis must still be cached on the job for create() to reuse");
  assert.equal(job.tapAnalysis.roof, roof, "the cached analysis is the analyze response, untouched");
});

// ---------- (b) SOURCE-LEVEL: no polygon rendering path remains in ScoutingMap ----------

test("no outline rendering path remains (source-level): no Polygon construction, no mask-outline reference, no polygon assignment", () => {
  assert.doesNotMatch(scoutingSrc, /new maps\.current\.Polygon/, "ScoutingMap must never construct a Google Maps Polygon (selection, mask swap, and history polygons are all removed)");
  assert.doesNotMatch(scoutingSrc, /\/api\/mask-outline/, "ScoutingMap must not reference the mask-outline endpoint anywhere (tap path and create path alike)");
  assert.doesNotMatch(scoutingSrc, /update\(item\.id,\{polygon/, "no job update may assign a polygon overlay object");
  assert.doesNotMatch(scoutingSrc, /function draw\(item:Job\)/, "the draw() polygon painter is removed");
});

// ---------- (c) EXECUTED: saved history renders markers, not polygons, in service color ----------

function makeHistoryClient(entries, selectedId = null) {
  const parts = [
    extractSource(scoutingSrc, "function canvassColor("),
    extractSource(scoutingSrc, "function scoutColor("),
    extractSource(scoutingSrc, "function paths("),
    extractSource(scoutingSrc, "function cornersOf("),
    extractSource(scoutingSrc, "function filteredHistory("),
    extractSource(scoutingSrc, "function updateHistoryCount("),
    extractSource(scoutingSrc, "function drawHistory("),
  ];
  const stripped = stripTypeScriptTypes(parts.join("\n"), { mode: "strip" });
  const fake = makeFakeMaps();
  const factory = new Function(
    "map", "maps", "historyMarkers", "scoutingHistoryRef", "historyFilterRef", "selectedSavedIdRef", "setHistoryInView",
    `${stripped}\nreturn { drawHistory };`,
  );
  const fns = factory(
    { current: fake.mapApi }, { current: fake.mapsApi }, { current: [] },
    { current: entries }, { current: "all" }, { current: selectedId }, () => {},
  );
  return { fns, fake };
}

const BOX = { sw: { latitude: 34.0998, longitude: -84.2002 }, ne: { latitude: 34.1002, longitude: -84.1998 } };

test("saved history (executed): a serviced saved property WITH stored bounds renders a circle marker in its service color — never a polygon", () => {
  const entry = { id: "prop-1", customerId: null, address: "6080 Pattingham Drive, Roswell, GA", latitude: 34.1, longitude: -84.2, scoutStatus: "prospect", canvassService: "re-roof", roofBounds: BOX };
  const { fns, fake } = makeHistoryClient([entry]);
  fns.drawHistory();
  assert.equal(fake.polygons.length, 0, "saved-history rendering must construct ZERO polygons, even when stored roof bounds exist");
  assert.ok(fake.circles.length >= 1, "the saved property must render as a circle marker at its coordinates");
  assert.equal(fake.circles[0].opts.fillColor, "#2f7bff", "the circle marker takes the canvass service color (re-roof blue)");
  assert.deepEqual(fake.circles[0].opts.center, { lat: 34.1, lng: -84.2 }, "the marker sits at the property's coordinates from the feed");
  assert.ok(fake.markers.length >= 1, "a map marker accompanies the circle");
  assert.equal(fake.markers[0].opts.icon.fillColor, "#2f7bff", "the marker pin takes the service color");
});

test("saved history (executed): an unserviced saved property renders in the plain unselected color", () => {
  const entry = { id: "prop-2", customerId: null, address: "1 Plain Way", latitude: 34.11, longitude: -84.21, scoutStatus: "prospect", canvassService: null, roofBounds: BOX };
  const { fns, fake } = makeHistoryClient([entry]);
  fns.drawHistory();
  assert.equal(fake.polygons.length, 0, "no polygons for unserviced saves either");
  assert.equal(fake.circles[0].opts.fillColor, "#36d67a", "unserviced saves keep the plain unselected color");
});

// ---------- (d) CSS-LEVEL: the saved panel carries its own viewport max-height + internal scroll ----------

test("Issue A (CSS-level): .saved-canvass-card carries a viewport-relative max-height and overflow-y; Unselect sits inside that scroll container after Change Service (DOM order)", () => {
  // Find every rule whose selector targets the saved panel class.
  const rules = [...cssSrc.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ selector: m[1].trim(), body: m[2] }))
    .filter((r) => r.selector.includes("saved-canvass-card"));
  assert.ok(rules.length >= 1, "a .saved-canvass-card rule must exist");
  const panelRule = rules.find((r) => /max-height\s*:/.test(r.body) && /overflow-y\s*:\s*(auto|scroll)/.test(r.body));
  assert.ok(panelRule, "the saved panel needs its OWN rule with a max-height AND overflow-y (auto|scroll) — pre-fix the class declares neither and inherits the aside's 27vh cap");
  assert.match(panelRule.body, /max-height\s*:\s*calc\(100d?vh\s*-/, "the panel max-height must be viewport-relative (calc(100vh/100dvh - …)) so the whole panel fits above the footer on a phone");
  assert.doesNotMatch(panelRule.body, /27vh|36vh/, "the panel must not keep the job-list aside's 27vh/36vh cap that clipped it");

  // The footer clearance the panel anchors against (pre-existing aside rule).
  assert.match(cssSrc, /\.scouting-modal>aside\{[^}]*bottom:calc\(70px/, "the panel stays anchored above the modal footer");

  // DOM order: inside the savedPanel aside, Change Service precedes Unselect,
  // and Unselect is inside the same aside element (the scroll container).
  const panelStart = scoutingSrc.indexOf("{savedPanel&&<aside className=\"saved-canvass-card\">");
  assert.ok(panelStart >= 0, "the saved panel aside must exist");
  const panelEnd = scoutingSrc.indexOf("</aside>}", panelStart);
  assert.ok(panelEnd > panelStart, "the saved panel aside must close");
  const panelJsx = scoutingSrc.slice(panelStart, panelEnd);
  const changeIdx = panelJsx.indexOf("Change service");
  const unselectIdx = panelJsx.indexOf("void unselectSaved(savedPanel)");
  assert.ok(changeIdx >= 0, "the panel contains the Change Service menu");
  assert.ok(unselectIdx > changeIdx, "Unselect renders inside the panel's scroll container, after Change Service — with the panel's own max-height + overflow-y it is reachable");
});

// ---------- (e) SOURCE-LEVEL: polygon-area footprint readout and the dead adjust UI are gone ----------

test("footprint readout removed (source-level): no polygon-area sq ft / squares readout, no extra-sections note, no Adjust overlay UI", () => {
  assert.doesNotMatch(scoutingSrc, /scouting-footprint/, "the polygon-area footprint readout is removed (its numbers came from the drawn polygon)");
  assert.doesNotMatch(scoutingSrc, /Footprint ≈/, "no 'Footprint ≈' readout remains on the job card");
  assert.doesNotMatch(scoutingSrc, /scouting-extra-sections/, "the outline-derived '+N more roof sections' note is removed with the outline");
  assert.doesNotMatch(scoutingSrc, /Adjust overlay/, "the outline-editing entry point is removed — there is no outline to adjust");
  assert.doesNotMatch(scoutingSrc, /scouting-card-actions/, "the adjust actions block is removed from the job card");
});

// ---------- guards: the selection visual that REMAINS is intact ----------

test("selection visual guards: the tap marker disc is still created on select and recolored on service pick", () => {
  assert.match(scoutingSrc, /new maps\.current\.Circle\(\{map:map\.current,center:\{lat:point\.latitude,lng:point\.longitude\},radius:7/, "select() still drops the tap marker disc");
  assert.match(scoutingSrc, /item\.marker\?\.setOptions\(\{fillColor:canvassColor\(paid\),strokeColor:canvassColor\(paid\)\}\)/, "picking a service still recolors the tap marker disc");
  assert.match(scoutingSrc, /strokeColor:"#ffef18"/, "the unselected marker keeps its yellow stroke");
});
