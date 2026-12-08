export const PHOTO_SLOTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "front-elevation", label: "FRONT ELEVATION" },
  { key: "right-elevation", label: "RIGHT ELEVATION" },
  { key: "rear-elevation", label: "REAR ELEVATION" },
  { key: "left-elevation", label: "LEFT ELEVATION" },
  { key: "roof-planes", label: "ROOF SLOPES / PLANES" },
  { key: "damage-closeups", label: "DAMAGE CLOSE-UPS" },
  { key: "ridge-valleys", label: "RIDGE, VALLEYS & TRANSITIONS" },
  { key: "penetrations", label: "PENETRATIONS & FLASHINGS" },
  { key: "eaves-gutters", label: "EAVES, GUTTERS & PORCH UNDERSIDE" },
  { key: "interior-stains", label: "INTERIOR LEAK / CEILING STAIN" },
  { key: "staging-area", label: "DRIVEWAY / STAGING AREA" },
  { key: "attic", label: "ATTIC INSPECTION" },
];

export const PHOTO_SLOT_KEYS: readonly string[] = PHOTO_SLOTS.map((s) => s.key);

export function slotLabel(key: string): string {
  for (const s of PHOTO_SLOTS) {
    if (s.key === key) return s.label;
  }
  return key;
}

export const ELEVATION_TO_SLOT: Record<string, string> = {
  Front: "front-elevation",
  Right: "right-elevation",
  Rear: "rear-elevation",
  Left: "left-elevation",
};

export const QD_FLAG_LABELS: Record<string, string> = {
  gutters: "GUTTERS",
  "ac-condenser": "A/C CONDENSER",
  siding: "SIDING",
  fence: "FENCE / DECK / PATIO",
};

export function photoDisplayLabel(photo: {
  slot: string;
  itemLabel?: string | null;
  elevation?: string | null;
  severity?: string | null;
}): string {
  const parts: string[] = [];
  const elev = typeof photo.elevation === "string" ? photo.elevation.trim() : "";
  const item = typeof photo.itemLabel === "string" ? photo.itemLabel.trim() : "";
  const sev = typeof photo.severity === "string" ? photo.severity.trim() : "";
  if (elev) parts.push(elev);
  if (item) parts.push(item);
  if (sev) parts.push(sev);
  if (parts.length === 0) parts.push(slotLabel(photo.slot));
  return "[" + parts.join(" \u2014 ") + "]";
}

export function validateJpegPhoto(
  bytes: Uint8Array
): { width: number; height: number; components: number } | null {
  try {
    if (!bytes || bytes.length < 4) return null;
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

    let offset = 2;
    let sof: { width: number; height: number; components: number } | null = null;
    const len = bytes.length;

    while (offset < len) {
      if (bytes[offset] !== 0xff) return null;
      // skip fill bytes
      while (offset < len && bytes[offset] === 0xff) offset++;
      if (offset >= len) return null;
      const marker = bytes[offset];
      offset++;
      if (marker === 0x00 || marker === 0xff) return null;

      const standalone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9);
      if (standalone) {
        continue;
      }

      if (offset + 2 > len) return null;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2) return null;
      if (offset + segLen > len) return null;

      const segStart = offset;
      const segEnd = offset + segLen;

      if (marker === 0xc0 || marker === 0xc2) {
        if (sof) return null;
        const need = 1 + 2 + 2 + 1;
        if (segLen - 2 < need) return null;
        const p = segStart + 2;
        const precision = bytes[p];
        const height = (bytes[p + 1] << 8) | bytes[p + 2];
        const width = (bytes[p + 3] << 8) | bytes[p + 4];
        const components = bytes[p + 5];
        if (precision !== 8) return null;
        if (components !== 1 && components !== 3) return null;
        if (width < 16 || width > 8000) return null;
        if (height < 16 || height > 8000) return null;
        sof = { width, height, components };
      } else if (marker === 0xda) {
        if (!sof) return null;
        const sosEnd = segEnd;
        let scan = sosEnd;
        let eoi = -1;
        while (scan + 1 < len) {
          if (bytes[scan] === 0xff && bytes[scan + 1] === 0xd9) {
            eoi = scan;
            break;
          }
          scan++;
        }
        if (eoi < 0) return null;
        if (eoi !== len - 2) return null;
        if (eoi - sosEnd < 64) return null;
        return { width: sof.width, height: sof.height, components: sof.components };
      }

      offset = segEnd;
    }

    return null;
  } catch {
    return null;
  }
}

