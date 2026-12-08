import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { and, desc, eq } from "drizzle-orm";
import { ensureCrmSchema, ensureEstimateCrmSchema, getDb } from "../../../db";
import { activities, customerEmails, customerPhones, customers, estimates, properties, propertyTrash } from "../../../db/schema";
import { addActivity, CLAIM_STATUSES, normalizeAddress, normalizeDamageTypes, normalizeEmail, normalizePhone, normalizeText, POLICY_TYPES, STORM_TYPES } from "../crm-utils";

const ENTITY_TYPES = ["Individual", "LLC", "Corporation", "Partnership", "Trust", "Government", "Other", "Unknown"];

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureEstimateCrmSchema();
  const db = getDb();
  const ownerRows = await db.select().from(customers).where(eq(customers.createdBy, user)).orderBy(desc(customers.updatedAt)).limit(250);
  const propertyRows = await db.select().from(properties).where(eq(properties.createdBy, user)).orderBy(desc(properties.updatedAt)).limit(500);
  const estimateRows = await db.select().from(estimates).where(eq(estimates.createdBy, user)).orderBy(desc(estimates.updatedAt)).limit(500);
  const latestEstimate = new Map<string, typeof estimateRows[number]>();
  for (const estimate of estimateRows) if (estimate.propertyId && !latestEstimate.has(estimate.propertyId)) latestEstimate.set(estimate.propertyId, estimate);
  const ownerIds = new Set(ownerRows.map(row => row.id));
  const trashRows = await db.select().from(propertyTrash).where(eq(propertyTrash.createdBy, user));
  const trashDates = new Map(trashRows.map(row => [row.propertyId, row.deletedAt]));
  const allPhones = await db.select().from(customerPhones), allEmails = await db.select().from(customerEmails);
  const phones = allPhones.filter(row => ownerIds.has(row.customerId)), emails = allEmails.filter(row => ownerIds.has(row.customerId));
  const withEstimate = (property: typeof propertyRows[number]) => { const estimate = latestEstimate.get(property.id); return { ...property, estimateStatus: estimate?.status || null, estimateEmailSentAt: estimate?.emailSentAt || null, estimateTextSentAt: estimate?.textSentAt || null, estimateDoorDropStatus: estimate?.doorDropStatus || null }; };
  const activeProperties = propertyRows.filter(property => !property.deletedAt && !trashDates.has(property.id)).map(withEstimate);
  return NextResponse.json({
    customers: ownerRows.map(customer => ({ ...customer, phones: phones.filter(phone => phone.customerId === customer.id), emails: emails.filter(email => email.customerId === customer.id), properties: activeProperties.filter(property => property.customerId === customer.id) })),
    unassignedProperties: activeProperties.filter(property => !property.customerId),
    trashProperties: propertyRows.filter(property => Boolean(property.deletedAt) || trashDates.has(property.id)).map(property => ({ ...withEstimate(property), deletedAt: trashDates.get(property.id) || property.deletedAt })),
  }, { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } });
}

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    await ensureEstimateCrmSchema();
    const body = await request.json() as any, db = getDb(), propertyId = String(body.propertyId || ""), firstName = String(body.firstName || "").trim().slice(0, 80), lastName = String(body.lastName || "").trim().slice(0, 80);
    const displayName = [firstName, lastName].filter(Boolean).join(" ");
    if (!propertyId || !displayName) return NextResponse.json({ error: "Property, first name, and last name are required." }, { status: 400 });
    const [property] = await db.select().from(properties).where(and(eq(properties.id, propertyId), eq(properties.createdBy, user)));
    if (!property) return NextResponse.json({ error: "Property not found." }, { status: 404 });
    if (property.customerId) return NextResponse.json({ error: "This property already has a linked customer." }, { status: 409 });
    const phone = String(body.phone || "").trim().slice(0, 40), normalizedPhone = normalizePhone(phone), primaryEmail = normalizeEmail(body.primaryEmail), secondaryEmail = normalizeEmail(body.secondaryEmail);
    if (phone && normalizedPhone.length !== 10) return NextResponse.json({ error: "Enter a valid 10-digit phone number." }, { status: 400 });
    for (const email of [primaryEmail, secondaryEmail].filter(Boolean)) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    const id = crypto.randomUUID(), now = new Date().toISOString(), mailingAddress = String(body.mailingAddress || "").trim().slice(0, 220);
    await db.insert(customers).values({ id, displayName, firstName, lastName, ownerEntityType: "Individual", primaryPhone: phone || null, primaryEmail: primaryEmail || null, mailingAddress: mailingAddress || null, normalizedName: normalizeText(displayName), normalizedMailingAddress: normalizeAddress(mailingAddress) || null, source: "MANUAL", notes: String(body.notes || "").trim().slice(0, 3000) || null, createdBy: user, createdAt: now, updatedAt: now });
    if (phone) await db.insert(customerPhones).values({ id: crypto.randomUUID(), customerId: id, phone, normalizedPhone, phoneType: "Mobile", isPrimary: true, dncFlag: false, tcpaFlag: false, createdAt: now });
    for (const [index,email] of [primaryEmail, secondaryEmail].filter(Boolean).entries()) await db.insert(customerEmails).values({ id: crypto.randomUUID(), customerId: id, email, normalizedEmail: email, isPrimary: index === 0, createdAt: now });
    await db.update(properties).set({ customerId: id, updatedAt: now }).where(eq(properties.id, property.id));
    await db.update(estimates).set({ customerId: id, updatedAt: now }).where(and(eq(estimates.propertyId, property.id), eq(estimates.createdBy, user)));
    await addActivity({ user, propertyId: property.id, customerId: id, type: "CUSTOMER_CREATED_MANUALLY", description: "Owner added manually and linked to property" });
    const [customer] = await db.select().from(customers).where(eq(customers.id, id));
    return NextResponse.json({ customer, property: { ...property, customerId: id } });
  } catch (error) {
    console.error("Manual owner creation failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Manual owner could not be saved." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json() as any;
    if ("lifecycleStatus" in body && body.lifecycleStatus !== "PROSPECT" && body.lifecycleStatus !== "CUSTOMER") {
      return NextResponse.json({ error: "Lifecycle status must be PROSPECT or CUSTOMER." }, { status: 400 });
    }
    await ensureCrmSchema();
    const db = getDb(), id = String(body?.id || "");
    const [existing] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.createdBy, user)));
    if (!existing) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    const lifecycleOnly = "lifecycleStatus" in body && Object.keys(body).every(key => key === "id" || key === "lifecycleStatus");
    if (lifecycleOnly) {
      const now = new Date().toISOString();
      if (body.lifecycleStatus === "CUSTOMER") {
        // The transition keys off this statement's own meta.changes (not the
        // connection-global changes(), which a concurrent request can reset
        // between two statements). Insert failure compensates with a revert.
        const transition = await env.DB.prepare("UPDATE customers SET lifecycle_status = 'CUSTOMER', converted_at = ?, updated_at = ? WHERE id = ? AND created_by = ? AND (lifecycle_status IS NULL OR lifecycle_status <> 'CUSTOMER')").bind(now, now, id, user).run();
        if (transition.meta.changes === 1) {
          try {
            await env.DB.prepare("INSERT INTO activities (id, customer_id, property_id, estimate_id, activity_type, description, metadata_json, created_by, created_at) VALUES (?, ?, NULL, NULL, 'PROSPECT_CONVERTED', 'Prospect moved to Customers (contract agreed)', NULL, ?, ?)").bind(crypto.randomUUID(), id, user, now).run();
          } catch {
            await env.DB.prepare("UPDATE customers SET lifecycle_status = ?, converted_at = ?, updated_at = ? WHERE id = ? AND created_by = ? AND lifecycle_status = 'CUSTOMER' AND converted_at = ?").bind(existing.lifecycleStatus ?? null, existing.convertedAt ?? null, now, id, user, now).run();
            return NextResponse.json({ error: "The move to Customers could not be completed." }, { status: 500 });
          }
        }
      } else if (body.lifecycleStatus === "PROSPECT") {

        await env.DB.prepare("UPDATE customers SET lifecycle_status = 'PROSPECT', converted_at = NULL, updated_at = ? WHERE id = ? AND created_by = ?").bind(now, id, user).run();
      }
      const [customer] = await db.select().from(customers).where(eq(customers.id, id));
      const phones = await db.select().from(customerPhones).where(eq(customerPhones.customerId, id));
      const emails = await db.select().from(customerEmails).where(eq(customerEmails.customerId, id));
      const linkedProperties = await db.select().from(properties).where(and(eq(properties.customerId, id), eq(properties.createdBy, user)));
      return NextResponse.json({ ...customer, phones, emails, properties: linkedProperties });
    }
    const displayName = String(body.displayName || "").trim().slice(0, 160);
    if (!displayName) return NextResponse.json({ error: "Customer display name is required." }, { status: 400 });
    const entityType = ENTITY_TYPES.includes(body.ownerEntityType) ? body.ownerEntityType : "Unknown";
    if (body.damageTypes !== undefined && "damageTypesBaseline" in body) {
      const baseline = body.damageTypesBaseline;
      if (baseline !== null && typeof baseline !== "string") return NextResponse.json({ error: "Invalid damage types baseline." }, { status: 400 });
      const existingTypes = normalizeDamageTypes(existing.damageTypes);
      const existingCanonical = existingTypes.length ? JSON.stringify(existingTypes) : null;
      if (baseline !== existingCanonical) return NextResponse.json({ error: "The damage types changed somewhere else. Reload the record and try again." }, { status: 409 });
    }
    const damageTypesValue = body.damageTypes === undefined
      ? existing.damageTypes
      : (() => { const list = normalizeDamageTypes(body.damageTypes); return list.length ? JSON.stringify(list) : null; })();
    const damageNotesValue = body.damageNotes === undefined
      ? existing.damageNotes
      : (String(body.damageNotes || "").trim().slice(0, 3000) || null);
    const recordNotesValue = body.recordNotes === undefined
      ? existing.recordNotesJson
      : (() => { if (!Array.isArray(body.recordNotes)) return existing.recordNotesJson; const seen = new Set<string>(); const cleaned: Array<{ id: string; text: string; createdAt: string; todo: boolean; done: boolean }> = []; for (const entry of body.recordNotes.slice(0, 200)) { const text = String((entry as any)?.text || "").trim().slice(0, 2000); if (!text) continue; let id = typeof (entry as any)?.id === "string" && (entry as any).id && !seen.has((entry as any).id) ? (entry as any).id : crypto.randomUUID(); if (seen.has(id)) id = crypto.randomUUID(); seen.add(id); const createdAt = typeof (entry as any)?.createdAt === "string" && Number.isFinite(Date.parse((entry as any).createdAt)) ? (entry as any).createdAt : new Date().toISOString(); cleaned.push({ id, text, createdAt, todo: (entry as any)?.todo === true, done: (entry as any)?.done === true }); } return cleaned.length ? JSON.stringify(cleaned) : null; })();
    const insuranceClaimNumberValue = body.insuranceClaimNumber === undefined
      ? existing.insuranceClaimNumber
      : (String(body.insuranceClaimNumber || "").trim().slice(0, 80) || null);
    const insurancePolicyNumberValue = body.insurancePolicyNumber === undefined
      ? existing.insurancePolicyNumber
      : (String(body.insurancePolicyNumber || "").trim().slice(0, 80) || null);
    const insuranceAdjusterNameValue = body.insuranceAdjusterName === undefined
      ? existing.insuranceAdjusterName
      : (String(body.insuranceAdjusterName || "").trim().slice(0, 160) || null);
    const insuranceAdjusterPhoneValue = body.insuranceAdjusterPhone === undefined
      ? existing.insuranceAdjusterPhone
      : (String(body.insuranceAdjusterPhone || "").trim().slice(0, 40) || null);
    const insuranceAdjusterEmailTrimmed = body.insuranceAdjusterEmail === undefined
      ? null
      : String(body.insuranceAdjusterEmail || "").trim().slice(0, 160);
    if (
      body.insuranceAdjusterEmail !== undefined &&
      insuranceAdjusterEmailTrimmed &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(insuranceAdjusterEmailTrimmed)
    ) {
      return NextResponse.json(
        { error: "Enter a valid adjuster email address." },
        { status: 400 }
      );
    }
    const insuranceAdjusterEmailValue = body.insuranceAdjusterEmail === undefined
      ? existing.insuranceAdjusterEmail
      : (insuranceAdjusterEmailTrimmed || null);
    const insuranceNotesValue = body.insuranceNotes === undefined
      ? existing.insuranceNotes
      : (String(body.insuranceNotes || "").trim().slice(0, 3000) || null);
    const insuranceCompanyNameValue = body.insuranceCompanyName === undefined
      ? existing.insuranceCompanyName
      : (String(body.insuranceCompanyName || "").trim().slice(0, 160) || null);
    const insuranceCompanyAddressValue = body.insuranceCompanyAddress === undefined
      ? existing.insuranceCompanyAddress
      : (String(body.insuranceCompanyAddress || "").trim().slice(0, 220) || null);
    const insuranceCompanyPhoneValue = body.insuranceCompanyPhone === undefined
      ? existing.insuranceCompanyPhone
      : (String(body.insuranceCompanyPhone || "").trim().slice(0, 40) || null);
    const insuranceClaimsPhoneValue = body.insuranceClaimsPhone === undefined
      ? existing.insuranceClaimsPhone
      : (String(body.insuranceClaimsPhone || "").trim().slice(0, 40) || null);
    const insuranceClaimsEmailTrimmed = body.insuranceClaimsEmail === undefined
      ? null
      : String(body.insuranceClaimsEmail || "").trim().slice(0, 160);
    if (
      body.insuranceClaimsEmail !== undefined &&
      insuranceClaimsEmailTrimmed &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(insuranceClaimsEmailTrimmed)
    ) {
      return NextResponse.json(
        { error: "Enter a valid claims department email address." },
        { status: 400 }
      );
    }
    const insuranceClaimsEmailValue = body.insuranceClaimsEmail === undefined
      ? existing.insuranceClaimsEmail
      : (insuranceClaimsEmailTrimmed || null);
    if (body.insuranceClaimStatus !== undefined && body.insuranceClaimStatus !== null && body.insuranceClaimStatus !== "" && typeof body.insuranceClaimStatus !== "string") return NextResponse.json({ error: "Invalid claim status." }, { status: 400 });
    const insuranceClaimStatusTrimmed = body.insuranceClaimStatus === undefined
      ? null
      : String(body.insuranceClaimStatus || "").trim();
    if (
      body.insuranceClaimStatus !== undefined &&
      insuranceClaimStatusTrimmed &&
      !(CLAIM_STATUSES as readonly string[]).includes(insuranceClaimStatusTrimmed)
    ) {
      return NextResponse.json(
        { error: "Invalid claim status." },
        { status: 400 }
      );
    }
    const insuranceClaimStatusValue = body.insuranceClaimStatus === undefined
      ? existing.insuranceClaimStatus
      : (insuranceClaimStatusTrimmed || null);
    if (body.insuranceStormType !== undefined && body.insuranceStormType !== null && body.insuranceStormType !== "" && typeof body.insuranceStormType !== "string") return NextResponse.json({ error: "Invalid storm or event type." }, { status: 400 });
    const insuranceStormTypeTrimmed = body.insuranceStormType === undefined
      ? null
      : String(body.insuranceStormType || "").trim();
    if (
      body.insuranceStormType !== undefined &&
      insuranceStormTypeTrimmed &&
      !(STORM_TYPES as readonly string[]).includes(insuranceStormTypeTrimmed)
    ) {
      return NextResponse.json(
        { error: "Invalid storm or event type." },
        { status: 400 }
      );
    }
    const insuranceStormTypeValue = body.insuranceStormType === undefined
      ? existing.insuranceStormType
      : (insuranceStormTypeTrimmed || null);
    if (body.insurancePolicyType !== undefined && body.insurancePolicyType !== null && body.insurancePolicyType !== "" && typeof body.insurancePolicyType !== "string") return NextResponse.json({ error: "Invalid policy type." }, { status: 400 });
    const insurancePolicyTypeTrimmed = body.insurancePolicyType === undefined
      ? null
      : String(body.insurancePolicyType || "").trim();
    if (
      body.insurancePolicyType !== undefined &&
      insurancePolicyTypeTrimmed &&
      !(POLICY_TYPES as readonly string[]).includes(insurancePolicyTypeTrimmed)
    ) {
      return NextResponse.json(
        { error: "Invalid policy type." },
        { status: 400 }
      );
    }
    const insurancePolicyTypeValue = body.insurancePolicyType === undefined
      ? existing.insurancePolicyType
      : (insurancePolicyTypeTrimmed || null);
    if (body.insuranceDateOfLoss !== undefined && body.insuranceDateOfLoss !== null && body.insuranceDateOfLoss !== "" && typeof body.insuranceDateOfLoss !== "string") return NextResponse.json({ error: "Invalid date of loss." }, { status: 400 });
    const insuranceDateOfLossTrimmed = body.insuranceDateOfLoss === undefined
      ? null
      : String(body.insuranceDateOfLoss || "").trim();
    if (
      body.insuranceDateOfLoss !== undefined &&
      insuranceDateOfLossTrimmed &&
      !/^\d{4}-\d{2}-\d{2}$/.test(insuranceDateOfLossTrimmed)
    ) {
      return NextResponse.json(
        { error: "Invalid date of loss." },
        { status: 400 }
      );
    }
    const insuranceDateOfLossValue = body.insuranceDateOfLoss === undefined
      ? existing.insuranceDateOfLoss
      : (insuranceDateOfLossTrimmed || null);
    const insuranceAdjusterMeetingAtValue = body.insuranceAdjusterMeetingAt === undefined
      ? existing.insuranceAdjusterMeetingAt
      : (String(body.insuranceAdjusterMeetingAt || "").trim().slice(0, 40) || null);
    if (
      body.insuranceDeductible !== undefined &&
      body.insuranceDeductible !== null &&
      body.insuranceDeductible !== "" &&
      (typeof body.insuranceDeductible === "boolean" || Array.isArray(body.insuranceDeductible) || typeof body.insuranceDeductible === "object")
    ) {
      return NextResponse.json(
        { error: "Invalid deductible amount." },
        { status: 400 }
      );
    }
    const insuranceDeductibleValue = body.insuranceDeductible === undefined
      ? existing.insuranceDeductible
      : (body.insuranceDeductible === null || body.insuranceDeductible === ""
          ? null
          : Number(body.insuranceDeductible));
    if (
      body.insuranceDeductible !== undefined &&
      body.insuranceDeductible !== null &&
      body.insuranceDeductible !== "" &&
      (!Number.isFinite(insuranceDeductibleValue as number) || (insuranceDeductibleValue as number) < 0)
    ) {
      return NextResponse.json(
        { error: "Invalid deductible amount." },
        { status: 400 }
      );
    }
    if (
      body.insuranceRcvTotal !== undefined &&
      body.insuranceRcvTotal !== null &&
      body.insuranceRcvTotal !== "" &&
      (typeof body.insuranceRcvTotal === "boolean" || Array.isArray(body.insuranceRcvTotal) || typeof body.insuranceRcvTotal === "object")
    ) {
      return NextResponse.json(
        { error: "Invalid insurance amount." },
        { status: 400 }
      );
    }
    const insuranceRcvTotalValue = body.insuranceRcvTotal === undefined
      ? existing.insuranceRcvTotal
      : (body.insuranceRcvTotal === null || body.insuranceRcvTotal === ""
          ? null
          : Number(body.insuranceRcvTotal));
    if (
      body.insuranceRcvTotal !== undefined &&
      body.insuranceRcvTotal !== null &&
      body.insuranceRcvTotal !== "" &&
      (!Number.isFinite(insuranceRcvTotalValue as number) || (insuranceRcvTotalValue as number) < 0)
    ) {
      return NextResponse.json(
        { error: "Invalid insurance amount." },
        { status: 400 }
      );
    }
    if (
      body.insuranceAcvPaid !== undefined &&
      body.insuranceAcvPaid !== null &&
      body.insuranceAcvPaid !== "" &&
      (typeof body.insuranceAcvPaid === "boolean" || Array.isArray(body.insuranceAcvPaid) || typeof body.insuranceAcvPaid === "object")
    ) {
      return NextResponse.json(
        { error: "Invalid insurance amount." },
        { status: 400 }
      );
    }
    const insuranceAcvPaidValue = body.insuranceAcvPaid === undefined
      ? existing.insuranceAcvPaid
      : (body.insuranceAcvPaid === null || body.insuranceAcvPaid === ""
          ? null
          : Number(body.insuranceAcvPaid));
    if (
      body.insuranceAcvPaid !== undefined &&
      body.insuranceAcvPaid !== null &&
      body.insuranceAcvPaid !== "" &&
      (!Number.isFinite(insuranceAcvPaidValue as number) || (insuranceAcvPaidValue as number) < 0)
    ) {
      return NextResponse.json(
        { error: "Invalid insurance amount." },
        { status: 400 }
      );
    }
    if (
      body.insuranceDepreciation !== undefined &&
      body.insuranceDepreciation !== null &&
      body.insuranceDepreciation !== "" &&
      (typeof body.insuranceDepreciation === "boolean" || Array.isArray(body.insuranceDepreciation) || typeof body.insuranceDepreciation === "object")
    ) {
      return NextResponse.json(
        { error: "Invalid insurance amount." },
        { status: 400 }
      );
    }
    const insuranceDepreciationValue = body.insuranceDepreciation === undefined
      ? existing.insuranceDepreciation
      : (body.insuranceDepreciation === null || body.insuranceDepreciation === ""
          ? null
          : Number(body.insuranceDepreciation));
    if (
      body.insuranceDepreciation !== undefined &&
      body.insuranceDepreciation !== null &&
      body.insuranceDepreciation !== "" &&
      (!Number.isFinite(insuranceDepreciationValue as number) || (insuranceDepreciationValue as number) < 0)
    ) {
      return NextResponse.json(
        { error: "Invalid insurance amount." },
        { status: 400 }
      );
    }
    const insuranceScopeReceivedValue = body.insuranceScopeReceived === undefined
      ? existing.insuranceScopeReceived
      : (body.insuranceScopeReceived === null || body.insuranceScopeReceived === ""
          ? null
          : body.insuranceScopeReceived === true || body.insuranceScopeReceived === 1
            ? 1
            : body.insuranceScopeReceived === false || body.insuranceScopeReceived === 0
              ? 0
              : undefined);
    if (body.insuranceScopeReceived !== undefined && insuranceScopeReceivedValue === undefined) {
      return NextResponse.json(
        { error: "Invalid scope received value." },
        { status: 400 }
      );
    }
    const insuranceDepreciationRecoverableValue = body.insuranceDepreciationRecoverable === undefined
      ? existing.insuranceDepreciationRecoverable
      : (body.insuranceDepreciationRecoverable === null || body.insuranceDepreciationRecoverable === ""
          ? null
          : body.insuranceDepreciationRecoverable === true || body.insuranceDepreciationRecoverable === 1
            ? 1
            : body.insuranceDepreciationRecoverable === false || body.insuranceDepreciationRecoverable === 0
              ? 0
              : undefined);
    if (body.insuranceDepreciationRecoverable !== undefined && insuranceDepreciationRecoverableValue === undefined) {
      return NextResponse.json(
        { error: "Invalid depreciation recoverable value." },
        { status: 400 }
      );
    }
    const insuranceSupplementNeededValue = body.insuranceSupplementNeeded === undefined
      ? existing.insuranceSupplementNeeded
      : (body.insuranceSupplementNeeded === null || body.insuranceSupplementNeeded === ""
          ? null
          : body.insuranceSupplementNeeded === true || body.insuranceSupplementNeeded === 1
            ? 1
            : body.insuranceSupplementNeeded === false || body.insuranceSupplementNeeded === 0
              ? 0
              : undefined);
    if (body.insuranceSupplementNeeded !== undefined && insuranceSupplementNeededValue === undefined) {
      return NextResponse.json(
        { error: "Invalid supplement needed value." },
        { status: 400 }
      );
    }
    const insuranceMortgageOnCheckValue = body.insuranceMortgageOnCheck === undefined
      ? existing.insuranceMortgageOnCheck
      : (body.insuranceMortgageOnCheck === null || body.insuranceMortgageOnCheck === ""
          ? null
          : body.insuranceMortgageOnCheck === true || body.insuranceMortgageOnCheck === 1
            ? 1
            : body.insuranceMortgageOnCheck === false || body.insuranceMortgageOnCheck === 0
              ? 0
              : undefined);
    if (body.insuranceMortgageOnCheck !== undefined && insuranceMortgageOnCheckValue === undefined) {
      return NextResponse.json(
        { error: "Invalid mortgage on check value." },
        { status: 400 }
      );
    }
    if (body.insuranceScopeReceivedDate !== undefined && body.insuranceScopeReceivedDate !== null && body.insuranceScopeReceivedDate !== "" && typeof body.insuranceScopeReceivedDate !== "string") return NextResponse.json({ error: "Invalid scope received date." }, { status: 400 });
    const insuranceScopeReceivedDateTrimmed = body.insuranceScopeReceivedDate === undefined
      ? null
      : String(body.insuranceScopeReceivedDate || "").trim();
    if (
      body.insuranceScopeReceivedDate !== undefined &&
      insuranceScopeReceivedDateTrimmed &&
      !/^\d{4}-\d{2}-\d{2}$/.test(insuranceScopeReceivedDateTrimmed)
    ) {
      return NextResponse.json(
        { error: "Invalid scope received date." },
        { status: 400 }
      );
    }
    const insuranceScopeReceivedDateValue = body.insuranceScopeReceivedDate === undefined
      ? existing.insuranceScopeReceivedDate
      : (insuranceScopeReceivedDateTrimmed || null);
    if (body.insuranceMortgageName !== undefined && body.insuranceMortgageName !== null && body.insuranceMortgageName !== "" && typeof body.insuranceMortgageName !== "string") return NextResponse.json({ error: "Invalid mortgage company name." }, { status: 400 });
    const insuranceMortgageNameValue = body.insuranceMortgageName === undefined
      ? existing.insuranceMortgageName
      : (String(body.insuranceMortgageName || "").trim().slice(0, 160) || null);
    const rawPhones = Array.isArray(body.phones) ? body.phones.slice(0, 20) : [];
    const rawEmails = Array.isArray(body.emails) ? body.emails.slice(0, 20) : [];
    const phoneMap = new Map<string, any>();
    for (const item of rawPhones) { const normalized = normalizePhone(item.phone); if (normalized.length === 10 && !phoneMap.has(normalized)) phoneMap.set(normalized, { ...item, phone: String(item.phone).trim().slice(0, 40), normalized }); }
    const emailMap = new Map<string, any>();
    for (const item of rawEmails) { const normalized = normalizeEmail(item.email); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && !emailMap.has(normalized)) emailMap.set(normalized, { ...item, email: normalized }); }
    const phoneRows = [...phoneMap.values()], emailRows = [...emailMap.values()];
    const primaryPhone = phoneRows.find(row => row.isPrimary) || phoneRows[0];
    const primaryEmail = emailRows.find(row => row.isPrimary) || emailRows[0];
    const mailingAddress = String(body.mailingAddress || "").trim().slice(0, 220);
    const mailingCity = String(body.mailingCity || "").trim().slice(0, 100);
    const mailingState = String(body.mailingState || "").trim().toUpperCase().slice(0, 2);
    const mailingZip = String(body.mailingZip || "").trim().slice(0, 10);
    const companyName = String(body.companyName || "").trim().slice(0, 160);
    const now = new Date().toISOString();
    const damageTypesCasHandled = body.damageTypes !== undefined && "damageTypesBaseline" in body;
    if (damageTypesCasHandled) {
        const casResult = await env.DB.prepare("UPDATE customers SET damage_types = ?, updated_at = ? WHERE id = ? AND created_by = ? AND damage_types IS ?").bind(damageTypesValue, now, id, user, existing.damageTypes ?? null).run();
        if (casResult.meta.changes !== 1) {
            return NextResponse.json({ error: "The damage types changed somewhere else. Reload the record and try again." }, { status: 409 });
        }
    }
    const customerSet: Record<string, unknown> = {
      displayName, firstName: String(body.firstName || "").trim().slice(0, 80) || null, lastName: String(body.lastName || "").trim().slice(0, 80) || null,
      secondaryOwnerName: String(body.secondaryOwnerName || "").trim().slice(0, 160) || null, companyName: companyName || null, ownerEntityType: entityType,
      primaryPhone: primaryPhone?.phone || null, primaryEmail: primaryEmail?.email || null, mailingAddress: mailingAddress || null, mailingCity: mailingCity || null,
      mailingState: mailingState || null, mailingZip: mailingZip || null, notes: String(body.notes || "").trim().slice(0, 3000) || null, ...(body.damageTypes === undefined ? {} : { damageTypes: damageTypesValue }), ...(body.damageNotes === undefined ? {} : { damageNotes: damageNotesValue }), ...(body.recordNotes === undefined ? {} : { recordNotesJson: recordNotesValue }), ...(body.insuranceClaimNumber === undefined ? {} : { insuranceClaimNumber: insuranceClaimNumberValue }), ...(body.insurancePolicyNumber === undefined ? {} : { insurancePolicyNumber: insurancePolicyNumberValue }), ...(body.insuranceAdjusterName === undefined ? {} : { insuranceAdjusterName: insuranceAdjusterNameValue }), ...(body.insuranceAdjusterPhone === undefined ? {} : { insuranceAdjusterPhone: insuranceAdjusterPhoneValue }), ...(body.insuranceAdjusterEmail === undefined ? {} : { insuranceAdjusterEmail: insuranceAdjusterEmailValue }), ...(body.insuranceNotes === undefined ? {} : { insuranceNotes: insuranceNotesValue }), ...(body.insuranceCompanyName === undefined ? {} : { insuranceCompanyName: insuranceCompanyNameValue }), ...(body.insuranceCompanyAddress === undefined ? {} : { insuranceCompanyAddress: insuranceCompanyAddressValue }), ...(body.insuranceCompanyPhone === undefined ? {} : { insuranceCompanyPhone: insuranceCompanyPhoneValue }), ...(body.insuranceClaimsPhone === undefined ? {} : { insuranceClaimsPhone: insuranceClaimsPhoneValue }), ...(body.insuranceClaimsEmail === undefined ? {} : { insuranceClaimsEmail: insuranceClaimsEmailValue }), ...(body.insuranceClaimStatus === undefined ? {} : { insuranceClaimStatus: insuranceClaimStatusValue }), ...(body.insuranceStormType === undefined ? {} : { insuranceStormType: insuranceStormTypeValue }), ...(body.insurancePolicyType === undefined ? {} : { insurancePolicyType: insurancePolicyTypeValue }), ...(body.insuranceDateOfLoss === undefined ? {} : { insuranceDateOfLoss: insuranceDateOfLossValue }), ...(body.insuranceAdjusterMeetingAt === undefined ? {} : { insuranceAdjusterMeetingAt: insuranceAdjusterMeetingAtValue }), ...(body.insuranceDeductible === undefined ? {} : { insuranceDeductible: insuranceDeductibleValue }),
      ...(body.insuranceScopeReceived === undefined ? {} : { insuranceScopeReceived: insuranceScopeReceivedValue }), ...(body.insuranceScopeReceivedDate === undefined ? {} : { insuranceScopeReceivedDate: insuranceScopeReceivedDateValue }), ...(body.insuranceRcvTotal === undefined ? {} : { insuranceRcvTotal: insuranceRcvTotalValue }), ...(body.insuranceAcvPaid === undefined ? {} : { insuranceAcvPaid: insuranceAcvPaidValue }), ...(body.insuranceDepreciation === undefined ? {} : { insuranceDepreciation: insuranceDepreciationValue }), ...(body.insuranceDepreciationRecoverable === undefined ? {} : { insuranceDepreciationRecoverable: insuranceDepreciationRecoverableValue }), ...(body.insuranceSupplementNeeded === undefined ? {} : { insuranceSupplementNeeded: insuranceSupplementNeededValue }), ...(body.insuranceMortgageOnCheck === undefined ? {} : { insuranceMortgageOnCheck: insuranceMortgageOnCheckValue }), ...(body.insuranceMortgageName === undefined ? {} : { insuranceMortgageName: insuranceMortgageNameValue }),
      normalizedName: normalizeText(displayName), normalizedCompany: companyName ? normalizeText(companyName) : null,
      normalizedMailingAddress: normalizeAddress([mailingAddress, mailingCity, mailingState, mailingZip].filter(Boolean).join(" ")) || null, updatedAt: now,
    };
    if (damageTypesCasHandled) delete customerSet.damageTypes;
    await db.update(customers).set(customerSet).where(eq(customers.id, id));
    await db.delete(customerPhones).where(eq(customerPhones.customerId, id));
    await db.delete(customerEmails).where(eq(customerEmails.customerId, id));
    for (const row of phoneRows) await db.insert(customerPhones).values({ id: crypto.randomUUID(), customerId: id, phone: row.phone, normalizedPhone: row.normalized, phoneType: String(row.phoneType || "").slice(0, 40) || null, carrier: String(row.carrier || "").slice(0, 80) || null, isPrimary: row === primaryPhone, dncFlag: Boolean(row.dncFlag), tcpaFlag: Boolean(row.tcpaFlag), createdAt: now });
    for (const row of emailRows) await db.insert(customerEmails).values({ id: crypto.randomUUID(), customerId: id, email: row.email, normalizedEmail: row.email, isPrimary: row === primaryEmail, createdAt: now });
    await addActivity({ user, customerId: id, type: "CUSTOMER_UPDATED", description: "Customer details and contact preferences updated" });
    const [customer] = await db.select().from(customers).where(eq(customers.id, id));
    const phones = await db.select().from(customerPhones).where(eq(customerPhones.customerId, id));
    const emails = await db.select().from(customerEmails).where(eq(customerEmails.customerId, id));
    const linkedProperties = await db.select().from(properties).where(and(eq(properties.customerId, id), eq(properties.createdBy, user)));
    return NextResponse.json({ ...customer, phones, emails, properties: linkedProperties });
  } catch (error) {
    console.error("Customer update failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Customer changes could not be saved." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    await ensureEstimateCrmSchema();
    const id = request.nextUrl.searchParams.get("id") || "", db = getDb();
    const [customer] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.createdBy, user)));
    if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    const now = new Date().toISOString();
    const linkedPropertyIds = await db.select({ id: properties.id }).from(properties).where(and(eq(properties.customerId, id), eq(properties.createdBy, user)));
    for (const property of linkedPropertyIds) await env.DB.prepare("INSERT OR REPLACE INTO property_trash (property_id, created_by, deleted_at) VALUES (?, ?, ?)").bind(property.id, user, now).run();
    await env.DB.prepare("UPDATE properties SET customer_id = NULL, deleted_at = ?, updated_at = ? WHERE customer_id = ? AND created_by = ?").bind(now, now, id, user).run();
    await db.update(estimates).set({ customerId: null, updatedAt: new Date().toISOString() }).where(and(eq(estimates.customerId, id), eq(estimates.createdBy, user)));
    await db.update(activities).set({ customerId: null }).where(and(eq(activities.customerId, id), eq(activities.createdBy, user)));
    await db.delete(customerPhones).where(eq(customerPhones.customerId, id));
    await db.delete(customerEmails).where(eq(customerEmails.customerId, id));
    await db.delete(customers).where(and(eq(customers.id, id), eq(customers.createdBy, user)));
    return NextResponse.json({ ok: true, id });
  } catch (error) {
    console.error("Customer deletion failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "The customer could not be deleted." }, { status: 500 });
  }
}
