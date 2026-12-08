import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { ensureCrmSchema } from "../../../db";
import { addActivity, DAMAGE_ELEVATIONS, DAMAGE_SEVERITIES } from "../crm-utils";
import { PHOTO_SLOT_KEYS, PHOTO_SLOTS, validateJpegPhoto } from "../../property-shared";

const userId = (request: NextRequest) => request.headers.get("oai-authenticated-user-id");

const MAX_FILE_BYTES = 1_500_000;
const MAX_BODY_BYTES = 1_600_000;
const MAX_PHOTOS_PER_PROPERTY = 40;

function slotLabel(slot: string): string {
  const entry = PHOTO_SLOTS.find((s) => s.key === slot);
  return entry?.label || slot;
}

function slotOrder(slot: string): number {
  const idx = PHOTO_SLOT_KEYS.indexOf(slot);
  return idx === -1 ? 999 : idx;
}

async function eligibleProperty(
  propertyId: string,
  user: string
): Promise<{ id: string; customerId: string | null } | null> {
  const db = env.DB;
  const row = await db
    .prepare(
      "SELECT id, customer_id FROM properties WHERE id = ? AND created_by = ? AND deleted_at IS NULL"
    )
    .bind(propertyId, user)
    .first<{ id: string; customer_id: string | null }>();
  if (!row) return null;
  const trashed = await db
    .prepare("SELECT property_id FROM property_trash WHERE property_id = ? AND created_by = ?")
    .bind(propertyId, user)
    .first<{ property_id: string }>();
  if (trashed) return null;
  return { id: row.id, customerId: row.customer_id };
}

async function readBodyBounded(
  request: NextRequest
): Promise<{ bytes: Uint8Array } | { tooLarge: true }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const parsed = Number(contentLength);
    if (Number.isFinite(parsed) && parsed > MAX_BODY_BYTES) {
      return { tooLarge: true };
    }
  }
  if (!request.body) {
    return { bytes: new Uint8Array(0) };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > MAX_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { bytes };
}

function metadataFromRow(row: Record<string, unknown>) {
  return {
    id: row.id as string,
    propertyId: row.property_id as string,
    customerId: (row.customer_id as string | null) ?? null,
    slot: row.slot as string,
    itemKey: (row.item_key as string | null) ?? null,
    itemLabel: (row.item_label as string | null) ?? null,
    elevation: (row.elevation as string | null) ?? null,
    severity: (row.severity as string | null) ?? null,
    contentType: (row.content_type as string) || "image/jpeg",
    byteSize: row.byte_size as number,
    width: row.width as number,
    height: row.height as number,
    createdAt: row.created_at as string,
  };
}

function optionalMetaString(
  value: FormDataEntryValue | null,
  maxLen?: number
): { ok: true; value: string | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  let trimmed = value.trim();
  if (maxLen !== undefined && trimmed.length > maxLen) trimmed = trimmed.slice(0, maxLen);
  return { ok: true, value: trimmed === "" ? null : trimmed };
}

