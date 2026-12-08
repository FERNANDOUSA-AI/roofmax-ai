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

const USER = "prospects-user-1";

function makeRequest(method, body) {
  return {
    headers: new Headers({
      "oai-authenticated-user-id": USER,
      "content-type": "application/json",
    }),
    nextUrl: new URL("http://crm.test/api/crm"),
    url: "http://crm.test/api/crm",
    method,
    json: async () => body ?? {},
  };
}

async function patchCustomer(body) {
  const res = await crmRoute.PATCH(makeRequest("PATCH", body));
  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
}

async function getCustomer(id) {
  const res = await crmRoute.GET(makeRequest("GET"));
  const body = await res.json();
  const customers = body?.customers ?? [];
  return customers.find((c) => c.id === id) ?? null;
}

function extractFunction(source, signature) {
  const sigIndex = source.indexOf(signature);
  if (sigIndex < 0) throw new Error(`Signature not found: ${signature}`);
  const braceStart = source.indexOf("{", sigIndex);
  if (braceStart < 0) throw new Error(`Brace not found for: ${signature}`);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(sigIndex, i + 1);
      }
    }
  }
  throw new Error(`Unbalanced braces for: ${signature}`);
}

function evalFunction(name, deps) {
  const workspace = read("app/CRMWorkspace.tsx");
  const sigMap = {
    formatPhone: "function formatPhone(",
    phoneHref: "function phoneHref(",
    isCustomerRecord: "function isCustomerRecord(",
    prospectStage: "function prospectStage(",
    partitionByLifecycle: "function partitionByLifecycle(",
    sortProspectRows: "function sortProspectRows(",
    customerSearchText: "function customerSearchText(",
  };
  const signature = sigMap[name];
  if (!signature) throw new Error(`Unknown function: ${name}`);
  const code = extractFunction(workspace, signature);
  const stripped = stripTypeScriptTypes(code, { mode: "strip" });
  const depNames = Object.keys(deps ?? {});
  const depValues = depNames.map((k) => deps[k]);
  const factory = new Function(...depNames, stripped + " return " + name + ";");
  return factory(...depValues);
}

async function seedCustomer(id, displayName) {
  const now = new Date().toISOString();
  const normalized = displayName.toLowerCase();
  await env.DB.prepare(
    `INSERT INTO customers (id, display_name, first_name, last_name, owner_entity_type, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, 'Test', 'Owner', 'Individual', ?, 'MANUAL', ?, ?, ?)`
  )
    .bind(id, displayName, normalized, USER, now, now)
    .run();
}

async function seedPhone(customerId, phone) {
  const now = new Date().toISOString();
  const normalized = phone.replace(/\D/g, "");
  await env.DB.prepare(
    `INSERT INTO customer_phones (id, customer_id, phone, normalized_phone, phone_type, is_primary, dnc_flag, tcpa_flag, created_at) VALUES (?, ?, ?, ?, 'Mobile', 1, 0, 0, ?)`
  )
    .bind(crypto.randomUUID(), customerId, phone, normalized, now)
    .run();
}

