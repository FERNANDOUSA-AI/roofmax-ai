import { NextRequest, NextResponse } from "next/server";
export async function POST(request: NextRequest) {
  try {
    const key = process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    if (!key) return NextResponse.json({ error: "Address details are temporarily unavailable." }, { status: 503 });
    const { placeId, sessionToken } = await request.json() as { placeId?: string; sessionToken?: string };
    if (!placeId || !/^(?:places\/)?[A-Za-z0-9_-]+$/.test(placeId)) return NextResponse.json({ error: "Invalid property selection." }, { status: 400 });
    const resourceName = placeId.startsWith("places/") ? placeId : `places/${placeId}`;
    const response = await fetch(`https://places.googleapis.com/v1/${resourceName}`, { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,formattedAddress,location", ...(sessionToken ? { "X-Goog-Session-Token": sessionToken } : {}) } });
    const data = await response.json() as any;
    if (!response.ok) return NextResponse.json({ error: "Google could not load that address." }, { status: 502 });
    return NextResponse.json({ placeId: data.id || resourceName.replace("places/", ""), address: data.formattedAddress, location: data.location });
  } catch { return NextResponse.json({ error: "Address details are temporarily unavailable." }, { status: 502 }); }
}
