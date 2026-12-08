"use client";

import React, { useRef } from "react";

const money = (n: any) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);

function esc(v: any): string {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseDamageTypes(raw: any): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((x) => x != null && String(x).trim() !== "").map(String);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((x) => x != null && String(x).trim() !== "").map(String);
      if (typeof parsed === "string" && parsed.trim()) return [parsed];
    } catch {
      if (raw.trim()) return [raw];
    }
  }
  return [];
}

function buildSummaryRows(property: any): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (!property) return rows;
  if (property.materialSquares != null && property.materialSquares !== "")
    rows.push({ label: "Total size", value: `${property.materialSquares} SQ (after waste)` });
  if (property.measuredRoofSqFt != null && property.measuredRoofSqFt !== "")
    rows.push({ label: "Measured area", value: `${property.measuredRoofSqFt} sq ft` });
  if (property.pitchRatio) rows.push({ label: "Pitch", value: String(property.pitchRatio) });
  if (property.roofType && property.roofType !== "Unknown")
    rows.push({ label: "Roof type", value: String(property.roofType) });
  if (property.imageryQuality) rows.push({ label: "Imagery quality", value: String(property.imageryQuality) });
  return rows;
}

function recommendation(opportunity: any): string {
  if (opportunity === "Full Roof Replacement") return "We recommend a full roof replacement.";
  if (opportunity === "Repair") return "We recommend repairing the damaged areas listed above.";
  return "See your RoofMax proposal for the recommended scope of work.";
}

