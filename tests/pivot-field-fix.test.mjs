import test from "node:test";
import assert from "node:assert/strict";
import { register, stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Executed FIELD-FIX coverage (Nov 16, 2026) — coordinator-authored.
//
// Field evidence (production D1, 2026-11-16): two houses (2107 Cedar Grove
// Rd, re-roof; 4175 Old House Dr, clean) completed tap -> create (property +
// owner) -> records, with canvass_service and Solar measurements persisted,
// but ZERO estimate rows exist. The pipeline's draft step is the last step of
// a single AbortSignal-threaded chain: every fetch after the paid calls
// shares the run signal, stale() early-returns skip the draft, and the
// catches swallow AbortError silently — so ANY run invalidation landing in
// the records -> draft window discards the draft with no trace anywhere.
//
// These tests execute the REAL extracted client functions against the REAL
// route handlers (same harness pattern as pivot-client-handoff.test.mjs):
// the draft POST is gated in flight, the run is then invalidated through the
// real run registry (the exact primitive both service buttons use), the
// service itself is unchanged — the field shape. On the pre-fix code the
// Fix 1 test fails with zero estimate rows, matching production.
//
// Fix 2 executes the pitchOptions helper extracted from CRMWorkspace.tsx and
// the real properties PATCH route. Fix 3 executes the real dashboard route
// and the mergeScoutingHistory helper extracted from ScoutingMap.tsx.
// Disclosed stubs: identical to pivot-client-handoff (modeled React state,
// preset bounds/tapAnalysis, canned paid/external boundaries — here with the
// Tier B field shape: record null + footprintPlanSqft).

register("./flow-harness/loader.mjs", import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { env } = await import("cloudflare:workers");
const { makeFakeD1 } = await import("./flow-harness/fake-d1.mjs");
env.DB = makeFakeD1();
env.DB.__exec(readFileSync(path.join(root, "drizzle", "0000_roofmax_estimate_engine.sql"), "utf8"));

const propertiesRoute = await import("../app/api/properties/route.ts");
const estimatesRoute = await import("../app/api/estimates/route.ts");
const dashboardRoute = await import("../app/api/dashboard/route.ts");
const flow = await import("../app/canvass-flow.ts");
const comparisonModule = await import("../app/measurement-comparison.ts");
const orientedModule = await import("../app/roof-footprint-oriented.ts");
const unionModule = await import("../app/roof-footprint-union.ts");

const USER = "field-fix-user-1";

// ---------- source extraction (same extractor as pivot-client-handoff) ----------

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
    // Skip a return-type annotation (e.g. `: Array<{ value: string }>`): the
    // body opens at the first "{" seen at angle-bracket depth 0.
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

const scoutingSrc = readFileSync(path.join(root, "app", "ScoutingMap.tsx"), "utf8");
const crmSrc = readFileSync(path.join(root, "app", "CRMWorkspace.tsx"), "utf8");

const extracted = [
  extractSource(scoutingSrc, "function canvassColor("),
  extractSource(scoutingSrc, "function normalizeAddress("),
  extractSource(scoutingSrc, "function paths("),
  extractSource(scoutingSrc, "function cornersOf("),
  extractSource(scoutingSrc, "function bboxOf("),
  extractSource(scoutingSrc, "function polygonAreaSqFt("),
  extractSource(scoutingSrc, "const SERVICE_LABELS"),
  extractSource(scoutingSrc, "async function create("),
  extractSource(scoutingSrc, "async function persistCanvass("),
  extractSource(scoutingSrc, "async function buildDraft("),
  extractSource(scoutingSrc, "async function runPipeline("),
  extractSource(scoutingSrc, "async function pickJobService("),
  extractSource(scoutingSrc, "async function pickSavedService("),
].join("\n");

function extractOptional(src, marker) {
  try {
    return extractSource(src, marker);
  } catch {
    return null;
  }
}

// ---------- HTTP adapter: real routes + canned external boundaries ----------

function makeRequest(url, method, body) {
  return {
    headers: new Headers({
      "oai-authenticated-user-id": USER,
      "content-type": "application/json",
    }),
    nextUrl: new URL("http://fieldfix.test" + url),
    url: "http://fieldfix.test" + url,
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

function makeAdapter(calls, gate) {
  return async function adapter(url, init = {}) {
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const parsed = new URL("http://fieldfix.test" + url);
    const pathname = parsed.pathname;
    calls.push({ method, url, body });

    if (init.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    if (gate.gateOwnerGet && pathname === "/api/properties" && method === "GET") {
      // Hold the records-only fallback's owner lookup in flight (first use
      // only) so the test can invalidate the run in the records -> draft
      // window, after records have been consumed.
      gate.gateOwnerGet = false;
      await new Promise((resolve, reject) => {
        gate.releaseOwnerGet = resolve;
        if (init.signal) {
          init.signal.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          }, { once: true });
        }
      });
    }

    if (gate.armed && pathname === "/api/estimates" && method === "POST") {
      // First POST only: disarm before awaiting so a second pipeline's POST
      // (service-change test) passes through instead of re-arming the gate.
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
    else if (pathname === "/api/dashboard" && method === "GET") res = await dashboardRoute.GET(req);
    else if (pathname === "/api/analyze") {
      if (gate.failAnalyze) {
        return { ok: false, status: 502, json: async () => ({ error: "Solar unavailable (test)" }) };
      }
      return { ok: true, status: 200, json: async () => ({ address: body?.address, location: { latitude: 33.9217, longitude: -84.338 }, roof: TAP_ROOF, materials: { wastePercent: 18 } }) };
    } else if (pathname === "/api/property-records") {
      // Tier B field shape (Clayton County is not in the Tier A registry):
      // no assessor record, footprint only — exactly what 2107 Cedar Grove got.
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

// ---------- client factory (same modeled state as pivot-client-handoff) ----------

const PRICING_CONFIG = { wastePercent: 18, materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };

function makeClient() {
  const calls = [];
  const gate = { armed: false, release: null, failAnalyze: false, gateOwnerGet: false, releaseOwnerGet: null };
  const adapter = makeAdapter(calls, gate);
  const state = { jobs: [] };
  const jobsRef = { current: state.jobs };
  const syncRef = () => { jobsRef.current = state.jobs; };
  const update = (id, patch) => { state.jobs = state.jobs.map((item) => (item.id === id ? { ...item, ...patch } : item)); syncRef(); };
  const setJobs = (fn) => { state.jobs = typeof fn === "function" ? fn(state.jobs) : fn; syncRef(); };

  const deps = { fetchFn: adapter, userId: USER };
  const stripped = stripTypeScriptTypes(extracted, { mode: "strip" });
  const factory = new Function(
    "fetch", "beginRun", "invalidateRun", "isCurrentRun", "persistCanvassService", "supersedeUnsentDrafts",
    "fetchPropertyEstimates", "computeComparison", "defaultQuote", "quoteFor", "wasteForService",
    "jobsRef", "update", "setJobs", "userIdRef", "adjustingIdRef", "exitAdjust", "ensureAddress",
    "draw", "enhanceTap", "focusJob", "loadSavedScouting", "onCreated", "setPersistedScouting",
    "setSavedMenu", "setSelectedSavedId", "setSavedPanel", "setMapError", "pricingConfig",
    "defaultBounds", "sameFootprint",
    "orientedFootprintFromStats", "segmentBoxesFromStats", "unionRoofOutline",
    `${stripped}\nreturn { create, persistCanvass, buildDraft, runPipeline, pickJobService, pickSavedService };`,
  );
  const fns = factory(
    adapter,
    flow.beginRun, flow.invalidateRun, flow.isCurrentRun,
    (d, pid, svc) => flow.persistCanvassService({ ...deps, ...d }, pid, svc),
    (d, pid) => flow.supersedeUnsentDrafts({ ...deps, ...d }, pid),
    (d, pid) => flow.fetchPropertyEstimates({ ...deps, ...d }, pid),
    comparisonModule.computeComparison, comparisonModule.defaultQuote, comparisonModule.quoteFor, comparisonModule.wasteForService,
    jobsRef, update, setJobs,
    { current: USER }, { current: null },
    () => {}, async () => true, () => {}, async () => {}, () => {}, async () => {}, () => {},
    () => {}, () => {}, () => {}, () => {}, () => {},
    PRICING_CONFIG,
    () => null, () => false,
    orientedModule.orientedFootprintFromStats, unionModule.segmentBoxesFromStats, unionModule.unionRoofOutline,
  );
  return { fns, state, jobsRef, calls, gate, adapter };
}

let jobSeq = 0;
function makeJob(overrides) {
  jobSeq += 1;
  const lat = 33.9217 + jobSeq * 0.01;
  const lng = -84.338 - jobSeq * 0.01;
  const address = `${2100 + jobSeq} Field Fix Way, Conley, GA 30288`;
  return {
    id: `job-field-${jobSeq}`,
    latitude: lat,
    longitude: lng,
    scoutedAt: new Date().toISOString(),
    address,
    status: "",
    tone: "selected",
    bounds: { sw: { latitude: lat - 0.0002, longitude: lng - 0.0002 }, ne: { latitude: lat + 0.0002, longitude: lng + 0.0002 } },
    tapAnalysis: {
      address,
      location: { latitude: lat, longitude: lng },
      roof: TAP_ROOF,
      materials: { wastePercent: 18 },
    },
    ...overrides,
  };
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

// ---------- Fix 1a: the field reproduction ----------

test("field fix 1: invalidation during the in-flight draft POST cannot discard the draft", async () => {
  const client = makeClient();
  const job = makeJob({ canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  client.gate.armed = true;
  const pipelinePromise = client.fns.runPipeline(job, "re-roof");

  const reachedDraft = await waitFor(() => client.calls.some((c) => c.method === "POST" && c.url === "/api/estimates"));
  assert.ok(reachedDraft, "the pipeline must reach the draft POST (records already consumed)");

  // The field interruption: the run is invalidated while the draft POST is
  // in flight. The service pick itself never changes.
  flow.invalidateRun(job.id);
  if (client.gate.release) client.gate.release();
  await pipelinePromise;

  assert.ok(job.propertyId, "create() must have persisted the property");
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), job.propertyId);
  assert.equal(estimates.length, 1, "a pipeline that completed measurement + records must land exactly one draft — invalidation must not silently discard it");
  assert.equal(estimates[0].measurement.pivot.service, "re-roof");
  assert.notEqual(estimates[0].status, "SUPERSEDED", "the draft for the unchanged service must stay live");

  const finalJob = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(finalJob.draftEstimateId, estimates[0].id);
});

// ---------- Fix 1b: No Need during the in-flight draft POST still locks ----------

test("field fix 1: records-only fallback lands its draft when the run is invalidated during the owner lookup", async () => {
  const client = makeClient();
  // Solar unavailable: create() fails, so runPipeline takes the records-only
  // fallback (persistCanvass -> records -> owner lookup -> draft).
  client.gate.failAnalyze = true;
  client.gate.gateOwnerGet = true;
  const job = makeJob({ tapAnalysis: null, canvassService: "clean" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  const pipelinePromise = client.fns.runPipeline(job, "clean");

  const reachedOwnerGet = await waitFor(() => client.calls.some((c) => c.method === "GET" && c.url.startsWith("/api/properties?id=")));
  assert.ok(reachedOwnerGet, "the fallback pipeline must reach the owner lookup (records already consumed)");

  // Invalidate in the records -> draft window, while the owner lookup is in
  // flight. The service pick itself never changes.
  flow.invalidateRun(job.id);
  if (client.gate.releaseOwnerGet) client.gate.releaseOwnerGet();
  await pipelinePromise;

  assert.ok(job.propertyId, "persistCanvass must have created the property");
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), job.propertyId);
  assert.equal(estimates.length, 1, "a records-consumed fallback run must land its draft — invalidation must not silently discard it");
  assert.equal(estimates[0].measurement.pivot.service, "clean");
  assert.notEqual(estimates[0].status, "SUPERSEDED", "the draft for the unchanged service must stay live");
});

test("field fix 1: No Need picked during the in-flight draft POST ends locked with no live draft", async () => {
  const client = makeClient();
  const job = makeJob({ canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  client.gate.armed = true;
  const pipelinePromise = client.fns.runPipeline(job, "re-roof");
  const reachedDraft = await waitFor(() => client.calls.some((c) => c.method === "POST" && c.url === "/api/estimates"));
  assert.ok(reachedDraft, "the pipeline must reach the gated draft POST");

  await client.fns.pickJobService(job, "no-need");
  if (client.gate.release) client.gate.release();
  await pipelinePromise;

  const finalJob = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(finalJob.canvassService, "no-need");
  assert.equal(finalJob.status, "No Need — locked");
  assert.ok(!finalJob.activeQuote, "no stale quote may sit on a locked property");
  assert.ok(!finalJob.pipelineError, "no stale pipeline error may sit on a locked property");

  assert.ok(job.propertyId);
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), job.propertyId);
  const live = estimates.filter((e) => e.status !== "SUPERSEDED");
  assert.equal(live.length, 0, "No Need must leave no live draft — a draft that landed anyway must be superseded");
});

// ---------- Fix 1c: service change during the in-flight draft POST ----------

test("field fix 1: service change mid-flight supersedes the landed old-service draft; the new service's draft stays live", async () => {
  const client = makeClient();
  const job = makeJob({ canvassService: "re-roof" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  client.gate.armed = true;
  const pipelinePromise = client.fns.runPipeline(job, "re-roof");
  const reachedDraft = await waitFor(() => client.calls.some((c) => c.method === "POST" && c.url === "/api/estimates"));
  assert.ok(reachedDraft, "the first pipeline must reach the gated draft POST");

  await client.fns.pickJobService(job, "clean");

  const cleanLanded = await waitFor(async () => false, 50); // settle tick
  void cleanLanded;
  const newDraftSettled = await waitFor(() => {
    const current = client.jobsRef.current.find((j) => j.id === job.id);
    return current?.draftEstimateId && current.status.includes("draft ready");
  });
  assert.ok(newDraftSettled, "the new service's pipeline must settle with its draft");

  if (client.gate.release) client.gate.release();
  await pipelinePromise;

  assert.ok(job.propertyId);
  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), job.propertyId);
  const byService = new Map();
  for (const e of estimates) byService.set(e.measurement?.pivot?.service, e);
  assert.ok(byService.has("clean"), "the new service's draft must exist");
  assert.notEqual(byService.get("clean")?.status, "SUPERSEDED", "the new service's draft must stay live");
  assert.ok(byService.has("re-roof"), "the old service's draft, having consumed paid calls, must land — and then be superseded, not vanish");
  assert.equal(byService.get("re-roof")?.status, "SUPERSEDED", "the old service's landed draft must be superseded after the service change");

  const finalJob = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(finalJob.draftEstimateId, byService.get("clean")?.id, "the job must point at the new service's draft");
});

// ---------- Fix 2a: pitch options render every storable pitch ----------

test("field fix 2: pitchOptions includes every storable half-step pitch and the current value", () => {
  const src = extractOptional(crmSrc, "function pitchOptions(");
  assert.ok(src, "CRMWorkspace.tsx must define a pitchOptions(current) helper for the pitch select");
  const stripped = stripTypeScriptTypes(src, { mode: "strip" });
  const pitchOptions = new Function(`${stripped}\nreturn pitchOptions;`)();

  const values = pitchOptions("6.5/12").map((o) => o.value);
  for (let rise = 2; rise <= 12; rise += 0.5) {
    const v = `${rise}/12`;
    assert.ok(values.includes(v), `pitch options must include ${v}`);
  }
  assert.ok(values.includes("6.5/12"), "the stored 6.5/12 of both field houses must be a rendered option");

  const outOfRange = pitchOptions("13.5/12").map((o) => o.value);
  assert.ok(outOfRange.includes("13.5/12"), "a stored pitch outside the standard range must still render as an option");

  const opts = pitchOptions("6.5/12");
  const steep = opts.find((o) => o.value === "7/12");
  const notSteep = opts.find((o) => o.value === "6.5/12");
  assert.match(steep.label, /Steep/, "pitches >= 7 keep the (Steep) label");
  assert.doesNotMatch(notSteep.label, /Steep/, "6.5/12 is not labeled steep");
});

// ---------- Fix 2b: the properties PATCH pitch guard ----------

test("field fix 2: PATCH pitchRatio round-trips x.5/12 and rejects malformed values", async () => {
  const client = makeClient();
  const address = "6400 Pitch Guard Way, Conley, GA 30288";
  const created = await client.adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({
      address,
      latitude: 33.9817,
      longitude: -84.398,
      measurement: TAP_ROOF,
      wastePercentage: 18,
      scoutedAt: new Date().toISOString(),
    }),
  });
  const createdBody = await created.json();
  const propertyId = createdBody.property.id;
  assert.ok(propertyId);
  assert.equal(createdBody.property.pitchRatio, "6.5/12", "the stored pitch is the half-step 6.5/12");

  const untouched = await client.adapter("/api/properties", {
    method: "PATCH",
    body: JSON.stringify({ id: propertyId, pitchRatio: "6.5/12" }),
  });
  assert.equal(untouched.status, 200, "saving the card with its stored half-step pitch must succeed");
  assert.equal((await untouched.json()).property.pitchRatio, "6.5/12", "an untouched save must not overwrite the stored pitch");

  const malformed = await client.adapter("/api/properties", {
    method: "PATCH",
    body: JSON.stringify({ id: propertyId, pitchRatio: "not-a-pitch" }),
  });
  assert.equal(malformed.status, 400, "a malformed pitchRatio must be rejected, never persisted");

  const after = await client.adapter(`/api/properties?id=${encodeURIComponent(propertyId)}`, { method: "GET" });
  assert.equal((await after.json()).property.pitchRatio, "6.5/12", "the stored pitch survives the rejected PATCH");

  const legit = await client.adapter("/api/properties", {
    method: "PATCH",
    body: JSON.stringify({ id: propertyId, pitchRatio: "2/12" }),
  });
  assert.equal(legit.status, 200, "a deliberate whole-step pitch choice remains allowed");
});

// ---------- Fix 3a: the dashboard history feed carries the service ----------

test("field fix 3: dashboard scoutingProperties carries canvassService", async () => {
  const client = makeClient();
  const address = "6500 History Color Way, Conley, GA 30288";
  const mark = await client.adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({
      action: "canvassMark",
      address,
      latitude: 33.9917,
      longitude: -84.408,
      canvassService: "clean",
      scoutedAt: new Date().toISOString(),
    }),
  });
  const propertyId = (await mark.json()).property.id;
  assert.ok(propertyId);

  const dash = await client.adapter("/api/dashboard", { method: "GET" });
  assert.equal(dash.status, 200);
  const payload = await dash.json();
  const entry = (payload.scoutingProperties || []).find((p) => p.id === propertyId);
  assert.ok(entry, "the scouted property must appear in the dashboard history feed");
  assert.equal(entry.canvassService, "clean", "the history copy must carry the persisted canvass service so the painter can color it");
});

// ---------- Fix 3b: the client merge cannot erase a known service ----------

test("field fix 3: mergeScoutingHistory never erases a known canvassService", () => {
  const src = extractOptional(scoutingSrc, "function mergeScoutingHistory(");
  assert.ok(src, "ScoutingMap.tsx must define mergeScoutingHistory(current, incoming) and use it for the history merge");
  const stripped = stripTypeScriptTypes(src, { mode: "strip" });
  const mergeScoutingHistory = new Function(`${stripped}\nreturn mergeScoutingHistory;`)();

  const current = [
    { id: "a", address: "A old", canvassService: "clean" },
    { id: "c", address: "C", canvassService: null },
  ];
  const incoming = [
    { id: "a", address: "A new" },
    { id: "b", address: "B", canvassService: "repair" },
  ];
  const merged = mergeScoutingHistory(current, incoming);
  const byId = new Map(merged.map((e) => [e.id, e]));
  assert.equal(byId.get("a").canvassService, "clean", "an incoming entry without a service must not erase the known service");
  assert.equal(byId.get("a").address, "A new", "other incoming fields still win");
  assert.equal(byId.get("b").canvassService, "repair", "new entries arrive intact");
  assert.ok(byId.has("c"), "current-only entries are retained");

  const overridden = mergeScoutingHistory(current, [{ id: "a", address: "A new", canvassService: "re-roof" }]);
  assert.equal(overridden.find((e) => e.id === "a").canvassService, "re-roof", "an incoming service replaces the old one");
});
