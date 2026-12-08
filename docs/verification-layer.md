# The Verification Layer — Second-Opinion Measurement & Owner Data

Google Solar is the measurement authority in this system — its segment
slope areas are the only figures an estimate is priced from (see the
measurement source rule in [../CHANGELOG.md](../CHANGELOG.md), 2026-11-15).
No measurement ships on one source alone, however. A verification layer
cross-checks every property against independent public records and owner
data before the number is treated as final.

## Why a second opinion is necessary

Public property records measure **heated interior living space**, not
roofs. The project's own analysis (Architectural Pivot directive,
2026-11-16) documents the failure mode: two houses with identical floor
plans on the same street are recorded by the county at 4,018 sq ft and
3,524 sq ft respectively — a ~500 sq ft paper difference from finished vs.
unfinished basement accounting — while Solar returns the same roof figure
for both. Public records therefore **verify and supplement**; they never
override the Solar measurement.

## The three sources, and what each is trusted for

**1. Google Solar (primary — measures).** Segment-level slope area and
pitch from `buildingInsights`. Stored with the full raw payload, a
confidence percentage/label and reasons, and imagery quality/date, so a
weak reading (tree canopy, stale imagery) is visible on the record rather
than silent.

**2. County GIS / assessor records (verification — "Blue").**
Implemented in `app/api/property-records` and `app/property-records.ts`:
- The county is resolved from coordinates (US Census Geocoder → FIPS).
- The county's public ArcGIS REST parcel layer — from the nationwide
  registry in `app/county-arcgis-registry.json` — is queried by
  coordinate. No scraping; official REST endpoints only.
- Returned: building size, stories, garage, footprint, and the
  **owner of record**, stored on the property with its source, tier, and
  pull timestamp.
- The Blue figure produces a secondary square estimate shown **side by
  side** with Solar (Green) plus a Combined average. The active quote
  defaults to Green; the operator can switch to Blue, adopt the Combined
  figure, or enter a manual override — one confirmed figure populates the
  estimate.
- Where a county publishes no usable layer, Blue is reported as
  unavailable — never estimated, never shown as a bare placeholder.

**qPublic** is part of the same verification practice at the workflow
level: for the priority counties (Forsyth, Hall, Dawson, Cherokee,
Gwinnett, North Fulton), assessor/qPublic records and the clerk's deed
index are the manual cross-check channel for owner and parcel data — the
project record (Dec 5, 2026) documents Forsyth as verified through this
channel, and the statewide deed index (GSCCCA) as account-gated. qPublic
is a reference channel, not an API the application calls; the in-app
implementation is the ArcGIS registry above.

**3. Tracerfy (owner identity).** `app/api/tracerfy` performs the
owner-lookup (skip-trace) step: it enriches a prospected property with
verified owner identity/contact data, so canvassing records attach to a
real, reachable owner. Tracerfy supplies **people data only** — it is
never a measurement source.

## How the layer is used, in order

1. Solar measures; confidence and imagery metadata are stored.
2. County records pull automatically in the same pipeline; owner of
   record and the Blue figure land on the property.
3. Green/Blue/Combined are compared on the record. A material divergence
   is a flag for field verification, not a silent average.
4. Tracerfy enrichment runs for contact data; owner-of-record from the
   county is the cross-check on who the property belongs to.
5. Only the single confirmed figure prices the estimate, and the
   estimate's persisted snapshots preserve which sources produced it.
