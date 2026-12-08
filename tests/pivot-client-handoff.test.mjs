import test from "node:test";
import assert from "node:assert/strict";
import { register, stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Executed CLIENT-HANDOFF coverage (repair round 3).
//
// Round 2's route-level flow test could not see the client handoffs, and the
// four round-3 defects lived exactly there. This test extracts the REAL
// function sources (create, persistCanvass, buildDraft, runPipeline,
// pickJobService, pickSavedService) out of app/ScoutingMap.tsx and the REAL
// send() out of app/EstimateEngine.tsx, strips their types, and executes them
// against the REAL route handlers (properties/estimates), the REAL
// canvass-flow helpers, and the REAL measurement-comparison math.
//
// Faithful stubs, disclosed: React state is modeled with the component's own
// replace semantics (update()/setJobs replace job objects; jobsRef mirrors
// the latest array). ensureAddress is stubbed (every test job carries an
// address). defaultBounds/sameFootprint are stubbed (bounds are preset, so
// the reverse-geocode preview branch never executes). The paid/external HTTP
// boundaries — /api/analyze, /api/property-records, /api/tracerfy,
// /api/scouting/reverse-geocode — return canned responses because the real
// routes call live external services; every assertion below concerns the
// client handoff logic, not those providers. send()'s eligible path is not
// executed (it drives navigator.share / downloads); its three refusal paths
// are, and the two send buttons are covered by labeled source assertions.

register("./flow-harness/loader.mjs", import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { env } = await import("cloudflare:workers");
const { makeFakeD1 } = await import("./flow-harness/fake-d1.mjs");
// ONE fake D1 for the whole file (the established harness pattern): db/index.ts
// memoizes its schema-ensure promises module-wide, so swapping env.DB between
// tests would skip the ensure DDL on later databases. Tests stay independent
// by using unique addresses AND unique coordinates per test.
env.DB = makeFakeD1();
env.DB.__exec(readFileSync(path.join(root, "drizzle", "0000_roofmax_estimate_engine.sql"), "utf8"));

const propertiesRoute = await import("../app/api/properties/route.ts");
const estimatesRoute = await import("../app/api/estimates/route.ts");
const flow = await import("../app/canvass-flow.ts");
const comparisonModule = await import("../app/measurement-comparison.ts");
const orientedModule = await import("../app/roof-footprint-oriented.ts");
const unionModule = await import("../app/roof-footprint-union.ts");

const USER = "handoff-user-1";

// ---------- source extraction ----------

function extractSource(src, marker) {
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `extraction marker not found: ${marker}`);
  // For function sources, skip the parameter list first: parameter type
  // annotations can contain braces (e.g. `{token:number;signal:AbortSignal}`)
  // that are not the body. Constants (const SERVICE_LABELS) start at the
  // first brace directly.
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
    bodyStart = src.indexOf("{", p);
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
const engineSrc = readFileSync(path.join(root, "app", "EstimateEngine.tsx"), "utf8");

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

const sendSource = extractSource(engineSrc, "async function send(");

// ---------- HTTP adapter: real routes + canned external boundaries ----------

function makeRequest(url, method, body) {
  return {
    headers: new Headers({
      "oai-authenticated-user-id": USER,
      "content-type": "application/json",
    }),
    nextUrl: new URL("http://handoff.test" + url),
    url: "http://handoff.test" + url,
    method,
    json: async () => body ?? {},
  };
}

// A roof fixture shaped like a real /api/analyze result: the properties route
// validates measurement.areaSqFt, so a thinner fixture would 422 and silently
// push the pipeline into its records fallback instead of the Solar path under
// test.
const TAP_ROOF = {
  areaSqFt: 3293,
  squares: 32.93,
  orderAreaSqFt: 3886,
  segments: 1,
  averagePitchRatio: "9.5/12",
  averagePitchDegrees: 38.4,
  imageryQuality: "HIGH",
  segmentStats: [{ areaMeters2: 306.0, pitchDegrees: 40 }],
};

function makeAdapter(calls, gate) {
  return async function adapter(url, init = {}) {
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    const parsed = new URL("http://handoff.test" + url);
    const pathname = parsed.pathname;
    calls.push({ method, url, body });

    if (init.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    if (gate.armed && pathname === "/api/estimates" && method === "POST") {
      await new Promise((resolve, reject) => {
        gate.release = resolve;
        if (init.signal) {
          init.signal.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          }, { once: true });
        }
      });
      gate.armed = false;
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
      return { ok: true, status: 200, json: async () => ({ address: body?.address, location: { latitude: 34.2072, longitude: -84.1402 }, roof: TAP_ROOF, materials: { wastePercent: 18 } }) };
    } else if (pathname === "/api/property-records") {
      return { ok: true, status: 200, json: async () => ({ status: "ok", record: { buildingSizeSqft: 4018, stories: 2, hasGarage: true }, footprintPlanSqft: null }) };
    } else if (pathname === "/api/tracerfy") {
      return { ok: true, status: 200, json: async () => ({ customer: { displayName: "Handoff Owner" } }) };
    } else if (pathname === "/api/scouting/reverse-geocode") {
      return { ok: true, status: 200, json: async () => ({ address: body?.address || "", roofBounds: null, segmentBounds: null, segmentStats: null }) };
    } else {
      throw new Error(`Unhandled adapter route: ${method} ${pathname}`);
    }
    return { ok: res.status >= 200 && res.status < 300, status: res.status, json: async () => res.json() };
  };
}

// ---------- client factory: real extracted functions, modeled React state ----------

const PRICING_CONFIG = { wastePercent: 18, materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };

function makeClient() {
  const calls = [];
  const gate = { armed: false, release: null };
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

function makeJob(overrides) {
  return {
    id: "job-x",
    latitude: 34.2072,
    longitude: -84.1402,
    scoutedAt: new Date().toISOString(),
    address: "100 Handoff Way, Cumming, GA 30040",
    status: "",
    tone: "selected",
    bounds: { sw: { latitude: 34.207, longitude: -84.1404 }, ne: { latitude: 34.2074, longitude: -84.14 } },
    tapAnalysis: {
      address: "100 Handoff Way, Cumming, GA 30040",
      location: { latitude: 34.2072, longitude: -84.1402 },
      roof: TAP_ROOF,
      materials: { wastePercent: 18 },
    },
    ...overrides,
  };
}

async function waitFor(fn, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
}

const depsFor = (adapter) => ({ fetchFn: adapter, userId: USER });

// ---------- Fix 1: fresh-tap drafts are linked to their property ----------

test("client handoff: fresh tap pipeline stores the draft WITH its propertyId", async () => {
  const client = makeClient();
  const job = makeJob({ id: "job-fresh-1" });
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;

  await client.fns.runPipeline(job, "re-roof");

  const savePost = client.calls.find((c) => c.method === "POST" && c.url === "/api/properties" && c.body?.measurement);
  assert.ok(savePost, "create() must complete its full property save (the Solar path, not the records fallback)");

  assert.equal(typeof job.propertyId, "string", "create() must assign the property id onto the job object itself");
  assert.ok(job.propertyId.length > 0);

  const draftPost = client.calls.find((c) => c.method === "POST" && c.url === "/api/estimates");
  assert.ok(draftPost, "the pipeline must POST a draft estimate");
  assert.equal(draftPost.body.propertyId, job.propertyId, "the estimates POST must carry the real propertyId");

  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), job.propertyId);
  assert.equal(estimates.length, 1, "the draft must be visible to a propertyId query (rehydration)");
  assert.equal(estimates[0].measurement.pivot.service, "re-roof");

  const eligibility = flow.evaluateSendEligibility({ canvassService: "re-roof", estimates });
  assert.equal(eligibility.eligible, true, "the send guard must see the fresh tap's draft");
  assert.equal(eligibility.estimateId, estimates[0].id);

  const finalJob = client.jobsRef.current.find((j) => j.id === job.id);
  assert.equal(finalJob.draftEstimateId, estimates[0].id);
});

