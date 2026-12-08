import { desc, eq } from "drizzle-orm";
import { ensureCrmSchema, getDb } from "../../db";
import { activities, customerEmails, customerPhones, customers, properties } from "../../db/schema";

export const OWNERSHIP_TYPES = ["Owner-Occupied", "Rental", "For Sale", "Investor-Owned", "Vacant", "Unknown"] as const;
export const ROOFING_OPPORTUNITIES = ["Repair", "Full Roof Replacement", "Inspection Only", "Clean / Maintenance", "No Need", "Unknown"] as const;
export const SALES_TYPES = ["Retail", "Insurance", "Unknown"] as const;
export const CANVASS_SERVICE_TO_OPPORTUNITY: Record<string, string> = { "re-roof": "Full Roof Replacement", "repair": "Repair", "clean": "Clean / Maintenance", "no-need": "No Need" };
export function opportunityForCanvassService(service: unknown): string | null { if (typeof service !== "string") return null; return CANVASS_SERVICE_TO_OPPORTUNITY[service] ?? null; }
export const ROOF_MATERIALS = ["Architectural / Dimensional Shingle", "3-Tab Shingle", "Luxury / Designer Shingle", "Metal — Standing Seam (Concealed Fastener)", "Metal — Exposed Fastener (5V Crimp / R-Panel / Corrugated)", "Metal — Stone-Coated Steel", "Flat / Low-Slope — TPO", "Flat / Low-Slope — Modified Bitumen (Mod Bit)", "Flat / Low-Slope — EPDM (Rubber)", "Flat / Low-Slope — Built-Up (BUR / Tar & Gravel)", "Wood Shake / Wood Shingle", "Slate / Synthetic Slate", "Tile (Clay / Concrete)", "Mixed / Multiple Roof Types"] as const;
export const ROOF_TYPE_VALUES = [...ROOF_MATERIALS, "Architectural shingle", "Three-tab shingle", "Metal", "Tile", "Flat / low slope", "Other", "Unknown"] as const;
export function materialFromRoofingSystem(system: unknown): string | null {
  if (typeof system !== "string") return null;
  const value = system.toLowerCase();
  if (value.includes("standing seam")) return "Metal — Standing Seam (Concealed Fastener)";
  if (value.includes("stone-coated") || value.includes("stone coated")) return "Metal — Stone-Coated Steel";
  if (value.includes("exposed fastener") || value.includes("5v") || value.includes("r-panel") || value.includes("corrugated")) return "Metal — Exposed Fastener (5V Crimp / R-Panel / Corrugated)";
  if (value.includes("tpo")) return "Flat / Low-Slope — TPO";
  if (value.includes("modified bitumen") || value.includes("mod bit")) return "Flat / Low-Slope — Modified Bitumen (Mod Bit)";
  if (value.includes("epdm")) return "Flat / Low-Slope — EPDM (Rubber)";
  if (value.includes("built-up") || value.includes("built up") || value.includes("tar & gravel") || value.includes("tar and gravel")) return "Flat / Low-Slope — Built-Up (BUR / Tar & Gravel)";
  if (value.includes("luxury") || value.includes("designer")) return "Luxury / Designer Shingle";
  if (value.includes("3-tab") || value.includes("three-tab") || value.includes("three tab")) return "3-Tab Shingle";
  if (value.includes("architectural") || value.includes("dimensional")) return "Architectural / Dimensional Shingle";
  if (value.includes("wood shake") || value.includes("wood shingle") || value.includes("cedar shake")) return "Wood Shake / Wood Shingle";
  if (value.includes("slate")) return "Slate / Synthetic Slate";
  if (value.includes("tile")) return "Tile (Clay / Concrete)";
  return null;
}
export const LEAD_STATUSES = ["New", "Contacted", "Meeting Planned", "Inspection Scheduled", "Proposal", "Installation Scheduled", "Won", "Lost", "Follow-Up", "Follow-Up Done", "Inactive"] as const;