async function seedEmail(customerId, email) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO customer_emails (id, customer_id, email, normalized_email, is_primary, created_at) VALUES (?, ?, ?, ?, 1, ?)`
  )
    .bind(crypto.randomUUID(), customerId, email, email.toLowerCase(), now)
    .run();
}

async function seedProperty(customerId, address) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO properties (id, customer_id, property_address, normalized_address, ownership_classification, roofing_opportunity, financing_sales_type, lead_status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'Owner Occupied', 'Retail Replacement', 'Retail', 'New', ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      customerId,
      address,
      address.toLowerCase(),
      USER,
      now,
      now
    )
    .run();
}

async function activityCount(customerId) {
  const res = await env.DB.prepare(
    "SELECT activity_type, description FROM activities WHERE customer_id = ?"
  )
    .bind(customerId)
    .all();
  return res?.results ?? [];
}

async function propertyCount() {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM properties"
  ).first();
  return row?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Executed helpers
// ---------------------------------------------------------------------------

test("formatPhone formats raw and formatted digits", () => {
  const formatPhone = evalFunction("formatPhone", {});
  assert.equal(formatPhone("6785960748"), "(678) 596-0748");
  assert.equal(formatPhone("16785960748"), "(678) 596-0748");
  assert.equal(formatPhone("(678) 596-0748"), "(678) 596-0748");
  assert.equal(formatPhone("678-596"), "678-596");
  assert.equal(formatPhone(""), "");
  assert.equal(formatPhone(null), "");
  assert.equal(formatPhone(undefined), "");
});;

test("phoneHref returns dialable digits or empty string", () => {
  const phoneHref = evalFunction("phoneHref", {});
  assert.equal(phoneHref("(678) 596-0748"), "+16785960748");
  assert.equal(phoneHref("+1 (678) 596-0748"), "+16785960748");
  assert.equal(phoneHref("6785960748"), "+16785960748");
  assert.equal(phoneHref("12345"), "12345");
  assert.equal(phoneHref("abc"), "");
  assert.equal(phoneHref(""), "");
  assert.equal(phoneHref(null), "");
});;

test("prospectStage maps lead statuses to stages", () => {
  const prospectStage = evalFunction("prospectStage", {});
  assert.equal(prospectStage({}), "New");
  assert.equal(prospectStage({ properties: [] }), "New");
  assert.equal(prospectStage({ properties: [{ leadStatus: "  " }] }), "New");
  assert.equal(
    prospectStage({ properties: [{ leadStatus: "Something Else" }] }),
    "New"
  );
  assert.equal(
    prospectStage({ properties: [{ leadStatus: "Contacted" }] }),
    "Contacted"
  );
  assert.equal(
    prospectStage({ properties: [{ leadStatus: "Inspection Scheduled" }] }),
    "Inspected"
  );
  assert.equal(
    prospectStage({ properties: [{ leadStatus: "Proposal" }] }),
    "Quoted"
  );
  // Priority: highest stage wins
  assert.equal(
    prospectStage({
      properties: [
        { leadStatus: "New" },
        { leadStatus: "Installation Scheduled" },
      ],
    }),
    "Installation Scheduled"
  );
});

test("partitionByLifecycle splits prospects and customers preserving order", () => {
  const isCustomerRecord = evalFunction("isCustomerRecord", {});
  const partitionByLifecycle = evalFunction("partitionByLifecycle", {
    isCustomerRecord,
  });
  const rows = [
    { id: "a", lifecycleStatus: null },
    { id: "b", lifecycleStatus: "PROSPECT" },
    { id: "c", lifecycleStatus: "CUSTOMER" },
    { id: "d" },
    { id: "e", lifecycleStatus: "CUSTOMER" },
  ];
  const { prospects, customers } = partitionByLifecycle(rows);
  assert.deepEqual(
    prospects.map((r) => r.id),
    ["a", "b", "d"]
  );
  assert.deepEqual(
    customers.map((r) => r.id),
    ["c", "e"]
  );
});

test("sortProspectRows handles newest, az and followup orderings", () => {
  const prospectStage = evalFunction("prospectStage", {});
  const sortProspectRows = evalFunction("sortProspectRows", { prospectStage });

  // newest
  const newestInput = [
    { updatedAt: "2026-01-02" },
    { updatedAt: "2026-01-03" },
    { id: "noUpdatedAt" },
  ];
  const newest = sortProspectRows(newestInput, "newest");
  assert.equal(newest[0].updatedAt, "2026-01-03");
  assert.equal(newest[1].updatedAt, "2026-01-02");
  assert.equal(newest[2].id, "noUpdatedAt");

  // az
  const azInput = [{ displayName: "beta" }, { displayName: "Alpha" }];
  const az = sortProspectRows(azInput, "az");
  assert.equal(az[0].displayName, "Alpha");
  assert.equal(az[1].displayName, "beta");

  // followup: stage rank beats recency
  const contacted = {
    id: "contacted",
    updatedAt: "2026-02-01",
    properties: [{ leadStatus: "Contacted" }],
  };
  const freshNew = {
    id: "new",
    updatedAt: "2026-01-01",
    properties: [{ leadStatus: "New" }],
  };
  const followup = sortProspectRows([contacted, freshNew], "followup");
  assert.equal(followup[0].id, "new");
  assert.equal(followup[1].id, "contacted");

  // input not mutated, returns a new array
  const input = [{ updatedAt: "2026-01-01" }, { updatedAt: "2026-01-02" }];
  const snapshot = JSON.parse(JSON.stringify(input));
  const output = sortProspectRows(input, "newest");
  assert.deepEqual(input, snapshot);
  assert.notEqual(output, input);
});

test("customerSearchText boundary: last-four works, formatted groupings do not", () => {
  const customerSearchText = evalFunction("customerSearchText", {});
  const fixture = {
    displayName: "Phone Fixture",
    secondaryOwnerName: null,
    companyName: null,
    primaryPhone: "6785960748",
    primaryEmail: null,
    mailingAddress: null,
    phones: [{ phone: "6785960748" }],
    emails: [],
    properties: [{ propertyAddress: "1 Main St" }],
  };
  const text = customerSearchText(fixture).toLowerCase();
  assert.equal(text.includes("0748"), true);
  // known limitation — formatted groupings do not match the raw-digit
  // searchable text; last-four works.
  assert.equal(text.includes("678-59-60748"), false);
  assert.equal(text.includes("678-596-60-74"), false);
});

// ---------------------------------------------------------------------------
// Executed PATCH lifecycle
// ---------------------------------------------------------------------------

test("seed prospect customers A, B, C", async () => {
  await seedCustomer("cust-prospect-a", "Prospect A");
  await seedPhone("cust-prospect-a", "6785960748");
  await seedEmail("cust-prospect-a", "owner@example.com");
  await seedProperty("cust-prospect-a", "1 Main St");

  await seedCustomer("cust-prospect-b", "Prospect B");
  await seedCustomer("cust-prospect-c", "Prospect C");

  const a = await getCustomer("cust-prospect-a");
  assert.ok(a, "customer A should exist");
});

test("fresh prospects have null lifecycleStatus and convertedAt", async () => {
  const a = await getCustomer("cust-prospect-a");
  assert.equal(a.lifecycleStatus, null);
  assert.equal(a.convertedAt, null);
});

test("first conversion sets CUSTOMER, convertedAt, and logs activity", async () => {
  const before = await getCustomer("cust-prospect-a");
  const propsBefore = await propertyCount();

  const res = await patchCustomer({
    id: "cust-prospect-a",
    lifecycleStatus: "CUSTOMER",
  });
  assert.equal(res.status, 200);

  const after = await getCustomer("cust-prospect-a");
  assert.equal(after.lifecycleStatus, "CUSTOMER");
  assert.equal(typeof after.convertedAt, "string");
  assert.ok(after.convertedAt.length > 0);

  assert.deepEqual(after.phones, before.phones);
  assert.deepEqual(after.emails, before.emails);
  assert.deepEqual(after.properties, before.properties);

  const propsAfter = await propertyCount();
  assert.equal(propsAfter, propsBefore);

  const acts = await activityCount("cust-prospect-a");
  assert.equal(acts.length, 1);
  assert.equal(acts[0].activity_type, "PROSPECT_CONVERTED");
});

test("repeat conversion is idempotent", async () => {
  const first = await getCustomer("cust-prospect-a");
  const res = await patchCustomer({
    id: "cust-prospect-a",
    lifecycleStatus: "CUSTOMER",
  });
  assert.equal(res.status, 200);
  const after = await getCustomer("cust-prospect-a");
  assert.equal(after.convertedAt, first.convertedAt);
  const acts = await activityCount("cust-prospect-a");
  assert.equal(acts.length, 1);
});

test("concurrent conversion of B logs only one activity", async () => {
  const [r1, r2] = await Promise.all([
    patchCustomer({ id: "cust-prospect-b", lifecycleStatus: "CUSTOMER" }),
    patchCustomer({ id: "cust-prospect-b", lifecycleStatus: "CUSTOMER" }),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const acts = await activityCount("cust-prospect-b");
  assert.equal(acts.length, 1);
  const b = await getCustomer("cust-prospect-b");
  assert.equal(b.lifecycleStatus, "CUSTOMER");
});

test("reversal clears convertedAt; re-conversion logs again", async () => {
  const res = await patchCustomer({
    id: "cust-prospect-a",
    lifecycleStatus: "PROSPECT",
  });
  assert.equal(res.status, 200);
  const a = await getCustomer("cust-prospect-a");
  assert.equal(a.lifecycleStatus, "PROSPECT");
  assert.equal(a.convertedAt, null);
  const actsAfterReversal = await activityCount("cust-prospect-a");
  assert.equal(actsAfterReversal.length, 1);

  const reConvert = await patchCustomer({
    id: "cust-prospect-a",
    lifecycleStatus: "CUSTOMER",
  });
  assert.equal(reConvert.status, 200);
  const actsAfterReconvert = await activityCount("cust-prospect-a");
  assert.equal(actsAfterReconvert.length, 2);
});

test("invalid lifecycle status returns 400 with error message", async () => {
  const res = await patchCustomer({
    id: "cust-prospect-c",
    lifecycleStatus: "MAYBE",
  });
  assert.equal(res.status, 400);
  assert.equal(
    res.body?.error,
    "Lifecycle status must be PROSPECT or CUSTOMER."
  );
  const c = await getCustomer("cust-prospect-c");
  assert.equal(c.lifecycleStatus, null);
});

test("full PATCH without lifecycleStatus preserves null lifecycle", async () => {
  const current = await getCustomer("cust-prospect-c");
  const body = { ...current, notes: "updated note" };
  delete body.lifecycleStatus;
  delete body.convertedAt;

  const res = await patchCustomer(body);
  assert.equal(res.status, 200);

  const c = await getCustomer("cust-prospect-c");
  assert.equal(c.notes, "updated note");
  assert.equal(c.lifecycleStatus, null);
});

test("full PATCH ignores lifecycleStatus in body", async () => {
  const current = await getCustomer("cust-prospect-c");
  const body = {
    ...current,
    lifecycleStatus: "CUSTOMER",
    notes: "second note",
  };
  const res = await patchCustomer(body);
  assert.equal(res.status, 200);

  const c = await getCustomer("cust-prospect-c");
  assert.equal(c.notes, "second note");
  assert.equal(c.lifecycleStatus, null);
});

test("full PATCH with invalid lifecycleStatus fails and preserves prior notes", async () => {
  const current = await getCustomer("cust-prospect-c");
  const body = {
    ...current,
    lifecycleStatus: "MAYBE",
    notes: "third note",
  };
  const res = await patchCustomer(body);
  assert.equal(res.status, 400);

  const c = await getCustomer("cust-prospect-c");
  assert.equal(c.notes, "second note");
});

test("unknown customer id returns 404", async () => {
  const res = await patchCustomer({
    id: "cust-does-not-exist",
    lifecycleStatus: "CUSTOMER",
  });
  assert.equal(res.status, 404);
});

test("migration 0013 adds lifecycle_status and converted_at columns", async () => {
  const db2 = makeFakeD1();
    db2.__exec(read("drizzle/0000_roofmax_estimate_engine.sql"));
  db2.__exec(read("drizzle/0001_waste_factor_18.sql"));
  db2.__exec(read("drizzle/0002_roofmax_crm.sql"));
  db2.__exec(read("drizzle/0013_prospect_lifecycle.sql"));
  const cols = await db2.prepare("PRAGMA table_info(customers)").all();
  const names = (cols?.results ?? []).map((c) => c.name);
  assert.ok(names.includes("lifecycle_status"), "lifecycle_status column");
  assert.ok(names.includes("converted_at"), "converted_at column");
});

test("ensure guard added lifecycle columns to fresh fixture DB", async () => {
  const cols = await env.DB.prepare("PRAGMA table_info(customers)").all();
  const names = (cols?.results ?? []).map((c) => c.name);
  assert.ok(names.includes("lifecycle_status"));
  assert.ok(names.includes("converted_at"));
});

// ---------------------------------------------------------------------------
// Source assertions
// ---------------------------------------------------------------------------

test("db/schema.ts declares lifecycle_status and converted_at", () => {
  const src = read("db/schema.ts");
  assert.match(src, /lifecycleStatus:\s*text\("lifecycle_status"\)/);
  assert.match(src, /convertedAt:\s*text\("converted_at"\)/);
});

test("drizzle/0013 migration has ALTERs and breakpoints; journal records it", () => {
  const sql = read("drizzle/0013_prospect_lifecycle.sql");
  assert.ok(sql.includes("ALTER TABLE"), "has ALTER TABLE");
  assert.ok(sql.includes("lifecycle_status"));
  assert.ok(sql.includes("converted_at"));
  assert.ok(sql.includes("--> statement-breakpoint"));

  const journal = JSON.parse(read("drizzle/meta/_journal.json"));
  const entry = journal.entries.find((e) => e.idx === 13);
  assert.ok(entry, "journal entry idx 13");
  assert.equal(entry.tag, "0013_prospect_lifecycle");
});

test("db/index.ts ensures lifecycle columns without polluting CREATE TABLE", () => {
  const src = read("db/index.ts");
  assert.ok(src.includes("lifecycle_status"));
  assert.ok(src.includes("converted_at"));

  const createStart = src.indexOf("CREATE TABLE IF NOT EXISTS customers");
  assert.ok(createStart >= 0);
  const createEnd = src.indexOf("`", createStart + 10);
  assert.ok(createEnd > createStart);
  const block = src.slice(createStart, createEnd);
  assert.ok(
    !block.includes("lifecycle_status"),
    "CREATE TABLE customers block must not include lifecycle_status"
  );
});

