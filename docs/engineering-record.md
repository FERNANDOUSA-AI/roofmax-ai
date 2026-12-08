# Engineering Record — Architecture & Design Decisions

How RoofMax AI is built and why. Every decision below is traced to the
project's decision record (directives, specs, and verification reports,
2026-11-14 → 2026-12-08) and to the code. The dated evolution is in
[../CHANGELOG.md](../CHANGELOG.md).

## System shape

A single Cloudflare Worker serves the whole application — UI workspaces
and 28 API routes — backed by one D1 database, gated by Cloudflare
Access. The choice is deliberate: one deployable unit, zero cold-start
penalty at the edge for field devices on mobile connections, relational
integrity from SQLite, and an operations footprint a one-company team can
run. There is no separate backend service, queue, or cache tier; the
deployed configuration defines no cron triggers and no webhooks.

## Design decisions

**D1 — Google Solar segmentStats is the only measurement authority.**
Roof area is never derived from footprint geometry, drawn polygons, or
public-record floor area. Solar's per-segment slope areas are summed;
squares = slope sq ft ÷ 100; material squares apply a fixed 18% waste
factor for replacement/repair (10% for cleaning). Rationale, documented
in the Nov 16, 2026 pivot analysis: public records measure heated
interior space and vary 10–15% between identical floor plans, while
Solar measures the physical roof. (Standing rule, Nov 15, 2026.)

**D2 — Data-first comparison, one confirmed figure.** Every measured
property carries Green (Solar), Blue (public records), and Combined
(average) figures side by side. The quote binds to exactly one confirmed
figure — Green by default, switchable by the operator. Divergence is
surfaced, never silently averaged into the customer's price.
(Nov 16, 2026 directive; implemented same day.)

**D3 — Build the records layer once, nationwide.** The Blue engine sits
behind a provider interface (`getSecondaryRoofEstimate(lat, lng,
countyFips)`) fed by an open registry of county ArcGIS REST endpoints —
$0 per lookup, no per-county re-engineering — with commercial parcel
APIs (Regrid/BatchData class) pluggable later behind the same interface.
(Nov 16, 2026 directive.)

**D4 — Hard approval gate on all outbound communication.** Nothing
leaves the system automatically. The email channel creates a Gmail
draft (flyer embedded inline) that the operator reviews and sends from
Gmail; the EstimateEngine's "Approve & Send" control shares the
proposal PDF through the operator's device after an explicit
confirmation dialog; texting is an `sms:` device handoff. Automation
prepares; people send. Delivery is then recorded by operator marks in
the CRM. (Nov 16, 2026 directive; Phase-2 operations charter keeps the
same gate. Mechanisms: capabilities.md §5.)

**D5 — Raw payloads and snapshots are persisted, not recomputed.**
The full Solar response is stored on the property; each estimate stores
its scope, measurement, and pricing snapshot as generated. Historical
numbers are therefore auditable and immune to later pricing changes —
the property a senior reviewer wants from a data system.

**D6 — Imagery is processed in memory, never warehoused.** Per the
Google Maps ToS rule in the project charter (Nov 15, 2026): spatial
payloads and imagery are processed in memory; Google-owned raster
imagery is not permanently stored or cached. The database stores derived
measurements and response payloads, not Google's imagery.

**D7 — Iteration is allowed to delete.** The footprint/overlay line of
work (oriented-footprint reconstruction, GeoTIFF mask outlines, vertex
editing) was built, verified, and then **retired within 48 hours** when
the data-first pivot made drawn geometry unnecessary to the measurement
doctrine (Nov 15–16, 2026). Scope discipline — including removing
features on the product owner's order — is part of the record, not an
embarrassment in it.

**D8 — Evaluated and not built: e-signature.** E-signature options for
estimate/contract execution were researched on Dec 2, 2026, with a
Georgia counsel check identified as a launch gate. It is not implemented
and is not claimed anywhere in this repository.

## The build pipeline

All changes run the same pipeline, formalized Nov 15, 2026:

```
Product owner (field requirements, final approval)
  → Architectural strategy & payload contracts (Gemini)
  → Specification (Muse, Chief of Staff & Product Engineer)
  → Independent spec review (edge cases, verification design)
  → Implementation (DeepSeek)
  → Verification (Codex: diff scope, build, typecheck, test baseline)
  → Deploy — only on the product owner's word
```

Worked example, Dec 8, 2026 (see CHANGELOG): the scouting double-tap fix
passed spec review with 8 amendments, was implemented as a one-line
change, verified PASS against the pre-change test baseline (197/198,
identical), and deployed the same day.

## Verification posture

- 34 test files (`tests/`) plus a fake-D1 flow harness, including a
  measurement regression suite; build + typecheck are clean.
- Every fix is verified against a **pre-change baseline** so pre-existing
  failures are never attributed to the change (the suite carries one
  documented pre-existing failure, in multi-building, unrelated to
  scouting).
- Production behavior is confirmed against the live database, not the
  UI's account of it.
