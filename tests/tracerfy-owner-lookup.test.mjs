import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../app/api/tracerfy/route.ts", import.meta.url), "utf8");

test("Tracerfy lookup explicitly requests the property owner with a normalized address", () => {
  assert.match(source, /find_owner:\s*true/);
  assert.match(source, /state\.trim\(\)\.toUpperCase\(\)/);
  assert.match(source, /zip\.trim\(\)\.slice\(0, 5\)/);
  assert.match(source, /\/v1\/api\/trace\/lookup\//);
  assert.match(source, /https:\/\/tracerfy\.com\/v1\/api\/trace\/lookup\//);
});

test("Tracerfy adapter matches the current instant-lookup phone compliance fields", () => {
  assert.match(source, /typeof item\.tcpa === "boolean"/);
  assert.match(source, /typeof item\.dnc === "boolean"/);
});

test("Tracerfy account and credit failures are reported accurately", () => {
  assert.match(source, /response\.status === 401/);
  assert.match(source, /invalid or expired/);
  assert.match(source, /response\.status === 402/);
  assert.match(source, /enough lookup credits/);
  assert.match(source, /response\.status === 403/);
  assert.match(source, /API access is disabled or the account is suspended/);
  assert.match(source, /x-request-id/);
});

test("Tracerfy failures are not mislabeled as genuine no-match results", () => {
  assert.match(source, /temporarily unavailable\. No match decision was made/);
  assert.match(source, /This was not a confirmed no-match/);
  assert.match(source, /if \(!parsed\.hit\)/);
  assert.match(source, /No homeowner match was found/);
});

test("Tracerfy performs one paid lookup without automatic retries", () => {
  assert.equal((source.match(/await fetch\(/g) || []).length, 1);
});

test("a found homeowner is not mislabeled when RoofMax persistence fails", () => {
  assert.match(source, /homeownerWasFound = true/);
  assert.match(source, /Tracerfy found the homeowner, but RoofMax could not save the customer record/);
  assert.match(source, /No additional lookup should be purchased/);
});
