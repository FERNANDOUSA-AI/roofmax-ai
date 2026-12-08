import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { ensureMultiBuildingSchema, getDb } from "../../../db";
import { multiBuildingProjects, multiBuildingStructures, pricingSettings } from "../../../db/schema";

const defaults = { wastePercent: 18, materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };
const clean = (value: unknown, length = 240) => String(value || "").trim().slice(0, length);
const normalize = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

function calculate(measurement: any, pricing: typeof defaults) {
  const measuredSquares = Number(measurement.areaSqFt) / 100;
  const orderSquares = measuredSquares * (1 + Number(pricing.wastePercent) / 100);
  const base = orderSquares * (Number(pricing.materialPerSquare) + Number(pricing.laborPerSquare) + Number(pricing.tearOffPerSquare));
  const steep = Number(measurement.averagePitchRatio?.split("/")[0] || 0) >= 7 ? orderSquares * Number(pricing.steepPitchPerSquare) : 0;
  const complexity = Number(measurement.segments) >= 8 ? base * Number(pricing.complexRoofPercent) / 100 : 0;
  const direct = base + steep + complexity + Number(pricing.accessoriesAllowance);
  const recommended = Math.ceil((direct * (1 + Number(pricing.overheadMarkupPercent) / 100) / (1 - Number(pricing.targetMarginPercent) / 100)) / 50) * 50;
  return recommended;
}

async function loadProjects(user: string) {
  const db = getDb();
  const projects = await db.select().from(multiBuildingProjects).where(eq(multiBuildingProjects.createdBy, user)).orderBy(desc(multiBuildingProjects.updatedAt));
  const buildings = await db.select().from(multiBuildingStructures).where(eq(multiBuildingStructures.createdBy, user)).orderBy(multiBuildingStructures.sortOrder);
  return projects.map(project => {
    const rows = buildings.filter(building => building.projectId === project.id).map(building => ({ ...building, measurement: JSON.parse(building.measurementJson || "{}") }));
    return { ...project, buildings: rows, includedSquares: rows.filter(row => row.included).reduce((sum, row) => sum + Number(row.roofingSquares), 0), includedTotal: rows.filter(row => row.included).reduce((sum, row) => sum + Number(row.finalSellingPrice), 0) };
  });
}

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureMultiBuildingSchema();
  return NextResponse.json(await loadProjects(user));
}

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureMultiBuildingSchema();
  const body = await request.json() as any, action = clean(body.action, 40), db = getDb(), now = new Date().toISOString();
  if (action === "createProject") {
    const name = clean(body.name, 120), mainAddress = clean(body.mainAddress);
    if (!name || !mainAddress) return NextResponse.json({ error: "Project name and main address are required." }, { status: 400 });
    const record = { id: crypto.randomUUID(), name, mainAddress, propertyType: clean(body.propertyType, 60) || "Apartment Complex", companyName: clean(body.companyName, 120) || null, contactName: clean(body.contactName, 120) || null, contactPhone: clean(body.contactPhone, 40) || null, contactEmail: clean(body.contactEmail, 160) || null, status: "Scouting", notes: null, createdBy: user, createdAt: now, updatedAt: now };
    await db.insert(multiBuildingProjects).values(record);
    return NextResponse.json(record);
  }
  if (action === "addBuilding") {
    const projectId = clean(body.projectId, 80), label = clean(body.label, 80), address = clean(body.address), measurement = body.measurement;
    const [project] = await db.select().from(multiBuildingProjects).where(and(eq(multiBuildingProjects.id, projectId), eq(multiBuildingProjects.createdBy, user)));
    if (!project) return NextResponse.json({ error: "Multi-building project not found." }, { status: 404 });
    if (!label || !address || !Number.isFinite(Number(measurement?.areaSqFt)) || Number(measurement.areaSqFt) <= 0) return NextResponse.json({ error: "Building name, verified address, and roof measurement are required." }, { status: 400 });
    const normalizedAddress = `${normalize(address)}:${normalize(label)}`, existing = await db.select().from(multiBuildingStructures).where(and(eq(multiBuildingStructures.projectId, projectId), eq(multiBuildingStructures.normalizedAddress, normalizedAddress)));
    if (existing.length) return NextResponse.json({ error: "That building label and address are already in this property group." }, { status: 409 });
    const [savedPricing] = await db.select().from(pricingSettings).where(eq(pricingSettings.id, 1)), pricing = { ...defaults, ...(savedPricing || {}) }, recommendedPrice = calculate(measurement, pricing);
    const current = await db.select().from(multiBuildingStructures).where(eq(multiBuildingStructures.projectId, projectId));
    const record = { id: crypto.randomUUID(), projectId, label, address, normalizedAddress, roofingSystem: "Lifetime Architectural Shingles", measurementJson: JSON.stringify(measurement), measuredRoofSqFt: Number(measurement.areaSqFt), roofingSquares: Number(measurement.squares || Number(measurement.areaSqFt) / 100), recommendedPrice, finalSellingPrice: recommendedPrice, included: true, sortOrder: current.length, createdBy: user, createdAt: now, updatedAt: now };
    await db.insert(multiBuildingStructures).values(record);
    await db.update(multiBuildingProjects).set({ updatedAt: now }).where(eq(multiBuildingProjects.id, projectId));
    return NextResponse.json({ ...record, measurement });
  }
  if (action === "addSelectedBuilding") {
    const projectId = clean(body.projectId, 80), latitude = Number(body.latitude), longitude = Number(body.longitude), geometry = body.geometry || null;
    const [project] = await db.select().from(multiBuildingProjects).where(and(eq(multiBuildingProjects.id, projectId), eq(multiBuildingProjects.createdBy, user)));
    if (!project) return NextResponse.json({ error: "Commercial project not found." }, { status: 404 });
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return NextResponse.json({ error: "Building coordinates are required." }, { status: 400 });
    const current = await db.select().from(multiBuildingStructures).where(eq(multiBuildingStructures.projectId, projectId));
    const duplicate = current.find(item => { try { const saved = JSON.parse(item.measurementJson || "{}"); return Math.hypot((Number(saved.latitude)-latitude)*111320,(Number(saved.longitude)-longitude)*111320*Math.cos(latitude*Math.PI/180)) < 12; } catch { return false; } });
    if (duplicate) return NextResponse.json({ error: "Building already added.", duplicate: true }, { status: 409 });
    const label = `Building ${current.length + 1}`, normalizedAddress = `COORD:${latitude.toFixed(6)}:${longitude.toFixed(6)}`, measurement = { latitude, longitude, geometry, measurementStatus: "QUEUED" };
    const record = { id: crypto.randomUUID(), projectId, label, address: project.mainAddress, normalizedAddress, roofingSystem: "Lifetime Architectural Shingles", measurementJson: JSON.stringify(measurement), measuredRoofSqFt: 0, roofingSquares: 0, recommendedPrice: 0, finalSellingPrice: 0, included: true, sortOrder: current.length, createdBy: user, createdAt: now, updatedAt: now };
    await db.insert(multiBuildingStructures).values(record); await db.update(multiBuildingProjects).set({ updatedAt: now }).where(eq(multiBuildingProjects.id, projectId));
    return NextResponse.json({ ...record, measurement });
  }
  return NextResponse.json({ error: "Unsupported multi-building action." }, { status: 400 });
}

