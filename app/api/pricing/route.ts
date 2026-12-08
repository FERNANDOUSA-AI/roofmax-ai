import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { pricingSettings } from "../../../db/schema";

const defaults = { id: 1, wastePercent: 18, materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };

export async function GET() {
  const db = getDb();
  const [current] = await db.select().from(pricingSettings).where(eq(pricingSettings.id, 1));
  return NextResponse.json(current || defaults);
}

export async function PUT(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const body = await request.json() as Record<string, number>;
  const values = { ...defaults, ...body, id: 1, updatedAt: new Date().toISOString() };
  const db = getDb();
  await db.insert(pricingSettings).values(values).onConflictDoUpdate({ target: pricingSettings.id, set: values });
  return NextResponse.json(values);
}
