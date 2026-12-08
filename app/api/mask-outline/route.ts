import { NextRequest, NextResponse } from "next/server";
import { fetchMaskOutline } from "../../roof-mask-outline";

export async function POST(req: NextRequest): Promise<NextResponse> {
  const key = process.env.GOOGLE_ROOF_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!key) {
    return NextResponse.json({ ok: false, reason: "NOT_CONFIGURED" }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, reason: "BAD_REQUEST" }, { status: 400 });
  }

  const buildingInsights =
    body && typeof body === "object" && "buildingInsights" in body
      ? (body as { buildingInsights?: unknown }).buildingInsights
      : undefined;

  if (!buildingInsights || typeof buildingInsights !== "object") {
    return NextResponse.json({ ok: false, reason: "NO_CENTER" }, { status: 400 });
  }

  try {
    const result = await fetchMaskOutline(buildingInsights, key);
    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json({ ok: false, reason: "EXCEPTION" }, { status: 200 });
  }
}
