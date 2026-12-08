import test from "node:test";
import assert from "node:assert/strict";
import { register, stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Executed UNSELECT coverage (Nov 16, 2026) — coordinator-authored.
//
// Fernando's field report (production 3aacdc5, 13:20 ET): tap a house, pick
// Re-Roof, tap Unselect — "it still keep it blue". Diagnosis, from the code:
// the Unselect button calls remove(id), which only drops the in-session job
// (polygon/marker off the map, job filtered out of state). It NEVER clears
// the persisted canvass_service, NEVER supersedes the unsent draft, and
// NEVER updates the persisted history entry — so drawHistory() repaints the
// house from the server record in its service color (blue), forever. The
// saved-house panel (savedPanel) has no unselect affordance at all. The
// server is NOT the gap: PATCH /api/properties already accepts
// canvassService: null (proven by the last test, which passes pre-fix).
//
// These tests execute the REAL extracted client functions against the REAL
// route handlers (same harness pattern as pivot-field-fix.test.mjs),
// including the REAL drawHistory() against a fake maps API so the PAINTED
// color is executed evidence, not inference. The handler under test is
// whatever the Unselect button calls: pre-fix that is remove(); post-fix it
// is unselectJob(). On the pre-fix code the behavioral tests fail exactly
// where Fernando's report says they should: the persisted service survives.
//
// Disclosed stubs: identical to pivot-field-fix (modeled React state, preset
// bounds/tapAnalysis, canned paid/external boundaries with the Tier B field
// shape: record null + footprintPlanSqft). The maps API is a recording fake
// (Polygon/Circle/Marker constructors capture their options).

register("./flow-harness/loader.mjs", import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { env } = await import("cloudflare:workers");
const { makeFakeD1 } = await import("./flow-harness/fake-d1.mjs");
env.DB = makeFakeD1();
env.DB.__exec(readFileSync(path.join(root, "drizzle", "0000_roofmax_estimate_engine.sql"), "utf8"));

const propertiesRoute = await import("../app/api/properties/route.ts");
const estimatesRoute = await import("../app/api/estimates/route.ts");
const flow = await import("../app/canvass-flow.ts");
const comparisonModule = await import("../app/measurement-comparison.ts");
const orientedModule = await import("../app/roof-footprint-oriented.ts");
const unionModule = await import("../app/roof-footprint-union.ts");

const USER = "unselect-user-1";

// ---------- source extraction (same extractor as pivot-field-fix) ----------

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

function extractOptional(src, marker) {
  try {
    return extractSource(src, marker);
  } catch {
    return null;
  }
}

const scoutingSrc = readFileSync(path.join(root, "app", "ScoutingMap.tsx"), "utf8");
const flowSrc = readFileSync(path.join(root, "app", "canvass-flow.ts"), "utf8");

const extractedParts = [
  extractSource(scoutingSrc, "function canvassColor("),
  extractSource(scoutingSrc, "function scoutColor("),
  extractSource(scoutingSrc, "function normalizeAddress("),
  extractSource(scoutingSrc, "function paths("),
  extractSource(scoutingSrc, "function cornersOf("),
  extractSource(scoutingSrc, "function bboxOf("),
  extractSource(scoutingSrc, "function polygonAreaSqFt("),
  extractSource(scoutingSrc, "function mergeScoutingHistory("),
  extractSource(scoutingSrc, "const SERVICE_LABELS"),
  extractSource(scoutingSrc, "function remove("),
  extractSource(scoutingSrc, "function filteredHistory("),
  extractSource(scoutingSrc, "function updateHistoryCount("),
  extractSource(scoutingSrc, "function drawHistory("),
  extractSource(scoutingSrc, "async function create("),
  extractSource(scoutingSrc, "async function persistCanvass("),
  extractSource(scoutingSrc, "async function buildDraft("),
  extractSource(scoutingSrc, "async function runPipeline("),
  extractSource(scoutingSrc, "async function pickJobService("),
  extractSource(scoutingSrc, "async function pickSavedService("),
];
const unselectJobSrc = extractOptional(scoutingSrc, "async function unselectJob(");
const unselectSavedSrc = extractOptional(scoutingSrc, "async function unselectSaved(");
if (unselectJobSrc) extractedParts.push(unselectJobSrc);
if (unselectSavedSrc) extractedParts.push(unselectSavedSrc);
const extracted = extractedParts.join("\n");

// ---------- HTTP adapter: real routes + canned external boundaries ----------

function makeRequest(url, method, body) {
  return {
    headers: new Headers({
      "oai-authenticated-user-id": USER,
      "content-type": "application/json",
    }),
    nextUrl: new URL("http://unselect.test" + url),
    url: "http://unselect.test" + url,
    method,
    json: async () => body ?? {},
  };
}

const TAP_ROOF = {
  areaSqFt: 1792,
  squares: 17.92,
  orderAreaSqFt: 2115,
  segments: 11,
  averagePitchRatio: "6.5/12",
  averagePitchDegrees: 28.6,
  imageryQuality: "HIGH",
  segmentStats: [{ areaMeters2: 166.5, pitchDegrees: 28.6 }],
};

const PAID_PATHS = ["/api/analyze", "/api/property-records", "/api/tracerfy", "/api/scouting/reverse-geocode", "/api/mask-outline"];

function makeAdapter(calls, gate) {
  return async function adapter(url, init = {}) {
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const parsed = new URL("http://unselect.test" + url);
    const pathname = parsed.pathname;
    calls.push({ method, url, body });

    if (init.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    if (gate.failNextPropertiesPatch && pathname === "/api/properties" && method === "PATCH") {
      gate.failNextPropertiesPatch = false;
      return { ok: false, status: 500, json: async () => ({ error: "storage unavailable (test)" }) };
    }

    if (gate.armed && pathname === "/api/estimates" && method === "POST") {
      gate.armed = false;
      await new Promise((resolve, reject) => {
        gate.release = resolve;
        if (init.signal) {
          init.signal.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          }, { once: true });
        }
      });
    }

    const req = makeRequest(url, method, body);
    let res;
    if (pathname === "/api/properties" && method === "PATCH") res = await propertiesRoute.PATCH(req);
    else if (pathname === "/api/properties" && method === "POST") res = await propertiesRoute.POST(req);
    else if (pathname === "/api/properties" && method === "GET") res = await propertiesRoute.GET(req);
    else if (pathname === "/api/estimates" && method === "GET") res = await estimatesRoute.GET(req);
    else if (pathname === "/api/estimates" && method === "POST") res = await estimatesRoute.POST(req);
    else if (pathname === "/api/estimates" && method === "PATCH") res = await estimatesRoute.PATCH(req);
    else if (pathname === "/api/analyze") {
      return { ok: true, status: 200, json: async () => ({ address: body?.address, location: { latitude: 33.9217, longitude: -84.338 }, roof: TAP_ROOF, materials: { wastePercent: 18 } }) };
    } else if (pathname === "/api/property-records") {
      return { ok: true, status: 200, json: async () => ({ status: "ok", record: null, footprintPlanSqft: 1916, provenance: null }) };
    } else if (pathname === "/api/tracerfy") {
      return { ok: true, status: 200, json: async () => ({ customer: { displayName: "Field Owner" } }) };
    } else if (pathname === "/api/scouting/reverse-geocode") {
      return { ok: true, status: 200, json: async () => ({ address: body?.address || "", roofBounds: null, segmentBounds: null, segmentStats: null }) };
    } else {
      throw new Error(`Unhandled adapter route: ${method} ${pathname}`);
    }
    return { ok: res.status >= 200 && res.status < 300, status: res.status, json: async () => res.json() };
  };
}

// ---------- recording fake maps API (for executed drawHistory) ----------

function makeFakeMaps() {
  const polygons = [];
  const circles = [];
  class FakePolygon {
    constructor(opts) { this.opts = { ...opts }; this.mapValue = opts.map ?? null; polygons.push(this); }
    setMap(m) { this.mapValue = m; }
    setOptions(o) { Object.assign(this.opts, o); }
  }
  class FakeCircle {
    constructor(opts) { this.opts = { ...opts }; this.mapValue = opts.map ?? null; circles.push(this); }
    setMap(m) { this.mapValue = m; }
    setOptions(o) { Object.assign(this.opts, o); }
  }
  class FakeMarker {
    constructor(opts) { this.opts = { ...opts }; this.mapValue = opts.map ?? null; }
    setMap(m) { this.mapValue = m; }
    setOptions(o) { Object.assign(this.opts, o); }
    setPosition() {}
  }
  const mapsApi = { Polygon: FakePolygon, Circle: FakeCircle, Marker: FakeMarker, SymbolPath: { CIRCLE: 0 } };
  const mapApi = { getBounds: () => null };
  return { mapsApi, mapApi, polygons, circles };
}

function fakeOverlay() {
  return {
    opts: {},
    mapValue: "map",
    setMap(m) { this.mapValue = m; },
    setOptions(o) { Object.assign(this.opts, o); },
  };
}

// ---------- client factory ----------

const PRICING_CONFIG = { wastePercent: 18, materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };

function makeClient() {
  const calls = [];
  const gate = { armed: false, release: null, failNextPropertiesPatch: false };
  const adapter = makeAdapter(calls, gate);
  const fake = makeFakeMaps();

  const state = { jobs: [] };
  const jobsRef = { current: state.jobs };
  const syncJobs = () => { jobsRef.current = state.jobs; };
  const update = (id, patch) => { state.jobs = state.jobs.map((item) => (item.id === id ? { ...item, ...patch } : item)); syncJobs(); };
  const setJobs = (fn) => { state.jobs = typeof fn === "function" ? fn(state.jobs) : fn; syncJobs(); };

  const history = { list: [] };
  const scoutingHistoryRef = { current: history.list };
  const setPersistedScouting = (fn) => {
    history.list = typeof fn === "function" ? fn(history.list) : fn;
    scoutingHistoryRef.current = history.list;
  };
  const setHistory = (list) => setPersistedScouting(() => list);

  const ui = { savedPanel: null, savedMenu: null, selectedSavedId: null, mapError: "" };
  const savedPanelRef = { current: null };
  const setSavedPanel = (value) => { ui.savedPanel = value; savedPanelRef.current = value; };
  const setSavedMenu = (value) => { ui.savedMenu = value; };
  const setSelectedSavedId = (value) => { ui.selectedSavedId = value; };
  const setMapError = (value) => { ui.mapError = value; };

  const deps = { fetchFn: adapter, userId: USER };
  const stripped = stripTypeScriptTypes(extracted, { mode: "strip" });
  const factory = new Function(
    "fetch", "beginRun", "invalidateRun", "isCurrentRun", "persistCanvassService", "clearCanvassService", "supersedeUnsentDrafts",
    "fetchPropertyEstimates", "canvassLockMessage",
    "computeComparison", "defaultQuote", "quoteFor", "wasteForService",
    "jobsRef", "update", "setJobs", "userIdRef", "adjustingIdRef", "exitAdjust", "ensureAddress",
    "draw", "enhanceTap", "focusJob", "loadSavedScouting", "onCreated", "setPersistedScouting",
    "scoutingHistoryRef", "savedPropertiesRef", "historyFilterRef", "selectedSavedIdRef", "savedPanelRef",
    "setSavedMenu", "setSelectedSavedId", "setSavedPanel", "setMapError", "setHistoryInView",
    "map", "maps", "historyMarkers", "pricingConfig",
    "defaultBounds", "sameFootprint",
    "orientedFootprintFromStats", "segmentBoxesFromStats", "unionRoofOutline",
    `${stripped}\nreturn { create, persistCanvass, buildDraft, runPipeline, pickJobService, pickSavedService, remove, drawHistory, unselectJob: typeof unselectJob !== "undefined" ? unselectJob : null, unselectSaved: typeof unselectSaved !== "undefined" ? unselectSaved : null };`,
  );
  const fns = factory(
    adapter,
    flow.beginRun, flow.invalidateRun, flow.isCurrentRun,
    (d, pid, svc) => flow.persistCanvassService({ ...deps, ...d }, pid, svc),
    flow.clearCanvassService ? (d, pid) => flow.clearCanvassService({ ...deps, ...d }, pid) : async () => false,
    (d, pid) => flow.supersedeUnsentDrafts({ ...deps, ...d }, pid),
    (d, pid) => flow.fetchPropertyEstimates({ ...deps, ...d }, pid),
    flow.canvassLockMessage,
    comparisonModule.computeComparison, comparisonModule.defaultQuote, comparisonModule.quoteFor, comparisonModule.wasteForService,
    jobsRef, update, setJobs,
    { current: USER }, { current: null },
    () => {}, async () => true, () => {}, async () => {}, () => {}, async () => {}, () => {},
    setPersistedScouting,
    scoutingHistoryRef, { current: [] }, { current: "all" }, { current: null }, savedPanelRef,
    setSavedMenu, setSelectedSavedId, setSavedPanel, setMapError, () => {},
    { current: fake.mapApi }, { current: fake.mapsApi }, { current: [] },
    PRICING_CONFIG,
    () => null, () => false,
    orientedModule.orientedFootprintFromStats, unionModule.segmentBoxesFromStats, unionModule.unionRoofOutline,
  );
  return { fns, state, jobsRef, calls, gate, adapter, history, setHistory, ui, savedPanelRef, setSavedPanel, fake };
}

// The Unselect button's handler: post-fix unselectJob; pre-fix remove().
function unselectHandler(client) {
  return client.fns.unselectJob ?? (async (item) => client.fns.remove(item.id));
}

let seq = 0;
function nextLatLng() {
  seq += 1;
  return { lat: 33.9217 + seq * 0.01, lng: -84.338 - seq * 0.01 };
}

async function seedProperty(client, service) {
  const { lat, lng } = nextLatLng();
  const address = `${2100 + seq} Unselect Way, Conley, GA 30288`;
  const res = await client.adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({ action: "canvassMark", address, latitude: lat, longitude: lng, canvassService: service, scoutedAt: new Date().toISOString() }),
  });
  const body = await res.json();
  assert.ok(body.property?.id, "canvassMark must create the property");
  return { propertyId: body.property.id, address, lat, lng };
}