export interface PropertySpecs {
  material: string | null;
  shape: string | null;
  pipeBoots: { p15: number; p2: number; p3: number; p4: number; total: number } | null;
  chimney: { material: string | null; flashingScope: string | null; cricket: string | null } | null;
  tearOffLayers: string | null;
  decking: { type: string | null; condition: string | null } | null;
  exposed: { porch: boolean; sunroom: boolean; sqft: number | null; material: string | null };
  shortFastenersRequired: boolean;
}

function coerceNumber(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function coerceCount(v: any): number | null {
  const n = coerceNumber(v);
  if (n === null) return null;
  return n < 0 ? 0 : n;
}

function trimmedOrNull(v: any): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

function boolish(v: any): boolean {
  return v === 1 || v === true;
}

export function buildPropertySpecs(property: any): PropertySpecs {
  const p = property && typeof property === "object" ? property : {};

  const rawMaterial = trimmedOrNull(p.roofType);
  const material = rawMaterial && rawMaterial !== "Unknown" ? rawMaterial : null;
  const rawShape = trimmedOrNull(p.roofShape);
  const shape = rawShape && rawShape !== "Unknown" ? rawShape : null;

  const pb15 = coerceCount(p.pipeBoots15);
  const pb2 = coerceCount(p.pipeBoots2);
  const pb3 = coerceCount(p.pipeBoots3);
  const pb4 = coerceCount(p.pipeBoots4);
  let pipeBoots: PropertySpecs["pipeBoots"] = null;
  if (pb15 !== null || pb2 !== null || pb3 !== null || pb4 !== null) {
    const p15 = pb15 ?? 0;
    const p2 = pb2 ?? 0;
    const p3 = pb3 ?? 0;
    const p4 = pb4 ?? 0;
    pipeBoots = { p15, p2, p3, p4, total: p15 + p2 + p3 + p4 };
  }

  let chimney: PropertySpecs["chimney"] = null;
  if (boolish(p.chimneyPresent)) {
    chimney = {
      material: trimmedOrNull(p.chimneyMaterial),
      flashingScope: trimmedOrNull(p.chimneyFlashingScope),
      cricket: trimmedOrNull(p.chimneyCricket),
    };
  }

  const tearOffLayers = trimmedOrNull(p.tearOffLayers);

  let decking: PropertySpecs["decking"] = null;
  const deckingType = trimmedOrNull(p.deckingType);
  const deckingCondition = trimmedOrNull(p.deckingCondition);
  if (deckingType !== null || deckingCondition !== null) {
    decking = { type: deckingType, condition: deckingCondition };
  }

  const porch = boolish(p.porchExposedDecking);
  const sunroom = boolish(p.sunroomExposedDecking);
  const sqftRaw = coerceNumber(p.exposedDeckingSqft);
  const sqft = sqftRaw !== null && sqftRaw > 0 ? sqftRaw : null;
  const exposedMaterial = trimmedOrNull(p.exposedDeckingMaterial);

  return {
    material,
    shape,
    pipeBoots,
    chimney,
    tearOffLayers,
    decking,
    exposed: { porch, sunroom, sqft, material: exposedMaterial },
    shortFastenersRequired: porch || sunroom,
  };
}

const WRAP_LIMIT = 43;

function wrapSimulateFits(line: string): boolean {
  const words = line.split(/\s+/).filter(Boolean);
  const outLines: string[] = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? cur + " " + word : word;
    if (next.length > WRAP_LIMIT && cur) {
      outLines.push(cur);
      cur = word;
    } else {
      cur = next;
    }
  }
  if (cur) outLines.push(cur);
  return outLines.length <= 2;
}

function splitLongTokens(line: string): string {
  const tokens = line.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const tok of tokens) {
    if (tok.length > 40) {
      let i = 0;
      while (i < tok.length) {
        out.push(tok.slice(i, i + 40));
        i += 40;
      }
    } else {
      out.push(tok);
    }
  }
  return out.join(" ");
}

