import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { and, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import { ensureCanvassSchema, ensureCrmSchema, ensureEstimateCrmSchema, getDb } from "../../../db";
import { activities, customers, estimates, properties, propertyTrash, tasks } from "../../../db/schema";
import { addActivity, damageReportsEqual, DAMAGE_TYPES, hasQuickDamageEvidence, isEmptyDamageReport, mergeQuickDamage, normalizeDamageReport, normalizeDamageTypes, parseStoredDamageReport, validateQuickDamage, type QuickDamage, CHIMNEY_CRICKETS, CHIMNEY_FLASHING_SCOPES, CHIMNEY_MATERIALS, classifyRoofShape, DECKING_CONDITIONS, DECKING_TYPES, DRIP_EDGE_COLORS, EXPOSED_DECKING_MATERIALS, GUTTER_CONDITIONS, GUTTER_GUARDS, GUTTER_SIZES, LEAD_STATUSES, LEAK_SEVERITIES, LEAK_STATUSES, loadPropertyDetail, normalizeAccessFlags, normalizeAddress, normalizeLeakLocations, normalizeVentilation, opportunityForCanvassService, OWNERSHIP_TYPES, parseUsAddress, ROOF_SHAPES, ROOFING_OPPORTUNITIES, ROOF_TYPE_VALUES, SALES_TYPES, SKYLIGHT_ACTIONS, STORIES_OPTIONS, TEAR_OFF_LAYERS, VALLEY_TYPES } from "../crm-utils";

const userId = (request: NextRequest) => request.headers.get("oai-authenticated-user-id");
const CANVASS_SERVICES = ["re-roof", "repair", "clean", "no-need"] as const;

export async function GET(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureCrmSchema();
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Property id is required." }, { status: 400 });
  const detail = await loadPropertyDetail(id);
  if (!detail || detail.property.createdBy !== user) return NextResponse.json({ error: "Property not found." }, { status: 404 });
  return NextResponse.json(detail);
}

export async function POST(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
  await ensureCrmSchema();
  await ensureCanvassSchema();
  const body = await request.json() as any;
  if (body?.action === "canvassMark") {
    if (!(CANVASS_SERVICES as readonly string[]).includes(body.canvassService)) return NextResponse.json({ error: "A valid canvass service is required." }, { status: 400 });
    const db = getDb(), now = new Date().toISOString();
    const address = typeof body.address === "string" ? body.address.trim() : "";
    const hasAddress = address.length > 0;
    const latitude = typeof body.latitude === "number" && Number.isFinite(body.latitude) ? body.latitude : null;
    const longitude = typeof body.longitude === "number" && Number.isFinite(body.longitude) ? body.longitude : null;
    if (!hasAddress && (latitude === null || longitude === null)) return NextResponse.json({ error: "An address or map coordinates are required." }, { status: 400 });
    const normalized = hasAddress ? normalizeAddress(address) : "";
    const coordKey = latitude !== null && longitude !== null ? `coords:${latitude.toFixed(5)},${longitude.toFixed(5)}` : null;
    const placeId = String(body.googlePlaceId || "").trim() || null;
    const conditions = [];
    if (placeId) conditions.push(eq(properties.googlePlaceId, placeId));
    if (hasAddress) conditions.push(eq(properties.normalizedAddress, normalized));
    if (coordKey) conditions.push(eq(properties.normalizedAddress, coordKey));
    let existingMark: typeof properties.$inferSelect | undefined;
    if (conditions.length > 0) {
      const condition = conditions.length === 1 ? conditions[0] : or(...conditions);
      [existingMark] = await db.select().from(properties).where(and(eq(properties.createdBy, user), condition)).limit(1);
    }
    if (!existingMark && latitude !== null && longitude !== null) {
      const dLat = 0.0004, dLng = 0.0004;
      const nearby = await db.select().from(properties).where(and(eq(properties.createdBy, user), isNotNull(properties.latitude), isNotNull(properties.longitude)));
      let best: typeof properties.$inferSelect | undefined, bestDistance = Infinity;
      for (const candidate of nearby) {
        if (candidate.latitude === null || candidate.longitude === null) continue;
        if (Math.abs(candidate.latitude - latitude) > dLat || Math.abs(candidate.longitude - longitude) > dLng) continue;
        const latRad = latitude * Math.PI / 180;
        const dLatM = (candidate.latitude - latitude) * 111320;
        const dLngM = (candidate.longitude - longitude) * 111320 * Math.cos(latRad);
        const distance = Math.sqrt(dLatM ** 2 + dLngM ** 2);
        if (distance <= 25 && distance < bestDistance) { best = candidate; bestDistance = distance; }
      }
      existingMark = best;
    }
    const scoutedAt = typeof body.scoutedAt === "string" && body.scoutedAt ? body.scoutedAt : now;
    if (existingMark) {
      const updateValues: Record<string, unknown> = { canvassService: body.canvassService, scoutedAt: scoutedAt, updatedAt: now };
      const derivedOpportunity = existingMark.canvassService !== body.canvassService ? opportunityForCanvassService(body.canvassService) : null;
      if (derivedOpportunity) updateValues.roofingOpportunity = derivedOpportunity;
      if (existingMark.latitude === null && latitude !== null) updateValues.latitude = latitude;
      if (existingMark.longitude === null && longitude !== null) updateValues.longitude = longitude;
      if (!existingMark.googlePlaceId && placeId) updateValues.googlePlaceId = placeId;
      await db.update(properties).set(updateValues).where(eq(properties.id, existingMark.id));
      await addActivity({ user, propertyId: existingMark.id, customerId: existingMark.customerId, type: "CANVASS_SERVICE_SET", description: `Canvassing service set to ${body.canvassService}` });
      return NextResponse.json(await loadPropertyDetail(existingMark.id));
    }
    const id = crypto.randomUUID();
    const parsed = hasAddress ? parseUsAddress(address) : { city: null, state: null, zip: null };
    await db.insert(properties).values({ id, propertyAddress: hasAddress ? address : "", normalizedAddress: hasAddress ? normalized : (coordKey || ""), city: hasAddress ? parsed.city : null, state: hasAddress ? parsed.state : null, zip: hasAddress ? parsed.zip : null, latitude, longitude, googlePlaceId: placeId, canvassService: body.canvassService, roofingOpportunity: opportunityForCanvassService(body.canvassService) ?? "Unknown", scoutedAt: scoutedAt, createdBy: user, createdAt: now, updatedAt: now });
    await addActivity({ user, propertyId: id, customerId: null, type: "CANVASS_SERVICE_SET", description: `Canvassing service set to ${body.canvassService}` });
    return NextResponse.json(await loadPropertyDetail(id));
  }
  if (body?.action === "createCommercialFoundation") {
    if (!body.address) return NextResponse.json({ error: "A primary commercial address is required." }, { status: 400 });
    const db = getDb(), normalized = normalizeAddress(body.address), parsed = parseUsAddress(body.address), now = new Date().toISOString(), placeId = String(body.googlePlaceId || "").trim() || null;
    const condition = placeId ? or(eq(properties.normalizedAddress, normalized), eq(properties.googlePlaceId, placeId)) : eq(properties.normalizedAddress, normalized);
    let [property] = await db.select().from(properties).where(and(eq(properties.createdBy, user), condition));
    if (property) await db.update(properties).set({ propertyCategory: "Commercial", commercialScope: "Multiple Buildings — Main Address", latitude: Number(body.latitude), longitude: Number(body.longitude), scoutedAt: body.scoutedAt || property.scoutedAt, updatedAt: now }).where(eq(properties.id, property.id));
    else { const id = crypto.randomUUID(); await db.insert(properties).values({ id, propertyAddress: body.address, normalizedAddress: normalized, city: parsed.city, state: parsed.state, zip: parsed.zip, latitude: Number(body.latitude), longitude: Number(body.longitude), googlePlaceId: placeId, propertyCategory: "Commercial", commercialScope: "Multiple Buildings — Main Address", ownershipClassification: "Unknown", roofingOpportunity: "Unknown", financingSalesType: "Unknown", leadStatus: "New", scoutedAt: body.scoutedAt || now, createdBy: user, createdAt: now, updatedAt: now }); [property] = await db.select().from(properties).where(eq(properties.id, id)); }
    await addActivity({ user, propertyId: property.id, customerId: property.customerId, type: "COMMERCIAL_PROJECT_CREATED", description: "Commercial multi-building project created from Field Scouting" });
    return NextResponse.json(await loadPropertyDetail(property.id));
  }
  if (!body?.address || !body?.measurement) return NextResponse.json({ error: "A completed roof analysis is required." }, { status: 400 });
  const db = getDb(), normalized = normalizeAddress(body.address), parsed = parseUsAddress(body.address), placeId = String(body.googlePlaceId || "").trim() || null;
  if (body.canvassService !== undefined && !(CANVASS_SERVICES as readonly string[]).includes(body.canvassService)) return NextResponse.json({ error: "Invalid canvass service." }, { status: 400 });
  const condition = placeId ? or(eq(properties.normalizedAddress, normalized), eq(properties.googlePlaceId, placeId)) : eq(properties.normalizedAddress, normalized);
  const [existing] = await db.select().from(properties).where(and(eq(properties.createdBy, user), condition));
  const now = new Date().toISOString(), rawImageryDate = body.measurement.imageryDate, requestedScoutedAt = body.scoutedAt ? new Date(body.scoutedAt) : null;
  const imageryProcessedDate = typeof rawImageryDate === "string" ? rawImageryDate : rawImageryDate && typeof rawImageryDate === "object" ? [rawImageryDate.year, String(rawImageryDate.month || "").padStart(2, "0"), String(rawImageryDate.day || "").padStart(2, "0")].filter(Boolean).join("-") : null;
  const scoutedAt = requestedScoutedAt && Number.isFinite(requestedScoutedAt.valueOf()) ? requestedScoutedAt.toISOString() : null;
  const measuredRoofSqFt = Number(body.measurement.areaSqFt), measuredSquares = Number(body.measurement.measuredSquares ?? body.measurement.squares ?? measuredRoofSqFt / 100), wastePercentage = Number(body.wastePercentage ?? 18), materialSquares = Number(body.measurement.materialSquares ?? measuredSquares * (1 + wastePercentage / 100));
  if (!Number.isFinite(measuredRoofSqFt) || measuredRoofSqFt <= 0 || measuredRoofSqFt > 200000 || !Number.isFinite(measuredSquares) || measuredSquares <= 0 || measuredSquares > 2000 || !Number.isFinite(materialSquares) || materialSquares < measuredSquares || materialSquares > 3000) return NextResponse.json({ error: "The Google roof measurement was invalid and was not saved." }, { status: 422 });
  const confidenceReasons = [body.measurement.imageryQuality && body.measurement.imageryQuality !== "UNKNOWN" ? "Google imagery quality available" : "Google imagery quality unavailable", Number(body.measurement.averagePitchDegrees) > 0 ? "Google pitch available" : "Google pitch unavailable", "Google official roof area validated", "Roof outline verification pending"];
  const confidencePercent = Math.max(55, Math.min(92, 70 + (body.measurement.imageryQuality === "HIGH" ? 12 : body.measurement.imageryQuality === "MEDIUM" ? 7 : 2) + (Number(body.measurement.averagePitchDegrees) > 0 ? 8 : 0)));
  const roofBounds = body.mapRoofBounds;
  const validRoofBounds = roofBounds && [roofBounds.sw?.latitude, roofBounds.sw?.longitude, roofBounds.ne?.latitude, roofBounds.ne?.longitude].every(value => Number.isFinite(Number(value)));
  const derivedOpportunity = body.canvassService && body.canvassService !== existing?.canvassService ? opportunityForCanvassService(body.canvassService) : null;
  const values = { propertyAddress: body.address, normalizedAddress: normalized, city: parsed.city, state: parsed.state, zip: parsed.zip, latitude: Number.isFinite(Number(body.latitude)) ? Number(body.latitude) : null, longitude: Number.isFinite(Number(body.longitude)) ? Number(body.longitude) : null, googlePlaceId: placeId, ...(validRoofBounds ? { mapRoofBoundsJson: JSON.stringify(roofBounds) } : {}), ...(body.canvassService ? { canvassService: body.canvassService } : {}), ...(derivedOpportunity ? { roofingOpportunity: derivedOpportunity } : {}), measuredRoofSqFt, roofingSquares: Math.round(measuredSquares * 100) / 100, roofAreaMeters2: Number(body.measurement.areaMeters2 || measuredRoofSqFt / 10.7639104167), materialSquares: Math.round(materialSquares * 100) / 100, pitchDegrees: Number(body.measurement.averagePitchDegrees || 0) || null, pitchRatio: body.measurement.averagePitchRatio || null, roofType: existing?.roofType && existing.roofType !== "Unknown" ? existing.roofType : (body.measurement.roofType || "Unknown"), wastePercentage, measurementSource: "Google Solar API Building Insights", imageryQuality: body.measurement.imageryQuality || null, imageryProcessedDate, measurementDetailsJson: body.measurement.measurementDetails ? JSON.stringify(body.measurement.measurementDetails) : null, buildingInsightsJson: body.measurement.buildingInsights ? JSON.stringify(body.measurement.buildingInsights) : null, buildingInsightsKeysJson: body.measurement.returnedKeys ? JSON.stringify(body.measurement.returnedKeys) : null, measurementStatus: "COMPLETE", geometryStatus: "NOT_REQUESTED", measurementConfidencePercent: confidencePercent, measurementConfidenceLabel: confidencePercent >= 85 ? "HIGH" : confidencePercent >= 70 ? "MEDIUM" : "LOW", measurementConfidenceReasons: JSON.stringify(confidenceReasons), dateAnalyzed: now, ...(scoutedAt ? { scoutedAt } : {}), deletedAt: null, updatedAt: now };
  let id: string;
  if (existing) { id = existing.id; await db.delete(propertyTrash).where(and(eq(propertyTrash.propertyId, id), eq(propertyTrash.createdBy, user))); await db.update(properties).set(values).where(eq(properties.id, id)); }
  else { id = crypto.randomUUID(); await db.insert(properties).values({ id, ...values, ownershipClassification: "Unknown", roofingOpportunity: derivedOpportunity ?? "Unknown", financingSalesType: "Unknown", leadStatus: "New", createdBy: user, createdAt: now }); }
  const classifiedShape = Array.isArray(body.measurement.segmentStats) ? classifyRoofShape(body.measurement.segmentStats) : null;
  if (classifiedShape) await db.update(properties).set({ roofShape: classifiedShape }).where(and(eq(properties.id, id), or(isNull(properties.roofShape), eq(properties.roofShape, "Unknown"))));
  await addActivity({ user, propertyId: id, customerId: existing?.customerId, type: scoutedAt ? "PROPERTY_SCOUTED" : "PROPERTY_ANALYZED", description: scoutedAt ? "Property scouted and analyzed" : existing ? "Property analysis refreshed" : "Property analyzed and saved" });
  return NextResponse.json(await loadPropertyDetail(id));
  } catch (error) {
    console.error("Property persistence failed", error instanceof Error ? error.message : "Unknown database error");
    return NextResponse.json({ error: "Property storage is temporarily unavailable. The roof measurement was not affected." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureEstimateCrmSchema();
  await ensureCanvassSchema();
  const body = await request.json() as any, db = getDb();
  const [property] = await db.select().from(properties).where(and(eq(properties.id, body.id || ""), eq(properties.createdBy, user)));
  if (!property) return NextResponse.json({ error: "Property not found." }, { status: 404 });
  if (body.action === "RESTORE" && (body.damageReport !== undefined || body.quickDamage !== undefined)) return NextResponse.json({ error: "A restore cannot be combined with a damage save." }, { status: 400 });
  if (body.action === "RESTORE") { await env.DB.prepare("DELETE FROM property_trash WHERE property_id = ? AND created_by = ?").bind(property.id, user).run(); await env.DB.prepare("UPDATE properties SET deleted_at = NULL, updated_at = ? WHERE id = ? AND created_by = ?").bind(new Date().toISOString(), property.id, user).run(); return NextResponse.json(await loadPropertyDetail(property.id)); }
  const hasFullDamage = body.damageReport !== undefined;
  const hasQuickDamage = body.quickDamage !== undefined;
  if (hasFullDamage && hasQuickDamage) return NextResponse.json({ error: "Send either a full damage report or a quick damage capture, not both." }, { status: 400 });
  let damageReportValue: string | null | undefined = undefined; // undefined = not sent
  let quickDamage: QuickDamage | null = null;
  if (hasFullDamage) {
    if (!("damageReportBaseline" in body)) return NextResponse.json({ error: "A damage report save must include the baseline it was loaded from." }, { status: 400 });
    const baseline = body.damageReportBaseline;
    if (baseline !== null && typeof baseline !== "string") return NextResponse.json({ error: "A damage report save must include the baseline it was loaded from." }, { status: 400 });
    if (baseline !== (property.damageReportJson ?? null)) return NextResponse.json({ error: "The damage report changed somewhere else. Reload the record and try again." }, { status: 409 });
    if (body.damageReport === null) { damageReportValue = null; }
    else {
      if (typeof body.damageReport !== "object" || Array.isArray(body.damageReport)) return NextResponse.json({ error: "Invalid damage report." }, { status: 400 });
      const normalized = normalizeDamageReport(body.damageReport);
      if (!normalized) return NextResponse.json({ error: "Invalid damage report." }, { status: 400 });
      damageReportValue = isEmptyDamageReport(normalized) ? null : JSON.stringify({ ...normalized, updatedAt: new Date().toISOString() });
    }
  }
  if (hasQuickDamage) {
    quickDamage = validateQuickDamage(body.quickDamage);
    if (!quickDamage) return NextResponse.json({ error: "Invalid quick damage capture." }, { status: 400 });
    const storedCheck = parseStoredDamageReport(property.damageReportJson ?? null);
    if (storedCheck.malformed || storedCheck.unsupported) return NextResponse.json({ error: "The stored damage report could not be read." }, { status: 409 });
  }
  const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() }, changes: string[] = [];
  const deferredEstimateWrites: Array<() => Promise<void>> = [];
  if (body.customerId !== undefined) {
    const nextCustomerId = String(body.customerId || "") || null;
    if (nextCustomerId) { const [customer] = await db.select().from(customers).where(and(eq(customers.id, nextCustomerId), eq(customers.createdBy, user))); if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 }); }
    updates.customerId = nextCustomerId;
    changes.push(nextCustomerId ? "Property linked to customer account" : "Property unlinked from customer account");
    deferredEstimateWrites.push(async () => { await db.update(estimates).set({ customerId: nextCustomerId, updatedAt: new Date().toISOString() }).where(and(eq(estimates.propertyId, property.id), eq(estimates.createdBy, user))); });
  }
  if (body.propertyCategory !== undefined) { if (!["Residential", "Commercial"].includes(body.propertyCategory)) return NextResponse.json({ error: "Invalid property type." }, { status: 400 }); updates.propertyCategory = body.propertyCategory; if (body.propertyCategory === "Residential") updates.commercialScope = "Single Property"; changes.push(`Property type changed to ${body.propertyCategory}`); }
  if (body.commercialScope !== undefined) { if (!["Single Property", "Multiple Buildings — Main Address", "Property Portfolio — Separate Addresses"].includes(body.commercialScope)) return NextResponse.json({ error: "Invalid commercial property setup." }, { status: 400 }); updates.commercialScope = body.commercialScope; changes.push(`Commercial setup changed to ${body.commercialScope}`); }
  if (body.ownershipClassification !== undefined) { if (!(OWNERSHIP_TYPES as readonly string[]).includes(body.ownershipClassification)) return NextResponse.json({ error: "Invalid ownership classification." }, { status: 400 }); updates.ownershipClassification = body.ownershipClassification; changes.push(`Property classification changed to ${body.ownershipClassification}`); }
  if (body.roofingOpportunity !== undefined) { if (!(ROOFING_OPPORTUNITIES as readonly string[]).includes(body.roofingOpportunity)) return NextResponse.json({ error: "Invalid roofing opportunity." }, { status: 400 }); updates.roofingOpportunity = body.roofingOpportunity; changes.push(`Roofing opportunity changed to ${body.roofingOpportunity}`); }
  if (body.financingSalesType !== undefined) { if (!(SALES_TYPES as readonly string[]).includes(body.financingSalesType)) return NextResponse.json({ error: "Invalid sales type." }, { status: 400 }); updates.financingSalesType = body.financingSalesType; changes.push(`Sales type changed to ${body.financingSalesType}`); }
  if (body.leadStatus !== undefined) { if (!(LEAD_STATUSES as readonly string[]).includes(body.leadStatus)) return NextResponse.json({ error: "Invalid lead status." }, { status: 400 }); updates.leadStatus = body.leadStatus; changes.push(`Lead status changed to ${body.leadStatus}`); }
  const applyEnumField = (key: string, list: readonly string[], label: string): NextResponse | null => { const raw = (body as any)[key]; if (raw === undefined) return null; if (raw === null || raw === "") { (updates as any)[key] = null; changes.push(`${label} cleared`); return null; } if (typeof raw !== "string") return NextResponse.json({ error: `Invalid ${label.toLowerCase()}.` }, { status: 400 }); const value = raw; if (!list.includes(value)) return NextResponse.json({ error: `Invalid ${label.toLowerCase()}.` }, { status: 400 }); (updates as any)[key] = value; changes.push(`${label} changed to ${value}`); return null; };
  const applyIntField = (key: string, min: number, max: number, label: string): NextResponse | null => { const raw = (body as any)[key]; if (raw === undefined) return null; if (raw === null || raw === "") { (updates as any)[key] = null; changes.push(`${label} cleared`); return null; } if (typeof raw === "boolean" || Array.isArray(raw)) return NextResponse.json({ error: `${label} must be a whole number between ${min} and ${max}.` }, { status: 400 }); const value = Number(raw); if (!Number.isFinite(value) || Math.round(value) !== value || value < min || value > max) return NextResponse.json({ error: `${label} must be a whole number between ${min} and ${max}.` }, { status: 400 }); (updates as any)[key] = value; changes.push(`${label} changed to ${value}`); return null; };
  const applyNumberField = (key: string, min: number, max: number, label: string): NextResponse | null => { const raw = (body as any)[key]; if (raw === undefined) return null; if (raw === null || raw === "") { (updates as any)[key] = null; changes.push(`${label} cleared`); return null; } if (typeof raw === "boolean" || Array.isArray(raw)) return NextResponse.json({ error: `${label} must be between ${min} and ${max}.` }, { status: 400 }); const value = Number(raw); if (!Number.isFinite(value) || value < min || value > max) return NextResponse.json({ error: `${label} must be between ${min} and ${max}.` }, { status: 400 }); (updates as any)[key] = value; changes.push(`${label} changed to ${value}`); return null; };
  const applyBoolField = (key: string, label: string): NextResponse | null => { const raw = (body as any)[key]; if (raw === undefined) return null; if (raw === null) { (updates as any)[key] = null; changes.push(`${label} cleared`); return null; } if (raw === true || raw === 1 || raw === "1") { (updates as any)[key] = 1; changes.push(`${label} set to Yes`); return null; } if (raw === false || raw === 0 || raw === "0") { (updates as any)[key] = 0; changes.push(`${label} set to No`); return null; } return NextResponse.json({ error: `Invalid ${label.toLowerCase()}.` }, { status: 400 }); };
  const applyBoolFieldStrict = (key: string, label: string): NextResponse | null => { const raw = (body as any)[key]; if (raw === undefined) return null; if (raw === null || raw === "") { (updates as any)[key] = null; changes.push(`${label} cleared`); return null; } if (raw === true || raw === 1) { (updates as any)[key] = 1; changes.push(`${label} set to Yes`); return null; } if (raw === false || raw === 0) { (updates as any)[key] = 0; changes.push(`${label} set to No`); return null; } return NextResponse.json({ error: `Invalid ${label.toLowerCase()}.` }, { status: 400 }); };
  const fieldResults: Array<NextResponse | null> = [
    applyEnumField("tearOffLayers", TEAR_OFF_LAYERS, "Tear-off layers"),
    applyEnumField("deckingType", DECKING_TYPES, "Decking type"),
    applyEnumField("deckingCondition", DECKING_CONDITIONS, "Decking condition"),
    applyIntField("deckingSheetsNeeded", 0, 999, "Estimated decking sheets"),
    applyIntField("pipeBoots15", 0, 99, "1.5-inch pipe boots"),
    applyIntField("pipeBoots2", 0, 99, "2-inch pipe boots"),
    applyIntField("pipeBoots3", 0, 99, "3-inch pipe boots"),
    applyIntField("pipeBoots4", 0, 99, "4-inch pipe boots"),
    applyBoolField("porchExposedDecking", "Porch exposed decking"),
    applyBoolField("sunroomExposedDecking", "Sunroom exposed decking"),
    applyNumberField("exposedDeckingSqft", 0, 100000, "Exposed decking area"),
    applyEnumField("exposedDeckingMaterial", EXPOSED_DECKING_MATERIALS, "Exposed decking material"),
    applyBoolField("chimneyPresent", "Chimney present"),
    applyEnumField("chimneyMaterial", CHIMNEY_MATERIALS, "Chimney material"),
    applyEnumField("chimneyFlashingScope", CHIMNEY_FLASHING_SCOPES, "Chimney flashing scope"),
    applyEnumField("chimneyCricket", CHIMNEY_CRICKETS, "Chimney cricket"),
    applyBoolField("leakPresent", "Leak present"),
    applyEnumField("leakStatus", LEAK_STATUSES, "Leak status"),
    applyEnumField("leakSeverity", LEAK_SEVERITIES, "Leak severity"),
    applyIntField("skylightsCount", 0, 99, "Skylights count"),
    applyEnumField("skylightsAction", SKYLIGHT_ACTIONS, "Skylight action"),
    applyEnumField("guttersSize", GUTTER_SIZES, "Gutter size"),
    applyEnumField("guttersCondition", GUTTER_CONDITIONS, "Gutter condition"),
    applyEnumField("gutterGuards", GUTTER_GUARDS, "Gutter guards"),
    applyEnumField("valleyType", VALLEY_TYPES, "Valley type"),
    applyBoolFieldStrict("dripEdgePresent", "Drip edge present"),
    applyEnumField("dripEdgeColor", DRIP_EDGE_COLORS, "Drip edge color"),
    applyEnumField("stories", STORIES_OPTIONS, "Stories"),
    applyBoolFieldStrict("hoaRestrictions", "HOA or historic restrictions"),
  ];
  const fieldError = fieldResults.find(result => result !== null); if (fieldError) return fieldError;
  if (body.leakLocations !== undefined && body.leakLocations !== null && !Array.isArray(body.leakLocations)) { let leakOk = false; if (typeof body.leakLocations === "string") { try { leakOk = Array.isArray(JSON.parse(body.leakLocations)); } catch { leakOk = false; } } if (!leakOk) return NextResponse.json({ error: "Invalid leak locations." }, { status: 400 }); }
  if (body.leakLocations !== undefined) { const list = normalizeLeakLocations(body.leakLocations); updates.leakLocationsJson = list.length ? JSON.stringify(list) : null; changes.push("Leak locations updated"); }
  if (body.ventilation !== undefined) { if (body.ventilation === null) { updates.ventilationJson = "[]"; changes.push("Ventilation updated"); } else if (!Array.isArray(body.ventilation)) return NextResponse.json({ error: "Invalid ventilation." }, { status: 400 }); else { const list = normalizeVentilation(body.ventilation); updates.ventilationJson = list.length ? JSON.stringify(list) : "[]"; changes.push("Ventilation updated"); } }
  if (body.accessFlags !== undefined) { if (body.accessFlags === null) { updates.accessFlagsJson = "[]"; changes.push("Access flags updated"); } else if (!Array.isArray(body.accessFlags)) return NextResponse.json({ error: "Invalid access flags." }, { status: 400 }); else { const list = normalizeAccessFlags(body.accessFlags); updates.accessFlagsJson = list.length ? JSON.stringify(list) : "[]"; changes.push("Access flags updated"); } }
  if (body.hoaNote !== undefined) { if (body.hoaNote !== null && body.hoaNote !== "" && typeof body.hoaNote !== "string") return NextResponse.json({ error: "Invalid HOA note." }, { status: 400 }); updates.hoaNote = body.hoaNote === null || body.hoaNote === "" ? null : body.hoaNote.trim().slice(0, 300) || null; changes.push("HOA note updated"); }
  if (body.accessNotes !== undefined) { if (body.accessNotes !== null && body.accessNotes !== "" && typeof body.accessNotes !== "string") return NextResponse.json({ error: "Invalid access notes." }, { status: 400 }); updates.accessNotes = body.accessNotes === null || body.accessNotes === "" ? null : body.accessNotes.trim().slice(0, 1000) || null; changes.push("Access notes updated"); }
  if (body.roofType !== undefined) { if (body.roofType !== null && body.roofType !== "" && typeof body.roofType !== "string") return NextResponse.json({ error: "Invalid roof type." }, { status: 400 }); const value = body.roofType === null || body.roofType === "" ? "Unknown" : body.roofType; if (!(ROOF_TYPE_VALUES as readonly string[]).includes(value)) return NextResponse.json({ error: "Invalid roof type." }, { status: 400 }); updates.roofType = value; changes.push("Roof type updated"); }
  if (body.roofShape !== undefined) { if (body.roofShape !== null && body.roofShape !== "" && typeof body.roofShape !== "string") return NextResponse.json({ error: "Invalid roof shape." }, { status: 400 }); const value = body.roofShape === null || body.roofShape === "" ? "Unknown" : body.roofShape; if (!(ROOF_SHAPES as readonly string[]).includes(value)) return NextResponse.json({ error: "Invalid roof shape." }, { status: 400 }); updates.roofShape = value; changes.push("Roof shape updated"); }
  if (body.canvassService !== undefined) { if (body.canvassService !== null && !(CANVASS_SERVICES as readonly string[]).includes(body.canvassService)) return NextResponse.json({ error: "Invalid canvass service." }, { status: 400 }); updates.canvassService = body.canvassService; if (body.canvassService !== null && body.canvassService !== property.canvassService && body.roofingOpportunity === undefined) { const derived = opportunityForCanvassService(body.canvassService); if (derived) { updates.roofingOpportunity = derived; changes.push(`Roofing opportunity changed to ${derived}`); } } changes.push(`Canvassing service changed to ${body.canvassService || "none"}`); }
  if (body.measuredRoofSqFt !== undefined) { const value = Number(body.measuredRoofSqFt); if (!Number.isFinite(value) || value <= 0 || value > 200000) return NextResponse.json({ error: "Measured roof size must be a valid positive number." }, { status: 400 }); updates.measuredRoofSqFt = value; changes.push("Measured roof size manually updated"); }
  if (body.roofingSquares !== undefined) { const value = Number(body.roofingSquares); if (!Number.isFinite(value) || value <= 0 || value > 2000) return NextResponse.json({ error: "Roofing squares must be a valid positive number." }, { status: 400 }); updates.roofingSquares = Math.round(value * 10) / 10; changes.push("Roofing squares manually updated"); }
  if (body.wastePercentage !== undefined) { const value = Number(body.wastePercentage); if (!Number.isFinite(value) || value < 0 || value > 50) return NextResponse.json({ error: "Waste percentage must be between 0 and 50." }, { status: 400 }); updates.wastePercentage = Math.round(value * 10) / 10; updates.materialSquares = Math.round(Number(body.roofingSquares ?? property.roofingSquares ?? 0) * (1 + value / 100) * 100) / 100; changes.push("Waste percentage manually updated"); }
  if (body.materialSquares !== undefined) { updates.materialSquares = Number(body.materialSquares); }
  if (body.pitchRatio !== undefined) { const p = body.pitchRatio; if (typeof p !== "string" || !/^\d+(\.\d+)?\/12$/.test(p)) return NextResponse.json({ error: "Invalid roof pitch." }, { status: 400 }); updates.pitchRatio = p; changes.push("Roof pitch updated"); }
  if (body.pitchDegrees !== undefined) { updates.pitchDegrees = Number(body.pitchDegrees); }
  if (body.estimateAmount !== undefined) {
    const nextEstimateAmount = Number(body.estimateAmount);
    updates.estimateAmount = nextEstimateAmount;
    changes.push("Estimate amount updated");
    deferredEstimateWrites.push(async () => { await db.update(estimates).set({
      finalSellingPrice: nextEstimateAmount,
      recommendedPrice: nextEstimateAmount,
      updatedAt: new Date().toISOString()
    }).where(and(eq(estimates.propertyId, property.id), eq(estimates.createdBy, user), ne(estimates.status, "SENT"))); });
  }
  if (body.imageryQuality !== undefined) { const value = String(body.imageryQuality || "Unknown"); if (!["HIGH", "MEDIUM", "LOW", "Unknown"].includes(value)) return NextResponse.json({ error: "Invalid imagery quality." }, { status: 400 }); updates.imageryQuality = value; changes.push("Imagery quality updated"); }
  if (body.notes !== undefined) { updates.notes = String(body.notes || "").slice(0, 3000) || null; changes.push("Property notes updated"); }
  if (damageReportValue !== undefined) {
    const damageCas = await env.DB.prepare("UPDATE properties SET damage_report_json = ?, updated_at = ? WHERE id = ? AND created_by = ? AND damage_report_json IS ?").bind(damageReportValue, new Date().toISOString(), property.id, user, property.damageReportJson ?? null).run();
    if ((damageCas.meta?.changes ?? 0) !== 1) return NextResponse.json({ error: "The damage report changed somewhere else. Reload the record and try again." }, { status: 409 });
    changes.push(damageReportValue === null ? "Damage report cleared" : "Damage report updated");
  }
  let pendingQuick: { evidence: boolean; mergeWrote: boolean; effectiveCustomerId: string | null } | null = null;
  if (quickDamage) {
    const evidence = hasQuickDamageEvidence(quickDamage);
    if (evidence || (quickDamage.photos ?? 0) > 0) {
      let mergeWrote = false;
      let conflict = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const row = await env.DB.prepare("SELECT damage_report_json FROM properties WHERE id = ? AND created_by = ?").bind(property.id, user).first<{ damage_report_json: string | null }>();
        const currentStored = row?.damage_report_json ?? null;
        const parsed = parseStoredDamageReport(currentStored);
        if (parsed.malformed || parsed.unsupported) return NextResponse.json({ error: "The stored damage report could not be read." }, { status: 409 });
        const merged = mergeQuickDamage(parsed.report, quickDamage);
        if (damageReportsEqual(merged, parsed.report)) { mergeWrote = false; conflict = false; break; }
        const result = await env.DB.prepare("UPDATE properties SET damage_report_json = ?, updated_at = ? WHERE id = ? AND created_by = ? AND damage_report_json IS ?").bind(JSON.stringify(merged), new Date().toISOString(), property.id, user, currentStored).run();
        if ((result.meta?.changes ?? 0) === 1) { mergeWrote = true; conflict = false; break; }
        conflict = true;
      }
      if (conflict) return NextResponse.json({ error: "The damage report changed while saving. Try again." }, { status: 409 });
      pendingQuick = { evidence, mergeWrote, effectiveCustomerId: body.customerId !== undefined ? (String(body.customerId || "") || null) : property.customerId };
    }
  }
  if (Object.keys(updates).length > 1) {
    await db.update(properties).set(updates).where(eq(properties.id, property.id));
    for (const write of deferredEstimateWrites) await write();
  }
  if (pendingQuick) {
    const nowIso = new Date().toISOString();
    const statements: any[] = [];
    let unionIndex = -1;
    if (pendingQuick.evidence && pendingQuick.mergeWrote && property.roofingOpportunity === "Unknown" && updates.roofingOpportunity === undefined) {
      statements.push(env.DB.prepare("UPDATE properties SET roofing_opportunity = 'Inspection Only', updated_at = ? WHERE id = ? AND created_by = ? AND roofing_opportunity = 'Unknown'").bind(nowIso, property.id, user));
    }
    const additions: string[] = [];
    if (pendingQuick.evidence && pendingQuick.effectiveCustomerId) {
      if (quickDamage!.perils.includes("Wind")) additions.push("Wind damage");
      if (quickDamage!.perils.includes("Hail")) additions.push("Hail damage");
      if (quickDamage!.missingShingles) additions.push("Missing shingles");
    }
    if (pendingQuick.evidence && pendingQuick.effectiveCustomerId && additions.length) {
      const customerRow = await env.DB.prepare("SELECT damage_types FROM customers WHERE id = ? AND created_by = ?").bind(pendingQuick.effectiveCustomerId, user).first<{ damage_types: string | null }>();
      const existing = normalizeDamageTypes(customerRow?.damage_types ?? null);
      const union = (DAMAGE_TYPES as readonly string[]).filter(t => existing.includes(t) || additions.includes(t));
      if (union.length !== existing.length) {
        unionIndex = statements.length;
        statements.push(env.DB.prepare("UPDATE customers SET damage_types = ?, updated_at = ? WHERE id = ? AND created_by = ? AND damage_types IS ?").bind(JSON.stringify(union), nowIso, pendingQuick.effectiveCustomerId, user, customerRow?.damage_types ?? null));
      }
    }
    if (pendingQuick.mergeWrote) {
      const summaryParts: string[] = [...quickDamage!.perils];
      if (quickDamage!.missingShingles) summaryParts.push("Missing shingles");
      const flagLabels: Record<string, string> = { "gutters": "Gutters", "ac-condenser": "A/C Condenser", "siding": "Siding", "fence": "Fence" };
      const flagged = quickDamage!.flags.map(f => flagLabels[f] || f);
      let summary = "Quick Damage captured at canvass: " + (summaryParts.length ? summaryParts.join(", ") : "No visible damage flags");
      if (flagged.length) summary += "; " + flagged.join(", ") + " flagged";
      if ((quickDamage!.photos ?? 0) > 0) summary += "; " + quickDamage!.photos + " photos";
      statements.push(env.DB.prepare("INSERT INTO activities (id, customer_id, property_id, estimate_id, activity_type, description, metadata_json, created_by, created_at) VALUES (?, ?, ?, NULL, 'DAMAGE_REPORTED', ?, NULL, ?, ?)").bind(crypto.randomUUID(), pendingQuick.effectiveCustomerId, property.id, summary, user, nowIso));
    }
    if (statements.length) {
      const batchResults = await env.DB.batch(statements);
      if (unionIndex >= 0 && (batchResults[unionIndex]?.meta?.changes ?? 0) !== 1) {
        const freshRow = await env.DB.prepare("SELECT damage_types FROM customers WHERE id = ? AND created_by = ?").bind(pendingQuick.effectiveCustomerId, user).first<{ damage_types: string | null }>();
        const freshExisting = normalizeDamageTypes(freshRow?.damage_types ?? null);
        const freshUnion = (DAMAGE_TYPES as readonly string[]).filter(t => freshExisting.includes(t) || additions.includes(t));
        if (freshUnion.length !== freshExisting.length) {
          const retry = await env.DB.prepare("UPDATE customers SET damage_types = ?, updated_at = ? WHERE id = ? AND created_by = ? AND damage_types IS ?").bind(JSON.stringify(freshUnion), new Date().toISOString(), pendingQuick.effectiveCustomerId, user, freshRow?.damage_types ?? null).run();
          if ((retry.meta?.changes ?? 0) !== 1) return NextResponse.json({ error: "The damage types changed while saving. Try again." }, { status: 409 });
        }
      }
    }
  }
  for (const description of changes) await addActivity({ user, propertyId: property.id, customerId: body.customerId !== undefined ? (String(body.customerId || "") || null) : property.customerId, type: description.includes("notes") ? "NOTES_ADDED" : description.includes("linked") ? "PROPERTY_LINKED" : "CLASSIFICATION_CHANGED", description });
  return NextResponse.json(await loadPropertyDetail(property.id));
}

