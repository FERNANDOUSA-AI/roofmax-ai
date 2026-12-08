import test from "node:test";
import assert from "node:assert/strict";
import { register, stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Executed RESTORATION coverage (Nov 16, 2026) — coordinator-authored.
//
// Fix 1 (forensic-proven): the job card rendered Unselect only when
// tone==="selected"||"error", but every successful pick ends with create()
// setting tone:"saved", and select() checks findJobAt before findSavedAt —
// so in Fernando's flow (tap → pick → pipeline runs → re-tap) Unselect was
// rendered NOWHERE. The fix gates the button on jobCardShowsUnselect(item),
// which adds exactly the saved-with-service case.
//
// Fix 2: the pivot panels contained no route to the CRM record. Both the job
// card and the saved panel gain an OPEN RECORD button that calls the SAME
// handler double-tap uses — openExisting(point) — with the SAME argument
// shape (a {latitude, longitude} point). The handler itself and everything
// inside the record are untouched.
//
// Fix 3 (diagnosis in roofmax-ai-study/restoration/round-log.md): the Blue
// (records) figure is null whenever the records lookup returns neither a
// Tier A record (registry: Forsyth County only) nor a Tier B footprint; the
// job card then degraded Blue to a bare "— / No record found", and the saved
// panel rendered its figure lines only when a rehydrated draft pivot existed
// (otherwise NO lines at all), with a bare "Records: —" when blue was null.
// The fix is display-only: the saved panel always renders its three lines via
// savedFigureText(figure) → figures or the literal "Unavailable", and the
// job card's Blue unavailable state says "Unavailable — no record found".
//
// Honesty labels: JSX cannot execute in this harness. The render CONDITIONS
// and figure TEXT are executed via the extracted pure helpers
// (jobCardShowsUnselect, savedFigureText); the full flow (pick → pipeline →
// re-tap → unselect; pipeline → draft → rehydration) executes the REAL
// extracted functions against the REAL route handlers with a fake D1; the
// OPEN RECORD handler (openExisting → onOpenRecord) executes for real. The
// button→handler wiring inside the JSX is asserted at source level (R0/R8),
// as in prior rounds. Disclosed stubs: identical to pivot-unselect (modeled
// React state, preset bounds/tapAnalysis, canned paid/external boundaries;
// the records boundary is switchable: tierA / tierB / none).

register("./flow-harness/loader.mjs", import.meta.url);

// focusJob schedules a scrollIntoView via window.setTimeout; the callback
// never fires under this stub, so document is never evaluated.
globalThis.window = { setTimeout: () => 0 };
globalThis.document = { getElementById: () => null };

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

const USER = "restoration-user-1";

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
  extractSource(scoutingSrc, "function pointInRing("),
  extractSource(scoutingSrc, "function jobCorners("),
  extractSource(scoutingSrc, "function findJobAt("),
  extractSource(scoutingSrc, "function findSavedAt("),
  extractSource(scoutingSrc, "function focusJob("),
  extractSource(scoutingSrc, "async function select("),
  extractSource(scoutingSrc, "async function create("),
  extractSource(scoutingSrc, "async function persistCanvass("),
  extractSource(scoutingSrc, "async function buildDraft("),
  extractSource(scoutingSrc, "async function runPipeline("),
  extractSource(scoutingSrc, "async function pickJobService("),
  extractSource(scoutingSrc, "async function pickSavedService("),
  extractSource(scoutingSrc, "async function unselectJob("),
  extractSource(scoutingSrc, "async function unselectSaved("),
  extractSource(scoutingSrc, "async function loadSavedFigures("),
  extractSource(scoutingSrc, "async function openExisting("),
];
const showsUnselectSrc = extractOptional(scoutingSrc, "function jobCardShowsUnselect(");
const savedFigureTextSrc = extractOptional(scoutingSrc, "function savedFigureText(");
if (showsUnselectSrc) extractedParts.push(showsUnselectSrc);
if (savedFigureTextSrc) extractedParts.push(savedFigureTextSrc);
const extracted = extractedParts.join("\n");

// ---------- HTTP adapter: real routes + canned external boundaries ----------

