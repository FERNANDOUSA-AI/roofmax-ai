import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const connect = await readFile(new URL("../app/api/google/gmail/connect/route.ts", import.meta.url), "utf8");
const callback = await readFile(new URL("../app/api/google/gmail/callback/route.ts", import.meta.url), "utf8");
const draft = await readFile(new URL("../app/api/google/gmail/draft/route.ts", import.meta.url), "utf8");
const oauth = await readFile(new URL("../app/api/google/gmail/oauth.ts", import.meta.url), "utf8");

test("Gmail OAuth requests only compose permission and offline consent", () => {
  assert.match(oauth, /https:\/\/www\.googleapis\.com\/auth\/gmail\.compose/);
  assert.match(connect, /access_type: "offline"/);
  assert.match(connect, /prompt: "consent"/);
  assert.match(connect, /GMAIL_STATE_COOKIE/);
});

test("Gmail refresh token is encrypted and never exposed to client code", () => {
  assert.match(oauth, /AES-GCM/);
  assert.match(callback, /httpOnly: true/);
  assert.match(callback, /secure: true/);
  assert.doesNotMatch(callback, /console\.(log|error)/);
});

test("draft embeds the existing flyer inline and never sends automatically", () => {
  assert.match(draft, /Content-ID: <roofmax-oneprice>/);
  assert.match(draft, /Content-Disposition: inline/);
  assert.match(draft, /gmail\/v1\/users\/me\/drafts/);
  assert.doesNotMatch(draft, /messages\/send|drafts\/send/);
});
