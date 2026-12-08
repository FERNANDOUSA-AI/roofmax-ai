import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { ensureCrmSchema, getDb } from "../../../db";
import { customerEmails, customerPhones, customers, properties } from "../../../db/schema";
import { addActivity, inferEntityType, loadPropertyDetail, normalizeAddress, normalizeEmail, normalizePhone, normalizeText, parseUsAddress } from "../crm-utils";

type ContactPhone = { number: string; normalized: string; type: string | null; carrier: string | null; dnc: boolean | null; tcpa: boolean | null };

function parseResult(data: any) {
  const candidates = [
    ...(Array.isArray(data?.persons) ? data.persons : []),
    ...(Array.isArray(data?.contacts?.owners) ? data.contacts.owners : []),
    data?.owner,
    data?.contacts?.owner,
  ].filter(Boolean);
  const owners = candidates.filter((owner: any, index: number, list: any[]) => list.findIndex(candidate => candidate === owner || (candidate?.id && candidate.id === owner?.id)) === index);
  const owner = owners[0] || {};
  const secondaryOwner = owners[1] || {};
  const firstName = String(owner.first_name || owner.firstName || "").trim();
  const lastName = String(owner.last_name || owner.lastName || "").trim();
  const fullName = String(owner.full_name || owner.name || [firstName, lastName].filter(Boolean).join(" ")).trim();
  const secondaryFirstName = String(secondaryOwner.first_name || secondaryOwner.firstName || "").trim();
  const secondaryLastName = String(secondaryOwner.last_name || secondaryOwner.lastName || "").trim();
  const secondaryOwnerName = String(secondaryOwner.full_name || secondaryOwner.name || [secondaryFirstName, secondaryLastName].filter(Boolean).join(" ")).trim();
  const possibleCompany = String(owner.company_name || owner.entity_name || owner.business_name || data?.property?.owner_name || "").trim();
  const entityType = inferEntityType(possibleCompany || fullName, owner.ownership_type || owner.entity_type || data?.property?.ownership_type);
  const companyName = entityType === "Individual" ? possibleCompany || "" : possibleCompany || fullName;
  const mailing = owner.mailing_address || data?.contacts?.mailing_address || data?.property?.mailing_address || {};
  const rawPhones = [...owners.flatMap((person: any) => Array.isArray(person?.phones) ? person.phones : []), ...(Array.isArray(data?.contacts?.phones) ? data.contacts.phones : [])];
  const phones: ContactPhone[] = rawPhones.map((item: any) => {
    const number = String(typeof item === "string" ? item : item.number || item.phone || item.phone_number || "").trim();
    return { number, normalized: normalizePhone(number), type: typeof item === "string" ? null : item.type || item.phone_type || null, carrier: typeof item === "string" ? null : item.carrier || null, dnc: typeof item === "string" ? null : typeof item.dnc === "boolean" ? item.dnc : null, tcpa: typeof item === "string" ? null : typeof item.tcpa === "boolean" ? item.tcpa : typeof item.tcpa_litigator === "boolean" ? item.tcpa_litigator : typeof item.litigator === "boolean" ? item.litigator : null };
  }).filter((item: ContactPhone, index: number, list: ContactPhone[]) => item.normalized && list.findIndex(candidate => candidate.normalized === item.normalized) === index);
  const rawEmails = [...owners.flatMap((person: any) => Array.isArray(person?.emails) ? person.emails : []), ...(Array.isArray(data?.contacts?.emails) ? data.contacts.emails : [])];
  const emails = rawEmails.map((item: any) => String(typeof item === "string" ? item : item.email || item.address || "").trim()).filter((email: string, index: number, list: string[]) => email && list.findIndex(candidate => normalizeEmail(candidate) === normalizeEmail(email)) === index);
  return {
    hit: Boolean(data?.hit ?? (fullName || secondaryOwnerName || companyName)), firstName, lastName, secondaryOwnerName, companyName, displayName: companyName || fullName || secondaryOwnerName || "Property Owner", entityType,
    phones, emails, mailingAddress: String(mailing.street || mailing.address || mailing.address_line_1 || "").trim(), mailingCity: String(mailing.city || "").trim(), mailingState: String(mailing.state || "").trim().toUpperCase(), mailingZip: String(mailing.zip || mailing.zip_code || "").trim(),
    externalSourceId: String(data?.lookup_id || data?.id || data?.property?.apn || "").trim() || null,
  };
}

