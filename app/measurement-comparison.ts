import type { RecordProvenance } from "./property-records";

export type CanvassService = "re-roof" | "repair" | "clean" | "no-need";
export type PaidService = "re-roof" | "repair" | "clean";
export type QuoteSource = "solar" | "records" | "combined" | "manual";

export interface PricingConfig {
  materialPerSquare: number;
  laborPerSquare: number;
  tearOffPerSquare: number;
  steepPitchPerSquare: number;
  complexRoofPercent: number;
  accessoriesAllowance: number;
  overheadMarkupPercent: number;
  targetMarginPercent: number;
}

export interface SourceFigure {
  netSquares: number;
  totalSquares: number;
  dollars: number;
}

export interface RecordInput {
  buildingSizeSqft: number;
  stories: number;
  hasGarage: boolean | null;
}

export interface ComparisonResult {
  green: SourceFigure | null;
  blue: SourceFigure | null;
  bluePitchAssumed: boolean;
  combined: SourceFigure | null;
  combinedLabel: "average" | "Solar only" | "Records only" | null;
  defaultSource: "solar" | "records" | null;
  provenance: RecordProvenance | null;
  blueBasis: "records" | "footprint" | null;
}

export interface ActiveQuote {
  source: QuoteSource;
  netSquares: number;
  wasteFactor: number;
  totalSquares: number;
  dollars: number;
}

const SQ_FT_PER_M2 = 10.7639;
const SQ_FT_PER_SQUARE = 100;
const GARAGE_SQFT = 440;
const DEFAULT_PITCH = 9.5;
const COMPLEX_SEGMENT_THRESHOLD = 8;

export function wasteForService(service: PaidService): number {
  switch (service) {
    case "re-roof":
      return 0.18;
    case "repair":
      return 0.18;
    case "clean":
      return 0.10;
  }
}

export function pitchFactor(pitch: number): number {
  return Math.sqrt(1 + (pitch / 12) ** 2);
}

function pitchNumerator(pitchRatio: string | null): number {
  if (pitchRatio == null) {
    return 0;
  }
  const head = String(pitchRatio).split("/")[0];
  return Number(head) || 0;
}

export function priceFor(
  netSquares: number,
  wasteFraction: number,
  pricing: PricingConfig,
  pitchRatio: string | null,
  segments: number
): number {
  const measured = netSquares;
  const wastePoints = wasteFraction * 100;
  const order = measured * (1 + wastePoints / 100);

  const base =
    order *
    (pricing.materialPerSquare +
      pricing.laborPerSquare +
      pricing.tearOffPerSquare);

  const num = pitchNumerator(pitchRatio);
  const steep =
    num >= 7 ? order * pricing.steepPitchPerSquare : 0;

  const complexity =
    segments >= COMPLEX_SEGMENT_THRESHOLD
      ? (base * pricing.complexRoofPercent) / 100
      : 0;

  const direct =
    base + steep + complexity + pricing.accessoriesAllowance;

  const recommended = Math.ceil(
    (direct * (1 + pricing.overheadMarkupPercent / 100)) /
      (1 - pricing.targetMarginPercent / 100) /
      50
  ) * 50;

  return recommended;
}

export function greenFigure(
  segmentStats: Array<{ areaMeters2: number }> | null | undefined,
  service: PaidService,
  pricing: PricingConfig,
  pitchRatio: string | null
): SourceFigure | null {
  if (segmentStats == null || segmentStats.length === 0) {
    return null;
  }

  let areaMeters2 = 0;
  for (const seg of segmentStats) {
    areaMeters2 += seg.areaMeters2;
  }

  if (areaMeters2 <= 0) {
    return null;
  }

  const solarSlopeSqFt = areaMeters2 * SQ_FT_PER_M2;
  const netSquares = solarSlopeSqFt / SQ_FT_PER_SQUARE;

  const waste = wasteForService(service);
  const totalSquares = netSquares * (1 + waste);

  const dollars = priceFor(
    netSquares,
    waste,
    pricing,
    pitchRatio,
    segmentStats.length
  );

  return { netSquares, totalSquares, dollars };
}

export function blueFigure(
  record: RecordInput | null | undefined,
  solarPitch: number | null,
  service: PaidService,
  pricing: PricingConfig,
  pitchRatio: string | null,
  segments: number
): { figure: SourceFigure; pitchAssumed: boolean } | null {
  if (
    record == null ||
    !Number.isFinite(record.buildingSizeSqft) ||
    !Number.isFinite(record.stories) ||
    record.buildingSizeSqft <= 0 ||
    record.stories < 1
  ) {
    return null;
  }

  const footprint =
    record.buildingSizeSqft / record.stories +
    (record.hasGarage === true ? GARAGE_SQFT : 0);

  const planSqFt = (Math.sqrt(footprint) + 2) ** 2;

  let pitch: number;
  let pitchAssumed: boolean;
  if (
    solarPitch != null &&
    Number.isFinite(solarPitch) &&
    solarPitch > 0
  ) {
    pitch = solarPitch;
    pitchAssumed = false;
  } else {
    pitch = DEFAULT_PITCH;
    pitchAssumed = true;
  }

  const slopeSqFt = planSqFt * pitchFactor(pitch);
  const netSquares = slopeSqFt / SQ_FT_PER_SQUARE;

  const waste = wasteForService(service);
  const totalSquares = netSquares * (1 + waste);

  const dollars = priceFor(
    netSquares,
    waste,
    pricing,
    pitchRatio,
    segments
  );

  return {
    figure: { netSquares, totalSquares, dollars },
    pitchAssumed,
  };
}