async function seedDraft(client, propertyId, address, service) {
  const res = await client.adapter("/api/estimates", {
    method: "POST",
    body: JSON.stringify({
      propertyId,
      propertyAddress: address,
      customerName: "Field Owner",
      measurement: {
        areaSqFt: 1792, wastePercent: 18, averagePitchRatio: "6.5/12", segments: 11,
        pivot: { service, bindingSource: "solar", provenance: null, blueBasis: null, pitchAssumed: false, green: { netSquares: 17.92, totalSquares: 21.15, dollars: 15000 }, blue: null, combined: null },
      },
      finalSellingPrice: 15000,
    }),
  });
  const body = await res.json();
  assert.ok(body.id, "the seed draft must be created");
  return body.id;
}

function savedEntry(propertyId, address, lat, lng, service) {
  return {
    id: propertyId,
    customerId: null,
    address,
    latitude: lat,
    longitude: lng,
    scoutedAt: new Date().toISOString(),
    scoutStatus: "prospect",
    canvassService: service,
    roofBounds: { sw: { latitude: lat - 0.0002, longitude: lng - 0.0002 }, ne: { latitude: lat + 0.0002, longitude: lng + 0.0002 } },
  };
}

function makeJob(overrides) {
  const { lat, lng } = nextLatLng();
  const address = `${2200 + seq} Unselect Way, Conley, GA 30288`;
  return {
    id: `job-unselect-${seq}`,
    latitude: lat,
    longitude: lng,
    scoutedAt: new Date().toISOString(),
    address,
    status: "",
    tone: "selected",
    bounds: { sw: { latitude: lat - 0.0002, longitude: lng - 0.0002 }, ne: { latitude: lat + 0.0002, longitude: lng + 0.0002 } },
    tapAnalysis: { address, location: { latitude: lat, longitude: lng }, roof: TAP_ROOF, materials: { wastePercent: 18 } },
    polygon: fakeOverlay(),
    marker: fakeOverlay(),
    ...overrides,
  };
}

