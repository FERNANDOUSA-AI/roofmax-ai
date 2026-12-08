# RoofMax AI

**Status: PRODUCTION — live and in daily use.**

Live application: https://roofmax-ai.roofmaxusa.workers.dev (behind Cloudflare Access)

RoofMax AI is the operating system for RoofMax USA, a residential roofing
company in Cumming, Georgia. It takes a property from a typed address to a
measured roof, a priced estimate, and a tracked customer record in one system:
field scouting, satellite measurement, CRM, and an estimate engine. It runs as
a single Cloudflare Worker backed by a Cloudflare D1 database.

## What it does

- **Field scouting map** — a Google Maps interface for canvassing: single tap
  selects a property, double tap opens its CRM record, two-finger rotate
  aligns the view to the roof. Selected properties can be measured in batch
  ("Create Selected Leads") and every scouted property persists to the CRM.
- **Roof measurement** — every measurement comes from the Google Solar API
  (`buildingInsights`). Slope area, per-segment pitch, squares, waste, and
  material counts are computed from the Solar response and stored with the
  full source payload. See [docs/measurement-methodology.md](docs/measurement-methodology.md).
- **CRM** — customers, properties, estimates, tasks, and activity in D1.
  Property records carry the measurement, county/owner record data, photos,
  damage and insurance fields, and a lifecycle status. Owner lookup is
  available through Tracerfy; county property records are pulled through the
  records API.
- **Estimate engine** — itemized pricing per estimate: material, labor, and
  tear-off per square, steep-pitch and complexity adjustments, an accessories
  allowance, overhead, and a target margin, producing a recommended price
  (rounded up to the nearest $50) with an internal cost review before a
  proposal is generated. A CRM quick estimate prices from squares at a flat
  per-square rate for fast quoting.
- **Proposals and packets** — customer proposals render to PDF; an
  adjuster-packet endpoint assembles the insurance-side documentation.
- **Also in production use** — multi-building (commercial) properties, storm
  history lookup, property photo management, and a daily operations view
  (RoofMax Today).

## How it works

```
Address ──► Google Address Validation (USPS CASS)
        ──► Google Solar buildingInsights (segment slope areas + pitch)
        ──► Squares = slope sq ft / 100 · material squares = squares × 1.18 (waste)
        ──► Materials: bundles = ceil(material squares × 3),
            underlayment rolls = ceil(material squares / 10), ridge ft
        ──► Property + measurement saved to D1 (full Solar payload retained)
        ──► Estimate engine prices the job; proposal PDF generated and sent
```

Measurement is never derived from footprint geometry or manual estimation:
the Solar segment slope areas are the only area source, and the saved record
keeps the raw Solar response for audit.

## Production record

From the production D1 database (queried December 8, 2026):

| Metric | Value |
| --- | --- |
| Properties in CRM | 36 |
| Properties with a completed Solar measurement | 36 |
| Customers | 33 |
| Estimates created | 10 (2 sent to customers) |
| First production records | November 15, 2026 |
| Most recent property added | December 6, 2026 |

## Tech stack

From `package.json`:

- **Runtime / hosting:** Cloudflare Workers (Wrangler 4), vinext 1.4 (Next.js
  app-router on Vite 8), React 19, TypeScript 5.9
- **Database:** Cloudflare D1 (SQLite) via Drizzle ORM 0.45; schema in
  `db/schema.ts`, migrations in `drizzle/`
- **Styling:** Tailwind CSS 4
- **External APIs:** Google Solar, Google Address Validation, Google Maps /
  Places / Street View, Tracerfy (owner records), county GIS records
- **Testing:** Node test runner — 37 test files in `tests/`, including a
  measurement regression suite and a fake-D1 flow harness

## Architecture

- `worker/index.ts` — Worker entry point; receives the `DB` (D1), `ASSETS`,
  and `IMAGES` bindings. Access is gated by Cloudflare Access.
- `app/` — the application: UI workspaces (`ScoutingMap.tsx`, `CRMWorkspace.tsx`,
  `EstimateEngine.tsx`, `CustomerEstimates.tsx`, `MultiBuildingWorkspace.tsx`,
  `RoofReport.tsx`, …) and route handlers under `app/api/` (`analyze`,
  `properties`, `estimates`, `pricing`, `scouting`, `tracerfy`,
  `property-records`, `proposal-pdf`, `adjuster-packet`, `storm-history`,
  `tasks`, `dashboard`, …).
- `app/roof-analysis-service.ts` — the measurement pipeline: Solar request,
  segment statistics, squares/waste/material computation.
- `db/` — Drizzle schema and D1 access. Every lead, measurement, and estimate
  created in the app lands in this database; the same data is reachable
  through the Cloudflare API without the browser UI.
- Pricing parameters are configurable in the app and persisted in the
  `pricing_settings` table; the shipped defaults are material $185, labor
  $115, tear-off $65 per square, steep-pitch +$35/square at 7/12 and above,
  complexity +8% at 8+ segments, accessories allowance $1,250, overhead 18%,
  target margin 35%. The CRM quick estimate uses $385/square (+$35 steep).

## Screenshots

Real captures from the working application (field scouting):

- [screenshots/field-scouting-overlay-adjust.png](screenshots/field-scouting-overlay-adjust.png) — scouting map with the roof-overlay adjustment handles and selected-property card
- [screenshots/field-scouting-mobile.png](screenshots/field-scouting-mobile.png) — scouting map, mobile layout

## Development

```bash
npm install
npm run dev        # vinext dev
npm run build      # vinext build
npm run typecheck  # tsc --noEmit
npm test           # build + node --test tests/
```

Requires Node ≥ 22.13. API keys are supplied through environment variables /
Cloudflare secrets — see `.env.example` for the variable names. No credentials
are stored in this repository. (The source `.env.example` in the working tree
was replaced with placeholders for this reason.)

## Team

- Fernando Guerrero — Project Owner & Lead
- Gemini — Design & Product
- DeepSeek — Coding
- Codex — Quality Control
- Muse — Chief of Staff & Product Engineer
