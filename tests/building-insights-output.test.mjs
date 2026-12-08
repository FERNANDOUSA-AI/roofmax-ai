import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The Building Insights extraction logic moved out of the analyze route into
// app/roof-analysis-service.ts (the route persists what the service returns).
// Extraction fields are asserted against the service; persistence fields and
// the selected-property coordinate fallback are asserted against the route.
test("generic selected-property Building Insights extraction persists all required groups", async () => {
  const [route, service] = await Promise.all([
    readFile(new URL("../app/api/analyze/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8"),
  ]);
  for (const field of ["wholeRoofStats", "groundAreaMeters2", "buildingStats", "pitchDegrees", "azimuthDegrees", "center", "boundingBox", "planeHeightAtCenterMeters", "imageryQuality", "imageryDate", "imageryProcessedDate"]) assert.match(service, new RegExp(field));
  for (const field of ["measurementDetailsJson", "buildingInsightsJson", "buildingInsightsKeysJson", "imageryQuality", "imageryProcessedDate"]) assert.match(route, new RegExp(field));
  assert.match(route, /selectedProperty\?\.latitude\s*\?\?\s*body\.latitude/);
  assert.match(route, /selectedProperty\?\.longitude\s*\?\?\s*body\.longitude/);
});

test("missing Google values remain unavailable rather than fabricated", async () => {
  const source = await readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8");
  assert.match(source, /dataLayers:\s*\{\s*rgb:\s*null,\s*mask:\s*null,\s*dsm:\s*null/);
  assert.match(source, /planeHeightAtCenterMeters:\s*available\(segment\.planeHeightAtCenterMeters\)/);
});
