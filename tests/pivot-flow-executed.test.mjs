import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

register("./flow-harness/loader.mjs", import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { env } = await import("cloudflare:workers");
const { makeFakeD1 } = await import("./flow-harness/fake-d1.mjs");
env.DB = makeFakeD1();
env.DB.__exec(readFileSync(path.join(root, "drizzle", "0000_roofmax_estimate_engine.sql"), "utf8"));

const propertiesRoute = await import("../app/api/properties/route.ts");
const estimatesRoute = await import("../app/api/estimates/route.ts");
const flow = await import("../app/canvass-flow.ts");
const { computeComparison } = await import("../app/measurement-comparison.ts");

const USER = "flow-user-1";
const calls = [];

function makeRequest(url, method, body) {
  return {
    headers: new Headers({
      "oai-authenticated-user-id": USER,
      "content-type": "application/json",
    }),
    nextUrl: new URL("http://flow.test" + url),
    url: "http://flow.test" + url,
    method,
    json: async () => body ?? {},
  };
}

async function adapter(url, init = {}) {
  const method = (init.method || "GET").toUpperCase();
  const body = init.body ? JSON.parse(init.body) : undefined;
  calls.push({ method, url });

  const parsed = new URL("http://flow.test" + url);
  const pathname = parsed.pathname;
  const search = parsed.search;
  const req = makeRequest(url, method, body);

  let res;
  if (pathname === "/api/properties" && method === "PATCH") {
    res = await propertiesRoute.PATCH(req);
  } else if (pathname === "/api/properties" && method === "POST") {
    res = await propertiesRoute.POST(req);
  } else if (pathname === "/api/properties" && method === "GET") {
    res = await propertiesRoute.GET(req);
  } else if (pathname === "/api/estimates" && method === "GET") {
    res = await estimatesRoute.GET(req);
  } else if (pathname === "/api/estimates" && method === "POST") {
    res = await estimatesRoute.POST(req);
  } else if (pathname === "/api/estimates" && method === "PATCH") {
    res = await estimatesRoute.PATCH(req);
  } else {
    throw new Error(`Unhandled adapter route: ${method} ${pathname}${search}`);
  }

  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    json: async () => res.json(),
  };
}

const deps = { fetchFn: adapter, userId: USER };

const PRICING = {
  materialPerSquare: 185,
  laborPerSquare: 115,
  tearOffPerSquare: 65,
  steepPitchPerSquare: 35,
  complexRoofPercent: 8,
  accessoriesAllowance: 1250,
  overheadMarkupPercent: 18,
  targetMarginPercent: 35,
};

function pivotFigures(p) {
  return {
    netSquares: p.netSquares,
    totalSquares: p.totalSquares,
    dollars: p.dollars,
  };
}

function buildMeasurement(comparison, service, wastePercent) {
  return {
    areaSqFt: comparison.green.netSquares * 100,
    orderAreaSqFt: comparison.green.totalSquares * 100,
    squares: comparison.green.netSquares,
    segments: 1,
    averagePitchRatio: "9.5/12",
    wastePercent,
    imageryQuality: "HIGH",
    pivot: {
      service,
      bindingSource: "solar",
      provenance: comparison.provenance,
      blueBasis: comparison.blueBasis,
      pitchAssumed: comparison.bluePitchAssumed,
      green: pivotFigures(comparison.green),
      blue: pivotFigures(comparison.blue),
      combined: pivotFigures(comparison.combined),
    },
  };
}

