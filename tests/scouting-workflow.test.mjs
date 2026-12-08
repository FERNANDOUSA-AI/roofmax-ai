import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Field Scouting tracks live location without forced recentering", async () => {
  const source = await read("app/ScoutingMap.tsx");
  const placeDetails = await read("app/api/place-details/route.ts");
  assert.match(source, /getCurrentPosition/);
  assert.match(source, /watchPosition/);
  assert.match(source, /clearWatch/);
  assert.match(source, /enableHighAccuracy:true/);
  assert.match(source, /enableHighAccuracy:false/);
  assert.match(source, /RoofMax browser geolocation error/);
  assert.match(source, /Location request timed out/);
  assert.match(source, /title:"Your live location"/);
  assert.match(source, /clickable:false/);
  assert.doesNotMatch(source, /\.00036/);
  assert.match(source, /normalizeAddress/);
  assert.match(source, /item\.identity===identity/);
  assert.match(source, /function findSavedAt\(point:Point\)/);
  assert.match(source, /if\(findSavedAt\(point\)\)return/);
  assert.match(source, /\[\.\.\.scoutingHistoryRef\.current,\.\.\.savedPropertiesRef\.current\]\.find\(item=>normalizeAddress/);
  assert.match(source, /const nearby=findSavedAt\(point\);if\(nearby\)/);
  assert.match(source, /RoofMax scouting property resolved/);
  // Nov 16 (owner order): the drawn roof outline was removed — the selection
  // visual is now the tap marker disc in select(); pin its fill instead of
  // the deleted polygon's options (was /fillOpacity:\.55,clickable:false/).
  assert.match(source, /fillColor:"#ffef18",fillOpacity:\.55/);
  assert.match(source, /\/api\/address-suggestions/);
  assert.match(source, /\/api\/place-details/);
  assert.match(source, /moveCamera\(\{center:target,zoom:20\}\)/);
  assert.match(source, /event\.key==="Enter"/);
  assert.match(placeDetails, /\(\?:places\\\/\)\?/);
  assert.match(placeDetails, /placeId\.startsWith\("places\/"\)/);
  assert.doesNotMatch(source, /onMouseDown=.*chooseSearch/);
  assert.match(source, /event\.stopPropagation\(\);void chooseSearch/);
  assert.match(source, /placeholder="Search Google Maps"/);
  assert.match(source, /committedSearchQuery\.current=item\.text/);
  assert.match(source, /searchQuery===committedSearchQuery\.current/);
  assert.match(source, /Recenter map on my current location/);
  assert.match(source, /function recenter\(\)/);
  assert.match(source, /lastLocation\.current/);
  assert.match(source, /DeviceOrientationEvent/);
  assert.match(source, /requestPermission/);
  assert.match(source, /deviceorientationabsolute/);
  assert.match(source, /Direction you are facing/);
  assert.match(source, /map\.current\.setHeading\(heading\)/);
  assert.match(source, /dragstart.*setDirectionalFollow\(false\)/);
  assert.match(source, /aria-pressed=\{followMode\}/);
  assert.match(source, /renderingType:googleMaps\.RenderingType\.VECTOR/);
  assert.match(source, /headingInteractionEnabled:true/);
  assert.match(source, /tiltInteractionEnabled:true/);
  assert.match(source, /two fingers rotate/);
  assert.match(source, /Previously scouted/);
  assert.match(source, /previously scouted in this map view/);
  assert.match(source, /Filter previously scouted properties/);
  assert.match(source, /historyFilter/);
  assert.match(source, /disableDoubleClickZoom:true/);
  assert.match(source, /addListener\("dblclick",handleMapDoubleTap\)/);
  assert.match(source, /window\.setTimeout\(\(\)=>.*select/);
  assert.match(source, /async function openExisting/);
  assert.match(source, /onOpenRecord\(saved\)/);
  assert.doesNotMatch(source, /openExisting[\s\S]*\/api\/tracerfy/);
  assert.match(source, /if\(!didInitialCenter\.current\)/);
  assert.doesNotMatch(source, /roof outline estimated/);
});

test("Field Scouting persists scouting timestamps and exposes daily review", async () => {
  const [map, schema, upgrade, propertiesRoute, crm, dashboard] = await Promise.all([
    read("app/ScoutingMap.tsx"),
    read("db/schema.ts"),
    read("db/index.ts"),
    read("app/api/properties/route.ts"),
    read("app/CRMWorkspace.tsx"),
    read("app/api/dashboard/route.ts"),
  ]);
  assert.match(map, /scoutedAt:item\.scoutedAt/);
  assert.match(schema, /scoutedAt: text\("scouted_at"\)/);
  assert.match(upgrade, /idx_properties_created_scouted/);
  assert.match(propertiesRoute, /PROPERTY_SCOUTED/);
  assert.match(crm, /scout-pill/);
  assert.match(crm, /This Month/);
  assert.match(crm, /estimateStatus/);
  assert.match(dashboard, /scoutingProperties/);
  assert.match(dashboard, /scoutStatus/);
});

test("Residential scouting remains isolated from commercial multi-building state", async () => {
  const scouting = await readFile(new URL("../app/ScoutingMap.tsx", import.meta.url), "utf8");
  assert.match(scouting, /onClick=\{createSelected\}>Create Selected Leads/);
  assert.doesNotMatch(scouting, /commercialProjectId|selectedBuildings|multiBuildingSelectionMode|startCommercial|commercialRef/);
});

test("manual owner fallback creates and links a persistent customer", async () => {
  const workspace = await readFile(new URL("../app/CRMWorkspace.tsx", import.meta.url), "utf8");
  const crmApi = await readFile(new URL("../app/api/crm/route.ts", import.meta.url), "utf8");
  assert.match(workspace, /Add Owner Manually/);
  assert.match(workspace, /Save Owner & Link Property/);
  assert.match(crmApi, /CUSTOMER_CREATED_MANUALLY/);
  assert.match(crmApi, /source: "MANUAL"/);
  assert.match(crmApi, /customerId: id/);
});

test("tapping a property already on the map focuses it instead of recreating it", async () => {
  const source = await read("app/ScoutingMap.tsx");
  // Tap-time geometric guard over the in-session jobs (selected / working / saved).
  assert.match(source, /function findJobAt\(point:Point\)/);
  assert.match(source, /function pointInRing\(point:Point,corners:Point\[\]\)/);
  assert.match(source, /const jobAt=findJobAt\(point\);if\(jobAt\)return focusJob\(jobAt\)/);
  // The saved-property early return stays, and now surfaces the existing record.
  assert.match(source, /if\(findSavedAt\(point\)\)return focusSaved\(point\)/);
  assert.match(source, /already saved in RoofMax/);
  // Post-resolution dedupe matches by identity, normalized address, or footprint geometry.
  assert.match(source, /item\.identity===identity\|\|normalizeAddress\(item\.address\)===normalized/);
  assert.match(source, /sameFootprint\(item\.bounds,resolvedBounds\)/);
  // A matched selected/saved job is focused, never removed and recreated.
  assert.match(source, /existing\.tone==="selected"\|\|existing\.tone==="saved"\)focusJob\(existing\)/);
  assert.match(source, /already on the map/);
  // The Create Selected Leads step cannot persist a duplicate address.
  assert.match(source, /seen=new Set<string>\(\),unique:Job\[\]=\[\]/);
  assert.match(source, /seen\.has\(key\)/);
  assert.match(source, /already exists in RoofMax — duplicate skipped/);
});
