// Damage Notes + Insurance subtabs inside the customer record
// (Fernando's explicit order, Nov 17, 2026 voice call — "Start the build now").
//
// Executed coverage: the real /api/crm PATCH+GET round-trip against a fake D1
// (node:sqlite), the real normalizeDamageTypes from app/api/crm-utils.ts, and
// the real parseDamageTypes extracted from app/CRMWorkspace.tsx.
// Source coverage: schema columns, migration 0012 + journal, ensure guards,
// subtab markup and field bindings.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { register, stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

register("./flow-harness/loader.mjs", import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

const { env } = await import("cloudflare:workers");
const { makeFakeD1 } = await import("./flow-harness/fake-d1.mjs");
env.DB = makeFakeD1();
env.DB.__exec(read("drizzle/0000_roofmax_estimate_engine.sql"));

const dbModule = await import("../db/index.ts");
await dbModule.ensureCrmSchema();
await dbModule.ensureEstimateCrmSchema();
await dbModule.ensureCanvassSchema();

const crmRoute = await import("../app/api/crm/route.ts");
const { DAMAGE_TYPES, normalizeDamageTypes } = await import("../app/api/crm-utils.ts");

const USER = "damage-insurance-user-1";
const CUSTOMER_ID = "cust-damage-1";
const LEGACY_ID = "cust-legacy-1";

function makeRequest(method, body) {
  return {
    headers: new Headers({ "oai-authenticated-user-id": USER, "content-type": "application/json" }),
    nextUrl: new URL("http://crm.test/api/crm"),
    url: "http://crm.test/api/crm",
    method,
    json: async () => body ?? {},
  };
}

function seedCustomer(id, displayName) {
  const now = new Date().toISOString();
  env.DB.prepare("INSERT INTO customers (id, display_name, first_name, last_name, owner_entity_type, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'Individual', ?, 'MANUAL', ?, ?, ?)")
    .bind(id, displayName, "Test", "Owner", displayName.toLowerCase(), USER, now, now).run();
}
seedCustomer(CUSTOMER_ID, "Damage Test Owner");
seedCustomer(LEGACY_ID, "Legacy Owner");

async function patchCustomer(body) {
  const response = await crmRoute.PATCH(makeRequest("PATCH", body));
  return { status: response.status, body: await response.json() };
}
async function getCustomer(id) {
  const response = await crmRoute.GET(makeRequest("GET"));
  const data = await response.json();
  return data.customers.find((customer) => customer.id === id);
}

// ---------- executed: server-side damage-type normalization ----------

test("normalizeDamageTypes filters, dedupes, and orders canonically", () => {
  assert.deepEqual(DAMAGE_TYPES, ["Wind damage", "Hail damage", "Missing shingles"]);
  assert.deepEqual(normalizeDamageTypes(null), []);
  assert.deepEqual(normalizeDamageTypes(undefined), []);
  assert.deepEqual(normalizeDamageTypes(42), []);
  assert.deepEqual(normalizeDamageTypes("not json"), []);
  assert.deepEqual(normalizeDamageTypes('{"a":1}'), []);
  assert.deepEqual(normalizeDamageTypes('["Hail damage","Hail damage","Bogus"]'), ["Hail damage"]);
  assert.deepEqual(normalizeDamageTypes(["Missing shingles", "Wind damage"]), ["Wind damage", "Missing shingles"]);
  assert.deepEqual(normalizeDamageTypes('["Missing shingles","Wind damage"]'), ["Wind damage", "Missing shingles"]);
});

// ---------- executed: PATCH → GET round-trip ----------

test("PATCH stores damage + insurance fields and GET returns them", async () => {
  const { status, body } = await patchCustomer({
    id: CUSTOMER_ID, displayName: "Damage Test Owner", phones: [], emails: [],
    damageTypes: ["Missing shingles", "Wind damage", "Bogus"],
    damageNotes: "  Wind lifted shingles on the north slope. ",
    insuranceClaimNumber: "CLM-123", insurancePolicyNumber: "POL-9",
    insuranceAdjusterName: "Sam Adjuster", insuranceAdjusterPhone: "404-555-0100",
    insuranceAdjusterEmail: "sam@carrier.example", insuranceNotes: "Adjuster meeting Friday.",
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.damageTypes, '["Wind damage","Missing shingles"]', "stored as canonical JSON, unknown label filtered");
  assert.equal(body.damageNotes, "Wind lifted shingles on the north slope.", "notes trimmed");
  assert.equal(body.insuranceClaimNumber, "CLM-123");
  assert.equal(body.insurancePolicyNumber, "POL-9");
  assert.equal(body.insuranceAdjusterName, "Sam Adjuster");
  assert.equal(body.insuranceAdjusterPhone, "404-555-0100");
  assert.equal(body.insuranceAdjusterEmail, "sam@carrier.example");
  assert.equal(body.insuranceNotes, "Adjuster meeting Friday.");

  const fetched = await getCustomer(CUSTOMER_ID);
  assert.equal(fetched.damageTypes, '["Wind damage","Missing shingles"]');
  assert.equal(fetched.insuranceClaimNumber, "CLM-123");
  assert.equal(fetched.insuranceAdjusterEmail, "sam@carrier.example");
});

test("PATCH with the new keys omitted preserves the stored values", async () => {
  const { status, body } = await patchCustomer({ id: CUSTOMER_ID, displayName: "Damage Test Owner", phones: [], emails: [] });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.damageTypes, '["Wind damage","Missing shingles"]');
  assert.equal(body.insuranceClaimNumber, "CLM-123");
  assert.equal(body.damageNotes, "Wind lifted shingles on the north slope.");
});

test("PATCH with explicit empty values clears the fields", async () => {
  const { status, body } = await patchCustomer({
    id: CUSTOMER_ID, displayName: "Damage Test Owner", phones: [], emails: [],
    damageTypes: [], insuranceClaimNumber: "", damageNotes: "   ",
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.damageTypes, null);
  assert.equal(body.insuranceClaimNumber, null);
  assert.equal(body.damageNotes, null);
});

test("PATCH rejects an invalid adjuster email before writing anything", async () => {
  const { status, body } = await patchCustomer({
    id: CUSTOMER_ID, displayName: "Damage Test Owner", phones: [], emails: [],
    insuranceAdjusterEmail: "not-an-email", insuranceClaimNumber: "SHOULD-NOT-SAVE",
  });
  assert.equal(status, 400);
  assert.match(body.error, /adjuster email/i);
  const fetched = await getCustomer(CUSTOMER_ID);
  assert.equal(fetched.insuranceClaimNumber, null, "the rejected PATCH wrote nothing");
  assert.equal(fetched.insuranceAdjusterEmail, "sam@carrier.example");
});

test("legacy customer with NULL damage/insurance columns loads cleanly", async () => {
  const fetched = await getCustomer(LEGACY_ID);
  assert.equal(fetched.damageTypes, null);
  assert.equal(fetched.insuranceClaimNumber, null);
  assert.equal(fetched.insuranceNotes, null);
});

// ---------- executed: client-side parse (extracted from CRMWorkspace.tsx) ----------

function extractFunction(src, marker) {
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `extraction marker not found: ${marker}`);
  const open = src.indexOf("{", start);
  let depth = 0, state = "code";
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (state === "code") {
      if (c === "'") state = "sq";
      else if (c === '"') state = "dq";
      else if (c === "`") state = "tpl";
      else if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) return src.slice(start, i + 1); }
    } else if (state === "sq" && c === "'") state = "code";
    else if (state === "dq" && c === '"') state = "code";
    else if (state === "tpl" && c === "`") state = "code";
  }
  throw new Error(`unterminated function: ${marker}`);
}

