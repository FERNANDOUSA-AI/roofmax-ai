export type CanvassService = "re-roof" | "repair" | "clean" | "no-need";

export interface FlowDeps {
  fetchFn?: typeof fetch;
  userId?: string | null;
}

export function canvassLockMessage(
  service: CanvassService | null | undefined,
): string | null {
  return service === "no-need" ? "No Need — locked" : null;
}

interface RunEntry {
  token: number;
  controller: AbortController;
}

const runRegistry = new Map<string, RunEntry>();

export function beginRun(key: string): { token: number; signal: AbortSignal } {
  const previous = runRegistry.get(key);
  if (previous) {
    try {
      previous.controller.abort();
    } catch {
      // ignore abort errors
    }
  }
  const token = (previous?.token ?? 0) + 1;
  const controller = new AbortController();
  runRegistry.set(key, { token, controller });
  return { token, signal: controller.signal };
}

export function invalidateRun(key: string): void {
  const current = runRegistry.get(key);
  if (!current) {
    runRegistry.set(key, { token: 1, controller: new AbortController() });
    return;
  }
  try {
    current.controller.abort();
  } catch {
    // ignore abort errors
  }
  runRegistry.set(key, {
    token: current.token + 1,
    controller: new AbortController(),
  });
}

export function isCurrentRun(key: string, token: number): boolean {
  const current = runRegistry.get(key);
  return current !== undefined && current.token === token;
}

function headers(deps: FlowDeps): Record<string, string> {
  const result: Record<string, string> = {
    "content-type": "application/json",
  };
  if (deps.userId) {
    result["x-user-id"] = deps.userId;
  }
  return result;
}

export async function persistCanvassService(
  deps: FlowDeps,
  propertyId: string,
  service: CanvassService,
): Promise<boolean> {
  const doFetch = deps.fetchFn ?? fetch;
  try {
    const response = await doFetch("/api/properties", {
      method: "PATCH",
      headers: headers(deps),
      body: JSON.stringify({ id: propertyId, canvassService: service }),
    });
    return Boolean(response && response.ok);
  } catch {
    return false;
  }
}

export async function clearCanvassService(
  deps: FlowDeps,
  propertyId: string,
): Promise<boolean> {
  const doFetch = deps.fetchFn ?? fetch;
  try {
    const response = await doFetch("/api/properties", {
      method: "PATCH",
      headers: headers(deps),
      body: JSON.stringify({ id: propertyId, canvassService: null }),
    });
    return Boolean(response && response.ok);
  } catch {
    return false;
  }
}

export async function fetchPropertyEstimates(
  deps: FlowDeps,
  propertyId: string,
): Promise<Array<Record<string, unknown>>> {
  const doFetch = deps.fetchFn ?? fetch;
  try {
    const response = await doFetch(
      `/api/estimates?propertyId=${encodeURIComponent(propertyId)}`,
      {
        method: "GET",
        headers: headers(deps),
      },
    );
    if (!response || !response.ok) {
      return [];
    }
    const payload = (await response.json()) as unknown;
    if (!Array.isArray(payload)) {
      return [];
    }
    return payload.filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === "object",
    );
  } catch {
    return [];
  }
}

const SUPERSEDABLE_STATUSES = new Set(["DRAFT", "PREVIEWED", "APPROVED"]);

export async function supersedeUnsentDrafts(
  deps: FlowDeps,
  propertyId: string,
): Promise<number> {
  const doFetch = deps.fetchFn ?? fetch;
  let count = 0;
  try {
    const estimates = await fetchPropertyEstimates(deps, propertyId);
    for (const estimate of estimates) {
      const status = estimate.status;
      if (typeof status !== "string" || !SUPERSEDABLE_STATUSES.has(status)) {
        continue;
      }
      const id = estimate.id;
      if (typeof id !== "string" && typeof id !== "number") {
        continue;
      }
      try {
        const response = await doFetch("/api/estimates", {
          method: "PATCH",
          headers: headers(deps),
          body: JSON.stringify({ id, status: "SUPERSEDED" }),
        });
        if (response && response.ok) {
          count += 1;
        }
      } catch {
        // skip individual failures
      }
    }
  } catch {
    // return whatever succeeded so far
  }
  return count;
}