export async function POST(request: NextRequest) {
  const user = userId(request);
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureCrmSchema();
  const db = env.DB;

  const body = await readBodyBounded(request);
  if ("tooLarge" in body) {
    return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  }

  let formData: FormData;
  try {
    const formRequest = new Request("http://localhost/upload", {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") || "" },
      body: body.bytes.buffer.slice(body.bytes.byteOffset, body.bytes.byteOffset + body.bytes.byteLength) as ArrayBuffer,
    });
    formData = await formRequest.formData();
  } catch {
    return NextResponse.json({ error: "Malformed upload." }, { status: 400 });
  }

  const propertyIdRaw = formData.get("propertyId");
  if (typeof propertyIdRaw !== "string" || propertyIdRaw.trim() === "") {
    return NextResponse.json({ error: "Property is required." }, { status: 400 });
  }
  const propertyId = propertyIdRaw;

  const slotRaw = formData.get("slot");
  if (typeof slotRaw !== "string" || !PHOTO_SLOT_KEYS.includes(slotRaw)) {
    return NextResponse.json({ error: "Invalid photo slot." }, { status: 400 });
  }
  const slot = slotRaw;

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "Photo file is required." }, { status: 400 });
  }

  const itemKeyRes = optionalMetaString(formData.get("itemKey"), 80);
  const itemLabelRes = optionalMetaString(formData.get("itemLabel"), 120);
  const elevationRes = optionalMetaString(formData.get("elevation"));
  const severityRes = optionalMetaString(formData.get("severity"));
  if (
    !itemKeyRes.ok ||
    !itemLabelRes.ok ||
    !elevationRes.ok ||
    !severityRes.ok
  ) {
    return NextResponse.json({ error: "Invalid photo metadata." }, { status: 400 });
  }
  const itemKey = itemKeyRes.value;
  const itemLabel = itemLabelRes.value;
  const elevation = elevationRes.value;
  const severity = severityRes.value;

  if (elevation !== null && !(DAMAGE_ELEVATIONS as readonly string[]).includes(elevation)) {
    return NextResponse.json({ error: "Invalid photo metadata." }, { status: 400 });
  }
  if (severity !== null && !(DAMAGE_SEVERITIES as readonly string[]).includes(severity)) {
    return NextResponse.json({ error: "Invalid photo metadata." }, { status: 400 });
  }

  const property = await eligibleProperty(propertyId, user);
  if (!property) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) {
    return NextResponse.json({ error: "Photo is too large." }, { status: 413 });
  }

  const jpeg = validateJpegPhoto(bytes);
  if (!jpeg) {
    return NextResponse.json({ error: "Photos must be JPEG images." }, { status: 415 });
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const stmt = db
    .prepare(
      "INSERT INTO property_photos (id, property_id, customer_id, slot, item_key, item_label, elevation, severity, content_type, byte_size, width, height, components, image_blob, created_by, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'image/jpeg', ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM property_photos WHERE property_id = ? AND created_by = ?) < 40"
    )
    .bind(
      id,
      propertyId,
      property.customerId,
      slot,
      itemKey,
      itemLabel,
      elevation,
      severity,
      bytes.length,
      jpeg.width,
      jpeg.height,
      jpeg.components,
      bytes,
      user,
      now,
      propertyId,
      user
    );

  const result = await stmt.run();
  if (!result.meta || result.meta.changes === 0) {
    return NextResponse.json(
      { error: "This property already has 40 photos." },
      { status: 409 }
    );
  }

  const label = itemLabel || slotLabel(slot);
  try {
    await addActivity({
      user,
      propertyId,
      customerId: property.customerId,
      type: "PHOTO_ADDED",
      description: `Photo added: ${label}`,
    });
  } catch {
    // logging failure must not fail the request
  }

  return NextResponse.json(
    {
      id,
      propertyId,
      customerId: property.customerId,
      slot,
      itemKey,
      itemLabel,
      elevation,
      severity,
      contentType: "image/jpeg",
      byteSize: bytes.length,
      width: jpeg.width,
      height: jpeg.height,
      components: jpeg.components,
      createdAt: now,
    },
    { status: 201 }
  );
}

export async function GET(request: NextRequest) {
  const user = userId(request);
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureCrmSchema();
  const db = env.DB;

  const { searchParams } = new URL(request.url);
  const propertyId = searchParams.get("propertyId");
  const id = searchParams.get("id");

  if ((propertyId && id) || (!propertyId && !id)) {
    return NextResponse.json(
      { error: "Provide exactly one of propertyId or id." },
      { status: 400 }
    );
  }

  if (propertyId) {
    const property = await eligibleProperty(propertyId, user);
    if (!property) {
      return NextResponse.json({ error: "Photo not found." }, { status: 404 });
    }

    const rows = await db
      .prepare(
        "SELECT id, property_id, customer_id, slot, item_key, item_label, elevation, severity, content_type, byte_size, width, height, created_at FROM property_photos WHERE property_id = ? AND created_by = ? ORDER BY created_at ASC, id ASC"
      )
      .bind(propertyId, user)
      .all<Record<string, unknown>>();

    const photos = (rows.results || []).map((row) => metadataFromRow(row));
    photos.sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot));

    return NextResponse.json({ photos, count: photos.length });
  }

  const row = await db
    .prepare(
      "SELECT image_blob, content_type, property_id FROM property_photos WHERE id = ? AND created_by = ?"
    )
    .bind(id, user)
    .first<{ image_blob: ArrayBuffer; content_type: string | null; property_id: string }>();

  if (!row) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  const property = await eligibleProperty(row.property_id, user);
  if (!property) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  return new Response(new Uint8Array(row.image_blob), {
    headers: {
      "content-type": row.content_type || "image/jpeg",
      "cache-control": "private, no-store",
    },
  });
}

export async function DELETE(request: NextRequest) {
  const user = userId(request);
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await ensureCrmSchema();
  const db = env.DB;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Photo id is required." }, { status: 400 });
  }

  const row = await db
    .prepare(
      "SELECT id, property_id, customer_id, slot, item_label FROM property_photos WHERE id = ? AND created_by = ?"
    )
    .bind(id, user)
    .first<{
      id: string;
      property_id: string;
      customer_id: string | null;
      slot: string;
      item_label: string | null;
    }>();

  if (!row) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  const property = await eligibleProperty(row.property_id, user);
  if (!property) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  await db
    .prepare("DELETE FROM property_photos WHERE id = ? AND created_by = ?")
    .bind(id, user)
    .run();

  const label = row.item_label || slotLabel(row.slot);
  try {
    await addActivity({
      user,
      propertyId: row.property_id,
      customerId: row.customer_id,
      type: "PHOTO_REMOVED",
      description: `Photo removed: ${label}`,
    });
  } catch {
    // logging failure must not fail the request
  }

  return NextResponse.json({ ok: true });
}