export function RoofReport({
  estimate,
  customer,
  property,
  onClose,
}: {
  estimate: any;
  customer: any;
  property: any;
  onClose: () => void;
}) {
  const photoReady = useRef(false);

  const custName = customer?.customerName || estimate?.customerName || "";
  const address = property?.propertyAddress || estimate?.propertyAddress || "";
  const lat = property?.latitude ?? "";
  const lng = property?.longitude ?? "";
  const reportDate = new Date().toLocaleDateString();
  const seePhoto = Boolean(property && (property.latitude != null || property.longitude != null || address));
  const photoSrc = `/api/street-view?address=${encodeURIComponent(address)}&lat=${lat || ""}&lng=${lng || ""}`;

  const summaryRows = buildSummaryRows(property);
  const damageTypes = parseDamageTypes(customer?.damageTypes);
  const damageNotes = customer?.damageNotes || "";
  const showFindings = damageTypes.length > 0 || String(damageNotes).trim() !== "";
  const recText = recommendation(property?.roofingOpportunity);
  const price = Number(estimate?.finalSellingPrice) || 0;
  const cta = "Ready when you are — call or text Fernando Guerrero at (470) 900-0036 and we will schedule your project.";

  const printReport = () => {
    const rowsHtml = summaryRows
      .map((r) => `<div class="row"><span class="label">${esc(r.label)}</span><span class="value">${esc(r.value)}</span></div>`)
      .join("");
    const damagesHtml = damageTypes
      .map((d) => `<div class="check"><span class="badge">Damage</span><span>${esc(d)}</span></div>`)
      .join("");
    const findingsHtml = showFindings
      ? `<h2>Inspection Findings</h2><p class="text">Inspection findings recorded for this customer:</p>${damagesHtml}${
          String(damageNotes).trim() ? `<p class="notes">${esc(damageNotes)}</p>` : ""
        }`
      : "";
    const priceHtml = price > 0 ? `<div class="row price"><span class="label">Your OnePrice</span><span class="value">${esc(money(price))}</span></div>` : "";
    const photoHtml = seePhoto && photoReady.current ? `<img class="photo" src="${esc(photoSrc)}" alt="Property photo" />` : "";

    const html = `<!doctype html><html><head><meta charset="utf-8" /><title>Roof Condition &amp; Inspection Report</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a;margin:0;padding:32px;line-height:1.5;}
.head{display:flex;align-items:center;gap:16px;border-bottom:2px solid #111;padding-bottom:16px;margin-bottom:20px;}
.head img{height:56px;width:auto;}
h1{font-size:22px;margin:0 0 6px;text-transform:uppercase;}
.meta{font-size:13px;color:#444;margin:2px 0;}
.photo{width:100%;max-height:320px;object-fit:cover;border-radius:8px;margin:16px 0;display:block;}
h2{font-size:16px;margin:24px 0 10px;border-bottom:1px solid #ddd;padding-bottom:4px;text-transform:uppercase;}
.row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #eee;font-size:14px;}
.label{color:#555;text-transform:uppercase;}.lbl{text-transform:uppercase;}
.value{font-weight:600;}
.text{font-size:14px;margin:6px 0;}
.check{display:flex;align-items:center;gap:8px;padding:5px 0;font-size:14px;}
.badge{background:#b3261e;color:#fff;font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;text-transform:uppercase;}
.notes{white-space:pre-wrap;font-size:14px;margin:10px 0;border-left:3px solid #ccc;padding-left:12px;}
.price .value{font-size:18px;}
.cta{margin-top:24px;padding:14px 16px;border:1px solid #111;border-radius:8px;font-size:14px;font-weight:600;}
</style></head><body>
<div class="head"><img src="/roofmax-logo-brand.png" alt="RoofMax USA" /><div><h1>Roof Condition &amp; Inspection Report</h1>
${custName ? `<div class="meta">${esc(custName)}</div>` : ""}${address ? `<div class="meta">${esc(address)}</div>` : ""}<div class="meta"><span class="lbl">Report date:</span> ${esc(reportDate)}</div><div class="meta">Fernando Guerrero · RoofMax USA · (470) 900-0036 · info@roofmaxusa.com</div></div></div>
${photoHtml}
${rowsHtml ? `<h2>Your Roof — Summary</h2>${rowsHtml}` : ""}
${findingsHtml}
<h2>Recommendation &amp; Next Step</h2><p class="text">${esc(recText)}</p>${priceHtml}<div class="cta">${esc(cta)}</div>
</body></html>`;

    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) {
      alert("Popup blocked — allow popups for this site to print the report.");
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();

    const startPrint = () => {
      try {
        w.focus();
        w.print();
      } catch {
        /* noop */
      }
    };

    const race = new Promise<void>((resolve) => {
      const img = w.document.querySelector("img.photo") as HTMLImageElement | null;
      const timer = setTimeout(resolve, 800);
      if (img) {
        if (img.complete) {
          clearTimeout(timer);
          if (!img.naturalWidth) img.remove();
          resolve();
        } else {
          img.addEventListener("load", () => {
            clearTimeout(timer);
            resolve();
          });
          img.addEventListener("error", () => {
            clearTimeout(timer);
            img.remove();
            resolve();
          });
        }
      } else {
        clearTimeout(timer);
        resolve();
      }
    });
    race.then(startPrint);
  };

  return (
    <div className="property-inspector rr-overlay">
      <div className="rr-toolbar">
        <button className="rr-print" onClick={printReport}>
          Print / Save PDF
        </button>
        <button className="rr-close" onClick={onClose}>
          Close
        </button>
      </div>
      <article className="rr-doc">
        <header className="rr-head">
          <img src="/roofmax-logo-brand.png" alt="RoofMax USA" />
          <div>
            <h1>Roof Condition &amp; Inspection Report</h1>
            {custName ? <div className="rr-meta">{custName}</div> : null}
            {address ? <div className="rr-meta">{address}</div> : null}
            <div className="rr-meta">Report date: {reportDate}</div><div className="rr-meta">Fernando Guerrero · RoofMax USA · (470) 900-0036 · info@roofmaxusa.com</div>
          </div>
        </header>

        {seePhoto ? (
          <img
            className="rr-photo"
            src={photoSrc}
            alt="Property photo"
            onLoad={() => {
              photoReady.current = true;
            }}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        ) : null}

        {summaryRows.length > 0 ? (
          <>
            <h2>Your Roof — Summary</h2>
            {summaryRows.map((r) => (
              <div className="rr-row" key={r.label}>
                <span className="rr-label">{r.label}</span>
                <span className="rr-value">{r.value}</span>
              </div>
            ))}
          </>
        ) : null}

        {showFindings ? (
          <>
            <h2>Inspection Findings</h2>
            <div className="rr-text">Inspection findings recorded for this customer:</div>
            {damageTypes.map((d, i) => (
              <div className="rr-check" key={`${d}-${i}`}>
                <span className="rr-badge-damage">Damage</span>
                <span>{d}</span>
              </div>
            ))}
            {String(damageNotes).trim() ? <div className="rr-text">{damageNotes}</div> : null}
          </>
        ) : null}

        <h2>Recommendation &amp; Next Step</h2>
        <div className="rr-text">{recText}</div>
        {price > 0 ? (
          <div className="rr-row">
            <span className="rr-label">Your OnePrice</span>
            <span className="rr-value">{money(price)}</span>
          </div>
        ) : null}
        <div className="rr-cta">{cta}</div>
      </article>
    </div>
  );
}

export default RoofReport;