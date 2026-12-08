import { NextRequest, NextResponse } from "next/server";
export async function GET(request: NextRequest) {
  const key = process.env.GOOGLE_ROOF_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  const lat = Number(request.nextUrl.searchParams.get("lat"));
  const lng = Number(request.nextUrl.searchParams.get("lng"));
  const address = String(request.nextUrl.searchParams.get("address") || "").trim();
  const zoom = Math.min(21, Math.max(18, Number(request.nextUrl.searchParams.get("zoom")) || 20));
  const plain = request.nextUrl.searchParams.get("plain") === "true";
  const hasCoordinates = Number.isFinite(lat) && Number.isFinite(lng);
  if (!key || (!hasCoordinates && !address)) return new NextResponse(null, { status: 400 });
  const location = hasCoordinates ? `${lat},${lng}` : address;
  const url = new URL("https://maps.googleapis.com/maps/api/staticmap");
  Object.entries({ center: location, zoom: String(zoom), size: "640x520", scale: "2", maptype: "satellite", ...(!plain ? { markers: `color:0xf7e047|${location}` } : {}), key }).forEach(([k,v]) => url.searchParams.set(k,v));
  const response = await fetch(url);
  if (!response.ok) return new NextResponse(null, { status: response.status });
  return new NextResponse(response.body, { headers: { "content-type": response.headers.get("content-type") || "image/png", "cache-control": "public, max-age=86400" } });
}
