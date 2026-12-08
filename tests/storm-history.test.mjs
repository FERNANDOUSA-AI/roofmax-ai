import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const route = readFileSync(new URL("../app/api/storm-history/route.ts", import.meta.url), "utf8");
const component = readFileSync(new URL("../app/StormHistory.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
test("uses free public NWS storm reports without a weather API key", () => { assert.match(route, /mesonet\.agron\.iastate\.edu/); assert.doesNotMatch(route, /process\.env/); assert.match(route, /milesBetween/); });
test("shows exact distance and never claims property damage", () => { assert.match(route, /do not confirm damage at this property/i); assert.match(component, /miles from property/); });
test("stays separate from protected measurement and pricing", () => { assert.match(page, /StormHistory/); assert.doesNotMatch(route, /squares|waste|pricing engine|cost per square/i); });
