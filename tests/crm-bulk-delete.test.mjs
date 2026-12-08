import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("CRM bulk delete is permanent and has no confirmation or trash UI",()=>{
  const workspace=fs.readFileSync("app/CRMWorkspace.tsx","utf8"),route=fs.readFileSync("app/api/crm/bulk-delete/route.ts","utf8");
  assert.match(workspace,/Delete Selected/);assert.match(workspace,/record-checkbox/);assert.match(workspace,/api\/crm\/bulk-delete/);
  assert.doesNotMatch(workspace,/window\.confirm/);assert.doesNotMatch(workspace,/Property Trash/);
  assert.match(route,/DELETE FROM properties/);assert.match(route,/DELETE FROM customers/);assert.match(route,/DELETE FROM estimates/);assert.match(route,/DELETE FROM tasks/);assert.doesNotMatch(route,/deleted_at\s*=/);
});
