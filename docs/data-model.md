# Data Model & Flow

The system of record is a single Cloudflare D1 (SQLite) database,
`roofmax-ai`, accessed through Drizzle ORM. Schema: `db/schema.ts`;
numbered, immutable migrations: `drizzle/0000`–`0013`. This document
describes the model at the level the schema defines it.

## Entities

**`customers`** — the person/company of record: display name, first/last
name, company, owner entity type, primary phone/email, mailing address,
source and first/last-pulled dates, a secondary owner name, lifecycle
status, and a full insurance block (carrier, claim and policy numbers,
adjuster name/phone/email, date of loss, storm type, deductible, RCV
total, ACV paid, depreciation and recoverability, supplement flags,
mortgage-on-check) plus damage type/notes. Soft-deletable.

**`customer_phones` / `customer_emails`** — one-to-many contact points per
customer, so a record is never limited to a single number or address.

**`properties`** — the core field record, one row per prospected or
measured house:
- Identity/location: address + normalized address, city/state/ZIP,
  latitude/longitude, Google place ID, map roof bounds.
- Canvassing: `canvass_service` (the 5-state scouting state), lead status,
  roofing opportunity, ownership classification, financing/sales type,
  property category (Residential) and commercial scope.
- Measurement: measured roof sq ft, roofing squares, material squares,
  waste percentage, pitch (degrees and ratio), roof type/shape, segment
  detail and the **full raw Solar payload** (`building_insights_json`),
  measurement source, confidence percent/label/reasons, imagery quality
  and processed date.
- Public-records ("Blue") block: building size, stories, garage, footprint
  sq ft, records source/tier and pulled-at timestamp, mailing owner name.
- Field condition: stories, tear-off layers, decking type/condition/sheets,
  pipe-boot counts by size, exposed decking (porch/sunroom), chimney
  presence/material/flashing, leak presence/locations/status/severity,
  ventilation, skylights, gutters, valleys, drip edge, HOA restrictions,
  access notes/flags, and a structured damage report.
- Soft-delete via `property_trash`; multi-building properties link to
  **`multi_building_projects` / `multi_building_structures`**.

**`estimates`** — one row per priced job: property/customer links,
customer name/contact snapshot, roofing system, and three persisted JSON
documents — `scope_json`, `measurement_json`, and
**`pricing_snapshot_json`** (the resolved prices at generation time, so a
historical estimate never drifts when pricing settings change) —
recommended price, final selling price, status (DRAFT/SENT), and delivery
tracking (`email_sent_at`, `text_sent_at`, door-drop status).

**`property_photos`** — job photos stored **in D1** as blobs: labeled slot,
item key/label, elevation, severity, content type, dimensions, byte size.
This is the damage-documentation store behind the adjuster packet.

**`activities`** — the audit/activity trail per record. **`tasks`** —
follow-ups and to-dos. **`pricing_settings`** — the configurable rate card
(per-square material/labor/tear-off, steep and complexity adjustments,
accessories allowance, overhead, target margin) read by the estimate
engine.

## Flow — canvassing → measurement → estimate → record

```
Map tap / address entry
  → properties row created (canvass state set; No Need stops here,
    zero external calls)
  → Address Validation (USPS CASS) standardizes the address
  → Google Solar buildingInsights → segment slope areas + pitch
    → squares, waste, materials computed deterministically
    → measurement + raw Solar payload stored on the property
  → County ArcGIS records pulled (Blue figure + owner of record)
    → stored alongside; Solar stays the measurement authority
  → Tracerfy owner lookup enriches contact data (when run)
  → Customer record linked (customers + phones + emails)
  → Estimate generated: scope + measurement + pricing snapshot
    persisted as one estimates row
  → Proposal PDF / adjuster packet rendered from the stored record
  → Gmail draft created; sending waits for the manual approval gate
  → Activities log every step against the record
```

## Data rules visible in the schema

- **Raw source payloads are retained** (Solar response on the property;
  snapshots on the estimate) — derived figures can always be re-derived
  and audited.
- **Soft deletes, not hard deletes** (customers, property trash), so field
  history is recoverable.
- **Indexes follow the query paths**: estimates by property/customer/
  creator; photos by property + created-at.
- **No Google raster imagery is stored** — see the imagery rule in
  [design-system.md](design-system.md).