export const TEAR_OFF_LAYERS = ["1 Layer", "2 Layers", "3+ Layers", "Unknown"] as const;
export const DECKING_TYPES = ["OSB", "Plywood", "1x6 / 1x8 Plank", "Skip / Spaced Sheathing", "Unknown"] as const;
export const DECKING_CONDITIONS = ["Solid", "Soft Spots", "Needs Full Resheet", "Unknown"] as const;
export const EXPOSED_DECKING_MATERIALS = ["1x6 / 1x8 Tongue & Groove (3/4\" wood)", "1/2\" Plywood / OSB", "5/8\"+ Plywood / OSB", "Beadboard / Unknown"] as const;
export const CHIMNEY_MATERIALS = ["Brick / Masonry", "Framed / Siding Chase", "Stone / Stucco"] as const;
export const CHIMNEY_FLASHING_SCOPES = ["Good — Reuse", "Replace Step & Counterflashing", "Needs Masonry Reglet Cut-In"] as const;
export const CHIMNEY_CRICKETS = ["Yes", "No — Not Needed (<30\" wide)", "No — Required (>30\" wide)"] as const;
export const LEAK_LOCATIONS = ["Living / Family Room", "Kitchen", "Master Bedroom", "Other Bedroom", "Bathroom", "Hallway / Foyer", "Dining Room", "Garage / Carport", "Porch / Sunroom", "Closet / Laundry / Utility", "Attic Only (No Ceiling Stain)", "Multiple / Unknown"] as const;
export const LEAK_STATUSES = ["Active Drip (Emergency)", "Old / Dry Stain", "Unsure"] as const;
export const LEAK_SEVERITIES = ["Minor Ceiling Stain", "Active Water Intrusion", "Sagging Drywall / Soft Decking"] as const;
export const CLAIM_STATUSES = ["Not Filed Yet", "Claim Filed", "Inspection Scheduled", "Inspected — Awaiting Scope", "Scope Received", "Approved", "Supplement Pending", "Denied", "Closed / Paid"] as const;
export const STORM_TYPES = ["Hail", "Wind", "Hail & Wind", "Fallen Tree / Debris", "Other"] as const;
export const POLICY_TYPES = ["RCV (Replacement Cost)", "ACV Only / Roof Payment Schedule", "Unknown"] as const;
export const ROOF_SHAPES = ["Gable", "Hip", "Complex / Mixed", "Flat / Low-Slope", "Mansard / Gambrel", "Unknown"] as const;
export const VENTILATION_OPTIONS = ["Ridge Vent", "Box / Turtle Vents", "Turbines / Whirlybirds", "Power Attic Fan", "Solar Fan", "Gable Vent", "Soffit Vents"] as const;
export const SKYLIGHT_ACTIONS = ["Re-flash Only", "Replace Unit", "Curb-Mount", "Deck-Mount"] as const;
export const GUTTER_SIZES = ["5\"", "6\"", "None"] as const;
export const GUTTER_CONDITIONS = ["Good", "Replace", "Re-secure"] as const;
export const GUTTER_GUARDS = ["None", "Screen / Mesh", "Solid Helmet"] as const;
export const VALLEY_TYPES = ["Open Metal (W-Valley)", "Closed-Cut", "Woven", "Mixed"] as const;
export const DRIP_EDGE_COLORS = ["White", "Black", "Brown", "Mill", "Other"] as const;
export const STORIES_OPTIONS = ["1 Story", "1.5 Story", "2 Story", "3+ Story"] as const;
export const ACCESS_FLAGS = ["Locked Gate", "Dog on Property", "Steep / Narrow Driveway"] as const;

export const normalizeText = (value: unknown) => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const normalizeAddress = (value: unknown) => normalizeText(value).replace(/\b(street)\b/g, "st").replace(/\b(road)\b/g, "rd").replace(/\b(drive)\b/g, "dr").replace(/\b(avenue)\b/g, "ave").replace(/\b(lane)\b/g, "ln").replace(/\b(boulevard)\b/g, "blvd");
export const normalizePhone = (value: unknown) => String(value || "").replace(/\D/g, "").slice(-10);
export const normalizeEmail = (value: unknown) => String(value || "").trim().toLowerCase();

export function parseUsAddress(value: string) {
  const parts = value.split(",").map(part => part.trim()).filter(Boolean);
  const stateZip = parts.find(part => /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/i.test(part)) || "";
  const match = stateZip.match(/\b([A-Z]{2})\s+(\d{5}(?:-\d{4})?)\b/i);
  return { address: parts[0] || value, city: parts[1] || "", state: match?.[1]?.toUpperCase() || "", zip: match?.[2] || "" };
}

export function inferEntityType(name: string, provided?: string) {
  const explicit = String(provided || "").toLowerCase();
  const value = name.toLowerCase();
  if (explicit.includes("trust") || value.includes("trust")) return "Trust";
  if (explicit.includes("government")) return "Government";
  if (explicit.includes("partnership") || /\b(lp|llp)\b/.test(value)) return "Partnership";
  if (explicit.includes("llc") || /\bllc\b/.test(value)) return "LLC";
  if (explicit.includes("corporat") || /\b(inc|corp|corporation)\b/.test(value)) return "Corporation";
  if (name.trim()) return "Individual";
  return "Unknown";
}

