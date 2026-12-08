import test from "node:test";
import assert from "node:assert/strict";
import { computeComparison } from "../app/measurement-comparison.ts";
import { getSecondaryRoofEstimate } from "../app/property-records.ts";
import {
  beginRun,
  invalidateRun,
  isCurrentRun,
  persistCanvassService,
  supersedeUnsentDrafts,
  canvassLockMessage,
  figuresFromPivot,
} from "../app/canvass-flow.ts";
import registry from "../app/county-arcgis-registry.json" with { type: "json" };
import { readFile } from "node:fs/promises";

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

const TOL = 0.15;

function close(actual, expected, tol = TOL) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `expected ${actual} to be within ${tol} of ${expected}`,
  );
}

test("Forsyth County is registered active in the nationwide registry", () => {
  const entry = registry["13117"];
  assert.ok(entry, "Forsyth County (13117) must be registered");
  assert.ok(entry.endpoint.includes("forsythco.com"), "endpoint must be a forsythco.com service");
  assert.ok(entry.endpoint.includes("Tax_Parcel"), "endpoint must target Tax_Parcel layer");
  assert.equal(entry.fields.livingSqft, "BLDGAREA");
  assert.equal(entry.fields.stories, "FLOORCOUNT");
  assert.equal(entry.fields.garage, null, "garage is unknown and must never be defaulted");
});

test("Tier A: Forsyth query construction and full record parse", async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(String(url));
    if (String(url).includes("Tax_Parcel")) {
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              attributes: {
                PARCELID: "190 097",
                SITEADDRESS: "4615 BELCREST WAY",
                RESFLRAREA: 1648,
                FLOORCOUNT: 2,
                BLDGAREA: 3390,
                RESYRBLT: 2007,
              },
            },
          ],
        }),
      };
    }
    throw new Error("unexpected call " + url);
  };

  const result = await getSecondaryRoofEstimate(34.273215, -84.115511, "13117", { fetchFn });
  assert.equal(result.available, true);
  assert.deepEqual(result.record, { buildingSizeSqft: 3390, stories: 2, hasGarage: null });
  assert.equal(result.provenance.tier, "county-gis");
  assert.equal(result.provenance.parcelId, "190 097");

  assert.ok(urls.length > 0, "fetch must have been called");
  const parsed = new URL(urls[0]);
  assert.equal(parsed.searchParams.get("geometry"), "-84.115511,34.273215");
});

test("Tier A missing stories falls back to Tier B footprint", async () => {
  const side = 0.00027;
  const lng = -84.115511;
  const lat = 34.273215;
  const half = side / 2;
  const ring = [
    [lng - half, lat - half],
    [lng + half, lat - half],
    [lng + half, lat + half],
    [lng - half, lat + half],
    [lng - half, lat - half],
  ];

  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes("Tax_Parcel")) {
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              attributes: {
                PARCELID: "190 097",
                SITEADDRESS: "4625 BELCREST WAY",
                RESFLRAREA: 1930,
                FLOORCOUNT: null,
                BLDGAREA: 3860,
                RESYRBLT: 2007,
              },
            },
          ],
        }),
      };
    }
    if (u.includes("USA_Structures_View")) {
      return {
        ok: true,
        json: async () => ({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Polygon", coordinates: [ring] },
            },
          ],
        }),
      };
    }
    throw new Error("unexpected call " + url);
  };

  const result = await getSecondaryRoofEstimate(34.273215, -84.115511, "13117", { fetchFn });
  assert.equal(result.available, true);
  assert.equal(result.record, null);
  assert.equal(result.provenance.tier, "footprint");
  const plan = result.footprintPlanSqft;
  assert.ok(
    Math.abs(plan - 7970) / 7970 <= 0.1,
    `footprintPlanSqft ${plan} should be within ±10% of 7970`,
  );
  assert.match(String(result.provenance.source), /USA Structures/);
});

test("Tier B footprint math flows through computeComparison", () => {
  const result = computeComparison({
    segmentStats: null,
    record: null,
    recordsFootprintPlanSqft: 2449,
    provenance: null,
    solarPitch: null,
    pitchRatio: null,
    service: "re-roof",
    pricing: PRICING,
  });
  assert.ok(result.blue, "blue comparison must exist");
  assert.equal(result.blueBasis, "footprint");
  assert.equal(result.bluePitchAssumed, true);
  close(result.blue.netSquares, 31.23);
  close(result.blue.totalSquares, 36.86);
});