export function computeComparison(input: {
  segmentStats: Array<{ areaMeters2: number }> | null | undefined;
  record: RecordInput | null | undefined;
  solarPitch: number | null;
  pitchRatio: string | null;
  service: PaidService;
  pricing: PricingConfig;
  recordsFootprintPlanSqft?: number | null;
  provenance?: RecordProvenance | null;
}): ComparisonResult {
  const {
    segmentStats,
    record,
    solarPitch,
    pitchRatio,
    service,
    pricing,
    recordsFootprintPlanSqft,
    provenance,
  } = input;

  const green = greenFigure(segmentStats, service, pricing, pitchRatio);

  const segments = segmentStats?.length ?? 0;

  let blueResult: { figure: SourceFigure; pitchAssumed: boolean } | null;
  let blueBasis: ComparisonResult["blueBasis"];

  if (record != null) {
    blueResult = blueFigure(
      record,
      solarPitch,
      service,
      pricing,
      pitchRatio,
      segments
    );
    blueBasis = blueResult ? "records" : null;
  } else if (
    recordsFootprintPlanSqft != null &&
    Number.isFinite(recordsFootprintPlanSqft) &&
    recordsFootprintPlanSqft > 0
  ) {
    let pitch: number;
    let pitchAssumed: boolean;
    if (
      solarPitch != null &&
      Number.isFinite(solarPitch) &&
      solarPitch > 0
    ) {
      pitch = solarPitch;
      pitchAssumed = false;
    } else {
      pitch = DEFAULT_PITCH;
      pitchAssumed = true;
    }

    const slopeSqFt = recordsFootprintPlanSqft * pitchFactor(pitch);
    const netSquares = slopeSqFt / SQ_FT_PER_SQUARE;

    const waste = wasteForService(service);
    const totalSquares = netSquares * (1 + waste);

    const dollars = priceFor(
      netSquares,
      waste,
      pricing,
      pitchRatio,
      segments
    );

    blueResult = {
      figure: { netSquares, totalSquares, dollars },
      pitchAssumed,
    };
    blueBasis = "footprint";
  } else {
    blueResult = null;
    blueBasis = null;
  }

  const blue = blueResult ? blueResult.figure : null;
  const bluePitchAssumed = blueResult ? blueResult.pitchAssumed : false;

  let combined: SourceFigure | null;
  let combinedLabel: ComparisonResult["combinedLabel"];

  if (green && blue) {
    const waste = wasteForService(service);
    const netSquares = (green.netSquares + blue.netSquares) / 2;
    const totalSquares = netSquares * (1 + waste);
    const dollars = priceFor(
      netSquares,
      waste,
      pricing,
      pitchRatio,
      segments
    );
    combined = { netSquares, totalSquares, dollars };
    combinedLabel = "average";
  } else if (green) {
    combined = green;
    combinedLabel = "Solar only";
  } else if (blue) {
    combined = blue;
    combinedLabel = "Records only";
  } else {
    combined = null;
    combinedLabel = null;
  }

  const defaultSource: ComparisonResult["defaultSource"] = green
    ? "solar"
    : blue
      ? "records"
      : null;

  return {
    green,
    blue,
    bluePitchAssumed,
    combined,
    combinedLabel,
    defaultSource,
    provenance: provenance ?? null,
    blueBasis,
  };
}

export function quoteFor(
  source: QuoteSource,
  comparison: ComparisonResult,
  service: PaidService,
  pricing: PricingConfig,
  pitchRatio: string | null,
  segments: number,
  manualNetSquares?: number
): ActiveQuote | null {
  if (source === "solar") {
    if (!comparison.green) {
      return null;
    }
    const figure = comparison.green;
    return {
      source: "solar",
      netSquares: figure.netSquares,
      wasteFactor: wasteForService(service),
      totalSquares: figure.totalSquares,
      dollars: figure.dollars,
    };
  }

  if (source === "records") {
    if (!comparison.blue) {
      return null;
    }
    const figure = comparison.blue;
    return {
      source: "records",
      netSquares: figure.netSquares,
      wasteFactor: wasteForService(service),
      totalSquares: figure.totalSquares,
      dollars: figure.dollars,
    };
  }

  if (source === "combined") {
    if (!comparison.combined) {
      return null;
    }
    const figure = comparison.combined;
    return {
      source: "combined",
      netSquares: figure.netSquares,
      wasteFactor: wasteForService(service),
      totalSquares: figure.totalSquares,
      dollars: figure.dollars,
    };
  }

  // source === "manual"
  if (
    manualNetSquares == null ||
    !Number.isFinite(manualNetSquares) ||
    manualNetSquares <= 0
  ) {
    return null;
  }

  const waste = wasteForService(service);
  const totalSquares = manualNetSquares * (1 + waste);
  const dollars = priceFor(
    manualNetSquares,
    waste,
    pricing,
    pitchRatio,
    segments
  );

  return {
    source: "manual",
    netSquares: manualNetSquares,
    wasteFactor: waste,
    totalSquares,
    dollars,
  };
}

export function defaultQuote(
  comparison: ComparisonResult,
  service: PaidService,
  pricing: PricingConfig,
  pitchRatio: string | null,
  segments: number
): ActiveQuote | null {
  if (comparison.defaultSource === "solar") {
    return quoteFor(
      "solar",
      comparison,
      service,
      pricing,
      pitchRatio,
      segments
    );
  }
  if (comparison.defaultSource === "records") {
    return quoteFor(
      "records",
      comparison,
      service,
      pricing,
      pitchRatio,
      segments
    );
  }
  return null;
}

export function bindingAfterServiceChange(
  previousQuote: ActiveQuote | null,
  comparison: ComparisonResult,
  service: PaidService,
  pricing: PricingConfig,
  pitchRatio: string | null,
  segments: number
): ActiveQuote | null {
  void previousQuote;
  return defaultQuote(comparison, service, pricing, pitchRatio, segments);
}