export function investorSuggestion(ownerName: string, entityType: string, mailingAddress: string, propertyAddress: string) {
  const corporate = ["LLC", "Corporation", "Partnership", "Trust"].includes(entityType) || /\b(llc|inc|corp|corporation|partnership|lp|llp|trust)\b/i.test(ownerName);
  const absentee = Boolean(mailingAddress && normalizeAddress(mailingAddress) !== normalizeAddress(propertyAddress));
  return corporate || absentee ? { likely: true, reason: corporate ? "Corporate or trust ownership detected" : "Owner mailing address differs from the property" } : { likely: false, reason: "" };
}

export async function addActivity(input: { user: string; propertyId?: string | null; customerId?: string | null; estimateId?: string | null; type: string; description: string; metadata?: unknown }) {
  await ensureCrmSchema();
  await getDb().insert(activities).values({ id: crypto.randomUUID(), propertyId: input.propertyId || null, customerId: input.customerId || null, estimateId: input.estimateId || null, activityType: input.type, description: input.description, metadataJson: input.metadata ? JSON.stringify(input.metadata) : null, createdBy: input.user, createdAt: new Date().toISOString() });
}

export const DAMAGE_TYPES = ["Wind damage", "Hail damage", "Missing shingles"] as const;

export function normalizeDamageTypes(value: unknown): string[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const allowed = new Set<string>(DAMAGE_TYPES);
  const found = new Set<string>();
  for (const entry of parsed) {
    if (typeof entry === "string" && allowed.has(entry)) found.add(entry);
  }
  return DAMAGE_TYPES.filter(type => found.has(type));
}

export function normalizeLeakLocations(value: unknown): string[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const allowed = new Set<string>(LEAK_LOCATIONS);
  const found = new Set<string>();
  for (const entry of parsed) {
    if (typeof entry === "string" && allowed.has(entry)) found.add(entry);
  }
  return LEAK_LOCATIONS.filter(type => found.has(type));
}

function normalizeFromList(value: unknown, allowed: readonly string[]): string[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try { parsed = JSON.parse(value); } catch { return []; }
  }
  if (!Array.isArray(parsed)) return [];
  const allowedSet = new Set<string>(allowed);
  const found = new Set<string>();
  for (const entry of parsed) {
    if (typeof entry === "string" && allowedSet.has(entry)) found.add(entry);
  }
  return allowed.filter(option => found.has(option));
}

export function normalizeVentilation(value: unknown): string[] { return normalizeFromList(value, VENTILATION_OPTIONS); }
export function normalizeAccessFlags(value: unknown): string[] { return normalizeFromList(value, ACCESS_FLAGS); }