export async function PATCH(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureMultiBuildingSchema();
  const body = await request.json() as any, db = getDb(), now = new Date().toISOString();
  if (body.buildingId) {
    const [building] = await db.select().from(multiBuildingStructures).where(and(eq(multiBuildingStructures.id, clean(body.buildingId, 80)), eq(multiBuildingStructures.createdBy, user)));
    if (!building) return NextResponse.json({ error: "Building not found." }, { status: 404 });
    const updates: any = { updatedAt: now };
    if (typeof body.included === "boolean") updates.included = body.included;
    if (Number.isFinite(Number(body.finalSellingPrice)) && Number(body.finalSellingPrice) > 0) updates.finalSellingPrice = Number(body.finalSellingPrice);
    if (body.label) updates.label = clean(body.label, 80);
    if (body.measurement) {
      const measurement = body.measurement, [savedPricing] = await db.select().from(pricingSettings).where(eq(pricingSettings.id, 1)), pricing = { ...defaults, ...(savedPricing || {}) };
      if (!Number.isFinite(Number(measurement.areaSqFt)) || Number(measurement.areaSqFt) <= 0) return NextResponse.json({ error: "A valid automatic roof measurement is required." }, { status: 400 });
      updates.measurementJson = JSON.stringify({ ...measurement, measurementStatus: "COMPLETED", analyzedAt: now, provider: "Google Solar API" });
      updates.measuredRoofSqFt = Number(measurement.areaSqFt); updates.roofingSquares = Number(measurement.measuredSquares || Number(measurement.areaSqFt) / 100);
      updates.recommendedPrice = calculate(measurement, pricing); updates.finalSellingPrice = updates.recommendedPrice;
    } else if (body.measurementStatus) {
      let previous: any = {}; try { previous = JSON.parse(building.measurementJson || "{}"); } catch {}
      updates.measurementJson = JSON.stringify({ ...previous, measurementStatus: clean(body.measurementStatus, 40), measurementError: clean(body.measurementError, 300), analyzedAt: now });
    }
    await db.update(multiBuildingStructures).set(updates).where(eq(multiBuildingStructures.id, building.id));
    await db.update(multiBuildingProjects).set({ updatedAt: now }).where(eq(multiBuildingProjects.id, building.projectId));
    return NextResponse.json({ ok: true });
  }
  const id = clean(body.projectId, 80), allowedStatuses = ["Scouting", "Measuring", "Proposal Ready", "Sent", "Approved", "Scheduled", "Completed"];
  const [project] = await db.select().from(multiBuildingProjects).where(and(eq(multiBuildingProjects.id, id), eq(multiBuildingProjects.createdBy, user)));
  if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const updates: any = { updatedAt: now };
  if (allowedStatuses.includes(body.status)) updates.status = body.status;
  if (typeof body.notes === "string") updates.notes = clean(body.notes, 3000) || null;
  if (typeof body.companyName === "string") updates.companyName = clean(body.companyName, 120) || null;
  if (typeof body.contactName === "string") updates.contactName = clean(body.contactName, 120) || null;
  if (typeof body.contactPhone === "string") updates.contactPhone = clean(body.contactPhone, 40) || null;
  if (typeof body.contactEmail === "string") updates.contactEmail = clean(body.contactEmail, 160) || null;
  await db.update(multiBuildingProjects).set(updates).where(eq(multiBuildingProjects.id, id));
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureMultiBuildingSchema();
  const buildingId = clean(request.nextUrl.searchParams.get("buildingId"), 80), db = getDb();
  const [building] = await db.select().from(multiBuildingStructures).where(and(eq(multiBuildingStructures.id, buildingId), eq(multiBuildingStructures.createdBy, user)));
  if (!building) return NextResponse.json({ error: "Building not found." }, { status: 404 });
  await db.delete(multiBuildingStructures).where(eq(multiBuildingStructures.id, buildingId));
  await db.update(multiBuildingProjects).set({ updatedAt: new Date().toISOString() }).where(eq(multiBuildingProjects.id, building.projectId));
  return NextResponse.json({ ok: true });
}
