# Integrations, Triggers & Resources Inventory

Every external service the system calls, and every event that fires work in
it, verified against the code on December 8, 2026 — the application
(`app/`, `worker/`, `db/` in this repository) and the public website
(roofmaxusa.com, a Cloudflare Pages/Worker deployment). If a service or
trigger is not listed here, the system does not use it.

## 1. External APIs and services

### Measurement & geospatial — Google

| Service | What it supplies | Where it fires |
|---|---|---|
| **Google Solar API — `buildingInsights`** | Per-segment slope areas, pitch, roof geometry, `orientedFootprint`. The measurement source of record. | `app/roof-analysis-service.ts`, called from `app/api/analyze` when a property is measured (address entry, map service pick, or batch lead creation). The full raw response is persisted with the property for audit. |
| **Google Solar API — data layers (GeoTIFF)** | Solar mask GeoTIFF for roof-outline extraction, parsed with the `geotiff` library. | `app/api/mask-outline` (integrated 2026-11-16; outline rendering later retired — see CHANGELOG). |
| **Google Address Validation API** | USPS CASS-standardized, validated addresses. | `app/api/analyze`, before measurement, so every measurement attaches to a deliverable address. |
| **Google Maps JavaScript API** | The interactive satellite scouting map; tap / double-tap property selection. | `app/ScoutingMap.tsx`; map configuration served by `app/api/scouting/maps-config`. |
| **Google Geocoding API** | Reverse geocoding of tapped coordinates to a street address; forward geocoding for records lookups. | `app/api/scouting/reverse-geocode`; `app/property-records.ts`. |
| **Google Places API** | Address suggestions/autocomplete and place details (place ID stored on the property). | `app/api/address-suggestions`, `app/api/place-details`. |
| **Google Maps Static API** | Satellite still image of a property (640×520 @2x, brand-yellow marker) for record headers and previews. | `app/api/property-image` (server-side proxy; the API key never reaches the browser). |
| **Google Street View API** | Street-level imagery of the property (metadata checked first, imagery proxied). | `app/api/street-view` (dedicated `GOOGLE_STREET_VIEW_API_KEY`). |

### Property records & owner data

| Service | What it supplies | Where it fires |
|---|---|---|
| **County ArcGIS REST services** (open county parcel layers) | The "Blue" public-records figure: building size, stories, garage, footprint, owner-of-record name. | `app/api/property-records` + `app/property-records.ts`, driven by the nationwide registry in `app/county-arcgis-registry.json` (county endpoints keyed by FIPS, queried by coordinate, $0 per call). Detail in [verification-layer.md](verification-layer.md). |
| **US Census Geocoder** | County / FIPS resolution for the records lookup. | `app/property-records.ts`. |
| **Tracerfy** | Property-owner lookup (skip tracing): owner identity/contact enrichment for prospected properties. | `app/api/tracerfy`. Detail in [verification-layer.md](verification-layer.md). |

### Weather & storm data

| Service | What it supplies | Where it fires |
|---|---|---|
| **NWS Local Storm Reports via Iowa State Mesonet (IEM)** | Hail, wind, and tornado reports by radius/date range, with magnitude, distance, and closest-event distance. The integration is the IEM Local Storm Report request service (`mesonet.agron.iastate.edu/cgi-bin/request/gis/lsr.py`, CSV), which republishes National Weather Service Local Storm Reports; the route distance-filters, deduplicates, and categorizes the reports itself. | `app/api/storm-history` (radius 5–50 mi, history 30–730 days; responses cached 5 min browser / 30 min shared). Rendered in the CRM record's Weather Report panel and under each fresh Overview analysis. Full entry: [capabilities.md](capabilities.md) §2.10. |
| **NOAA NCEI Storm Events** | The official archive, referenced as the source of record in storm-history responses. | Linked in `app/api/storm-history` output. |

### Communications