function makeRequest(url, method, body) {
  return {
    headers: new Headers({
      "oai-authenticated-user-id": USER,
      "content-type": "application/json",
    }),
    nextUrl: new URL("http://restoration.test" + url),
    url: "http://restoration.test" + url,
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

const RECORDS_BY_MODE = {
  tierA: {
    status: "ok",
    record: { buildingSizeSqft: 3524, stories: 2, hasGarage: true },
    footprintPlanSqft: null,
    provenance: { tier: "county-gis", source: "Forsyth County GA Tax Parcel (ArcGIS REST)", countyFips: "13117", parcelId: "190 095", buildingSizeSqft: 3524, stories: 2, hasGarage: true, yearBuilt: 2014, footprintSqft: null, fetchedAt: "2026-11-16T00:00:00.000Z" },
  },
  tierB: { status: "ok", record: null, footprintPlanSqft: 1916, provenance: null },
  none: { status: "ok", record: null, footprintPlanSqft: null, provenance: null },
};

function makeAdapter(calls, gate) {
  return async function adapter(url, init = {}) {
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const parsed = new URL("http://restoration.test" + url);
    const pathname = parsed.pathname;
    calls.push({ method, url, body });

    if (init.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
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
      return { ok: true, status: 200, json: async () => RECORDS_BY_MODE[gate.recordsMode] };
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
  const gate = { recordsMode: "tierB" };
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

  const savedPropsRef = { current: [] };
  const figuresStore = { value: {} };
  const setSavedFigures = (fn) => { figuresStore.value = typeof fn === "function" ? fn(figuresStore.value) : fn; };

  const recordOpens = [];
  const onOpenRecord = (record) => { recordOpens.push(record); };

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
    "draw", "enhanceTap", "loadSavedScouting", "onCreated", "setPersistedScouting",
    "scoutingHistoryRef", "savedPropertiesRef", "historyFilterRef", "selectedSavedIdRef", "savedPanelRef",
    "setSavedMenu", "setSelectedSavedId", "setSavedPanel", "setMapError", "setHistoryInView",
    "map", "maps", "historyMarkers", "pricingConfig",
    "defaultBounds", "sameFootprint",
    "orientedFootprintFromStats", "segmentBoxesFromStats", "unionRoofOutline",
    "frameJob", "focusSaved", "onOpenRecord", "figuresFromPivot", "setSavedFigures",
    `${stripped}\nreturn { create, persistCanvass, buildDraft, runPipeline, pickJobService, pickSavedService, remove, drawHistory, unselectJob, unselectSaved, findJobAt, findSavedAt, focusJob, select, openExisting, loadSavedFigures, jobCardShowsUnselect: typeof jobCardShowsUnselect !== "undefined" ? jobCardShowsUnselect : null, savedFigureText: typeof savedFigureText !== "undefined" ? savedFigureText : null };`,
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
    () => {}, async () => true, () => {}, async () => {}, () => {}, () => {},
    setPersistedScouting,
    scoutingHistoryRef, savedPropsRef, { current: "all" }, { current: null }, savedPanelRef,
    setSavedMenu, setSelectedSavedId, setSavedPanel, setMapError, () => {},
    { current: fake.mapApi }, { current: fake.mapsApi }, { current: [] },
    PRICING_CONFIG,
    () => null, () => false,
    orientedModule.orientedFootprintFromStats, unionModule.segmentBoxesFromStats, unionModule.unionRoofOutline,
    () => {}, () => {}, onOpenRecord, flow.figuresFromPivot, setSavedFigures,
  );
  return { fns, state, jobsRef, calls, gate, adapter, history, setHistory, savedPropsRef, figuresStore, recordOpens, ui, savedPanelRef, setSavedPanel, fake };
}

let seq = 0;
function nextLatLng() {
  seq += 1;
  return { lat: 33.9217 + seq * 0.01, lng: -84.338 - seq * 0.01 };
}

async function seedProperty(client, service) {
  const { lat, lng } = nextLatLng();
  const address = `${2300 + seq} Restoration Way, Conley, GA 30288`;
  const res = await client.adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({ action: "canvassMark", address, latitude: lat, longitude: lng, canvassService: service, scoutedAt: new Date().toISOString() }),
  });
  const body = await res.json();
  assert.ok(body.property?.id, "canvassMark must create the property");
  return { propertyId: body.property.id, address, lat, lng };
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
  const address = `${2400 + seq} Restoration Way, Conley, GA 30288`;
  return {
    id: `job-restoration-${seq}`,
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

async function settlePick(client, job, service) {
  await client.fns.pickJobService(job, service);
  const settled = await waitFor(() => {
    const current = client.jobsRef.current.find((j) => j.id === job.id);
    return current?.tone === "saved" && current?.draftEstimateId && current.status.includes("draft ready");
  });
  assert.ok(settled, "the pipeline must settle: tone saved, property persisted, draft landed");
  return client.jobsRef.current.find((j) => j.id === job.id);
}

// ---------- R0 (SOURCE-LEVEL): wiring of all three fixes ----------

test("restoration R0 (source-level): helpers exist and both panels are wired", () => {
  assert.ok(showsUnselectSrc, "jobCardShowsUnselect helper must exist in ScoutingMap.tsx");
  assert.ok(savedFigureTextSrc, "savedFigureText helper must exist in ScoutingMap.tsx");

  // Fix 1: the job card's Unselect is gated on the helper, not the old tone pair.
  assert.match(scoutingSrc, /\(jobCardShowsUnselect\(item\)\)&&<button onClick=\{\(\)=>void unselectJob\(item\)\}>Unselect<\/button>/,
    "job card Unselect must render when jobCardShowsUnselect(item) is true");
  assert.ok(!scoutingSrc.includes('(item.tone==="selected"||item.tone==="error")&&<button onClick={()=>void unselectJob(item)}>'),
    "the old selected/error-only Unselect condition must be gone");

  // Fix 2: OPEN RECORD on both panels, same handler + argument shape as double-tap.
  assert.match(scoutingSrc, /\{item\.propertyId&&<button type="button" onClick=\{\(\)=>void openExisting\(\{latitude:item\.latitude,longitude:item\.longitude\}\)\}>OPEN RECORD<\/button>\}/,
    "job card must offer OPEN RECORD (absent until the job has a propertyId) via openExisting(point)");
  assert.match(scoutingSrc, /<button type="button" onClick=\{\(\)=>void openExisting\(\{latitude:savedPanel\.latitude,longitude:savedPanel\.longitude\}\)\}>OPEN RECORD<\/button>/,
    "saved panel must offer OPEN RECORD via openExisting(point)");

  // Fix 3: saved panel figure lines always render via savedFigureText.
  assert.match(scoutingSrc, /<small>Solar: \{savedFigureText\(savedPanelFigures\?\.green\)\}<\/small>/);
  assert.match(scoutingSrc, /<small>Records: \{savedFigureText\(savedPanelFigures\?\.blue\)\}<\/small>/);
  assert.match(scoutingSrc, /<small>Combined: \{savedFigureText\(savedPanelFigures\?\.combined\)\}<\/small>/);
  assert.ok(!scoutingSrc.includes("{savedPanelFigures&&<><small>Solar:"),
    "the figures must no longer vanish wholesale when no rehydrated figures exist");
  assert.ok(scoutingSrc.includes("Unavailable — no record found"),
    "the job card Blue unavailable state must say Unavailable explicitly");
});

// ---------- R1 (EXECUTED): the render-condition + figure-text helpers ----------

test("restoration R1 (executed): jobCardShowsUnselect truth table incl. the saved-tone fix", () => {
  const client = makeClient();
  const shows = client.fns.jobCardShowsUnselect;
  assert.ok(typeof shows === "function", "jobCardShowsUnselect must be extracted");
  assert.equal(shows({ tone: "selected" }), true, "pre-fix behavior preserved: selected");
  assert.equal(shows({ tone: "error" }), true, "pre-fix behavior preserved: error");
  assert.equal(shows({ tone: "saved", canvassService: "re-roof" }), true, "THE FIX: a saved-tone job carrying a service pick shows Unselect");
  assert.equal(shows({ tone: "saved", canvassService: "no-need" }), true, "a No Need job renders the button; unselectJob's lock guard governs (same as the saved panel)");
  assert.equal(shows({ tone: "saved", canvassService: null }), false, "saved tone without a service pick: nothing to unselect");
  assert.equal(shows({ tone: "saved" }), false);
  assert.equal(shows({ tone: "working", canvassService: "re-roof" }), false, "create()-flight preserved: working stays hidden");
  assert.equal(shows({ tone: "resolving", canvassService: "re-roof" }), false, "resolving stays hidden");
});

test("restoration R1b (executed): savedFigureText renders figures or the literal Unavailable", () => {
  const client = makeClient();
  const text = client.fns.savedFigureText;
  assert.ok(typeof text === "function", "savedFigureText must be extracted");
  assert.equal(text(null), "Unavailable");
  assert.equal(text(undefined), "Unavailable");
  assert.equal(text({ netSquares: 27.2235, totalSquares: 32.1237, dollars: 15100 }), "27.22 net · 32.12 total · $15,100");
  assert.equal(text({ netSquares: 17.9218, totalSquares: 21.1477 }), "17.92 net · 21.15 total");
});

// ---------- R2 (EXECUTED): Fernando's exact flow — Unselect after a saved pick ----------

test("restoration R2 (executed): tap → pick Re-Roof → pipeline → re-tap → Unselect clears at the source", async () => {
  const client = makeClient();
  const job = makeJob();
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const settled = await settlePick(client, job, "re-roof");
  assert.equal(settled.tone, "saved", "a successful pick ends at tone saved (the state the old condition missed)");
  assert.ok(settled.propertyId, "the job carries its propertyId");
  assert.equal(await persistedService(client, settled.propertyId), "re-roof");

  // Simulate the saved-properties feed the way production loads it after the pick.
  const entry = savedEntry(settled.propertyId, settled.address, settled.latitude, settled.longitude, "re-roof");
  client.setHistory([entry]);

  // Re-tap the house: select() finds the in-session job first (findJobAt before
  // findSavedAt) and focuses the JOB card — the saved panel never opens.
  await client.fns.select({ latitude: settled.latitude, longitude: settled.longitude });
  assert.equal(client.ui.mapError, "That property is already on the map — here it is.", "the re-tap focuses the job card");
  const shown = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(client.fns.jobCardShowsUnselect(shown), true, "in his real flow the job card now offers Unselect");

  const paidMark = client.calls.length;
  await client.fns.unselectJob(shown);
  assert.equal(await persistedService(client, settled.propertyId), null, "D1 canvass_service cleared at the source");
  const list = await (await client.adapter(`/api/estimates?propertyId=${encodeURIComponent(settled.propertyId)}`, { method: "GET" })).json();
  const draft = (Array.isArray(list) ? list : list.estimates || []).find((e) => e.id === settled.draftEstimateId);
  assert.equal(draft?.status, "SUPERSEDED", "the unsent draft is superseded");
  const paidAfter = client.calls.slice(paidMark).filter((c) => PAID_PATHS.some((p) => c.url.startsWith(p)));
  assert.deepEqual(paidAfter, [], "unselect makes zero paid/external calls");
  const reset = client.jobsRef.current.find((j) => j.id === job.id);
  assert.ok(reset, "the job returns to its unselected state on the map (established unselect semantics)");
  assert.equal(reset.canvassService, null, "the in-memory pick is cleared too");
  assert.equal(reset.draftEstimateId, null);
});

// ---------- R3 (EXECUTED): No Need stays locked in the same flow ----------

test("restoration R3 (executed): No Need pick → re-tap → unselect attempt changes nothing", async () => {
  const client = makeClient();
  const job = makeJob();
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  await client.fns.pickJobService(job, "no-need");
  const picked = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(picked.canvassService, "no-need");
  assert.ok(picked.propertyId, "the No Need pick persists a property");
  assert.equal(await persistedService(client, picked.propertyId), "no-need");

  await client.fns.select({ latitude: picked.latitude, longitude: picked.longitude });
  assert.match(client.ui.mapError, /No Need — locked/, "the re-tap surfaces the lock");

  const callMark = client.calls.length;
  await client.fns.unselectJob(client.jobsRef.current.find((j) => j.id === job.id));
  assert.equal(client.calls.length, callMark, "the lock guard returns before any network call");
  assert.equal(await persistedService(client, picked.propertyId), "no-need", "D1 still locked");
  assert.ok(client.jobsRef.current.some((j) => j.id === job.id), "the job is untouched");
});

test("restoration R3b (executed): a saved-tone No Need job hits the same lock guard", async () => {
  const client = makeClient();
  const seeded = await seedProperty(client, "no-need");
  const job = makeJob({ propertyId: seeded.propertyId, canvassService: "no-need", tone: "saved", address: seeded.address, latitude: seeded.lat, longitude: seeded.lng });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;
  assert.equal(client.fns.jobCardShowsUnselect(job), true, "the button renders; the guard governs");

  const callMark = client.calls.length;
  await client.fns.unselectJob(job);
  assert.equal(client.calls.length, callMark, "zero network calls");
  assert.equal(await persistedService(client, seeded.propertyId), "no-need");
  assert.match(job.status + client.ui.mapError, /locked/i);
});

// ---------- R4 (EXECUTED): the record-open handler both buttons invoke ----------

test("restoration R4 (executed): openExisting opens the record for saved + fresh-job properties, never for No Need", async () => {
  const client = makeClient();

  // Saved property (the saved panel's OPEN RECORD path).
  const seeded = await seedProperty(client, "re-roof");
  const entry = savedEntry(seeded.propertyId, seeded.address, seeded.lat, seeded.lng, "re-roof");
  client.setHistory([entry]);
  await client.fns.openExisting({ latitude: seeded.lat, longitude: seeded.lng });
  assert.equal(client.recordOpens.length, 1, "the record-open handler fires exactly once");
  assert.equal(client.recordOpens[0].id, seeded.propertyId, "with the saved property's identity");

  // Fresh job after its pipeline (the job card's OPEN RECORD path, propertyId set).
  const job = makeJob();
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;
  const settled = await settlePick(client, job, "re-roof");
  const jobEntry = savedEntry(settled.propertyId, settled.address, settled.latitude, settled.longitude, "re-roof");
  client.setHistory([entry, jobEntry]);
  await client.fns.openExisting({ latitude: settled.latitude, longitude: settled.longitude });
  assert.equal(client.recordOpens.length, 2);
  assert.equal(client.recordOpens[1].id, settled.propertyId, "the fresh job opens its own record");

  // No Need: the handler refuses — lock message, no record open.
  const locked = await seedProperty(client, "no-need");
  const lockedEntry = savedEntry(locked.propertyId, locked.address, locked.lat, locked.lng, "no-need");
  client.setHistory([entry, jobEntry, lockedEntry]);
  await client.fns.openExisting({ latitude: locked.lat, longitude: locked.lng });
  assert.equal(client.recordOpens.length, 2, "No Need never opens the record");
  assert.match(client.ui.mapError, /No Need — locked/);
});

// ---------- R5 (EXECUTED): protected + inside-stack files byte-identical ----------

// Constants pin the Nov 16, 2026 baseline at production HEAD 489cafa
// (precedent: tests/measurement-regression.test.mjs).
const PINNED_HASHES = {
  "app/roof-analysis-service.ts": "a11e102e9dbbbfd7388cddab0dcd9476812460be06335a0a6594091e207e8523",
  "app/api/analyze/route.ts": "75b2e3160b55fc882e3ca6e25b64929b7a39e0c8d2033338331017d6672b4a5e",
  "app/api/address-suggestions/route.ts": "a5c4ddbc9bd5f819192998cc7d4084dfad16d9bd0b761f749cf51e031600848a",
  "app/api/place-details/route.ts": "ed63c4c0c5f5eab344a72a3ef30a834185eca26d4c2f33062e24cd07c832bb0f",
  "app/api/tracerfy/route.ts": "43b7b0ef57269ce1a10c4d5b0bec8301c3285587d6eed9893fcc0d9e9e459281",
  "app/roof-mask-outline.ts": "175163b860f6876673ad6a4785ee77980409d92448f7633ba0c7b1d8204c3a75",
  // Repinned Nov 17, 2026: Fernando explicitly ordered the Damage Notes +
  // Property Details / Insurance subtabs inside the customer record (voice
  // call, "Start the build now") — the authorized-change exception this pin
  // exists to enforce. All other pins remain at the Nov 16 baseline.
  // Repinned again Nov 17, 2026 (evening): Fernando explicitly ordered the
  // Prospects build — Customers→Prospects list redesign, lifecycle toggle,
  // and the in-record "Move to Customers" button ("Build it all — cards,
  // rename, toggle, and the button"). All other pins remain at the Nov 16
  // baseline.
  // Repinned again Nov 17, 2026 (late evening): Fernando explicitly ordered
  // the main-menu Prospects/Customers split — the in-page lifecycle toggle
  // is removed, each main-menu tab renders its own list (Prospects tab =
  // linked prospects + unlinked houses, Customers tab = converted only),
  // the person card rows are reordered name/address/phone, and a mailto
  // email row was added as the fourth card row. Quo call/text was reviewed
  // and deferred to phase 2, so the tel:/sms: actions are unchanged. All
  // other pins remain at the Nov 16 baseline.
  // Repinned Nov 18, 2026: Fernando explicitly ordered the record front-page
  // redesign (fixed head, Next-Step strip, notes + to-dos block, Roof & Price
  // card with the Solar vs Public Data comparison, three document buttons,
  // collapsed expanders, ALL CAPS display) — approved from the mockups
  // ("I love the page... we can build from here"). The authorized-change
  // exception this pin exists to enforce. All other pins remain at the
  // Nov 16 baseline.
  // Repinned Nov 18, 2026 (card fix): Fernando approved the simplified
  // list-card design (no blue highlight blocks, ALL CAPS name/address,
  // phone on its own line, Call/Text/Directions buttons at 48px, email
  // row switched from mailto: to the Gmail compose URL pinned to
  // info@roofmaxusa.com) — renderLinkedSection only; the record editor
  // and all other card behavior are unchanged.
  // Repinned Nov 18, 2026 (record full build phase 1): Fernando approved
  // the full record build ("Build it — full plan, phase by phase") —
  // canvass→opportunity sync wiring, editable Roof Material dropdown,
  // core Property fields (tear-off, decking, pipe boots, porch/sunroom
  // fastener flag, chimney, leaks) and the tiered core Insurance fields.
  // Repinned Nov 18, 2026 (record full build phase 2 — FINAL combined
  // pin): same approval — Roof Shape dropdown (Solar azimuth classifier
  // fills it only while Unknown), the collapsed ACCESSORIES & SITE
  // property card (ventilation, skylights, gutters, valley, drip edge,
  // stories, HOA, access) and the Insurance SCOPE & FINANCIALS +
  // MORTGAGE accordions with the SUPPLEMENT NEEDED chip, including the
  // Phase 2 Codex verification fix rounds (shape send-on-change baseline
  // with per-property sync, chip selected class, steepness badge
  // placement, bold insurance labels). This pin was taken against the
  // final combined file, which also carries the Codex-verified
  // Prospects header build (scout pill strip, This Month, production
  // counts) approved by Fernando the same day.
  // Repinned 2026-11-18 for Phases 3+4 + Fernando amendments: CRMWorkspace
  // (damage report editor, send-on-change save, insurance CARRIER reorder)
  // and CustomerEstimates (amendment A2: document buttons always render).
  // Repinned 2026-11-18 for Phase 5 + Fernando's Nov 18 amendments (same
  // approval — the full record build he ordered phase by phase, plus his
  // live-testing fixes): CRMWorkspace (damage-report camera buttons,
  // GENERATE ADJUSTER PACKET button, labeled-photos panel mount;
  // ClearableDateInput with clear-saves-null on all four record date
  // fields; formatPhoneInput auto-format on all record phone inputs),
  // CustomerEstimates (PROPERTY SPECS row + SHORT FASTENERS banner on the
  // Roof & Price card), EstimateEngine (proposal renders the SAVED scope
  // instead of the hard-coded list; Property Specs strip + short-
  // fasteners warning on the proposal overlay). Repinned again 2026-11-18
  // after the Phase 5 Codex verification fix rounds (same approval):
  // camera buttons show per-item photo counts and use the spec item
  // labels (Slope — <direction>, Interior), the packet button honors the
  // server content-disposition filename, and clearInsuranceDate falls
  // back to the loaded display name when the draft's is blank.
  "app/CRMWorkspace.tsx": "e0df88f7b5f6e8dafb8e339a2fe58efd4a9ff332e0e2c1c40aecf2651e8c5413",
  "app/OnePriceFlyer.tsx": "a004c75fee70e0d218b6fb941341900cce742e9d8238b043d39486fffa771746",
  "app/CustomerEstimates.tsx": "fca3b1055def5ef690b87dda155a3f27cc67c2178807b45e7bc68dead475d40e",
  "app/EstimateEngine.tsx": "8d67ca80f3bd040ae14c48487feabe103cf1106f0de886d090743aaceb9a7110",
  // December 8: Commercial opens the multi-building workspace alongside CRM.
  "app/page.tsx": "de2d3fb0b78b69657b30bb940cdee4df399f10d259ccedd1b5b2d398c6a5e214",
};

test("restoration R5 (executed): the five protected files, the mask module, and Fernando's inside stack are byte-identical", () => {
  for (const [rel, expected] of Object.entries(PINNED_HASHES)) {
    const actual = createHash("sha256").update(readFileSync(path.join(root, rel))).digest("hex");
    assert.equal(actual, expected, `${rel} must be byte-identical to the Nov 16 baseline`);
  }
});

// ---------- R6 (EXECUTED): the comparison data layer — when Blue exists ----------

const PITCH_FACTOR_6_5 = Math.sqrt(1 + (6.5 / 12) ** 2);
const TIER_A_BLUE_NET = ((Math.sqrt(3524 / 2 + 440) + 2) ** 2 * PITCH_FACTOR_6_5) / 100;
const TIER_B_BLUE_NET = (1916 * PITCH_FACTOR_6_5) / 100;
const GREEN_NET = (166.5 * 10.7639) / 100;

test("restoration R6 (executed): computeComparison — Green and Blue are independent figures", () => {
  const { computeComparison } = comparisonModule;

  const tierA = computeComparison({ segmentStats: TAP_ROOF.segmentStats, record: { buildingSizeSqft: 3524, stories: 2, hasGarage: true }, solarPitch: 6.5, pitchRatio: "6.5/12", service: "re-roof", pricing: PRICING_CONFIG });
  assert.ok(tierA.green, "Green exists from Solar");
  assert.ok(Math.abs(tierA.green.netSquares - GREEN_NET) < 1e-6, "Green net = Solar slope area");
  assert.ok(tierA.blue, "Blue exists from the Tier A record");
  assert.equal(tierA.blueBasis, "records");
  assert.ok(Math.abs(tierA.blue.netSquares - TIER_A_BLUE_NET) < 1e-6, "Blue net = record footprint × pitch factor (independent of Green)");
  assert.ok(Math.abs(tierA.blue.totalSquares - TIER_A_BLUE_NET * 1.18) < 1e-6, "Blue total carries the re-roof waste");
  assert.ok(tierA.combined && Math.abs(tierA.combined.netSquares - (GREEN_NET + TIER_A_BLUE_NET) / 2) < 1e-6, "Combined is the average — its own third figure");

  const tierB = computeComparison({ segmentStats: TAP_ROOF.segmentStats, record: null, recordsFootprintPlanSqft: 1916, solarPitch: 6.5, pitchRatio: "6.5/12", service: "re-roof", pricing: PRICING_CONFIG });
  assert.ok(tierB.blue, "Blue exists from the Tier B footprint");
  assert.equal(tierB.blueBasis, "footprint");
  assert.ok(Math.abs(tierB.blue.netSquares - TIER_B_BLUE_NET) < 1e-6);

  const none = computeComparison({ segmentStats: TAP_ROOF.segmentStats, record: null, recordsFootprintPlanSqft: null, solarPitch: 6.5, pitchRatio: "6.5/12", service: "re-roof", pricing: PRICING_CONFIG });
  assert.equal(none.blue, null, "no record and no footprint → Blue has no figure (the display must say Unavailable, not vanish)");
  assert.ok(none.green && Math.abs(none.green.netSquares - GREEN_NET) < 1e-6, "Green is unaffected");
  assert.equal(none.combinedLabel, "Solar only");
  assert.equal(none.defaultSource, "solar", "the quote default stays Green");
});

// ---------- R7 (EXECUTED): pipeline → draft → rehydrated saved-panel figures ----------

test("restoration R7 (executed): a Tier A house — both figures survive rehydration into the saved panel", async () => {
  const client = makeClient();
  client.gate.recordsMode = "tierA";
  const job = makeJob();
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const settled = await settlePick(client, job, "re-roof");
  assert.ok(settled.comparison?.blue, "the pipeline's comparison carries Blue");
  assert.equal(settled.comparison.blueBasis, "records");
  assert.ok(Math.abs(settled.comparison.blue.netSquares - TIER_A_BLUE_NET) < 1e-6);

  const entry = savedEntry(settled.propertyId, settled.address, settled.latitude, settled.longitude, "re-roof");
  await client.fns.loadSavedFigures(entry);
  const figures = client.figuresStore.value[entry.id];
  assert.ok(figures, "rehydrated figures exist");
  assert.ok(Math.abs(figures.blue.netSquares - settled.comparison.blue.netSquares) < 1e-9, "Blue reconstructs from the stored draft pivot");
  assert.ok(Math.abs(figures.green.netSquares - settled.comparison.green.netSquares) < 1e-9, "Green reconstructs too");
  assert.ok(client.fns.savedFigureText(figures.blue).includes(TIER_A_BLUE_NET.toFixed(2)), "the saved panel's Records line shows the Blue numbers");
  assert.ok(client.fns.savedFigureText(figures.green).includes(GREEN_NET.toFixed(2)), "the Solar line shows the Green numbers — independently");
});

test("restoration R7b (executed): a house with NO records — Blue reads Unavailable after rehydration, Green unaffected", async () => {
  const client = makeClient();
  client.gate.recordsMode = "none";
  const job = makeJob();
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const settled = await settlePick(client, job, "re-roof");
  assert.equal(settled.comparison?.blue, null, "the records source returned nothing");
  assert.ok(settled.comparison?.green, "Solar still measured the roof");
  assert.equal(settled.activeQuote?.source, "solar", "the quote still binds Green by default");

  const entry = savedEntry(settled.propertyId, settled.address, settled.latitude, settled.longitude, "re-roof");
  await client.fns.loadSavedFigures(entry);
  const figures = client.figuresStore.value[entry.id];
  assert.ok(figures, "figures exist (the draft landed on Green)");
  assert.equal(figures.blue, null, "the stored pivot honestly carries no Blue");
  assert.equal(client.fns.savedFigureText(figures.blue), "Unavailable", "the Records line is present and reads Unavailable — it does not vanish");
  assert.ok(client.fns.savedFigureText(figures.green).includes(GREEN_NET.toFixed(2)), "the Solar line is unaffected");
});

test("restoration R7c (executed): a Tier B footprint house — Blue reconstructs with its own values", async () => {
  const client = makeClient();
  client.gate.recordsMode = "tierB";
  const job = makeJob();
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const settled = await settlePick(client, job, "re-roof");
  assert.equal(settled.comparison?.blueBasis, "footprint");

  const entry = savedEntry(settled.propertyId, settled.address, settled.latitude, settled.longitude, "re-roof");
  await client.fns.loadSavedFigures(entry);
  const figures = client.figuresStore.value[entry.id];
  assert.ok(figures?.blue, "Blue reconstructs from the footprint-based draft");
  assert.ok(Math.abs(figures.blue.netSquares - TIER_B_BLUE_NET) < 1e-6);
  assert.ok(client.fns.savedFigureText(figures.blue).includes(TIER_B_BLUE_NET.toFixed(2)));
});
