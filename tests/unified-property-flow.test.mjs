import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("residential flow is isolated while commercial remains a simple CRM classification", async () => {
  const [page, crm, route, schema, multi, commercialMap, analyze, service] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/PropertyCRM.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/properties/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/MultiBuildingWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/CommercialBuildingMap.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/analyze/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(page, /<span>Multi-Building<\/span>/);
  assert.match(crm, />Residential<\/button>/);
  assert.match(crm, />Commercial<\/button>/);
  assert.match(crm, /commercialScope:"Single Property"/);
  assert.doesNotMatch(crm, /<MultiBuildingWorkspace embedded/);
  assert.match(route, /body\.propertyCategory/);
  assert.match(schema, /propertyCategory: text\("property_category"\)/);
  assert.match(multi, /defaultValue=\{seedAddress\}/);
  assert.match(page, /<span>Commercial<\/span>/);
  assert.match(page, /view="commercial"/);
  // The resolved location is fixed before the Solar request is built: the
  // route builds the canonical property first, and the analysis service
  // derives its anchor from it before constructing the findClosest URL.
  assert.match(analyze, /const canonical:CanonicalProperty=/);
  assert.ok(analyze.indexOf("const canonical") < analyze.indexOf("processRoofAnalysis(canonical"));
  assert.match(service, /const anchor=property\.buildingCenter\|\|/);
  assert.ok(service.indexOf("const anchor") < service.indexOf("buildingInsights:findClosest"));
  assert.match(page, /commercialMeasurement\?\{\.\.\.analysis\.roof/);
});
