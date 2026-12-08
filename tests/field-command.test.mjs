import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dashboard = readFileSync(new URL("../app/api/dashboard/route.ts", import.meta.url), "utf8");
const command = readFileSync(new URL("../app/RoofMaxToday.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const storm = readFileSync(new URL("../app/StormHistory.tsx", import.meta.url), "utf8");
const commandStyles = readFileSync(new URL("../app/roofmax-today.css", import.meta.url), "utf8");

test("RoofMax Today ranks real active CRM properties", () => {
  assert.match(dashboard, /todayActions/);
  assert.match(dashboard, /actionPriority/);
  assert.match(dashboard, /Homeowner not linked/);
  assert.match(page, /<RoofMaxToday/);
});

test("new-property search appears before Field Command on the overview", () => {
  // RoofMax Today (Field Command) is now its own view, rendered only when the
  // Today tab is active; the overview leads with the new-property search and
  // the analyzer appears before the scouting map in the overview layout.
  assert.match(page, /<section className="analyzer">/);
  assert.match(page, /active === "Today" \? <RoofMaxToday/);
  assert.ok(page.indexOf('<section className="analyzer">') < page.indexOf('<ScoutingMap'));
});

test("Inactive properties are removed from Today without deleting the record", () => {
  assert.match(dashboard, /new Set\(\["Won", "Lost", "Inactive"\]\)/);
  assert.match(page, /RoofMaxToday/);
});

test("completed follow-ups leave Today while remaining active CRM records", () => {
  assert.match(command, /Follow-Up Done ✓/);
  assert.match(command, /"Follow-Up Done"/);
  assert.match(dashboard, /leadStatus !== "Follow-Up Done"/);
  assert.doesNotMatch(dashboard, /const CLOSED = new Set\([^\n]*Follow-Up Done/);
});

test("Field Command uses RoofMax blue and yellow branding", () => {
  assert.match(commandStyles, /var\(--roofmax-blue\)/);
  assert.match(commandStyles, /var\(--roofmax-yellow\)/);
  assert.doesNotMatch(commandStyles, /#102b1b|#173b24/);
});

test("field actions call, text, email, navigate, and require a human click", () => {
  assert.match(command, /tel:/);
  assert.match(command, /sms:/);
  assert.match(command, /mail\.google\.com/);
  assert.match(command, /google\.com\/maps\/dir/);
  assert.match(command, /Nothing sends automatically/);
});

test("Open targets the exact customer or unlinked property record", () => {
  assert.match(command, /onOpenRecord:\(action:TodayAction\)=>void/);
  assert.match(command, /onClick=\{\(\)=>onOpenRecord\(action\)\}/);
  assert.match(page, /setCrmOpenRecord\(\{ propertyId: record\.id, customerId: record\.customerId \}\)/);
  assert.match(page, /<CRMWorkspace openRecord=\{crmOpenRecord\}/);
});

test("DNC or TCPA flagged primary phone is blocked from field outreach", () => {
  assert.match(dashboard, /dncFlag \|\| primaryPhone\?\.tcpaFlag/);
  assert.match(command, /phoneBlocked/);
  assert.match(command, /Phone flagged/);
});

test("storm score prioritizes nearby recent reports without claiming damage", () => {
  assert.match(storm, /ROOFMAX OPPORTUNITY SCORE/);
  assert.match(storm, /not proof of property damage/i);
  assert.match(storm, /HOT — Inspect Today/);
});