export interface PivotFigures {
  green:
    | { netSquares: number; totalSquares: number; dollars?: number }
    | null;
  blue:
    | { netSquares: number; totalSquares: number; dollars?: number }
    | null;
  combined:
    | { netSquares: number; totalSquares: number; dollars?: number }
    | null;
  bindingSource: string | null;
  service: string | null;
  blueBasis: string | null;
  pitchAssumed?: boolean;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readFigure(
  value: unknown,
): { netSquares: number; totalSquares: number; dollars?: number } | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const netSquares = record.netSquares;
  const totalSquares = record.totalSquares;
  if (!isFiniteNumber(netSquares) || !isFiniteNumber(totalSquares)) {
    return null;
  }
  const base: { netSquares: number; totalSquares: number; dollars?: number } = {
    netSquares,
    totalSquares,
  };
  const dollars = record.dollars;
  if (isFiniteNumber(dollars)) {
    base.dollars = dollars;
  }
  return base;
}

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function figuresFromPivot(pivot: unknown): PivotFigures | null {
  if (!pivot || typeof pivot !== "object") {
    return null;
  }
  const record = pivot as Record<string, unknown>;
  const hasGreen = record.green !== undefined;
  const hasBlue = record.blue !== undefined;
  const hasCombined = record.combined !== undefined;
  if (!hasGreen && !hasBlue && !hasCombined) {
    return null;
  }
  const result: PivotFigures = {
    green: readFigure(record.green),
    blue: readFigure(record.blue),
    combined: readFigure(record.combined),
    bindingSource: readString(record.bindingSource),
    service: readString(record.service),
    blueBasis: readString(record.blueBasis),
  };
  if (typeof record.pitchAssumed === "boolean") {
    result.pitchAssumed = record.pitchAssumed;
  }
  return result;
}

export interface SendEligibilityInput {
  canvassService?: string | null;
  estimates: Array<Record<string, unknown>>;
  boundAreaSqFt?: number | null;
}

export interface SendEligibilityResult {
  eligible: boolean;
  reason?: string;
  estimateId?: string;
}

const UNSENT_STATUSES = new Set(["DRAFT", "PREVIEWED", "APPROVED"]);

function readPivotFromEstimate(
  estimate: Record<string, unknown>,
): Record<string, unknown> | null {
  const measurement = estimate.measurement;
  if (!measurement || typeof measurement !== "object") {
    return null;
  }
  const pivot = (measurement as Record<string, unknown>).pivot;
  if (!pivot || typeof pivot !== "object") {
    return null;
  }
  return pivot as Record<string, unknown>;
}

export function evaluateSendEligibility(
  input: SendEligibilityInput,
): SendEligibilityResult {
  if (input.canvassService === "no-need") {
    return {
      eligible: false,
      reason: "This property is marked No Need — sending is locked.",
    };
  }
  if (!input.canvassService) {
    return {
      eligible: false,
      reason: "Pick a service for this property before sending.",
    };
  }
  const unsent = input.estimates.filter((estimate) => {
    const status = estimate.status;
    return typeof status === "string" && UNSENT_STATUSES.has(status);
  });
  const pivotDrafts = unsent.filter((estimate) => {
    return readPivotFromEstimate(estimate) !== null;
  });
  const match = pivotDrafts.find((estimate) => {
    const pivot = readPivotFromEstimate(estimate);
    return pivot !== null && pivot.service === input.canvassService;
  });
  if (pivotDrafts.length > 0 && !match) {
    return {
      eligible: false,
      reason:
        "The saved draft belongs to a different service — re-run the current service before sending.",
    };
  }
  const draft = match ?? unsent[0];
  if (!draft) {
    return {
      eligible: false,
      reason: "Save a current draft estimate before sending.",
    };
  }
  if (typeof input.boundAreaSqFt === "number") {
    const measurement = draft.measurement;
    if (measurement && typeof measurement === "object") {
      const areaSqFt = (measurement as Record<string, unknown>).areaSqFt;
      if (
        typeof areaSqFt === "number" &&
        Math.abs(areaSqFt - input.boundAreaSqFt) > 1
      ) {
        return {
          eligible: false,
          reason:
            "The on-screen figure does not match the saved draft — re-save the draft first.",
        };
      }
    }
  }
  return {
    eligible: true,
    estimateId: typeof draft.id === "string" ? draft.id : undefined,
  };
}