test("executed flow: fresh No Need persists by coordinates with zero paid calls", async () => {
  calls.length = 0;

  const first = await adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({
      action: "canvassMark",
      latitude: 34.2071,
      longitude: -84.1403,
      canvassService: "no-need",
    }),
  });
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  const propertyId = firstBody.property.id;
  assert.equal(typeof propertyId, "string");
  assert.ok(propertyId.length > 0);
  assert.equal(firstBody.property.canvassService, "no-need");

  assert.equal(await flow.persistCanvassService(deps, propertyId, "no-need"), true);

  for (const call of calls) {
    assert.ok(
      call.url.startsWith("/api/properties"),
      `No Need path must not make paid calls, saw: ${call.method} ${call.url}`,
    );
  }

  const retap = await adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({
      action: "canvassMark",
      latitude: 34.2071,
      longitude: -84.1403,
      canvassService: "repair",
    }),
  });
  assert.equal(retap.status, 200);
  const retapBody = await retap.json();
  assert.equal(retapBody.property.id, propertyId);
  assert.equal(retapBody.property.canvassService, "repair");
});

test("executed flow: paid pipeline draft persists, rehydrates, supersedes, freezes at SENT", async () => {
  calls.length = 0;

  const propertyAddress = "4625 Belcrest Way, Cumming, GA 30040";
  const propRes = await adapter("/api/properties", {
    method: "POST",
    body: JSON.stringify({
      action: "canvassMark",
      address: propertyAddress,
      latitude: 34.2072,
      longitude: -84.1402,
      googlePlaceId: "flow-place-1",
      canvassService: "re-roof",
    }),
  });
  assert.equal(propRes.status, 200);
  const property = (await propRes.json()).property;
  assert.equal(typeof property.id, "string");
  assert.ok(property.id.length > 0);

  const comparison = computeComparison({
    segmentStats: [{ areaMeters2: 306.0, pitchDegrees: 40 }],
    record: { buildingSizeSqft: 4018, stories: 2, hasGarage: true },
    service: "re-roof",
    pricing: PRICING,
  });
  assert.ok(comparison.green, "comparison.green must exist");
  assert.ok(Math.abs(comparison.green.netSquares - 32.94) <= 0.1);
  assert.ok(comparison.blue, "comparison.blue must exist");
  assert.ok(comparison.combined, "comparison.combined must exist");

  const measurement = buildMeasurement(comparison, "re-roof", 18);

  const draftBody = {
    propertyId: property.id,
    propertyAddress,
    customerName: "Flow Owner",
    finalSellingPrice: comparison.green.dollars,
    measurement,
  };

  const draftRes = await adapter("/api/estimates", {
    method: "POST",
    body: JSON.stringify(draftBody),
  });
  assert.equal(draftRes.status, 200);
  const draftJson = await draftRes.json();
  const D1 = draftJson.id ?? draftJson.estimateId ?? draftJson.estimate?.id;
  assert.ok(D1, "draft id must be present");

  const stored = await flow.fetchPropertyEstimates(deps, property.id);
  assert.equal(stored.length, 1);
  const figures = flow.figuresFromPivot(stored[0].measurement.pivot);
  assert.deepEqual(figures.green, {
    netSquares: comparison.green.netSquares,
    totalSquares: comparison.green.totalSquares,
    dollars: comparison.green.dollars,
  });
  assert.equal(figures.bindingSource, "solar");

  assert.equal(await flow.supersedeUnsentDrafts(deps, property.id), 1);
  assert.equal(await flow.persistCanvassService(deps, property.id, "clean"), true);

  const measurement2 = buildMeasurement(comparison, "clean", 10);
  const draftBody2 = {
    propertyId: property.id,
    propertyAddress,
    customerName: "Flow Owner",
    finalSellingPrice: comparison.green.dollars,
    measurement: measurement2,
  };

  const draft2Res = await adapter("/api/estimates", {
    method: "POST",
    body: JSON.stringify(draftBody2),
  });
  assert.equal(draft2Res.status, 200);
  const draft2Json = await draft2Res.json();
  const D2 = draft2Json.id ?? draft2Json.estimateId ?? draft2Json.estimate?.id;
  assert.ok(D2, "second draft id must be present");

  const list = await flow.fetchPropertyEstimates(deps, property.id);
  const boundAreaSqFt = measurement2.areaSqFt;

  const ok = flow.evaluateSendEligibility({
    canvassService: "clean",
    estimates: list,
    boundAreaSqFt,
  });
  assert.equal(ok.eligible, true);
  assert.equal(ok.estimateId, D2);

  const wrong = flow.evaluateSendEligibility({
    canvassService: "repair",
    estimates: list,
    boundAreaSqFt,
  });
  assert.equal(wrong.eligible, false);

  const locked = flow.evaluateSendEligibility({
    canvassService: "no-need",
    estimates: list,
  });
  assert.equal(locked.eligible, false);

  const preFreeze = list.find((e) => e.id === D2);
  assert.ok(preFreeze, "D2 must be present pre-freeze");
  const preFreezePrice = preFreeze.finalSellingPrice;

  const freezeRes = await adapter("/api/estimates", {
    method: "PATCH",
    body: JSON.stringify({ id: D2, status: "SENT" }),
  });
  assert.equal(freezeRes.status, 200);

  const frozenRes = await adapter("/api/estimates", {
    method: "POST",
    body: JSON.stringify({ ...draftBody2, id: D2, finalSellingPrice: 1 }),
  });
  assert.equal(frozenRes.status, 409);

  const propPatchRes = await adapter("/api/properties", {
    method: "PATCH",
    body: JSON.stringify({ id: property.id, estimateAmount: 5 }),
  });
  assert.equal(propPatchRes.status, 200);

  const afterList = await flow.fetchPropertyEstimates(deps, property.id);
  const D2row = afterList.find((e) => e.id === D2);
  assert.ok(D2row, "D2 must still be present");
  assert.equal(D2row.status, "SENT");
  assert.equal(D2row.finalSellingPrice, preFreezePrice);
  assert.notEqual(preFreezePrice, 1);
  assert.notEqual(preFreezePrice, 5);

  assert.equal(await flow.supersedeUnsentDrafts(deps, property.id), 0);
});