export function classifyRoofShape(segments: Array<{ pitchDegrees?: number | null; azimuthDegrees?: number | null; areaSqFt?: number | null }>): string | null {
  // Deterministic roof-shape guess from Google Solar segment geometry. Reads ONLY
  // segment pitch/azimuth/area; computes no measurement values. Returns null when
  // the evidence is ambiguous (null = leave the stored shape alone).
  if (!Array.isArray(segments)) return null;
  const considered: Array<{ area: number; pitch: number; azimuth: number }> = [];
  for (const segment of segments) {
    if (!segment) continue;
    const rawArea = segment.areaSqFt, rawPitch = segment.pitchDegrees, rawAzimuth = segment.azimuthDegrees;
    if (
      typeof rawArea !== "number" || !Number.isFinite(rawArea) ||
      typeof rawPitch !== "number" || !Number.isFinite(rawPitch) ||
      typeof rawAzimuth !== "number" || !Number.isFinite(rawAzimuth)
    ) continue;
    if (!(rawArea > 0)) continue;
    considered.push({ area: rawArea, pitch: rawPitch, azimuth: ((rawAzimuth % 360) + 360) % 360 });
  }
  if (!considered.length) return null;
  const total = considered.reduce((sum, s) => sum + s.area, 0);
  if (!(total > 0)) return null;
  const weightedPitch = considered.reduce((sum, s) => sum + s.pitch * s.area, 0) / total;
  if (weightedPitch < 8) return "Flat / Low-Slope";
  const significant = considered.filter(s => s.area >= 0.08 * total);
  if (significant.length < 2) return null;
  // Break the circle at the largest azimuth gap so clusters never split across 0/360.
  const sorted = [...significant].sort((a, b) => a.azimuth - b.azimuth);
  let startIndex = 0, largestGap = -1;
  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i].azimuth;
    const next = sorted[(i + 1) % sorted.length].azimuth + (i === sorted.length - 1 ? 360 : 0);
    const gap = next - current;
    if (gap > largestGap) { largestGap = gap; startIndex = (i + 1) % sorted.length; }
  }
  // Cluster: a segment joins the active cluster when its azimuth (unwrapped relative
  // to the cluster reference) is within 15 degrees of the cluster's area-weighted
  // running mean; otherwise it opens a new cluster.
  type Cluster = { ref: number; mean: number; area: number; weightSum: number; weightedSum: number };
  const rawClusters: Cluster[] = [];
  for (let k = 0; k < sorted.length; k++) {
    const seg = sorted[(startIndex + k) % sorted.length];
    const active = rawClusters[rawClusters.length - 1];
    if (!active) { rawClusters.push({ ref: seg.azimuth, mean: seg.azimuth, area: seg.area, weightSum: seg.area, weightedSum: seg.azimuth * seg.area }); continue; }
    let unwrapped = seg.azimuth;
    while (unwrapped <= active.ref - 180) unwrapped += 360;
    while (unwrapped > active.ref + 180) unwrapped -= 360;
    if (Math.abs(unwrapped - active.mean) <= 15) {
      active.weightedSum += unwrapped * seg.area;
      active.weightSum += seg.area;
      active.area += seg.area;
      active.mean = active.weightedSum / active.weightSum;
    } else {
      rawClusters.push({ ref: seg.azimuth, mean: seg.azimuth, area: seg.area, weightSum: seg.area, weightedSum: seg.azimuth * seg.area });
    }
  }
  const clusters = rawClusters.map(c => ({ mean: ((c.mean % 360) + 360) % 360, area: c.area }));
  // Hip: exactly 4 clusters, each >= 10% of total, cyclic gaps all within 70-110 degrees.
  if (clusters.length === 4 && clusters.every(c => c.area >= 0.10 * total)) {
    const means = clusters.map(c => c.mean).sort((a, b) => a - b);
    let hip = true;
    for (let i = 0; i < 4; i++) {
      const gap = (means[(i + 1) % 4] + (i === 3 ? 360 : 0)) - means[i];
      if (gap < 70 || gap > 110) { hip = false; break; }
    }
    if (hip) return "Hip";
  }
  // Direction families: merge opposing clusters (means ~180 degrees apart, +/-20).
  const circDist = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const order = clusters.map((c, index) => ({ ...c, index })).sort((a, b) => b.area - a.area || a.mean - b.mean);
  const paired = new Set<number>();
  const families: Array<{ area: number; clusterCount: number }> = [];
  for (const cluster of order) {
    if (paired.has(cluster.index)) continue;
    let best: (typeof order)[number] | null = null, bestScore = Infinity;
    for (const candidate of order) {
      if (candidate.index === cluster.index || paired.has(candidate.index)) continue;
      const dist = circDist(cluster.mean, candidate.mean);
      if (Math.abs(dist - 180) > 20) continue;
      const score = Math.abs(dist - 180);
      if (score < bestScore || (score === bestScore && best !== null && (candidate.area > best.area || (candidate.area === best.area && candidate.mean < best.mean)))) { best = candidate; bestScore = score; }
    }
    if (best) { paired.add(cluster.index); paired.add(best.index); families.push({ area: cluster.area + best.area, clusterCount: 2 }); }
    else { paired.add(cluster.index); families.push({ area: cluster.area, clusterCount: 1 }); }
  }
  // Gable: ONE family formed by an opposing merge of >= 2 clusters covering >= 80%
  // of total area. A lone cluster (monopitch/shed) is never a Gable.
  if (families.length === 1 && families[0].clusterCount >= 2 && families[0].area >= 0.80 * total) return "Gable";
  if (clusters.length >= 3) return "Complex / Mixed";
  return null;
}
export async function loadPropertyDetail(id: string) {
  await ensureCrmSchema();
  const db = getDb();
  const [property] = await db.select().from(properties).where(eq(properties.id, id));
  if (!property) return null;
  const customer = property.customerId ? (await db.select().from(customers).where(eq(customers.id, property.customerId)))[0] || null : null;
  const phones = property.customerId ? await db.select().from(customerPhones).where(eq(customerPhones.customerId, property.customerId)) : [];
  const emails = property.customerId ? await db.select().from(customerEmails).where(eq(customerEmails.customerId, property.customerId)) : [];
  const history = await db.select().from(activities).where(eq(activities.propertyId, property.id)).orderBy(desc(activities.createdAt)).limit(50);
  return { property, customer, phones, emails, history, suggestion: customer ? investorSuggestion(customer.companyName || customer.displayName, customer.ownerEntityType, [customer.mailingAddress, customer.mailingCity, customer.mailingState, customer.mailingZip].filter(Boolean).join(", "), property.propertyAddress) : { likely: false, reason: "" } };
}
export const DAMAGE_PERILS = ["Hail", "Wind", "Tree / Impact", "Water Intrusion"] as const;
export const STORM_DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export const DAMAGE_ELEVATIONS = ["Front", "Right", "Rear", "Left"] as const;
export const DAMAGE_SEVERITIES = ["Light", "Moderate", "Severe"] as const;
export const DAMAGE_SCOPES = ["Ground Only (Canvass)", "Full Ladder Inspection", "Adjuster Meeting"] as const;
export const DAMAGE_ITEM_STATUSES = ["Undamaged", "Damaged", "N/A"] as const;
export const HAIL_SIZES = ["<1\"", "1\"", "1.25\"", "1.5\"", "1.75\"", "2\"+"] as const;
export const BRITTLE_RESULTS = ["Pass", "Fail — Mat Tearing", "Fail — Granule Loss", "Not Tested"] as const;
export const PRE_EXISTING_FLAGS = ["Blistering", "Mechanical / Footfall", "Age / Thermal Cracking", "Improper Install"] as const;
export const INTERIOR_LEAKS = ["None", "Ceiling Stain", "Active Drip", "Attic Decking"] as const;
export const OVERALL_CONDITIONS = ["Good", "Fair", "Poor / End of Life"] as const;
export const RECOMMENDED_ACTIONS = ["Full Replacement (Claim)", "Retail Re-Roof", "Repair", "Monitor / No Claim"] as const;
export const QUICK_DAMAGE_PERILS = ["Wind", "Hail"] as const;
export const QUICK_DAMAGE_FLAGS = ["gutters", "ac-condenser", "siding", "fence"] as const;

