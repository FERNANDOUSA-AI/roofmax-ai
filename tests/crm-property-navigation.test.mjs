import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../app/CRMWorkspace.tsx", import.meta.url), "utf8");

test("estimates and delivery appear first beneath the customer name", () => {
  // Nov 18, 2026: the mount literal no longer ends at "/>" — the front-page redesign passes an
  // onEstimateSaved callback so a freshly created estimate's amount syncs into the open draft.
  // The intent is unchanged: exactly one mount, inside the scroll area, before Owner identity.
  const editorStart = source.indexOf('<div className="editor-scroll">');
  const estimates = source.indexOf('<CustomerEstimates customer={draft}', editorStart);
  const identity = source.indexOf('Owner identity', editorStart);
  assert.ok(editorStart >= 0 && estimates > editorStart && estimates < identity);
  assert.equal(source.match(/<CustomerEstimates customer=\{draft\}/g)?.length, 1);
});

test("awaiting properties can be opened with mouse or keyboard", () => {
  assert.match(source, /className="openable-property"/);
  assert.match(source, /onClick=\{\(\)=>handleAwaitingCardClick\(property\)\}/);
  assert.match(source, /Open Property →/);
  assert.match(source, /event\.key==="Enter"\|\|event\.key===" "/);
});

test("delete does not accidentally open the property", () => {
  assert.match(source, /event\.stopPropagation\(\);requestDeleteSingleProperty\(property\)/);
});

test("property detail provides an explicit homeowner lookup", () => {
  assert.match(source, /function PropertyEditor/);
  assert.match(source, /body:JSON\.stringify\(\{propertyId:draft\.id\}\)/);
  assert.match(source, /Find Homeowner/);
});

test("successful owner lookup opens the linked customer record", () => {
  assert.match(source, /await onLinked\(data\.customer\.id\)/);
  assert.match(source, /setEditingProperty\(null\);setEditing\(customer\)/);
});

test("dashboard deep-link opens a linked customer or the exact unlinked property", () => {
  assert.match(source, /openRecord\.customerId/);
  assert.match(source, /item\.id===openRecord\.customerId/);
  assert.match(source, /item\.id===openRecord\.propertyId/);
  assert.match(source, /onOpenRecordHandled\?\.\(\)/);
});

test("property editor only updates CRM fields and not measurements", () => {
  assert.match(source, /Changes here do not alter the saved roof measurement/);
  assert.doesNotMatch(source, /update\(\{[^}]*measuredRoofSqFt/);
  assert.doesNotMatch(source, /update\(\{[^}]*roofingSquares/);
});

test("customer property status can be made inactive to leave Today", () => {
  assert.match(source, /"Inactive"/);
  assert.match(source, /Inactive — Remove from Today/);
  assert.match(source, /Choose Inactive/);
});

test("customer record can complete a follow-up with one click", () => {
  assert.match(source, /async function completeFollowUp/);
  assert.match(source, /leadStatus:"Follow-Up Done"/);
  assert.match(source, /Follow-Up Done ✓/);
  assert.match(source, /removed from Today/);
});
