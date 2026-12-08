"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./customer-estimates.css";
import { OnePriceFlyer } from "./OnePriceFlyer";
import { RoofReport } from "./RoofReport";
import { computeComparison, wasteForService } from "./measurement-comparison";
import { buildPropertySpecs, specScopeLines } from "./property-shared";

export function computeRoofEstimatePrice(squares: number, wastePercent: number, pitchRatio?: string) {
 const sq = Number(squares) || 0;
 const waste = Number.isFinite(Number(wastePercent)) ? Number(wastePercent) : 18;
 const totalSq = sq * (1 + waste / 100);
 const rise = Number(String(pitchRatio || "").split("/")[0]) || 0;
 const baseRate = 385;
 const steepFee = rise >= 7 ? 35 : 0;
 const effectiveRate = baseRate + steepFee;
 const rawPrice = totalSq * effectiveRate;
 const finalPrice = Math.ceil(rawPrice / 50) * 50;
 return {
  totalSq: Math.round(totalSq * 100) / 100,
  waste,
  baseRate,
  steepFee,
  effectiveRate,
  finalPrice: finalPrice > 0 ? finalPrice : 0
 };
}
const DEFAULT_PRICING = { materialPerSquare: 185, laborPerSquare: 115, tearOffPerSquare: 65, steepPitchPerSquare: 35, complexRoofPercent: 8, accessoriesAllowance: 1250, overheadMarkupPercent: 18, targetMarginPercent: 35 };

export const money = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n)
    ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n)
    : "—";
};

export function fmtSq(v: any): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const s = n.toFixed(2);
  return s.endsWith(".00") ? s.slice(0, -3) : s.endsWith("0") ? s.slice(0, -1) : s;
}

export function solarFromProperty(property: any, estimate: any): { net: number; waste: number; total: number; price: number; pitch: string; savedQuote: boolean } | null {
  let net = Number(property?.roofingSquares) || 0;
  let waste = Number(property?.wastePercentage ?? 18);
  if (!Number.isFinite(waste)) waste = 18;
  let total = Number(property?.materialSquares) || (net > 0 ? net * (1 + waste / 100) : 0);
  let price =
    Number(estimate?.finalSellingPrice) > 0
      ? Number(estimate.finalSellingPrice)
      : Number(property?.estimateAmount) > 0
      ? Number(property.estimateAmount)
      : net > 0
      ? computeRoofEstimatePrice(property.roofingSquares, property.wastePercentage, property.pitchRatio).finalPrice
      : 0;
  let pitch = property?.pitchRatio || "";
  let savedQuote = false;
  if (net <= 0 && estimate) {
    net = Number(estimate.measurement?.squares ?? estimate.measurement?.netSquares ?? estimate.measurement?.totalSquares) || 0;
    total = Number(estimate.measurement?.totalSquares ?? estimate.measurement?.materialSquares) || net;
    price = Number(estimate.finalSellingPrice) || 0;
    pitch = estimate.measurement?.pitchRatio || estimate.measurement?.averagePitchRatio || pitch;
    savedQuote = true;
  }
  if (price <= 0 && net <= 0) return null;
  return { net, waste, total, price, pitch, savedQuote };
}

export function deriveComparison(property: any, estimate: any, pricing: any): { green: any | null; blue: any | null; combined: any | null; binding: string; blueBasis: string | null; pitchAssumed: boolean; provenance: any | null; service: string } {
  const service = ["re-roof", "repair", "clean"].includes(property?.canvassService) ? property.canvassService : "re-roof";
  const pivot = estimate?.measurement?.pivot;
  if (pivot?.green) {
    return {
      green: pivot.green,
      blue: pivot.blue || null,
      combined: pivot.blue ? pivot.combined || null : null,
      binding: pivot.bindingSource || "solar",
      blueBasis: pivot.blueBasis || null,
      pitchAssumed: !!pivot.pitchAssumed,
      provenance: pivot.provenance || null,
      service
    };
  }
  const s = solarFromProperty(property, estimate);
  const green = s
    ? { source: "solar", netSquares: s.net, totalSquares: s.total, dollars: s.price, sqft: Number(property?.measuredRoofSqFt) || 0, property, savedQuote: s.savedQuote }
    : null;
  let segments: any[] = [];
  try {
    const parsed = JSON.parse(property?.measurementDetailsJson || "{}");
    segments = Array.isArray(parsed?.segments) ? parsed.segments : [];
  } catch {
    segments = [];
  }
  const segmentStats = segments.length
    ? segments.map((sg: any) => ({ areaMeters2: Number(sg.areaMeters2) || 0 }))
    : null;
  const record =
    Number(property?.recordsBuildingSizeSqft) > 0 && Number.isFinite(Number(property?.recordsStories))
      ? {
          buildingSizeSqft: Number(property.recordsBuildingSizeSqft),
          stories: Number(property.recordsStories),
          hasGarage: property.recordsHasGarage == null ? null : property.recordsHasGarage === 1 || property.recordsHasGarage === true
        }
      : null;
  const callInput = {
    segmentStats,
    record,
    recordsFootprintPlanSqft: Number(property?.recordsFootprintSqft) || null,
    solarPitch: Number(String(property?.pitchRatio || "").split("/")[0]) || null,
    pitchRatio: property?.pitchRatio || null,
    service: service as "re-roof" | "repair" | "clean",
    pricing: pricing || DEFAULT_PRICING,
    provenance: property?.recordsSource ? { tier: (property.recordsTier === "footprint" ? "footprint" : "county-gis") as "county-gis" | "footprint", source: String(property.recordsSource), countyFips: null, parcelId: null, buildingSizeSqft: Number(property.recordsBuildingSizeSqft) || null, stories: property.recordsStories != null && Number.isFinite(Number(property.recordsStories)) ? Number(property.recordsStories) : null, hasGarage: property.recordsHasGarage == null ? null : property.recordsHasGarage === 1 || property.recordsHasGarage === true, yearBuilt: null, footprintSqft: Number(property.recordsFootprintSqft) || null, fetchedAt: property.recordsPulledAt ? String(property.recordsPulledAt) : property.dateAnalyzed ? String(property.dateAnalyzed) : "" } : null
  };
  let result = computeComparison(callInput);
  let blue: any = result.blue;
  let blueBasis: string | null = result.blueBasis;
  let pitchAssumed: boolean = !!result.bluePitchAssumed;
  let provenance: any = result.provenance;
  if (!blue && record && Number(property?.recordsFootprintSqft) > 0) {
    const retry = computeComparison({ ...callInput, record: null });
    if (retry.blue) {
      blue = retry.blue;
      blueBasis = retry.blueBasis;
      pitchAssumed = !!retry.bluePitchAssumed;
      provenance = retry.provenance;
    }
  }
  let combined: any = null;
  if (green && blue) {
    const waste = s?.waste ?? Number(property?.wastePercentage ?? 18);
    const net = (green.netSquares + blue.netSquares) / 2;
    const total = net * (1 + waste / 100);
    const price = computeRoofEstimatePrice(net, waste, property?.pitchRatio).finalPrice;
    combined = { source: "combined", netSquares: net, totalSquares: total, dollars: price, sqft: green.sqft };
  }
  return { green, blue: blue || null, combined, binding: "solar", blueBasis, pitchAssumed, provenance, service };
}

