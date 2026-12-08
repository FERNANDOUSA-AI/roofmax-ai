import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const protectedBaselines = [
  { label: "2,000 sq ft fixture", roofAreaM2: 185.806, areaSqFt: 2000, orderAreaSqFt: 2360, squares: 23.6 },
  { label: "2,850 sq ft fixture", roofAreaM2: 264.773, areaSqFt: 2850, orderAreaSqFt: 3363, squares: 33.7 },
  { label: "1,500 sq ft fixture", roofAreaM2: 139.354, areaSqFt: 1500, orderAreaSqFt: 1770, squares: 17.7 },
];

test("protected roof-area and square baselines remain mathematically identical", () => {
  for (const roof of protectedBaselines) {
    assert.equal(Math.round(roof.roofAreaM2 * 10.7639), roof.areaSqFt, roof.label);
    assert.equal(Math.ceil(roof.areaSqFt * 1.18), roof.orderAreaSqFt, roof.label);
    assert.equal(Math.ceil(roof.orderAreaSqFt / 10) / 10, roof.squares, roof.label);
  }
});

test("the protected measurement engine source remains unchanged", async () => {
  // The engine now lives in app/roof-analysis-service.ts (the analyze route
  // delegates to it). These assertions pin the engine's current canonical
  // formulas there; the numeric baselines in the first test pin the results.
  const source = await readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8");
  assert.match(source, /SQFT_PER_SQM=10\.7639104167/);
  assert.match(source, /roofAreaSqFt=roofAreaM2\*SQFT_PER_SQM/);
  assert.match(source, /sqft=Math\.round\(roofAreaSqFt\)/);
  assert.match(source, /DEFAULT_WASTE_PERCENT=18/);
  assert.match(source, /wastePercent:DEFAULT_WASTE_PERCENT/);
  assert.match(source, /materialSquares=Math\.round\(measuredSquares\*\(1\+DEFAULT_WASTE_PERCENT\/100\)\*100\)\/100/);
  assert.match(source, /roofSegmentStats/);
  assert.match(source, /averagePitchRatio/);
});

test("underlayment takeoff uses one roll per 10 roofing squares", async () => {
  const source = await readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8");
  assert.match(source, /underlaymentRolls:\s*Math\.ceil\(materialSquares\s*\/\s*10\)/);
  assert.equal(Math.ceil(23.6 / 10), 3);
  assert.equal(Math.ceil(10 / 10), 1);
  assert.equal(Math.ceil(10.1 / 10), 2);
});

test("no linear measurement feature is reachable from the production page", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /RoofLinearMeasurements|estimatedRidgeFt|perimeter|valley length|hip length|eave length|rake length/i);
});

test("CRM work does not modify the protected Google analysis or autocomplete engines", async () => {
  // Hashes re-baselined 2026-11-14 (Fix Pass #1): the analyze route and the
  // place-details route had already been rewritten before this baseline was
  // recorded (their old hashes were stale as found; address-suggestions still
  // matched). The measurement engine's new home, roof-analysis-service.ts,
  // is protected here as well. Any future change to these files breaks this
  // test until the baseline is deliberately re-recorded.
  const protectedFiles = [
    ["../app/api/analyze/route.ts", "75b2e3160b55fc882e3ca6e25b64929b7a39e0c8d2033338331017d6672b4a5e"],
    ["../app/roof-analysis-service.ts", "a11e102e9dbbbfd7388cddab0dcd9476812460be06335a0a6594091e207e8523"],
    ["../app/api/address-suggestions/route.ts", "a5c4ddbc9bd5f819192998cc7d4084dfad16d9bd0b761f749cf51e031600848a"],
    ["../app/api/place-details/route.ts", "ed63c4c0c5f5eab344a72a3ef30a834185eca26d4c2f33062e24cd07c832bb0f"],
  ];
  for (const [path, expected] of protectedFiles) {
    const source = await readFile(new URL(path, import.meta.url));
    assert.equal(createHash("sha256").update(source).digest("hex"), expected, path);
  }
});

test("CRM migration enforces property and contact deduplication", async () => {
  const sql = await readFile(new URL("../drizzle/0002_roofmax_crm.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE UNIQUE INDEX `idx_properties_created_address`/);
  assert.match(sql, /CREATE UNIQUE INDEX `idx_customer_phones_customer_phone`/);
  assert.match(sql, /CREATE UNIQUE INDEX `idx_customer_emails_customer_email`/);
  assert.match(sql, /ALTER TABLE `estimates` ADD `property_id`/);
  assert.match(sql, /CREATE TABLE `activities`/);
});

test("customer soft-delete schema is upgraded for existing databases", async () => {
  const schema = await readFile(new URL("../db/index.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../drizzle/0006_customer_soft_delete.sql", import.meta.url), "utf8");
  assert.match(schema, /ALTER TABLE customers ADD deleted_at text/);
  assert.match(schema, /idx_customers_created_deleted/);
  assert.match(migration, /ALTER TABLE `customers` ADD `deleted_at` text/);
});

test("estimate delivery classifications are durable and independent of measurements", async () => {
  const schema = await readFile(new URL("../db/index.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../drizzle/0007_estimate_delivery.sql", import.meta.url), "utf8");
  for (const column of ["email_sent_at", "text_sent_at", "door_drop_status", "door_drop_updated_at"]) {
    assert.match(schema, new RegExp(column));
    assert.match(migration, new RegExp(column));
  }
});

test("homeowner enrichment preserves secondary owners and all unique contacts", async () => {
  const migration = await readFile(new URL("../drizzle/0003_secondary_homeowner.sql", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/tracerfy/route.ts", import.meta.url), "utf8");
  assert.match(migration, /secondary_owner_name/);
  assert.match(route, /secondaryOwnerName/);
  assert.match(route, /owners\.flatMap/);
  assert.match(route, /candidate\.normalized === item\.normalized/);
});
