import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("saved scouting colors use persisted roof bounds", async () => {
  const [map, properties, dashboard] = await Promise.all([
    readFile(new URL("../app/ScoutingMap.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/properties/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/dashboard/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(properties, /mapRoofBoundsJson:\s*JSON\.stringify\(roofBounds\)/);
  assert.match(dashboard, /roofBounds:\s*savedRoofBounds\(property\.mapRoofBoundsJson\)/);
  assert.match(map, /item\.roofBounds/);
  assert.match(map, /clickable:false/);
  assert.match(map, /mapRoofBounds:item\.bounds/);
  assert.match(map, /function scoutColor\(_status\?:ScoutStatus\)\{return "#36d67a"\}/);
  assert.match(map, /strokeColor:"#ffef18"/);
  assert.match(map, /fillColor:"#ffef18"/);
  assert.match(map, /\/api\/scouting\/saved-properties\?fresh=/);
  assert.match(map, /scoutingHistoryRef\.current=persistedScouting/);
});

test("saved records cannot become temporary selections", async () => {
  const map = await readFile(new URL("../app/ScoutingMap.tsx", import.meta.url), "utf8");
  assert.match(map, /if\(findSavedAt\(point\)\)return/);
  assert.match(map, /onOpenRecord\(nearby\)/);
  assert.match(map, /normalizeAddress\(item\.address\)===normalized/);
});

test("temporary yellow transfers to persistent green only after save is confirmed", async () => {
  const map = await readFile(new URL("../app/ScoutingMap.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(map, /fillColor:"#271bff"/);
  assert.match(map, /propertyId:detail\.property\.id/);
  assert.match(map, /item\.polygon\?\.setOptions\(\{fillColor:item\.canvassService\?canvassColor\(item\.canvassService\):"#36d67a"/);
  assert.match(map, /persistedScouting\.map\(item=>item\.id\)/);
  assert.match(map, /persistedIds\.has\(item\.propertyId\)/);
  assert.match(map, /for\(const item of persistedJobs\)item\.polygon\?\.setMap\(null\)/);
  assert.doesNotMatch(map, /for\(const result of results\)if\(result\.ok\)result\.item\.polygon\?\.setMap\(null\)/);
});

test("saved scouting reloads from its own persistent database feed", async () => {
  const route = await readFile(new URL("../app/api/scouting/saved-properties/route.ts", import.meta.url), "utf8");
  assert.match(route, /db\.select\(\)\.from\(properties\)/);
  assert.match(route, /item\.scoutedAt\|\|item\.mapRoofBoundsJson/);
  assert.match(route, /roofBounds:roofBounds\(item\.mapRoofBoundsJson\)/);
  assert.match(route, /Cache-Control":"no-store, no-cache, must-revalidate/);
});
