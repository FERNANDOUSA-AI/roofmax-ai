import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const key = process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    if (!key) return NextResponse.json({ suggestions: [], error: "Address suggestions are temporarily unavailable." }, { status: 503 });
    const { input, sessionToken } = await request.json() as { input?: string; sessionToken?: string };
    const value = input?.trim();
    if (!value || value.length < 3 || value.length > 160) return NextResponse.json({ suggestions: [] });
    const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text",
      },
      body: JSON.stringify({ input: value, sessionToken, includedRegionCodes: ["us"], locationBias: { rectangle: { low: { latitude: 30.35, longitude: -85.61 }, high: { latitude: 35, longitude: -80.84 } } } }),
    });
    if (!response.ok) return NextResponse.json({ suggestions: [], error: "Google address suggestions are temporarily unavailable." }, { status: 502 });
    const data = await response.json() as any;
    const suggestions = (data.suggestions || []).flatMap((item: any) => item.placePrediction ? [{
      placeId: item.placePrediction.placeId,
      text: item.placePrediction.text?.text,
      main: item.placePrediction.structuredFormat?.mainText?.text,
      secondary: item.placePrediction.structuredFormat?.secondaryText?.text,
    }] : []).filter((item: any) => item.text);
    return NextResponse.json({ suggestions });
  } catch { return NextResponse.json({ suggestions: [], error: "Address suggestions are temporarily unavailable." }, { status: 502 }); }
}