test("PATCH route validates lifecycle before touching CRM schema", () => {
  const src = read("app/api/crm/route.ts");
  const patchStart = src.indexOf("export async function PATCH");
  assert.ok(patchStart >= 0);
  const slice = src.slice(patchStart);

  const errIndex = slice.indexOf(
    "Lifecycle status must be PROSPECT or CUSTOMER."
  );
  const ensureIndex = slice.indexOf("ensureCrmSchema");
  assert.ok(errIndex >= 0, "validation message present");
  assert.ok(ensureIndex >= 0, "ensureCrmSchema present");
  assert.ok(errIndex < ensureIndex, "validation before ensureCrmSchema");

  assert.ok(slice.includes("PROSPECT_CONVERTED"));
  assert.match(slice, /Object\.keys\(body\)/);
});

test("CRMWorkspace.tsx structure assertions", () => {
  const src = read("app/CRMWorkspace.tsx");

  const required = [
    "Linked Prospects",
    "Unlinked Prospects",
    "Move to Customers",
    "Prospect Details",
    "Customer Details",
    "Moved to Customers.",
    "Moved to Customers — but the list could not refresh.",
    "This cannot be undone.",
    "Deleting a record also permanently deletes its linked properties, estimates, activities, and tasks.",
    "Only move a prospect when the contract is signed and they are ready to be billed.",
    'renderLinkedSection("Linked Prospects",prospectRows',
    'renderLinkedSection("Linked Customers",view==="commercial"?commercialRows:customerRows',
    'href={gmailUrl}',
    "${customerRows.length} customers",
    "${prospectRows.length+awaiting.length} prospects",
    "Delete Selected (",
    'href={"tel:"+href}',
    'href={"sms:"+href}',
    "handleAwaitingCardClick",
    "requestDeleteSingleProperty",
    "onLifecycleChanged",
  ];
  for (const needle of required) {
    assert.ok(src.includes(needle), `expected CRMWorkspace to contain ${needle}`);
  }

  const forbidden = [
    "window.confirm",
    "bulk-delete-bar",
    "deleteUnassignedProperty",
    "lifecycleTab",
    "lifecycle-toggle",
    "tabRows",
    "displayRows",
  ];
  for (const needle of forbidden) {
    assert.ok(
      !src.includes(needle),
      `expected CRMWorkspace NOT to contain ${needle}`
    );
  }

  // Codex round-1 regressions: badges count rendered rows, the phone label is
  // independent of dialability, and delete failures keep the list visible.
  assert.ok(src.includes("${prospectRows.length+awaiting.length} prospects"), "prospects badge counts all rendered prospect rows");
  assert.ok(src.includes("${customerRows.length} customers"), "customers badge counts rendered customer rows");
  assert.ok(src.includes("${rows.length} customers"), "commercial badge counts filtered rows");
  assert.ok(src.includes("phoneLabel=formatPhone(customer.primaryPhone)"), "card computes the phone label independently");
  assert.ok(src.includes('{phoneLabel?<b className="prospect-phone">{phoneLabel}</b>'), "phone label renders from formatPhone, not the href");
  assert.ok(src.includes("deleteError"), "delete failures use a dedicated error state");
  assert.ok(src.includes('className="delete-error"'), "delete error alert renders outside the page error gate");
});

