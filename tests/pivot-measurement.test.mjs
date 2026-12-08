import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const mod = await import("../app/measurement-comparison.ts");
const {
  computeComparison,
  quoteFor,
  defaultQuote,
  bindingAfterServiceChange,
  wasteForService,
  pitchFactor,
} = mod;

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

function close(actual, expected, msg) {
  assert.ok(
    Math.abs(actual - expected) <= TOL,
    msg ?? `expected ${actual} to be within ${TOL} of ${expected}`,
  );
}

function fixture1(service = "re-roof") {
  return computeComparison({
    segmentStats: [{ areaMeters2: 3293 / 10.7639 }],
    record: { buildingSizeSqft: 4018, stories: 2, hasGarage: true },
    solarPitch: 9.5,
    pitchRatio: "9.5/12",
    service,
    pricing: PRICING,
  });
}

test("pitch factor matches the spec reference values", () => {
  assert.ok(Math.abs(pitchFactor(9.5) - 1.2754356554) <= 1e-9);
  assert.ok(Math.abs(pitchFactor(8) - 1.2019) <= 1e-3);
  assert.equal(wasteForService("re-roof"), 0.18);
  assert.equal(wasteForService("repair"), 0.18);
  assert.equal(wasteForService("clean"), 0.1);
});

test("fixture 1 — 4625 Belcrest: Green, Blue, Combined", () => {
  const comparison = fixture1("re-roof");
  const { green, blue, combined } = comparison;

  assert.ok(green, "green expected");
  assert.ok(blue, "blue expected");
  assert.ok(combined, "combined expected");

  close(green.netSquares, 32.93);
  close(green.totalSquares, 38.86);
  close(blue.netSquares, 33.81);
  close(blue.totalSquares, 39.9);
  close(combined.netSquares, 33.37);
  close(combined.totalSquares, 39.38);
  assert.equal(comparison.combinedLabel, "average");
  assert.equal(comparison.defaultSource, "solar");

  for (const figure of [green, blue, combined]) {
    assert.ok(Number.isFinite(figure.dollars));
    assert.ok(figure.dollars > 0);
  }
});

test("fixtures 2–4 — Blue from records alone", async (t) => {
  const cases = [
    { record: { buildingSizeSqft: 3917, stories: 2, hasGarage: true }, net: 33.14, total: 39.11 },
    { record: { buildingSizeSqft: 3524, stories: 2, hasGarage: true }, net: 30.53, total: 36.03 },
    { record: { buildingSizeSqft: 1824, stories: 2, hasGarage: true }, net: 19.17, total: 22.62 },
  ];

  for (const c of cases) {
    await t.test(`buildingSizeSqft ${c.record.buildingSizeSqft}`, () => {
      const comparison = computeComparison({
        segmentStats: null,
        record: c.record,
        solarPitch: 9.5,
        pitchRatio: "9.5/12",
        service: "re-roof",
        pricing: PRICING,
      });
      assert.equal(comparison.green, null);
      assert.ok(comparison.blue);
      close(comparison.blue.netSquares, c.net);
      close(comparison.blue.totalSquares, c.total);
    });
  }
});

test("Clean applies the 10% waste factor", () => {
  const comparison = fixture1("clean");
  assert.ok(comparison.green);
  assert.ok(comparison.blue);
  close(comparison.green.totalSquares, 32.93 * 1.1);
  close(comparison.blue.totalSquares, 33.81 * 1.1);
});

test("Solar unavailable: binding defaults to Records and Combined is Records only", () => {
  const comparison = computeComparison({
    segmentStats: null,
    record: { buildingSizeSqft: 4018, stories: 2, hasGarage: true },
    solarPitch: null,
    pitchRatio: null,
    service: "re-roof",
    pricing: PRICING,
  });

  assert.equal(comparison.green, null);
  assert.equal(comparison.bluePitchAssumed, true);
  assert.equal(comparison.combinedLabel, "Records only");
  assert.equal(comparison.defaultSource, "records");

  const quote = defaultQuote(comparison, "re-roof", PRICING, null, 0);
  assert.ok(quote);
  assert.equal(quote.source, "records");
});

test("Both sources unavailable: no default, no quote", () => {
  const comparison = computeComparison({
    segmentStats: null,
    record: null,
    solarPitch: null,
    pitchRatio: null,
    service: "re-roof",
    pricing: PRICING,
  });

  assert.equal(comparison.green, null);
  assert.equal(comparison.blue, null);
  assert.equal(comparison.combined, null);
  assert.equal(comparison.defaultSource, null);
  assert.equal(defaultQuote(comparison, "re-roof", PRICING, null, 0), null);
  assert.equal(
    quoteFor("manual", comparison, "re-roof", PRICING, null, 0),
    null,
  );

  const manual = quoteFor("manual", comparison, "re-roof", PRICING, null, 0, 30);
  assert.ok(manual);
  close(manual.netSquares, 30);
  close(manual.totalSquares, 35.4);
});

test("Binding resets on service change", () => {
  const comparison = fixture1("re-roof");
  const manualQuote = quoteFor(
    "manual",
    comparison,
    "re-roof",
    PRICING,
    "9.5/12",
    1,
    40,
  );
  assert.ok(manualQuote);
  assert.equal(manualQuote.source, "manual");

  const result = bindingAfterServiceChange(
    manualQuote,
    comparison,
    "repair",
    PRICING,
    "9.5/12",
    1,
  );
  assert.ok(result, "binding expected after service change");
  assert.equal(result.source, "solar");
  close(result.netSquares, 32.93);
});

test("No Need flow makes zero external calls", async () => {
  const scoutingMap = await readFile(
    new URL("../app/ScoutingMap.tsx", import.meta.url),
    "utf8",
  );

  const selectStart = scoutingMap.indexOf("async function select(");
  const createStart = scoutingMap.indexOf("async function create(");
  assert.ok(selectStart >= 0, "select() not found");
  assert.ok(createStart > selectStart, "create() not found after select()");

  const selectBody = scoutingMap.slice(selectStart, createStart);

  for (const pattern of [
    /\/api\/analyze/,
    /reverse-geocode/,
    /\/api\/tracerfy/,
    /property-records/,
    /mask-outline/,
    /\/api\/properties/,
  ]) {
    assert.doesNotMatch(selectBody, pattern, `unexpected call matching ${pattern}`);
  }

  assert.match(scoutingMap, /No Need — locked/);
  assert.doesNotMatch(scoutingMap, /property-snapshot/);
  assert.doesNotMatch(scoutingMap, /property-search\/lookup/);

  const propertyRecords = await readFile(
    new URL("../app/property-records.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(propertyRecords, /tracerfy\.com/);
});

test("Records figure is disabled when the record is missing", () => {
  const comparison = computeComparison({
    segmentStats: [{ areaMeters2: 3293 / 10.7639 }],
    record: null,
    solarPitch: 9.5,
    pitchRatio: "9.5/12",
    service: "re-roof",
    pricing: PRICING,
  });

  assert.equal(comparison.combinedLabel, "Solar only");
  assert.equal(comparison.defaultSource, "solar");
  assert.equal(
    quoteFor("records", comparison, "re-roof", PRICING, "9.5/12", 1),
    null,
  );
});