export const COLLATERAL_ITEMS: ReadonlyArray<{ key: string; label: string; types: readonly string[] }> = [
  { key: "siding", label: "SIDING", types: ["Cracks / Holes", "Dents", "Spatter", "Chips"] },
  { key: "window-screens", label: "WINDOW SCREENS & WRAPS", types: ["Torn Mesh", "Bent Beads", "Spatter"] },
  { key: "garage-door", label: "GARAGE DOOR", types: ["Dents", "Spatter"] },
  { key: "fence", label: "FENCE / DECK / PATIO", types: ["Spatter", "Blown Down", "Oxidation Stripped"] },
  { key: "outdoor-fixtures", label: "OUTDOOR FIXTURES / MAILBOX", types: ["Dents", "Cracked", "Missing"] },
];

export const SOFT_METAL_ITEMS: ReadonlyArray<{ key: string; label: string; types: readonly string[] }> = [
  { key: "gutters", label: "GUTTERS", types: ["Dents", "Spatter", "Crushed"] },
  { key: "downspouts", label: "DOWNSPOUTS", types: ["Dents", "Spatter", "Crushed"] },
  { key: "ac-condenser", label: "A/C CONDENSER", types: ["Fins Flattened", "Dents"] },
  { key: "vents", label: "ROOF VENTS (BOX / RIDGE)", types: ["Dents", "Spatter"] },
  { key: "drip-edge", label: "DRIP EDGE", types: ["Dents", "Bent"] },
  { key: "flashing-metals", label: "FLASHING METALS (BOOTS / FLUE / VALLEYS)", types: ["Dents", "Spatter"] },
  { key: "fascia-wrap", label: "FASCIA / ALUMINUM WRAP", types: ["Dents", "Spatter"] },
];

export interface DamageReportItem {
  key: string;
  status: string | null;
  elevations: string[];
  severity: string | null;
  types: string[];
  count: number | null;
  note: string;
}

export interface DamageSlope {
  direction: string;
  hits: number | null;
  hailSize: string | null;
  creased: number | null;
  missing: number | null;
  lifted: number | null;
  brittle: string | null;
  preExisting: string[];
  note: string;
}

export interface DamageReport {
  v: 1;
  storm: {
    perils: string[];
    missingShingles: boolean;
    direction: string | null;
    dateOfLoss: string | null;
    dateOfLossUnknown: boolean;
    scope: string | null;
  };
  collateral: DamageReportItem[];
  softMetals: DamageReportItem[];
  slopes: DamageSlope[];
  interior: {
    leaks: string[];
    overallCondition: string | null;
    recommendedAction: string | null;
  };
  photoCount: number;
  updatedAt: string | null;
}

export interface QuickDamage {
  perils: string[];
  missingShingles: boolean;
  flags: string[];
  photos: number | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function emptyItem(key: string): DamageReportItem {
  return {
    key,
    status: null,
    elevations: [],
    severity: null,
    types: [],
    count: null,
    note: "",
  };
}

function emptyCatalog(catalog: ReadonlyArray<{ key: string; types: readonly string[] }>): DamageReportItem[] {
  return catalog.map(entry => emptyItem(entry.key));
}

export function emptyDamageReport(): DamageReport {
  return {
    v: 1,
    storm: {
      perils: [],
      missingShingles: false,
      direction: null,
      dateOfLoss: null,
      dateOfLossUnknown: false,
      scope: null,
    },
    collateral: emptyCatalog(COLLATERAL_ITEMS),
    softMetals: emptyCatalog(SOFT_METAL_ITEMS),
    slopes: [],
    interior: {
      leaks: [],
      overallCondition: null,
      recommendedAction: null,
    },
    photoCount: 0,
    updatedAt: null,
  };
}

const INVALID = Symbol("invalid");
type FieldResult<T> = T | typeof INVALID;

function enumScalar(raw: unknown, list: readonly string[]): FieldResult<string | null> {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "string") return list.includes(raw) ? raw : null;
  return INVALID;
}

