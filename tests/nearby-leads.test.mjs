import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../app/api/dashboard/route.ts", import.meta.url), "utf8");
const measurement = await readFile(new URL("../app/api/analyze/route.ts", import.meta.url), "utf8");

test("nearby leads uses explicit device permission and does not persist the user's location", () => {
  assert.match(page, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(page, /Use My Location/);
  assert.match(page, /Your device location is never saved to customer records/);
  assert.doesNotMatch(page, /localStorage|sessionStorage/);
});

test("dashboard supplies only active saved CRM properties with coordinates", () => {
  assert.match(dashboard, /nearbyLeads: active\.filter/);
  assert.match(dashboard, /property\.latitude/);
  assert.match(dashboard, /property\.longitude/);
  assert.match(page, /milesBetween/);
});

test("nearby lead work does not alter the Google measurement route", () => {
  assert.doesNotMatch(measurement, /nearbyLeads|geolocation|getCurrentPosition/);
});