// ---------- Fix 2: service change runs on the updated job; old draft superseded ----------

test("client handoff: pickJobService change writes the NEW service and supersedes the old draft", async () => {
  const client = makeClient();
  const address = "200 Handoff Way, Cumming, GA 30040";

  const mark = await client.adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({ action: "canvassMark", address, latitude: 34.3081, longitude: -84.2501, canvassService: "re-roof" }),
  });
  const propertyId = (await mark.json()).property.id;

  const oldDraft = await client.adapter("/api/estimates", {
    method: "POST",
    body: JSON.stringify({
      propertyId,
      propertyAddress: address,
      customerName: "Handoff Owner",
      finalSellingPrice: 10000,
      measurement: {
        areaSqFt: 3294, wastePercent: 18, averagePitchRatio: "9.5/12", segments: 1,
        pivot: { service: "re-roof", bindingSource: "solar", green: { netSquares: 32.94, totalSquares: 38.87, dollars: 10000 }, blue: null, combined: null },
      },
    }),
  });
  const oldDraftId = (await oldDraft.json()).id;
  assert.ok(oldDraftId);

  const job = makeJob({ id: "job-change-1", propertyId, address, tone: "saved", canvassService: "re-roof", latitude: 34.3081, longitude: -84.2501 });
  job.tapAnalysis.address = address;
  job.tapAnalysis.location = { latitude: 34.3081, longitude: -84.2501 };
  client.state.jobs = [job];
  client.jobsRef.current = client.state.jobs;
  client.calls.length = 0;

  // `job` here is the stale render-closure object a button handler would hold.
  await client.fns.pickJobService(job, "clean");

  const settled = await waitFor(() => {
    const current = client.jobsRef.current.find((j) => j.id === job.id);
    return current?.draftEstimateId && current.status.includes("draft ready");
  });
  assert.ok(settled, "the pipeline for the new service must settle with a draft");

  const createPost = client.calls.find((c) => c.method === "POST" && c.url === "/api/properties" && c.body?.measurement);
  assert.ok(createPost, "the pipeline must re-save the property through create()");
  assert.equal(createPost.body.canvassService, "clean", "create() must persist the NEW service, never write the old one back");

  const estimates = await flow.fetchPropertyEstimates(depsFor(client.adapter), propertyId);
  const byId = new Map(estimates.map((e) => [e.id, e]));
  assert.equal(byId.get(oldDraftId)?.status, "SUPERSEDED", "the previous service's unsent draft must be superseded");
  const current = client.jobsRef.current.find((j) => j.id === job.id);
  const newDraft = byId.get(current.draftEstimateId);
  assert.ok(newDraft, "the new draft must be stored against the property");
  assert.equal(newDraft.measurement.pivot.service, "clean");
});