async function persistedService(client, propertyId) {
  const res = await client.adapter(`/api/properties?id=${encodeURIComponent(propertyId)}`, { method: "GET" });
  const body = await res.json();
  return body.property?.canvassService ?? null;
}

async function waitFor(fn, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
}

const depsFor = (adapter) => ({ fetchFn: adapter, userId: USER });

// ---------- T0: the wiring exists (post-fix) ----------

test("unselect wiring: the job card and the saved panel both call a real unselect handler", () => {
  assert.ok(unselectJobSrc, "ScoutingMap.tsx must define unselectJob(item) — the job card's Unselect handler");
  assert.ok(unselectSavedSrc, "ScoutingMap.tsx must define unselectSaved(saved) — the saved panel's Unselect handler");
  assert.match(scoutingSrc, /void unselectJob\(item\)/, "the job card Unselect button must call unselectJob");
  assert.match(scoutingSrc, /void unselectSaved\(savedPanel\)/, "the saved panel must offer Unselect via unselectSaved");
  assert.ok(extractOptional(flowSrc, "export async function clearCanvassService("), "canvass-flow.ts must export clearCanvassService");
});

// ---------- T1: the field reproduction — settled job unselect ----------

test("unselect (job card): clears the persisted service, supersedes the unsent draft, resets the job, repaints unselected", async () => {
  const client = makeClient();
  const { propertyId, address, lat, lng } = await seedProperty(client, "re-roof");
  const draftId = await seedDraft(client, propertyId, address, "re-roof");
  const entry = savedEntry(propertyId, address, lat, lng, "re-roof");
  client.setHistory([entry]);
  const job = makeJob({ address, latitude: lat, longitude: lng, propertyId, canvassService: "re-roof", draftEstimateId: draftId, status: "Re-Roof · draft ready" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  // Sanity: before unselect, the history painter colors this house BLUE.
  // Nov 16: saved houses render as circle markers (the drawn outline was
  // removed by the owner's order), so the paint assertions read the halo
  // circle's fill instead of a polygon's.
  client.fns.drawHistory();
  const before = client.fake.circles[client.fake.circles.length - 1];
  assert.equal(before.opts.fillColor, "#2f7bff", "pre-unselect the saved house paints re-roof blue");

  const callMark = client.calls.length;
  await unselectHandler(client)(job);
  const unselectCalls = client.calls.slice(callMark);

  assert.equal(await persistedService(client, propertyId), null, "the persisted canvass_service must be cleared at the source — this is the field failure: remove() never cleared it");
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), propertyId);
  assert.equal(estimates.length, 1);
  assert.equal(estimates[0].status, "SUPERSEDED", "unselect must supersede the unsent draft");

  const after = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(after, "the job returns to its unselected state on the map (it is not discarded)");
  assert.equal(after.canvassService ?? null, null, "the in-session service pick must be cleared");
  assert.equal(after.draftEstimateId ?? null, null, "the job must not point at the superseded draft");
  assert.equal(after.polygon.opts.fillColor, "#ffef18", "the job outline must repaint to the unselected yellow immediately");

  const historyEntry = client.history.list.find((e) => e.id === propertyId);
  assert.equal(historyEntry.canvassService ?? null, null, "the history entry's service must be cleared so the painter cannot resurrect the color");

  client.fns.drawHistory();
  const repainted = client.fake.circles[client.fake.circles.length - 1];
  assert.equal(repainted.opts.fillColor, "#36d67a", "after unselect the saved house paints the plain unselected color — not blue");

  const paid = unselectCalls.filter((c) => PAID_PATHS.some((p) => c.url.startsWith(p)));
  assert.equal(paid.length, 0, "unselect must spend ZERO paid calls (no analyze/records/tracerfy/geocode/mask)");
});

