// app/property-records.ts
// SERVER-SIDE ONLY. Do not import into client components.
// Free public property records for the "Blue" secondary roof estimate.
//
// Two free tiers, in order:
//   Tier A - county GIS parcel layer (per-county ArcGIS REST, via the verified registry)
//   Tier B - FEMA/ORNL USA Structures open building-footprint layer
//
// Provider selection is driven by BLUE_RECORDS_PROVIDER. The default (and only
// wired) provider is "public-tiers", the free public tiers described above
// ($0/day). Commercial providers (regrid, batchdata, attom) are recognized by
// name, but they are NOT wired: when selected, Blue reports unavailable with
// the reason "provider-not-wired:<provider>" rather than silently falling back
// to a different provider.
//
// Rules honored here:
//  - Never invent an input: a missing field stays null, never a guessed default.
//  - REST/JSON only, no HTML scraping.
//  - Every network call is caught; failures yield an "unavailable" result.
//    An AbortError (caller cancellation) is rethrown so cancellation works.

import registryData from "./county-arcgis-registry.json" with { type: "json" };

export interface CountyGisEntry {
  county: string;
  state: string;
  endpoint: string;
  fields: {
    livingSqft: string;
    stories: string;
    garage: string | null;
    yearBuilt: string | null;
    siteAddress: string | null;
    parcelId: string | null;
  };
  source: string;
  verified: string;
}

const COUNTY_ARCGIS_REGISTRY = registryData as unknown as Record<string, CountyGisEntry>;

export interface RecordInput {
  buildingSizeSqft: number;
  stories: number;
  hasGarage: boolean | null; // null = unknown, never guessed
}

export interface RecordProvenance {
  tier: "county-gis" | "footprint";
  source: string;
  countyFips: string | null;
  parcelId: string | null;
  buildingSizeSqft: number | null;
  stories: number | null;
  hasGarage: boolean | null;
  yearBuilt: number | null;
  footprintSqft: number | null;
  fetchedAt: string; // ISO timestamp
}

export interface SecondaryEstimate {
  available: boolean;
  reason: string | null; // machine-ish reason when unavailable
  record: RecordInput | null; // Tier A inputs (living sqft/stories/garage)
  footprintPlanSqft: number | null; // Tier B plan area (geodesic footprint area)
  provenance: RecordProvenance | null;
}

const CENSUS_TIMEOUT_MS = 12_000;

const USA_STRUCTURES_ENDPOINT =
  "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0/query";

const CENSUS_COORDINATES_BASE =
  "https://geocoding.geo.census.gov/geocoder/geographies/coordinates";

const CENSUS_ONELINE_BASE =
  "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";

// ---------------------------------------------------------------------------
// Provider dispatch
// ---------------------------------------------------------------------------

type RecordsProviderName = "public-tiers" | "regrid" | "batchdata" | "attom";

function selectedRecordsProvider(): RecordsProviderName {
  const raw = String(process.env.BLUE_RECORDS_PROVIDER || "public-tiers")
    .trim()
    .toLowerCase();
  return raw === "regrid" || raw === "batchdata" || raw === "attom"
    ? raw
    : "public-tiers";
}

// ---------------------------------------------------------------------------
// Fetch plumbing
// ---------------------------------------------------------------------------

type FetchFn = typeof fetch;

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

function effectiveSignal(opts?: { signal?: AbortSignal }): AbortSignal {
  if (opts?.signal) return opts.signal;
  return AbortSignal.timeout(12_000);
}

async function fetchJson(
  url: string,
  signal: AbortSignal,
  fetchFn: FetchFn
): Promise<unknown> {
  const res = await fetchFn(url, { signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return (await res.json()) as unknown;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

type Ring = number[][]; // array of [lng, lat]

function toRing(raw: unknown): Ring | null {
  if (!Array.isArray(raw)) return null;
  const ring: number[][] = [];
  for (const pt of raw) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === "number" &&
      typeof pt[1] === "number" &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1])
    ) {
      ring.push([pt[0], pt[1]]);
    } else {
      return null;
    }
  }
  if (ring.length < 3) return null;
  return ring;
}

