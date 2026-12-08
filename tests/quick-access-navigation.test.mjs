import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("quick access exposes the requested navigation in order", async () => {
  const page = await read("app/page.tsx");
  const labels = ["New Lead", "Map", "Prospects", "Customers", "Today", "Approved Jobs"];
  let cursor = -1;
  for (const label of labels) {
    const next = page.indexOf(`<span>${label}</span>`, cursor + 1);
    assert.ok(next > cursor, `${label} should appear in order`);
    cursor = next;
  }
  assert.doesNotMatch(page, /<RoofMaxToday[^>]+\/>\s*\n\s*\{analysis/);
});

test("prospects and customers use separate CRM presentations", async () => {
  const [page, crm, css] = await Promise.all([read("app/page.tsx"), read("app/CRMWorkspace.tsx"), read("app/top-quick-access.css")]);
  assert.match(page, /<CRMWorkspace view="prospects"\/>/);
  assert.match(page, /<CRMWorkspace view="customers"\/>/);
  assert.match(crm, /view!=="customers"/);
  assert.match(crm, /view!=="prospects"/);
  assert.match(css, /overflow-x:auto/);
});