// ---------- T2: saved-house panel unselect ----------

test("unselect (saved panel): clears the persisted service, supersedes the draft, closes the panel, repaints unselected", async () => {
  const client = makeClient();
  const { propertyId, address, lat, lng } = await seedProperty(client, "clean");
  await seedDraft(client, propertyId, address, "clean");
  const entry = savedEntry(propertyId, address, lat, lng, "clean");
  client.setHistory([entry]);
  client.setSavedPanel(entry);

  assert.ok(client.fns.unselectSaved, "the saved panel needs an unselect handler (pre-fix it has none — Close is the only exit)");
  await client.fns.unselectSaved(entry);

  assert.equal(await persistedService(client, propertyId), null, "the persisted canvass_service must be cleared");
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), propertyId);
  assert.equal(estimates.length, 1);
  assert.equal(estimates[0].status, "SUPERSEDED", "the unsent draft must be superseded");
  assert.equal(client.ui.savedPanel, null, "the panel closes after unselect");
  assert.equal(client.history.list.find((e) => e.id === propertyId).canvassService ?? null, null);

  client.fns.drawHistory();
  const repainted = client.fake.circles[client.fake.circles.length - 1];
  assert.equal(repainted.opts.fillColor, "#36d67a", "the house paints unselected — not clean purple");
});