// Ray-casting point-in-polygon on an outer ring. Holes ignored for containment
// per spec. Point is [lng, lat]; ring points are [lng, lat].
function pointInRing(px: number, py: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ringCentroid(ring: Ring): [number, number] {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const pt of ring) {
    sx += pt[0];
    sy += pt[1];
    n++;
  }
  if (n === 0) return [0, 0];
  return [sx / n, sy / n];
}

// Convert a [lng, lat] point to local meters relative to (lng0, lat0).
function toLocalMeters(
  lng: number,
  lat: number,
  lng0: number,
  lat0: number
): [number, number] {
  const x = (lng - lng0) * 111320 * Math.cos((lat0 * Math.PI) / 180);
  const y = (lat - lat0) * 110540;
  return [x, y];
}

// Shoelace area (in m^2) of a ring, computed in local meters.
function ringAreaM2(ring: Ring): number {
  if (ring.length < 3) return 0;
  const [lng0, lat0] = ringCentroid(ring);
  const pts = ring.map((pt) => toLocalMeters(pt[0], pt[1], lng0, lat0));
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

const SQ_M_TO_SQ_FT = 10.7639;

// Geodesic-geometric area of a polygon (outer ring minus holes) in sq ft.
// `rings`: first ring is outer, subsequent rings are holes.
function polygonAreaSqFt(rings: Ring[]): number {
  if (rings.length === 0) return 0;
  const outer = ringAreaM2(rings[0]);
  let holes = 0;
  for (let i = 1; i < rings.length; i++) {
    holes += ringAreaM2(rings[i]);
  }
  const m2 = Math.max(0, outer - holes);
  return m2 * SQ_M_TO_SQ_FT;
}

function distanceMeters(
  aLng: number,
  aLat: number,
  bLng: number,
  bLat: number
): number {
  const [ax, ay] = toLocalMeters(aLng, aLat, aLng, aLat);
  const [bx, by] = toLocalMeters(bLng, bLat, aLng, aLat);
  const dx = bx - ax;
  const dy = by - ay;
  void aLat;
  return Math.sqrt(dx * dx + dy * dy);
}

// ---------------------------------------------------------------------------
// FIPS resolution
// ---------------------------------------------------------------------------

async function resolveCountyFips(
  lat: number,
  lng: number,
  opts?: { signal?: AbortSignal; fetchFn?: typeof fetch }
): Promise<string | null> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const signal = effectiveSignal(opts);
  try {
    const url =
      `${CENSUS_COORDINATES_BASE}` +
      `?x=${encodeURIComponent(String(lng))}` +
      `&y=${encodeURIComponent(String(lat))}` +
      `&benchmark=Public_AR_2020&vintage=Current&format=json`;
    const data = await fetchJson(url, signal, fetchFn);
    if (!data || typeof data !== "object") return null;
    const result = (data as { result?: unknown }).result;
    if (!result || typeof result !== "object") return null;
    const geographies = (result as { geographies?: unknown }).geographies;
    if (!geographies || typeof geographies !== "object") return null;
    const counties = (geographies as { Counties?: unknown }).Counties;
    if (!Array.isArray(counties) || counties.length === 0) return null;
    const county0 = counties[0];
    if (!county0 || typeof county0 !== "object") return null;
    const geoid = (county0 as { GEOID?: unknown }).GEOID;
    if (typeof geoid === "string" && /^\d{5}$/.test(geoid)) return geoid;
    return null;
  } catch (err) {
    if (isAbortError(err)) throw err;
    return null;
  }
}

// ---------------------------------------------------------------------------
// Tier A — county GIS
// ---------------------------------------------------------------------------

