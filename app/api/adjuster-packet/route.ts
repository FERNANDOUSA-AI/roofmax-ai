import { NextRequest, NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";
import { ensureCrmSchema, getDb } from "../../../db";
import { customers, properties } from "../../../db/schema";
import { addActivity, isEmptyDamageReport, parseStoredDamageReport } from "../crm-utils";
import { PHOTO_SLOTS, photoDisplayLabel, slotLabel, validateJpegPhoto } from "../../property-shared";

/* -------------------------------------------------------------------------- */
/*  Text sanitizing                                                           */
/* -------------------------------------------------------------------------- */

function mapPunct(s: string): string {
  return s
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00D7/g, "x")
    .replace(/\u00B7/g, "-")
    .replace(/\u26A0/g, "");
}

export function cleanText(value: unknown, max = 2000): string {
  const str = mapPunct(String(value ?? ""));
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      out += str[i];
    } else {
      out += "-";
    }
  }
  return out.slice(0, max);
}

/* -------------------------------------------------------------------------- */
/*  Helvetica AFM widths (units / 1000 em) for printable ASCII 32..126        */
/* -------------------------------------------------------------------------- */

export const HELVETICA_WIDTHS: Record<string, number> = {
  " ": 278,
  "!": 278,
  '"': 355,
  "#": 556,
  $: 556,
  "%": 889,
  "&": 667,
  "'": 191,
  "(": 333,
  ")": 333,
  "*": 389,
  "+": 584,
  ",": 278,
  "-": 333,
  ".": 278,
  "/": 278,
  "0": 556,
  "1": 556,
  "2": 556,
  "3": 556,
  "4": 556,
  "5": 556,
  "6": 556,
  "7": 556,
  "8": 556,
  "9": 556,
  ":": 278,
  ";": 278,
  "<": 584,
  "=": 584,
  ">": 584,
  "?": 556,
  "@": 1015,
  A: 667,
  B: 667,
  C: 722,
  D: 722,
  E: 667,
  F: 611,
  G: 778,
  H: 722,
  I: 278,
  J: 500,
  K: 667,
  L: 556,
  M: 833,
  N: 722,
  O: 778,
  P: 667,
  Q: 778,
  R: 722,
  S: 667,
  T: 611,
  U: 722,
  V: 667,
  W: 944,
  X: 667,
  Y: 667,
  Z: 611,
  "[": 278,
  "\\": 278,
  "]": 278,
  "^": 469,
  _: 556,
  "`": 333,
  a: 556,
  b: 556,
  c: 500,
  d: 556,
  e: 556,
  f: 278,
  g: 556,
  h: 556,
  i: 222,
  j: 222,
  k: 500,
  l: 222,
  m: 778,
  n: 556,
  o: 556,
  p: 556,
  q: 556,
  r: 333,
  s: 500,
  t: 278,
  u: 556,
  v: 500,
  w: 722,
  x: 500,
  y: 500,
  z: 500,
  "{": 334,
  "|": 260,
  "}": 334,
  "~": 584,
};

export function textWidth(text: string, size: number): number {
  const cleaned = cleanText(text);
  let total = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const w = HELVETICA_WIDTHS[ch];
    total += typeof w === "number" ? w : 556;
  }
  return (total * size) / 1000;
}