test("labeled SOURCE ASSERTIONS — component wiring that requires a browser (not executed)", () => {
  const scoutingMap = readFileSync(path.join(root, "app", "ScoutingMap.tsx"), "utf8");
  const page = readFileSync(path.join(root, "app", "page.tsx"), "utf8");
  const estimateEngine = readFileSync(path.join(root, "app", "EstimateEngine.tsx"), "utf8");

  assert.match(
    scoutingMap,
    /existingRun\?\?beginRun\(item\.id\)/,
    "ScoutingMap must scope runs with single-token fallback",
  );
  assert.match(
    scoutingMap,
    /await create\(item,run\)/,
    "ScoutingMap must reuse saved estimate from create()",
  );
  assert.match(
    scoutingMap,
    /focusJob[\s\S]{0,400}canvassService==="no-need"/,
    "ScoutingMap must guard focusJob on no-need lock",
  );
  assert.match(
    scoutingMap,
    /historyFilter[^\]]*selectedSavedId/,
    "ScoutingMap drawHistory effect must depend on selectedSavedId near historyFilter",
  );
  assert.match(
    scoutingMap,
    /recordResult\.record\|\|recordResult\.footprintPlanSqft/,
    "ScoutingMap must fall back between record and footprintPlanSqft",
  );

  assert.ok(
    page.includes("boundMeasurement={"),
    "page.tsx must pass boundMeasurement prop",
  );
  assert.ok(
    page.includes("wasteOverridePercent={"),
    "page.tsx must pass wasteOverridePercent prop",
  );
  assert.ok(
    page.includes("/api/estimates?propertyId="),
    "page.tsx must fetch estimates via /api/estimates?propertyId=",
  );
  assert.ok(
    !page.includes("properties/${propertyId}/estimates"),
    "page.tsx must not use the legacy /api/properties/:id/estimates path",
  );

  assert.ok(
    estimateEngine.includes("sendEligibility.estimateId") ||
      estimateEngine.includes("sendEligibility?.estimateId"),
    "EstimateEngine must gate send on sendEligibility estimateId",
  );
});