// ---------- T3: No Need is untouchable ----------

test("unselect on a No Need house does nothing — the lock stands, zero calls", async () => {
  const client = makeClient();
  const { propertyId, address, lat, lng } = await seedProperty(client, "no-need");
  const entry = savedEntry(propertyId, address, lat, lng, "no-need");
  client.setHistory([entry]);
  const job = makeJob({ address, latitude: lat, longitude: lng, propertyId, canvassService: "no-need", status: "No Need — locked" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const callMark = client.calls.length;
  await unselectHandler(client)(job);
  assert.equal(client.calls.length, callMark, "unselect on a Red house must make ZERO network calls");
  assert.equal(await persistedService(client, propertyId), "no-need", "the persisted lock must survive unselect");
  const after = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(after, "the locked job must be left in place");
  assert.equal(after.canvassService, "no-need", "the in-session lock must survive unselect");

  if (client.fns.unselectSaved) {
    const mark2 = client.calls.length;
    await client.fns.unselectSaved(entry);
    assert.equal(client.calls.length, mark2, "panel unselect on a Red house must also make zero calls");
    assert.equal(await persistedService(client, propertyId), "no-need");
  }
});

// ---------- T4: a SENT estimate is never altered ----------

test("unselect proceeds but leaves a SENT estimate untouched — the freeze stands", async () => {
  const client = makeClient();
  const { propertyId, address, lat, lng } = await seedProperty(client, "repair");
  const draftId = await seedDraft(client, propertyId, address, "repair");
  const sentRes = await client.adapter("/api/estimates", { method: "PATCH", body: JSON.stringify({ id: draftId, status: "SENT" }) });
  assert.equal(sentRes.status, 200, "setup: the draft transitions to SENT");
  const entry = savedEntry(propertyId, address, lat, lng, "repair");
  client.setHistory([entry]);
  const job = makeJob({ address, latitude: lat, longitude: lng, propertyId, canvassService: "repair", draftEstimateId: draftId });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const callMark = client.calls.length;
  await unselectHandler(client)(job);
  const unselectCalls = client.calls.slice(callMark);

  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), propertyId);
  assert.equal(estimates.length, 1);
  assert.equal(estimates[0].status, "SENT", "the SENT estimate must remain SENT — unselect never alters it");
  const sentPatchAttempts = unselectCalls.filter((c) => c.method === "PATCH" && c.url === "/api/estimates" && String(c.body?.id) === String(draftId));
  assert.equal(sentPatchAttempts.length, 0, "unselect must not even attempt to patch the SENT estimate");
  assert.equal(await persistedService(client, propertyId), null, "the service pick itself is still cleared (implemented behavior: unselect proceeds; the sent record is untouched)");
});

