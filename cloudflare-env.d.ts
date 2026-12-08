// Reconstructed in Step 1 (2026-11-14). NOT original source.
//
// This file is the local equivalent of what `wrangler types` generates
// (worker-configuration.d.ts) in a normal Cloudflare workflow: a
// declaration of the Worker's bindings on the `cloudflare:workers` env
// object. It was absent from the Drive download (generated files were
// not part of the copy, like the lockfiles and .openai/).
//
// Contents are determined by the code, nothing invented:
// - `DB: D1Database` — db/index.ts and app/api/* read `env.DB`;
//   .openai/hosting.json declares the D1 binding name as "DB".
// ASSETS / IMAGES are intentionally NOT declared here: worker/index.ts
// types them in its own local `Env` interface and receives them as
// handler arguments, not through `cloudflare:workers`.
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
  }
}