export async function DELETE(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    await ensureEstimateCrmSchema();
    const id = request.nextUrl.searchParams.get("id") || "", db = getDb();
    const [property] = await db.select().from(properties).where(and(eq(properties.id, id), eq(properties.createdBy, user)));
    if (!property) return NextResponse.json({ error: "Property not found." }, { status: 404 });
    if (request.nextUrl.searchParams.get("permanent") === "true") {
      await db.delete(propertyTrash).where(and(eq(propertyTrash.propertyId, id), eq(propertyTrash.createdBy, user)));
      await db.delete(estimates).where(and(eq(estimates.propertyId, id), eq(estimates.createdBy, user)));
      await db.delete(activities).where(and(eq(activities.propertyId, id), eq(activities.createdBy, user)));
      await db.delete(tasks).where(and(eq(tasks.propertyId, id), eq(tasks.createdBy, user)));
      await db.delete(properties).where(and(eq(properties.id, id), eq(properties.createdBy, user)));
      return NextResponse.json({ ok: true, id, permanent: true });
    }
    const now = new Date().toISOString();
    await env.DB.prepare("INSERT OR REPLACE INTO property_trash (property_id, created_by, deleted_at) VALUES (?, ?, ?)").bind(id, user, now).run();
    await env.DB.prepare("UPDATE properties SET deleted_at = ?, updated_at = ? WHERE id = ? AND created_by = ?").bind(now, now, id, user).run();
    const marker = await env.DB.prepare("SELECT deleted_at FROM property_trash WHERE property_id = ? AND created_by = ?").bind(id, user).first<{ deleted_at: string }>();
    if (!marker?.deleted_at) return NextResponse.json({ error: "Property was not moved to Trash." }, { status: 409 });
    return NextResponse.json({ ok: true, id, trashed: true, deletedAt: now });
  } catch (error) {
    console.error("Property deletion failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "The property could not be deleted." }, { status: 500 });
  }
}