function listField(raw: unknown, list: readonly string[]): FieldResult<string[]> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return INVALID;
  const allowed = new Set<string>(list);
  const found = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === "string" && allowed.has(entry)) found.add(entry);
  }
  return list.filter(option => found.has(option));
}

function countField(raw: unknown, max: number): FieldResult<number | null> {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "boolean" || Array.isArray(raw) || typeof raw === "object") return INVALID;
  if (typeof raw !== "number" && typeof raw !== "string") return INVALID;
  if (typeof raw === "string" && raw.trim() === "") return null;
  if (typeof raw === "string" && !/^\d+(\.\d+)?$/.test(raw.trim())) return INVALID;
  const num = Number(raw);
  if (!Number.isFinite(num)) return INVALID;
  const rounded = Math.round(num);
  if (rounded < 0) return 0;
  if (rounded > max) return max;
  return rounded;
}

function boolField(raw: unknown): FieldResult<boolean> {
  if (raw === undefined || raw === null) return false;
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  return INVALID;
}

function noteField(raw: unknown): FieldResult<string> {
  if (raw === undefined || raw === null) return "";
  if (typeof raw === "string") return raw.trim().slice(0, 300);
  return INVALID;
}

export function normalizeDamageReport(value: unknown): DamageReport | null {
  if (!isPlainObject(value)) return null;
  let invalid = false;
  const check = <T,>(result: FieldResult<T>, fallback: T): T => {
    if (result === INVALID) {
      invalid = true;
      return fallback;
    }
    return result;
  };

  const base = emptyDamageReport();

  // storm
  let perils: string[] = [];
  let missingShingles = false;
  let direction: string | null = null;
  let scope: string | null = null;
  let dateOfLossUnknown = false;
  let dateOfLoss: string | null = null;
  const stormRaw = value.storm;
  if (stormRaw !== undefined) {
    if (!isPlainObject(stormRaw)) return null;
    perils = check(listField(stormRaw.perils, DAMAGE_PERILS), []);
    missingShingles = check(boolField(stormRaw.missingShingles), false);
    direction = check(enumScalar(stormRaw.direction, STORM_DIRECTIONS), null);
    scope = check(enumScalar(stormRaw.scope, DAMAGE_SCOPES), null);
    dateOfLossUnknown = check(boolField(stormRaw.dateOfLossUnknown), false);
    const rawDate = stormRaw.dateOfLoss;
    if (rawDate === undefined || rawDate === null) {
      dateOfLoss = null;
    } else if (typeof rawDate === "string") {
      const trimmed = rawDate.trim();
      if (trimmed === "") {
        dateOfLoss = null;
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        dateOfLoss = trimmed;
      } else {
        invalid = true;
        dateOfLoss = null;
      }
    } else {
      invalid = true;
      dateOfLoss = null;
    }
    if (dateOfLossUnknown) dateOfLoss = null;
  }

  // items
  const itemsSection = (
    sectionRaw: unknown,
    catalog: ReadonlyArray<{ key: string; types: readonly string[] }>,
  ): DamageReportItem[] => {
    const defaults = emptyCatalog(catalog);
    if (sectionRaw === undefined || sectionRaw === null) return defaults;
    if (!Array.isArray(sectionRaw)) {
      invalid = true;
      return defaults;
    }
    const catalogMap = new Map(catalog.map(entry => [entry.key, entry] as const));
    const seen = new Set<string>();
    const kept = new Map<string, Record<string, unknown>>();
    for (const entry of sectionRaw) {
      if (!isPlainObject(entry)) {
        invalid = true;
        continue;
      }
      const keyRaw = entry.key;
      if (typeof keyRaw !== "string") {
        invalid = true;
        continue;
      }
      if (!catalogMap.has(keyRaw)) continue;
      if (seen.has(keyRaw)) continue;
      seen.add(keyRaw);
      kept.set(keyRaw, entry);
    }
    const result: DamageReportItem[] = [];
    for (const catalogEntry of catalog) {
      const raw = kept.get(catalogEntry.key);
      if (!raw) {
        result.push(emptyItem(catalogEntry.key));
        continue;
      }
      const status = check(enumScalar(raw.status, DAMAGE_ITEM_STATUSES), null);
      const elevations = check(listField(raw.elevations, DAMAGE_ELEVATIONS), []);
      const severity = check(enumScalar(raw.severity, DAMAGE_SEVERITIES), null);
      const types = check(listField(raw.types, catalogEntry.types), []);
      const count = check(countField(raw.count, 99), null);
      const note = check(noteField(raw.note), "");
      result.push({
        key: catalogEntry.key,
        status,
        elevations,
        severity,
        types,
        count,
        note,
      });
    }
    return result;
  };

  const collateral = itemsSection(value.collateral, COLLATERAL_ITEMS);
  const softMetals = itemsSection(value.softMetals, SOFT_METAL_ITEMS);

  // slopes
  let slopes: DamageSlope[] = [];
  const slopesRaw = value.slopes;
  if (slopesRaw !== undefined && slopesRaw !== null) {
    if (!Array.isArray(slopesRaw)) {
      invalid = true;
    } else {
      const seenDirections = new Set<string>();
      for (const entry of slopesRaw) {
        if (!isPlainObject(entry)) {
          invalid = true;
          continue;
        }
        const dirRaw = entry.direction;
        if (typeof dirRaw !== "string" || !(STORM_DIRECTIONS as readonly string[]).includes(dirRaw)) {
          invalid = true;
          continue;
        }
        if (seenDirections.has(dirRaw)) continue;
        if (slopes.length >= 4) continue;
        seenDirections.add(dirRaw);
        const slope: DamageSlope = {
          direction: dirRaw,
          hits: check(countField(entry.hits, 99), null),
          hailSize: check(enumScalar(entry.hailSize, HAIL_SIZES), null),
          creased: check(countField(entry.creased, 99), null),
          missing: check(countField(entry.missing, 99), null),
          lifted: check(countField(entry.lifted, 99), null),
          brittle: check(enumScalar(entry.brittle, BRITTLE_RESULTS), null),
          preExisting: check(listField(entry.preExisting, PRE_EXISTING_FLAGS), []),
          note: check(noteField(entry.note), ""),
        };
        slopes.push(slope);
      }
    }
  }

  // interior
  let leaks: string[] = [];
  let overallCondition: string | null = null;
  let recommendedAction: string | null = null;
  const interiorRaw = value.interior;
  if (interiorRaw !== undefined) {
    if (!isPlainObject(interiorRaw)) {
      invalid = true;
    } else {
      leaks = check(listField(interiorRaw.leaks, INTERIOR_LEAKS), []);
      if (leaks.includes("None")) leaks = ["None"];
      overallCondition = check(enumScalar(interiorRaw.overallCondition, OVERALL_CONDITIONS), null);
      recommendedAction = check(enumScalar(interiorRaw.recommendedAction, RECOMMENDED_ACTIONS), null);
    }
  }

  // photoCount
  let photoCount = 0;
  const pcRaw = countField(value.photoCount, 999);
  if (pcRaw === INVALID) {
    invalid = true;
  } else if (pcRaw !== null) {
    photoCount = pcRaw;
  }

  if (invalid) return null;

  void base;
  return {
    v: 1,
    storm: {
      perils,
      missingShingles,
      direction,
      dateOfLoss,
      dateOfLossUnknown,
      scope,
    },
    collateral,
    softMetals,
    slopes,
    interior: {
      leaks,
      overallCondition,
      recommendedAction,
    },
    photoCount,
    updatedAt: new Date().toISOString(),
  };
}