function splitToFit(line: string): string[] {
  const words = line.split(/\s+/).filter(Boolean);
  const result: string[] = [];
  let i = 0;
  while (i < words.length) {
    let bestJ = -1;
    // try longest prefix that fits
    for (let j = words.length; j > i; j--) {
      const candidate = words.slice(i, j).join(" ");
      if (wrapSimulateFits(candidate)) {
        bestJ = j;
        break;
      }
    }
    if (bestJ === -1) {
      // single word too long (formal guard): truncate
      let single = words[i];
      if (single.length > 86) single = single.slice(0, 83) + "...";
      result.push(single);
      i++;
    } else {
      result.push(words.slice(i, bestJ).join(" "));
      i = bestJ;
    }
  }
  return result;
}

function buildLines(specs: PropertySpecs, shortIncludeMaterial: boolean, shortIncludeSqft: boolean): string[] {
  const lines: string[] = [];

  if (specs.material || specs.shape) {
    const parts: string[] = [];
    if (specs.material) parts.push(specs.material);
    if (specs.shape) parts.push(specs.shape);
    lines.push("Existing roof: " + parts.join(" \u00b7 "));
  }

  if (specs.pipeBoots && specs.pipeBoots.total > 0) {
    const pb = specs.pipeBoots;
    const parts: string[] = [];
    if (pb.p15 > 0) parts.push(`${pb.p15}\u00d7 1.5"`);
    if (pb.p2 > 0) parts.push(`${pb.p2}\u00d7 2"`);
    if (pb.p3 > 0) parts.push(`${pb.p3}\u00d7 3"`);
    if (pb.p4 > 0) parts.push(`${pb.p4}\u00d7 4"`);
    lines.push(`Pipe boots: ${pb.total} total (${parts.join(", ")})`);
  }

  if (specs.chimney) {
    const c = specs.chimney;
    if (c.material || c.flashingScope || c.cricket) {
      let s = "Chimney:";
      if (c.material) s += " " + c.material;
      if (c.flashingScope) s += " \u2014 flashing: " + c.flashingScope;
      if (c.cricket) s += ", cricket: " + c.cricket;
      lines.push(s);
    }
  }

  if (specs.tearOffLayers) {
    lines.push("Tear-off: " + specs.tearOffLayers);
  }

  if (specs.decking && (specs.decking.type || specs.decking.condition)) {
    const dparts = [specs.decking.type, specs.decking.condition].filter(Boolean) as string[];
    lines.push("Decking: " + dparts.join(" \u2014 "));
  }

  if (specs.shortFastenersRequired) {
    const ex = specs.exposed;
    const where = ex.porch && ex.sunroom ? "Porch + Sunroom" : ex.porch ? "Porch" : "Sunroom";
    let line = "SHORT FASTENERS REQUIRED \u2014 exposed decking at " + where;
    const extras: string[] = [];
    if (shortIncludeSqft && ex.sqft) {
      extras.push(`${ex.sqft.toLocaleString("en-US")} sq ft`);
    }
    if (shortIncludeMaterial && ex.material) {
      extras.push(ex.material);
    }
    if (extras.length > 0) {
      line += " (" + extras.join(", ") + ")";
    }
    lines.push(line);
  }

  return lines;
}

function finalizeLines(rawLines: string[]): string[] {
  const tokenSplit = rawLines.map((l) => splitLongTokens(l));
  const out: string[] = [];
  for (const line of tokenSplit) {
    if (wrapSimulateFits(line)) {
      out.push(line);
    } else {
      const pieces = splitToFit(line);
      for (const piece of pieces) out.push(piece);
    }
  }
  return out;
}

export function specScopeLines(specs: PropertySpecs): string[] {
  // First attempt: include material and sqft
  let result = finalizeLines(buildLines(specs, true, true));
  if (result.length <= 10) return result;

  // Second attempt: drop material
  result = finalizeLines(buildLines(specs, false, true));
  if (result.length <= 10) return result;

  // Third attempt: drop material and sqft
  result = finalizeLines(buildLines(specs, false, false));
  if (result.length <= 10) return result;

  return result.slice(0, 10);
}