test("client parseDamageTypes matches the server contract", () => {
  const src = read("app/CRMWorkspace.tsx");
  const optionsMatch = src.match(/const damageTypeOptions=(\[[^\]]*\]);/);
  assert.ok(optionsMatch, "damageTypeOptions const present in CRMWorkspace.tsx");
  const damageTypeOptions = JSON.parse(optionsMatch[1].replace(/'/g, '"'));
  assert.deepEqual(damageTypeOptions, [...DAMAGE_TYPES], "client and server damage-type lists are identical");
  const stripped = stripTypeScriptTypes(extractFunction(src, "function parseDamageTypes"), { mode: "strip" });
  const parseDamageTypes = new Function("damageTypeOptions", `${stripped} return parseDamageTypes;`)(damageTypeOptions);
  assert.deepEqual(parseDamageTypes(null), []);
  assert.deepEqual(parseDamageTypes(undefined), []);
  assert.deepEqual(parseDamageTypes("not json"), []);
  assert.deepEqual(parseDamageTypes('{"a":1}'), []);
  assert.deepEqual(parseDamageTypes('["Missing shingles","Wind damage","Bogus"]'), ["Wind damage", "Missing shingles"]);
  assert.deepEqual(parseDamageTypes(["Hail damage", "Hail damage"]), ["Hail damage"], "an already-array draft value survives re-normalization");
  assert.deepEqual(parseDamageTypes('["Wind damage","Missing shingles"]'), ["Wind damage", "Missing shingles"], "the stored JSON round-trips into the checkbox state");
});

// ---------- source: schema, migration, ensure guards, UI ----------

test("schema, migration 0012, journal, and ensure guards carry the 8 columns", () => {
  const columns = ["damage_types", "damage_notes", "insurance_claim_number", "insurance_policy_number", "insurance_adjuster_name", "insurance_adjuster_phone", "insurance_adjuster_email", "insurance_notes"];
  const schema = read("db/schema.ts");
  for (const column of columns) assert.ok(schema.includes(`text("${column}")`), `db/schema.ts missing ${column}`);
  const migration = read("drizzle/0012_customer_damage_insurance.sql");
  for (const column of columns) assert.ok(migration.includes(`ALTER TABLE \`customers\` ADD \`${column}\` text;`), `migration missing ${column}`);
  const journal = JSON.parse(read("drizzle/meta/_journal.json"));
  const entry = journal.entries.find((item) => item.idx === 12);
  assert.ok(entry, "journal has idx 12");
  assert.equal(entry.tag, "0012_customer_damage_insurance");
  const ensure = read("db/index.ts");
  for (const column of columns) assert.ok(ensure.includes(`"${column}"`), `db/index.ts ensure guard missing ${column}`);
});

test("regression guards: omitted fields are never written, link merge reads the latest draft", () => {
  const route = read("app/api/crm/route.ts");
  for (const key of ["damageTypes", "damageNotes", "insuranceClaimNumber", "insurancePolicyNumber", "insuranceAdjusterName", "insuranceAdjusterPhone", "insuranceAdjusterEmail", "insuranceNotes"])
    assert.ok(route.includes(`...(body.${key} === undefined ? {} : { ${key}: ${key}Value })`), `PATCH must conditionally spread ${key} so an omitted key cannot overwrite a concurrent save`);
  const src = read("app/CRMWorkspace.tsx");
  assert.ok(src.includes("setDraft((current:any)=>({"), "link refresh merges into the latest draft via a functional update");
  assert.ok(src.includes("damageTypes:current.damageTypes"), "link merge preserves the latest damage types");
  const css = read("app/crm-editor.css");
  assert.ok(css.includes(".record-tab-panel .property-record-selects select{font-size:14px"), "property tab selects use field-readable sizes");
});

test("customer editor exposes the four subtabs and the new field bindings", () => {
  const src = read("app/CRMWorkspace.tsx");
  const navStart = src.indexOf('<nav className="customer-subtabs"');
  const firstButton = src.slice(navStart, src.indexOf("</button>", navStart));
  assert.ok(/lifecycleStatus\s*===\s*"CUSTOMER"/.test(firstButton), "first subtab label is lifecycle-driven");
  assert.ok(firstButton.includes('"Customer Details"') && firstButton.includes('"Prospect Details"'), "first subtab carries both lifecycle labels");
  for (const label of ["Property Details", "Damage Notes", "Insurance"]) assert.ok(src.includes(`>${label}</button>`), `subtab button missing: ${label}`);
  assert.ok(src.includes('className="damage-type-option"'), "big damage-type checkbox rows present");
  assert.ok(src.includes('checked={draft.damageTypes.includes(type)}'), "damage checkboxes bind to the draft array");
  for (const key of ["damageNotes", "insuranceClaimNumber", "insurancePolicyNumber", "insuranceAdjusterName", "insuranceAdjusterPhone", "insuranceAdjusterEmail", "insuranceNotes"])
    assert.ok(src.includes(`field("${key}"`), `editor binding missing: ${key}`);
  assert.ok(src.includes("normalizeCustomerDraft(structuredClone(customer))"), "draft normalized on open");
  assert.ok(src.includes("No property is linked to this customer yet."), "property tab has an empty state");
  const css = read("app/crm-editor.css");
  assert.ok(css.includes(".customer-subtabs"), "subtab styles present");
  assert.ok(css.includes(".damage-type-option"), "damage option styles present");
});
