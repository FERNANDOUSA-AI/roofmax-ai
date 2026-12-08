import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("customer property summary shows final squares, pitch, and complete Google details", async () => {
  const source = await readFile(new URL("../app/CRMWorkspace.tsx", import.meta.url), "utf8");
  assert.match(source, /afterWaste=Number\(item\.materialSquares\|\|\(measuredSquares\*\(1\+waste\/100\)\)\)/);
  assert.match(source, /Total SQ after waste/);
  assert.match(source, /Predominant pitch/);
  assert.match(source, /Pitch degrees/);
  assert.match(source, /ROOF MATERIAL/);
  assert.match(source, /LINKED CUSTOMER/);
  assert.match(source, /<RoofMeasurementDetails property=\{item\}\/\>/);
  assert.doesNotMatch(source, /Roof Segment \{segment\.index\+1\}/);
  assert.doesNotMatch(source, /showSegments/);
});