test("region-scoped card rules inside the shared renderer", () => {
  const src = read("app/CRMWorkspace.tsx");
  const renderer = extractFunction(
    src,
    "function renderLinkedSection(heading:string,list:any[],emptyText:string)"
  );

  for (const needle of [
    "PropertyPhoto",
    "customer-avatar",
    "View / Edit",
  ]) {
    assert.ok(
      !renderer.includes(needle),
      `renderLinkedSection must not contain ${needle}`
    );
  }

  assert.ok(
    renderer.includes('href={gmailUrl}'),
    "renderLinkedSection renders the email Gmail compose row"
  );
  assert.ok(
    renderer.includes("authuser=info@roofmaxusa.com"),
    "card email compose is pinned to the RoofMax Gmail account"
  );

  const nameIdx = renderer.indexOf("prospect-name");
  const addressIdx = renderer.indexOf("prospect-address");
  const phoneIdx = renderer.indexOf("prospect-phone");
  const emailIdx = renderer.indexOf("prospect-email");
  assert.ok(nameIdx >= 0, "prospect-name present");
  assert.ok(addressIdx >= 0, "prospect-address present");
  assert.ok(phoneIdx >= 0, "prospect-phone present");
  assert.ok(emailIdx >= 0, "prospect-email present");
  assert.ok(nameIdx < addressIdx, "name before address");
  assert.ok(addressIdx < phoneIdx, "address before phone");
  assert.ok(phoneIdx < emailIdx, "phone before email");
});

