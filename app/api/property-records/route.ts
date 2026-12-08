import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { ensureCanvassSchema, getDb } from "../../../db";
import { properties } from "../../../db/schema";
import { getSecondaryRoofEstimate, lookupPropertyRecord, type SecondaryEstimate } from "../../property-records";

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  await ensureCanvassSchema();
  const db = getDb();

  let body: { propertyId?: string; lat?: number; lng?: number; countyFips?: string | null };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const propertyId = body.propertyId;
  const [property] = await db
    .select()
    .from(properties)
    .where(and(eq(properties.id, propertyId || ""), eq(properties.createdBy, user)));

  if (!property) {
    return NextResponse.json(
      { error: "Save the property before looking up its public record." },
      { status: 404 },
    );
  }

  const bodyLat = typeof body.lat === "number" && Number.isFinite(body.lat) ? body.lat : null;
  const bodyLng = typeof body.lng === "number" && Number.isFinite(body.lng) ? body.lng : null;
  const propertyLat =
    typeof property.latitude === "number" && Number.isFinite(property.latitude)
      ? property.latitude
      : null;
  const propertyLng =
    typeof property.longitude === "number" && Number.isFinite(property.longitude)
      ? property.longitude
      : null;

  const lat = bodyLat !== null && bodyLng !== null ? bodyLat : propertyLat;
  const lng = bodyLat !== null && bodyLng !== null ? bodyLng : propertyLng;

  try {
    let result: SecondaryEstimate;

    if (lat !== null && lng !== null) {
      result = await getSecondaryRoofEstimate(lat, lng, body.countyFips ?? null, { signal: request.signal });
    } else {
      const record = await lookupPropertyRecord(property.propertyAddress);
      result = record
        ? {
            available: true,
            reason: null,
            record,
            footprintPlanSqft: null,
            provenance: null,
          }
        : {
            available: false,
            reason: "no-coordinates",
            record: null,
            footprintPlanSqft: null,
            provenance: null,
          };
    }

    if (result.available) {
      const now = new Date().toISOString();

      const garageValue = result.record?.hasGarage ?? result.provenance?.hasGarage ?? null;
      const recordsHasGarage = garageValue === true ? 1 : garageValue === false ? 0 : null;

      await db
        .update(properties)
        .set({
          recordsBuildingSizeSqft:
            result.record?.buildingSizeSqft ?? result.provenance?.buildingSizeSqft ?? null,
          recordsStories: result.record?.stories ?? result.provenance?.stories ?? null,
          recordsHasGarage,
          recordsTier: result.provenance?.tier ?? null,
          recordsFootprintSqft: result.provenance?.footprintSqft ?? null,
          recordsSource:
            result.provenance?.source ?? (result.record ? "Public property record" : null),
          recordsPulledAt: now,
          updatedAt: now,
        })
        .where(eq(properties.id, property.id));
    }

    return NextResponse.json({
      ok: true,
      available: result.available,
      reason: result.reason,
      record: result.record,
      footprintPlanSqft: result.footprintPlanSqft,
      provenance: result.provenance,
      source: result.provenance?.source ?? null,
    });
  } catch {
    return NextResponse.json({
      status: "unavailable",
      reason: "Public-record lookup failed.",
    });
  }
}