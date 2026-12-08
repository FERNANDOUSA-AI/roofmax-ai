import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { ensureEstimateCrmSchema, getDb } from "../../../db";
import { estimates, pricingSettings, properties } from "../../../db/schema";
import { addActivity, materialFromRoofingSystem } from "../crm-utils";
import { buildPropertySpecs, specScopeLines } from "../../property-shared";

const scope = ["Tear-off and responsible disposal of existing roofing", "Roof deck inspection before installation", "Synthetic underlayment", "Ice and water protection where required by code", "New drip edge and starter shingles", "GAF architectural lifetime shingles", "Matching ridge cap shingles", "Flashing and pipe boots as applicable", "Balanced ventilation as applicable", "Magnetic cleanup and final jobsite inspection", "GAF manufacturer warranty and Roofmax USA workmanship warranty"];

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureEstimateCrmSchema();
  const customerId = request.nextUrl.searchParams.get("customerId"), propertyId = request.nextUrl.searchParams.get("propertyId");
  const filter = customerId ? and(eq(estimates.createdBy, user), eq(estimates.customerId, customerId)) : propertyId ? and(eq(estimates.createdBy, user), eq(estimates.propertyId, propertyId)) : eq(estimates.createdBy, user);
  const rows = await getDb().select().from(estimates).where(filter).orderBy(desc(estimates.createdAt)).limit(100);
  const specsByProperty = new Map<string, ReturnType<typeof buildPropertySpecs>>();
  const distinctPropertyIds = Array.from(new Set(rows.map(row => row.propertyId).filter((id): id is string => Boolean(id))));
  for (const pid of distinctPropertyIds) {
    const [propertyRow] = await getDb().select().from(properties).where(and(eq(properties.id, pid), eq(properties.createdBy, user))).limit(1);
    if (propertyRow) specsByProperty.set(pid, buildPropertySpecs(propertyRow));
  }
  return NextResponse.json(rows.map(row => ({ ...row, measurement: JSON.parse(row.measurementJson || "{}"), scope: JSON.parse(row.scopeJson || "[]"), propertySpecs: row.propertyId ? (specsByProperty.get(row.propertyId) ?? null) : null })));
}

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureEstimateCrmSchema();
  const body = await request.json() as any;
  const [savedPricing] = await getDb().select().from(pricingSettings).where(eq(pricingSettings.id, 1));
  const p = savedPricing || { wastePercent: 18, materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };
  const measuredSquares = Number(body.measurement.areaSqFt) / 100;
  const wastePercent = Number(body.measurement.wastePercent ?? body.measurement.wastePercentage ?? p.wastePercent);
  const orderSquares = measuredSquares * (1 + wastePercent / 100);
  const base = orderSquares * (Number(p.materialPerSquare) + Number(p.laborPerSquare) + Number(p.tearOffPerSquare));
  const pitchRatio = String(body.measurement.averagePitchRatio || body.measurement.pitchRatio || "0/12");
  const steep = Number(pitchRatio.split("/")[0] || 0) >= 7 ? orderSquares * Number(p.steepPitchPerSquare) : 0;
  const complexity = Number(body.measurement.segments) >= 8 ? base * Number(p.complexRoofPercent) / 100 : 0;
  const directCost = base + steep + complexity + Number(p.accessoriesAllowance);
  const withOverhead = directCost * (1 + Number(p.overheadMarkupPercent) / 100);
  const recommended = Math.ceil((withOverhead / (1 - Number(p.targetMarginPercent) / 100)) / 50) * 50;
  const finalPrice = Number(body.finalSellingPrice || recommended);
  if (!body.customerName?.trim() || !body.propertyAddress || !Number.isFinite(finalPrice) || finalPrice <= 0) return NextResponse.json({ error: "Customer name and valid selling price are required." }, { status: 400 });
  const now = new Date().toISOString();
  const db = getDb();
  let propertySpecs: ReturnType<typeof buildPropertySpecs> | null = null;
  let fullScope = scope;
  if (body.propertyId) {
    const [specProperty] = await db.select().from(properties).where(and(eq(properties.id, body.propertyId), eq(properties.createdBy, user))).limit(1);
    if (specProperty) { propertySpecs = buildPropertySpecs(specProperty); fullScope = [...scope, ...specScopeLines(propertySpecs)]; }
  }
  const existing = body.id ? (await db.select().from(estimates).where(and(eq(estimates.id, body.id), eq(estimates.createdBy, user))))[0] : null;
  if (existing && existing.status === "SENT") return NextResponse.json({ error: "Sent estimates are frozen and cannot be changed." }, { status: 409 });
  const common = { propertyId: body.propertyId || null, customerId: body.customerId || null, propertyAddress: body.propertyAddress, customerName: body.customerName.trim(), attentionName: body.attentionName || null, customerEmail: body.customerEmail || null, customerPhone: body.customerPhone || null, roofingSystem: "GAF Architectural Roof Replacement", scopeJson: JSON.stringify(fullScope), measurementJson: JSON.stringify(body.measurement), pricingSnapshotJson: JSON.stringify(p), recommendedPrice: recommended, finalSellingPrice: finalPrice, notes: body.notes || null, updatedAt: now };
  const record = existing ? { ...existing, ...common } : { id: crypto.randomUUID(), ...common, status: "DRAFT", createdBy: user, createdAt: now };
  if (existing) await db.update(estimates).set(common).where(eq(estimates.id, existing.id)); else await db.insert(estimates).values(record);
  if (body.propertyId) {
    const material = materialFromRoofingSystem(common.roofingSystem);
    let roofTypeFill: string | null = null;
    if (material) {
      const [current] = await db.select({ roofType: properties.roofType }).from(properties).where(and(eq(properties.id, body.propertyId), eq(properties.createdBy, user))).limit(1);
      const currentRoofType = current?.roofType;
      if (!currentRoofType || currentRoofType === "" || currentRoofType === "Unknown") roofTypeFill = material;
    }
    await db.update(properties).set({ estimateAmount: finalPrice, updatedAt: now }).where(and(eq(properties.id, body.propertyId), eq(properties.createdBy, user)));
    if (roofTypeFill) await db.update(properties).set({ roofType: roofTypeFill }).where(and(eq(properties.id, body.propertyId), eq(properties.createdBy, user), or(isNull(properties.roofType), eq(properties.roofType, ""), eq(properties.roofType, "Unknown"))));
  }
  await addActivity({ user, propertyId: body.propertyId, customerId: body.customerId, estimateId: record.id, type: existing ? "ESTIMATE_UPDATED" : "ESTIMATE_CREATED", description: existing ? "Personalized estimate updated" : "Personalized estimate created" });
  let responseSpecs = propertySpecs;
  if (body.propertyId) {
    const [freshProperty] = await db.select().from(properties).where(and(eq(properties.id, body.propertyId), eq(properties.createdBy, user))).limit(1);
    responseSpecs = freshProperty ? buildPropertySpecs(freshProperty) : null;
  }
  return NextResponse.json({ ...record, scope: fullScope, propertySpecs: responseSpecs });
}

