import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Multi-Building reuses roof analysis and keeps buildings independently priced", async () => {
  const [workspace, buildingMap, api, schema, migration, page] = await Promise.all([
    read("app/MultiBuildingWorkspace.tsx"),
    read("app/CommercialBuildingMap.tsx"),
    read("app/api/multi-building/route.ts"),
    read("db/schema.ts"),
    read("drizzle/0009_multi_building.sql"),
    read("app/page.tsx"),
  ]);
  assert.match(workspace, /<CommercialBuildingMap\b[^>]*\bprojectId=\{selected\.id\}/);
  assert.match(buildingMap, /onClick=\{addSelected\}/);
  assert.match(buildingMap, /Measure & Add/);
  assert.match(buildingMap, /async function addSelected\(\)[\s\S]*?for\s*\([^)]*selectedRef\.current[^)]*\)[\s\S]*?fetch\("\/api\/analyze"[\s\S]*?latitude:\s*item\.point\.latitude,\s*longitude:\s*item\.point\.longitude/);
  assert.match(buildingMap, /fetch\("\/api\/multi-building"[\s\S]*?action:\s*"addBuilding"[\s\S]*?measurement:\s*\{\s*\.\.\.analysis\.roof/);
  assert.match(workspace, /Print Combined Proposal/);
  assert.match(workspace, /Lifetime Architectural Shingles only/);
  assert.match(api, /action === "addBuilding"/);
  assert.match(api, /recommendedPrice = calculate\(measurement, pricing\)/);
  assert.match(api, /finalSellingPrice: recommendedPrice/);
  assert.match(workspace, /updateBuilding\(building\.id,\{finalSellingPrice:/);
  assert.match(api, /included/);
  assert.match(schema, /multiBuildingProjects/);
  assert.match(schema, /multiBuildingStructures/);
  assert.match(migration, /CREATE TABLE `multi_building_projects`/);
  assert.match(migration, /CREATE TABLE `multi_building_structures`/);
  assert.match(page, /active === "Commercial Customers"\s*\?\s*<>\s*<CRMWorkspace view="commercial"\/>\s*<MultiBuildingWorkspace\/>/);
});
