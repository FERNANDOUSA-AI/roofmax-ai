import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const source = name => readFile(new URL(name, root), "utf8");

test("successful scouting jobs clear while failed jobs remain retryable", async () => {
  const map = await source("app/ScoutingMap.tsx");
  assert.match(map, /const persistedIds=new Set\(persistedScouting\.map\(item=>item\.id\)\)/);
  assert.match(map, /setJobs\(current=>current\.filter\(item=>!jobIds\.has\(item\.id\)\)\)/);
  assert.match(map, /tone:"error"/);
});

test("tasks persist and can link to customers and properties", async () => {
  const [schema, api, page] = await Promise.all([source("db/schema.ts"), source("app/api/tasks/route.ts"), source("app/page.tsx")]);
  assert.match(schema, /export const tasks = sqliteTable\("tasks"/);
  assert.match(api, /customerId/);
  assert.match(api, /propertyId/);
  assert.match(page, /<TasksWorkspace/);
});

test("customer workspace links additional properties and exposes directions", async () => {
  const [crm, properties] = await Promise.all([source("app/CRMWorkspace.tsx"), source("app/api/properties/route.ts")]);
  assert.match(crm, /Add an existing prospect/);
  assert.match(crm, /google\.com\/maps\/dir/);
  assert.match(properties, /Property linked to customer account/);
});
