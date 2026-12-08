# One Design Story — Website & Application

roofmaxusa.com (public website) and RoofMax AI (the application) are one
product surface in two places: same brand tokens, same logo asset, same
typeface, verified against both sources (website `styles.css` and the
application's `app/roofmax-brand.css`).

## Brand tokens (shared, as coded)

| Token | Value | Where |
|---|---|---|
| Brand blue | `#1408EF` | App `--roofmax-blue`; the website's most-used color (header, bands, calls to action) |
| Brand yellow | `#F7E047` | App `--roofmax-yellow`; website accents, and the satellite-map property marker color (`0xf7e047`) |
| Deep blue | `#0D05A8` | App `--roofmax-deep` (sidebar depth/hover states) |
| Pale | `#F4F4FF` | App `--roofmax-pale` (panel backgrounds) |
| Ink / neutrals | `#10101E`, `#5A5A72`, `#8A8A9E`, `#E9E7FF` | Website text and surface scale |
| Typography | **Inter** (Helvetica/Arial fallbacks) | Both properties |

The application's field-scouting states add a functional color language on
top of the brand tokens: service-colored markers and comparison figures —
**Green** = Google Solar (primary), **Blue** = public records
(secondary), with canvassing states Selected (yellow), Re-Roof (blue),
Repair (orange), Clean (purple), No Need (red).

## Shared assets

- **Logo:** one asset, `roofmax-logo-brand.png`, is the website header/
  footer logo **and** ships in the application's `public/`; the app adds
  `roofmax-icon.png` as its icon/apple-touch icon (declared in
  `app/layout.tsx`). The website's locked header presents the promise
  line in the same blue/yellow treatment.
- **Photography:** the website's before/after and team imagery and the
  application's job-photo system are the company's own field photography
  — no stock imagery in either property.

## Graphics & imagery handling in the application

- **Satellite imagery** is Google Maps/satellite data, rendered live by
  the Maps JavaScript API and the Static Maps API (server-side proxy,
  `app/api/property-image`). Property markers use the brand yellow.
- **Map overlays:** roof outlines were bound programmatically to the
  Google Solar `orientedFootprint` (Nov 15, 2026 directive). The
  polygon-rendering path was later retired (Nov 16, 2026) in favor of
  service-colored markers; measurement figures never derive from drawn
  geometry.
- **Street View** imagery is fetched through a server-side proxy
  (`app/api/street-view`) after a metadata check.
- **Job photos** are the company's own captures, stored in D1 as labeled
  slots (elevation, severity, item) — the damage-documentation set behind
  the adjuster packet.

**Imagery compliance rule (standing, from the project charter,
2026-11-15):** Google Maps/Solar spatial payloads and imagery are
processed **in memory**; Google-owned raster imagery is **never
permanently stored or cached** on private servers. What the database
keeps is the derived measurement data and the Solar response payload —
not Google's imagery.
