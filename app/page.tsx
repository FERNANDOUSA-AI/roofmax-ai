"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EstimateEngine } from "./EstimateEngine";
import { PropertyCRM, type EstimateOwner } from "./PropertyCRM";
import { CRMWorkspace } from "./CRMWorkspace";
import { MultiBuildingWorkspace } from "./MultiBuildingWorkspace";
import { WorkspaceModule } from "./WorkspaceModule";
import { StormHistory } from "./StormHistory";
import { RoofMaxToday, type TodayAction } from "./RoofMaxToday";
import { ScoutingMap } from "./ScoutingMap";
import { TasksWorkspace } from "./TasksWorkspace";
import { evaluateSendEligibility } from "./canvass-flow";
import "./roofmax-brand.css";
import "./roofmax-brand-details.css";
import "./dashboard-data.css";
import "./storm-history.css";
import "./customer-weather-dropdown.css";
import "./storm-score.css";
import "./roofmax-today.css";
import "./scouting-map.css";
import "./top-quick-access.css";

type Analysis = {
  address: string;
  roof: { areaSqFt: number; orderAreaSqFt: number; squares: number; segments: number; averagePitchDegrees: number; averagePitchRatio: string; imageryQuality: string };
  materials: { shingleBundles: number; underlaymentRolls: number; wastePercent: number };
  validation: { granularity: string; complete: boolean };
  mapImageUrl: string;
  location: { latitude: number; longitude: number };
};

type DashboardData = {
  metrics: { pipelineValue: number; activeProjects: number; proposalsWon: number; revenueThisMonth: number; pipelineNote: string; activeNote: string; wonNote: string; revenueNote: string };
  recentProjects: Array<{ id: string; initials: string; name: string; address: string; value: number; stage: string; tone: string }>;
  todayActions?: TodayAction[];
  nearbyLeads?: Array<{ id: string; customerId: string | null; initials: string; name: string; address: string; latitude: number; longitude: number; value: number; stage: string; tone: string; phone: string }>;
  scoutingProperties?: Array<{ id: string; customerId: string | null; address: string; latitude: number; longitude: number; scoutedAt: string; scoutStatus: "prospect" | "estimate-ready" | "delivered" | "appointment" | "closed"; roofBounds?: {sw:{latitude:number;longitude:number};ne:{latitude:number;longitude:number}} | null }>;
  schedule: Array<{ id: string; time: string; title: string; address: string; tone: string }>;
};

function milesBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const radians = (value: number) => value * Math.PI / 180;
  const latitude = radians(b.latitude - a.latitude), longitude = radians(b.longitude - a.longitude);
  const chord = Math.sin(latitude / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(longitude / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(chord), Math.sqrt(1 - chord));
}

const emptyDashboard: DashboardData = { metrics: { pipelineValue: 0, activeProjects: 0, proposalsWon: 0, revenueThisMonth: 0, pipelineNote: "0 open properties", activeNote: "0 total saved", wonNote: "0 won · 0 lost", revenueNote: "0 won this month" }, recentProjects: [], schedule: [] };

const nav = ["Overview", "Properties", "CRM", "Schedule", "Proposals", "Reports"];

