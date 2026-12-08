import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { register } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

register("./flow-harness/loader.mjs", import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

const { env } = await import("cloudflare:workers");
const { makeFakeD1 } = await import("./flow-harness/fake-d1.mjs");

env.DB = makeFakeD1();

for (const file of [
  "0000_roofmax_estimate_engine.sql",
  "0001_waste_factor_18.sql",
  "0002_roofmax_crm.sql",
  "0003_secondary_homeowner.sql",
  "0004_property_trash.sql",
  "0005_property_trash_marker.sql",
  "0006_customer_soft_delete.sql",
  "0007_estimate_delivery.sql",
  "0008_field_scouting.sql",
  "0009_multi_building.sql",
  "0010_tasks.sql",
  "0011_unified_property_type.sql",
  "0012_customer_damage_insurance.sql",
  "0013_prospect_lifecycle.sql",
]) {
  env.DB.__exec(read("drizzle/" + file));
}

function makeRequest(method, body) {
  const url = "http://crm.test/api/crm";
  const init = {
    method,
    headers: {
      "oai-authenticated-user-id": "prospects-storage-user",
      "content-type": "application/json",
    },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const req = new Request(url, init);
  req.nextUrl = new URL(url);
  return req;
}

async function customerColumns() {
  const res = await env.DB.prepare("PRAGMA table_info(customers)").all();
  const rows = res && Array.isArray(res.results) ? res.results : [];
  return rows.map((row) => row.name);
}

test("migrated fixture already carries the lifecycle columns", async () => {
  const names = await customerColumns();
  assert.equal(names.filter((name) => name === "lifecycle_status").length, 1, "lifecycle_status must exist exactly once");
  assert.equal(names.filter((name) => name === "converted_at").length, 1, "converted_at must exist exactly once");
});

test("ensure guards are a clean no-op on the migrated database", async () => {
  const dbModule = await import("../db/index.ts");
  await dbModule.ensureCrmSchema();
  await dbModule.ensureEstimateCrmSchema();
  await dbModule.ensureCanvassSchema();
  const names = await customerColumns();
  assert.equal(names.filter((name) => name === "lifecycle_status").length, 1, "lifecycle_status must remain present exactly once");
  assert.equal(names.filter((name) => name === "converted_at").length, 1, "converted_at must remain present exactly once");
});

test("CRM GET works on the migrated database", async () => {
  const crmRoute = await import("../app/api/crm/route.ts");
  const response = await crmRoute.GET(makeRequest("GET"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(Array.isArray(payload.customers), "response must include a customers array");
});