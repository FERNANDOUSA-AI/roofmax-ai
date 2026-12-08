import { NextRequest, NextResponse } from "next/server";
import { processRoofAnalysis } from "../../../roof-analysis-service";

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const body = await request.json() as { latitude?: number; longitude?: number; address?: string; placeId?: string };
  const latitude = Number(body.latitude), longitude = Number(body.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return NextResponse.json({ error: "A valid map location is required." }, { status: 400 });
  try {
    let address = String(body.address || "").trim(), placeId = String(body.placeId || "").trim() || null;
    if (!address) {
      const key = process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_ROOF_API_KEY || process.env.GOOGLE_PLACES_API_KEY;
      if (!key) return NextResponse.json({ error: "Google address lookup is not configured." }, { status: 503 });
      const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
      url.searchParams.set("latlng", `${latitude},${longitude}`); url.searchParams.set("key", key);
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      const data = await response.json() as any;
      const result = (data.results || []).find((item: any) => item.types?.includes("street_address")) || data.results?.[0];
      if (!response.ok || data.status !== "OK" || !result?.formatted_address) return NextResponse.json({ error: "Google Maps could not find a street address for this roof. Try tapping the center of the house." }, { status: 422 });
      address = result.formatted_address; placeId = result.place_id || null;
    }
    const solarKey = process.env.GOOGLE_ROOF_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    let roofBounds = null, canonicalProperty = null, segmentBounds = null, segmentStats = null;
    if (solarKey) try {
      const analysis = await processRoofAnalysis({ placeId, formattedAddress: address, latitude, longitude }, solarKey);
      canonicalProperty = analysis.canonicalProperty; roofBounds = analysis.canonicalProperty.buildingBoundingBox || null;
      // The per-segment bounding boxes ride along so the client can draw the
      // overlay as the union of the roof's own segments (its real layout)
      // instead of the single whole-building rectangle. The full segment
      // stats ride along too (boundingBox, center, azimuthDegrees,
      // pitchDegrees, areaMeters2, groundAreaMeters2, areaSqFt — the field
      // names of the saved measurement fixtures) so the client can attempt
      // the oriented reconstruction for rotated houses.
      const stats = (analysis.roof as { segmentStats?: Array<Record<string, unknown> & { boundingBox?: { sw: unknown; ne: unknown } | null }> } | undefined)?.segmentStats;
      if (Array.isArray(stats)) {
        segmentBounds = stats.map(segment => segment?.boundingBox || null).filter(Boolean);
        segmentStats = stats.map(segment => ({
          boundingBox: segment?.boundingBox || null,
          center: segment?.center || null,
          azimuthDegrees: segment?.azimuthDegrees ?? null,
          pitchDegrees: segment?.pitchDegrees ?? null,
          areaMeters2: segment?.areaMeters2 ?? null,
          groundAreaMeters2: segment?.groundAreaMeters2 ?? null,
          areaSqFt: segment?.areaSqFt ?? null,
        }));
      }
    } catch { roofBounds = null; }
    return NextResponse.json({ address, placeId, location: { lat: latitude, lng: longitude }, roofBounds, segmentBounds, segmentStats, canonicalProperty });
  } catch { return NextResponse.json({ error: "The selected roof address could not be resolved. Try tapping closer to the center of the house." }, { status: 502 }); }
}
