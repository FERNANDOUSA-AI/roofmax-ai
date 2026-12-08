import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const key = process.env.GOOGLE_STREET_VIEW_API_KEY;
  const lat = Number(request.nextUrl.searchParams.get("lat"));
  const lng = Number(request.nextUrl.searchParams.get("lng"));
  const address = String(request.nextUrl.searchParams.get("address") || "").trim();

  if (!key || (!address && (!Number.isFinite(lat) || !Number.isFinite(lng)))) {
    return NextResponse.json({ error: "Street View is not configured for this property." }, { status: 400 });
  }

  const location = address || `${lat},${lng}`;
  const metadataUrl = new URL("https://maps.googleapis.com/maps/api/streetview/metadata");
  metadataUrl.searchParams.set("location", location);
  metadataUrl.searchParams.set("key", key);

  try {
    const metadataResponse = await fetch(metadataUrl, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!metadataResponse.ok) return new NextResponse(null, { status: metadataResponse.status });
    const metadata = await metadataResponse.json() as { status?: string };
    if (metadata.status !== "OK") return new NextResponse(null, { status: 404 });

    const imageUrl = new URL("https://maps.googleapis.com/maps/api/streetview");
    Object.entries({ size: "640x360", location, fov: "82", pitch: "0", return_error_code: "true", key }).forEach(([name, value]) => imageUrl.searchParams.set(name, value));
    const imageResponse = await fetch(imageUrl, { cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (!imageResponse.ok) return new NextResponse(null, { status: imageResponse.status });
    return new NextResponse(imageResponse.body, {
      headers: {
        "content-type": imageResponse.headers.get("content-type") || "image/jpeg",
        "cache-control": "private, no-store, max-age=0",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
