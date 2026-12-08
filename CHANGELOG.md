# Changelog — RoofMax AI

The engineering evolution of RoofMax AI, from first deployment to today.
Entries are traced to the git history (38 commits), the engineering study
archive (specs, directives, verification reports), and the production
database. The application has been in production since **September 2026**
and is under continuous improvement.

## 2026-12-08 — Scouting: double-tap creates the record

- **Fix:** double-tapping a property with no CRM record dead-ended on a
  status message with no action. `openExisting` now hands the tapped point
  into the standard selection flow (`select()`), so the job card with the
  service menu appears and a service pick runs the measurement pipeline and
  saves the record. Double-tap on an existing record is unchanged.
- **Process:** spec → independent review (8 amendments applied, including
  the four-caller analysis of the changed branch) → DeepSeek implemented a
  one-line change → Codex verification **PASS** (diff limited to one line in
  `app/ScoutingMap.tsx`; build and typecheck pass; test suite 197/198,
  identical to the pre-change baseline — the one failure is pre-existing
  and unrelated) → deployed on the product owner's approval.
  Worker version `2ff603a6-1b62-4517-a06a-cea29c76c868`.

## 2026-11-18 — Damage, insurance, and the adjuster packet (Phases 1–5)

- Prospects: lifecycle states, main-menu split, card layout, Move to
  Customers. (`48cd4b4`, `12294c5`)
- Record front page redesigned: fixed identity head, Roof & Price card
  showing Solar vs. public-record figures independently, Roof Report,
  notes and to-dos. (`7d4b31a`)
- Quick Damage front door and a structured adjuster damage report.
  (`0767b05`)
- Phase 5: labeled photo slots stored in D1, one-tap adjuster PDF packet,
  property specifications flowing into the quote; date fields blank and
  clearable (clear saves null), phone auto-formatting. (`821b459`)
- Build phases 1–2 recorded with the Prospects header, Codex-verified.
  (`52e15e5`)

## 2026-11-17 — CRM record depth

- Damage Notes, Property Details, and Insurance subtabs inside the customer
  record. DeepSeek build, Codex verified 2026-11-17. (`9e9cd2c`)
- Schema: migrations `0012_customer_damage_insurance`,
  `0013_prospect_lifecycle` (with `0002_roofmax_crm` as the CRM base).

## 2026-11-16 — The data-first pivot

- **Architectural pivot (directive, Nov 16):** 5-state canvassing overlay
  (Selected / Re-Roof / Repair / Clean / No Need — No Need locks the roof
  and makes zero external API calls), a unified measurement and enrichment
  pipeline, and an internal side-by-side comparison: **Green** (Google
  Solar segmentStats, primary), **Blue** (public property records,
  secondary), **Combined** (their average), with service waste factors
  (+18% replacement/repair, +10% clean) and a hard approval gate — nothing
  is dispatched without a manual Approve & Send. (`7f57703`)
- **Nationwide build-once Blue engine (directive, Nov 16):** the public
  records source sits behind a provider interface
  (`getSecondaryRoofEstimate(lat, lng, countyFips)`) fed by an open
  registry of county ArcGIS REST endpoints keyed by county FIPS — $0 per
  lookup, Forsyth County, GA verified first — so a commercial parcel API
  can be swapped in later without pipeline changes.
- Solar GeoTIFF mask outline integrated, then the polygon-overlay approach
  was **retired the same day**: saved houses render as service-colored
  markers, and footprint readouts derived from polygons were removed —
  area figures come from Solar segment data or public records, never from
  drawn geometry. (`ccde552`, `489cafa`)
- Field fix round: draft creation decoupled from pipeline aborts (retry +
  visible error), pitch half-step validation, Unselect corrected at the
  source, and restoration of the record doorway from both canvass panels.
  (`3aacdc5`, `a96ca4b`, `d3a0e0c`)

## 2026-11-15 — Measurement doctrine and footprint work

- **Architecture & Integration Directive (Nov 15):** programmatic
  auto-alignment of map overlays to the Google Solar `orientedFootprint`
  (coordinates, center, segment azimuths), plus a manual vertex-override
  layer with live geodesic recalculation × Solar pitch factor for
  tree-covered roofs. The build pipeline was formalized the same day:
  strategy → spec → independent review → implementation → verification →
  deploy only on the product owner's word.
- **Measurement source rule (Nov 15, standing):** Google Solar
  segmentStats slope area is the only authority for roof measurements.
  Public records measure heated interior space and vary 10–15% between
  identical floor plans; they are a sanity check and fallback, never the
  source.
- Oriented footprint reconstruction for rotated houses; default outline =
  union of Solar segment boxes; auto-traced ridge/hip/valley draft lines;
  `FootprintGeometryPayload` v2 contract (components with holes, geodesic
  net area). (`722a6e3`, `9440e25`, `02f8b69`, `c891dc7`, `e09459f`)
- Roof-lines feature removed and adjust handles reduced to corner-only, on
  the product owner's orders — scope discipline over feature accumulation.
  (`7c26a14`)

## 2026-11-14 — Rebuild and stand-up on Cloudflare

- The September 2026 source was committed as-found (`f9f96bf`) and the
  current implementation was rebuilt on Cloudflare: vinext/Next.js
  scaffolding, the D1 binding pointed at the production `roofmax-ai`
  database (created 2026-11-14), and a Worker entry that translates
  Cloudflare Access identity into application headers.
  (`846d9e1`, `5b5441f`, `d75e7e6`)
- Production history before the rebuild (250+ estimates since September
  2026) is retained in the prior system's records and was not migrated
  into the rebuilt database.
- Typecheck driven from 107 errors to 0 by typing fetch JSON at component
  boundaries; guard tests retargeted to the current structure.
  (`ac2db71`, `73c8832`)
- Scouting map: adjustable roof overlay (move / rotate / scale, live
  footprint readout), Overlay V2 auto-orient on select/measure, Roof Lines
  tracing tool with slope-corrected lengths, duplicate-property guard.
  (`f845abb`, `eeec1be`, `b594b3b`, `7335b7f`)

## 2026-09 — First deployment

- RoofMax AI is built and deployed: CRM workspace, field scouting map,
  estimate engine and customer estimates, storm history, tasks, a daily
  operations view, multi-building (commercial) handling, and Gmail draft
  integration over OAuth 2.0. This source is preserved as the as-found
  commit `f9f96bf` ("Sep 2026 code") at the base of the current history.
- The application has been in working production use from this point
  forward; across its life it has produced **more than 250 estimates**
  (operating record — RoofMax USA). The current implementation's database
  (created 2026-11-14) holds its own record from November 15, 2026 onward
  — see the README's Production record section for the distinction.
