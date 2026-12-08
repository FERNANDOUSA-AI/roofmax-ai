"use client";
import { useEffect, useState } from "react";

type Event = { id: string; occurredAt: string; type: string; category: "hail" | "wind" | "tornado" | "other"; magnitude: string | null; distanceMiles: number; location: string; county: string; state: string; source: string; remarks: string };
type Data = { events: Event[]; summary: { totalReports: number; hailReports: number; windReports: number; tornadoReports: number; closestMiles: number | null }; meta: { sourceUrl: string; officialArchiveUrl: string }; disclaimer: string };
const icons = { hail: "●", wind: "≈", tornado: "↻", other: "◆" };

function opportunity(events: Event[]) {
  const now = Date.now();
  const score = events.reduce((best,event) => {
    const ageDays = Math.max(0,(now-new Date(event.occurredAt).valueOf())/86400000);
    const recency = ageDays <= 90 ? 35 : ageDays <= 180 ? 25 : ageDays <= 365 ? 15 : 5;
    const distance = event.distanceMiles <= 3 ? 35 : event.distanceMiles <= 5 ? 25 : event.distanceMiles <= 10 ? 15 : 5;
    const severity = event.category === "hail" || event.category === "tornado" ? 25 : event.category === "wind" ? 15 : 5;
    return Math.max(best,Math.min(100,recency+distance+severity));
  },0);
  return { score, label: score >= 70 ? "HOT — Inspect Today" : score >= 45 ? "WARM — Contact Homeowner" : score ? "WATCH — Review Conditions" : "NO NEARBY REPORTS", tone: score >= 70 ? "hot" : score >= 45 ? "warm" : "watch" };
}

export function StormHistory({ address, location }: { address: string; location: { latitude: number; longitude: number } }) {
  const [radius, setRadius] = useState(25), [days, setDays] = useState(365);
  const [data, setData] = useState<Data | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  useEffect(() => {
    let active = true; const controller = new AbortController(); setLoading(true); setError("");
    fetch(`/api/storm-history?lat=${location.latitude}&lng=${location.longitude}&radius=${radius}&days=${days}`, { signal: controller.signal }).then(async response => { const body = await response.json() as Data & { error?: string }; if (!response.ok) throw new Error(body.error); if (active) setData(body); }).catch(reason => { if (reason?.name !== "AbortError" && active) setError(reason instanceof Error ? reason.message : "Storm records could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [location.latitude, location.longitude, radius, days]);

  return <section className="storm-history" aria-busy={loading}><div className="storm-header"><div><span className="storm-eyebrow">FREE PUBLIC WEATHER DATA</span><h2>Storm History Near This Property</h2><p>Hail, damaging wind, and tornado reports near {address}.</p></div><div className="storm-filters"><label>Distance<select value={radius} onChange={event => setRadius(Number(event.target.value))}><option value="5">5 miles</option><option value="10">10 miles</option><option value="25">25 miles</option><option value="50">50 miles</option></select></label><label>History<select value={days} onChange={event => setDays(Number(event.target.value))}><option value="90">90 days</option><option value="365">1 year</option><option value="730">2 years</option></select></label></div></div>
    {loading && <div className="storm-state"><i>↻</i><b>Checking public storm records…</b><span>This does not use a RoofMax analysis credit.</span></div>}
    {!loading && error && <div className="storm-state storm-error"><i>!</i><b>Storm records are temporarily unavailable</b><span>{error}</span></div>}
    {!loading && !error && data && <><div className={`storm-opportunity ${opportunity(data.events).tone}`}><div><span>ROOFMAX OPPORTUNITY SCORE</span><b>{opportunity(data.events).label}</b><small>Prioritization only—not proof of property damage.</small></div><strong>{opportunity(data.events).score}<em>/100</em></strong></div><div className="storm-summary"><div><span>Nearby reports</span><b>{data.summary.totalReports}</b></div><div><span>Hail</span><b>{data.summary.hailReports}</b></div><div><span>Damaging wind</span><b>{data.summary.windReports}</b></div><div><span>Tornado</span><b>{data.summary.tornadoReports}</b></div><div><span>Closest report</span><b>{data.summary.closestMiles === null ? "None" : `${data.summary.closestMiles.toFixed(1)} mi`}</b></div></div>
      {data.events.length ? <div className="storm-list">{data.events.slice(0, 8).map(event => <article key={event.id}><div className={`storm-icon ${event.category}`}>{icons[event.category]}</div><div className="storm-event-main"><div><b>{event.type}</b>{event.magnitude && <strong>{event.magnitude}</strong>}</div><span>{new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.occurredAt))}</span><small>{event.location}{event.county ? ` · ${event.county} County` : ""}{event.state ? `, ${event.state}` : ""}</small>{event.remarks && <p>{event.remarks}</p>}</div><div className="storm-distance"><b>{event.distanceMiles.toFixed(1)}</b><span>miles from property</span></div></article>)}</div> : <div className="storm-state"><i>✓</i><b>No matching storm reports found</b><span>No hail, damaging-wind, or tornado reports were found within {radius} miles during this period.</span></div>}
      <div className="storm-footer"><p><b>Important:</b> {data.disclaimer}</p><div><a href={data.meta.sourceUrl} target="_blank" rel="noreferrer">Public report source</a><a href={data.meta.officialArchiveUrl} target="_blank" rel="noreferrer">NOAA archive</a></div></div></>}
  </section>;
}
