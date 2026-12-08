import { NextRequest, NextResponse } from "next/server";
import { addActivity } from "../crm-utils";

const clean = (value: unknown, limit = 300) => String(value || "").replace(/[^\x20-\x7E]/g, "-").slice(0, limit);
const pdfEscape = (value: string) => value.replace(/([\\()])/g, "\\$1");
const wrap = (value: unknown, width = 64) => {
  const words = clean(value, 1800).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
};

const BLUE = "0.078 0.031 0.937";
const YELLOW = "0.969 0.878 0.278";
const INK = "0.075 0.082 0.145";
const MUTED = "0.39 0.42 0.50";
const PALE = "0.955 0.958 0.985";

function text(value: unknown, x: number, y: number, size = 10, bold = false, color = INK) {
  return `BT ${color} rg /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${pdfEscape(clean(value, 500))}) Tj ET`;
}

function rect(x: number, y: number, width: number, height: number, color: string) {
  return `${color} rg ${x} ${y} ${width} ${height} re f`;
}

export function buildPdf(data: any, logo?: Uint8Array) {
  const commands: string[] = [];
  commands.push(rect(0, 680, 612, 112, BLUE));
  if (logo?.length) commands.push("q 215 0 0 97 28 695 cm /Logo Do Q");
  else {
    commands.push(text("ROOF", 34, 731, 28, true, YELLOW));
    commands.push(text("MAX", 118, 731, 28, true, "1 1 1"));
  }
  commands.push(text("FERNANDO GUERRERO", 407, 752, 10, true, "1 1 1"));
  commands.push(text("Business Development", 423, 737, 8, false, "1 1 1"));
  commands.push(text("(470) 900-0036", 429, 717, 12, true, YELLOW));
  commands.push(text("roofmaxusa.com", 445, 701, 8, false, "1 1 1"));

  commands.push(text("ROOF REPLACEMENT PROPOSAL", 38, 650, 9, true, BLUE));
  wrap(data.propertyAddress, 56).slice(0, 2).forEach((line, index) => commands.push(text(line, 38, 622 - index * 20, 17, true)));

  commands.push(rect(38, 514, 536, 78, PALE));
  commands.push(text("PREPARED FOR", 52, 571, 7, true, BLUE));
  commands.push(text(data.customerName || "Customer", 52, 552, 11, true));
  let customerY = 537;
  if (data.attentionName) { commands.push(text(`Attn: ${data.attentionName}`, 52, customerY, 8, false, MUTED)); customerY -= 12; }
  if (data.customerEmail) commands.push(text(data.customerEmail, 52, customerY, 8, false, MUTED));
  if (data.customerPhone) commands.push(text(data.customerPhone, 52, customerY - 12, 8, false, MUTED));
  commands.push(text("ROOFING SYSTEM", 244, 571, 7, true, BLUE));
  wrap(data.roofingSystem || "GAF Architectural Roof Replacement", 29).slice(0, 2).forEach((line, index) => commands.push(text(line, 244, 552 - index * 13, 9, true)));
  commands.push(text("GAF architectural lifetime shingles", 244, 526, 7, false, MUTED));
  commands.push(text("PROPOSAL DATE", 448, 571, 7, true, BLUE));
  commands.push(text(new Date().toLocaleDateString("en-US"), 448, 552, 10, true));
  commands.push(text(`Estimate #${clean(data.id, 8).toUpperCase() || "DRAFT"}`, 448, 535, 8, false, MUTED));

commands.push(text("SCOPE OF WORK", 38, 483, 13, true));
  const allScope = Array.isArray(data.scope) ? data.scope : [];
  const scope = allScope.slice(0, 12);
  scope.forEach((item: string, index: number) => {
    const column = index < 6 ? 0 : 1;
    const row = index % 6;
    const x = column ? 316 : 38;
    const y = 457 - row * 25;
    commands.push(text(String(index + 1).padStart(2, "0"), x, y, 7, true, BLUE));
    wrap(item, 43).slice(0, 2).forEach((line, lineIndex) => commands.push(text(line, x + 22, y - lineIndex * 10, 7.5, false)));
  });
  const extraStreams: string[] = [];
  const extra = allScope.slice(12);
  for (let start = 0; start < extra.length; start += 12) {
    const pageCommands: string[] = [];
    pageCommands.push(rect(0, 680, 612, 112, BLUE));
    pageCommands.push(text("SCOPE OF WORK (CONTINUED)", 38, 731, 15, true, "1 1 1"));
    pageCommands.push(text("ROOFMAX USA", 38, 706, 9, true, YELLOW));
    extra.slice(start, start + 12).forEach((item: string, i: number) => {
      const n = 12 + start + i;
      const y = 640 - i * 25;
      pageCommands.push(text(String(n + 1).padStart(2, "0"), 38, y, 7, true, BLUE));
      wrap(item, 100).slice(0, 2).forEach((line, lineIndex) => pageCommands.push(text(line, 60, y - lineIndex * 10, 7.5, false)));
    });
    pageCommands.push(text("ROOFMAX USA", 38, 38, 8, true, BLUE));
    pageCommands.push(text("(470) 900-0036  |  info@roofmaxusa.com  |  www.roofmaxusa.com", 258, 38, 7, false, MUTED));
    extraStreams.push(pageCommands.join("\n"));
  }

  commands.push(rect(38, 247, 536, 64, PALE));
  commands.push(rect(38, 247, 4, 64, YELLOW));
  commands.push(text("WARRANTY & PROTECTION", 54, 289, 10, true, BLUE));
  wrap("Applicable GAF manufacturer protection and RoofMax USA workmanship coverage are included. Final warranty registration and terms will be provided at project completion.", 94).slice(0, 3).forEach((line, index) => commands.push(text(line, 54, 272 - index * 11, 7.5, false, MUTED)));

  if (data.notes) {
    commands.push(text("PROJECT NOTES", 38, 224, 9, true, BLUE));
    wrap(data.notes, 105).slice(0, 3).forEach((line, index) => commands.push(text(line, 38, 209 - index * 10, 7.5, false, MUTED)));
  }

  commands.push(rect(38, 84, 536, 88, BLUE));
  commands.push(text("TOTAL ROOF REPLACEMENT PRICE", 183, 147, 9, true, "1 1 1"));
  commands.push(text(`$${Number(data.finalSellingPrice || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 204, 108, 28, true, YELLOW));
  commands.push(text("Approved project price - payment schedule provided with contract", 166, 93, 7, false, "1 1 1"));
  commands.push(text("This proposal is subject to final contract terms, site conditions, required permits, and owner authorization for hidden deck damage.", 38, 57, 6.5, false, MUTED));
  commands.push(text("ROOFMAX USA", 38, 38, 8, true, BLUE));
  commands.push(text("(470) 900-0036  |  info@roofmaxusa.com  |  www.roofmaxusa.com", 258, 38, 7, false, MUTED));

const pageStreams = [commands.join("\n"), ...extraStreams];
  const streams = pageStreams.map(s => new TextEncoder().encode(s));
  const objects: Array<string | Uint8Array> = ["", "<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
  const logoId = logo?.length ? 5 : 0;
  if (logoId) objects.push(logo!);
  const logoResource = logoId ? ` /XObject << /Logo ${logoId} 0 R >>` : "";
  const pageIds: number[] = [];
  const streamIds = new Set<number>();
  streams.forEach((stream, pageIndex) => {
    const pageId = objects.length;
    pageIds.push(pageId);
    const resources = pageIndex === 0
      ? `<< /Font << /F1 3 0 R /F2 4 0 R >>${logoResource} >>`
      : `<< /Font << /F1 3 0 R /F2 4 0 R >> >>`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources ${resources} /Contents ${pageId + 1} 0 R >>`);
    streamIds.add(pageId + 1);
    objects.push(stream);
  });
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets = new Array(objects.length).fill(0);
  let length = 0;
  const append = (chunk: string | Uint8Array) => { const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk; chunks.push(bytes); length += bytes.length; };
  append("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  for (let index = 1; index < objects.length; index++) {
    offsets[index] = length;
    append(`${index} 0 obj\n`);
    const object = objects[index];
    if (index === logoId && object instanceof Uint8Array) {
      append(`<< /Type /XObject /Subtype /Image /Width 824 /Height 373 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${object.length} >>\nstream\n`);
      append(object);
      append("\nendstream\n");
    } else if (streamIds.has(index) && object instanceof Uint8Array) {
      append(`<< /Length ${object.length} >>\nstream\n`);
      append(object);
      append("\nendstream\n");
    } else append(String(object));
    append("\nendobj\n");
  }
  const xref = length;
  append(`xref\n0 ${objects.length}\n0000000000 65535 f \n`);
  for (let index = 1; index < objects.length; index++) append(`${String(offsets[index]).padStart(10, "0")} 00000 n \n`);
  append(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const output = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) { output.set(chunk, cursor); cursor += chunk.length; }
  return output;
}

export async function POST(request: NextRequest) {
  try {
    const data = await request.json() as any;
    if (!data?.propertyAddress || !data?.customerName || !Number.isFinite(Number(data.finalSellingPrice))) return NextResponse.json({ error: "A saved estimate is required." }, { status: 400 });
    let logo: Uint8Array | undefined;
    try {
      const response = await fetch(new URL("/roofmax-logo-brand.jpg", request.url), { cf: { cacheTtl: 86400 } } as RequestInit);
      if (response.ok) logo = new Uint8Array(await response.arrayBuffer());
    } catch { /* The PDF still has a vector wordmark fallback. */ }
    const user = request.headers.get("oai-authenticated-user-id");
    if (user && data.propertyId) await addActivity({ user, propertyId: data.propertyId, customerId: data.customerId, estimateId: data.id, type: "PROPOSAL_GENERATED", description: "Customer proposal PDF generated" });
    return new NextResponse(buildPdf(data, logo), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="RoofMax-Proposal-${clean(data.propertyAddress, 40).replace(/[^A-Za-z0-9]+/g, "-")}.pdf"`, "cache-control": "no-store" } });
  } catch { return NextResponse.json({ error: "The proposal PDF could not be generated." }, { status: 500 }); }
}