export default function Home() {
  const [active, setActive] = useState("Overview");
  const [address, setAddress] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [notice, setNotice] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [commercialMeasurement, setCommercialMeasurement] = useState<{areaSqFt:number;squares:number;orderAreaSqFt:number}|null>(null);
  const [estimateOwner, setEstimateOwner] = useState<EstimateOwner | null>(null);
  const [sendEligibility, setSendEligibility] = useState<{ eligible: boolean; reason?: string; estimateId?: string } | null>(null);
  const [boundFigure, setBoundFigure] = useState<{ areaSqFt: number; segments: number; averagePitchRatio: string; wastePercent: number | null } | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData>(emptyDashboard);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const [crmOpenRecord, setCrmOpenRecord] = useState<{ propertyId:string; customerId:string|null } | null>(null);
  const [scoutingRecord, setScoutingRecord] = useState<{ propertyId:string; customerId:string|null } | null>(null);
  const [currentLocation, setCurrentLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [locationMessage, setLocationMessage] = useState("");
  const [leadRadius, setLeadRadius] = useState(10);
  const [locationOriginPropertyId, setLocationOriginPropertyId] = useState("");
  const [suggestions, setSuggestions] = useState<Array<{ placeId: string; text: string; main: string; secondary: string }>>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState("");
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [selectedPlace, setSelectedPlace] = useState<{ placeId: string; latitude?: number; longitude?: number } | null>(null);
  const sessionToken = useRef(crypto.randomUUID());
  const addressWrap = useRef<HTMLDivElement>(null);
  const nearbyLeads = useMemo(() => currentLocation ? (dashboard.nearbyLeads || []).map(lead => ({ ...lead, distance: milesBetween(currentLocation, lead) })).filter(lead => lead.id !== locationOriginPropertyId && lead.distance <= leadRadius).sort((a, b) => a.distance - b.distance).slice(0, 8) : [], [currentLocation, dashboard.nearbyLeads, leadRadius, locationOriginPropertyId]);

  useEffect(() => {
    if (active !== "Overview" && active !== "Today") return;
    let current = true;
    setDashboardLoading(true);
    fetch(`/api/dashboard?fresh=${Date.now()}`, { cache: "no-store" }).then(async response => {
      const body = await response.json() as DashboardData & { error?: string };
      if (!response.ok) throw new Error(body.error || "Dashboard data could not be loaded.");
      if (current) setDashboard(body);
    }).catch(() => { if (current) setDashboard(emptyDashboard); }).finally(() => { if (current) setDashboardLoading(false); });
    return () => { current = false; };
  }, [active, analysis, dashboardRefresh]);

  useEffect(() => {
    const propertyId = estimateOwner?.propertyId;
    if (!propertyId) { setSendEligibility(null); setBoundFigure(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const [propertyResponse, estimatesResponse] = await Promise.all([
          fetch(`/api/properties?id=${encodeURIComponent(propertyId)}`),
          fetch(`/api/estimates?propertyId=${encodeURIComponent(propertyId)}`),
        ]);
        const property = propertyResponse.ok ? await propertyResponse.json() as { property?: { canvassService?: string | null }; canvassService?: string | null } : null;
        const estimates = estimatesResponse.ok ? await estimatesResponse.json() : [];
        const list: Array<{ status?: string; measurement?: { areaSqFt?: number; segments?: number; averagePitchRatio?: string; wastePercent?: number; pivot?: { service?: string } | null } | null }> = Array.isArray(estimates) ? estimates : [];
        const service: string | null = property?.property?.canvassService ?? property?.canvassService ?? null;
        const unsent = list.filter(estimate => estimate.status === "DRAFT" || estimate.status === "PREVIEWED" || estimate.status === "APPROVED");
        const pivotMatch = unsent.find(estimate => estimate?.measurement?.pivot?.service && estimate.measurement.pivot.service === service);
        if (pivotMatch?.measurement) {
          const measurement = pivotMatch.measurement;
          setBoundFigure({
            areaSqFt: measurement.areaSqFt ?? 0,
            segments: measurement.segments ?? 0,
            averagePitchRatio: measurement.averagePitchRatio ?? "0/12",
            wastePercent: typeof measurement.wastePercent === "number" ? measurement.wastePercent : null,
          });
        } else {
          setBoundFigure(null);
        }
        const areaSqFt = commercialMeasurement?.areaSqFt ?? analysis?.roof?.areaSqFt ?? null;
        const boundArea = pivotMatch?.measurement?.areaSqFt ?? areaSqFt;
        if (!cancelled) setSendEligibility(evaluateSendEligibility({ canvassService: service, estimates: list, boundAreaSqFt: boundArea }));
      } catch {
        if (!cancelled) {
          setSendEligibility({ eligible: false, reason: "Send check unavailable — reload before sending." });
          setBoundFigure(null);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [estimateOwner?.propertyId, analysis?.roof?.areaSqFt, commercialMeasurement?.areaSqFt, dashboardRefresh]);

  useEffect(() => {
    if (address.trim().length < 3 || analysis?.address === address || selectedPlace) { setSuggestions([]); setSuggestionsLoading(false); return; }
    const timer = setTimeout(async () => {
      setSuggestionsLoading(true); setSuggestionsError("");
      try {
        const response = await fetch("/api/address-suggestions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: address, sessionToken: sessionToken.current }) });
        const data = await response.json() as { error?: string; suggestions?: Array<{ placeId: string; text: string; main: string; secondary: string }> };
        if (!response.ok) throw new Error(data.error || "Address suggestions are temporarily unavailable.");
        setSuggestions(data.suggestions || []); setSuggestionsOpen(true); setActiveSuggestion(-1);
      } catch (error) { setSuggestions([]); setSuggestionsError(error instanceof Error ? error.message : "Address suggestions are temporarily unavailable."); }
      finally { setSuggestionsLoading(false); }
    }, 320);
    return () => clearTimeout(timer);
  }, [address, analysis?.address, selectedPlace]);

  useEffect(() => {
    const close = (event: PointerEvent) => { if (!addressWrap.current?.contains(event.target as Node)) setSuggestionsOpen(false); };
    document.addEventListener("pointerdown", close); return () => document.removeEventListener("pointerdown", close);
  }, []);

  async function chooseAddress(item: { placeId: string; text: string }) {
    setAddress(item.text); setSuggestionsOpen(false); setSuggestions([]); setSuggestionsError("");
    try {
      const response = await fetch("/api/place-details", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ placeId: item.placeId, sessionToken: sessionToken.current }) });
      const data = await response.json() as { error?: string; address?: string; placeId: string; location?: { latitude: number; longitude: number } };
      if (!response.ok) throw new Error(data.error);
      setAddress(data.address || item.text); setSelectedPlace({ placeId: data.placeId, latitude: data.location?.latitude, longitude: data.location?.longitude }); sessionToken.current = crypto.randomUUID();
    } catch { setSelectedPlace({ placeId: item.placeId }); }
  }

  function addressKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setSuggestionsOpen(false); return; }
    if (suggestionsOpen && suggestions.length) {
      if (event.key === "ArrowDown") { event.preventDefault(); setActiveSuggestion(i => (i + 1) % suggestions.length); return; }
      if (event.key === "ArrowUp") { event.preventDefault(); setActiveSuggestion(i => i <= 0 ? suggestions.length - 1 : i - 1); return; }
      if (event.key === "Enter" && activeSuggestion >= 0) { event.preventDefault(); chooseAddress(suggestions[activeSuggestion]); return; }
    }
    if (event.key === "Enter") analyze();
  }

  async function analyze() {
    if (!address.trim()) { setNotice("Enter a property address to begin."); return; }
    setAnalyzing(true); setNotice(""); setAnalysis(null); setCommercialMeasurement(null);
    try {
      const response = await fetch("/api/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, placeId: selectedPlace?.placeId, latitude: selectedPlace?.latitude, longitude: selectedPlace?.longitude }) });
      const data = await response.json() as Analysis & { error?: string };
      if (!response.ok) throw new Error(data.error || "Analysis failed.");
      setEstimateOwner(null); setAnalysis(data); setAddress(data.address); setNotice("Address verified — live Google roof geometry is ready.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Analysis failed."); }
    finally { setAnalyzing(false); }
  }

  function newProperty() {
    setActive("Overview"); setAddress(""); setAnalysis(null); setCommercialMeasurement(null); setEstimateOwner(null); setSelectedPlace(null); setSuggestions([]); setSuggestionsOpen(false); setNotice("Ready for a new property address.");
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => document.getElementById("address")?.focus(), 50);
  }

  function goHome() { setActive("Overview"); window.scrollTo({ top: 0, behavior: "smooth" }); }

  function openScoutingMap() {
    setActive("Overview");
    setTimeout(() => document.querySelector<HTMLButtonElement>(".scouting-open")?.click(), 0);
  }

  function useMyLocation() {
    if (!navigator.geolocation) { setLocationStatus("error"); setLocationMessage("Location permission is required to automatically center Field Scouting on your current position."); return; }
    setLocationStatus("loading"); setLocationMessage("");
    const found = (position: GeolocationPosition) => {
      setCurrentLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      setLocationOriginPropertyId("");
      setLocationStatus("ready"); setLocationMessage("Using your device location.");
    };
    const failed = (error: GeolocationPositionError) => {
      setLocationStatus("error");
      setLocationMessage(error.code === 1 ? "Location permission is required to automatically center Field Scouting on your current position." : "RoofMax could not obtain your location after two attempts. Close Field Scouting and reopen it to try again.");
    };
    navigator.geolocation.getCurrentPosition(found, firstError => {
      if (firstError.code === 1) { failed(firstError); return; }
      navigator.geolocation.getCurrentPosition(found, failed, { enableHighAccuracy: true, timeout: 20000, maximumAge: 120000 });
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  function useSavedPropertyLocation(propertyId: string) {
    setLocationOriginPropertyId(propertyId);
    const property = (dashboard.nearbyLeads || []).find(lead => lead.id === propertyId);
    if (!property) { setCurrentLocation(null); setLocationStatus("idle"); setLocationMessage(""); return; }
    setCurrentLocation({ latitude: property.latitude, longitude: property.longitude });
    setLocationStatus("ready");
    setLocationMessage(`Showing leads near ${property.address}`);
  }

  async function updateTodayStatus(id: string, status: string) {
    const response = await fetch("/api/properties", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, leadStatus: status }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) { setNotice(body.error || "The follow-up status could not be updated."); return; }
    setNotice(status === "Follow-Up" ? "Added to your follow-up queue." : status === "Follow-Up Done" ? "Follow-up completed and removed from Today." : "Customer status updated.");
    setDashboardRefresh(value => value + 1);
  }

  function openCrmRecord(record: { id:string; customerId:string|null }) {
    setCrmOpenRecord({ propertyId: record.id, customerId: record.customerId });
    setActive("Properties");
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={goHome} aria-label="RoofMax AI dashboard"><img src="/roofmax-logo-brand.png" alt="RoofMax USA"/><span>AI PLATFORM</span></button>
        <nav aria-label="Main navigation">
          <p className="nav-label">WORKSPACE</p>
          {nav.map((item, i) => <button key={item} title={item} data-label={item} aria-label={item} onClick={() => setActive(item)} className={active === item ? "nav-item active" : "nav-item"}><span className="nav-icon">{["⌂","◇","▤","□","▱","▥"][i]}</span>{item}</button>)}
          <p className="nav-label second">MANAGE</p>
          {[["Team","♟"],["Products","▰"],["Integrations","↔"],["Settings","⚙"]].map(x => <button title={x[0]} data-label={x[0]} aria-label={x[0]} onClick={()=>setActive(x[0])} className={active===x[0]?"nav-item active":"nav-item"} key={x[0]}><span className="nav-icon">{x[1]}</span>{x[0]}</button>)}
        </nav>
        <div className="usage"><div className="usage-head"><span>Monthly analyses</span><b>42 / 100</b></div><div className="bar"><i /></div><small>Resets in 18 days</small></div>
        <div className="profile"><div className="avatar">FG</div><div><b>Fernando Guerrero</b><span>Admin</span></div><button aria-label="Open account menu">⋮</button></div>
      </aside>

      <section className="content">
        <header><div><button className="mobile-brand" onClick={goHome} aria-label="RoofMax AI dashboard"><img src="/roofmax-logo-brand.png" alt="RoofMax USA"/></button><h1>Good morning, Fernando <span>👋</span></h1><p>Here&apos;s what&apos;s happening with your roofing business today.</p></div><div className="header-actions"><button className="icon-btn" onClick={goHome} aria-label="Go to RoofMax dashboard" title="Dashboard"><img src="/roofmax-icon.png" alt=""/></button><button className="primary" onClick={newProperty}>＋ New property</button></div></header>

        <nav className="top-quick-access" aria-label="RoofMax quick access">
          <button onClick={newProperty}><i>＋</i><span>New Lead</span></button>
          <button onClick={openScoutingMap}><i>⌖</i><span>Map</span></button>
          <button className={active==="Prospects"?"active":""} onClick={()=>setActive("Prospects")}><i>◇</i><span>Prospects</span></button>
          <button className={active==="Commercial Customers"?"active":""} onClick={()=>setActive("Commercial Customers")}><i>▦</i><span>Commercial</span></button>
          <button className={active==="Customers"?"active":""} onClick={()=>setActive("Customers")}><i>♟</i><span>Customers</span></button>
           <button className={active==="Today"?"active":""} onClick={()=>setActive("Today")}><i>✓</i><span>Today</span></button>
           <button className={active==="Tasks"?"active":""} onClick={()=>setActive("Tasks")}><i>☑</i><span>Tasks</span></button>
           <button className={active==="Proposals"?"active":""} onClick={()=>setActive("Proposals")}><i>▱</i><span>Approved Jobs</span></button>
        </nav>

        {active === "CRM" || active === "Properties" ? <CRMWorkspace openRecord={crmOpenRecord} onOpenRecordHandled={()=>setCrmOpenRecord(null)}/> : active === "Prospects" ? <CRMWorkspace view="prospects"/> : active === "Commercial Customers" ? <><CRMWorkspace view="commercial"/><MultiBuildingWorkspace/></> : active === "Customers" ? <CRMWorkspace view="customers"/> : active === "Today" ? <RoofMaxToday actions={dashboard.todayActions || []} loading={dashboardLoading} onStatus={updateTodayStatus} onOpenRecord={openCrmRecord}/> : active === "Tasks" ? <TasksWorkspace onOpenRecord={openCrmRecord}/> : active !== "Overview" ? <WorkspaceModule name={active} onNavigate={setActive} onNewProperty={newProperty}/> : <>
        <section className="analyzer">
          <div className="analyzer-copy"><span className="eyebrow">AI ROOF ANALYSIS</span><h2>Measure any roof<br/>in under 30 seconds.</h2><p>Enter an address and Roofmax AI instantly validates the property, maps the roof geometry, and prepares a complete estimate.</p><div className="address-wrap" ref={addressWrap}><div className="address-box"><span>⌖</span><input id="address" value={address} onChange={e => { setAddress(e.target.value); setSelectedPlace(null); }} onFocus={() => (suggestions.length || suggestionsLoading) && setSuggestionsOpen(true)} onKeyDown={addressKeyDown} placeholder="Start typing a property address" aria-label="Property address" aria-autocomplete="list" aria-expanded={suggestionsOpen} aria-controls="address-suggestions" autoComplete="off"/><button onClick={analyze}>{analyzing ? "Analyzing…" : "Analyze roof →"}</button></div>{suggestionsOpen && (suggestionsLoading || suggestions.length > 0) && <div id="address-suggestions" className="suggestions" role="listbox">{suggestionsLoading && <div className="suggestion-loading">Finding residential addresses…</div>}{suggestions.map((item,index) => <button key={item.placeId} role="option" aria-selected={index === activeSuggestion} className={index === activeSuggestion ? "selected" : ""} onMouseDown={event => { event.preventDefault(); chooseAddress(item); }}><span>⌖</span><div><b>{item.main}</b><small>{item.secondary}</small></div></button>)}<em>Powered by Google</em></div>}{suggestionsError && <div className="autocomplete-error">{suggestionsError} You can still enter the address manually.</div>}</div>{notice && <div className="notice">✓ {notice}</div>}<div className="trust"><span>✓ Address validation</span><span>✓ Satellite imagery</span><span>✓ AI measurements</span></div></div>
          <div className="roof-card" aria-label="Aerial roof analysis preview">{analysis ? <img className="satellite" src={analysis.mapImageUrl} alt={`Satellite view of ${analysis.address}`} /> : <><div className="map-grid"/><div className="road road-a"/><div className="road road-b"/></>}<div className="house"><div className="roof-shape"/><div className="ridge r1"/><div className="ridge r2"/><b>{analysis ? analysis.roof.areaSqFt.toLocaleString() : "2,847"} <small>sq ft</small></b></div><div className="map-chip"><span>ROOF AREA</span><b>{analysis ? analysis.roof.areaSqFt.toLocaleString() : "2,847"} sq ft</b></div><div className="accuracy">● {analysis ? analysis.roof.imageryQuality.toLowerCase() : "High"} confidence</div></div>
        </section>

        {analysis && <section className="analysis-results" aria-live="polite"><div className="result-head"><div><span>LIVE GOOGLE ANALYSIS</span><h2>{analysis.address}</h2><p>{analysis.validation.granularity.replaceAll("_", " ")} validation · {analysis.roof.segments} detected roof segments</p></div><strong>✓ Verified</strong></div><div className="result-grid">{[["Measured roof",`${analysis.roof.areaSqFt.toLocaleString()} sq ft`],["Order quantity",`${analysis.roof.squares} squares`],["Average pitch",analysis.roof.averagePitchRatio],["Waste factor",`${analysis.materials.wastePercent}%`]].map(item=><div key={item[0]}><span>{item[0]}</span><b>{item[1]}</b></div>)}</div><div className="materials"><h3>Material takeoff</h3><div><span><b>{analysis.materials.shingleBundles}</b> shingle bundles</span><span><b>{analysis.materials.underlaymentRolls}</b> underlayment rolls</span><span><b>{analysis.roof.orderAreaSqFt.toLocaleString()} sq ft</b> incl. waste</span></div></div><p className="source-note">Measurements are derived from Google Solar API building insights. Confirm field conditions before ordering materials.</p></section>}

        {analysis && <StormHistory address={analysis.address} location={analysis.location} />}
        {analysis && <PropertyCRM analysis={analysis} googlePlaceId={selectedPlace?.placeId} onOwnerChange={setEstimateOwner} onCommercialTotals={setCommercialMeasurement} />}
        {analysis && <EstimateEngine address={analysis.address} measurement={commercialMeasurement?{...analysis.roof,...commercialMeasurement}:analysis.roof} owner={estimateOwner} location={analysis.location} sendEligibility={sendEligibility} boundMeasurement={boundFigure ? { ...(commercialMeasurement ? { ...analysis.roof, ...commercialMeasurement } : analysis.roof), areaSqFt: boundFigure.areaSqFt, squares: boundFigure.areaSqFt / 100, segments: boundFigure.segments, averagePitchRatio: boundFigure.averagePitchRatio } : undefined} wasteOverridePercent={boundFigure?.wastePercent ?? undefined} />}

        <section className="metrics" aria-busy={dashboardLoading}>
          {[["Pipeline value",`$${dashboard.metrics.pipelineValue.toLocaleString()}`,dashboard.metrics.pipelineNote,"blue","↗"],["Active projects",dashboard.metrics.activeProjects.toLocaleString(),dashboard.metrics.activeNote,"violet","⌂"],["Proposals won",`${dashboard.metrics.proposalsWon}%`,dashboard.metrics.wonNote,"green","✓"],["Revenue this month",`$${dashboard.metrics.revenueThisMonth.toLocaleString()}`,dashboard.metrics.revenueNote,"orange","$"]].map(m=><article key={m[0]}><div className={`metric-icon ${m[3]}`}>{m[4]}</div><div><span>{m[0]}</span><b>{dashboardLoading?"—":m[1]}</b><small>{dashboardLoading?"Loading RoofMax records…":m[2]}</small></div></article>)}
        </section>

        <section className="nearby-leads panel">
          <div className="panel-head nearby-head"><div><span className="nearby-eyebrow">LOCATION LEADS</span><h3>Nearby Leads</h3><p>Find the closest active RoofMax CRM properties from your current location.</p></div><div className="nearby-controls"><label>Within <select value={leadRadius} onChange={event=>setLeadRadius(Number(event.target.value))}><option value={5}>5 miles</option><option value={10}>10 miles</option><option value={25}>25 miles</option><option value={50}>50 miles</option></select></label><button onClick={useMyLocation} disabled={locationStatus === "loading"}>{locationStatus === "loading" ? "Finding you…" : currentLocation ? "Refresh Location" : "Use My Location"}</button></div></div>
          {locationMessage && <div className={`nearby-message ${locationStatus === "error" ? "error" : "success"}`}>{locationMessage}</div>}
          <div className="nearby-fallback"><label><b>Start from a saved property</b><span>Use this when GPS is blocked or when you want leads near a specific job.</span></label><select value={locationOriginPropertyId} onChange={event=>useSavedPropertyLocation(event.target.value)}><option value="">Choose a RoofMax property…</option>{(dashboard.nearbyLeads || []).map(lead=><option key={lead.id} value={lead.id}>{lead.address}</option>)}</select></div>
          {!currentLocation && <div className="nearby-start"><div>⌖</div><b>See leads closest to you</b><span>Use your phone location, or choose a saved property above. Your device location is never saved to customer records.</span><button onClick={useMyLocation} disabled={locationStatus === "loading"}>{locationStatus === "loading" ? "Finding you…" : "Use My Location"}</button></div>}
          {currentLocation && nearbyLeads.length > 0 && <div className="nearby-list">{nearbyLeads.map(lead=><article key={lead.id}><div className="nearby-distance"><b>{lead.distance.toFixed(1)}</b><span>miles</span></div><div className="nearby-person"><i>{lead.initials}</i><div><b>{lead.name}</b><span>{lead.address}</span>{lead.phone && <small>{lead.phone}</small>}</div></div><span className={`status ${lead.tone}`}>● {lead.stage}</span><strong>{lead.value ? `$${lead.value.toLocaleString()}` : "No estimate"}</strong><div className="nearby-actions"><button onClick={()=>openCrmRecord(lead)}>Open Lead</button><button onClick={()=>window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(lead.address)}`,"_blank","noopener,noreferrer")}>Directions</button></div></article>)}</div>}
          {currentLocation && nearbyLeads.length === 0 && <div className="nearby-start compact"><div>◇</div><b>No active leads within {leadRadius} miles</b><span>Increase the distance or save more analyzed properties with location data.</span></div>}
        </section>

        <ScoutingMap center={currentLocation} onUseSaved={useSavedPropertyLocation} savedProperties={dashboard.nearbyLeads || []} scoutingHistory={dashboard.scoutingProperties || []} onCreated={()=>setDashboardRefresh(value=>value+1)} onOpenRecord={record=>setScoutingRecord({propertyId:record.id,customerId:record.customerId})}/>
        {scoutingRecord&&<div className="scouting-crm-overlay" role="dialog" aria-modal="true" aria-label="RoofMax property record"><header><div><b>ROOFMAX CRM</b><span>Existing property and customer information</span></div><button onClick={()=>setScoutingRecord(null)}>Back to Scouting Map</button></header><div><CRMWorkspace openRecord={scoutingRecord}/></div></div>}

        <section className="lower-grid">
          <article className="panel recent"><div className="panel-head"><div><h3>Recent projects</h3><p>Live customer, property, and estimate records from RoofMax CRM.</p></div><button onClick={() => setActive("Properties")}>View all →</button></div><div className="table-head"><span>HOMEOWNER</span><span>STATUS</span><span>ESTIMATE</span><span></span></div>{dashboard.recentProjects.map(project=><div className="project" key={project.id}><div className="person"><div>{project.initials}</div><p><b>{project.name}</b><span>{project.address}</span></p></div><span className={`status ${project.tone}`}>● {project.stage}</span><b className="value">{project.value?`$${project.value.toLocaleString()}`:"Not set"}</b><button onClick={()=>setActive("Properties")} aria-label={`Open ${project.name} in Properties`}>›</button></div>)}{!dashboardLoading&&dashboard.recentProjects.length===0&&<div className="dashboard-empty"><b>No saved properties yet</b><span>Analyze a roof to create your first real RoofMax project.</span><button onClick={newProperty}>New property</button></div>}</article>
          <aside className="panel today"><div className="panel-head"><div><h3>Today&apos;s schedule</h3><p>{new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric"}).format(new Date())}</p></div><button onClick={()=>setActive("Schedule")}>View schedule</button></div>{dashboard.schedule.map(event=><div className="event" key={event.id}><div className={`event-time ${event.tone}`}><b>{event.time.split(" ")[0]}</b><span>{event.time.split(" ")[1]}</span></div><div><b>{event.title}</b><span>⌖ {event.address}</span></div></div>)}{!dashboardLoading&&dashboard.schedule.length===0&&<div className="dashboard-empty schedule-empty"><b>No RoofMax appointments scheduled</b><span>The dashboard will show real appointments here when scheduling is connected.</span></div>}<button className="add-event" onClick={()=>setActive("Schedule")}>Open scheduling →</button></aside>
        </section>
        </>}
      </section>
    </main>
  );
}