export function isEmptyDamageReport(report: DamageReport): boolean {
  const s = report.storm;
  if (
    s.perils.length !== 0 ||
    s.missingShingles !== false ||
    s.direction !== null ||
    s.dateOfLoss !== null ||
    s.dateOfLossUnknown !== false ||
    s.scope !== null
  ) {
    return false;
  }
  const itemEmpty = (item: DamageReportItem): boolean =>
    item.status === null &&
    item.elevations.length === 0 &&
    item.severity === null &&
    item.types.length === 0 &&
    item.count === null &&
    item.note === "";
  if (!report.collateral.every(itemEmpty)) return false;
  if (!report.softMetals.every(itemEmpty)) return false;
  if (report.slopes.length !== 0) return false;
  if (
    report.interior.leaks.length !== 0 ||
    report.interior.overallCondition !== null ||
    report.interior.recommendedAction !== null
  ) {
    return false;
  }
  if (report.photoCount !== 0) return false;
  return true;
}

export function parseStoredDamageReport(raw: string | null | undefined): {
  report: DamageReport;
  malformed: boolean;
  unsupported: boolean;
} {
  if (raw === null || raw === undefined) {
    return { report: emptyDamageReport(), malformed: false, unsupported: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { report: emptyDamageReport(), malformed: true, unsupported: false };
  }
  if (!isPlainObject(parsed)) {
    return { report: emptyDamageReport(), malformed: true, unsupported: false };
  }
  if (Object.prototype.hasOwnProperty.call(parsed, "v") && parsed.v !== 1) {
    return { report: emptyDamageReport(), malformed: false, unsupported: true };
  }
  const normalized = normalizeDamageReport(parsed);
  if (normalized === null) {
    return { report: emptyDamageReport(), malformed: true, unsupported: false };
  }
  return { report: normalized, malformed: false, unsupported: false };
}

export function validateQuickDamage(value: unknown): QuickDamage | null {
  if (!isPlainObject(value)) return null;

  const perilsField = value.perils;
  let perils: string[] = [];
  if (perilsField !== undefined) {
    if (!Array.isArray(perilsField)) return null;
    const allowed = new Set<string>(QUICK_DAMAGE_PERILS);
    const found = new Set<string>();
    for (const entry of perilsField) {
      if (typeof entry !== "string" || !allowed.has(entry)) return null;
      found.add(entry);
    }
    perils = QUICK_DAMAGE_PERILS.filter(p => found.has(p));
  }

  const flagsField = value.flags;
  let flags: string[] = [];
  if (flagsField !== undefined) {
    if (!Array.isArray(flagsField)) return null;
    const allowedFlags = new Set<string>(QUICK_DAMAGE_FLAGS);
    const foundFlags = new Set<string>();
    for (const entry of flagsField) {
      if (typeof entry !== "string" || !allowedFlags.has(entry)) return null;
      foundFlags.add(entry);
    }
    flags = QUICK_DAMAGE_FLAGS.filter(f => foundFlags.has(f));
  }

  const missingField = value.missingShingles;
  let missingShingles = false;
  if (missingField !== undefined) {
    if (typeof missingField !== "boolean") return null;
    missingShingles = missingField;
  }

  const photosField = value.photos;
  let photos: number | null = null;
  if (photosField !== undefined) {
    if (typeof photosField !== "number" || !Number.isInteger(photosField)) return null;
    if (photosField < 0 || photosField > 20) return null;
    photos = photosField;
  }

  return {
    perils,
    missingShingles,
    flags,
    photos,
  };
}

export function hasQuickDamageEvidence(quick: QuickDamage): boolean {
  return quick.perils.length > 0 || quick.missingShingles || quick.flags.length > 0;
}

export function mergeQuickDamage(report: DamageReport, quick: QuickDamage): DamageReport {
  const perilSet = new Set<string>([...report.storm.perils, ...quick.perils]);
  const mergedPerils = DAMAGE_PERILS.filter(p => perilSet.has(p));

  const flagSet = new Set(quick.flags);
  const markDamaged = (items: DamageReportItem[], key: string): DamageReportItem[] =>
    items.map(item =>
      item.key === key && flagSet.has(key) ? { ...item, status: "Damaged" } : { ...item },
    );

  const collateral = report.collateral.map(item => ({ ...item, elevations: [...item.elevations], types: [...item.types] }));
  const softMetals = report.softMetals.map(item => ({ ...item, elevations: [...item.elevations], types: [...item.types] }));

  const collateralMerged = markDamaged(collateral, "siding");
  const collateralFinal = markDamaged(collateralMerged, "fence");
  const softMerged = markDamaged(softMetals, "gutters");
  const softFinal = markDamaged(softMerged, "ac-condenser");

  const scope = report.storm.scope === null && hasQuickDamageEvidence(quick)
    ? "Ground Only (Canvass)"
    : report.storm.scope;

  const photoCount = quick.photos === null
    ? report.photoCount
    : Math.max(report.photoCount, quick.photos);

  return {
    v: 1,
    storm: {
      perils: mergedPerils,
      missingShingles: report.storm.missingShingles || quick.missingShingles,
      direction: report.storm.direction,
      dateOfLoss: report.storm.dateOfLoss,
      dateOfLossUnknown: report.storm.dateOfLossUnknown,
      scope,
    },
    collateral: collateralFinal,
    softMetals: softFinal,
    slopes: report.slopes.map(slope => ({
      ...slope,
      preExisting: [...slope.preExisting],
    })),
    interior: {
      leaks: [...report.interior.leaks],
      overallCondition: report.interior.overallCondition,
      recommendedAction: report.interior.recommendedAction,
    },
    photoCount,
    updatedAt: new Date().toISOString(),
  };
}

export function damageReportsEqual(a: DamageReport, b: DamageReport): boolean {
  const normalizedA = JSON.stringify({ ...a, updatedAt: null });
  const normalizedB = JSON.stringify({ ...b, updatedAt: null });
  return normalizedA === normalizedB;
}