// ---------- T5: re-pick after unselect works end to end ----------

test("re-pick after unselect: the full pipeline runs and lands a live draft for the new service", async () => {
  const client = makeClient();
  const job = makeJob({ canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  // Drive the REAL pipeline from a fresh tap so the property identity is the
  // one create() itself persists (a synthetic pre-seeded property fights the
  // analyze fixture's identity and upserts a second property — harness artifact).
  await client.fns.runPipeline(job, "re-roof");
  const settledJob = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(settledJob?.propertyId, "the first pipeline must persist the property");
  assert.ok(settledJob.draftEstimateId, "the first pipeline must land its draft");
  const propertyId = settledJob.propertyId;
  assert.equal(await persistedService(client, propertyId), "re-roof", "the first pick persists");

  await unselectHandler(client)(settledJob);
  assert.equal(await persistedService(client, propertyId), null, "after unselect the record carries no service");

  const reset = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(reset, "the unselected job stays on the map, ready to be picked again");
  await client.fns.pickJobService(reset, "clean");

  const settled = await waitFor(() => {
    const current = client.jobsRef.current.find((j) => j.id === job.id);
    return current?.draftEstimateId && current.status.includes("draft ready");
  });
  assert.ok(settled, "the re-picked pipeline must settle with a draft");
  assert.equal(await persistedService(client, propertyId), "clean", "the new pick persists");
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), propertyId);
  const live = estimates.filter((e) => e.status !== "SUPERSEDED");
  assert.equal(live.length, 1, "exactly one live draft after re-pick");
  assert.equal(live[0].measurement.pivot.service, "clean", "the live draft belongs to the new service");
});

// ---------- T6: unselect during the in-flight draft POST ----------