export function wrapPacketLines(text: unknown, size: number, x: number): string[] {
  const cleaned = cleanText(text);
  if (!cleaned.trim()) return [];
  const budget = 574 - x - 4;
  if (budget <= 0) return [];
  const words = cleaned.split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let current = "";

  const pushWord = (word: string) => {
    if (!current) {
      current = word;
    } else {
      const candidate = current + " " + word;
      if (textWidth(candidate, size) <= budget) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
  };

  for (const word of words) {
    if (textWidth(word, size) <= budget) {
      pushWord(word);
      continue;
    }
    // hard-split an overlong word character by character
    if (current) {
      lines.push(current);
      current = "";
    }
    let chunk = "";
    for (let i = 0; i < word.length; i++) {
      const ch = word[i];
      const candidate = chunk + ch;
      if (textWidth(candidate, size) <= budget || !chunk) {
        chunk = candidate;
      } else {
        lines.push(chunk);
        chunk = ch;
      }
    }
    current = chunk;
  }
  if (current) lines.push(current);
  return lines;
}

/* -------------------------------------------------------------------------- */
/*  Packet data types                                                         */
/* -------------------------------------------------------------------------- */

export interface PacketPhoto {
  bytes: Uint8Array;
  width: number;
  height: number;
  components: number;
  caption: string;
}

export interface PacketData {
  title: string;
  generatedLine: string;
  claimRows: Array<[string, string]>;
  sections: Array<{ title: string; lines: string[] }>;
  emptyReport: boolean;
  photoGroups: Array<{ slotLabel: string; photos: PacketPhoto[] }>;
  omittedCount: number;
  logo?: Uint8Array;
  logoWidth?: number;
  logoHeight?: number;
}

/* -------------------------------------------------------------------------- */
/*  PDF builder                                                               */
/* -------------------------------------------------------------------------- */

const COLOR_DARK = "0.10 0.10 0.12";
const COLOR_GRAY = "0.45 0.45 0.48";
const COLOR_NAVY = "0.078 0.031 0.937";
const COLOR_WHITE = "1 1 1";

function escapePdfString(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function buildPacketPdf(data: PacketData): Uint8Array {
  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN_X = 38;
  const RIGHT = 574;
  const BOTTOM_LIMIT = 64;

  const pages: string[] = [];
  let current = "";

  const images: Array<{ name: string; bytes: Uint8Array; width: number; height: number; components: number }> = [];

  const text = (
    str: string,
    x: number,
    y: number,
    size: number,
    font: "F1" | "F2",
    color: string,
  ): string => {
    const cleaned = cleanText(str);
    return `BT /${font} ${size} Tf ${color} rg ${x} ${y} Td (${escapePdfString(
      cleaned,
    )}) Tj ET\n`;
  };

  const rule = (y: number, x1 = MARGIN_X, x2 = RIGHT): string => {
    return `0.80 0.80 0.82 RG 0.6 w ${x1} ${y} m ${x2} ${y} l S\n`;
  };

  const startPage = (): void => {
    if (current) pages.push(current);
    current = "";
  };

  const finishPage = (): void => {
    pages.push(current);
    current = "";
  };

  // ----- Page 1: header band + claim summary + damage report -----
  let y = PAGE_H;
  startPage();

  // Navy band
  current += `q ${COLOR_NAVY} rg 0 712 ${PAGE_W} 80 re f Q\n`;

  // Logo / title
  let titleX = MARGIN_X;
  let logoImageIndex = -1;
  if (data.logo && data.logo.byteLength > 0 && data.logoWidth && data.logoHeight) {
    const aspect = data.logoWidth / data.logoHeight;
    let drawH = 62;
    let drawW = drawH * aspect;
    if (drawW > 200) {
      drawW = 200;
      drawH = drawW / aspect;
    }
    const drawY = 718 + (62 - drawH) / 2; // center vertically within 718..780
    logoImageIndex = images.length;
    const name = `/Im${images.length + 1}`;
    images.push({
      name,
      bytes: data.logo,
      width: data.logoWidth,
      height: data.logoHeight,
      components: 3,
    });
    current += `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${MARGIN_X - 10} ${drawY.toFixed(
      2,
    )} cm ${name} Do Q\n`;
    titleX = MARGIN_X - 10 + drawW + 16;
  } else {
    current += text("ROOFMAX USA", MARGIN_X, 762, 13, "F2", COLOR_WHITE);
  }

  current += text(data.title, titleX, 738, 20, "F2", COLOR_WHITE);
  current += text(data.generatedLine, titleX, 722, 9, "F1", COLOR_WHITE);

  y = 688;

  // ----- COLUMN BUDGET helper -----
  const ensureSpace = (h: number): void => {
    if (y - h < BOTTOM_LIMIT) {
      finishPage();
      // continuation page header
      current += text("ROOFMAX USA — ADJUSTER PACKET (CONTINUED)", MARGIN_X, 758, 8, "F1", COLOR_GRAY);
      current += rule(752);
      y = 740;
    }
  };

  // ----- CLAIM SUMMARY -----
  ensureSpace(20);
  current += text("CLAIM SUMMARY", MARGIN_X, y, 12, "F2", COLOR_DARK);
  y -= 6;
  current += rule(y);
  y -= 14;

  for (const [label, value] of data.claimRows) {
    const labelLines = wrapPacketLines(label, 9, MARGIN_X);
    const valueLines = wrapPacketLines(value, 9.5, 190);
    const lineCount = Math.max(labelLines.length || 1, valueLines.length || 1);
    const rowH = lineCount * 12 + 4;
    ensureSpace(rowH);
    let rowY = y;
    for (let i = 0; i < labelLines.length; i++) {
      current += text(labelLines[i], MARGIN_X, rowY, 9, "F2", COLOR_DARK);
      rowY -= 12;
    }
    rowY = y;
    for (let i = 0; i < valueLines.length; i++) {
      current += text(valueLines[i], 190, rowY, 9.5, "F1", COLOR_DARK);
      rowY -= 12;
    }
    y -= rowH;
  }

  y -= 8;

  // ----- DAMAGE REPORT -----
  ensureSpace(20);
  current += text("DAMAGE REPORT", MARGIN_X, y, 12, "F2", COLOR_DARK);
  y -= 6;
  current += rule(y);
  y -= 16;

  if (data.emptyReport) {
    ensureSpace(14);
    current += text("No damage report recorded.", MARGIN_X, y, 10, "F1", COLOR_DARK);
    y -= 14;
  } else {
    for (const section of data.sections) {
      ensureSpace(16);
      current += text(section.title, MARGIN_X, y, 10.5, "F2", COLOR_DARK);
      y -= 14;

      const lines = section.lines.length > 0 ? section.lines : ["None recorded."];
      for (const line of lines) {
        const wrapped = wrapPacketLines(line, 9, MARGIN_X);
        const eff = wrapped.length > 0 ? wrapped : [cleanText(line)];
        for (const w of eff) {
          ensureSpace(11.5);
          current += text(w, MARGIN_X, y, 9, "F1", COLOR_DARK);
          y -= 11.5;
        }
      }
      y -= 8;
    }
  }

if (data.photoGroups.length === 0 && data.omittedCount === 0) {
    if (y - 16 < BOTTOM_LIMIT) {
      finishPage();
      current += text("ROOFMAX USA — ADJUSTER PACKET (CONTINUED)", MARGIN_X, 758, 8, "F1", COLOR_GRAY);
      current += rule(752);
      y = 740;
    }
    current += text("No photos captured.", MARGIN_X, y, 10, "F1", COLOR_DARK);
    y -= 14;
  }

  // ----- Photo groups -----

  // ----- Photo groups -----
  for (const group of data.photoGroups) {
    finishPage();
    // First page of the group carries the brand band with the slot label.
    current += `q ${COLOR_NAVY} rg 0 712 ${PAGE_W} 80 re f Q\n`;
    current += text(group.slotLabel, MARGIN_X, 752, 15, "F2", COLOR_WHITE);
    current += text("ROOFMAX USA", MARGIN_X, 726, 9, "F2", COLOR_WHITE);
    y = 692;

    let groupPageCount = 0;
    let photosOnPage = 0;
    let py = y;

    const headerForPage = (): void => {
      const label = group.slotLabel + " (CONTINUED)";
      current = text(label, MARGIN_X, 740, 12, "F2", COLOR_DARK) + current;
    };

    for (let i = 0; i < group.photos.length; i++) {
      const photo = group.photos[i];
      const aspect = photo.width / photo.height;
      let drawW = 536;
      let drawH = drawW / aspect;
      if (drawH > 292) {
        drawH = 292;
        drawW = drawH * aspect;
      }
      const drawX = MARGIN_X + (536 - drawW) / 2;

      const captionLines = wrapPacketLines(photo.caption, 8.5, MARGIN_X);
      const captionH = Math.max(captionLines.length, 1) * 11;

      if (photosOnPage >= 2 || py - drawH - captionH - 14 < BOTTOM_LIMIT) {
        finishPage();
        groupPageCount++;
        current += text("ROOFMAX USA — ADJUSTER PACKET (CONTINUED)", MARGIN_X, 758, 8, "F1", COLOR_GRAY);
        current += rule(752);
        py = 740;
        photosOnPage = 0;
      }

      if (photosOnPage === 0 && py === 740) {
        headerForPage();
        py -= 18;
      }

      const imageIndex = images.length;
      const imageName = `/Im${imageIndex + 1}`;
      images.push({
        name: imageName,
        bytes: photo.bytes,
        width: photo.width,
        height: photo.height,
        components: photo.components,
      });

      current += `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(
        2,
      )} ${(py - drawH).toFixed(2)} cm ${imageName} Do Q\n`;
      py -= drawH + 6;

      if (captionLines.length === 0) {
        current += text("", MARGIN_X, py, 8.5, "F1", COLOR_GRAY);
        py -= 11;
      } else {
        for (const cl of captionLines) {
          current += text(cl, MARGIN_X, py, 8.5, "F1", COLOR_GRAY);
          py -= 11;
        }
      }
      py -= 3;
      photosOnPage++;

      if (photosOnPage < 2) {
        py -= 0;
      }
    }

    if (group.photos.length > 0 && photosOnPage === 0 && py === 740) {
      headerForPage();
    }

    // add explicit 14pt gap after group content
    py -= 14;
  }

  // ----- Omitted note -----
  if (data.omittedCount > 0) {
    const note = `${data.omittedCount} photos not embedded — packet size limit`;
    const noteLines = wrapPacketLines(note, 9, MARGIN_X);
    const eff = noteLines.length > 0 ? noteLines : [cleanText(note)];
    const totalH = eff.length * 11.5 + 6;
    if (data.photoGroups.length > 0 || y - totalH < BOTTOM_LIMIT) {
      finishPage();
      current += text("ROOFMAX USA — ADJUSTER PACKET (CONTINUED)", MARGIN_X, 758, 8, "F1", COLOR_GRAY);
      current += rule(752);
      y = 740;
    }
    y -= 6;
    for (const nl of eff) {
      current += text(nl, MARGIN_X, y, 9, "F1", COLOR_DARK);
      y -= 11.5;
    }
  }

  if (current) finishPage();

  // ----- Footers: add "Page N of M" -----
  const totalPages = pages.length;
  const pageStreams: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const footer = text(
      `Page ${i + 1} of ${totalPages}`,
      PAGE_W / 2 - textWidth(`Page ${i + 1} of ${totalPages}`, 7.5) / 2,
      30,
      7.5,
      "F1",
      COLOR_GRAY,
    );
    pageStreams.push(pages[i] + footer);
  }

  // ----- Assemble PDF objects -----
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let byteLength = 0;

  const append = (s: string): void => {
    const bytes = new TextEncoder().encode(s);
    chunks.push(bytes);
    byteLength += bytes.length;
  };

  const appendBytes = (b: Uint8Array): void => {
    chunks.push(b);
    byteLength += b.length;
  };

  const objStart = (num: number): void => {
    offsets[num] = byteLength;
    append(`${num} 0 obj\n`);
  };

  append("%PDF-1.4\n");
  // Binary comment marker
  appendBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object numbering:
  // 1 catalog, 2 pages root, 3 F1, 4 F2
  // then per page: content stream obj, page obj
  // then images
  const fontF1Obj = 3;
  const fontF2Obj = 4;
  const firstPageObj = 5;
  const pageObjNums: number[] = [];
  for (let i = 0; i < pageStreams.length; i++) {
    pageObjNums.push(firstPageObj + i * 2 + 1);
  }

  let nextObj = firstPageObj + pageStreams.length * 2;
  const imageObjNums: number[] = [];
  const imageNames: string[] = [];
  for (const img of images) {
    imageObjNums.push(nextObj);
    imageNames.push(img.name);
    nextObj++;
  }
  const totalObjects = nextObj - 1;

  // Object 1: catalog
  objStart(1);
  append(`<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  // Object 2: pages root
  objStart(2);
  const kids = pageObjNums.map((n) => `${n} 0 R`).join(" ");
  append(`<< /Type /Pages /Count ${pageObjNums.length} /Kids [${kids}] >>\nendobj\n`);

  // Object 3: F1
  objStart(fontF1Obj);
  append(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  // Object 4: F2
  objStart(fontF2Obj);
  append(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);

  // Page content streams + page objects
  for (let i = 0; i < pageStreams.length; i++) {
    const contentNum = firstPageObj + i * 2;
    const pageNum = firstPageObj + i * 2 + 1;
    const stream = pageStreams[i];
    const streamBytes = new TextEncoder().encode(stream);

    objStart(contentNum);
    append(`<< /Length ${streamBytes.length} >>\nstream\n`);
    appendBytes(streamBytes);
    append(`\nendstream\nendobj\n`);

    objStart(pageNum);
    const imageRefs =
      imageNames.length > 0
        ? imageNames.map((name, idx) => `${name} ${imageObjNums[idx]} 0 R`).join(" ")
        : "";
    const xobjectDict =
      imageNames.length > 0 ? `/XObject << ${imageRefs} >>` : "";
    append(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /Font << /F1 ${fontF1Obj} 0 R /F2 ${fontF2Obj} 0 R >> ${xobjectDict} >> ` +
        `/Contents ${contentNum} 0 R >>\nendobj\n`,
    );
  }

  // Image objects
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const objNum = imageObjNums[i];
    objStart(objNum);
    append(
      `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
        `/ColorSpace ${img.components === 1 ? "/DeviceGray" : "/DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`,
    );
    appendBytes(img.bytes);
    append(`\nendstream\nendobj\n`);
  }

  // xref table
  const xrefOffset = byteLength;
  append(`xref\n0 ${totalObjects + 1}\n`);
  append(`0000000000 65535 f \n`);
  for (let n = 1; n <= totalObjects; n++) {
    const off = offsets[n] ?? 0;
    append(`${String(off).padStart(10, "0")} 00000 n \n`);
  }
  append(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  // Concatenate all chunks
  const totalSize = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalSize);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

const COLLATERAL_LABELS: Record<string, string> = {
  siding: "SIDING",
  "window-screens": "WINDOW SCREENS & WRAPS",
  "garage-door": "GARAGE DOOR",
  fence: "FENCE / DECK / PATIO",
  "outdoor-fixtures": "OUTDOOR FIXTURES / MAILBOX",
};

const SOFT_METAL_LABELS: Record<string, string> = {
  gutters: "GUTTERS",
  downspouts: "DOWNSPOUTS",
  "ac-condenser": "A/C CONDENSER",
  vents: "ROOF VENTS (BOX / RIDGE)",
  "drip-edge": "DRIP EDGE",
  "flashing-metals": "FLASHING METALS (BOOTS / FLUE / VALLEYS)",
  "fascia-wrap": "FASCIA / ALUMINUM WRAP",
};

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    await ensureCrmSchema();

    const propertyId = request.nextUrl.searchParams.get("propertyId");
    if (!propertyId) {
      return NextResponse.json({ error: "Property is required." }, { status: 400 });
    }

    const db = getDb();
    const propertyRows = await db
      .select()
      .from(properties)
      .where(
        and(
          eq(properties.id, propertyId),
          eq(properties.createdBy, user),
          isNull(properties.deletedAt)
        )
      )
      .limit(1);
    const property = propertyRows[0];
    if (!property) {
      return NextResponse.json({ error: "Packet not found." }, { status: 404 });
    }

    const trashRow = await env.DB.prepare(
      "SELECT property_id FROM property_trash WHERE property_id = ? AND created_by = ?"
    )
      .bind(propertyId, user)
      .first();
    if (trashRow) {
      return NextResponse.json({ error: "Packet not found." }, { status: 404 });
    }

    let customer: typeof customers.$inferSelect | undefined;
    if (property.customerId) {
      const customerRows = await db
        .select()
        .from(customers)
        .where(and(eq(customers.id, property.customerId), eq(customers.createdBy, user)))
        .limit(1);
      customer = customerRows[0];
    }

    const { report } = parseStoredDamageReport(property.damageReportJson);
    const empty = isEmptyDamageReport(report);

    const dash = (value: string | null | undefined): string => {
      const cleaned = cleanText(value ?? "", 500);
      return cleaned ? cleaned : "—";
    };

    const addressLine = (() => {
      const street = cleanText(property.propertyAddress ?? "", 200);
      const city = cleanText(property.city ?? "", 100);
      const state = cleanText(property.state ?? "", 50);
      const zip = cleanText(property.zip ?? "", 20);
      const cityStateZip = [city, state].filter(Boolean).join(", ") + (zip ? ` ${zip}` : "");
      const parts = [street, cityStateZip.trim()].filter(Boolean);
      return parts.join(" · ");
    })();

    const lossDate = (() => {
      const fromCustomer = customer?.insuranceDateOfLoss
        ? cleanText(customer.insuranceDateOfLoss, 100)
        : "";
      if (fromCustomer) return fromCustomer;
      if (report.storm.dateOfLoss) return cleanText(report.storm.dateOfLoss, 100);
      if (report.storm.dateOfLossUnknown) return "Unknown";
      return null;
    })();

    const deductible = (() => {
      const raw = customer?.insuranceDeductible;
      if (raw === null || raw === undefined) return null;
      const num = Number(raw);
      if (!Number.isFinite(num)) return null;
      return `$${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    })();

    const stormType = (() => {
      const fromField = cleanText(customer?.insuranceStormType ?? "", 200);
      if (fromField) return fromField;
      if (report.storm.perils.length) return report.storm.perils.join(", ");
      return null;
    })();

const claimRows: Array<[string, string]> = [
      ["Customer", dash(customer?.displayName)],
      ["Property", dash(addressLine)],
      ["Customer Phone", dash(customer?.primaryPhone)],
      ["Customer Email", dash(customer?.primaryEmail)],
      ["Insurance Carrier", dash(customer?.insuranceCompanyName)],
      ["Claim Number", dash(customer?.insuranceClaimNumber)],
      ["Policy Number", dash(customer?.insurancePolicyNumber)],
      ["Date of Loss", dash(lossDate)],
      ["Deductible", dash(deductible)],
      ["Claim Status", dash(customer?.insuranceClaimStatus)],
      ["Storm / Event Type", dash(stormType)],
      ["Adjuster", dash(customer?.insuranceAdjusterName)],
      ["Adjuster Phone", dash(customer?.insuranceAdjusterPhone)],
      ["Adjuster Email", dash(customer?.insuranceAdjusterEmail)],
      ["Adjuster Meeting", dash(customer?.insuranceAdjusterMeetingAt)],
      ["Claims Phone", dash(customer?.insuranceClaimsPhone)],
      ["Claims Email", dash(customer?.insuranceClaimsEmail)],
      ["Company Phone", dash(customer?.insuranceCompanyPhone)],
      ["Company Address", dash(customer?.insuranceCompanyAddress)],
      ["Mortgage / Loss Payee", dash(customer?.insuranceMortgageOnCheck === 1 ? customer?.insuranceMortgageName : null)],
    ];

    const sections: Array<{ title: string; lines: string[] }> = [];

    if (!empty) {
      const stormParts: string[] = [];
      if (report.storm.perils.length) stormParts.push(`Perils: ${report.storm.perils.join(", ")}`);
      if (report.storm.missingShingles) stormParts.push("Missing shingles");
      if (report.storm.direction) stormParts.push(`Direction: ${report.storm.direction}`);
      if (report.storm.dateOfLoss || report.storm.dateOfLossUnknown) {
        stormParts.push(`Date of loss: ${report.storm.dateOfLoss || "Unknown"}`);
      }
      if (report.storm.scope) stormParts.push(`Inspection scope: ${report.storm.scope}`);
      const stormLines: string[] = [];
      if (stormParts.length) stormLines.push(stormParts.join(" — "));
      if (report.photoCount > 0) stormLines.push(`Canvass photo count: ${report.photoCount}`);
      sections.push({
        title: "1. STORM CONTEXT",
        lines: stormLines,
      });



      const collateralLines: string[] = [];
      for (const item of report.collateral) {
        const hasData = !!item.status || item.types.length > 0 || item.count != null || !!item.note;
        if (!hasData) continue;
        const parts: string[] = [];
        if (item.status) parts.push(item.status);
        if (item.elevations && item.elevations.length) {
          parts.push(item.elevations.join(", "));
        }
        if (item.severity) parts.push(item.severity);
        if (item.types.length) parts.push(item.types.join(", "));
        if (item.count != null) parts.push(String(item.count));
        if (item.note) parts.push(item.note);
        const label = COLLATERAL_LABELS[item.key] || item.key;
        collateralLines.push(`${label} — ${parts.join(" — ")}`);
      }
      sections.push({ title: "2. COLLATERAL DAMAGE", lines: collateralLines });

      const softMetalLines: string[] = [];
      for (const item of report.softMetals) {
        const hasData = !!item.status || item.types.length > 0 || item.count != null || !!item.note;
        if (!hasData) continue;
        const parts: string[] = [];
        if (item.status) parts.push(item.status);
        if (item.elevations && item.elevations.length) {
          parts.push(item.elevations.join(", "));
        }
        if (item.severity) parts.push(item.severity);
        if (item.types.length) parts.push(item.types.join(", "));
        if (item.count != null) parts.push(String(item.count));
        if (item.note) parts.push(item.note);
        const label = SOFT_METAL_LABELS[item.key] || item.key;
        softMetalLines.push(`${label} — ${parts.join(" — ")}`);
      }
      sections.push({ title: "3. SOFT METALS", lines: softMetalLines });

      const slopeLines: string[] = [];
      for (const slope of report.slopes) {
        const hasData =
          slope.hits != null ||
          !!slope.hailSize ||
          slope.creased != null ||
          slope.missing != null ||
          slope.lifted != null ||
          !!slope.brittle ||
          (slope.preExisting && slope.preExisting.length > 0) ||
          !!slope.note;
        if (!hasData) continue;
        const parts: string[] = [];
        if (slope.hits != null) parts.push(`${slope.hits} hits`);
        if (slope.hailSize) parts.push(`hail ${slope.hailSize}`);
        if (slope.creased != null) parts.push(`creased ${slope.creased}`);
        if (slope.missing != null) parts.push(`missing ${slope.missing}`);
        if (slope.lifted != null) parts.push(`lifted ${slope.lifted}`);
        if (slope.brittle) parts.push(`brittle test: ${slope.brittle}`);
        if (slope.preExisting && slope.preExisting.length) {
          parts.push(`pre-existing: ${slope.preExisting.join(", ")}`);
        }
        if (slope.note) parts.push(slope.note);
        slopeLines.push(`${slope.direction} — ${parts.join(" — ")}`);
      }
      sections.push({ title: "4. ROOF SLOPES", lines: slopeLines });

      const interiorLines: string[] = [];
      if (report.interior.leaks.length) {
        interiorLines.push(`Leaks: ${report.interior.leaks.join(", ")}`);
      }
      if (report.interior.overallCondition) {
        interiorLines.push(`Overall condition: ${report.interior.overallCondition}`);
      }
      if (report.interior.recommendedAction) {
        interiorLines.push(`Recommended action: ${report.interior.recommendedAction}`);
      }
      sections.push({ title: "5. INTERIOR & RECOMMENDATION", lines: interiorLines });
    }

    const photoRows = await env.DB.prepare(
      "SELECT id, slot, item_key, item_label, elevation, severity, byte_size, width, height, components, created_at FROM property_photos WHERE property_id = ? AND created_by = ? ORDER BY created_at ASC, id ASC"
    )
      .bind(propertyId, user)
      .all();
    const rows = ((photoRows.results ?? []) as Array<{
      id: string;
      slot: string;
      item_key: string | null;
      item_label: string | null;
      elevation: string | null;
      severity: string | null;
      byte_size: number | null;
      width: number | null;
      height: number | null;
      components: number | null;
      created_at: string;
    }>);

    const slotOrder = new Map<string, number>();
    PHOTO_SLOTS.forEach((slot, idx) => {
      const key = typeof slot === "string" ? slot : (slot as { key: string }).key;
      slotOrder.set(key, idx);
    });

    const sortedRows = [...rows].sort((a, b) => {
      const ai = slotOrder.get(a.slot) ?? 999;
      const bi = slotOrder.get(b.slot) ?? 999;
      if (ai !== bi) return ai - bi;
      const at = a.created_at || "";
      const bt = b.created_at || "";
      if (at !== bt) return at < bt ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const EMBED_CAP = 24_000_000;
    let embeddedBytes = 0;
    let embedded = 0;
    let omitted = 0;

    const groupMap = new Map<string, { slotLabel: string; photos: PacketPhoto[] }>();

    for (let i = 0; i < sortedRows.length; i++) {
      const row = sortedRows[i];
      const size = row.byte_size ?? 0;
      if (embeddedBytes + size > EMBED_CAP) {
        omitted += sortedRows.length - i;
        break;
      }
      if (row.width == null || row.height == null || row.components == null) {
        omitted++;
        continue;
      }

      const blobRow = await env.DB.prepare(
        "SELECT image_blob FROM property_photos WHERE id = ? AND created_by = ?"
      )
        .bind(row.id, user)
        .first();
      if (!blobRow || !blobRow.image_blob) {
        omitted++;
        continue;
      }

      const bytes = new Uint8Array(blobRow.image_blob as ArrayBuffer);

      embeddedBytes += bytes.length;
      embedded++;

      const caption =
        photoDisplayLabel({
          slot: row.slot,
          itemLabel: row.item_label,
          elevation: row.elevation,
          severity: row.severity,
        }) +
        " — " +
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York",
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }).format(new Date(row.created_at));

      let group = groupMap.get(row.slot);
      if (!group) {
        group = { slotLabel: slotLabel(row.slot), photos: [] };
        groupMap.set(row.slot, group);
      }
      group.photos.push({ bytes, width: row.width, height: row.height, components: row.components, caption });
    }

    const photoGroups = Array.from(groupMap.values());

    let logo: Uint8Array | undefined;
    let logoDims: { width: number; height: number } | undefined;
    try {
      const res = await fetch(new URL("/roofmax-logo-brand.jpg", request.url), {
        cf: { cacheTtl: 86400 },
      } as RequestInit);
      if (res.ok) {
        const b = new Uint8Array(await res.arrayBuffer());
        const d = validateJpegPhoto(b);
        if (d) {
          logo = b;
          logoDims = d;
        }
      }
    } catch {
      // ignore logo failures
    }

    const generatedLine =
      "Generated " +
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date()) +
      " ET";

    try {
      await addActivity({
        user,
        propertyId,
        customerId: property.customerId || null,
        type: "ADJUSTER_PACKET_GENERATED",
        description: `Adjuster packet generated (${embedded} photos${omitted ? `, ${omitted} omitted` : ""})`,
      });
    } catch {
      // ignore activity failures
    }

    const pdf = buildPacketPdf({
      title: "INSURANCE CLAIM — ADJUSTER PACKET",
      generatedLine,
      claimRows,
      sections,
      emptyReport: empty,
      photoGroups,
      omittedCount: omitted,
      logo,
      logoWidth: logoDims?.width,
      logoHeight: logoDims?.height,
    });

    return new NextResponse(pdf as BodyInit, {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="RoofMax-Adjuster-Packet-${cleanText(property.propertyAddress, 40).replace(/[^A-Za-z0-9]+/g, "-")}.pdf"`,
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "The adjuster packet could not be generated." },
      { status: 500 }
    );
  }
}