export function provenanceBadge(cmp: any, property: any): string {
  if (!cmp?.blue) return "";
  const basis = cmp.blueBasis;
  if (basis === "records") {
    const tier = cmp?.provenance?.tier;
    const src = String(property?.recordsSource || cmp?.provenance?.source || "");
    if (tier === "county-gis") return /assessor|tax/i.test(src) ? "Assessor" : "County GIS";
    return "Public source";
  }
  if (basis === "footprint") return "Footprint est.";
  return "";
}

export function ChangeSheet({ figures, binding, blueBadge, onConfirm, onClose }: { figures: { solar: any | null; blue: any | null; combined: any | null }; binding: string; blueBadge?: string; onConfirm: (source: string) => void; onClose: () => void }) {
  const [sel, setSel] = useState<string>(binding || "solar");
  const nameFor = (s: string) => (s === "records" || s === "blue" || s === "footprint" ? "Public Data" : s === "combined" ? "Combined Average" : "Google Solar");
  const priceFor = (s: string) => (s === "records" || s === "blue" || s === "footprint" ? figures.blue?.dollars : s === "combined" ? figures.combined?.dollars : figures.solar?.dollars);
  return (
    <div className="fp-sheet-overlay" onClick={onClose}>
      <div className="fp-sheet" onClick={(e) => e.stopPropagation()}>
        <h3>Change Quote Source</h3>
        <p className="fp-sheet-sub">The quote drives the proposal, flyer, and report.</p>
        <button type="button" className={`fp-sheet-row${sel === "solar" ? " sel" : ""}`} disabled={!figures.solar} onClick={() => setSel("solar")}>
          <span className="fp-sheet-radio">{sel === "solar" ? "●" : "○"}</span>
          <span className="fp-sheet-lbl">Google Solar<span className="fp-sheet-desc">Google Solar aerial model</span></span>
          <span className="fp-sheet-val">{figures.solar ? `${fmtSq(figures.solar.totalSquares)} SQ · ${money(figures.solar.dollars)}` : "—"}</span>
        </button>
        <button type="button" className={`fp-sheet-row${sel === "records" ? " sel" : ""}`} disabled={!figures.blue} onClick={() => setSel("records")}>
          <span className="fp-sheet-radio">{sel === "records" ? "●" : "○"}</span>
          <span className="fp-sheet-lbl">Public Data<span className="fp-sheet-desc">{figures.blue ? `${blueBadge ? `${blueBadge} · ` : ""}${fmtSq(figures.blue.totalSquares)} SQ from public data` : "No public data available"}</span></span>
          <span className="fp-sheet-val">{figures.blue ? money(figures.blue.dollars) : "—"}</span>
        </button>
        <button type="button" className={`fp-sheet-row${sel === "combined" ? " sel" : ""}`} disabled={!figures.combined} onClick={() => setSel("combined")}>
          <span className="fp-sheet-radio">{sel === "combined" ? "●" : "○"}</span>
          <span className="fp-sheet-lbl">Combined Average<span className="fp-sheet-desc">Midpoint of Solar & Public Data</span></span>
          <span className="fp-sheet-val">{figures.combined ? money(figures.combined.dollars) : "—"}</span>
        </button>
        {sel !== "solar" && <p className="fp-sheet-warn">Google Solar is your primary authority. Switch quote to {nameFor(sel)} ({money(priceFor(sel))})?</p>}
        {binding !== "solar" && <button type="button" className="fp-sheet-reset" onClick={() => setSel("solar")}>Reset to Solar</button>}
        <div className="fp-sheet-actions">
          <button type="button" className="fp-sheet-cancel" onClick={onClose}>Cancel</button>
          <button type="button" className="fp-sheet-confirm" onClick={() => onConfirm(sel)}>Confirm Quote Source</button>
        </div>
      </div>
    </div>
  );
}

function resolveContact(c: any): { email: string; phone: string } {
  const phoneEntry = (Array.isArray(c?.phones) ? c.phones.find((p: any) => p?.isPrimary ?? p?.primary) || c.phones[0] : null);
  const emailEntry = (Array.isArray(c?.emails) ? c.emails.find((e: any) => e?.isPrimary ?? e?.primary) || c.emails[0] : null);
  const phone = phoneEntry?.phone || c?.primaryPhone || "";
  const email = emailEntry?.email || c?.primaryEmail || "";
  return { email, phone };
}

