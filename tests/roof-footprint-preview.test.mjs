import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("read-only footprint preview stays isolated from persistence",()=>{
  const route=fs.readFileSync("app/api/roof-footprint-preview/route.ts","utf8"),component=fs.readFileSync("app/RoofFootprintPreview.tsx","utf8"),geometry=fs.readFileSync("app/roof-footprint-prototype.ts","utf8");
  assert.doesNotMatch(route,/\.insert\(|\.update\(|\.delete\(|PATCH|POST/);
  assert.match(route,/IMAGERY_LAYERS/);assert.match(route,/v3-guarded-ortho/);assert.match(route,/readOptionalCache/);assert.match(route,/continuing without cache/);
  assert.match(component,/READ ONLY/);assert.match(component,/v3_guarded_ortho/);assert.match(component,/rotate\(/);
  assert.match(geometry,/SIMPLIFY_TOLERANCE_METERS = \.6/);assert.match(geometry,/MIN_EDGE_METERS = \.9/);assert.match(geometry,/angle<82\|\|angle>98/);assert.match(geometry,/MAX_AREA_VARIANCE = \.02/);assert.match(geometry,/Math\.hypot\(candidate\[0\]-current\[0\],candidate\[1\]-current\[1\]\)>\.4/);assert.match(geometry,/Math\.hypot\(dx,dy,z2-z1\)/);
});

test("main search and scouting share the roof analysis service",()=>{
  const service=fs.readFileSync("app/roof-analysis-service.ts","utf8"),analyze=fs.readFileSync("app/api/analyze/route.ts","utf8"),scouting=fs.readFileSync("app/api/scouting/reverse-geocode/route.ts","utf8"),page=fs.readFileSync("app/page.tsx","utf8");
  assert.match(service,/processRoofAnalysis/);assert.match(service,/buildingCenter/);assert.match(service,/buildingBoundingBox/);
  assert.match(analyze,/processRoofAnalysis\(canonical,key\)/);assert.match(scouting,/processRoofAnalysis/);
  assert.match(page,/placeId: selectedPlace\?\.placeId/);
});
