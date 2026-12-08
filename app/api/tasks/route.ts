import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { ensureTasksSchema, getDb } from "../../../db";
import { customers, properties, tasks } from "../../../db/schema";
import { addActivity } from "../crm-utils";

const priorities = ["Low", "Normal", "High", "Urgent"];
const statuses = ["Open", "In Progress", "Completed"];
const userId = (request: NextRequest) => request.headers.get("oai-authenticated-user-id");

async function load(user: string) {
  const db = getDb();
  const [taskRows, customerRows, propertyRows] = await Promise.all([
    db.select().from(tasks).where(eq(tasks.createdBy, user)).orderBy(desc(tasks.updatedAt)).limit(500),
    db.select({ id: customers.id, displayName: customers.displayName, companyName: customers.companyName }).from(customers).where(eq(customers.createdBy, user)),
    db.select({ id: properties.id, customerId: properties.customerId, propertyAddress: properties.propertyAddress }).from(properties).where(eq(properties.createdBy, user)),
  ]);
  const customerMap = new Map(customerRows.map(item => [item.id, item]));
  const propertyMap = new Map(propertyRows.map(item => [item.id, item]));
  return {
    tasks: taskRows.map(item => ({ ...item, customer: item.customerId ? customerMap.get(item.customerId) || null : null, property: item.propertyId ? propertyMap.get(item.propertyId) || null : null })),
    customers: customerRows,
    properties: propertyRows,
  };
}

export async function GET(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureTasksSchema();
  return NextResponse.json(await load(user), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureTasksSchema();
  const body = await request.json() as any, title = String(body.title || "").trim().slice(0, 180);
  if (!title) return NextResponse.json({ error: "Task title is required." }, { status: 400 });
  const db = getDb(), customerId = String(body.customerId || "") || null, propertyId = String(body.propertyId || "") || null;
  if (customerId) { const [customer] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.createdBy, user))); if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 }); }
  if (propertyId) { const [property] = await db.select().from(properties).where(and(eq(properties.id, propertyId), eq(properties.createdBy, user))); if (!property) return NextResponse.json({ error: "Property not found." }, { status: 404 }); }
  const now = new Date().toISOString(), id = crypto.randomUUID(), priority = priorities.includes(body.priority) ? body.priority : "Normal";
  await db.insert(tasks).values({ id, customerId, propertyId, title, notes: String(body.notes || "").trim().slice(0, 3000) || null, dueAt: body.dueAt ? new Date(body.dueAt).toISOString() : null, priority, status: "Open", reminderAt: body.reminderAt ? new Date(body.reminderAt).toISOString() : null, completedAt: null, createdBy: user, createdAt: now, updatedAt: now });
  await addActivity({ user, customerId, propertyId, type: "TASK_CREATED", description: `Task created: ${title}` });
  return NextResponse.json(await load(user));
}

export async function PATCH(request: NextRequest) {
  const user = userId(request); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureTasksSchema();
  const body = await request.json() as any, db = getDb();
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, String(body.id || "")), eq(tasks.createdBy, user)));
  if (!task) return NextResponse.json({ error: "Task not found." }, { status: 404 });
  const status = statuses.includes(body.status) ? body.status : task.status, now = new Date().toISOString();
  await db.update(tasks).set({ status, completedAt: status === "Completed" ? task.completedAt || now : null, updatedAt: now }).where(eq(tasks.id, task.id));
  await addActivity({ user, customerId: task.customerId, propertyId: task.propertyId, type: status === "Completed" ? "TASK_COMPLETED" : "TASK_UPDATED", description: status === "Completed" ? `Task completed: ${task.title}` : `Task changed to ${status.toLowerCase()}: ${task.title}` });
  return NextResponse.json(await load(user));
}