test("crm.css provides 48px action targets and prospect-actions gap", () => {
  const css = read("app/crm.css");

  assert.match(css, /\.prospect-action\{[^}]*min-height:48px/);
  assert.match(css, /\.prospect-action\{[^}]*flex:1/);
  assert.match(css, /\.prospect-email\{[^}]*min-height:44px/);
  // Codex verification (Nov 17): the generic .customer-row b{font-size:10px}
  // rule must not override the card label sizes — the prospect rules carry
  // the .customer-row prefix so name (20/18) stays larger than phone (19/17).
  assert.match(css, /\.customer-row \.prospect-name\{font-size:20px/);
  assert.match(css, /\.customer-row \.prospect-phone\{font-size:19px/);
  assert.match(css, /\.customer-row \.prospect-name\{font-size:18px/);
  assert.match(css, /\.customer-row \.prospect-phone\{font-size:17px/);

  const actionsMatch = css.match(/\.prospect-actions\{[^}]*\}/);
  assert.ok(actionsMatch, ".prospect-actions rule present");
  const gapMatch = actionsMatch[0].match(/gap:\s*([0-9.]+)px/);
  assert.ok(gapMatch, "gap declared in px");
  const gap = Number.parseFloat(gapMatch[1]);
  assert.ok(gap >= 8 && gap <= 12, `gap ${gap} between 8 and 12`);

  assert.ok(css.includes(".customer-row.prospect-card"));
});

test("select-all replaces both sets per view and delete confirmation prunes to rendered lists", () => {
  const source = read("app/CRMWorkspace.tsx");
  const strip = (code) => stripTypeScriptTypes(code, { mode: "strip" });

  const prospectRows = [{ id: "p1" }, { id: "p2" }];
  const customerRows = [{ id: "c1" }];
  const commercialRows = [{ id: "m1" }, { id: "c1" }];
  const awaiting = [{ id: "a1" }];

  function evalFunction(signature, name, depNames) {
    const code = extractFunction(source, signature);
    assert.ok(code, `expected to extract ${name}`);
    const stripped = strip(code);
    const fn = new Function(...depNames, `${stripped}\nreturn ${name};`);
    return (deps) => fn(...depNames.map((d) => deps[d]));
  }

  const selectAllDepNames = [
    "view",
    "prospectRows",
    "customerRows",
    "commercialRows",
    "awaiting",
    "setSelectedCustomers",
    "setSelectedProperties",
  ];
  const makeSelectAll = evalFunction("function selectAllVisible(){", "selectAllVisible", selectAllDepNames);

  function runSelectAll(view) {
    let customersSet;
    let propertiesSet;
    const fn = makeSelectAll({
      view,
      prospectRows,
      customerRows,
      commercialRows,
      awaiting,
      setSelectedCustomers: (v) => { customersSet = v; },
      setSelectedProperties: (v) => { propertiesSet = v; },
    });
    fn();
    return { customersSet, propertiesSet };
  }

  function sorted(set) {
    return [...set].sort();
  }

  {
    const { customersSet, propertiesSet } = runSelectAll("prospects");
    assert.deepEqual(sorted(customersSet), ["p1", "p2"]);
    assert.deepEqual(sorted(propertiesSet), ["a1"]);
  }
  {
    const { customersSet, propertiesSet } = runSelectAll("customers");
    assert.deepEqual(sorted(customersSet), ["c1"]);
    assert.equal(customersSet.size, 1);
    assert.ok(propertiesSet instanceof Set);
    assert.equal(propertiesSet.size, 0);
    assert.deepEqual(sorted(propertiesSet), []);
  }
  {
    const { customersSet, propertiesSet } = runSelectAll("commercial");
    assert.deepEqual(sorted(customersSet), ["c1", "m1"]);
    assert.deepEqual(sorted(propertiesSet), ["a1"]);
  }
  {
    const { customersSet, propertiesSet } = runSelectAll("all");
    assert.deepEqual(sorted(customersSet), ["c1", "p1", "p2"]);
    assert.deepEqual(sorted(propertiesSet), ["a1"]);
  }

  const requestDeleteDepNames = [
    "view",
    "prospectRows",
    "customerRows",
    "commercialRows",
    "awaiting",
    "selectedCustomers",
    "selectedProperties",
    "bulkDeleting",
    "confirmingDelete",
    "setSelectedCustomers",
    "setSelectedProperties",
    "setDeleteError",
    "setPendingDelete",
    "setConfirmingDelete",
  ];
  const makeRequestDelete = evalFunction(
    "function requestDeleteSelection(){",
    "requestDeleteSelection",
    requestDeleteDepNames,
  );

  function runRequestDelete(overrides) {
    const calls = {
      pending: [],
      confirming: [],
      selectedCustomers: [],
      selectedProperties: [],
      deleteError: [],
    };
    const deps = {
      view: "prospects",
      prospectRows,
      customerRows,
      commercialRows,
      awaiting,
      selectedCustomers: new Set(),
      selectedProperties: new Set(),
      bulkDeleting: false,
      confirmingDelete: false,
      setSelectedCustomers: (v) => { calls.selectedCustomers.push(v); },
      setSelectedProperties: (v) => { calls.selectedProperties.push(v); },
      setDeleteError: (v) => { calls.deleteError.push(v); },
      setPendingDelete: (v) => { calls.pending.push(v); },
      setConfirmingDelete: (v) => { calls.confirming.push(v); },
      ...overrides,
    };
    const fn = makeRequestDelete(deps);
    fn();
    return calls;
  }

  {
    const calls = runRequestDelete({
      view: "prospects",
      selectedCustomers: new Set(["p1", "ghost"]),
      selectedProperties: new Set(["ghost2"]),
    });
    assert.equal(calls.pending.length, 1);
    assert.deepEqual(calls.pending[0].customers, ["p1"]);
    assert.deepEqual(calls.pending[0].properties, []);
    assert.deepEqual(calls.confirming, [true]);
  }

  {
    const calls = runRequestDelete({
      view: "prospects",
      selectedCustomers: new Set(["c1"]),
      selectedProperties: new Set(),
    });
    assert.equal(calls.pending.length, 0);
    assert.equal(calls.confirming.length, 0);
  }

  {
    const calls = runRequestDelete({
      view: "customers",
      selectedCustomers: new Set(["c1"]),
      selectedProperties: new Set(["a1"]),
    });
    assert.equal(calls.pending.length, 1);
    assert.deepEqual(calls.pending[0].customers, ["c1"]);
    assert.deepEqual(calls.pending[0].properties, []);
    assert.deepEqual(calls.confirming, [true]);
  }
});