async function findExistingCustomer(user: string, parsed: ReturnType<typeof parseResult>) {
  const db = getDb();
  if (parsed.externalSourceId) { const [match] = await db.select().from(customers).where(and(eq(customers.createdBy, user), eq(customers.externalSourceId, parsed.externalSourceId))); if (match) return match; }
  for (const phone of parsed.phones) { const [row] = await db.select({ customer: customers }).from(customerPhones).innerJoin(customers, eq(customerPhones.customerId, customers.id)).where(and(eq(customers.createdBy, user), eq(customerPhones.normalizedPhone, phone.normalized))); if (row?.customer) return row.customer; }
  for (const email of parsed.emails) { const [row] = await db.select({ customer: customers }).from(customerEmails).innerJoin(customers, eq(customerEmails.customerId, customers.id)).where(and(eq(customers.createdBy, user), eq(customerEmails.normalizedEmail, normalizeEmail(email)))); if (row?.customer) return row.customer; }
  const mail = normalizeAddress([parsed.mailingAddress, parsed.mailingCity, parsed.mailingState, parsed.mailingZip].filter(Boolean).join(" "));
  if (parsed.companyName && mail) { const [match] = await db.select().from(customers).where(and(eq(customers.createdBy, user), eq(customers.normalizedCompany, normalizeText(parsed.companyName)), eq(customers.normalizedMailingAddress, mail))); if (match) return match; }
  if (parsed.displayName && mail) { const [match] = await db.select().from(customers).where(and(eq(customers.createdBy, user), eq(customers.normalizedName, normalizeText(parsed.displayName)), eq(customers.normalizedMailingAddress, mail))); if (match) return match; }
  return null;
}

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id"); if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureCrmSchema();
  const key = process.env.TRACERFY_API_KEY; if (!key) return NextResponse.json({ error: "Tracerfy is not configured yet. Add the TRACERFY_API_KEY site secret." }, { status: 503 });
  const { propertyId } = await request.json() as { propertyId?: string }; const db = getDb();
  const [property] = await db.select().from(properties).where(and(eq(properties.id, propertyId || ""), eq(properties.createdBy, user)));
  if (!property) return NextResponse.json({ error: "Analyze and save the property before finding the homeowner." }, { status: 404 });
  const address = property.city && property.state ? { address: property.propertyAddress.split(",")[0], city: property.city, state: property.state, zip: property.zip || "" } : parseUsAddress(property.propertyAddress);
  let homeownerWasFound = false;
  try {
    // Match Tracerfy's Manual Search product: one explicit, on-demand owner
    // lookup. RoofMax already owns the property and roof-measurement data, so
    // the larger property-dossier endpoint is intentionally not used here.
    const response = await fetch(process.env.TRACERFY_API_URL || "https://tracerfy.com/v1/api/trace/lookup/", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ address: address.address.trim(), city: address.city.trim(), state: address.state.trim().toUpperCase(), zip: address.zip.trim().slice(0, 5), find_owner: true }), signal: AbortSignal.timeout(15000) });
    const requestId = response.headers.get("x-request-id") || undefined;
    if (response.status === 401) return NextResponse.json({ error: "Tracerfy rejected the access token because it is invalid or expired. Update the TRACERFY_API_KEY site secret.", requestId }, { status: 502 });
    if (response.status === 402) return NextResponse.json({ error: "Tracerfy does not have enough lookup credits. Add credits in Tracerfy and try again. No homeowner match was recorded.", requestId }, { status: 402 });
    if (response.status === 403) return NextResponse.json({ error: "Tracerfy API access is disabled or the account is suspended. Check the Tracerfy account or contact Tracerfy support.", requestId }, { status: 502 });
    if (response.status === 429) return NextResponse.json({ error: "Tracerfy rate limit reached. Please try again shortly.", requestId }, { status: 429 });
    if (response.status === 400 || response.status === 422) return NextResponse.json({ error: "Tracerfy rejected the property address. Confirm the street, city, state, and ZIP.", requestId }, { status: 400 });
    if (response.status >= 500) return NextResponse.json({ error: "Tracerfy is temporarily unavailable. No match decision was made and the roof measurement is still saved.", requestId }, { status: 503 });
    if (!response.ok) return NextResponse.json({ error: `Tracerfy could not complete this lookup (status ${response.status}).`, requestId }, { status: 502 });
    const responseText = await response.text();
    let data: any;
    try { data = JSON.parse(responseText); }
    catch { return NextResponse.json({ error: "Tracerfy returned an unreadable response. This was not a confirmed no-match.", requestId }, { status: 502 }); }
    const parsed = parseResult(data);
    if (!parsed.hit) { await addActivity({ user, propertyId: property.id, customerId: property.customerId, type: "HOMEOWNER_LOOKUP", description: "Homeowner lookup completed with no match" }); return NextResponse.json({ error: "No homeowner match was found. The roof measurement is still saved." }, { status: 404 }); }
    homeownerWasFound = true;
    const now = new Date().toISOString(), existing = await findExistingCustomer(user, parsed), customerId = existing?.id || crypto.randomUUID();
    const mailingNormalized = normalizeAddress([parsed.mailingAddress, parsed.mailingCity, parsed.mailingState, parsed.mailingZip].filter(Boolean).join(" ")) || null;
    const customerValues = { displayName: parsed.displayName, firstName: parsed.firstName || null, lastName: parsed.lastName || null, secondaryOwnerName: parsed.secondaryOwnerName || null, companyName: parsed.companyName || null, ownerEntityType: parsed.entityType, primaryPhone: parsed.phones[0]?.number || null, primaryEmail: parsed.emails[0] || null, mailingAddress: parsed.mailingAddress || null, mailingCity: parsed.mailingCity || null, mailingState: parsed.mailingState || null, mailingZip: parsed.mailingZip || null, normalizedName: normalizeText(parsed.displayName), normalizedCompany: parsed.companyName ? normalizeText(parsed.companyName) : null, normalizedMailingAddress: mailingNormalized, source: "TRACERFY", externalSourceId: parsed.externalSourceId, dateLastRefreshed: now, updatedAt: now };
    if (existing) await db.update(customers).set(customerValues).where(eq(customers.id, customerId));
    else await db.insert(customers).values({ id: customerId, ...customerValues, dateFirstPulled: now, notes: null, createdBy: user, createdAt: now });
    for (const [index, phone] of parsed.phones.entries()) { const [found] = await db.select().from(customerPhones).where(and(eq(customerPhones.customerId, customerId), eq(customerPhones.normalizedPhone, phone.normalized))); const values = { phone: phone.number, phoneType: phone.type, carrier: phone.carrier, isPrimary: index === 0, dncFlag: phone.dnc, tcpaFlag: phone.tcpa }; if (found) await db.update(customerPhones).set(values).where(eq(customerPhones.id, found.id)); else await db.insert(customerPhones).values({ id: crypto.randomUUID(), customerId, normalizedPhone: phone.normalized, createdAt: now, ...values }); }
    for (const [index, email] of parsed.emails.entries()) { const normalizedEmail = normalizeEmail(email), [found] = await db.select().from(customerEmails).where(and(eq(customerEmails.customerId, customerId), eq(customerEmails.normalizedEmail, normalizedEmail))); if (!found) await db.insert(customerEmails).values({ id: crypto.randomUUID(), customerId, email, normalizedEmail, isPrimary: index === 0, createdAt: now }); }
    await db.update(properties).set({ customerId, propertyMailingOwnerName: parsed.displayName, dateHomeownerPulled: now, updatedAt: now }).where(eq(properties.id, property.id));
    await addActivity({ user, propertyId: property.id, customerId, type: "HOMEOWNER_LOOKUP", description: "Homeowner lookup completed" });
    await addActivity({ user, propertyId: property.id, customerId, type: existing ? "CUSTOMER_UPDATED" : "CUSTOMER_CREATED", description: existing ? "Existing customer matched and refreshed" : "Customer created from homeowner lookup" });
    return NextResponse.json(await loadPropertyDetail(property.id));
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return NextResponse.json({ error: "Tracerfy timed out. Please try again; the roof measurement was not affected." }, { status: 504 });
    if (homeownerWasFound) return NextResponse.json({ error: "Tracerfy found the homeowner, but RoofMax could not save the customer record. No additional lookup should be purchased." }, { status: 500 });
    return NextResponse.json({ error: "Tracerfy returned an unreadable result. The roof measurement is still saved." }, { status: 502 });
  }
}