| Service | What it supplies | Where it fires |
|---|---|---|
| **Google OAuth 2.0** | Account connection for the Gmail integration. | `app/api/google/gmail/connect` + `callback` + `status`. |
| **Gmail API** | Draft creation for flyer delivery. The draft is a `multipart/related` MIME message with the OnePrice flyer PNG embedded **inline** (`Content-ID` reference from the HTML body, `Content-Disposition: inline`) — the flyer displays in the email body; it is not an attachment. Drafts only — the operator sends from Gmail; nothing is auto-sent. | `app/api/google/gmail/draft`, called from `app/OnePriceFlyer.tsx` ("Send Email"). |
| **Device delivery handoffs** (client-side platform APIs, no server integration) | The remaining delivery channels are the operator's own device and accounts: the Web Share API (flyer PNG / proposal PDF as files); `sms:` URIs — the flyer text handoff **and** the CRM / RoofMax Today click-to-text actions, which open the device messaging app pre-addressed (Today and the flyer pre-write the body); **Gmail web compose links** (`mail.google.com/mail/?view=cm&fs=1&to=…`, pre-addressed — the CRM record header and list cards pin the info@roofmaxusa.com account via `authuser`, Today pre-writes the follow-up subject and body); `mailto:` URIs (proposal draft; record-editor and owner-card email actions); `tel:` call actions; and **Google Maps URLs API directions links** (`google.com/maps/dir/?api=1&destination=…`, no origin — routes from current location) on records, list cards, Today rows, and the nearby-leads list. | `app/OnePriceFlyer.tsx`, `app/EstimateEngine.tsx`, `app/CustomerQuickContact.tsx`, `app/CRMWorkspace.tsx`, `app/RoofMaxToday.tsx`, `app/PropertyCRM.tsx`, `app/page.tsx`. There is no SMS/MMS or email **sending** API anywhere in the system — the Gmail API above creates drafts only. |
| **Resend API** (website) | Lead notification email to the office inbox when a website lead arrives. | Website worker `sendLeadEmail` — only when `RESEND_API_KEY` is configured; the lead is stored regardless (see §3). |

### Platform — Cloudflare

| Service | Role |
|---|---|
| **Cloudflare Workers** | Runtime/hosting for both the application (single Worker, compatibility date 2026-11-10) and the website's lead endpoint. |
| **Cloudflare D1** | The application's system of record (binding `DB` → database `roofmax-ai`). Model in [data-model.md](data-model.md). |
| **Cloudflare KV** | The website's lead store (namespace `roofmax-website-leads`, keys `lead:…`). |
| **Cloudflare Access** | Authentication gate in front of the application; the Worker entry translates the Access identity into application headers. |
| **Worker bindings** | The application Worker receives `DB` (D1), `ASSETS`, and `IMAGES`. |

## 2. Triggers — application

The application Worker defines **no scheduled (cron) triggers and no inbound
webhooks** — its deployed configuration has an empty triggers block. All work
is request-driven:

**API routes (28)** — `analyze`, `properties`, `property-records`,
`property-photos`, `property-image`, `street-view`, `estimates`, `pricing`,
`proposal-pdf`, `adjuster-packet`, `dashboard`, `tasks`, `crm`,
`crm/bulk-delete`, `multi-building`, `mask-outline`, `roof-footprint-preview`,
`storm-history`, `tracerfy`, `address-suggestions`, `place-details`,
`scouting/maps-config`, `scouting/reverse-geocode`,
`scouting/saved-properties`, `google/gmail/connect`, `google/gmail/callback`,
`google/gmail/draft`, `google/gmail/status`.

**User-action triggers that fire the pipeline:**
- Address entered → Address Validation → Solar measurement → record saved.
- Map tap (single) → property selected; service pick (Re-Roof / Repair /
  Clean) → measurement + records + owner enrichment pipeline; **No Need**
  locks the property and fires **zero** external calls.
- "Create Selected Leads" → the same pipeline in batch for all selected
  properties.
- Estimate generated → pricing snapshot persisted with the estimate;
  proposal PDF, digital flyer, and adjuster packet render on demand.
- Flyer "Send Email" → a Gmail draft is created with the flyer embedded
  inline; the operator reviews and sends it from Gmail. The separate
  EstimateEngine "Approve & Send" control shares or downloads the
  proposal PDF through the device after an explicit confirmation.
  Neither path sends anything automatically — see
  [capabilities.md](capabilities.md) §5.

## 3. Triggers — website lead chain (roofmaxusa.com)

```
Visitor submits the on-page estimate form
  → POST /api/lead (website Worker)
  → validation: JSON only, 20 KB body cap, per-field length caps,
    honeypot field (company_site) silently accepts-and-drops spam,
    service restricted to the published list, name/phone/address required
  → lead JSON written to Cloudflare KV (lead:<timestamp> key)
  → notification email attempted via Resend to info@roofmaxusa.com
    (only when RESEND_API_KEY is configured; the stored lead is the
    record either way, and the response reports whether email was sent)
```

The website serves static pages (HTML/CSS/JS) with the same Worker; there
are no other endpoints, webhooks, or scheduled jobs in the website code.
