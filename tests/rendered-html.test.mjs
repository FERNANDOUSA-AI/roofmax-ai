import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";

// This suite originally guarded the ChatGPT Sites starter loading skeleton.
// That skeleton was disposable scaffolding and is gone: the app shipped as
// the real RoofMax AI app on the standard Cloudflare stack (Step 2 swap).
// The built worker bundle cannot be imported by plain Node — it uses
// `cloudflare:` module imports that only workerd resolves — so rendering is
// verified against the production deployment, and these tests guard the
// source and build output that production serves: the real app shell is
// what ships, and no starter scaffolding remains.
const templateRoot = new URL("../", import.meta.url);
const previewRoot = new URL("../app/_sites-preview/", import.meta.url);

async function workerEntrySource() {
  const staticRoot = new URL("../dist/server/_next/static/", import.meta.url);
  const entry = (await readdir(staticRoot)).find(name => name.startsWith("worker-entry-") && name.endsWith(".js"));
  assert.ok(entry, "dist worker entry exists (run a build first)");
  return readFile(new URL(entry, staticRoot), "utf8");
}

test("production build carries the RoofMax AI app, not the starter skeleton", async () => {
  const [layout, page, workerEntry] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    workerEntrySource(),
  ]);

  assert.match(layout, /title:\s*"Roofmax AI \| Roofing intelligence, measured"/);
  assert.doesNotMatch(layout, /Starter Project/);
  assert.doesNotMatch(page, /SkeletonPreview|codex-preview|Your site is taking shape/);
  assert.doesNotMatch(layout, /SkeletonPreview|codex-preview/);
  assert.match(workerEntry, /Roofing intelligence, measured/);
  assert.doesNotMatch(workerEntry, /Your site is taking shape|codex-preview/);
});

test("starter skeleton scaffolding is fully removed", async () => {
  const [page, layout] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);

  // The disposable preview folder is gone from both the app and public trees.
  await assert.rejects(access(previewRoot));
  await assert.rejects(access(new URL("public/_sites-preview", templateRoot)));
  assert.doesNotMatch(page, /_sites-preview|SkeletonPreview/);
  assert.doesNotMatch(layout, /_sites-preview|SkeletonPreview|codex-preview/);
  assert.match(layout, /title:\s*"Roofmax AI \| Roofing intelligence, measured"/);
});