// ---------- Fix 3: a stale/aborted pipeline write cannot overwrite the No Need lock ----------

test("client handoff: No Need lock survives a cancelled pipeline's draft failure", async () => {
  const client = makeClient();
  const address = "300 Handoff Way, Cumming, GA 30040";

  const mark = await client.adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({ action: "canvassMark", address, latitude: 34.4093, longitude: -84.3602, canvassService: "re-roof" }),
  });
  const propertyId = (await mark.json()).property.id;

  const job = makeJob({ id: "job-lock-1", propertyId, address, tone: "saved", canvassService: "re-roof", latitude: 34.4093, longitude: -84.3602 });
  job.tapAnalysis.address = address;
  job.tapAnalysis.location = { latitude: 34.4093, longitude: -84.3602 };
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
  assert.ok(!finalJob.activeQuote, "the cancelled run must not write a stale activeQuote over the lock");
  assert.ok(!finalJob.pipelineError, "the cancelled run must not write a stale pipelineError over the lock");
});

// ---------- Fix 4: send guard fails closed while eligibility is null ----------

test("client handoff: EstimateEngine send() refuses while eligibility is unchecked", async () => {
  const strippedSend = stripTypeScriptTypes(sendSource, { mode: "strip" });
  const makeSend = ({ sendEligibility, saved }) => {
    const messages = [];
    let fetchCalls = 0;
    let blobCalls = 0;
    const factory = new Function(
      "sendEligibility", "saved", "setMessage", "setBusy", "setSaved", "proposalBlob",
      "downloadBlob", "scope", "confirm", "alert", "fetch", "navigator", "window",
      `${strippedSend}\nreturn send;`,
    );
    const send = factory(
      sendEligibility,
      saved,
      (m) => messages.push(m),
      () => {},
      () => {},
      async () => { blobCalls++; return new Blob(["x"], { type: "application/pdf" }); },
      () => {},
      [],
      () => true,
      () => {},
      async () => { fetchCalls++; return { ok: true, json: async () => ({}) }; },
      {},
      { location: {} },
    );
    return { send, messages, counts: () => ({ fetchCalls, blobCalls }) };
  };

  const saved = { id: "est-1", customerEmail: "owner@example.com", status: "PREVIEWED", propertyAddress: "1 Test Way", customerName: "Owner", finalSellingPrice: 1000 };

  const pending = makeSend({ sendEligibility: null, saved });
  await pending.send();
  assert.equal(pending.messages.length, 1);
  assert.match(pending.messages[0], /not been verified yet/);
  assert.deepEqual(pending.counts(), { fetchCalls: 0, blobCalls: 0 }, "no send side effects may occur while eligibility is null");

  const ineligible = makeSend({ sendEligibility: { eligible: false, reason: "Not eligible test." }, saved });
  await ineligible.send();
  assert.deepEqual(ineligible.messages, ["Not eligible test."]);
  assert.deepEqual(ineligible.counts(), { fetchCalls: 0, blobCalls: 0 });

  const mismatch = makeSend({ sendEligibility: { eligible: true, estimateId: "other-id" }, saved });
  await mismatch.send();
  assert.equal(mismatch.messages.length, 1);
  assert.match(mismatch.messages[0], /not the verified current draft/);
  assert.deepEqual(mismatch.counts(), { fetchCalls: 0, blobCalls: 0 });

  // The two send buttons must be disabled while eligibility is null
  // (source assertions — button disabled expressions are JSX, not executable here).
  assert.ok(engineSrc.includes('disabled={!saved||saved.status==="DRAFT"||!sendEligibility||!sendEligibility.eligible}'), "Send to Customer must be disabled while eligibility is null");
  assert.ok(engineSrc.includes('disabled={busy||!sendEligibility||!sendEligibility.eligible}'), "Approve & Send must be disabled while eligibility is null");
});