function interpretGarageField(
  rawValue: unknown,
  fieldName: string | null
): boolean | null {
  // No garage column mapped in the registry -> unknown.
  if (!fieldName) return null;
  // Column mapped but the attribute is missing -> unknown.
  if (rawValue === null || rawValue === undefined) return null;
  if (typeof rawValue === "boolean") return rawValue;
  if (typeof rawValue === "number") return Number.isFinite(rawValue) && rawValue > 0;
  if (typeof rawValue === "string") {
    const t = rawValue.trim().toUpperCase();
    if (!t) return null;
    if (t === "N" || t === "NO" || t === "FALSE" || t === "0") return false;
    if (t === "Y" || t === "YES" || t === "TRUE" || t === "1") return true;
    const n = Number(t);
    if (Number.isFinite(n)) return n > 0;
    return null;
  }
  return null;
}

function finiteNumberOrNull(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function stringOrNull(raw: unknown): string | null {
  if (typeof raw === "string") {
    const t = raw.trim();
    return t ? t : null;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  return null;
}

// Build the outFields list from the entry's non-null mapped fields.
function buildOutFields(entry: CountyGisEntry): string[] {
  const out: string[] = [];
  const f = entry.fields;
  if (f.livingSqft) out.push(f.livingSqft);
  if (f.stories) out.push(f.stories);
  if (f.garage) out.push(f.garage);
  if (f.yearBuilt) out.push(f.yearBuilt);
  if (f.siteAddress) out.push(f.siteAddress);
  if (f.parcelId) out.push(f.parcelId);
  return out;
}

interface ParsedTierA {
  living: number | null;
  stories: number | null;
  garage: boolean | null;
  yearBuilt: number | null;
  parcelId: string | null;
}

function parseTierAAttributes(
  attrs: Record<string, unknown>,
  entry: CountyGisEntry
): ParsedTierA {
  const f = entry.fields;
  const living = f.livingSqft ? finiteNumberOrNull(attrs[f.livingSqft]) : null;
  const storiesRaw = f.stories ? finiteNumberOrNull(attrs[f.stories]) : null;
  const stories = storiesRaw !== null && storiesRaw > 0 ? storiesRaw : null;
  const garage = interpretGarageField(
    f.garage ? attrs[f.garage] : null,
    f.garage
  );
  const yearBuilt = f.yearBuilt ? finiteNumberOrNull(attrs[f.yearBuilt]) : null;
  const parcelId = f.parcelId ? stringOrNull(attrs[f.parcelId]) : null;
  return { living, stories, garage, yearBuilt, parcelId };
}

// Parse GeoJSON-style (lng,lat) rings out of an ArcGIS feature's geometry.
function extractRingsFromEsriGeometry(geometry: unknown): Ring[] {
  if (!geometry || typeof geometry !== "object") return [];
  const ringsRaw = (geometry as { rings?: unknown }).rings;
  if (!Array.isArray(ringsRaw)) return [];
  const rings: Ring[] = [];
  for (const r of ringsRaw) {
    const ring = toRing(r);
    if (ring) rings.push(ring);
  }
  return rings;
}

interface TierAFeature {
  attributes: Record<string, unknown>;
  rings: Ring[];
}

function firstFeature(
  data: unknown
): TierAFeature | null {
  const features = (data as { features?: unknown }).features;
  if (!Array.isArray(features) || features.length === 0) return null;
  const feature = features[0];
  if (!feature || typeof feature !== "object") return null;
  const attributes = (feature as { attributes?: unknown }).attributes;
  if (!attributes || typeof attributes !== "object") return null;
  const rings = extractRingsFromEsriGeometry(
    (feature as { geometry?: unknown }).geometry
  );
  return { attributes: attributes as Record<string, unknown>, rings };
}

async function queryCountyGis(
  lat: number,
  lng: number,
  fips: string,
  opts?: { signal?: AbortSignal; fetchFn?: typeof fetch }
): Promise<
  | { ok: true; parsed: ParsedTierA; entry: CountyGisEntry }
  | { ok: false; reason: string }
> {
  const entry = COUNTY_ARCGIS_REGISTRY[fips];
  if (!entry) return { ok: false, reason: "no-county-source" };

  const fetchFn = opts?.fetchFn ?? fetch;
  const signal = effectiveSignal(opts);
  const endpoint = entry.endpoint.replace(/\/+$/, "");
  const outFields = buildOutFields(entry);
  if (outFields.length === 0) return { ok: false, reason: "tier-a-missing-fields" };

  let feature: TierAFeature | null = null;
  let exactFailed = false;

  // Query 1: exact point, no geometry returned.
  try {
    const params = new URLSearchParams();
    params.set("geometry", `${lng},${lat}`);
    params.set("geometryType", "esriGeometryPoint");
    params.set("inSR", "4326");
    params.set("spatialRel", "esriSpatialRelIntersects");
    params.set("outFields", outFields.join(","));
    params.set("returnGeometry", "false");
    params.set("f", "json");
    const data = await fetchJson(`${endpoint}/query?${params.toString()}`, signal, fetchFn);
    if (data && typeof data === "object" && (data as { error?: unknown }).error) {
      exactFailed = true;
    } else {
      feature = firstFeature(data);
    }
  } catch (err) {
    if (isAbortError(err)) throw err;
    exactFailed = true;
  }

  // Query 2: buffered ring query, returns geometry so we can pick the containing
  // (or nearest-centroid) feature.
  if (!feature) {
    try {
      const params = new URLSearchParams();
      params.set("geometry", `${lng},${lat}`);
      params.set("geometryType", "esriGeometryPoint");
      params.set("distance", "30");
      params.set("units", "esriSRUnit_Meter");
      params.set("spatialRel", "esriSpatialRelIntersects");
      params.set("outFields", outFields.join(","));
      params.set("returnGeometry", "true");
      params.set("outSR", "4326");
      params.set("f", "json");
      const data = await fetchJson(
        `${endpoint}/query?${params.toString()}`,
        signal,
        fetchFn
      );
      if (data && typeof data === "object" && (data as { error?: unknown }).error) {
        return { ok: false, reason: exactFailed ? "lookup-failed" : "no-county-source" };
      }
      const features = (data as { features?: unknown }).features;
      if (Array.isArray(features) && features.length > 0) {
        let picked: TierAFeature | null = null;
        let nearestDist = Number.POSITIVE_INFINITY;
        for (const raw of features) {
          if (!raw || typeof raw !== "object") continue;
          const attributes = (raw as { attributes?: unknown }).attributes;
          if (!attributes || typeof attributes !== "object") continue;
          const rings = extractRingsFromEsriGeometry((raw as { geometry?: unknown }).geometry);
          const candidate: TierAFeature = {
            attributes: attributes as Record<string, unknown>,
            rings,
          };
          // Containment on outer ring.
          let contains = false;
          if (rings.length > 0) {
            contains = pointInRing(lng, lat, rings[0]);
          }
          if (contains) {
            picked = candidate;
            break;
          }
          // Otherwise track nearest centroid.
          if (rings.length > 0) {
            const [clng, clat] = ringCentroid(rings[0]);
            const d = distanceMeters(lng, lat, clng, clat);
            if (d < nearestDist) {
              nearestDist = d;
              picked = candidate;
            }
          }
        }
        feature = picked;
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
      return { ok: false, reason: "lookup-failed" };
    }
  }

  if (!feature) {
    return { ok: false, reason: exactFailed ? "lookup-failed" : "no-county-source" };
  }

  const parsed = parseTierAAttributes(feature.attributes, entry);
  return { ok: true, parsed, entry };
}

// ---------------------------------------------------------------------------
// Tier B — FEMA/ORNL USA Structures building footprints
// ---------------------------------------------------------------------------

interface FootprintPolygon {
  rings: Ring[];
  areaSqFt: number;
  centroid: [number, number];
}

function extractGeojsonPolygons(geometry: unknown): FootprintPolygon[] {
  if (!geometry || typeof geometry !== "object") return [];
  const type = (geometry as { type?: unknown }).type;
  if (typeof type !== "string") return [];
  const coords = (geometry as { coordinates?: unknown }).coordinates;
  if (!Array.isArray(coords)) return [];

  const polygonsRaw: unknown[] =
    type === "Polygon" ? [coords] : type === "MultiPolygon" ? coords : [];

  const out: FootprintPolygon[] = [];
  for (const polyRaw of polygonsRaw) {
    if (!Array.isArray(polyRaw)) continue;
    const rings: Ring[] = [];
    for (const ringRaw of polyRaw) {
      const ring = toRing(ringRaw);
      if (ring) rings.push(ring);
    }
    if (rings.length === 0) continue;
    const areaSqFt = polygonAreaSqFt(rings);
    const [clng, clat] = ringCentroid(rings[0]);
    out.push({ rings, areaSqFt, centroid: [clng, clat] });
  }
  return out;
}

async function queryFootprints(
  lat: number,
  lng: number,
  opts?: { signal?: AbortSignal; fetchFn?: typeof fetch }
): Promise<{ ok: true; areaSqFt: number } | { ok: false; reason: string }> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const signal = effectiveSignal(opts);

  const half = 0.0005;
  const env = `${lng - half},${lat - half},${lng + half},${lat + half}`;

  let data: unknown;
  try {
    const params = new URLSearchParams();
    params.set("geometry", env);
    params.set("geometryType", "esriGeometryEnvelope");
    params.set("inSR", "4326");
    params.set("spatialRel", "esriSpatialRelIntersects");
    params.set("outFields", "OCC_CLS,PRIM_OCC");
    params.set("returnGeometry", "true");
    params.set("outSR", "4326");
    params.set("f", "geojson");
    data = await fetchJson(
      `${USA_STRUCTURES_ENDPOINT}?${params.toString()}`,
      signal,
      fetchFn
    );
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ok: false, reason: "lookup-failed" };
  }

  if (!data || typeof data !== "object") return { ok: false, reason: "lookup-failed" };
  if ((data as { error?: unknown }).error) return { ok: false, reason: "lookup-failed" };

  const features = (data as { features?: unknown }).features;
  if (!Array.isArray(features) || features.length === 0) {
    return { ok: false, reason: "no-footprint-found" };
  }

  const candidates: FootprintPolygon[] = [];
  for (const raw of features) {
    if (!raw || typeof raw !== "object") continue;
    const geom = (raw as { geometry?: unknown }).geometry;
    const polys = extractGeojsonPolygons(geom);
    for (const p of polys) candidates.push(p);
  }
  if (candidates.length === 0) return { ok: false, reason: "no-footprint-found" };

  // Prefer a polygon that contains the point.
  let containing: FootprintPolygon | null = null;
  for (const cand of candidates) {
    if (pointInRing(lng, lat, cand.rings[0])) {
      containing = cand;
      break;
    }
  }

  let chosen: FootprintPolygon | null = containing;

  if (!chosen) {
    // Fallback: nearest centroid, only if within 60 m.
    let nearest: FootprintPolygon | null = null;
    let nearestDist = Number.POSITIVE_INFINITY;
    for (const cand of candidates) {
      const d = distanceMeters(lng, lat, cand.centroid[0], cand.centroid[1]);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = cand;
      }
    }
    if (nearest && nearestDist <= 60) chosen = nearest;
  }

  if (!chosen) return { ok: false, reason: "no-footprint-found" };

  const areaSqFt = chosen.areaSqFt;
  if (!(areaSqFt >= 200 && areaSqFt <= 20000)) {
    return { ok: false, reason: "no-footprint-found" };
  }

  return { ok: true, areaSqFt: Math.round(areaSqFt) };
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

function unavailable(reason: string): SecondaryEstimate {
  return {
    available: false,
    reason,
    record: null,
    footprintPlanSqft: null,
    provenance: null,
  };
}

export async function getSecondaryRoofEstimate(
  lat: number,
  lng: number,
  countyFips?: string | null,
  opts?: { signal?: AbortSignal; fetchFn?: typeof fetch }
): Promise<SecondaryEstimate> {
  try {
    // Provider dispatch. Public tiers are the wired launch provider ($0/day).
    // A named commercial provider that has not been wired (no API key
    // authorized) reports Blue unavailable rather than using another provider.
    const provider = selectedRecordsProvider();
    if (provider !== "public-tiers") {
      return unavailable(`provider-not-wired:${provider}`);
    }

    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng)
    ) {
      return unavailable("invalid-coordinates");
    }

    // 1. Resolve county FIPS.
    let fips: string | null =
      typeof countyFips === "string" && countyFips.trim() ? countyFips.trim() : null;
    if (!fips) {
      fips = await resolveCountyFips(lat, lng, opts);
    }

    // 2. Tier A — county GIS.
    if (fips) {
      const tierA = await queryCountyGis(lat, lng, fips, opts);
      if (tierA.ok) {
        const { living, stories, garage, yearBuilt, parcelId } = tierA.parsed;
        const livingValid = living !== null && living > 0;
        const storiesValid = stories !== null && stories >= 1;
        if (livingValid && storiesValid) {
          const buildingSizeSqft = living as number;
          const storiesOut = stories as number;
          return {
            available: true,
            reason: null,
            record: {
              buildingSizeSqft,
              stories: storiesOut,
              hasGarage: garage,
            },
            footprintPlanSqft: null,
            provenance: {
              tier: "county-gis",
              source: tierA.entry.source,
              countyFips: fips,
              parcelId,
              buildingSizeSqft,
              stories: storiesOut,
              hasGarage: garage,
              yearBuilt,
              footprintSqft: null,
              fetchedAt: new Date().toISOString(),
            },
          };
        }
      }
    }

    // 3. Tier B — open building footprints.
    const tierB = await queryFootprints(lat, lng, opts);
    if (tierB.ok) {
      return {
        available: true,
        reason: null,
        record: null,
        footprintPlanSqft: tierB.areaSqFt,
        provenance: {
          tier: "footprint",
          source: "FEMA/ORNL USA Structures building footprint (open data)",
          countyFips: fips,
          parcelId: null,
          buildingSizeSqft: null,
          stories: null,
          hasGarage: null,
          yearBuilt: null,
          footprintSqft: tierB.areaSqFt,
          fetchedAt: new Date().toISOString(),
        },
      };
    }

    // 4. Both tiers failed.
    return unavailable(tierB.reason || "lookup-failed");
  } catch (err) {
    if (isAbortError(err)) throw err;
    return unavailable("lookup-failed");
  }
}