test("unselect during the in-flight draft POST: the landing draft is superseded, nothing live survives", async () => {
  const client = makeClient();
  const job = makeJob({ canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  client.gate.armed = true;
  const pipelinePromise = client.fns.runPipeline(job, "re-roof");
  const reachedDraft = await waitFor(() => client.calls.some((c) => c.method === "POST" && c.url === "/api/estimates"));
  assert.ok(reachedDraft, "the pipeline must reach the gated draft POST");

  await unselectHandler(client)(job);
  if (client.gate.release) client.gate.release();
  await pipelinePromise;

  assert.ok(job.propertyId, "create() must have persisted the property");
  assert.equal(await persistedService(client, job.propertyId), null, "the persisted service is cleared even mid-flight");
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), job.propertyId);
  const live = estimates.filter((e) => e.status !== "SUPERSEDED");
  assert.equal(live.length, 0, "a draft that lands after unselect must be superseded — no live draft may survive an unselect");
  const after = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(after, "the job remains, reset to unselected");
  assert.equal(after.canvassService ?? null, null);
  assert.equal(after.draftEstimateId ?? null, null, "the job must not point at the superseded draft");
});

// ---------- T7: a failed clear is retryable, never silent ----------

test("unselect with a failing clear PATCH keeps the job with a retry message; the retry completes the unselect", async () => {
  const client = makeClient();
  const { propertyId, address, lat, lng } = await seedProperty(client, "re-roof");
  await seedDraft(client, propertyId, address, "re-roof");
  const entry = savedEntry(propertyId, address, lat, lng, "re-roof");
  client.setHistory([entry]);
  const job = makeJob({ address, latitude: lat, longitude: lng, propertyId, canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  client.gate.failNextPropertiesPatch = true;
  await unselectHandler(client)(job);

  const stuck = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(stuck, "a failed clear must not discard the job");
  assert.match(stuck.status, /could not be saved/i, "the failure must surface on the card as a retry instruction");
  assert.equal(await persistedService(client, propertyId), "re-roof", "the persisted service survives the failed clear");

  await unselectHandler(client)(stuck);
  assert.equal(await persistedService(client, propertyId), null, "the retry clears the persisted service");
  const after = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(after.canvassService ?? null, null, "the retry completes the unselect");
});

// ---------- T8: the server already accepts the clear (guard) ----------

test("server guard: PATCH /api/properties already accepts canvassService null and clears it", async () => {
  const client = makeClient();
  const { propertyId } = await seedProperty(client, "repair");
  const res = await client.adapter("/api/properties", { method: "PATCH", body: JSON.stringify({ id: propertyId, canvassService: null }) });
  assert.equal(res.status, 200, "the PATCH must accept an explicit null");
  assert.equal(await persistedService(client, propertyId), null, "the stored service is cleared by the null PATCH — no server change is needed");
});

// ---------- T9: failed-clear retry without any history entry (Codex probe) ----------

test("unselect retry after a failed clear works even with NO history entry — the retry must re-attempt the clear, not discard the job", async () => {
  const client = makeClient();
  const { propertyId, address, lat, lng } = await seedProperty(client, "re-roof");
  await seedDraft(client, propertyId, address, "re-roof");
  // Deliberately NO saved-history entry for this property (history load failed/empty):
  // the retry intent must live on the job itself, never on the history list.
  const job = makeJob({ address, latitude: lat, longitude: lng, propertyId, canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  client.gate.failNextPropertiesPatch = true;
  await unselectHandler(client)(job);

  const stuck = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(stuck, "a failed clear must not discard the job");
  assert.match(stuck.status, /could not be saved/i, "the failure must surface on the card as a retry instruction");
  assert.equal(stuck.canvassService, "re-roof", "the job keeps its pick until the clear actually succeeds — the pick itself is the retry intent");
  assert.equal(await persistedService(client, propertyId), "re-roof", "the persisted service survives the failed clear");

  const mark = client.calls.length;
  await unselectHandler(client)(stuck);
  const retryCalls = client.calls.slice(mark);
  assert.ok(retryCalls.some((c) => c.method === "PATCH" && c.url === "/api/properties"), "the retry must actually re-attempt the clear PATCH (zero network calls = the clear was silently abandoned)");
  assert.equal(await persistedService(client, propertyId), null, "the retry clears the persisted service");
  const after = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(after, "the job stays on the map after the successful retry");
  assert.equal(after.canvassService ?? null, null, "the retry completes the unselect");
});
