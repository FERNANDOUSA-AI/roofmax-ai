import { NextRequest, NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { ensureCrmSchema, getDb } from "../../../db";
import { customerEmails, customerPhones, customers, estimates, properties, propertyTrash } from "../../../db/schema";

const CLOSED = new Set(["Won", "Lost", "Inactive"]);
const DELIVERED_ACTION_STATUSES = new Set(["Meeting Planned", "Inspection Scheduled", "Installation Scheduled"]);
function savedRoofBounds(value: string | null) { try { return value ? JSON.parse(value) : null; } catch { return null; } }

function initials(value: string) {
  return value.split(/\s+/).filter(Boolean).map(part => part[0]).slice(0, 2).join("").toUpperCase() || "RM";
}

function tone(status: string) {
  if (status === "Won" || status === "Follow-Up Done") return "green";
  if (status === "Proposal" || status === "Follow-Up") return "orange";
  return "blue";
}

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  try {
    await ensureCrmSchema();
    const db = getDb();
    const [propertyRows, customerRows, trashRows, estimateRows] = await Promise.all([
      db.select().from(properties).where(eq(properties.createdBy, user)).orderBy(desc(properties.updatedAt)).limit(500),
      db.select().from(customers).where(eq(customers.createdBy, user)).limit(500),
      db.select().from(propertyTrash).where(eq(propertyTrash.createdBy, user)),
      db.select({ propertyId: estimates.propertyId, status: estimates.status, emailSentAt: estimates.emailSentAt, textSentAt: estimates.textSentAt, doorDropStatus: estimates.doorDropStatus }).from(estimates).where(eq(estimates.createdBy, user)).limit(1000),
    ]);
    const customerIds = customerRows.map(customer => customer.id);
    const [phoneRows, emailRows] = customerIds.length ? await Promise.all([
      db.select().from(customerPhones).where(inArray(customerPhones.customerId, customerIds)),
      db.select().from(customerEmails).where(inArray(customerEmails.customerId, customerIds)),
    ]) : [[], []];
    const owners = new Map(customerRows.map(customer => [customer.id, customer]));
    const phonesByCustomer = new Map<string, typeof phoneRows>();
    const emailsByCustomer = new Map<string, typeof emailRows>();
    for (const phone of phoneRows) phonesByCustomer.set(phone.customerId, [...(phonesByCustomer.get(phone.customerId) || []), phone]);
    for (const email of emailRows) emailsByCustomer.set(email.customerId, [...(emailsByCustomer.get(email.customerId) || []), email]);
    const trashedIds = new Set(trashRows.map(row => row.propertyId));
    const deliveredPropertyIds = new Set(estimateRows.filter(estimate => estimate.propertyId && (estimate.status === "SENT" || estimate.emailSentAt || estimate.textSentAt || estimate.doorDropStatus === "COMPLETED")).map(estimate => estimate.propertyId as string));
    const estimatedPropertyIds = new Set(estimateRows.filter(estimate => estimate.propertyId).map(estimate => estimate.propertyId as string));
    const visibleProperties = propertyRows.filter(property => !property.deletedAt && !trashedIds.has(property.id));
    const active = visibleProperties.filter(property => !CLOSED.has(property.leadStatus));
    const won = visibleProperties.filter(property => property.leadStatus === "Won");
    const lost = visibleProperties.filter(property => property.leadStatus === "Lost");
    const month = new Date().toISOString().slice(0, 7);
    const money = (rows: typeof propertyRows) => rows.reduce((sum, property) => sum + Number(property.estimateAmount || 0), 0);
    const actionPriority = (status: string) => ({ "Installation Scheduled": 120, "Inspection Scheduled": 110, "Meeting Planned": 100, "Follow-Up": 90, Proposal: 80, Contacted: 70, New: 60 }[status] || 20);
    const actionLabel = (status: string, hasOwner: boolean, hasEstimate: boolean) => !hasOwner ? "Find Homeowner" : status === "Follow-Up" ? "Follow Up Now" : status === "Proposal" || hasEstimate ? "Review Estimate" : status === "Contacted" ? "Schedule Inspection" : "Make First Contact";
    const todayActions = active.filter(property => property.leadStatus !== "Follow-Up Done" && (!deliveredPropertyIds.has(property.id) || DELIVERED_ACTION_STATUSES.has(property.leadStatus))).map(property => {
      const owner = property.customerId ? owners.get(property.customerId) : undefined;
      const phones = property.customerId ? phonesByCustomer.get(property.customerId) || [] : [];
      const emails = property.customerId ? emailsByCustomer.get(property.customerId) || [] : [];
      const primaryPhone = phones.find(phone => phone.isPrimary) || phones[0];
      const primaryEmail = emails.find(email => email.isPrimary) || emails[0];
      const name = owner?.companyName || owner?.displayName || "Homeowner not linked";
      const ageDays = Math.max(0, Math.floor((Date.now() - new Date(property.updatedAt).valueOf()) / 86400000));
      const priority = actionPriority(property.leadStatus) + (property.estimateAmount ? 10 : 0) + (ageDays >= 2 ? 8 : 0);
      return { id: property.id, customerId: property.customerId, initials: initials(name), name, address: property.propertyAddress, stage: property.leadStatus, tone: tone(property.leadStatus), value: Number(property.estimateAmount || 0), phone: primaryPhone?.phone || owner?.primaryPhone || "", email: primaryEmail?.email || owner?.primaryEmail || "", phoneBlocked: Boolean(primaryPhone?.dncFlag || primaryPhone?.tcpaFlag), actionLabel: actionLabel(property.leadStatus, Boolean(owner), Boolean(property.estimateAmount)), ageDays, priority };
    }).sort((a, b) => b.priority - a.priority).slice(0, 7);

    return NextResponse.json({
      metrics: {
        pipelineValue: money(active),
        activeProjects: active.length,
        proposalsWon: won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : 0,
        revenueThisMonth: money(won.filter(property => property.updatedAt.startsWith(month))),
        pipelineNote: `${active.length} open ${active.length === 1 ? "property" : "properties"}`,
        activeNote: `${visibleProperties.length} total saved`,
        wonNote: `${won.length} won · ${lost.length} lost`,
        revenueNote: `${won.filter(property => property.updatedAt.startsWith(month)).length} won this month`,
      },
      recentProjects: visibleProperties.slice(0, 5).map(property => {
        const owner = property.customerId ? owners.get(property.customerId) : undefined;
        const name = owner?.companyName || owner?.displayName || "Homeowner not linked";
        return { id: property.id, initials: initials(name), name, address: property.propertyAddress, value: Number(property.estimateAmount || 0), stage: property.leadStatus, tone: tone(property.leadStatus) };
      }),
      todayActions,
      scoutingProperties: visibleProperties.filter(property => property.scoutedAt && Number.isFinite(Number(property.latitude)) && Number.isFinite(Number(property.longitude))).map(property => ({
        id: property.id,
        customerId: property.customerId,
        address: property.propertyAddress,
        latitude: Number(property.latitude),
        longitude: Number(property.longitude),
        scoutedAt: property.scoutedAt,
        scoutStatus: CLOSED.has(property.leadStatus) ? "closed" : DELIVERED_ACTION_STATUSES.has(property.leadStatus) ? "appointment" : deliveredPropertyIds.has(property.id) ? "delivered" : property.estimateAmount || estimatedPropertyIds.has(property.id) ? "estimate-ready" : "prospect",
        canvassService: property.canvassService || null,
        roofBounds: savedRoofBounds(property.mapRoofBoundsJson),
      })),
      nearbyLeads: active.filter(property => Number.isFinite(Number(property.latitude)) && Number.isFinite(Number(property.longitude))).map(property => {
        const owner = property.customerId ? owners.get(property.customerId) : undefined;
        const name = owner?.companyName || owner?.displayName || "Homeowner not linked";
        return {
          id: property.id,
          customerId: property.customerId,
          initials: initials(name),
          name,
          address: property.propertyAddress,
          latitude: Number(property.latitude),
          longitude: Number(property.longitude),
          stage: property.leadStatus,
          tone: tone(property.leadStatus),
          value: Number(property.estimateAmount || 0),
          phone: owner?.primaryPhone || "",
        };
      }),
      schedule: [],
    }, { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } });
  } catch (error) {
    console.error("Dashboard data failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Dashboard data could not be loaded." }, { status: 500 });
  }
}