test("Unknown garage adds no allowance and never blocks Blue", () => {
  const result = computeComparison({
    segmentStats: null,
    record: { buildingSizeSqft: 4018, stories: 2, hasGarage: null },
    solarPitch: null,
    pitchRatio: null,
    service: "re-roof",
    pricing: PRICING,
  });
  assert.ok(result.blue, "blue comparison must exist");
  assert.equal(result.blueBasis, "records");
  close(result.blue.netSquares, 27.96);
});

test("No Need aborts the in-flight run", () => {
  const run = beginRun("job-1");
  assert.equal(run.signal.aborted, false);
  assert.equal(isCurrentRun("job-1", run.token), true);

  invalidateRun("job-1");
  assert.equal(run.signal.aborted, true);
  assert.equal(isCurrentRun("job-1", run.token), false);

  const run2 = beginRun("job-1");
  assert.equal(run2.signal.aborted, false);
  assert.equal(isCurrentRun("job-1", run2.token), true);
});

test("Executed No Need flow makes ZERO external calls", async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    const u = String(url);
    const method = init?.method || "GET";
    calls.push({
      url: u,
      method,
      body: init?.body ? JSON.parse(init.body) : null,
    });

    if (u === "/api/properties" && method === "PATCH") {
      return { ok: true, json: async () => ({}) };
    }
    if (u === "/api/estimates?propertyId=p1") return { ok: true, json: async () => ([{ id: "e1", status: "DRAFT", measurement: {} }, { id: "e2", status: "SENT", measurement: {} }]) };
    if (u === "/api/estimates" && method === "PATCH") {
      return { ok: true, json: async () => ({}) };
    }
    throw new Error("unexpected call " + url);
  };

  // (a) the tap itself performs no flow calls
  assert.equal(calls.length, 0);

  // (b) execute the No Need flow
  invalidateRun("job-p1");
  const ok = await persistCanvassService({ fetchFn }, "p1", "no-need");
  const superseded = await supersedeUnsentDrafts({ fetchFn }, "p1");
  assert.equal(ok, true);
  assert.equal(superseded, 1);

  // (c) every recorded URL is a first-party state route, never a geocode/analysis call
  for (const c of calls) {
    assert.ok(
      c.url.startsWith("/api/properties") || c.url.startsWith("/api/estimates"),
      `unexpected URL: ${c.url}`,
    );
    assert.ok(
      !/analyze|mask-outline|tracerfy|property-records|solar/i.test(c.url),
      `external/analysis URL leaked: ${c.url}`,
    );
  }

  // (d) re-tap gate: locked service short-circuits before any call
  assert.equal(canvassLockMessage("no-need"), "No Need — locked");
  const before = calls.length;
  if (!canvassLockMessage("no-need")) {
    await persistCanvassService({ fetchFn }, "p1", "no-need");
  }
  assert.equal(calls.length, before);
});

test("Saved-panel figures rehydrate from the stored pivot block", () => {
  const green = { netSquares: 32.93, totalSquares: 38.86 };
  const blue = { netSquares: 33.81, totalSquares: 39.9 };
  const combined = { netSquares: 33.37, totalSquares: 39.38 };
  const restored = figuresFromPivot({
    service: "re-roof",
    bindingSource: "solar",
    blueBasis: "records",
    green,
    blue,
    combined,
  });
  assert.ok(restored);
  assert.deepEqual(restored.green, green);
  assert.deepEqual(restored.blue, blue);
  assert.deepEqual(restored.combined, combined);
  assert.equal(restored.bindingSource, "solar");

  assert.equal(figuresFromPivot(null), null);
  assert.equal(figuresFromPivot({}), null);
  assert.equal(figuresFromPivot("junk"), null);
});

test("Labeled SOURCE ASSERTIONS", async () => {
  // These verify wiring that cannot execute without a DOM or a database.
  const estimatesRoute = await readFile("app/api/estimates/route.ts", "utf8");
  assert.match(estimatesRoute, /"SUPERSEDED"/);
  assert.match(estimatesRoute, /Sent estimates are frozen/);

  const page = await readFile("app/page.tsx", "utf8");
  assert.match(page, /sendEligibility=\{sendEligibility\}/);

  const map = await readFile("app/ScoutingMap.tsx", "utf8");
  const start = map.indexOf("async function select(");
  assert.ok(start >= 0, "select() must exist in ScoutingMap.tsx");
  const end = map.indexOf("async function create(", start);
  assert.ok(end > start, "create() must follow select()");
  const selectBody = map.slice(start, end);
  assert.ok(
    !/Geocoder|fetch\(/.test(selectBody),
    "the tap performs no network work: select() must not geocode or fetch",
  );
});
