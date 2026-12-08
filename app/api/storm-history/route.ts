import { NextRequest, NextResponse } from "next/server";

type GeoJsonFeature = { geometry?: { coordinates?: number[] }; properties?: Record<string, unknown> };
type Category = "hail" | "wind" | "tornado" | "other";
const DISCLAIMER = "Public storm reports describe nearby conditions and do not confirm damage at this property. A field inspection is required.";

function parseCsv(text: string) {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index], next = text[index + 1];
    if (char === '"' && quoted && next === '"') { field += '"'; index += 1; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (char === "," && !quoted) { row.push(field); field = ""; continue; }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field); field = ""; if (row.some(value => value.length)) rows.push(row); row = []; continue;
    }
    field += char;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const headers = (rows.shift() || []).map(value => value.trim().toUpperCase());
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] || ""])));
}

function valueOf(properties: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = properties[key] ?? properties[key.toUpperCase()] ?? properties[key.toLowerCase()];
    if (value !== null && value !== undefined && String(value).trim()) return String(value).trim();
  }
  return "";
}

function milesBetween(latA: number, lngA: number, latB: number, lngB: number) {
  const rad = (value: number) => value * Math.PI / 180;
  const lat = rad(latB - latA), lng = rad(lngB - lngA);
  const chord = Math.sin(lat / 2) ** 2 + Math.cos(rad(latA)) * Math.cos(rad(latB)) * Math.sin(lng / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(chord), Math.sqrt(1 - chord));
}

function categoryOf(type: string): Category {
  const lower = type.toLowerCase();
  if (lower.includes("hail")) return "hail";
  if (lower.includes("tornado") || lower.includes("funnel")) return "tornado";
  if (lower.includes("wind") || lower.includes("tstm")) return "wind";
  return "other";
}

function displayType(type: string) {
  const upper = type.toUpperCase();
  if (upper.includes("TSTM WND DMG")) return "Thunderstorm Wind Damage";
  if (upper.includes("TSTM WND GST")) return "Thunderstorm Wind Gust";
  if (upper.includes("HAIL")) return "Hail";
  if (upper.includes("TORNADO")) return "Tornado";
  if (upper.includes("FUNNEL")) return "Funnel Cloud";
  return type.replaceAll("_", " ").replace(/\b\w/g, char => char.toUpperCase());
}

function occurredAt(properties: Record<string, unknown>) {
  const raw = valueOf(properties, "valid", "valid_utc", "timestamp", "datetime", "date");
  const normalized = /^\d{12}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T${raw.slice(8, 10)}:${raw.slice(10, 12)}:00Z` : raw;
  const date = new Date(normalized);
  return raw && !Number.isNaN(date.valueOf()) ? date.toISOString() : "";
}

function parseFeature(feature: GeoJsonFeature, propertyLat: number, propertyLng: number, radius: number) {
  const coordinates = feature.geometry?.coordinates;
  const properties = feature.properties || {};
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const longitude = Number(coordinates[0]), latitude = Number(coordinates[1]);
  const rawType = valueOf(properties, "typetext", "type", "event", "event_type");
  const category = categoryOf(rawType);
  const date = occurredAt(properties);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !date || category === "other") return null;
  const distanceMiles = milesBetween(propertyLat, propertyLng, latitude, longitude);
  if (distanceMiles > radius) return null;
  const magnitudeValue = valueOf(properties, "magnitude", "mag");
  const units = valueOf(properties, "unit", "units");
  return {
    id: `${date}|${rawType}|${latitude.toFixed(4)}|${longitude.toFixed(4)}`,
    occurredAt: date,
    type: displayType(rawType), category,
    magnitude: magnitudeValue && magnitudeValue !== "0" ? `${magnitudeValue}${units ? ` ${units}` : ""}` : null,
    distanceMiles: Math.round(distanceMiles * 10) / 10,
    location: valueOf(properties, "city", "location", "loc") || "Reported location unavailable",
    county: valueOf(properties, "county"), state: valueOf(properties, "state"),
    source: valueOf(properties, "source") || "NWS storm report",
    remarks: valueOf(properties, "remark", "remarks", "narrative"),
  };
}

export async function GET(request: NextRequest) {
  const latitude = Number(request.nextUrl.searchParams.get("lat"));
  const longitude = Number(request.nextUrl.searchParams.get("lng"));
  const radius = Math.min(50, Math.max(5, Number(request.nextUrl.searchParams.get("radius")) || 25));
  const days = Math.min(730, Math.max(30, Number(request.nextUrl.searchParams.get("days")) || 365));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return NextResponse.json({ error: "A valid property location is required." }, { status: 400 });

  const end = new Date(), start = new Date(end.valueOf() - days * 86400000);
  const latDelta = radius / 69, lngDelta = radius / Math.max(10, 69 * Math.cos(latitude * Math.PI / 180));
  const url = new URL("https://mesonet.agron.iastate.edu/cgi-bin/request/gis/lsr.py");
  Object.entries({ sts: start.toISOString(), ets: end.toISOString(), west: longitude - lngDelta, east: longitude + lngDelta, south: latitude - latDelta, north: latitude + latDelta, fmt: "csv" }).forEach(([key, value]) => url.searchParams.set(key, String(value)));

  try {
    const response = await fetch(url, { headers: { accept: "text/csv, application/octet-stream", "user-agent": "RoofMax-AI/1.0" }, signal: AbortSignal.timeout(15000), next: { revalidate: 1800 } });
    if (!response.ok) throw new Error("Public source unavailable");
    const rows = parseCsv(await response.text());
    const seen = new Set<string>();
    const events = rows.map(properties => parseFeature({ geometry: { coordinates: [Number(valueOf(properties, "lon")), Number(valueOf(properties, "lat"))] }, properties }, latitude, longitude, radius)).filter((event): event is NonNullable<typeof event> => Boolean(event)).filter(event => seen.has(event.id) ? false : (seen.add(event.id), true)).sort((a, b) => new Date(b.occurredAt).valueOf() - new Date(a.occurredAt).valueOf());
    return NextResponse.json({ events, summary: { totalReports: events.length, hailReports: events.filter(event => event.category === "hail").length, windReports: events.filter(event => event.category === "wind").length, tornadoReports: events.filter(event => event.category === "tornado").length, closestMiles: events.length ? Math.min(...events.map(event => event.distanceMiles)) : null }, meta: { radiusMiles: radius, days, sourceName: "National Weather Service Local Storm Reports via Iowa State Mesonet", sourceUrl: "https://mesonet.agron.iastate.edu/request/gis/lsrs.phtml", officialArchiveUrl: "https://www.ncei.noaa.gov/stormevents/" }, disclaimer: DISCLAIMER }, { headers: { "cache-control": "public, max-age=300, s-maxage=1800" } });
  } catch {
    return NextResponse.json({ error: "Public storm records are temporarily unavailable. The roof analysis and estimate remain saved.", disclaimer: DISCLAIMER }, { status: 502 });
  }
}