// ---------------------------------------------------------------------------
// Backwards-compatible helper (route fallback)
// ---------------------------------------------------------------------------

export async function lookupPropertyRecord(
  address: string
): Promise<RecordInput | null> {
  try {
    if (typeof address !== "string" || !address.trim()) return null;

    const url =
      `${CENSUS_ONELINE_BASE}` +
      `?address=${encodeURIComponent(address.trim())}` +
      "&benchmark=Public_AR_2020&vintage=Current&format=json";

    const res = await fetch(url, { signal: AbortSignal.timeout(CENSUS_TIMEOUT_MS) });
    if (!res.ok) return null;

    const data: unknown = await res.json();
    if (!data || typeof data !== "object") return null;

    const result = (data as { result?: unknown }).result;
    if (!result || typeof result !== "object") return null;

    const matches = (result as { addressMatches?: unknown }).addressMatches;
    if (!Array.isArray(matches) || matches.length === 0) return null;

    const first = matches[0];
    if (!first || typeof first !== "object") return null;

    const coordinates = (first as { coordinates?: unknown }).coordinates;
    if (!coordinates || typeof coordinates !== "object") return null;
    const c = coordinates as { x?: unknown; y?: unknown };
    if (typeof c.x !== "number" || typeof c.y !== "number") return null;
    const lng = c.x;
    const lat = c.y;

    const geographies = (first as { geographies?: unknown }).geographies;
    if (!geographies || typeof geographies !== "object") return null;

    const counties = (geographies as { Counties?: unknown }).Counties;
    if (!Array.isArray(counties) || counties.length === 0) return null;

    const county0 = counties[0];
    if (!county0 || typeof county0 !== "object") return null;

    const geoid = (county0 as { GEOID?: unknown }).GEOID;
    const fips = typeof geoid === "string" && /^\d{5}$/.test(geoid) ? geoid : null;

    const estimate = await getSecondaryRoofEstimate(lat, lng, fips);
    return estimate.record;
  } catch {
    return null;
  }
}
