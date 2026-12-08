<p align="center">
  <img src="public/roofmax-logo-brand.png" alt="RoofMax USA" width="320">
</p>

# RoofMax AI

![Status](https://img.shields.io/badge/status-production-1408EF) ![Platform](https://img.shields.io/badge/platform-Cloudflare%20Workers-1408EF) ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-1408EF) ![Database](https://img.shields.io/badge/database-Cloudflare%20D1-1408EF)

**The field-to-quote operating system for a working roofing company.**
Canvassing, instant satellite measurement, on-the-spot estimating, and the
CRM record — collapsed into a single application, used at the door.

**Status: PRODUCTION — live and in daily use since September 2026.**
Live application: https://roofmax-ai.roofmaxusa.workers.dev (behind Cloudflare Access)

![Field scouting — mobile](screenshots/field-scouting-mobile.png)

## Table of contents

- [Why RoofMax AI exists](#why-roofmax-ai-exists)
- [How it compares](#how-it-compares)
- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Production record](#production-record)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Documentation](#documentation)
- [Development](#development)
- [Team](#team)

## Why RoofMax AI exists

RoofMax AI was not built to a feature checklist. It was built against a
measured problem, after a structured review of the top roofing software
platforms in the US market — the CRMs (JobNimbus, AccuLynx, Leap), the
measurement services (EagleView, Hover), the DIY measurement apps
(RoofSnap, iRoofing), the canvassing platform (SalesRabbit), and the
photo-documentation standard (CompanyCam).

The research produced one structural finding: **in nine of the ten
platforms benchmarked, no single product covers a single door knock.**
The workflow fragments across three to four subscriptions:

- The **canvassing** tool (SalesRabbit) holds the prospected houses —
  the CRMs have no native canvassing and integrate it from outside.
- The **CRM** (JobNimbus, AccuLynx, Leap) holds the pipeline — but none
  of them measures a roof. Each one *orders* measurement from a
  third-party service and waits.
- The **measurement** step is the latency: an ordered EagleView report
  takes from same-day at best to 2–3 business days (faster is a paid
  rush); Hover requires an on-site photo capture and then ~4–12 hours of
  processing; RoofSnap's technician-measured reports take 2–4 hours. The
  only instant options are DIY apps where the rep traces the roof by
  hand.
- **Photos and records** live in yet another product (CompanyCam), priced
  per seat.

Each layer is priced per seat or per report, and the estimate — the one
artifact the whole workflow exists to produce — arrives hours to days
after first contact, when a faster competitor may already have quoted.

The one exception to watch: in September 2026 SalesRabbit announced
Roof Rabbit, advertising canvassing, at-the-door quoting, and CRM in one
product, in limited release — the first incumbent move toward the
combination RoofMax AI shipped in September 2026.

The field requirement, defined with the sales organization (reps,
managers, supervisors), was the inverse: **one application** in which a
rep can canvass a subdivision, tap a house, get a real measurement
*in that moment*, price the job *on the spot*, and leave with every
house touched — knocked, measured, quoted, or passed — persisted as a
record. RoofMax AI is that application: designed, prototyped, and
iterated in live production from September 2026 forward.

## How it compares

Capability matrix against the researched platforms. ● = built in ·
◐ = partial, or via a separate product/integration · ○ = not offered.
Competitor capabilities and pricing as published by the vendors and
independent trackers, December 2026.

| Capability | RoofMax AI | JobNimbus | AccuLynx | CompanyCam | EagleView | Hover | RoofSnap | iRoofing | SalesRabbit | Leap |
|---|---|---|---|---|---|---|---|---|---|---|
| Canvassing / prospecting | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ● | ○ |
| Instant automatic measurement at first contact | ● | ○ | ○ | ○ | ○ | ○ | ◐ | ◐ | ◐ | ○ |
| Estimate from the measurement, same session | ● | ● | ● | ○ | ○ | ◐ | ● | ● | ◐ | ● |
| CRM record for every prospected property | ● | ● | ● | ○ | ○ | ○ | ○ | ○ | ◐ | ● |
| Job photo documentation | ● | ● | ● | ● | ○ | ◐ | ◐ | ○ | ◐ | ◐ |
| **Pricing model** | In-house system — no per-seat or per-report fees | Quote-only, per-user + add-ons | Quote-only, per-user + add-ons + per-report measurement | $79–$299/mo + per-extra-user | Per report, $18–$105 | Per project $9–$69 + annual plan to $2,999 | $105/user/mo, or $13–$55/report | $149/mo incl. 3 users; reports separate | $59–$75/user/mo + add-ons; RoofLink $120/user/mo | CRM from $79/mo; SalesPro from $750/mo |

Notes on the two ◐ measurement cells: RoofSnap and iRoofing measure
instantly only as **manual DIY sketching** (their ordered reports take
2–4 hours, or are a separate product); SalesRabbit's measuring tool is
the separate RoofLink product and is likewise a manual trace. Leap's
estimating (SalesPro) is strong but waits on an ordered
EagleView/Hover/GAF report, and its CRM is a second product.

**Known limits, stated plainly.** RoofMax AI prices from Google Solar
data: aerial surface-model imagery degrades under heavy tree canopy and
can lag new construction. The system records measurement confidence and
imagery metadata on every property, cross-checks against county records
(see [docs/verification-layer.md](docs/verification-layer.md)), and
supports manual override — it does not claim ordered-report-grade
verification for material ordering on complex roofs, and it is a
single-company operating system, not a multi-tenant SaaS product.

## What it does

- **Field scouting map** — a Google Maps interface for canvassing: single
  tap selects a property, double tap opens its CRM record, two-finger
  rotate aligns the view to the roof. Selected properties can be
  measured in batch ("Create Selected Leads") and every scouted property
  persists to the CRM.
- **Roof measurement** — every measurement comes from the Google Solar
  API (`buildingInsights`). Slope area, per-segment pitch, squares,
  waste, and material counts are computed from the Solar response and
  stored with the full source payload. See
  [docs/measurement-methodology.md](docs/measurement-methodology.md).
- **CRM** — customers, properties, estimates, tasks, and activity in D1.
  Property records carry the measurement, county/owner record data,
  photos, damage and insurance fields, and a lifecycle status. Owner
  lookup is available through Tracerfy; county property records are
  pulled through the records API. Every record carries live one-tap
  actions — Call, Text, and Email (a pre-addressed Gmail compose) — and
  a Directions action that opens Google Maps routing to the property,
  so outreach and navigation happen from inside the application.
- **Estimate engine** — itemized pricing per estimate: material, labor,
  and tear-off per square, steep-pitch and complexity adjustments, an
  accessories allowance, overhead, and a target margin, producing a
  recommended price (rounded up to the nearest $50) with an internal
  cost review before a proposal is generated. A CRM quick estimate
  prices from squares at a flat per-square rate for fast quoting.
- **Proposals and packets** — customer proposals render to PDF; an
  adjuster-packet endpoint assembles the insurance-side documentation
  from the structured damage record and property photos; a printable
  roof condition & inspection report is generated from the same record.
- **The Digital Flyer** — every estimate also renders as a one-screen
  PNG price card (the OnePrice Flyer), built for the channels homeowners
  actually open: embedded **inline in the body of an email** as a Gmail
  draft (never as an attachment), handed to the phone's messaging app
  for texting, or shared through the device share sheet. Delivery —
  email, text, or physical door drop — is tracked per estimate in the
  CRM. Nothing is sent automatically; every send is operator-initiated.
  Full register: [docs/capabilities.md](docs/capabilities.md) §5.
- **Additional workflows** — multi-building (commercial) properties,
  storm history lookup, property photo management, and a daily
  operations view (RoofMax Today).

## How it works

```
Address ──► Google Address Validation (USPS CASS)
        ──► Google Solar buildingInsights (segment slope areas + pitch)
        ──► Squares = slope sq ft / 100 · material squares = squares × 1.18 (waste)
        ──► Materials: bundles = ceil(material squares × 3),
            underlayment rolls = ceil(material squares / 10), ridge ft
        ──► Property + measurement saved to D1 (full Solar payload retained)
        ──► Estimate engine prices the job; proposal PDF / digital flyer
            generated — delivery is operator-initiated (Gmail draft,
            share sheet, or device handoff); nothing is auto-sent
```

```mermaid
flowchart TB
  Client[Field device / browser] --> Worker[Cloudflare Worker — RoofMax AI]
  Worker --> Scouting[Scouting & CRM]
  Worker --> SolarSvc[Solar measurement service]
  Worker --> Pricing[Estimate engine]
  SolarSvc --> SolarAPI[Google Solar API]
  Scouting --> D1[(Cloudflare D1)]
  Pricing --> D1
  Worker --> Records[County GIS records / Tracerfy]
  classDef brand fill:#1408EF,stroke:#0D05A8,color:#FFFFFF
  classDef accent fill:#F7E047,stroke:#1408EF,color:#10101E
  classDef pale fill:#F4F4FF,stroke:#1408EF,color:#10101E
  class Worker brand
  class SolarAPI,Records accent
  class Client,Scouting,SolarSvc,Pricing,D1 pale
```

Measurement is never derived from footprint geometry or manual
estimation: the Solar segment slope areas are the only area source, and
the saved record keeps the raw Solar response for audit. What is
third-party API (Google Solar geospatial data), what is deterministic
calculation (squares, waste, materials, pricing), and what is stored
record is kept explicit throughout the codebase and docs.

## Production record

RoofMax AI has been in production since **September 2026** and has
produced **more than 250 estimates** across its working life (operating
record — RoofMax USA).

The current implementation was rebuilt in November 2026 — codebase
re-founded November 14, 2026 from the September 2026 source, current
database created the same day. Production history before the rebuild (250+
estimates since September 2026) is retained in the prior system's records
and was not migrated into the rebuilt database. The current production D1
record (queried December 8, 2026):

| Metric | Value |
| --- | --- |
| Properties in CRM | 36 |
| Properties with a completed Solar measurement | 36 |
| Customers | 33 |
| Estimates created | 10 (2 sent to customers) |
| First production records (current implementation) | November 15, 2026 |
| Most recent property added | December 6, 2026 |

## Tech stack

From `package.json`:

- **Runtime / hosting:** Cloudflare Workers (Wrangler 4), vinext 1.4
  (Next.js app-router on Vite 8), React 19, TypeScript 5.9
- **Database:** Cloudflare D1 (SQLite) via Drizzle ORM 0.45; schema in
  `db/schema.ts`, migrations in `drizzle/`
- **Styling:** Tailwind CSS 4
- **External APIs:** Google Solar, Google Address Validation, Google
  Maps / Places / Street View, Tracerfy (owner records), county GIS
  records, NWS storm reports via the Iowa State Mesonet, and the Gmail
  API (draft creation) — full inventory in
  [docs/integrations.md](docs/integrations.md)
- **Testing:** Node test runner — 34 test files in `tests/` plus a
  fake-D1 flow harness, including a measurement regression suite

## Architecture

- `worker/index.ts` — Worker entry point; receives the `DB` (D1),
  `ASSETS`, and `IMAGES` bindings. Access is gated by Cloudflare Access.
- `app/` — the application: UI workspaces (`ScoutingMap.tsx`,
  `CRMWorkspace.tsx`, `EstimateEngine.tsx`, `CustomerEstimates.tsx`,
  `MultiBuildingWorkspace.tsx`, `RoofReport.tsx`, …) and 28 route
  handlers under `app/api/`.
- `app/roof-analysis-service.ts` — the measurement pipeline: Solar
  request, segment statistics, squares/waste/material computation.
- `db/` — Drizzle schema and D1 access. Every lead, measurement, and
  estimate created in the app lands in this database; the same data is
  reachable through the Cloudflare API without the browser UI.
- Pricing parameters are configurable in the app and persisted in the
  `pricing_settings` table; the shipped defaults are material $185,
  labor $115, tear-off $65 per square, steep-pitch +$35/square at 7/12
  and above, complexity +8% at 8+ segments, accessories allowance
  $1,250, overhead 18%, target margin 35%. The CRM quick estimate uses
  $385/square (+$35 steep).
- Design decisions and their rationale:
  [docs/engineering-record.md](docs/engineering-record.md).

## Documentation

- [docs/capabilities.md](docs/capabilities.md) —
  the complete capability register: every item the system does, and why
- [docs/measurement-methodology.md](docs/measurement-methodology.md) —
  how a measurement is produced, formula by formula
- [docs/integrations.md](docs/integrations.md) — every API, service, and
  trigger in the system
- [docs/data-model.md](docs/data-model.md) — the D1 schema and the
  canvassing → estimate data flow
- [docs/verification-layer.md](docs/verification-layer.md) — Solar vs.
  county records vs. Tracerfy: what each source is trusted for
- [docs/design-system.md](docs/design-system.md) — the shared
  website + application design story, and the imagery rules
- [docs/engineering-record.md](docs/engineering-record.md) —
  architecture and design decisions
- [CHANGELOG.md](CHANGELOG.md) — the dated engineering evolution,
  September 2026 → today

## Screenshots

Application captures and synthetic output examples (full inventory, including
which screens have no capture, in
[docs/capabilities.md](docs/capabilities.md) §8):

- [screenshots/field-scouting-overlay-adjust.png](screenshots/field-scouting-overlay-adjust.png) — scouting map with the roof-overlay adjustment handles and selected-property card
- [screenshots/field-scouting-mobile.png](screenshots/field-scouting-mobile.png) — scouting map, mobile layout
- [screenshots/oneprice-flyer-example.png](screenshots/oneprice-flyer-example.png) — a synthetic OnePrice flyer for a fictional customer and property, generated with the same design and layout as the production flyer
- [screenshots/prospects-desktop.png](screenshots/prospects-desktop.png) — Overview dashboard with a Prospects shortcut (desktop capture from a local build)
- [screenshots/website-home-desktop.png](screenshots/website-home-desktop.png) — roofmaxusa.com home page, desktop
- [examples/measurement-report-example.pdf](examples/measurement-report-example.pdf) — a synthetic measurement report for a fictional customer and property in the same layout as the production measurement report

## Development

```bash
npm install
npm run dev        # vinext dev
npm run build      # vinext build
npm run typecheck  # tsc --noEmit
node --test tests/*.test.mjs  # run after the build
```

Requires Node ≥ 22.13. API keys are supplied through environment
variables / Cloudflare secrets — see `.env.example` for the variable
names. No credentials are stored in this repository. (The source
`.env.example` in the working tree was replaced with placeholders for
this reason.)

## Team

- Fernando Guerrero — Project Owner & Lead
- Gemini — Design & Product
- DeepSeek — Coding
- Codex — Quality Control
- Muse — Chief of Staff & Product Engineer

---

© RoofMax USA. RoofMax AI is the proprietary operating software of
RoofMax USA, shared for review. All rights reserved.