function freshMeasurement(property: any) {
  return {
    areaSqFt: Number(property.measuredRoofSqFt || 0),
    orderAreaSqFt: Number(property.measuredRoofSqFt || 0) * (1 + Number(property.wastePercentage ?? 18) / 100),
    squares: Number(property.roofingSquares || 0),
    wastePercent: Number(property.wastePercentage ?? 18),
    wastePercentage: Number(property.wastePercentage ?? 18),
    materialSquares: Number(property.materialSquares || computeRoofEstimatePrice(property.roofingSquares, property.wastePercentage, property.pitchRatio).totalSq),
    segments: 0,
    averagePitchRatio: property.pitchRatio || "0/12",
    pitchRatio: property.pitchRatio || "0/12",
    averagePitchDegrees: Number(property.pitchDegrees || 0),
    imageryQuality: property.imageryQuality || "Unknown",
    sqft: Number(property.measuredRoofSqFt || 0),
  };
}

function normalizeMeasurement(m: any, property: any) {
  const base = freshMeasurement(property);
  if (!m || typeof m !== "object") return base;
  return {
    ...base,
    ...m,
    areaSqFt: Number(m.areaSqFt ?? m.sqft ?? base.areaSqFt),
    orderAreaSqFt: Number(m.orderAreaSqFt ?? base.orderAreaSqFt),
    squares: Number(m.squares ?? ((m.areaSqFt ?? m.sqft) != null ? Number(m.areaSqFt ?? m.sqft) / 100 : base.squares)),
    wastePercent: Number(m.wastePercent ?? m.wastePercentage ?? base.wastePercent),
    wastePercentage: Number(m.wastePercentage ?? m.wastePercent ?? base.wastePercentage),
    pitchRatio: m.pitchRatio || m.averagePitchRatio || m.pitch || base.pitchRatio,
    averagePitchRatio: m.averagePitchRatio || m.pitchRatio || m.pitch || base.averagePitchRatio,
  };
}

