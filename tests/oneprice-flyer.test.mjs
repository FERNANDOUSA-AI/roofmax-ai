import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../app/OnePriceFlyer.tsx", import.meta.url), "utf8");
const estimates = await readFile(new URL("../app/CustomerEstimates.tsx", import.meta.url), "utf8");

test("OnePrice flyer is generated only from existing customer-facing estimate fields", () => {
  assert.match(source, /estimate\.customerName/);
  assert.match(source, /estimate\.propertyAddress/);
  assert.match(source, /estimate\.finalSellingPrice/);
  for (const internal of ["estimate.roofingSquares", "estimate.areaSqFt", "estimate.wastePercentage", "estimate.materialCost", "estimate.laborCost", "estimate.markup", "estimate.margin", "estimate.notes", "Tracerfy"]) assert.doesNotMatch(source, new RegExp(internal.replace(".", "\\."), "i"));
});

test("flyer includes the complete RoofMax OnePrice scope and branding", () => {
  assert.match(source, /THE ROOFMAX ONEPRICE™/);
  assert.match(source, /ONE ROOF\. ONE PRICE\./);
  assert.match(source, /GAF Lifetime Architectural Shingles/);
  assert.equal((source.match(/"[^"]+"/g) || []).some(value => value.includes("Magnetic nail cleanup")), true);
});

test("email creates an authorized Gmail draft and flyer image sharing stays available", () => {
  assert.match(source, /\/api\/google\/gmail\/status/);
  assert.match(source, /\/api\/google\/gmail\/draft/);
  assert.match(source, /flyerBase64/);
  assert.doesNotMatch(source, /mailto:|ms-outlook:|message\/rfc822/i);
  assert.match(source, /files: \[file\]/);
  assert.match(source, /navigator\.share\(data\)/);
});

test("mobile Send Text addresses the customer before opening the message", () => {
  assert.match(source, /function smsPhone/);
  assert.match(source, /sms:\$\{phone\}/);
  assert.match(source, /primaryPhone\.phone/);
  assert.match(source, /estimate\.customerPhone/);
  assert.match(source, /Opening a text addressed to/);
  assert.match(source, /Attach the saved RoofMax-OnePrice\.png image/);
});

test("all three delivery outputs use the same finalized estimate", () => {
  for (const action of ["Send Email", "Send Text", "Share Flyer Image", "Print / Download PDF"]) assert.match(source, new RegExp(action.replace("/", "\\/")));
  assert.match(source, /fetch\("\/api\/proposal-pdf"/);
  assert.match(source, /JSON\.stringify\(\{ \.\.\.estimate, scope: INCLUDED \}\)/);
  assert.match(source, /createOnePriceFlyer\(estimate\)/);
});

test("flyer can be downloaded as a PNG for inline email use", () => {
  assert.match(source, /Download Flyer Image/);
  assert.match(source, /\.png`/);
  assert.match(source, /link\.download/);
  assert.match(source, /Insert photo or paste the image directly into the email body/);
});

test("front page estimate actions are the three document buttons plus edit and more-menu actions", () => {
  // Updated Nov 18, 2026: Fernando approved the record front-page redesign, which replaces the
  // old five-button estimate row with three document buttons (Proposal PDF / Digital Flyer /
  // Roof Report) plus Edit Estimate and a More menu (Recreate / Delete Estimate).
  for (const action of ["Create Proposal PDF", "Create Digital Flyer", "Create Roof Report", "Edit Estimate", "Recreate", "Delete Estimate"]) assert.match(estimates, new RegExp(`>${action}<`));
});

test("saved estimates have a manual sent action and are never marked sent by creating a draft", () => {
  assert.match(estimates, /Mark as Sent/);
  assert.match(estimates, /status:\s*"SENT"/);
  assert.doesNotMatch(source, /status:\s*"SENT"/);
});

test("estimate delivery supports email, text, and door drop-off without automatic sending", () => {
  for (const label of ["Email Sent", "Text Sent", "Door Drop"]) assert.match(estimates, new RegExp(label));
  assert.match(estimates, /nothing is sent automatically/i);
  assert.match(estimates, /deliveryAction/);
});
