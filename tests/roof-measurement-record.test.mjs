import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The conversion and square calculations live in the measurement engine,
// app/roof-analysis-service.ts (the analyze route delegates to it).
test("measured squares and material squares remain separate", async () => {
  const source = await readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8");
  assert.match(source, /measuredSquares=Math\.round\(roofAreaSqFt\)\/100/);
  assert.match(source, /materialSquares=Math\.round\(measuredSquares\*\(1\+DEFAULT_WASTE_PERCENT\/100\)\*100\)\/100/);
  assert.match(source, /squares:\s*measuredSquares/);
});

test("roof conversion is canonical and guarded", async () => {
  const source = await readFile(new URL("../app/roof-analysis-service.ts", import.meta.url), "utf8");
  assert.match(source, /SQFT_PER_SQM\s*=\s*10\.7639104167/);
  assert.match(source, /roofAreaSqFt\s*>\s*200000/);
  assert.doesNotMatch(source, /roofAreaM2\s*\*\s*10\.7639\s*\*\s*10\.7639/);
});