export async function PATCH(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureEstimateCrmSchema();
  const { id, status, deliveryAction } = await request.json() as { id: string; status?: string; deliveryAction?: string };
  const db = getDb(), [estimate] = await db.select().from(estimates).where(and(eq(estimates.id, id), eq(estimates.createdBy, user)));
  if (!estimate) return NextResponse.json({ error: "Estimate not found." }, { status: 404 });
  if (estimate.status === "SENT") return NextResponse.json({ error: "Sent estimates are frozen and cannot be changed." }, { status: 409 });
  if (deliveryAction) {
    const allowed = ["EMAIL_SENT", "EMAIL_CLEAR", "TEXT_SENT", "TEXT_CLEAR", "DOOR_NEEDED", "DOOR_COMPLETED", "DOOR_CLEAR"];
    if (!allowed.includes(deliveryAction)) return NextResponse.json({ error: "Invalid delivery action." }, { status: 400 });
    const now = new Date().toISOString(), updates: any = { updatedAt: now };
    let emailSentAt = estimate.emailSentAt, textSentAt = estimate.textSentAt, doorDropStatus = estimate.doorDropStatus || "NOT_NEEDED", description = "Estimate delivery updated";
    if (deliveryAction === "EMAIL_SENT") { emailSentAt = now; description = "Estimate marked delivered by email"; }
    if (deliveryAction === "EMAIL_CLEAR") { emailSentAt = null; description = "Email delivery mark cleared"; }
    if (deliveryAction === "TEXT_SENT") { textSentAt = now; description = "Estimate marked delivered by text/MMS"; }
    if (deliveryAction === "TEXT_CLEAR") { textSentAt = null; description = "Text/MMS delivery mark cleared"; }
    if (deliveryAction === "DOOR_NEEDED") { doorDropStatus = "NEEDED"; updates.doorDropUpdatedAt = now; description = "Estimate added to door drop-off"; }
    if (deliveryAction === "DOOR_COMPLETED") { doorDropStatus = "COMPLETED"; updates.doorDropUpdatedAt = now; description = "Estimate door drop-off completed"; }
    if (deliveryAction === "DOOR_CLEAR") { doorDropStatus = "NOT_NEEDED"; updates.doorDropUpdatedAt = now; description = "Door drop-off classification cleared"; }
    updates.emailSentAt = emailSentAt; updates.textSentAt = textSentAt; updates.doorDropStatus = doorDropStatus;
    const delivered = Boolean(emailSentAt || textSentAt || doorDropStatus === "COMPLETED");
    updates.status = delivered ? "SENT" : estimate.status === "SENT" ? "APPROVED" : estimate.status;
    await db.update(estimates).set(updates).where(eq(estimates.id, id));
    await addActivity({ user, propertyId: estimate.propertyId, customerId: estimate.customerId, estimateId: estimate.id, type: "ESTIMATE_DELIVERY_UPDATED", description });
    return NextResponse.json({ ok: true, ...updates });
  }
  if (!status || !["DRAFT", "PREVIEWED", "APPROVED", "SENT", "SUPERSEDED"].includes(status)) return NextResponse.json({ error: "Invalid status." }, { status: 400 });
  await db.update(estimates).set({ status, updatedAt: new Date().toISOString() }).where(eq(estimates.id, id));
  await addActivity({ user, propertyId: estimate.propertyId, customerId: estimate.customerId, estimateId: estimate.id, type: status === "SENT" ? "ESTIMATE_SENT" : status === "APPROVED" ? "ESTIMATE_APPROVED" : "ESTIMATE_UPDATED", description: status === "SENT" ? "Estimate marked as sent" : `Estimate status changed to ${status.toLowerCase()}` });
  return NextResponse.json({ ok: true });
}