export function CustomerEstimates({ customer, onEstimateSaved }: { customer: any; onEstimateSaved?: (propertyId: string, amount: number) => void }) {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [editor, setEditor] = useState<{ propertyId: string; estimateId?: string; sourceId?: string; price: number; notes: string } | null>(null);
  const [flyer, setFlyer] = useState<any | null>(null);
  const [report, setReport] = useState<any | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | ({ kind: "delivery"; action: string } & { estimateId: string }) | ({ kind: "sent" } & { estimateId: string }) | ({ kind: "delete" } & { estimateId: string })>(null);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [lastPdfUrl, setLastPdfUrl] = useState<string | null>(null);
  const [pricing, setPricing] = useState<any | null>(null);
  const [loadOk, setLoadOk] = useState(false);
  const creatingRef = useRef(false);

  const load = () => {
    setLoading(true);
    fetch(`/api/estimates?customerId=${customer.id}`)
      .then(async (r) => { if (!r.ok) throw new Error("load failed"); return r.json(); })
      .then((rows: any) => { setList(Array.isArray(rows) ? rows : rows?.estimates || []); setLoadOk(true); })
      .catch(() => setMessage("Failed to load estimates."))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [customer.id]);
  useEffect(() => {
    fetch("/api/pricing")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: any) => setPricing(j?.pricing || j || null))
      .catch(() => {});
  }, []);

  const visible = list.filter((e) => e.status !== "SUPERSEDED");
  const selected =
    visible.find((e) => e.id === selectedId) ||
    visible.slice().sort((a, b) => {
      const au = String(a.updatedAt || "");
      const bu = String(b.updatedAt || "");
      if (au !== bu) return bu.localeCompare(au);
      const ac = String(a.createdAt || "");
      const bc = String(b.createdAt || "");
      return bc.localeCompare(ac);
    })[0] ||
    null;
  const targetProperty = (selected && customer.properties.find((p: any) => p.id === selected.propertyId)) || customer.properties[0] || null;
  const propIndex = targetProperty ? customer.properties.findIndex((p: any) => p.id === targetProperty.id) : -1;

  const cmp = useMemo(
    () => (targetProperty ? deriveComparison(targetProperty, selected, pricing || undefined) : null),
    [targetProperty?.id, targetProperty?.measurementDetailsJson, targetProperty?.roofingSquares, targetProperty?.materialSquares, targetProperty?.measuredRoofSqFt, targetProperty?.wastePercentage, targetProperty?.pitchRatio, targetProperty?.recordsBuildingSizeSqft, targetProperty?.recordsStories, targetProperty?.recordsHasGarage, targetProperty?.recordsFootprintSqft, targetProperty?.recordsSource, targetProperty?.recordsTier, targetProperty?.recordsPulledAt, targetProperty?.canvassService, targetProperty?.estimateAmount, selected?.id, selected?.measurement, pricing]
  );

  const fresh = useMemo(
    () => (targetProperty ? deriveComparison(targetProperty, null, pricing || undefined) : null),
    [targetProperty?.id, targetProperty?.measurementDetailsJson, targetProperty?.roofingSquares, targetProperty?.materialSquares, targetProperty?.measuredRoofSqFt, targetProperty?.wastePercentage, targetProperty?.pitchRatio, targetProperty?.recordsBuildingSizeSqft, targetProperty?.recordsStories, targetProperty?.recordsHasGarage, targetProperty?.recordsFootprintSqft, targetProperty?.recordsSource, targetProperty?.recordsTier, targetProperty?.recordsPulledAt, targetProperty?.canvassService, targetProperty?.estimateAmount, selected?.id, selected?.measurement, pricing]
  );

  let boundSource = cmp?.binding || "solar";
  let boundFigure = boundSource === "records" ? cmp?.blue : boundSource === "combined" ? cmp?.combined : cmp?.green;
  if (!boundFigure) { boundSource = "solar"; boundFigure = cmp?.green; }
  const effectiveBound = boundFigure ? boundSource : "solar";

  const solarFig = cmp?.green;
  const blueFig = cmp?.blue;

  const freshBound = effectiveBound === "records" ? fresh?.blue : effectiveBound === "combined" ? fresh?.combined : fresh?.green;
  const stale = selected && selected.status !== "SENT" && freshBound && (effectiveBound === "records" || Number(targetProperty?.roofingSquares) > 0) && (Math.abs(((selected.measurement?.squares != null ? Number(selected.measurement.squares) : (Number(selected.measurement?.areaSqFt ?? selected.measurement?.sqft) || 0) / 100)) - freshBound.netSquares) > 0.01 || Math.abs((Number(selected.finalSellingPrice) || 0) - freshBound.dollars) > 1);

  const sheetEst = sheetFor && sheetFor !== "new" ? list.find((e) => e.id === sheetFor) : null;
  const sheetProperty = sheetEst ? customer.properties.find((p: any) => p.id === sheetEst.propertyId) || customer.properties[0] || targetProperty : targetProperty;
  const sheetCmp = sheetEst ? deriveComparison(sheetProperty, sheetEst, pricing || undefined) : cmp;
  const sheetFig = sheetCmp ? (sheetCmp.binding === "records" ? sheetCmp.blue : sheetCmp.binding === "combined" ? sheetCmp.combined : sheetCmp.green) : null;
  const sheetBinding = sheetCmp ? (sheetFig ? sheetCmp.binding : "solar") : "solar";

  useEffect(() => {
    if (editor && editor.estimateId) {
      const est = list.find((e) => e.id === editor.estimateId);
      if (est && est.status === "SENT") setEditor(null);
    }
  }, [editor, list]);

  useEffect(() => {
    if (!editor) return;
    const p = customer.properties.find((x: any) => x.id === editor.propertyId);
    if (!p) return;
    const c = computeRoofEstimatePrice(p.roofingSquares, p.wastePercentage, p.pitchRatio);
    setEditor((prev) => (prev ? { ...prev, price: c.finalPrice } : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer.properties]);

  const start = (property: any, estimate?: any, duplicate = false) => {
    const price = duplicate
      ? computeRoofEstimatePrice(property.roofingSquares, property.wastePercentage, property.pitchRatio).finalPrice
      : estimate
      ? Number(estimate?.finalSellingPrice) || 0
      : computeRoofEstimatePrice(property.roofingSquares, property.wastePercentage, property.pitchRatio).finalPrice;
    setEditor({
      propertyId: property.id,
      estimateId: duplicate ? undefined : estimate?.id,
      sourceId: duplicate ? estimate?.id : undefined,
      price,
      notes: estimate?.notes || "",
    });
  };

  const save = async () => {
    if (!editor) return;
    const property = customer.properties.find((p: any) => p.id === editor.propertyId);
    if (!property) return;
    if (!(Number(editor.price) > 0)) { setMessage("Enter a price first."); return; }
    setBusy(true);
    const finalPrice = Number(editor.price) || 0;
    const contact = resolveContact(customer);
    try {
      const existing = editor.estimateId ? list.find((e) => e.id === editor.estimateId) : null;
      const srcEst = existing || (editor.sourceId ? list.find((e) => e.id === editor.sourceId) : null);
      const measurement = normalizeMeasurement(srcEst && srcEst.propertyId === editor.propertyId ? srcEst.measurement : null, property);
      const r = await fetch("/api/estimates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editor.estimateId || undefined,
          customerId: customer.id,
          propertyId: editor.propertyId,
          propertyAddress: property.propertyAddress,
          customerName: customer.companyName || customer.displayName,
          attentionName: customer.companyName ? customer.displayName : "",
          customerEmail: contact.email,
          customerPhone: contact.phone,
          finalSellingPrice: finalPrice,
          notes: editor.notes,
          measurement,
        }),
      });
      if (r.ok) {
        setEditor(null);
        setMessage("Estimate saved.");
        load();
        onEstimateSaved?.(editor.propertyId, finalPrice);
      } else {
        const t = await r.text();
        setMessage(t || "Failed to save estimate.");
      }
    } catch (e: any) {
      setMessage(e?.message || "Failed to save estimate.");
    } finally {
      setBusy(false);
    }
  };

  const pdf = async (estimate: any, preview = false, win?: Window | null): Promise<string | null> => {
    try {
      const r = await fetch("/api/proposal-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...estimate, scope: estimate.scope }),
      });
      if (!r.ok) {
        setMessage("Could not generate PDF.");
        return null;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      if (win) {
        win.location.href = url;
      } else if (preview) {
        // Popup was blocked; the caller surfaces the fallback link instead.
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `proposal-${estimate.id || "estimate"}.pdf`;
        a.click();
      }
      return url;
    } catch (e: any) {
      setMessage(e?.message || "Could not generate PDF.");
      return null;
    }
  };

  const delivery = async (estimate: any, action: string) => {
    if (!estimate) return;
    setBusy(true);
    try {
      const r = await fetch("/api/estimates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: estimate.id, deliveryAction: action }),
      });
      if (r.ok) {
        const json: any = await r.json().catch(() => null);
        if (json && typeof json === "object") {
          const { ok: _ok, ...updates } = json;
          setList((prev) => prev.map((e) => (e.id === estimate.id ? { ...e, ...updates, measurement: e.measurement } : e)));
        }
        void load();
        setMessage("Delivery updated.");
      } else {
        const t = await r.text();
        setMessage(t || "Failed to update delivery.");
      }
    } catch (e: any) {
      setMessage(e?.message || "Failed to update delivery.");
    } finally {
      setBusy(false);
    }
  };

  const ensureEstimate = async (): Promise<any | null> => {
    if (selected) return selected;
    if (creatingRef.current || !targetProperty) return null;
    creatingRef.current = true;
    setBusy(true);
    try {
      const price = computeRoofEstimatePrice(targetProperty.roofingSquares, targetProperty.wastePercentage, targetProperty.pitchRatio).finalPrice;
      const contact = resolveContact(customer);
      const body = {
        customerId: customer.id,
        propertyId: targetProperty.id,
        propertyAddress: targetProperty.propertyAddress,
        customerName: customer.companyName || customer.displayName,
        attentionName: customer.companyName ? customer.displayName : "",
        customerEmail: contact.email,
        customerPhone: contact.phone,
        finalSellingPrice: Number(price) || 0,
        notes: "",
        measurement: freshMeasurement(targetProperty),
      };
      if (!body.finalSellingPrice && !(Number(targetProperty.roofingSquares) > 0)) {
        setMessage("Measure roof or enter price first.");
        return null;
      }
      const r = await fetch("/api/estimates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) {
        const t = await r.text();
        setMessage(t || "Failed to create estimate.");
        return null;
      }
      const json: any = await r.json();
      const created = { ...json, measurement: (() => { try { return JSON.parse(json.measurementJson || "{}"); } catch { return {}; } })() };
      setList((prev) => [created, ...prev]);
      setSelectedId(created.id);
      void load();
      onEstimateSaved?.(targetProperty.id, created.finalSellingPrice);
      return created;
    } catch (e: any) {
      setMessage(e?.message || "Failed to create estimate.");
      return null;
    } finally {
      creatingRef.current = false;
      setBusy(false);
    }
  };

  const onDocPdf = async () => {
    const win = window.open("", "_blank");
    const est = selected || (await ensureEstimate());
    if (!est) { win?.close(); return; }
    const url = await pdf(est, true, win || undefined);
    if (!win && url) setLastPdfUrl(url);
  };

  const onDocFlyer = async () => {
    const est = selected || (await ensureEstimate());
    if (est) setFlyer(est);
  };

  const onDocReport = async () => {
    const est = selected || (await ensureEstimate());
    if (est) setReport(est);
  };

  const onDeliveryPill = (action: string) => {
    if (!selected || selected.status === "SENT") return;
    const anyMarked = selected.emailSentAt || selected.textSentAt || selected.doorDropStatus === "COMPLETED";
    if (!anyMarked) { setConfirm({ kind: "delivery", action, estimateId: selected.id }); return; }
    delivery(selected, action);
  };

  const confirmYes = async () => {
    if (!confirm) { setConfirm(null); return; }
    if (busy) return;
    const est = list.find((e) => e.id === confirm.estimateId);
    if (!est || est.status === "SENT") { setConfirm(null); return; }
    setBusy(true);
    if (confirm.kind === "delivery") {
      await delivery(est, confirm.action);
    } else if (confirm.kind === "sent") {
      try {
        const r = await fetch("/api/estimates", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: est.id, status: "SENT" }) });
        if (!r.ok) { setMessage((await r.text()) || "Failed to mark as sent."); setConfirm(null); setBusy(false); return; }
        setList((prev) => prev.map((e) => (e.id === est.id ? { ...e, status: "SENT" } : e)));
        setMessage("Estimate marked as sent.");
        void load();
      } catch (e: any) { setMessage(e?.message || "Failed to mark as sent."); setConfirm(null); setBusy(false); return; }
    } else if (confirm.kind === "delete") {
      try {
        const r = await fetch("/api/estimates", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: est.id, status: "SUPERSEDED" }) });
        if (!r.ok) { setMessage((await r.text()) || "Failed to delete estimate."); setConfirm(null); setBusy(false); return; }
        setList((prev) => prev.map((e) => (e.id === est.id ? { ...e, status: "SUPERSEDED" } : e)));
        setSelectedId(null);
        setMessage("Estimate deleted.");
        void load();
      } catch (e: any) { setMessage(e?.message || "Failed to delete estimate."); setConfirm(null); setBusy(false); return; }
    }
    setConfirm(null);
    setBusy(false);
  };

  const rebind = async (est: any, source: string) => {
    if (!est || est.status === "SENT" || est.status === "SUPERSEDED") return;
    const estProperty = customer.properties.find((p: any) => p.id === est.propertyId) || customer.properties[0] || targetProperty;
    const ecmp = deriveComparison(estProperty, est, pricing || undefined);
    const fig = source === "records" ? ecmp.blue : source === "combined" ? ecmp.combined : ecmp.green;
    if (!fig) return;
    setBusy(true);
    try {
      const body = {
        id: est.id,
        customerId: est.customerId || customer.id,
        propertyId: est.propertyId,
        propertyAddress: est.propertyAddress,
        customerName: est.customerName,
        attentionName: est.attentionName || "",
        customerEmail: est.customerEmail || "",
        customerPhone: est.customerPhone || "",
        finalSellingPrice: fig.dollars,
        notes: est.notes || "",
        measurement: {
          ...(est.measurement || {}),
          squares: fig.netSquares,
          totalSquares: fig.totalSquares,
          pivot: {
            service: ecmp.service,
            bindingSource: source,
            provenance: ecmp.provenance,
            blueBasis: ecmp.blueBasis,
            pitchAssumed: ecmp.pitchAssumed,
            green: ecmp.green ? { netSquares: ecmp.green.netSquares, totalSquares: ecmp.green.totalSquares, dollars: ecmp.green.dollars, sqft: ecmp.green.sqft } : null,
            blue: ecmp.blue ? { netSquares: ecmp.blue.netSquares, totalSquares: ecmp.blue.totalSquares, dollars: ecmp.blue.dollars } : null,
            combined: ecmp.combined ? { netSquares: ecmp.combined.netSquares, totalSquares: ecmp.combined.totalSquares, dollars: ecmp.combined.dollars } : null,
          },
        },
      };
      const r = await fetch("/api/estimates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) {
        const t = await r.text();
        setMessage(t || "Failed to update quote source.");
        return;
      }
      const json: any = await r.json();
      const updated = { ...json, measurement: (() => { try { return JSON.parse(json.measurementJson || "{}"); } catch { return body.measurement; } })() };
      setList((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      void load();
      setSheetFor(null);
      onEstimateSaved?.(est.propertyId, fig.dollars);
      setMessage("Quote source updated.");
    } catch (e: any) {
      setMessage(e?.message || "Failed to update quote source.");
    } finally {
      setBusy(false);
    }
  };

  const fmtMoneyDelta = (n: number) => (n < 0 ? "-" : "+") + money(Math.abs(n));
  const fmtSqDelta = (n: number) => (n < 0 ? "-" : "+") + fmtSq(Math.abs(n));

  if (!targetProperty) {
    return (
      <section className="fp-card">
        <div className="fp-card-head">
          <div>
            <div className="fp-card-title">Roof & Price</div>
            <div className="fp-card-sub">Measurement Comparison</div>
          </div>
        </div>
        <p>No property linked yet.</p>
        {message && <p className="message">{message}</p>}
        <div className="fp-docs-label">Create & Send Documents</div>
        <button type="button" className="fp-doc primary" disabled>Create Proposal PDF</button>
        <div className="fp-doc-row">
          <button type="button" className="fp-doc half" disabled>Create Digital Flyer</button>
          <button type="button" className="fp-doc half alt" disabled>Create Roof Report</button>
        </div>
      </section>
    );
  }

  const calc = computeRoofEstimatePrice(
    customer.properties.find((p: any) => p.id === editor?.propertyId)?.roofingSquares,
    customer.properties.find((p: any) => p.id === editor?.propertyId)?.wastePercentage,
    customer.properties.find((p: any) => p.id === editor?.propertyId)?.pitchRatio
  );
  const editorProperty = editor ? customer.properties.find((p: any) => p.id === editor.propertyId) : null;
  const wastePct = solarFromProperty(targetProperty, selected)?.waste ?? Number(targetProperty?.wastePercentage ?? 18);

  let dsq = 0, dpct = 0, dcls = "", dcue = "", ddol = 0;
  if (solarFig && blueFig) {
    dsq = blueFig.totalSquares - solarFig.totalSquares;
    dpct = solarFig.totalSquares ? (dsq / solarFig.totalSquares) * 100 : 0;
    ddol = blueFig.dollars - solarFig.dollars;
    const ad = Math.abs(dpct);
    dcls = ad <= 5 ? "ok" : ad <= 12 ? "warn" : "bad";
    dcue = ad <= 5 ? "Close match" : ad <= 12 ? "Check pitch/eaves" : "Big gap - verify roof";
  }

const specs = buildPropertySpecs(targetProperty);
  const specLines = specScopeLines(specs);
  return (
    <section className="fp-card">
      <div className="fp-card-head">
        <div>
          <div className="fp-card-title">Roof & Price</div>
          <div className="fp-card-sub">{targetProperty.roofingOpportunity || cmp?.service} · Measurement Comparison</div>
          {propIndex > 0 && <span className="fp-prop-chip">Property {propIndex + 1}</span>}
        </div>
        <img
          className="fp-card-photo"
          src={`/api/street-view?address=${encodeURIComponent(targetProperty.propertyAddress)}&lat=${targetProperty.latitude || ""}&lng=${targetProperty.longitude || ""}`}
          onError={(e) => ((e.target as HTMLImageElement).style.display = "none")}
alt=""
        />
      </div>

      {specLines.length > 0 && (
        <div className="fp-specs">
          <div className="fp-specs-title">PROPERTY SPECS</div>
          {specLines.map(line => <div className="fp-specs-row" key={line}>{line}</div>)}
        </div>
      )}
      {specs.shortFastenersRequired && (
        <div className="fp-sf-banner">⚠ SHORT FASTENERS REQUIRED — exposed decking at {specs.exposed.porch && specs.exposed.sunroom ? "Porch + Sunroom" : specs.exposed.porch ? "Porch" : "Sunroom"}</div>
      )}

      {cmp && (
        <div className="fp-cmp">
          <div className={"fp-col" + (effectiveBound === "solar" && boundFigure ? " bound" : "")}>
            {effectiveBound === "solar" && boundFigure && <span className="fp-quote-pill">Quote</span>}
            <div className="fp-col-head">Google Solar{cmp.green?.savedQuote && <span className="fp-badge">Saved Quote</span>}</div>
            {solarFig ? (
              <>
                <div className="fp-hero">{fmtSq(solarFig.totalSquares)} <small>SQ TOTAL</small></div>
                <div className="fp-price">{money(solarFig.dollars)} <span>est. quote</span></div>
                <hr className="fp-cmp-hr" />
                <div className="fp-cmp-row">Net <b>{fmtSq(solarFig.netSquares)} SQ</b></div>
                <div className="fp-cmp-row">Pitch <b>{solarFig.pitch || targetProperty.pitchRatio || "-"}</b></div>
              </>
            ) : (
              <>
                <div className="fp-unavail-big">Unavailable</div>
                <div className="fp-unavail-text">No Solar measurement saved for this property</div>
              </>
            )}
          </div>

          <div className={"fp-col" + (effectiveBound === "records" && boundFigure ? " bound" : "") + (!blueFig ? " unavail" : "")}>
            {effectiveBound === "records" && boundFigure && <span className="fp-quote-pill">Quote</span>}
            <div className="fp-col-head">
              Public Data {blueFig && provenanceBadge(cmp, targetProperty)}
              {blueFig && cmp.pitchAssumed && <span className="fp-badge assumed">Pitch assumed</span>}
            </div>
            {blueFig ? (
              <>
                <div className="fp-hero">{fmtSq(blueFig.totalSquares)} <small>SQ TOTAL</small></div>
                <div className="fp-price">{money(blueFig.dollars)} <span>est. quote</span></div>
                <hr className="fp-cmp-hr" />
                <div className="fp-cmp-row">Net <b>{fmtSq(blueFig.netSquares)} SQ</b></div>
                <div className="fp-cmp-row">Pitch <b>{cmp.pitchAssumed ? "9.5/12 (assumed)" : targetProperty.pitchRatio ? targetProperty.pitchRatio : "No pitch"}</b></div>
              </>
            ) : (
              <>
                <div className="fp-unavail-big">Unavailable</div>
                <div className="fp-unavail-text">No public data available for this address</div>
                <div className="fp-unavail-text">Checked county GIS & building footprints</div>
                <div className="fp-unavail-foot">Quote locked to Solar</div>
              </>
            )}
          </div>
        </div>
      )}

      {solarFig && blueFig && (
        <div className={"fp-delta " + dcls}>
          <span className="fp-delta-cue">{dcue === "Close match" ? "✓ " + dcue : "⚠ " + dcue}</span>
          <span>
            Public Data {fmtSqDelta(dsq)} SQ ({fmtSqDelta(dpct).replace("%", "")}%) · {fmtMoneyDelta(ddol)}
          </span>
        </div>
      )}

      {solarFig && blueFig && cmp.combined && (
        <div className={"fp-combined" + (effectiveBound === "combined" && boundFigure ? " bound" : "")}>
          {effectiveBound === "combined" && boundFigure && <span className="fp-quote-pill">Quote</span>}
          <span className="fp-combined-label">Combined (Solar + Public Data)</span>
          <span className="fp-combined-val">{fmtSq(cmp.combined.totalSquares)} SQ · {money(cmp.combined.dollars)}</span>
        </div>
      )}

      {Number(targetProperty.measuredRoofSqFt) > 0 ? (
        <div className="fp-authority">
          <div className="fp-authority-main">
            {(() => {
              const net = Number(targetProperty.roofingSquares) || 0;
              const total = Number(targetProperty.materialSquares) || net * (1 + Number(targetProperty.wastePercentage ?? 18) / 100);
              const wasteShown = Number(targetProperty.wastePercentage ?? 18);
              return `${Number(targetProperty.measuredRoofSqFt).toLocaleString()} sq ft → ${fmtSq(net)} SQ + ${wasteShown}% waste = ${fmtSq(total)} SQ`;
            })()}
          </div>
          <div className="fp-authority-sub">Google Solar measurement · Imagery {targetProperty.imageryQuality || "-"}</div>
        </div>
      ) : (
        <div className="fp-authority">
          <div className="fp-authority-sub">No Solar measurement saved yet</div>
        </div>
      )}

      {boundFigure && (
        <div className="fp-banner">
          <div>
            <div className="fp-banner-label">Active Quote · {effectiveBound === "solar" ? "Google Solar" : effectiveBound === "records" ? "Public Data" : "Combined"}</div>
            <div className="fp-banner-val">{money(boundFigure.dollars)} · {fmtSq(boundFigure.totalSquares)} SQ</div>
            {cmp?.binding && cmp.binding !== "solar" && effectiveBound === "solar" && (
              <div className="fp-banner-note">Public Data unavailable — quote on Solar</div>
            )}
          </div>
          <button
            type="button"
            className="fp-change-btn"
            disabled={selected?.status === "SENT" || busy || loading || !loadOk}
            onClick={() => {
              setSheetFor(selected ? selected.id : "new");
            }}
          >
            {selected?.status === "SENT" ? "Sent — locked" : "Change"}
          </button>
        </div>
      )}

      {stale && (
        <div className="fp-warn">
          <span>Measurements changed — Recreate estimate</span>
          <button type="button" className="fp-warn-btn" onClick={() => start(targetProperty, selected, true)}>Recreate</button>
        </div>
      )}

      <div className="fp-delivery">
        <button
          type="button"
          className={"fp-deliv-pill" + (selected?.emailSentAt ? " on" : "")}
          disabled={!selected || selected.status === "SENT" || busy}
          onClick={() => onDeliveryPill("EMAIL_SENT")}
        >
          {selected?.emailSentAt ? "✓ Email Sent" : "Email Sent"}
        </button>
        <button
          type="button"
          className={"fp-deliv-pill" + (selected?.textSentAt ? " on" : "")}
          disabled={!selected || selected.status === "SENT" || busy}
          onClick={() => onDeliveryPill("TEXT_SENT")}
        >
          {selected?.textSentAt ? "✓ Text Sent" : "Text Sent"}
        </button>
        <button
          type="button"
          className={"fp-deliv-pill" + (selected?.doorDropStatus === "COMPLETED" ? " on" : "")}
          disabled={!selected || selected.status === "SENT" || busy}
          onClick={() => onDeliveryPill("DOOR_COMPLETED")}
        >
          {selected?.doorDropStatus === "COMPLETED" ? "✓ Door Drop" : "Door Drop"}
        </button>
      </div>
      <div className="fp-deliv-note">
        {selected?.status === "SENT" ? "Sent — delivery locked. Marks are saved to the record — nothing is sent automatically." : selected ? "Marks are saved to the record — nothing is sent automatically." : "Save an estimate first."}
      </div>

      {confirm && (
        <div className="fp-confirm-row">
          <span>
            {confirm.kind === "delivery"
              ? "Marking a delivery locks this estimate as SENT. Continue?"
              : confirm.kind === "sent"
              ? "Mark this estimate as sent? It will lock and can no longer be edited."
              : "Delete this estimate? It will be removed from this record."}
          </span>
          <button type="button" className="yes" onClick={confirmYes}>Confirm</button>
          <button type="button" className="no" onClick={() => setConfirm(null)}>Cancel</button>
        </div>
      )}

      <div className="fp-docs-label">Create & Send Documents</div>
      <button type="button" className="fp-doc primary" onClick={onDocPdf} disabled={busy || loading || !loadOk || !targetProperty}>Create Proposal PDF</button>
      <div className="fp-doc-row">
        <button type="button" className="fp-doc half" onClick={onDocFlyer} disabled={busy || loading || !loadOk}>Create Digital Flyer</button>
        <button type="button" className="fp-doc half alt" onClick={onDocReport} disabled={busy || loading || !loadOk}>Create Roof Report</button>
      </div>
      {lastPdfUrl && (
        <div className="fp-pdf-link-row">
          <a href={lastPdfUrl} target="_blank" rel="noreferrer">Open PDF</a>
        </div>
      )}

      <div className="fp-util-row">
        {selected && selected.status !== "SENT" && (
          <button type="button" className="fp-util" onClick={() => start(targetProperty, selected)}>Edit Estimate</button>
        )}
        {!selected && targetProperty && (
          <button type="button" className="fp-util" disabled={busy || loading || !loadOk} onClick={() => start(targetProperty)}>Create Estimate</button>
        )}
        {selected && (
          <div className="fp-more-wrap">
            <button type="button" className="fp-util" onClick={() => setMoreOpen((v) => !v)}>More ▾</button>
            {moreOpen && (
              <div className="fp-more-menu">
                {selected.status !== "SENT" ? (
                  <>
                    <button type="button" onClick={() => { setMoreOpen(false); start(targetProperty, selected, true); }}>Recreate</button>
                    <button type="button" onClick={() => { setMoreOpen(false); setConfirm({ kind: "sent", estimateId: selected.id }); }}>Mark as Sent</button>
                    <button type="button" className="danger" onClick={() => { setMoreOpen(false); setConfirm({ kind: "delete", estimateId: selected.id }); }}>Delete Estimate</button>
                  </>
                ) : (
                  <button type="button" disabled>Sent ✓</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {visible.length > 1 && (
        <div className="fp-other">
          <button type="button" className="fp-util" onClick={() => setOthersOpen((v) => !v)}>Other Estimates ({visible.length - 1})</button>
          {othersOpen && visible.filter((e) => e.id !== selected?.id).map((e) => {
            const idx = customer.properties.findIndex((p: any) => p.id === e.propertyId);
            return (
              <div key={e.id} className="fp-other-row" onClick={() => { setSelectedId(e.id); setConfirm(null); }}>
                {new Date(e.createdAt || Date.now()).toLocaleDateString()} · <b>{money(e.finalSellingPrice)}</b> · {e.status}
                {idx > 0 && <span className="fp-prop-chip">Property {idx + 1}</span>}
              </div>
            );
          })}
        </div>
      )}

      {editor && (
        <div className="fp-editor-panel">
          <label>Property
            <select
              value={editor.propertyId}
              onChange={(e) => {
                const pid = e.target.value;
                const p = customer.properties.find((x: any) => x.id === pid);
                const pcalc = computeRoofEstimatePrice(p?.roofingSquares, p?.wastePercentage, p?.pitchRatio);
                setEditor({ ...editor, propertyId: pid, price: pcalc.finalPrice, sourceId: undefined });
              }}
            >
              {customer.properties.map((p: any) => (
                <option key={p.id} value={p.id}>{p.propertyAddress}</option>
              ))}
            </select>
          </label>
          <label>Selling price
            <input type="number" value={editor.price} onChange={(e) => setEditor({ ...editor, price: Number(e.target.value) })} />
          </label>
          <label>Internal estimate notes
            <textarea value={editor.notes} onChange={(e) => setEditor({ ...editor, notes: e.target.value })} />
          </label>
          {editorProperty && (
            <div className="fp-editor-calc">Current calculation: {money(calc.finalPrice)} at {fmtSq(calc.totalSq)} SQ
              {Number(editor.price) !== calc.finalPrice && (
                <button type="button" onClick={() => setEditor({ ...editor, price: calc.finalPrice })}>Reset to calculated</button>
              )}
            </div>
          )}
          <div className="fp-editor-actions">
            <button type="button" className="save-record-estimate" onClick={save} disabled={busy}>{editor.estimateId ? "Save Estimate" : "Create Estimate"}</button>
            <button type="button" onClick={() => setEditor(null)}>Cancel</button>
          </div>
        </div>
      )}

      {message && <p className="message">{message}</p>}
      {!loadOk && !loading && (
        <button type="button" className="fp-util" onClick={load}>Retry loading estimates</button>
      )}
      {loading && <p>Loading estimates…</p>}

      {flyer && <OnePriceFlyer estimate={flyer} customer={customer} onClose={() => setFlyer(null)} />}
      {report && selected && <RoofReport estimate={report} customer={customer} property={targetProperty} onClose={() => setReport(null)} />}
      {sheetFor && sheetCmp && (
        <ChangeSheet
          figures={{ solar: sheetCmp.green, blue: sheetCmp.blue, combined: sheetCmp.combined }}
          binding={sheetBinding}
          blueBadge={provenanceBadge(sheetCmp, sheetProperty)}
          onConfirm={(source) => {
            if (busy) return;
            const est = sheetFor !== "new" ? list.find((e) => e.id === sheetFor) : null;
            if (est) rebind(est, source);
            else if (sheetFor === "new") ensureEstimate().then((est) => { if (est) rebind(est, source); else setSheetFor(null); });
            else { setMessage("That estimate is no longer available."); setSheetFor(null); }
          }}
          onClose={() => setSheetFor(null)}
        />
      )}
    </section>
  );
}
