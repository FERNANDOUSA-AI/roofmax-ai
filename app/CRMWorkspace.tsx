"use client";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import "./crm.css";
import "./crm-editor.css";
import "./property-photo.css";
import "./property-photo-responsive.css";
import "./property-inspector.css";
import "./scouting-review.css";
import { CustomerEstimates, computeRoofEstimatePrice } from "./CustomerEstimates";
import { CustomerQuickContact } from "./CustomerQuickContact";
import { StormHistory } from "./StormHistory";
import { RoofFootprintPreview } from "./RoofFootprintPreview";
import PropertyPhotos from "./PropertyPhotos";
import { downscaleToJpeg, fetchPropertyPhotos, pickPhotoFile, uploadPropertyPhoto } from "./photo-upload";
import { ELEVATION_TO_SLOT } from "./property-shared";
import "./record-frontpage.css";

function pitchOptions(current?: string | null): Array<{ value: string; label: string }> {
  const base: string[] = [];
  for (let half = 4; half <= 24; half++) {
    const rise = half / 2;
    base.push(`${rise}/12`);
  }
  const values = base.slice();
  if (current && /^\d+(\.\d+)?\/12$/.test(current) && !values.includes(current)) {
    const rise = parseFloat(current);
    const idx = values.findIndex((v) => parseFloat(v) >= rise);
    if (idx === -1) values.push(current);
    else values.splice(idx, 0, current);
  }
  return values.map((value) => {
    const rise = parseFloat(value);
    return { value, label: rise >= 7 ? `${value} (Steep)` : value };
  });
}
const ownershipOptions=["Owner-Occupied","Rental","Investor-Owned","For Sale","Vacant","Unknown"];
const opportunityOptions=["Repair","Full Roof Replacement","Inspection Only","Unknown"];
const salesOptions=["Retail","Insurance","Unknown"];
const leadOptions=["New","Contacted","Meeting Planned","Inspection Scheduled","Proposal","Installation Scheduled","Won","Lost","Follow-Up","Follow-Up Done","Inactive"];
const entityOptions=["Individual","LLC","Corporation","Partnership","Trust","Government","Other","Unknown"];
const damageTypeOptions=["Wind damage","Hail damage","Missing shingles"];
const recordOpportunityOptions=["Repair","Full Roof Replacement","Inspection Only","Clean / Maintenance","No Need","Unknown"];
const materialOptions=["Unknown","Architectural / Dimensional Shingle","3-Tab Shingle","Luxury / Designer Shingle","Metal — Standing Seam (Concealed Fastener)","Metal — Exposed Fastener (5V Crimp / R-Panel / Corrugated)","Metal — Stone-Coated Steel","Flat / Low-Slope — TPO","Flat / Low-Slope — Modified Bitumen (Mod Bit)","Flat / Low-Slope — EPDM (Rubber)","Flat / Low-Slope — Built-Up (BUR / Tar & Gravel)","Wood Shake / Wood Shingle","Slate / Synthetic Slate","Tile (Clay / Concrete)","Mixed / Multiple Roof Types"];
const tearOffOptions=["1 Layer","2 Layers","3+ Layers","Unknown"];
const deckingTypeOptions=["OSB","Plywood","1x6 / 1x8 Plank","Skip / Spaced Sheathing","Unknown"];
const deckingConditionOptions=["Solid","Soft Spots","Needs Full Resheet","Unknown"];
const exposedDeckingMaterialOptions=["1x6 / 1x8 Tongue & Groove (3/4\" wood)","1/2\" Plywood / OSB","5/8\"+ Plywood / OSB","Beadboard / Unknown"];
const chimneyMaterialOptions=["Brick / Masonry","Framed / Siding Chase","Stone / Stucco"];
const chimneyFlashingOptions=["Good — Reuse","Replace Step & Counterflashing","Needs Masonry Reglet Cut-In"];
const chimneyCricketOptions=["Yes","No — Not Needed (<30\" wide)","No — Required (>30\" wide)"];
const leakLocationOptions=["Living / Family Room","Kitchen","Master Bedroom","Other Bedroom","Bathroom","Hallway / Foyer","Dining Room","Garage / Carport","Porch / Sunroom","Closet / Laundry / Utility","Attic Only (No Ceiling Stain)","Multiple / Unknown"];
const leakStatusOptions=["Active Drip (Emergency)","Old / Dry Stain","Unsure"];
const leakSeverityOptions=["Minor Ceiling Stain","Active Water Intrusion","Sagging Drywall / Soft Decking"];
const claimStatusOptions=["Not Filed Yet","Claim Filed","Inspection Scheduled","Inspected — Awaiting Scope","Scope Received","Approved","Supplement Pending","Denied","Closed / Paid"];
const stormTypeOptions=["Hail","Wind","Hail & Wind","Fallen Tree / Debris","Other"];
const policyTypeOptions=["RCV (Replacement Cost)","ACV Only / Roof Payment Schedule","Unknown"];
const shapeOptions=["Gable","Hip","Complex / Mixed","Flat / Low-Slope","Mansard / Gambrel","Unknown"];
const ventilationOptions=["Ridge Vent","Box / Turtle Vents","Turbines / Whirlybirds","Power Attic Fan","Solar Fan","Gable Vent","Soffit Vents"];
const skylightActionOptions=["Re-flash Only","Replace Unit","Curb-Mount","Deck-Mount"];
const gutterSizeOptions=["5\"","6\"","None"];
const gutterConditionOptions=["Good","Replace","Re-secure"];
const gutterGuardOptions=["None","Screen / Mesh","Solid Helmet"];
const valleyTypeOptions=["Open Metal (W-Valley)","Closed-Cut","Woven","Mixed"];
const dripEdgeColorOptions=["White","Black","Brown","Mill","Other"];
const storiesOptions=["1 Story","1.5 Story","2 Story","3+ Story"];
const accessFlagOptions=["Locked Gate","Dog on Property","Steep / Narrow Driveway"];
function parseLeakLocations(value:unknown):string[]{let parsed:any;if(Array.isArray(value))parsed=value;else if(typeof value==="string"&&value.trim()){try{const j=JSON.parse(value);parsed=Array.isArray(j)?j:[]}catch{parsed=[]}}else parsed=[];const set=new Set(parsed.filter((v:any)=>typeof v==="string"));return leakLocationOptions.filter(o=>set.has(o))}
function parseVentilation(value:unknown):string[]{let parsed:any;if(Array.isArray(value))parsed=value;else if(typeof value==="string"&&value.trim()){try{const j=JSON.parse(value);parsed=Array.isArray(j)?j:[]}catch{parsed=[]}}else parsed=[];const set=new Set(parsed.filter((v:any)=>typeof v==="string"));return ventilationOptions.filter(o=>set.has(o))}
function parseAccessFlags(value:unknown):string[]{let parsed:any;if(Array.isArray(value))parsed=value;else if(typeof value==="string"&&value.trim()){try{const j=JSON.parse(value);parsed=Array.isArray(j)?j:[]}catch{parsed=[]}}else parsed=[];const set=new Set(parsed.filter((v:any)=>typeof v==="string"));return accessFlagOptions.filter(o=>set.has(o))}
function ShapeSelect({value,onChange}:{value:any;onChange:(value:string)=>void}){const cur=typeof value==="string"?value:"";const extra=cur&&!shapeOptions.includes(cur)?cur:null;return <select value={cur||"Unknown"} onChange={e=>onChange(e.target.value)}>{extra&&<option value={extra}>{extra}</option>}{shapeOptions.map(o=><option key={o} value={o}>{o}</option>)}</select>}
function steepnessLabel(pitchRatio:unknown):string{const raw=typeof pitchRatio==="string"?pitchRatio:"";if(!/^\d+(\.\d+)?\/12$/.test(raw))return "";const rise=parseFloat(raw);if(rise<=6)return "WALKABLE";if(rise<10)return "STEEP";return "VERY STEEP"}
function MaterialSelect({value,onChange}:{value:any;onChange:(value:string)=>void}){const cur=typeof value==="string"?value:"";const extra=cur&&!materialOptions.includes(cur)?cur:null;return <select value={cur||"Unknown"} onChange={e=>onChange(e.target.value)}>{extra&&<option value={extra}>{extra}</option>}{materialOptions.map(o=><option key={o} value={o}>{o}</option>)}</select>}
function EnumSelect({value,options,onChange}:{value:any;options:string[];onChange:(value:string)=>void}){const cur=typeof value==="string"?value:"";const extra=cur&&!options.includes(cur)?cur:null;return <select value={cur} onChange={e=>onChange(e.target.value)}><option value="">—</option>{extra&&<option value={extra}>{extra}</option>}{options.map(o=><option key={o} value={o}>{o}</option>)}</select>}
function parseDamageTypes(value:unknown):string[]{
  let candidate:unknown;
  if(Array.isArray(value)){candidate=value}
  else if(typeof value==="string"){try{candidate=JSON.parse(value)}catch{return[]}}
  else{return[]}
  if(!Array.isArray(candidate))return[];
  const kept=new Set(candidate.filter((item):item is string=>typeof item==="string"&&damageTypeOptions.includes(item)));
  return damageTypeOptions.filter(option=>kept.has(option));
}
function normalizeCustomerDraft(customer:any){if(!customer)return customer;return{...customer,damageTypes:parseDamageTypes(customer.damageTypes),recordNotes:parseRecordNotes(customer.recordNotesJson)}}
function parseRecordNotes(value:unknown): Array<{id:string;text:string;createdAt:string;todo:boolean;done:boolean}>{
  let raw:any=value;
  if(typeof raw==="string"){try{raw=JSON.parse(raw)}catch{return []}}
  if(!Array.isArray(raw))return [];
  const out:Array<{id:string;text:string;createdAt:string;todo:boolean;done:boolean}>=[];
  for(let index=0;index<raw.length&&out.length<200;index++){
    const e:any=raw[index];
    const text=String(e?.text||"").trim();
    if(!text)continue;
    const id=typeof e?.id==="string"&&e.id?e.id:`note-${index}-${text.length}`;
    const createdAt=typeof e?.createdAt==="string"&&Date.parse(e.createdAt)?e.createdAt:new Date(0).toISOString();
    const todo=e?.todo===true;
    const done=e?.done===true;
    out.push({id,text,createdAt,todo,done});
    if(out.length>=200)break;
  }
  return out;
}

function azimuthToCompass(deg:any):string{
  const n=Number(deg);
  if(!Number.isFinite(n))return "";
  const labels=["North","North-East","East","South-East","South","South-West","West","North-West"];
  const index=Math.round((((n%360)+360)%360)/45)%8;
  return labels[index];
}

function fmtDetailDate(v:any):string{
  if(v===null||v===undefined||v==="")return "";
  if(typeof v==="string"){
    if(Date.parse(v))return new Date(v).toLocaleDateString();
    return v;
  }
  if(typeof v==="object"&&v!==null){
    const y=(v as any).year,m=(v as any).month,d=(v as any).day;
    if(typeof y==="number"&&typeof m==="number"&&typeof d==="number")return `${m}/${d}/${y}`;
    return "";
  }
  if(typeof v==="number")return "";
  return "";
}

function fmtDetailNum(v:any,digits=1):string{
  const n=Number(v);
  if(!Number.isFinite(n))return "";
  return n.toLocaleString(undefined,{maximumFractionDigits:digits,minimumFractionDigits:0});
}
function formatPhone(value:unknown):string{
  if(typeof value!=="string")return "";
  const trimmed=value.trim();
  if(!trimmed)return "";
  const digits=trimmed.replace(/[^0-9]/g,"");
  let local=digits;
  if(local.length===11&&local.charAt(0)==="1"){local=local.slice(1)}
  if(local.length===10){
    return "("+local.slice(0,3)+") "+local.slice(3,6)+"-"+local.slice(6);
  }
  return trimmed;
}

function formatPhoneInput(value:unknown):string{
  if(typeof value!=="string")return "";
  const digits=value.replace(/[^0-9]/g,"");
  let local=digits;
  if(local.length===11&&local.charAt(0)==="1"){local=local.slice(1)}
  if(local.length>10)return value.trim();
  if(local.length===0)return "";
  if(local.length<=3)return "("+local;
  if(local.length<=6)return "("+local.slice(0,3)+") "+local.slice(3);
  return "("+local.slice(0,3)+") "+local.slice(3,6)+"-"+local.slice(6);
}

function ClearableDateInput({type,value,onChange,onClear,ariaLabel}:{type:"date"|"datetime-local";value:string;onChange:(value:string)=>void;onClear:()=>void;ariaLabel:string}){
  return <span className="date-input-row"><input type={type} value={value} onChange={e=>onChange(e.target.value)}/>{value!==""&&<button type="button" className="date-clear-btn" aria-label={ariaLabel} onClick={onClear}><span aria-hidden="true">×</span></button>}</span>;
}

function phoneHref(value:unknown):string{
  if(typeof value!=="string")return "";
  const digits=value.replace(/[^0-9]/g,"");
  if(digits.length===10)return "+1"+digits;
  if(digits.length===11&&digits.charAt(0)==="1")return "+"+digits;
  return digits;
}

function isCustomerRecord(customer:any):boolean{
  return customer?.lifecycleStatus==="CUSTOMER";
}

function prospectStage(customer:any):string{
  const known=["New","Contacted","Meeting Planned","Inspection Scheduled","Proposal","Installation Scheduled","Won","Lost","Follow-Up","Follow-Up Done","Inactive"];
  const properties=Array.isArray(customer?.properties)?customer.properties:[];
  const statuses:string[]=[];
  for(const property of properties){
    const raw=property?.leadStatus;
    if(typeof raw!=="string"||!raw.trim()){statuses.push("New");continue}
    if(known.includes(raw)){statuses.push(raw)}
  }
  if(statuses.length===0)return "New";
  if(statuses.includes("Proposal"))return "Quoted";
  if(statuses.includes("Inspection Scheduled"))return "Inspected";
  if(statuses.includes("Contacted")||statuses.includes("Meeting Planned")||statuses.includes("Follow-Up"))return "Contacted";
  if(statuses.every(item=>item==="New"))return "New";
  const priority=["Installation Scheduled","Won","Follow-Up Done","Lost","Inactive"];
  for(const label of priority){
    if(statuses.includes(label))return label;
  }
  return "New";
}

function partitionByLifecycle(customers:any[]):any{
  const prospects:any[]=[];
  const customersList:any[]=[];
  const list=Array.isArray(customers)?customers:[];
  for(const customer of list){
    if(isCustomerRecord(customer)){customersList.push(customer)}
    else{prospects.push(customer)}
  }
  return {prospects:prospects,customers:customersList};
}

function sortProspectRows(rows:any[],mode:string):any[]{
  function byUpdatedDesc(a:any,b:any):number{
    return String(b.updatedAt||"").localeCompare(String(a.updatedAt||""));
  }
  function stageRank(row:any):number{
    const stage=prospectStage(row);
    if(stage==="New")return 0;
    if(stage==="Contacted")return 1;
    if(stage==="Inspected")return 2;
    if(stage==="Quoted")return 3;
    return 4;
  }
  const list=Array.isArray(rows)?rows.slice():[];
  if(mode==="az"){
    list.sort((a,b)=>{
      const result=String(a.displayName||"").localeCompare(String(b.displayName||""));
      if(result!==0)return result;
      return byUpdatedDesc(a,b);
    });
    return list;
  }
  if(mode==="followup"){
    list.sort((a,b)=>{
      const diff=stageRank(a)-stageRank(b);
      if(diff!==0)return diff;
      return byUpdatedDesc(a,b);
    });
    return list;
  }
  list.sort(byUpdatedDesc);
  return list;
}

function customerSearchText(customer:any):string{
  return [customer.displayName,customer.secondaryOwnerName,customer.companyName,customer.primaryPhone,customer.primaryEmail,customer.mailingAddress,...customer.phones.map((x:any)=>x.phone),...customer.emails.map((x:any)=>x.email),...customer.properties.map((x:any)=>x.propertyAddress)].join(" ");
}
const scoutingPeriods=["All","Today","Yesterday","This week","This Month","Day"];
function localDate(value:string){const date=new Date(value);return Number.isFinite(date.valueOf())?date:null}
function dayStart(date:Date){return new Date(date.getFullYear(),date.getMonth(),date.getDate())}
function scoutedDateOf(property:any){return localDate(property.scoutedAt||property.createdAt)}
function scoutingMatch(property:any,period:string,dayDate:string){if(period==="All")return true;if(period==="Day"&&!dayDate)return true;const scouted=scoutedDateOf(property);if(!scouted)return false;const today=dayStart(new Date()),value=dayStart(scouted);if(period==="Today")return value.valueOf()===today.valueOf();if(period==="Yesterday"){const yesterday=new Date(today);yesterday.setDate(today.getDate()-1);return value.valueOf()===yesterday.valueOf()}const monday=new Date(today);monday.setDate(today.getDate()-((today.getDay()+6)%7));if(period==="This week"){const nextMonday=new Date(monday);nextMonday.setDate(monday.getDate()+7);return value>=monday&&value<nextMonday}if(period==="This Month")return value.getFullYear()===today.getFullYear()&&value.getMonth()===today.getMonth();if(period==="Day"){if(!dayDate)return true;const picked=new Date(`${dayDate}T00:00:00`);return Number.isFinite(picked.valueOf())&&value.valueOf()===dayStart(picked).valueOf()}return true}
function scoutDayLabel(dayDate:string){return dayDate?new Date(`${dayDate}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric"}):"Day"}
function estimateLabel(property:any){if(property.estimateEmailSentAt||property.estimateTextSentAt||property.estimateDoorDropStatus==="DELIVERED")return"Estimate sent";if(property.estimateStatus==="DRAFT")return"Estimate processing";if(["READY","FINALIZED","APPROVED"].includes(property.estimateStatus))return"Estimate ready";if(property.estimateStatus)return String(property.estimateStatus).replaceAll("_"," ");return property.customerId?"Estimate not started":"Missing homeowner/email"}

function PropertyPhoto({property,compact=false}:{property:any;compact?:boolean}){
 const[mode,setMode]=useState<"street"|"aerial"|"fallback">("street"),[open,setOpen]=useState(false),[zoom,setZoom]=useState(100);
 useEffect(()=>setMode("street"),[property.id]);
 useEffect(()=>{if(!open)return;const close=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[open]);
 const params=new URLSearchParams({address:property.propertyAddress||""});
 if(Number.isFinite(Number(property.latitude)))params.set("lat",String(property.latitude));
 if(Number.isFinite(Number(property.longitude)))params.set("lng",String(property.longitude));
 const src=mode==="street"?`/api/street-view?${params}`:`/api/property-image?${params}`;
 if(mode==="fallback")return <div className={`property-photo-fallback ${compact?"compact":""}`}><b>RM</b><span>Property image unavailable</span></div>;
 return <><button type="button" className={`property-profile-photo ${compact?"compact":""}`} onClick={event=>{event.stopPropagation();setZoom(100);setOpen(true)}} aria-label={`Open close-up ${mode==="street"?"Street View":"aerial"} image for ${property.propertyAddress}`}><img src={src} alt={`${mode==="street"?"Street View":"Aerial"} reference for ${property.propertyAddress}`} onError={()=>setMode(mode==="street"?"aerial":"fallback")}/><span>{mode==="street"?"Street View":"Aerial"} · Open</span></button>{open&&<div className="property-inspector" role="dialog" aria-modal="true" aria-label={`Property image inspection for ${property.propertyAddress}`} onClick={event=>event.stopPropagation()}><button className="inspection-backdrop" onClick={()=>setOpen(false)} aria-label="Close property inspection"/><div className="inspection-panel"><header><div><b>{property.propertyAddress}</b><span>{mode==="street"?"Street View property reference":"Aerial satellite property reference"}</span></div><button onClick={()=>setOpen(false)} aria-label="Close">×</button></header><div className="inspection-toolbar"><button className={mode==="street"?"active":""} onClick={()=>setMode("street")}>Street View</button><button className={mode==="aerial"?"active":""} onClick={()=>setMode("aerial")}>Aerial</button><i/><button onClick={()=>setZoom(value=>Math.max(75,value-25))}>−</button><b>{zoom}%</b><button onClick={()=>setZoom(value=>Math.min(300,value+25))}>+</button><button onClick={()=>setZoom(100)}>Reset</button></div><div className="inspection-canvas"><img src={mode==="street"?`/api/street-view?${params}`:`/api/property-image?${params}`} style={{width:`${zoom}%`}} alt={`Close-up ${mode} inspection of ${property.propertyAddress}`} onError={()=>setMode(mode==="street"?"aerial":"fallback")}/></div><footer>Use + and − to inspect more closely. Scroll the image when zoomed.</footer></div></div>}</>
}

function CustomerStormReports({properties}:{properties:any[]}){
 const eligible=properties.filter(item=>Number.isFinite(Number(item.latitude))&&Number.isFinite(Number(item.longitude)));
 const[selectedId,setSelectedId]=useState(eligible[0]?.id||"");
 useEffect(()=>{if(!eligible.some(item=>item.id===selectedId))setSelectedId(eligible[0]?.id||"")},[eligible,selectedId]);
 const selected=eligible.find(item=>item.id===selectedId);
 if(!selected)return <details className="customer-storm-reports customer-weather-dropdown"><summary><span><b>Weather Report</b><small>Wind, hail, and tornado history</small></span><i aria-hidden="true">⌄</i></summary><div className="customer-weather-content"><p className="customer-weather-empty">Weather history will appear after this property has a saved map location.</p></div></details>;
 return <details className="customer-storm-reports customer-weather-dropdown"><summary><span><b>Weather Report</b><small>Wind, hail, and tornado history near the customer</small></span><i aria-hidden="true">⌄</i></summary><div className="customer-weather-content"><div className="customer-storm-picker"><div><h3>Property Storm Reports</h3><p>Recent public wind, hail, and tornado reports based on the saved property address.</p></div>{eligible.length>1&&<label>Property<select value={selectedId} onChange={event=>setSelectedId(event.target.value)}>{eligible.map(item=><option key={item.id} value={item.id}>{item.propertyAddress}</option>)}</select></label>}</div><StormHistory address={selected.propertyAddress} location={{latitude:Number(selected.latitude),longitude:Number(selected.longitude)}}/></div></details>
}

const shown=(value:any,suffix="")=>value===undefined||value===null||value===""?"Unavailable":`${typeof value==="number"?Number(value.toFixed(2)).toLocaleString():typeof value==="object"?JSON.stringify(value):value}${suffix}`;
function RoofMeasurementDetails({property,variant="front"}:{property:any;variant?:"front"|"legacy"}){
 const details=useMemo(()=>{
  try{
   const raw=property?.measurementDetailsJson;
   return raw?JSON.parse(raw):null;
  }catch{return null}
 },[property?.measurementDetailsJson]);
 if(variant==="legacy"){
  if(!details)return <section><div className="editor-section-title"><div><h3>Complete Google Roof Details</h3><p>Building Insights details are loading or unavailable for this saved property.</p></div></div></section>;
  const whole=details.wholeRoof||{},building=details.building||{},imagery=details.imagery||{},layers=details.dataLayers||{},roofmax=details.roofmax||{};
  return <section className="google-measurement-details"><div className="editor-section-title"><div><h3>Complete Google Roof Details</h3><p>Fields below are saved directly from Google Building Insights. Missing fields are shown as Unavailable.</p></div><b>{details.segments?.length||0} segments</b></div>
   <div className="roof-detail-grid"><label>Whole roof area (m²)<output>{shown(whole.areaMeters2)}</output></label><label>Whole roof area (sq ft)<output>{shown(whole.areaSqFt)}</output></label><label>Measured roofing squares<output>{shown(whole.roofingSquares," SQ")}</output></label><label>Whole roof ground area (m²)<output>{shown(whole.groundAreaMeters2)}</output></label><label>Building area (m²)<output>{shown(building.areaMeters2)}</output></label><label>Building ground area (m²)<output>{shown(building.groundAreaMeters2)}</output></label><label>Building center<output>{shown(building.center)}</output></label><label>Building bounding box<output>{shown(building.boundingBox)}</output></label><label>Imagery quality<output>{shown(imagery.quality)}</output></label><label>Imagery date<output>{shown(imagery.date)}</output></label><label>Imagery processed date<output>{shown(imagery.processedDate)}</output></label><label>Waste<output>{shown(roofmax.wastePercent,"%")}</output></label><label>Measured roof SQ<output>{shown(roofmax.measuredRoofSquares," SQ")}</output></label><label>Total SQ after waste<output>{shown(roofmax.materialSquares," SQ")}</output></label></div>
   <div className="editor-section-title"><div><h3>Google Data Layers Availability</h3><p>Availability is shown only when returned by Google for this property.</p></div></div><div className="roof-detail-grid">{[["RGB",layers.rgb],["Building mask",layers.mask],["DSM",layers.dsm],["Annual flux",layers.annualFlux],["Monthly flux",layers.monthlyFlux],["Hourly shade",layers.hourlyShade]].map(([label,value])=><label key={label as string}>{label}<output>{shown(value)}</output></label>)}</div>
  </section>
 }
 if(!details){const fb:[string,string][]=[];if(property?.measurementSource)fb.push(["Source",String(property.measurementSource)]);if(property?.measuredRoofSqFt!=null)fb.push(["Whole Roof",`${fmtDetailNum(property.measuredRoofSqFt)} sq ft`]);if(property?.roofAreaMeters2!=null)fb.push(["Whole Roof (m²)",fmtDetailNum(property.roofAreaMeters2,2)]);if(property?.roofingSquares!=null)fb.push(["Measured",`${fmtDetailNum(property.roofingSquares,2)} SQ`]);if(property?.wastePercentage!=null)fb.push(["Waste",`${property.wastePercentage}%`]);if(property?.materialSquares!=null)fb.push(["Total SQ after waste",`${fmtDetailNum(property.materialSquares,2)} SQ`]);if(property?.imageryQuality)fb.push(["Imagery quality",String(property.imageryQuality)]);const ad=fmtDetailDate(property?.dateAnalyzed??property?.measurementAnalyzedAt);if(ad)fb.push(["Analyzed",ad]);const idt=fmtDetailDate(property?.imageryDate);if(idt)fb.push(["Imagery date",idt]);const ipd=fmtDetailDate(property?.imageryProcessedDate);if(ipd)fb.push(["Imagery processed",ipd]);if(!fb.length)return <section><div className="editor-section-title"><div><h3>Complete Google Roof Details</h3><p>Building Insights details are loading or unavailable for this saved property.</p></div></div></section>;return <div>{fb.map(([k,v])=><div className="fp-tech-row" key={k}><span>{k}</span><b>{v}</b></div>)}</div>}
 const wr:any=details.wholeRoof||{};
 const bld:any=details.building||{};
 const img:any=details.imagery||{};
 const rmx:any=details.roofmax||{};
 const parts:string[]=[];
 if(wr.areaSqFt!=null)parts.push(`${fmtDetailNum(wr.areaSqFt)} sq ft`);else if(property?.measuredRoofSqFt!=null)parts.push(`${fmtDetailNum(property.measuredRoofSqFt)} sq ft`);
 if(wr.areaMeters2!=null)parts.push(`${fmtDetailNum(wr.areaMeters2)} m²`);else if(property?.roofAreaMeters2!=null)parts.push(`${fmtDetailNum(property.roofAreaMeters2,2)} m²`);
 const wholeRoofParts=parts.join(" · ");
 const groundAreaV=wr.groundAreaSqFt??(wr.groundAreaMeters2!=null?wr.groundAreaMeters2*10.7639:null);
 const groundArea=groundAreaV!=null?`${fmtDetailNum(groundAreaV)} sq ft`:"";
 const buildingGroundV=bld.groundAreaMeters2!=null?bld.groundAreaMeters2*10.7639:bld.groundAreaSqFt;
 const buildingGround=buildingGroundV!=null?`${fmtDetailNum(buildingGroundV)} sq ft`:"";
 const rows:[string,string][]=[
  ["Whole Roof",wholeRoofParts],
  ["Ground Area",groundArea],
  ["Building Ground",buildingGround],
  ["Segments",details.segments?.length?String(details.segments.length):""],
  ["Imagery Quality",img.quality||property?.imageryQuality||""],
  ["Imagery Date",fmtDetailDate(img.date??property?.imageryDate)],
  ["Processed",fmtDetailDate(img.processedDate??property?.imageryProcessedDate)],
  ["Source",property?.measurementSource||""],
  ["Analyzed",fmtDetailDate(property?.dateAnalyzed??property?.measurementAnalyzedAt)],
  ["Waste",(rmx.wastePercent??property?.wastePercentage)!=null?`${rmx.wastePercent??property?.wastePercentage}%`:""],
  ["Measured",(rmx.measuredRoofSquares??property?.roofingSquares)!=null?`${fmtDetailNum(rmx.measuredRoofSquares??property?.roofingSquares,2)} SQ`:""],
  ["Total After Waste",property?.materialSquares?`${fmtDetailNum(property.materialSquares,2)} SQ`:""],
 ];
 const center=bld.center;
 const lat=center?.latitude??center?.lat;
 const lng=center?.longitude??center?.lng;
 const hasLatLng=Number.isFinite(lat)&&Number.isFinite(lng);
 const copy=async()=>{
  try{await navigator.clipboard?.writeText(`${lat}, ${lng}`)}catch{}
 };
 const layerEntries=Object.entries(details.dataLayers||{}).filter(([,v])=>v!==null&&v!==undefined&&v!=="");
 return <div className="roof-measurement-details">
  {rows.filter(([,value])=>value!=="").map(([label,value])=><div className="fp-tech-row" key={label}><span>{label}</span><b>{value}</b></div>)}
  {hasLatLng?<div className="fp-tech-row"><span>Lat, Lng</span><b>{lat.toFixed(6)}, {lng.toFixed(6)}</b><button type="button" className="fp-copy-btn" onClick={copy}>Copy</button></div>:null}
  {layerEntries.length?<div className="fp-tech-row"><span>Data Layers</span><b>{layerEntries.length} available</b></div>:null}
  {layerEntries.map(([key])=><div className="fp-tech-row" key={key}><span>{key}</span><b>{"Available"}</b></div>)}
 </div>
}

async function readResponse(response:Response){const text=await response.text();if(!text)throw new Error("RoofMax did not receive a response. Please try again.");try{return JSON.parse(text)}catch{throw new Error("RoofMax received an invalid response. Please try again.")}}
function PropertyEditor({property:onFileProperty,onClose,onLinked,onSaved}:{property:any;onClose:()=>void;onLinked:(customerId:string)=>Promise<void>;onSaved:(property:any)=>Promise<void>}){
 const[detail,setDetail]=useState<any>(null),[draft,setDraft]=useState<any>(onFileProperty),[notes,setNotes]=useState(onFileProperty.notes||""),[busy,setBusy]=useState(false),[message,setMessage]=useState("Loading property details…"),[manualOpen,setManualOpen]=useState(false);
 const measurementRequested=useRef(false);
 const shapeLoadedRef=useRef(onFileProperty.roofShape??null);
 useEffect(()=>{let active=true;fetch(`/api/properties?id=${encodeURIComponent(onFileProperty.id)}`,{cache:"no-store"}).then(readResponse).then(data=>{if(!active)return;setDetail(data);setDraft(data.property);shapeLoadedRef.current=data.property.roofShape??null;setNotes(data.property.notes||"");setMessage(data.customer?"Customer linked.":"No customer is linked yet. Use Find Homeowner when you are ready.")}).catch(error=>active&&setMessage(error instanceof Error?error.message:"Property details could not be loaded.")).finally(()=>active&&setBusy(false));return()=>{active=false}},[onFileProperty.id]);
 useEffect(()=>{const close=(event:KeyboardEvent)=>{if(event.key==="Escape"&&!document.querySelector(".property-inspector"))onClose()};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[onClose]);
 useEffect(()=>{if(!detail?.property||detail.property.measurementDetailsJson||measurementRequested.current)return;measurementRequested.current=true;setMessage("Loading complete Google Building Insights…");fetch("/api/analyze",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({propertyId:detail.property.id})}).then(readResponse).then(async()=>{const response=await fetch(`/api/properties?id=${encodeURIComponent(detail.property.id)}`,{cache:"no-store"}),fresh=await readResponse(response);setDetail(fresh);setDraft((current:any)=>({...fresh.property,roofType:current&&current.roofType&&current.roofType!=="Unknown"?current.roofType:fresh.property.roofType,roofShape:current&&current.roofShape&&current.roofShape!=="Unknown"?current.roofShape:fresh.property.roofShape}));shapeLoadedRef.current=fresh.property.roofShape??null;;await onSaved(fresh.property);setMessage("Complete Google roof details saved.")}).catch(error=>setMessage(error instanceof Error?error.message:"Google roof details are unavailable."))},[detail,onSaved]);
 async function update(fields:Record<string,unknown>){setBusy(true);setMessage("");try{const response=await fetch("/api/properties",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:draft.id,...fields})}),data=await readResponse(response);if(!response.ok)throw new Error(data.error||"Property changes could not be saved.");setDetail(data);setDraft(data.property);shapeLoadedRef.current=data.property.roofShape??null;setNotes(data.property.notes||"");await onSaved(data.property);setMessage("Property details saved.")}catch(error){setMessage(error instanceof Error?error.message:"Property changes could not be saved.")}finally{setBusy(false)}}
 async function findOwner(){setBusy(true);setManualOpen(false);setMessage("Searching Tracerfy for this homeowner…");try{const response=await fetch("/api/tracerfy",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({propertyId:draft.id})}),data=await readResponse(response);if(!response.ok)throw new Error(data.error||"Homeowner lookup failed.");if(!data.customer?.id)throw new Error("No owner information was returned.");setMessage("Homeowner found. Opening the customer record…");await onLinked(data.customer.id)}catch(error){setManualOpen(true);setMessage(`${error instanceof Error?error.message:"Homeowner lookup failed."} Add the owner manually below.`)}finally{setBusy(false)}}
 async function saveManualOwner(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setMessage("Saving and linking the owner…");try{const form=new FormData(event.currentTarget),response=await fetch("/api/crm",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({propertyId:draft.id,firstName:form.get("firstName"),lastName:form.get("lastName"),phone:form.get("phone"),primaryEmail:form.get("primaryEmail"),secondaryEmail:form.get("secondaryEmail"),mailingAddress:form.get("mailingAddress"),notes:form.get("notes")})}),data=await readResponse(response);if(!response.ok)throw new Error(data.error||"Manual owner could not be saved.");setMessage("Owner saved and linked. Opening the customer record…");setManualOpen(false);await onLinked(data.customer.id)}catch(error){setMessage(error instanceof Error?error.message:"Manual owner could not be saved.")}finally{setBusy(false)}}
 const p=draft;
 return <div className="customer-modal property-record-modal" role="dialog" aria-modal="true" aria-labelledby="property-editor-title"><button className="modal-backdrop" aria-label="Close property details" onClick={onClose}/><div className="customer-editor property-record-editor"><header><div><span>ROOFMAX PROPERTY RECORD</span><h2 id="property-editor-title">{p.propertyAddress}</h2><p>Review this property, pull the homeowner, and continue into the customer and estimate record.</p></div><button className="modal-close" onClick={onClose} aria-label="Close">×</button></header><div className="editor-scroll">
  <section className="property-record-summary"><PropertyPhoto property={p}/><div className="property-record-facts"><div><small>TOTAL ROOF AREA</small><b>{Number(p.measuredRoofSqFt||0).toLocaleString()} sq ft</b></div><div><small>MEASURED ROOF SQUARES</small><b>{Number(p.roofingSquares||0).toFixed(2)} SQ</b></div><div><small>ROOF MATERIAL</small><MaterialSelect value={p.roofType} onChange={(value:string)=>setDraft((current:any)=>({...current,roofType:value}))}/></div>
<div><small>ROOF SHAPE</small><ShapeSelect value={p.roofShape} onChange={(value:string)=>setDraft((current:any)=>({...current,roofShape:value}))}/></div><div><small>PITCH</small><b>{p.pitchRatio||"Unavailable"}</b></div><div><small>WASTE</small><b>{Number(p.wastePercentage??18)}%</b></div><div><small>TOTAL SQ AFTER WASTE</small><b>{Number(p.materialSquares||Number(p.roofingSquares||0)*(1+Number(p.wastePercentage??18)/100)).toFixed(2)} SQ</b></div><div><small>GOOGLE IMAGERY QUALITY</small><b>{p.imageryQuality||"Unknown"}</b></div><div><small>ROOFMAX CONFIDENCE</small><b>{p.measurementConfidencePercent?`${p.measurementConfidencePercent}% — ${p.measurementConfidenceLabel}`:"Pending verification"}</b></div><div><small>CUSTOMER</small><b>{detail?.customer?.displayName||"Not linked"}</b></div></div></section>
  <RoofFootprintPreview propertyId={p.id}/>
  <RoofMeasurementDetails property={p} variant="legacy"/>
  <CustomerStormReports properties={[p]}/>
  <section className="property-owner-action"><div><h3>{detail?.customer?.displayName||"Homeowner not pulled"}</h3><p>{detail?.customer?"This property is linked to a customer record.":"Find the homeowner to create and open the customer record. Roof analysis never triggers this lookup automatically."}</p></div><button className="property-directions" onClick={()=>window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.propertyAddress)}`,"_blank","noopener,noreferrer")}>Directions ↗</button>{detail?.customer?<button className="open-customer" onClick={()=>onLinked(detail.customer.id)}>Open Customer →</button>:<button className="find-homeowner" onClick={findOwner} disabled={busy}>{busy?"Searching…":"Find Homeowner"}</button>}</section>
  {!detail?.customer&&manualOpen&&<section><div className="editor-section-title"><div><h3>Add Owner Manually</h3><p>This information is saved as a manual customer record and linked permanently to this property.</p></div></div><form className="customer-edit-grid" onSubmit={saveManualOwner}><label>First Name *<input name="firstName" required/></label><label>Last Name *<input name="lastName" required/></label><label>Phone<input name="phone" type="tel" inputMode="tel" onInput={e=>{const t=e.currentTarget;const f=formatPhoneInput(t.value);if(t.value!==f)t.value=f;}}/></label><label>Primary Email<input name="primaryEmail" type="email"/></label><label>Secondary Email<input name="secondaryEmail" type="email"/></label><label>Mailing Address<input name="mailingAddress"/></label><label className="customer-notes">Notes<textarea name="notes"/></label><button className="save-customer" disabled={busy}>{busy?"Saving…":"Save Owner & Link Property"}</button></form></section>}
  <section><div className="editor-section-title"><div><h3>Property details</h3><p>Choose Inactive to remove this property from “What needs attention today.” Changes here do not alter the saved roof measurement.</p></div></div><div className="property-record-selects"><label>Property classification<select value={p.ownershipClassification||"Unknown"} onChange={e=>setDraft((current:any)=>({...current,ownershipClassification:e.target.value}))}>{ownershipOptions.map(value=><option key={value}>{value}</option>)}</select></label><label>Roofing opportunity<select value={p.roofingOpportunity||"Unknown"} onChange={e=>setDraft((current:any)=>({...current,roofingOpportunity:e.target.value}))}>{recordOpportunityOptions.map(value=><option key={value}>{value}</option>)}</select></label><label>Sales type<select value={p.financingSalesType||"Unknown"} onChange={e=>setDraft((current:any)=>({...current,financingSalesType:e.target.value}))}>{salesOptions.map(value=><option key={value}>{value}</option>)}</select></label><label>Lead status<select value={p.leadStatus||"New"} onChange={e=>setDraft((current:any)=>({...current,leadStatus:e.target.value}))}>{leadOptions.map(value=><option key={value}>{value==="Inactive"?"Inactive — Remove from Today":value}</option>)}</select></label></div><label className="customer-notes">Internal property notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Follow-up details and property notes"/></label></section>
  {detail?.history?.length>0&&<section><div className="editor-section-title"><div><h3>History</h3><p>Recent property activity.</p></div></div><div className="property-record-history">{detail.history.map((item:any)=><div key={item.id}><b>{item.description}</b><span>{new Date(item.createdAt).toLocaleString()}</span></div>)}</div></section>}
 </div><footer><span className={message.includes("saved")?"saved":""}>{message}</span><button className="cancel-edit" onClick={onClose}>Close</button><button className="save-customer" onClick={()=>update({ownershipClassification:p.ownershipClassification,roofingOpportunity:p.roofingOpportunity,financingSalesType:p.financingSalesType,leadStatus:p.leadStatus,roofType:p.roofType||"Unknown",...((p.roofShape||"Unknown")!==(shapeLoadedRef.current||"Unknown")?{roofShape:p.roofShape||"Unknown"}:{}),notes})} disabled={busy}>{busy?"Working…":"Save property details"}</button></footer></div></div>
}

function FrontExpander({name, chip, children}:{name:string; chip?:string; children:any}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`fp-exp${open?" open":""}`}>
      <button type="button" className="fp-exp-head" aria-expanded={open} onClick={()=>setOpen(o=>!o)}>
        <span className="fp-exp-name">{name}</span>
        {chip ? <span className="fp-exp-chip">{chip}</span> : null}
        <span className="fp-exp-chev">⌄</span>
      </button>
      {open ? <div className="fp-exp-body">{children}</div> : null}
    </div>
  );
}

function SegmentsList({property}:{property:any}) {
  const segments = useMemo(() => {
    try {
      const parsed = JSON.parse(property?.measurementDetailsJson || "{}");
      return Array.isArray(parsed.segments) ? parsed.segments : [];
    } catch {
      return [];
    }
  }, [property?.measurementDetailsJson]);

  if (!segments.length) {
    return <p className="field-note">No segment data saved for this property.</p>;
  }

  return (
    <div>
      {segments.map((seg:any, i:number) => {
        const rise = Number(String(seg.pitchRatio || "").split("/")[0]) || 0;
        const steep = rise >= 7;
        const compass = azimuthToCompass(seg.azimuthDegrees);
        const areaSqFt = Number(seg.areaSqFt) || 0;
        const ground = seg.groundAreaMeters2 != null ? seg.groundAreaMeters2 * 10.7639 : null;
        const height = seg.planeHeightAtCenterMeters != null ? seg.planeHeightAtCenterMeters * 3.28084 : null;

        const parts: string[] = [];
        if (areaSqFt > 0) parts.push(`${fmtDetailNum(areaSqFt)} sq ft (${fmtDetailNum(areaSqFt/100, 2)} SQ)`);
        if (ground) parts.push(`${fmtDetailNum(ground)} sq ft ground`);
        if (height) parts.push(`${fmtDetailNum(height)} ft height`);

        return (
          <div className="fp-seg" key={i}>
            <div className="fp-seg-line1">
              <span>{`Segment #${i+1}${compass?` · ${compass}`:""}${seg.azimuthDegrees!=null?` · ${Math.round(seg.azimuthDegrees)}°`:""}`}</span>
              {steep && <span className="fp-steep">Steep</span>}
              <span className="fp-seg-pitch">{seg.pitchRatio || (seg.pitchDegrees!=null ? `${fmtDetailNum(seg.pitchDegrees, 0)}°` : "—")}</span>
            </div>
            <div className="fp-seg-line2">{parts.length ? parts.join(" · ") : "—"}</div>
          </div>
        );
      })}
    </div>
  );
}

function IdentityHead({draft, primaryProperty}:{draft:any; primaryProperty:any}) {
  const phones = Array.isArray(draft.phones) ? draft.phones : [];
  const phoneObj = phones.find((p:any)=>p.isPrimary) || phones[0];
  const phone = phoneObj?.phone || draft.primaryPhone || "";

  const emails = Array.isArray(draft.emails) ? draft.emails : [];
  const emailObj = emails.find((e:any)=>e.isPrimary) || emails[0];
  const email = emailObj?.email || draft.primaryEmail || "";

  const address = primaryProperty?.propertyAddress || [draft.mailingAddress, draft.mailingCity, draft.mailingState, draft.mailingZip].filter(Boolean).join(", ") || "";

  const gmailUrl = email ? `https://mail.google.com/mail/?authuser=info@roofmaxusa.com&view=cm&fs=1&to=${encodeURIComponent(email)}` : "";
  const dirUrl = address ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` : "";

  return (
    <div className="fp-head">
      {address && <div className="fp-head-address"><span>📍</span><span>{address}</span></div>}
      {phone && <a className="fp-head-phone" href={`tel:${phoneHref(phone)}`}>{formatPhone(phone)}</a>}
      <div className="fp-actions">
        <a className={`fp-action call${phone ? "" : " disabled"}`} href={phone ? `tel:${phoneHref(phone)}` : undefined}>
          <span className="fp-action-ic">☎</span><span>Call</span>
        </a>
        <a className={`fp-action text${phone ? "" : " disabled"}`} href={phone ? `sms:${phoneHref(phone)}` : undefined}>
          <span className="fp-action-ic">💬</span><span>Text</span>
        </a>
        <a className={`fp-action email${email ? "" : " disabled"}`} href={email ? gmailUrl : undefined} target="_blank" rel="noreferrer">
          <span className="fp-action-ic">✉</span><span>Email</span>
        </a>
        <a className={`fp-action dir${address ? "" : " disabled"}`} href={address ? dirUrl : undefined} target="_blank" rel="noreferrer">
          <span className="fp-action-ic">➤</span><span>Directions</span>
        </a>
      </div>
      {email && <a className="fp-head-email" href={gmailUrl} target="_blank" rel="noreferrer">{email}</a>}
      {!phone && !email && <div className="fp-nocontact">No contact info on file</div>}
    </div>
  );
}

function NextStepStrip({draft, primaryProperty, onJumpTab, onFollowUpDone}:{draft:any; primaryProperty:any; onJumpTab:(tab:string)=>void; onFollowUpDone:()=>void}) {
  const status = primaryProperty?.leadStatus || prospectStage(draft);
  const damage = (Array.isArray(draft.damageTypes) ? draft.damageTypes : []).join(", ");
  const claim = draft.insuranceClaimNumber || "";

  return (
    <div className="fp-next">
      <span className="fp-next-label">Next</span>
      <span className="fp-pill status">{status}</span>
      <button type="button" className="fp-pill damage" onClick={()=>onJumpTab("damage")}>{damage ? `⚠ ${damage}` : "Damage"}</button>
      <button type="button" className="fp-pill insurance" onClick={()=>onJumpTab("insurance")}>{claim ? `Insurance · ${claim}` : "Insurance"}</button>
      {primaryProperty?.leadStatus === "Follow-Up" && <button type="button" className="fp-followup" onClick={onFollowUpDone}>Follow-Up Done ✓</button>}
    </div>
  );
}

function RecordNotesBlock({notes, legacy, onChange}:{notes:any[]; legacy:string; onChange:(notes:any[])=>void}) {
  const [input, setInput] = useState("");
  const [todoFlag, setTodoFlag] = useState(false);
  const [editingId, setEditingId] = useState<string|null>(null);
  const [editText, setEditText] = useState(""); const [pinOpen, setPinOpen] = useState(false);

  const list = (Array.isArray(notes) ? [...notes] : []).sort((a:any,b:any)=>(Date.parse(b?.createdAt||"")||0)-(Date.parse(a?.createdAt||"")||0));
  const openTodos = list.filter(n=>n.todo && !n.done).length;
  const latest = list[0] || null;

  const addNote = () => {
    const text = input.trim();
    if (!text) return;
    onChange([{id: crypto.randomUUID(), text, createdAt: new Date().toISOString(), todo: todoFlag, done: false}, ...list]);
    setInput("");
    setTodoFlag(false);
  };

  const update = (id:string, patch:any) => {
    onChange(list.map(n=>n.id===id ? {...n, ...patch} : n));
  };

  const remove = (id:string) => {
    onChange(list.filter(n=>n.id!==id));
  };

  return (
    <div className="fp-notes">
      <div className="fp-notes-head">
        <span>Notes</span>
        {openTodos > 0 && <span className="fp-notes-badge">{`${openTodos} To-Do Open`}</span>}
      </div>
      {(latest || legacy) && (
        <div className="fp-pinned">
          <div className="fp-pinned-label">Latest Note</div>
          <div className={`fp-pinned-text${pinOpen ? " expanded" : ""}`} onClick={() => setPinOpen(!pinOpen)}>{latest ? latest.text : legacy}</div>
        </div>
      )}
      <div className="fp-note-add">
        <input
          className="fp-note-input"
          value={input}
          maxLength={2000}
          placeholder="Add a note…"
          onChange={e=>setInput(e.target.value)}
          onKeyDown={e=>{ if (e.key === "Enter") addNote(); }}
        />
        <button type="button" className={`fp-todo-chip${todoFlag?" on":""}`} onClick={()=>setTodoFlag(f=>!f)}>To-Do</button>
        <button type="button" className="fp-note-addbtn" onClick={addNote}>Add Note</button>
      </div>
      <div className="fp-note-list">
        {list.map((n:any) => (
          <div className={`fp-note-item${n.done?" done":""}`} key={n.id}>
            <div className="fp-note-meta">
              <span>{new Date(n.createdAt).toLocaleString()}</span>
              {n.todo && <span className="fp-note-todo-flag">To-Do</span>}
            </div>
            {editingId === n.id ? (
              <>
                <textarea
                  className="fp-note-edit"
                  value={editText}
                  maxLength={2000}
                  onChange={e=>setEditText(e.target.value)}
                />
                <div className="fp-note-actions">
                  <button type="button" onClick={()=>{ const t = editText.trim(); if (t) { update(n.id, {text:t}); } setEditingId(null); }}>Save</button>
                  <button type="button" onClick={()=>setEditingId(null)}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <div className="fp-note-text">{n.text}</div>
                <div className="fp-note-actions">
                  {n.todo && (
                    <label>
                      <input
                        type="checkbox"
                        className="fp-note-check"
                        checked={!!n.done}
                        onChange={e=>update(n.id, {done: e.target.checked})}
                      />{" "}Done
                    </label>
                  )}
                  <button type="button" onClick={()=>{ setEditingId(n.id); setEditText(n.text); }}>Edit</button>
                  <button type="button" onClick={()=>remove(n.id)}>Delete</button>
                </div>
              </>
            )}
          </div>
        ))}
        {legacy && (
          <div className="fp-note-item fp-legacy">
            <div className="fp-note-meta"><span>Earlier Note</span></div>
            <div className="fp-note-text">{legacy}</div>
          </div>
        )}
      </div>
      <div className="fp-notes-caption">Notes are saved with the record — tap Save.</div>
    </div>
  );
}
function YesNoToggle({value,onChange}:{value:any;onChange:(value:number)=>void}){const yes=value===1||value===true;return <span className="yesno-btns"><button type="button" className={yes?"on":""} onClick={()=>onChange(1)}>YES</button><button type="button" className={!yes?"on":""} onClick={()=>onChange(0)}>NO</button></span>}

const DMG_PERILS=["Hail","Wind","Tree / Impact","Water Intrusion"];
const DMG_DIRECTIONS=["N","NE","E","SE","S","SW","W","NW"];
const DMG_ELEVATIONS=["Front","Right","Rear","Left"];
const DMG_SEVERITIES=["Light","Moderate","Severe"];
const DMG_SCOPES=["Ground Only (Canvass)","Full Ladder Inspection","Adjuster Meeting"];
const DMG_STATUSES=["Undamaged","Damaged","N/A"];
const DMG_HAIL_SIZES=["<1\"","1\"","1.25\"","1.5\"","1.75\"","2\"+"];
const DMG_BRITTLE=["Pass","Fail — Mat Tearing","Fail — Granule Loss","Not Tested"];
const DMG_PRE_EXISTING=["Blistering","Mechanical / Footfall","Age / Thermal Cracking","Improper Install"];
const DMG_INTERIOR_LEAKS=["None","Ceiling Stain","Active Drip","Attic Decking"];
const DMG_CONDITIONS=["Good","Fair","Poor / End of Life"];
const DMG_ACTIONS=["Full Replacement (Claim)","Retail Re-Roof","Repair","Monitor / No Claim"];
const DMG_COLLATERAL=[{key:"siding",label:"SIDING",types:["Cracks / Holes","Dents","Spatter","Chips"]},{key:"window-screens",label:"WINDOW SCREENS & WRAPS",types:["Torn Mesh","Bent Beads","Spatter"]},{key:"garage-door",label:"GARAGE DOOR",types:["Dents","Spatter"]},{key:"fence",label:"FENCE / DECK / PATIO",types:["Spatter","Blown Down","Oxidation Stripped"]},{key:"outdoor-fixtures",label:"OUTDOOR FIXTURES / MAILBOX",types:["Dents","Cracked","Missing"]}];
const DMG_SOFT_METALS=[{key:"gutters",label:"GUTTERS",types:["Dents","Spatter","Crushed"]},{key:"downspouts",label:"DOWNSPOUTS",types:["Dents","Spatter","Crushed"]},{key:"ac-condenser",label:"A/C CONDENSER",types:["Fins Flattened","Dents"]},{key:"vents",label:"ROOF VENTS (BOX / RIDGE)",types:["Dents","Spatter"]},{key:"drip-edge",label:"DRIP EDGE",types:["Dents","Bent"]},{key:"flashing-metals",label:"FLASHING METALS (BOOTS / FLUE / VALLEYS)",types:["Dents","Spatter"]},{key:"fascia-wrap",label:"FASCIA / ALUMINUM WRAP",types:["Dents","Spatter"]}];

function emptyDamageReportClient():any {
  return {
    v:1,
    storm:{perils:[],missingShingles:false,direction:null,dateOfLoss:null,dateOfLossUnknown:false,scope:null},
    collateral: DMG_COLLATERAL.map(c=>({key:c.key,status:null,elevations:[],severity:null,types:[],count:null,note:""})),
    softMetals: DMG_SOFT_METALS.map(c=>({key:c.key,status:null,elevations:[],severity:null,types:[],count:null,note:""})),
    slopes:[],
    interior:{leaks:[],overallCondition:null,recommendedAction:null},
    photoCount:0,
    updatedAt:null,
  };
}

function parseDamageReport(raw:any):any {
  const base = emptyDamageReportClient();
  try {
    let obj:any = raw;
    if (typeof raw === "string") {
      try { obj = JSON.parse(raw); } catch { return base; }
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return base;
    const isStr=(x:any)=>typeof x==="string";
    const strIn=(x:any,list:string[])=>isStr(x)&&list.indexOf(x)>=0;
    const filtList=(x:any,list:string[])=>Array.isArray(x)?list.filter(v=>x.indexOf(v)>=0):[];
    const uniq=(x:any)=>Array.isArray(x)?x:[];
    const clampInt=(x:any,min:number,max:number)=>{
      if(typeof x!=="number"||!isFinite(x))return null;
      return Math.max(min,Math.min(max,Math.round(x)));
    };
    // storm
    const s = obj.storm && typeof obj.storm==="object" ? obj.storm : {};
    const storm = base.storm;
    storm.perils = filtList(s.perils, DMG_PERILS);
    storm.missingShingles = s.missingShingles === true;
    storm.direction = strIn(s.direction, DMG_DIRECTIONS) ? s.direction : null;
    storm.dateOfLoss = (isStr(s.dateOfLoss) && /^\d{4}-\d{2}-\d{2}$/.test(s.dateOfLoss)) ? s.dateOfLoss : null;
    storm.dateOfLossUnknown = s.dateOfLossUnknown === true;
    storm.scope = strIn(s.scope, DMG_SCOPES) ? s.scope : null;
    // collateral / softMetals
    const parseItems=(srcArr:any, cat:any[])=>{
      const src = Array.isArray(srcArr)?srcArr:[];
      return cat.map(c=>{
        const found = src.find((x:any)=>x && x.key===c.key);
        const out:any = {key:c.key,status:null,elevations:[],severity:null,types:[],count:null,note:""};
        if(found && typeof found==="object"){
          if(strIn(found.status, DMG_STATUSES)) out.status = found.status;
          out.elevations = Array.isArray(found.elevations)?DMG_ELEVATIONS.filter(e=>found.elevations.indexOf(e)>=0):[];
          if(strIn(found.severity, DMG_SEVERITIES)) out.severity = found.severity;
          out.types = Array.isArray(found.types)?c.types.filter((t:string)=>found.types.indexOf(t)>=0):[];
          out.count = clampInt(found.count,0,99);
          out.note = isStr(found.note)?found.note.slice(0,300):"";
        }
        return out;
      });
    };
    base.collateral = parseItems(obj.collateral, DMG_COLLATERAL);
    base.softMetals = parseItems(obj.softMetals, DMG_SOFT_METALS);
    // slopes
    const slopesSrc = Array.isArray(obj.slopes)?obj.slopes:[];
    const seen:any = {};
    const slopes:any[] = [];
    for(const s2 of slopesSrc){
      if(!s2 || typeof s2!=="object") return breakSlopes(slopes, base);
      if(!strIn(s2.direction, DMG_DIRECTIONS)) continue;
      if(seen[s2.direction]) continue;
      seen[s2.direction]=true;
      slopes.push({
        direction:s2.direction,
        hits:clampInt(s2.hits,0,99),
        hailSize:strIn(s2.hailSize, DMG_HAIL_SIZES)?s2.hailSize:null,
        creased:clampInt(s2.creased,0,99),
        missing:clampInt(s2.missing,0,99),
        lifted:clampInt(s2.lifted,0,99),
        brittle:strIn(s2.brittle, DMG_BRITTLE)?s2.brittle:null,
        preExisting:Array.isArray(s2.preExisting)?DMG_PRE_EXISTING.filter(p=>s2.preExisting.indexOf(p)>=0):[],
        note:isStr(s2.note)?s2.note.slice(0,300):"",
      });
      if(slopes.length>=4) break;
    }
    base.slopes = slopes;
    // interior
    const i = obj.interior && typeof obj.interior==="object" ? obj.interior : {};
    let leaks = Array.isArray(i.leaks)?DMG_INTERIOR_LEAKS.filter(l=>i.leaks.indexOf(l)>=0):[];
    if(leaks.indexOf("None")>=0) leaks = ["None"];
    base.interior.leaks = leaks;
    base.interior.overallCondition = strIn(i.overallCondition, DMG_CONDITIONS)?i.overallCondition:null;
    base.interior.recommendedAction = strIn(i.recommendedAction, DMG_ACTIONS)?i.recommendedAction:null;
    // photoCount / updatedAt
    base.photoCount = clampInt(obj.photoCount,0,999) ?? 0;
    base.updatedAt = isStr(obj.updatedAt)?obj.updatedAt:null;
    return base;
  } catch {
    return emptyDamageReportClient();
  }
}

function breakSlopes(list:any[], base:any){ base.slopes = list; return base; }

function isEmptyDamageReportClient(report:any):boolean {
  if(!report) return true;
  const s = report.storm||{};
  if((s.perils||[]).length) return false;
  if(s.missingShingles===true) return false;
  if(s.direction) return false;
  if(s.dateOfLoss) return false;
  if(s.dateOfLossUnknown===true) return false;
  if(s.scope) return false;
  const items = [...(report.collateral||[]),...(report.softMetals||[])];
  for(const it of items){
    if(it.status) return false;
    if((it.elevations||[]).length) return false;
    if(it.severity) return false;
    if((it.types||[]).length) return false;
    if(it.count!==null && it.count!==undefined) return false;
    if(it.note) return false;
  }
  if((report.slopes||[]).length) return false;
  const intr = report.interior||{};
  if((intr.leaks||[]).length) return false;
  if(intr.overallCondition) return false;
  if(intr.recommendedAction) return false;
  if(report.photoCount && report.photoCount!==0) return false;
  return true;
}

function seedReportFromLegacy(types:string[]):any {
  const r = emptyDamageReportClient();
  const t = Array.isArray(types)?types:[];
  if(t.indexOf("Wind damage")>=0) r.storm.perils.push("Wind");
  if(t.indexOf("Hail damage")>=0) r.storm.perils.push("Hail");
  if(t.indexOf("Missing shingles")>=0) r.storm.missingShingles = true;
  return r;
}

function DamagePhotoButton({propertyId,slot,itemKey,itemLabel,elevation,severity,count}:{propertyId?:string|null;slot:string;itemKey?:string|null;itemLabel:string;elevation?:string|null;severity?:string|null;count?:number}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  if(!propertyId) return null;
  async function add(){
    if(busy) return;
    setBusy(true); setError("");
    try{
      const file=await pickPhotoFile();
      if(!file) return;
      const blob=await downscaleToJpeg(file);
      await uploadPropertyPhoto(propertyId as string, blob, {slot,itemKey:itemKey??null,itemLabel,elevation:elevation??null,severity:severity??null});
    }catch(e){ setError(e instanceof Error?e.message:"Photo upload failed."); }
    finally{ setBusy(false); }
  }
  return <span className="dmg-photo-wrap"><button type="button" className="dmg-photo-btn" disabled={busy} onClick={()=>void add()}>{busy?"OPENING CAMERA...":"+ ADD PHOTO"+(count&&count>0?` (${count})`:"")}</button>{error!==""&&<span className="dmg-photo-error">{error}</span>}</span>;
}

function AdjusterPacketButton({propertyId}:{propertyId?:string|null}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  if(!propertyId) return null;
  async function generate(){
    if(busy) return;
    setBusy(true); setError("");
    try{
      const r=await fetch(`/api/adjuster-packet?propertyId=${encodeURIComponent(propertyId as string)}`);
      if(!r.ok){ const d=await r.json().catch(()=>({})) as {error?:string}; throw new Error(d.error||"Packet could not be generated."); }
      const blob=await r.blob();
      const url=URL.createObjectURL(blob);
      const a=document.createElement("a");
      const cd=r.headers.get("content-disposition")||"";
      const nameMatch=cd.match(/filename="([^"]+)"/);
      a.href=url; a.download=nameMatch?nameMatch[1]:"RoofMax-Adjuster-Packet.pdf";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),4000);
    }catch(e){ setError(e instanceof Error?e.message:"Packet could not be generated."); }
    finally{ setBusy(false); }
  }
  return <div className="packet-row"><button type="button" className="packet-btn" disabled={busy} onClick={()=>void generate()}>{busy?"BUILDING PACKET…":"GENERATE ADJUSTER PACKET (PDF)"}</button>{error!==""&&<span className="packet-error">{error}</span>}</div>;
}

function DamageItemCard({label,item,types,onChange,propertyId,itemKey,section,photoCount}:{label:string;item:any;types:string[];onChange:(next:any)=>void;propertyId?:string|null;itemKey:string;section:"collateral"|"softMetals";photoCount?:number}){
  const toggleMulti=(arr:string[],v:string)=>arr.indexOf(v)>=0?arr.filter(x=>x!==v):[...arr,v];
  const firstElevation=(item.elevations||[])[0] as string|undefined;
  const photoSlot=section==="collateral"?(firstElevation?ELEVATION_TO_SLOT[firstElevation]:undefined)||"damage-closeups":"damage-closeups";
  return (
    <div className="dmg-item">
      <div className="dmg-item-head"><span>{label}</span><DamagePhotoButton propertyId={propertyId} slot={photoSlot} itemKey={itemKey} itemLabel={label} elevation={firstElevation??null} severity={item.severity??null} count={photoCount ?? 0}/></div>
      <div className="chip-row">
        {DMG_STATUSES.map(s=>(
          <button type="button" key={s} className={`chip-toggle${item.status===s?" on":""}`} onClick={()=>onChange({...item,status:item.status===s?null:s})}>{s.toUpperCase()}</button>
        ))}
      </div>
      {item.status==="Damaged" && (
        <div>
          <div className="dmg-sub">ELEVATIONS</div>
          <div className="chip-row">
            {DMG_ELEVATIONS.map(e=>(
              <button type="button" key={e} className={`chip-toggle${(item.elevations||[]).indexOf(e)>=0?" on":""}`} onClick={()=>onChange({...item,elevations:toggleMulti(item.elevations||[],e)})}>{e.toUpperCase()}</button>
            ))}
          </div>
          <div className="dmg-sub">SEVERITY</div>
          <div className="chip-row">
            {DMG_SEVERITIES.map(s=>(
              <button type="button" key={s} className={`chip-toggle${item.severity===s?" on":""}`} onClick={()=>onChange({...item,severity:item.severity===s?null:s})}>{s.toUpperCase()}</button>
            ))}
          </div>
          <div className="dmg-sub">DAMAGE TYPES</div>
          <div className="chip-row">
            {types.map(t=>(
              <button type="button" key={t} className={`chip-toggle${(item.types||[]).indexOf(t)>=0?" on":""}`} onClick={()=>onChange({...item,types:toggleMulti(item.types||[],t)})}>{t.toUpperCase()}</button>
            ))}
          </div>
          <div className="dmg-sub">COUNT</div>
          <div className="chip-row">
            <span className="stepper">
              <button type="button" onClick={()=>onChange({...item,count:(item.count===null||item.count<=0)?null:item.count-1})}>−</button>
              <b>{item.count ?? 0}</b>
              <button type="button" onClick={()=>onChange({...item,count:Math.min(99,(item.count??0)+1)})}>+</button>
            </span>
          </div>
          <label className="dmg-note">NOTE<input value={item.note} maxLength={300} onChange={e=>onChange({...item,note:e.target.value})} placeholder="Optional"/></label>
        </div>
      )}
    </div>
  );
}

function DamageReportEditor({item,index,insuranceDateOfLoss,legacyDamageTypes,onProperty}:{item:any;index:number;insuranceDateOfLoss?:string|null;legacyDamageTypes?:string[];onProperty:(index:number,key:string,value:any)=>void}){
  const report = parseDamageReport(item?.damageReportJson);
  const commit = (next:any) => onProperty(index,"damageReportJson",JSON.stringify(next));
  const setStorm = (patch:any) => commit({...report,storm:{...report.storm,...patch}});
  const setItem = (section:"collateral"|"softMetals", key:string, nextItem:any) => commit({...report,[section]:report[section].map((it:any)=>it.key===key?nextItem:it)});
  const setSlope = (direction:string, nextSlope:any) => commit({...report,slopes:report.slopes.map((s:any)=>s.direction===direction?nextSlope:s)});
  const setInterior = (patch:any) => commit({...report,interior:{...report.interior,...patch}});
  const [photoCounts, setPhotoCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!item?.id) { setPhotoCounts({}); return; }
      const list = await fetchPropertyPhotos(item.id).catch(() => [] as any[]);
      if (cancelled) return;
      const counts: Record<string, number> = {};
      for (const p of list as any[]) { if (p && p.itemKey) counts[p.itemKey] = (counts[p.itemKey] || 0) + 1; }
      setPhotoCounts(counts);
    };
    void load();
    const onChanged = (e: Event) => { const d = (e as CustomEvent).detail as { propertyId?: string } | undefined; if (!d || d.propertyId === item?.id) void load(); };
    window.addEventListener("roofmax:photos-changed", onChanged);
    return () => { cancelled = true; window.removeEventListener("roofmax:photos-changed", onChanged); };
  }, [item?.id]);
  const toggleMulti=(arr:string[],v:string)=>arr.indexOf(v)>=0?arr.filter(x=>x!==v):[...arr,v];
  const usedDirs = report.slopes.map((s:any)=>s.direction);
  const availDirs = DMG_DIRECTIONS.filter(d=>usedDirs.indexOf(d)<0);
  const legacy = legacyDamageTypes || [];
  return (
    <div>
      {isEmptyDamageReportClient(report) && legacy.length>0 && (
        <button type="button" className="dmg-import" onClick={()=>commit(seedReportFromLegacy(legacy))}>IMPORT FROM QUICK NOTES</button>
      )}
      <div className="prop-group">
        <div className="prop-group-title">STORM CONTEXT</div>
        <div className="dmg-sub">PERILS</div>
        <div className="chip-row">
          {DMG_PERILS.map(p=>(
            <button type="button" key={p} className={`chip-toggle${(report.storm.perils||[]).indexOf(p)>=0?" on":""}`} onClick={()=>setStorm({perils:toggleMulti(report.storm.perils||[],p)})}>{p.toUpperCase()}</button>
          ))}
        </div>
        <div className="chip-row">
          <button type="button" className={`chip-toggle${report.storm.missingShingles?" on":""}`} onClick={()=>setStorm({missingShingles:!report.storm.missingShingles})}>MISSING SHINGLES OBSERVED</button>
        </div>
        <div className="dmg-sub">STORM DIRECTION</div>
        <div className="chip-row">
          {DMG_DIRECTIONS.map(d=>(
            <button type="button" key={d} className={`chip-toggle${report.storm.direction===d?" on":""}`} onClick={()=>setStorm({direction:report.storm.direction===d?null:d})}>{d}</button>
          ))}
        </div>
        {insuranceDateOfLoss ? (
          <div className="dmg-dol"><span>DATE OF LOSS</span><b>{insuranceDateOfLoss}</b><em>FROM INSURANCE TAB</em></div>
        ) : (
          <>
            <label className="dmg-note">DATE OF LOSS<ClearableDateInput type="date" value={report.storm.dateOfLoss||""} onChange={v=>setStorm({dateOfLoss:v||null})} onClear={()=>setStorm({dateOfLoss:null})} ariaLabel="Clear date of loss"/></label>
            <div className="chip-row">
              <button type="button" className={`chip-toggle${report.storm.dateOfLossUnknown?" on":""}`} onClick={()=>{
                const next = !report.storm.dateOfLossUnknown;
                setStorm({dateOfLossUnknown:next, dateOfLoss:next?null:report.storm.dateOfLoss});
              }}>DATE UNKNOWN</button>
            </div>
          </>
        )}
        <div className="dmg-sub">INSPECTION SCOPE</div>
        <div className="chip-row">
          {DMG_SCOPES.map(s=>(
            <button type="button" key={s} className={`chip-toggle${report.storm.scope===s?" on":""}`} onClick={()=>setStorm({scope:report.storm.scope===s?null:s})}>{s.toUpperCase()}</button>
          ))}
        </div>
        {report.photoCount>0 && (
          <div className="dmg-photo-line">EVIDENCE PHOTOS CAPTURED: {report.photoCount}</div>
        )}
      </div>

      <FrontExpander name="COLLATERAL — GROUND & ELEVATIONS">
        {DMG_COLLATERAL.map(c=>{
          const it = (report.collateral||[]).find((x:any)=>x.key===c.key) || {key:c.key,status:null,elevations:[],severity:null,types:[],count:null,note:""};
          return <DamageItemCard key={c.key} label={c.label} item={it} types={c.types} onChange={next=>setItem("collateral",c.key,next)} propertyId={item?.id} itemKey={c.key} section="collateral" photoCount={photoCounts[c.key] || 0} />;
        })}
      </FrontExpander>

      <FrontExpander name="SOFT METALS">
        {DMG_SOFT_METALS.map(c=>{
          const it = (report.softMetals||[]).find((x:any)=>x.key===c.key) || {key:c.key,status:null,elevations:[],severity:null,types:[],count:null,note:""};
          return <DamageItemCard key={c.key} label={c.label} item={it} types={c.types} onChange={next=>setItem("softMetals",c.key,next)} propertyId={item?.id} itemKey={c.key} section="softMetals" photoCount={photoCounts[c.key] || 0} />;
        })}
      </FrontExpander>

      <FrontExpander name="ROOF SLOPES — TEST SQUARES">
        {(report.slopes||[]).map((s:any)=>(
          <div className="dmg-item" key={s.direction}>
            <div className="dmg-item-head">
              <span>SLOPE — {s.direction}</span>
              <button type="button" className="dmg-remove" onClick={()=>commit({...report,slopes:report.slopes.filter((x:any)=>x.direction!==s.direction)})}>REMOVE</button>
              <DamagePhotoButton propertyId={item?.id} slot="damage-closeups" itemKey={`slope:${s.direction}`} itemLabel={`Slope — ${s.direction}`} count={photoCounts[`slope:${s.direction}`] || 0}/>
            </div>
            <div className="dmg-sub">TEST SQUARE HITS (10×10)</div>
            <div className="chip-row">
              <span className="stepper">
                <button type="button" onClick={()=>setSlope(s.direction,{...s,hits:(s.hits===null||s.hits<=0)?null:s.hits-1})}>−</button>
                <b>{s.hits ?? 0}</b>
                <button type="button" onClick={()=>setSlope(s.direction,{...s,hits:Math.min(99,(s.hits??0)+1)})}>+</button>
              </span>
            </div>
            <div className="dmg-sub">HAIL SIZE</div>
            <div className="chip-row">
              {DMG_HAIL_SIZES.map(h=>(
                <button type="button" key={h} className={`chip-toggle${s.hailSize===h?" on":""}`} onClick={()=>setSlope(s.direction,{...s,hailSize:s.hailSize===h?null:h})}>{h}</button>
              ))}
            </div>
            <div className="dmg-sub">CREASED</div>
            <div className="chip-row">
              <span className="stepper">
                <button type="button" onClick={()=>setSlope(s.direction,{...s,creased:(s.creased===null||s.creased<=0)?null:s.creased-1})}>−</button>
                <b>{s.creased ?? 0}</b>
                <button type="button" onClick={()=>setSlope(s.direction,{...s,creased:Math.min(99,(s.creased??0)+1)})}>+</button>
              </span>
            </div>
            <div className="dmg-sub">MISSING</div>
            <div className="chip-row">
              <span className="stepper">
                <button type="button" onClick={()=>setSlope(s.direction,{...s,missing:(s.missing===null||s.missing<=0)?null:s.missing-1})}>−</button>
                <b>{s.missing ?? 0}</b>
                <button type="button" onClick={()=>setSlope(s.direction,{...s,missing:Math.min(99,(s.missing??0)+1)})}>+</button>
              </span>
            </div>
            <div className="dmg-sub">LIFTED</div>
            <div className="chip-row">
              <span className="stepper">
                <button type="button" onClick={()=>setSlope(s.direction,{...s,lifted:(s.lifted===null||s.lifted<=0)?null:s.lifted-1})}>−</button>
                <b>{s.lifted ?? 0}</b>
                <button type="button" onClick={()=>setSlope(s.direction,{...s,lifted:Math.min(99,(s.lifted??0)+1)})}>+</button>
              </span>
            </div>
            <div className="dmg-sub">BRITTLE TEST</div>
            <div className="chip-row">
              {DMG_BRITTLE.map(b=>(
                <button type="button" key={b} className={`chip-toggle${s.brittle===b?" on":""}`} onClick={()=>setSlope(s.direction,{...s,brittle:s.brittle===b?null:b})}>{b.toUpperCase()}</button>
              ))}
            </div>
            <div className="dmg-sub">PRE-EXISTING</div>
            <div className="chip-row">
              {DMG_PRE_EXISTING.map(p=>(
                <button type="button" key={p} className={`chip-toggle${(s.preExisting||[]).indexOf(p)>=0?" on":""}`} onClick={()=>setSlope(s.direction,{...s,preExisting:toggleMulti(s.preExisting||[],p)})}>{p.toUpperCase()}</button>
              ))}
            </div>
            <label className="dmg-note">NOTE<input value={s.note||""} maxLength={300} onChange={e=>setSlope(s.direction,{...s,note:e.target.value})} placeholder="Optional"/></label>
          </div>
        ))}
        {(report.slopes||[]).length<4 && (
          <>
            <div className="dmg-sub">ADD SLOPE</div>
            <div className="chip-row">
              {availDirs.map(d=>(
                <button type="button" key={d} className="chip-toggle" onClick={()=>commit({...report,slopes:[...report.slopes,{direction:d,hits:null,hailSize:null,creased:null,missing:null,lifted:null,brittle:null,preExisting:[],note:""}]})}>{d}</button>
              ))}
            </div>
          </>
        )}
      </FrontExpander>

      <FrontExpander name="INTERIOR & DISPOSITION">
        <DamagePhotoButton propertyId={item?.id} slot="interior-stains" itemKey="interior" itemLabel="Interior" count={photoCounts["interior"] || 0}/>
        <div className="dmg-sub">LEAKS</div>
        <div className="chip-row">
          {DMG_INTERIOR_LEAKS.map(l=>(
            <button type="button" key={l} className={`chip-toggle${(report.interior.leaks||[]).indexOf(l)>=0?" on":""}`} onClick={()=>{
              const cur:string[] = report.interior.leaks||[];
              let next:string[];
              if(cur.indexOf(l)>=0){ next = cur.filter(x=>x!==l); }
              else if(l==="None"){ next = ["None"]; }
              else { next = [...cur.filter(x=>x!=="None"),l]; }
              setInterior({leaks:next});
            }}>{l.toUpperCase()}</button>
          ))}
        </div>
        <div className="dmg-sub">OVERALL CONDITION</div>
        <div className="chip-row">
          {DMG_CONDITIONS.map(c=>(
            <button type="button" key={c} className={`chip-toggle${report.interior.overallCondition===c?" on":""}`} onClick={()=>setInterior({overallCondition:report.interior.overallCondition===c?null:c})}>{c.toUpperCase()}</button>
          ))}
        </div>
        <div className="dmg-sub">RECOMMENDED ACTION</div>
        <div className="chip-row">
          {DMG_ACTIONS.map(a=>(
            <button type="button" key={a} className={`chip-toggle${report.interior.recommendedAction===a?" on":""}`} onClick={()=>setInterior({recommendedAction:report.interior.recommendedAction===a?null:a})}>{a.toUpperCase()}</button>
          ))}
        </div>
      </FrontExpander>
    </div>
  );
}
function CustomerEditor({customer,availableProperties,onClose,onSaved,onDeleted,onLinkProperty,onLifecycleChanged}:{customer:any;availableProperties:any[];onClose:()=>void;onSaved:(customer:any)=>Promise<void>;onDeleted:(id:string)=>Promise<void>;onLinkProperty:(propertyId:string,customerId:string)=>Promise<any>;onLifecycleChanged:(id:string,lifecycleStatus:string,convertedAt:string|null)=>Promise<void>}){
 const shapeBaselineRef=useRef<Record<string,string>>({});
 const damageBaselineRef=useRef<Record<string,string|null>>({});
 const loadedRef=useRef<any>(customer);
 const[damagePropIndex,setDamagePropIndex]=useState(0);
 const[draft,setDraft]=useState<any>(()=>normalizeCustomerDraft(structuredClone(customer))),[saving,setSaving]=useState(false),[deleting,setDeleting]=useState(""),[message,setMessage]=useState(""),[linkPropertyId,setLinkPropertyId]=useState(""),[tab,setTab]=useState<"customer"|"property"|"damage"|"insurance">("customer"),[converting,setConverting]=useState(false),[confirmingMove,setConfirmingMove]=useState(false);
 const primaryProperty=draft.properties?.[0]||null;
 useEffect(()=>{const close=(event:KeyboardEvent)=>{if(event.key==="Escape"&&!document.querySelector(".property-inspector"))onClose()};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[onClose]);
const field=(key:string,value:unknown)=>setDraft((current:any)=>({...current,[key]:value}));
const clearInsuranceDate=async(key:string)=>{
 const previous=draft[key];
 field(key,null);
 try{
  const payload:any={...draft,[key]:null};
  if(!String(payload.displayName??"").trim())payload.displayName=loadedRef.current.displayName;
  delete payload.lifecycleStatus;
  delete payload.convertedAt;
  payload.recordNotes=draft.recordNotes||[];
  delete payload.recordNotesJson;
  const loaded=loadedRef.current;
  const loadedDamageTypes=parseDamageTypes(loaded?.damageTypes);
  if(JSON.stringify(draft.damageTypes||[])===JSON.stringify(loadedDamageTypes)){
   delete payload.damageTypes;
  }else{
   payload.damageTypesBaseline=loadedDamageTypes.length?JSON.stringify(loadedDamageTypes):null;
  }
  if(String(draft.damageNotes||"").trim()===String(loaded?.damageNotes||"").trim())delete payload.damageNotes;
  const response=await fetch("/api/crm",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  const body=await response.json().catch(()=>({})) as {error?:string};
  if(!response.ok)throw new Error(body.error||"Date could not be cleared.");
  if(loadedRef.current)loadedRef.current={...loadedRef.current,[key]:null};
  setMessage("Date cleared.");
 }catch(error){
  field(key,previous??null);
  setMessage(error instanceof Error?error.message:"Date could not be cleared.");
 }
};
 const contact=(kind:"phones"|"emails",index:number,key:string,value:unknown)=>setDraft((current:any)=>({...current,[kind]:current[kind].map((item:any,itemIndex:number)=>itemIndex===index?{...item,[key]:value}:key==="isPrimary"?{...item,isPrimary:false}:item)}));
 const remove=(kind:"phones"|"emails",index:number)=>setDraft((current:any)=>({...current,[kind]:current[kind].filter((_:any,itemIndex:number)=>itemIndex!==index)}));
 const add=(kind:"phones"|"emails")=>setDraft((current:any)=>({...current,[kind]:[...current[kind],kind==="phones"?{phone:"",phoneType:"Mobile",carrier:"",isPrimary:current.phones.length===0,dncFlag:false,tcpaFlag:false}:{email:"",isPrimary:current.emails.length===0}]}));
 const property=(index:number,key:string,value:unknown)=>setDraft((current:any)=>({
  ...current,
  properties:current.properties.map((item:any,itemIndex:number)=>{
   if(itemIndex!==index)return item;
   if(["roofType","tearOffLayers","deckingType","deckingCondition","deckingSheetsNeeded","pipeBoots15","pipeBoots2","pipeBoots3","pipeBoots4","porchExposedDecking","sunroomExposedDecking","exposedDeckingSqft","exposedDeckingMaterial","chimneyPresent","chimneyMaterial","chimneyFlashingScope","chimneyCricket","leakPresent","leakLocationsJson","leakStatus","leakSeverity","damageReportJson","roofShape","ventilationJson","skylightsCount","skylightsAction","guttersSize","guttersCondition","gutterGuards","valleyType","dripEdgePresent","dripEdgeColor","stories","hoaRestrictions","hoaNote","accessNotes","accessFlagsJson"].includes(key))return {...item,[key]:value};
   let next={...item,[key]:value};
   let sqft=Number(key==="measuredRoofSqFt"?value:item.measuredRoofSqFt||0);
   let squares=Number(key==="roofingSquares"?value:item.roofingSquares||0);
   let waste=Number.isFinite(Number(key==="wastePercentage"?value:item.wastePercentage))?Number(key==="wastePercentage"?value:item.wastePercentage):18;
   let pitch=String(key==="pitchRatio"?value:(item.pitchRatio||item.predominantPitch||"6/12"));
   if(key==="measuredRoofSqFt"){
    squares=Math.round((sqft/100)*100)/100;
    next.roofingSquares=squares;
   }else if(key==="roofingSquares"){
    sqft=Math.round(squares*100);
    next.measuredRoofSqFt=sqft;
   }else if(key==="pitchRatio"){
    const rise=Number(pitch.split("/")[0])||0;
    next.pitchDegrees=rise>0?Math.round(Math.atan(rise/12)*(180/Math.PI)*10)/10:0;
   }
   const calc=computeRoofEstimatePrice(squares,waste,pitch);
   next.materialSquares=calc.totalSq;
   next.estimateAmount=calc.finalPrice;
   return next;
  })
 }));
 const handleEstimateSaved=(propertyId:string,amount:number)=>setDraft((current:any)=>({...current,properties:(current.properties||[]).map((p:any)=>p.id===propertyId?{...p,estimateAmount:amount}:p)}));
 async function save(){
  setSaving(true);
  setMessage("");
  try{
   const payload={...draft};delete payload.lifecycleStatus;delete payload.convertedAt;
   payload.recordNotes=draft.recordNotes||[];delete payload.recordNotesJson;
   const loaded=loadedRef.current;
   const loadedDamageTypes=parseDamageTypes(loaded.damageTypes);
   if(JSON.stringify(draft.damageTypes||[])===JSON.stringify(loadedDamageTypes)){delete payload.damageTypes;}else{payload.damageTypesBaseline=loadedDamageTypes.length?JSON.stringify(loadedDamageTypes):null;}
   if(String(draft.damageNotes||"").trim()===String(loaded.damageNotes||"").trim()){delete payload.damageNotes;}
   const response=await fetch("/api/crm",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(payload)}),body=await response.json() as Record<string,unknown>&{error?:string};
   if(!response.ok)throw new Error(body.error||"Customer changes could not be saved.");
   const reconciled=new Map<string,any>();
   const failures:string[]=[];
   await Promise.all(draft.properties.map(async(item:any)=>{
    const coerceProp=(it:any)=>{
     const calc=computeRoofEstimatePrice(it.roofingSquares,it.wastePercentage,it.pitchRatio);
     return {
      ownershipClassification:it.ownershipClassification,
      roofingOpportunity:it.roofingOpportunity,
      financingSalesType:it.financingSalesType,
      leadStatus:it.leadStatus,
      measuredRoofSqFt:it.measuredRoofSqFt==null?undefined:Number(it.measuredRoofSqFt),
      roofingSquares:it.roofingSquares==null?undefined:Number(it.roofingSquares),
      wastePercentage:Number(it.wastePercentage??18),
      materialSquares:Number(it.materialSquares||calc.totalSq),
      pitchRatio:it.pitchRatio||undefined,
      pitchDegrees:it.pitchDegrees!=null?Number(it.pitchDegrees):undefined,
      estimateAmount:it.estimateAmount||calc.finalPrice,
      tearOffLayers:it.tearOffLayers,
      deckingType:it.deckingType,
      deckingCondition:it.deckingCondition,
      deckingSheetsNeeded:it.deckingSheetsNeeded===undefined?undefined:it.deckingSheetsNeeded==null||it.deckingSheetsNeeded===""?null:Number(it.deckingSheetsNeeded),
      pipeBoots15:it.pipeBoots15===undefined?undefined:it.pipeBoots15==null?null:Number(it.pipeBoots15),
      pipeBoots2:it.pipeBoots2===undefined?undefined:it.pipeBoots2==null?null:Number(it.pipeBoots2),
      pipeBoots3:it.pipeBoots3===undefined?undefined:it.pipeBoots3==null?null:Number(it.pipeBoots3),
      pipeBoots4:it.pipeBoots4===undefined?undefined:it.pipeBoots4==null?null:Number(it.pipeBoots4),
      porchExposedDecking:it.porchExposedDecking===undefined?undefined:it.porchExposedDecking==null?null:Number(it.porchExposedDecking),
      sunroomExposedDecking:it.sunroomExposedDecking===undefined?undefined:it.sunroomExposedDecking==null?null:Number(it.sunroomExposedDecking),
      exposedDeckingSqft:it.exposedDeckingSqft===undefined?undefined:it.exposedDeckingSqft==null||it.exposedDeckingSqft===""?null:Number(it.exposedDeckingSqft),
      exposedDeckingMaterial:it.exposedDeckingMaterial,
      chimneyPresent:it.chimneyPresent===undefined?undefined:it.chimneyPresent==null?null:Number(it.chimneyPresent),
      chimneyMaterial:it.chimneyMaterial,
      chimneyFlashingScope:it.chimneyFlashingScope,
      chimneyCricket:it.chimneyCricket,
      leakPresent:it.leakPresent===undefined?undefined:it.leakPresent==null?null:Number(it.leakPresent),
      leakLocations:it.leakLocationsJson===undefined?undefined:parseLeakLocations(it.leakLocationsJson),
      leakStatus:it.leakStatus,
      leakSeverity:it.leakSeverity,
      skylightsCount:it.skylightsCount===undefined?undefined:it.skylightsCount==null||it.skylightsCount===""?null:Number(it.skylightsCount),
      skylightsAction:it.skylightsAction,
      guttersSize:it.guttersSize,
      guttersCondition:it.guttersCondition,
      gutterGuards:it.gutterGuards,
      valleyType:it.valleyType,
      dripEdgePresent:it.dripEdgePresent===undefined?undefined:it.dripEdgePresent==null?null:Number(it.dripEdgePresent),
      dripEdgeColor:it.dripEdgeColor,
      stories:it.stories,
      hoaRestrictions:it.hoaRestrictions===undefined?undefined:it.hoaRestrictions==null?null:Number(it.hoaRestrictions),
      hoaNote:it.hoaNote,
      accessNotes:it.accessNotes,
      ventilation:it.ventilationJson===undefined?undefined:parseVentilation(it.ventilationJson),
      accessFlags:it.accessFlagsJson===undefined?undefined:parseAccessFlags(it.accessFlagsJson),
      imageryQuality:it.imageryQuality||"Unknown"
     };
    };
    const loadedProp=(loaded.properties||[]).find((p:any)=>p.id===item.id);
    const draftC=coerceProp(item);
    const loadedC=loadedProp?coerceProp(loadedProp):null;
    const propPayload:any={id:item.id};
    for(const key of Object.keys(draftC)){
     const dv=(draftC as any)[key];
     if(dv===undefined)continue;
     const lv=loadedC?(loadedC as any)[key]:undefined;
     const same=(Array.isArray(dv)||Array.isArray(lv))?JSON.stringify(dv??null)===JSON.stringify(lv??null):dv===lv;
     if(!same)propPayload[key]=dv;
    }
    const roofTypeResult=(()=>{const initial=loadedProp;return !initial||initial.roofType!==item.roofType?(item.roofType||"Unknown"):undefined})();
    if(roofTypeResult!==undefined)propPayload.roofType=roofTypeResult;
    const roofShapeResult=(()=>{const base=shapeBaselineRef.current[item.id]??(loadedProp?.roofShape||"Unknown");return base!==(item.roofShape||"Unknown")?(item.roofShape||"Unknown"):undefined})();
    if(roofShapeResult!==undefined)propPayload.roofShape=roofShapeResult;
    const dmgLoaded=loadedProp?(loadedProp.damageReportJson??null):null;
    const dmgBaseline=Object.prototype.hasOwnProperty.call(damageBaselineRef.current,item.id)?damageBaselineRef.current[item.id]:dmgLoaded;
    const dmgCurrent=item.damageReportJson??null;
    if(dmgCurrent!==dmgBaseline){
     propPayload.damageReport=dmgCurrent===null?null:parseDamageReport(dmgCurrent);
     propPayload.damageReportBaseline=dmgBaseline;
    }
    if(Object.keys(propPayload).length===1){
     shapeBaselineRef.current[item.id]=item.roofShape||"Unknown";
     damageBaselineRef.current[item.id]=dmgCurrent;
     return;
    }
    try{
     const result=await fetch("/api/properties",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(propPayload)});
     if(!result.ok){const detail=await result.json() as {error?:string};throw new Error(detail.error||"A property or roof detail could not be saved.")}
     const detail=await result.json() as {property?:any};
     if(detail?.property)reconciled.set(item.id,detail.property);
     shapeBaselineRef.current[item.id]=item.roofShape||"Unknown";
     damageBaselineRef.current[item.id]=detail?.property?.damageReportJson??null;
    }catch(err){
     failures.push(item.propertyAddress||"A property");
    }
   }));
   const nextProperties=draft.properties.map((item:any)=>reconciled.has(item.id)?{...item,...reconciled.get(item.id)}:item);
   const savedCustomer={...normalizeCustomerDraft(body),properties:nextProperties};
   await onSaved(savedCustomer);
   setDraft(savedCustomer);
   const nextLoadedProperties=draft.properties.map((item:any)=>reconciled.has(item.id)?{...((loaded.properties||[]).find((p:any)=>p.id===item.id)||{}),...reconciled.get(item.id)}:((loaded.properties||[]).find((p:any)=>p.id===item.id)||item));
   loadedRef.current={...savedCustomer,properties:nextLoadedProperties};
   if(failures.length)setMessage(`Customer details saved, but ${failures.length===1?"one property":failures.length+" properties"} could not be saved: ${failures.join(", ")}. Fix and save again.`);
   else setMessage("Customer and roof details saved.");
  }catch(error){
   setMessage(error instanceof Error?error.message:"Changes could not be saved.");
  }finally{
   setSaving(false);
  }
 }
 async function deletePropertyRecord(item:any){setDeleting(`property:${item.id}`);setMessage("");try{const response=await fetch(`/api/properties?id=${encodeURIComponent(item.id)}&permanent=true`,{method:"DELETE"}),body=await response.json() as {error?:string};if(!response.ok)throw new Error(body.error||"Property could not be permanently deleted.");const next={...draft,properties:draft.properties.filter((property:any)=>property.id!==item.id)};setDraft(next);await onSaved(next);setMessage("Property permanently deleted.")}catch(error){setMessage(error instanceof Error?error.message:"Property could not be permanently deleted.")}finally{setDeleting("")}}
 async function completeFollowUp(item:any){setSaving(true);setMessage("");try{const response=await fetch("/api/properties",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:item.id,leadStatus:"Follow-Up Done"})}),body=await response.json() as {error?:string};if(!response.ok)throw new Error(body.error||"The follow-up could not be completed.");const next={...draft,properties:draft.properties.map((property:any)=>property.id===item.id?{...property,leadStatus:"Follow-Up Done"}:property)};setDraft(next);await onSaved(next);setMessage("Follow-up completed and removed from Today.")}catch(error){setMessage(error instanceof Error?error.message:"The follow-up could not be completed.")}finally{setSaving(false)}}
 async function convertToCustomer(){
  if(converting||saving||deleting)return;
  setConverting(true);
  setMessage("");
  try{
   const response=await fetch("/api/crm",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:draft.id,lifecycleStatus:"CUSTOMER"})}),body=await response.json() as Record<string,unknown>&{error?:string};
   if(!response.ok)throw new Error(body.error||"The move to Customers could not be completed.");
   const committedStatus=(body as any).lifecycleStatus||"CUSTOMER",convertedAt=(body as any).convertedAt||null;
   setDraft((current:any)=>({...current,lifecycleStatus:committedStatus,convertedAt}));
   setConfirmingMove(false);
   try{
    await onLifecycleChanged(draft.id,committedStatus,convertedAt);

    setMessage("Moved to Customers.");
   }catch{
    setMessage("Moved to Customers — but the list could not refresh. Close and reopen to see updated counts.");
   }
  }catch(error){
   setMessage(error instanceof Error?error.message:"The move to Customers could not be completed.");
   setConfirmingMove(false);
  }finally{
   setConverting(false);
  }
 }
 async function deleteCustomerRecord(){setDeleting("customer");setMessage("");try{const response=await fetch("/api/crm/bulk-delete",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({targets:[{type:"customer",id:draft.id}]})}),body=await response.json() as {error?:string};if(!response.ok)throw new Error(body.error||"Customer could not be permanently deleted.");await onDeleted(draft.id);onClose()}catch(error){setMessage(error instanceof Error?error.message:"Customer could not be permanently deleted.");setDeleting("")}}
 async function linkProperty(){if(!linkPropertyId)return;setSaving(true);setMessage("");try{const refreshed=await onLinkProperty(linkPropertyId,draft.id);const refreshedDraft=normalizeCustomerDraft(structuredClone(refreshed));const oldBaselines={...damageBaselineRef.current};const loadedSnapshot=loadedRef.current;setDraft((current:any)=>{const dtDirty=JSON.stringify(parseDamageTypes(current.damageTypes))!==JSON.stringify(parseDamageTypes(loadedSnapshot?.damageTypes));const dnDirty=String(current.damageNotes||"").trim()!==String(loadedSnapshot?.damageNotes||"").trim();const dirty=(key:string)=>JSON.stringify(current[key]??null)!==JSON.stringify(loadedSnapshot?.[key]??null);const mergedProperties=(refreshedDraft.properties||[]).map((p:any)=>{const cur=(current.properties||[]).find((x:any)=>x.id===p.id);const loadedP=(loadedSnapshot?.properties||[]).find((x:any)=>x.id===p.id);const oldBase=Object.prototype.hasOwnProperty.call(oldBaselines,p.id)?oldBaselines[p.id]:(loadedP?(loadedP.damageReportJson??null):null);return cur&&cur.damageReportJson!==oldBase?{...p,damageReportJson:cur.damageReportJson}:p;});return {...refreshedDraft,...(dtDirty?{damageTypes:current.damageTypes}:{}),...(dnDirty?{damageNotes:current.damageNotes}:{}),...(dirty("insuranceClaimNumber")?{insuranceClaimNumber:current.insuranceClaimNumber}:{}),...(dirty("insurancePolicyNumber")?{insurancePolicyNumber:current.insurancePolicyNumber}:{}),...(dirty("insuranceAdjusterName")?{insuranceAdjusterName:current.insuranceAdjusterName}:{}),...(dirty("insuranceAdjusterPhone")?{insuranceAdjusterPhone:current.insuranceAdjusterPhone}:{}),...(dirty("insuranceAdjusterEmail")?{insuranceAdjusterEmail:current.insuranceAdjusterEmail}:{}),...(dirty("insuranceCompanyName")?{insuranceCompanyName:current.insuranceCompanyName}:{}),...(dirty("insuranceCompanyAddress")?{insuranceCompanyAddress:current.insuranceCompanyAddress}:{}),...(dirty("insuranceCompanyPhone")?{insuranceCompanyPhone:current.insuranceCompanyPhone}:{}),...(dirty("insuranceClaimsPhone")?{insuranceClaimsPhone:current.insuranceClaimsPhone}:{}),...(dirty("insuranceClaimsEmail")?{insuranceClaimsEmail:current.insuranceClaimsEmail}:{}),...(dirty("insuranceClaimStatus")?{insuranceClaimStatus:current.insuranceClaimStatus}:{}),...(dirty("insuranceStormType")?{insuranceStormType:current.insuranceStormType}:{}),...(dirty("insurancePolicyType")?{insurancePolicyType:current.insurancePolicyType}:{}),...(dirty("insuranceDateOfLoss")?{insuranceDateOfLoss:current.insuranceDateOfLoss}:{}),...(dirty("insuranceAdjusterMeetingAt")?{insuranceAdjusterMeetingAt:current.insuranceAdjusterMeetingAt}:{}),...(dirty("insuranceDeductible")?{insuranceDeductible:current.insuranceDeductible}:{}),...(dirty("insuranceScopeReceived")?{insuranceScopeReceived:current.insuranceScopeReceived}:{}),...(dirty("insuranceScopeReceivedDate")?{insuranceScopeReceivedDate:current.insuranceScopeReceivedDate}:{}),...(dirty("insuranceRcvTotal")?{insuranceRcvTotal:current.insuranceRcvTotal}:{}),...(dirty("insuranceAcvPaid")?{insuranceAcvPaid:current.insuranceAcvPaid}:{}),...(dirty("insuranceDepreciation")?{insuranceDepreciation:current.insuranceDepreciation}:{}),...(dirty("insuranceDepreciationRecoverable")?{insuranceDepreciationRecoverable:current.insuranceDepreciationRecoverable}:{}),...(dirty("insuranceSupplementNeeded")?{insuranceSupplementNeeded:current.insuranceSupplementNeeded}:{}),...(dirty("insuranceMortgageOnCheck")?{insuranceMortgageOnCheck:current.insuranceMortgageOnCheck}:{}),...(dirty("insuranceMortgageName")?{insuranceMortgageName:current.insuranceMortgageName}:{}),...(dirty("insuranceNotes")?{insuranceNotes:current.insuranceNotes}:{}),...(dirty("recordNotes")?{recordNotes:current.recordNotes}:{}),properties:mergedProperties};});(refreshed.properties||[]).forEach((p:any)=>{shapeBaselineRef.current[p.id]=p.roofShape||"Unknown";damageBaselineRef.current[p.id]=p.damageReportJson??null;});loadedRef.current=refreshedDraft;setLinkPropertyId("");setMessage("Property added to this customer account.")}catch(error){setMessage(error instanceof Error?error.message:"Property could not be linked.")}finally{setSaving(false)}}
 return <div className="customer-modal" role="dialog" aria-modal="true" aria-labelledby="customer-editor-title"><button className="modal-backdrop" aria-label="Close customer details" onClick={onClose}/><div className="customer-editor"><header><div><span>ROOFMAX CUSTOMER RECORD</span><h2 id="customer-editor-title">{draft.displayName}</h2><p>Review estimates and delivery first, then manage the customer details below.</p>{draft.lifecycleStatus!=="CUSTOMER"&&<div className="move-to-customer">{!confirmingMove?<button type="button" className="move-to-customers-button" onClick={()=>setConfirmingMove(true)} disabled={saving||Boolean(deleting)||converting}>Move to Customers</button>:<div className="move-confirm"><p>Move {draft.displayName} to Customers? Only move a prospect when the contract is signed and they are ready to be billed.</p><div className="move-confirm-actions"><button type="button" className="move-yes" onClick={convertToCustomer} disabled={converting||saving||Boolean(deleting)}>{converting?"Moving…":"Yes, move"}</button><button type="button" className="move-cancel" onClick={()=>setConfirmingMove(false)} disabled={converting||saving||Boolean(deleting)}>Cancel</button>
</div></div>}</div>}</div><button className="modal-close" onClick={onClose} aria-label="Close">×</button></header>
  <div className="editor-fixed">
   <nav className="customer-subtabs" aria-label="Customer record sections"><button type="button" className={tab==="customer"?"active":""} onClick={()=>setTab("customer")}>{draft.lifecycleStatus==="CUSTOMER"?"Customer Details":"Prospect Details"}</button><button type="button" className={tab==="property"?"active":""} onClick={()=>setTab("property")}>Property Details</button><button type="button" className={tab==="damage"?"active":""} onClick={()=>setTab("damage")}>Damage Notes</button><button type="button" className={tab==="insurance"?"active":""} onClick={()=>setTab("insurance")}>Insurance</button></nav>
   {tab==="customer"&&<>
    <IdentityHead draft={draft} primaryProperty={primaryProperty}/>
    <NextStepStrip draft={draft} primaryProperty={primaryProperty} onJumpTab={(t:string)=>setTab(t as any)} onFollowUpDone={()=>{ if (primaryProperty) void completeFollowUp(primaryProperty); }}/>
   </>}
  </div>
  <div className="editor-scroll">
  {tab==="customer"&&<>
   <RecordNotesBlock notes={draft.recordNotes||[]} legacy={(draft.notes||"").trim()} onChange={(notes:any[])=>setDraft({...draft,recordNotes:notes})}/>
   <CustomerEstimates customer={draft} onEstimateSaved={handleEstimateSaved}/>
{draft.properties.map((item:any,index:number)=>{const measuredSquares=Number(item.roofingSquares||0),waste=Number(item.wastePercentage??18),afterWaste=Number(item.materialSquares||(measuredSquares*(1+waste/100)));const segCount=(()=>{try{const s=JSON.parse(item.measurementDetailsJson||"{}").segments;return Array.isArray(s)?s.length:0}catch{return 0}})();return <div key={item.id||index}>{index>0 && <div className="fp-prop-label">{`Property ${index+1}`}</div>}
  <FrontExpander name="Roof Segments" chip={segCount?`${segCount} Segments`:"No Data"}><SegmentsList property={item}/></FrontExpander>
  <FrontExpander name="Edit Measurements" chip={`${afterWaste.toFixed(2)} SQ`}>
    <div className="roof-property-info"><span>LINKED CUSTOMER<strong>{draft.displayName}</strong></span><span>PROPERTY TYPE<strong>{item.propertyCategory||"Residential"}</strong></span><span>STATUS<strong>{item.leadStatus||"New"}</strong></span><span>OPPORTUNITY<strong>{item.roofingOpportunity||"Unknown"}</strong></span></div>
    <div className="roof-detail-grid"><label>Measured roof size (sq ft)<input type="number" min="1" step="1" value={item.measuredRoofSqFt??""} onChange={e=>property(index,"measuredRoofSqFt",e.target.value)}/></label><label>Measured roofing squares<input type="number" min="0.1" step="0.1" value={item.roofingSquares??""} onChange={e=>property(index,"roofingSquares",e.target.value)}/></label><label>Waste percentage<input type="number" min="0" max="50" step="0.1" value={item.wastePercentage??18} onChange={e=>property(index,"wastePercentage",e.target.value)}/></label><label className="after-waste">Total SQ after waste<input readOnly value={Number.isFinite(afterWaste)&&afterWaste>0?afterWaste.toFixed(2):"Unavailable"}/></label><label>Predominant pitch<select value={item.pitchRatio||item.predominantPitch||"6/12"} onChange={e=>property(index,"pitchRatio",e.target.value)}>{pitchOptions(item.pitchRatio||item.predominantPitch).map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}</select></label><label>Pitch degrees<input readOnly value={Number.isFinite(Number(item.pitchDegrees))?`${Number(item.pitchDegrees).toFixed(1)}°`:"Unavailable"}/></label><label>ROOF MATERIAL<MaterialSelect value={item.roofType} onChange={(value:string)=>property(index,"roofType",value)}/></label><label>Imagery quality<select value={item.imageryQuality||"Unknown"} onChange={e=>property(index,"imageryQuality",e.target.value)}><option>HIGH</option><option>MEDIUM</option><option>LOW</option><option>Unknown</option></select></label></div>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:"#f8fafc",padding:"8px 12px",borderRadius:"8px",border:"1px solid #e2e8f0",marginTop:"10px",fontSize:"13px"}}><span>Calculated Estimate for {afterWaste>0?afterWaste.toFixed(2):0} Total SQ (incl. {waste}% waste):</span><b style={{fontSize:"16px",color:"#0f766e"}}>${(item.estimateAmount||computeRoofEstimatePrice(item.roofingSquares,item.wastePercentage,item.pitchRatio).finalPrice).toLocaleString()}</b></div>
  </FrontExpander>
  <FrontExpander name="Technical & Imagery Info" chip={item.imageryQuality||"Solar"}><RoofMeasurementDetails property={item}/></FrontExpander>
</div>})}
<FrontExpander name="Edit Contact & Owner Info" chip="Phones · Emails · Mailing">
  <section className="editor-section"><div className="editor-section-title"><div><h3>Owner identity</h3><p>Choose the names and entity information RoofMax should keep.</p></div></div><div className="customer-edit-grid"><label>Display name *<input value={draft.displayName||""} onChange={e=>field("displayName",e.target.value)}/></label><label>Second owner<input value={draft.secondaryOwnerName||""} onChange={e=>field("secondaryOwnerName",e.target.value)} placeholder="Add second owner"/></label><label>First name<input value={draft.firstName||""} onChange={e=>field("firstName",e.target.value)}/></label><label>Last name<input value={draft.lastName||""} onChange={e=>field("lastName",e.target.value)}/></label><label>Company / LLC<input value={draft.companyName||""} onChange={e=>field("companyName",e.target.value)}/></label><label>Owner type<select value={draft.ownerEntityType||"Unknown"} onChange={e=>field("ownerEntityType",e.target.value)}>{entityOptions.map(value=><option key={value}>{value}</option>)}</select></label></div></section>
  <section className="editor-section"><div className="editor-section-title"><div><h3>Phone numbers</h3><p>The primary number is used when creating an estimate. Compliance flags remain visible.</p></div><button onClick={()=>add("phones")}>+ Add phone</button></div><div className="editable-contacts">{draft.phones.map((phone:any,index:number)=><div className="editable-contact" key={phone.id||`phone-${index}`}><label className="primary-choice"><input type="radio" name="primary-phone" checked={Boolean(phone.isPrimary)} onChange={()=>contact("phones",index,"isPrimary",true)}/><span>Primary</span></label><label>Phone<input type="tel" inputMode="tel" value={formatPhoneInput(phone.phone||"")} onChange={e=>contact("phones",index,"phone",formatPhoneInput(e.target.value))} placeholder="(404) 000-0000"/></label><label>Type<input value={phone.phoneType||""} onChange={e=>contact("phones",index,"phoneType",e.target.value)} placeholder="Mobile"/></label><label>Carrier<input value={phone.carrier||""} onChange={e=>contact("phones",index,"carrier",e.target.value)}/></label><div className="contact-compliance">{phone.dncFlag&&<span>DNC</span>}{phone.tcpaFlag&&<span>TCPA</span>}{!phone.dncFlag&&!phone.tcpaFlag&&<em>Available</em>}</div><button className="remove-contact" onClick={()=>remove("phones",index)}>Remove</button></div>)}{draft.phones.length===0&&<p className="empty-editor-row">No phone numbers kept. Add one if needed.</p>}</div></section>
  <section className="editor-section"><div className="editor-section-title"><div><h3>Email addresses</h3><p>Select the primary email used in proposals and customer communication.</p></div><button onClick={()=>add("emails")}>+ Add email</button></div><div className="editable-contacts">{draft.emails.map((email:any,index:number)=><div className="editable-contact email" key={email.id||`email-${index}`}><label className="primary-choice"><input type="radio" name="primary-email" checked={Boolean(email.isPrimary)} onChange={()=>contact("emails",index,"isPrimary",true)}/><span>Primary</span></label><label>Email<input type="email" value={email.email||""} onChange={e=>contact("emails",index,"email",e.target.value)} placeholder="customer@email.com"/></label><button className="remove-contact" onClick={()=>remove("emails",index)}>Remove</button></div>)}{draft.emails.length===0&&<p className="empty-editor-row">No email addresses kept. Add one if needed.</p>}</div></section>
  <section className="editor-section"><div className="editor-section-title"><div><h3>Mailing information</h3><p>This can be different from the roofing property address.</p></div></div><div className="customer-edit-grid mailing-grid"><label>Mailing address<input value={draft.mailingAddress||""} onChange={e=>field("mailingAddress",e.target.value)}/></label><label>City<input value={draft.mailingCity||""} onChange={e=>field("mailingCity",e.target.value)}/></label><label>State<input value={draft.mailingState||""} onChange={e=>field("mailingState",e.target.value)} maxLength={2}/></label><label>ZIP<input value={draft.mailingZip||""} onChange={e=>field("mailingZip",e.target.value)}/></label></div><label className="customer-notes">Internal customer notes<textarea value={draft.notes||""} onChange={e=>field("notes",e.target.value)} placeholder="Follow-up details, preferences, or account notes"/></label></section>
</FrontExpander>
<FrontExpander name="Property Settings & Linked Properties" chip={`${draft.properties.length} Linked`}>
  {availableProperties.length>0&&<div className="link-property-row"><select value={linkPropertyId} onChange={e=>setLinkPropertyId(e.target.value)}><option value="">Add an existing prospect to {draft.displayName}…</option>{availableProperties.map(item=><option key={item.id} value={item.id}>{item.propertyAddress}</option>)}</select><button onClick={linkProperty} disabled={!linkPropertyId||saving}>＋ Add Property</button></div>}
  <div className="modal-properties">{draft.properties.map((item:any,index:number)=><article key={item.id}><PropertyPhoto property={item}/><div><b>{item.propertyAddress}</b><span>{Number(item.measuredRoofSqFt||0).toLocaleString()} sq ft measured</span></div><label>Property<select value={item.ownershipClassification} onChange={e=>property(index,"ownershipClassification",e.target.value)}>{ownershipOptions.map(value=><option key={value}>{value}</option>)}</select></label><label>Opportunity<select value={item.roofingOpportunity} onChange={e=>property(index,"roofingOpportunity",e.target.value)}>{recordOpportunityOptions.map(value=><option key={value}>{value}</option>)}</select></label><label>Sales<select value={item.financingSalesType} onChange={e=>property(index,"financingSalesType",e.target.value)}>{salesOptions.map(value=><option key={value}>{value}</option>)}</select></label><label>Status<select value={item.leadStatus} onChange={e=>property(index,"leadStatus",e.target.value)}>{leadOptions.map(value=><option key={value}>{value==="Inactive"?"Inactive — Remove from Today":value}</option>)}</select></label><button className="property-directions" onClick={()=>window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(item.propertyAddress)}`,"_blank","noopener,noreferrer")}>Directions ↗</button>{item.leadStatus==="Follow-Up"&&<button className="complete-followup" onClick={()=>completeFollowUp(item)} disabled={saving}>Follow-Up Done ✓</button>}<button className="delete-property" onClick={()=>deletePropertyRecord(item)} disabled={Boolean(deleting)}>{deleting===`property:${item.id}`?"Deleting…":"Delete property"}</button></article>)}</div>
</FrontExpander>
<CustomerStormReports properties={draft.properties}/>
<div className="fp-danger"><button type="button" className="danger-button delete-customer" onClick={deleteCustomerRecord} disabled={!!deleting}>
</button></div>
</>}
  {tab==="property"&&<section className="record-tab-panel"><div className="editor-section-title"><div><h3>Property Details</h3><p>Details for every property linked to this customer.</p></div><b>{draft.properties.length}</b></div>{draft.properties.length===0?<p className="empty-editor-row">No property is linked to this customer yet. Add one from the Customer Details tab.</p>:draft.properties.map((item:any,index:number)=><article className="tab-property-card" key={item.id}><h4>{item.propertyAddress}</h4><div className="tab-property-facts"><span>MEASURED ROOF<strong>{Number(item.measuredRoofSqFt||0).toLocaleString()} sq ft</strong></span><span>ROOFING SQUARES<strong>{Number(item.roofingSquares||0).toFixed(2)} SQ</strong></span><span>PITCH<strong>{item.pitchRatio||"Unavailable"}</strong></span></div><label className="prop-material">ROOF MATERIAL<MaterialSelect value={item.roofType} onChange={(value:string)=>property(index,"roofType",value)}/></label><label className="prop-material">ROOF SHAPE<ShapeSelect value={item.roofShape} onChange={(value:string)=>property(index,"roofShape",value)}/></label><div className="property-record-selects"><label>Property classification<select value={item.ownershipClassification||"Unknown"} onChange={e=>property(index,"ownershipClassification",e.target.value)}>{ownershipOptions.map(value=><option key={value} value={value}>{value}</option>)}</select></label><label>Roofing opportunity<select value={item.roofingOpportunity||"Unknown"} onChange={e=>property(index,"roofingOpportunity",e.target.value)}>{recordOpportunityOptions.map(value=><option key={value} value={value}>{value}</option>)}</select></label><label>Sales type<select value={item.financingSalesType||"Unknown"} onChange={e=>property(index,"financingSalesType",e.target.value)}>{salesOptions.map(value=><option key={value} value={value}>{value}</option>)}</select></label><label>Lead status<select value={item.leadStatus||"New"} onChange={e=>property(index,"leadStatus",e.target.value)}>{leadOptions.map(value=><option key={value} value={value}>{value==="Inactive"?"Inactive — Remove from Today":value}</option>)}</select></label></div><div className="prop-group"><div className="prop-group-title">ROOF & DECK</div><div className="property-record-selects"><label>TEAR-OFF LAYERS<EnumSelect value={item.tearOffLayers} options={tearOffOptions} onChange={(value:any)=>property(index,"tearOffLayers",value)}/></label><label>DECKING TYPE<EnumSelect value={item.deckingType} options={deckingTypeOptions} onChange={(value:any)=>property(index,"deckingType",value)}/></label><label>DECKING CONDITION<EnumSelect value={item.deckingCondition} options={deckingConditionOptions} onChange={(value:any)=>property(index,"deckingCondition",value)}/></label><label>EST. SHEETS NEEDED<input type="number" min={0} max={999} value={item.deckingSheetsNeeded??""} onChange={e=>property(index,"deckingSheetsNeeded",e.target.value)}/></label></div></div><div className="prop-group"><div className="prop-group-title">PIPE BOOTS</div><div className="stepper-row">{([["pipeBoots15","1.5″"],["pipeBoots2","2″"],["pipeBoots3","3″"],["pipeBoots4","4″"]] as const).map(([key,label])=><span className="stepper" key={key}><span>{label}</span><button type="button" onClick={()=>property(index,key,Math.max(0,(Number(item[key])||0)-1))}>−</button><b>{Number(item[key])||0}</b><button type="button" onClick={()=>property(index,key,Math.min(99,(Number(item[key])||0)+1))}>+</button></span>)}<span className="stepper-total">TOTAL: {(Number(item.pipeBoots15)||0)+(Number(item.pipeBoots2)||0)+(Number(item.pipeBoots3)||0)+(Number(item.pipeBoots4)||0)}</span></div></div><div className="prop-group"><div className="prop-group-title">PORCH & SUNROOM</div><div className="yesno-row"><span>OPEN PORCH — NO CEILING / EXPOSED DECKING</span><YesNoToggle value={item.porchExposedDecking} onChange={(value:number)=>property(index,"porchExposedDecking",value)}/></div><div className="yesno-row"><span>SUNROOM — NO CEILING / EXPOSED DECKING</span><YesNoToggle value={item.sunroomExposedDecking} onChange={(value:number)=>property(index,"sunroomExposedDecking",value)}/></div>{(item.porchExposedDecking===1||item.sunroomExposedDecking===1)&&<><div className="fastener-banner">SHORT FASTENERS REQUIRED — EXPOSED DECKING</div><div className="property-record-selects"><label>EXPOSED DECKING SECTION SQ FT<input type="number" min={0} value={item.exposedDeckingSqft??""} onChange={e=>property(index,"exposedDeckingSqft",e.target.value)}/></label><label>EXPOSED DECKING MATERIAL<EnumSelect value={item.exposedDeckingMaterial} options={exposedDeckingMaterialOptions} onChange={(value:any)=>property(index,"exposedDeckingMaterial",value)}/></label></div></>}</div><div className="prop-group"><div className="prop-group-title">CHIMNEY</div><div className="yesno-row"><span>CHIMNEY PRESENT</span><YesNoToggle value={item.chimneyPresent} onChange={(value:number)=>property(index,"chimneyPresent",value)}/></div>{item.chimneyPresent===1&&<div className="property-record-selects"><label>CHIMNEY MATERIAL<EnumSelect value={item.chimneyMaterial} options={chimneyMaterialOptions} onChange={(value:any)=>property(index,"chimneyMaterial",value)}/></label><label>FLASHING SCOPE<EnumSelect value={item.chimneyFlashingScope} options={chimneyFlashingOptions} onChange={(value:any)=>property(index,"chimneyFlashingScope",value)}/></label><label>CRICKET / SADDLE<EnumSelect value={item.chimneyCricket} options={chimneyCricketOptions} onChange={(value:any)=>property(index,"chimneyCricket",value)}/></label></div>}</div><div className="prop-group"><div className="prop-group-title">LEAKS</div><div className="yesno-row"><span>LEAK PRESENT</span><YesNoToggle value={item.leakPresent} onChange={(value:number)=>property(index,"leakPresent",value)}/></div>{item.leakPresent===1&&<><div className="chip-row">{leakLocationOptions.map(loc=>{const active=parseLeakLocations(item.leakLocationsJson).includes(loc);return <button type="button" key={loc} className={`chip-toggle${active?" on":""}`} onClick={()=>{const list=parseLeakLocations(item.leakLocationsJson);const next=active?list.filter((l:string)=>l!==loc):[...list,loc];property(index,"leakLocationsJson",next.length?JSON.stringify(next):null);}}>{loc}</button>;})}</div><div className="property-record-selects"><label>LEAK STATUS<EnumSelect value={item.leakStatus} options={leakStatusOptions} onChange={(value:any)=>property(index,"leakStatus",value)}/></label><label>LEAK SEVERITY<EnumSelect value={item.leakSeverity} options={leakSeverityOptions} onChange={(value:any)=>property(index,"leakSeverity",value)}/></label></div></>}</div><FrontExpander name="ACCESSORIES & SITE"><div className="prop-group"><div className="prop-group-title">VENTILATION</div><div className="chip-row">{ventilationOptions.map((opt:string)=>{const active=parseVentilation(item.ventilationJson).includes(opt);return <button key={opt} type="button" className={`chip-toggle${active?" on":""}`} onClick={()=>{const cur=parseVentilation(item.ventilationJson);const next=active?cur.filter((v:string)=>v!==opt):[...cur,opt];property(index,"ventilationJson",next.length?JSON.stringify(next):null);}}>{opt}</button>;})}</div></div><div className="prop-group"><div className="prop-group-title">SKYLIGHTS</div><div className="stepper-row"><span className="stepper-label">COUNT</span><span className="stepper"><button type="button" onClick={()=>property(index,"skylightsCount",Math.max(0,(item.skylightsCount||0)-1))}>−</button><span>{item.skylightsCount||0}</span><button type="button" onClick={()=>property(index,"skylightsCount",Math.min(99,(item.skylightsCount||0)+1))}>+</button></span></div><div className="property-record-selects"><label>SKYLIGHT ACTION<EnumSelect value={item.skylightsAction} options={skylightActionOptions} onChange={(value:any)=>property(index,"skylightsAction",value)}/></label></div></div><div className="prop-group"><div className="prop-group-title">GUTTERS</div><div className="property-record-selects"><label>GUTTER SIZE<EnumSelect value={item.guttersSize} options={gutterSizeOptions} onChange={(value:any)=>property(index,"guttersSize",value)}/></label><label>GUTTER CONDITION<EnumSelect value={item.guttersCondition} options={gutterConditionOptions} onChange={(value:any)=>property(index,"guttersCondition",value)}/></label><label>GUTTER GUARDS<EnumSelect value={item.gutterGuards} options={gutterGuardOptions} onChange={(value:any)=>property(index,"gutterGuards",value)}/></label></div></div><div className="prop-group"><div className="prop-group-title">VALLEYS & DRIP EDGE</div><div className="property-record-selects"><label>VALLEY TYPE<EnumSelect value={item.valleyType} options={valleyTypeOptions} onChange={(value:any)=>property(index,"valleyType",value)}/></label></div><div className="yesno-row"><span>DRIP EDGE PRESENT</span><YesNoToggle value={item.dripEdgePresent} onChange={(value:number)=>property(index,"dripEdgePresent",value)}/></div>{item.dripEdgePresent===1&&<div className="property-record-selects"><label>DRIP EDGE COLOR<EnumSelect value={item.dripEdgeColor} options={dripEdgeColorOptions} onChange={(value:any)=>property(index,"dripEdgeColor",value)}/></label></div>}</div><div className="prop-group"><div className="prop-group-title">STORIES & STEEPNESS</div><div className="property-record-selects"><label>STORIES<EnumSelect value={item.stories} options={storiesOptions} onChange={(value:any)=>property(index,"stories",value)}/></label>{steepnessLabel(item.pitchRatio)&&<span className="steep-badge">STEEPNESS (FROM PITCH {item.pitchRatio}): {steepnessLabel(item.pitchRatio)}</span>}</div></div><div className="prop-group"><div className="prop-group-title">HOA / HISTORIC</div><div className="yesno-row"><span>HOA / HISTORIC RESTRICTIONS</span><YesNoToggle value={item.hoaRestrictions} onChange={(value:number)=>property(index,"hoaRestrictions",value)}/></div>{item.hoaRestrictions===1&&<div className="property-record-selects"><label>APPROVAL / COLOR NOTE<input value={item.hoaNote||""} onChange={e=>property(index,"hoaNote",e.target.value)} maxLength={300}/></label></div>}</div><div className="prop-group"><div className="prop-group-title">ACCESS</div><div className="chip-row">{accessFlagOptions.map((opt:string)=>{const active=parseAccessFlags(item.accessFlagsJson).includes(opt);return <button key={opt} type="button" className={`chip-toggle${active?" on":""}`} onClick={()=>{const cur=parseAccessFlags(item.accessFlagsJson);const next=active?cur.filter((v:string)=>v!==opt):[...cur,opt];property(index,"accessFlagsJson",next.length?JSON.stringify(next):null);}}>{opt}</button>;})}</div><div className="property-record-selects"><label>ACCESS NOTES<input value={item.accessNotes||""} onChange={e=>property(index,"accessNotes",e.target.value)} maxLength={1000}/></label></div></div></FrontExpander></article>)}</section>}
  {tab==="damage"&&<section className="record-tab-panel"><div className="editor-section-title"><div><h3>Damage Notes</h3><p>What kind of damage does this property have? Tap every type that applies.</p></div></div><div className="damage-type-list">{damageTypeOptions.map(type=><label key={type} className="damage-type-option"><input type="checkbox" checked={draft.damageTypes.includes(type)} onChange={e=>field("damageTypes",e.target.checked?[...draft.damageTypes,type]:draft.damageTypes.filter((selected:string)=>selected!==type))}/><span>{type}</span></label>)}</div><label className="customer-notes">Damage notes<textarea value={draft.damageNotes||""} onChange={e=>field("damageNotes",e.target.value)} maxLength={3000} placeholder="Describe the damage: where it is, how bad it is, anything the crew should know"/></label>{draft.properties.length===0?<p className="empty-editor-row">Link a property to this record to fill in the full damage report.</p>:<>{draft.properties.length>1&&<div className="dmg-picker"><span>PROPERTY</span>{draft.properties.map((p:any,i:number)=><button type="button" key={p.id||i} className={`chip-toggle${damagePropIndex===i?" on":""}`} onClick={()=>setDamagePropIndex(i)}>{p.propertyAddress}</button>)}</div>}<AdjusterPacketButton propertyId={draft.properties[Math.min(damagePropIndex,draft.properties.length-1)]?.id}/><DamageReportEditor item={draft.properties[Math.min(damagePropIndex,draft.properties.length-1)]} index={Math.min(damagePropIndex,draft.properties.length-1)} insuranceDateOfLoss={draft.insuranceDateOfLoss||null} legacyDamageTypes={draft.damageTypes||[]} onProperty={property}/><PropertyPhotos key={draft.properties[Math.min(damagePropIndex,draft.properties.length-1)]?.id||"none"} propertyId={draft.properties[Math.min(damagePropIndex,draft.properties.length-1)]?.id}/></>}</section>}
  {tab==="insurance"&&<section className="record-tab-panel"><div className="editor-section-title"><div><h3>Insurance Information</h3><p>Claim and adjuster details for this job.</p></div></div><div className="prop-group"><div className="prop-group-title">CARRIER</div><div className="customer-edit-grid"><label>INSURANCE COMPANY NAME<input value={draft.insuranceCompanyName||""} onChange={e=>field("insuranceCompanyName",e.target.value)} maxLength={160}/></label><label>INSURANCE COMPANY ADDRESS<input value={draft.insuranceCompanyAddress||""} onChange={e=>field("insuranceCompanyAddress",e.target.value)} maxLength={220}/></label><label>INSURANCE COMPANY PHONE<input type="tel" inputMode="tel" value={formatPhoneInput(draft.insuranceCompanyPhone||"")} onChange={e=>field("insuranceCompanyPhone",formatPhoneInput(e.target.value))} maxLength={40}/></label>
<label>DEDUCTIBLE ($)<input type="number" min={0} step="0.01" value={draft.insuranceDeductible??""} onChange={e=>field("insuranceDeductible",e.target.value)}/></label></div></div><div className="prop-group"><div className="prop-group-title">CLAIM STATUS & LOSS EVENT</div><div className="customer-edit-grid"><label>CLAIM STATUS<EnumSelect value={draft.insuranceClaimStatus} options={claimStatusOptions} onChange={(value:string)=>field("insuranceClaimStatus",value)}/></label><label>STORM / EVENT TYPE<EnumSelect value={draft.insuranceStormType} options={stormTypeOptions} onChange={(value:string)=>field("insuranceStormType",value)}/></label><label>DATE OF LOSS<ClearableDateInput type="date" value={draft.insuranceDateOfLoss||""} onChange={v=>field("insuranceDateOfLoss",v)} onClear={()=>void clearInsuranceDate("insuranceDateOfLoss")} ariaLabel="Clear date of loss"/></label><label>CLAIM NUMBER<input value={draft.insuranceClaimNumber||""} onChange={e=>field("insuranceClaimNumber",e.target.value)} maxLength={80}/></label><label>POLICY NUMBER<input value={draft.insurancePolicyNumber||""} onChange={e=>field("insurancePolicyNumber",e.target.value)} maxLength={80}/></label></div></div><div className="prop-group"><div className="prop-group-title">ADJUSTER & INSPECTION</div><div className="customer-edit-grid"><label>ADJUSTER MEETING DATE & TIME<ClearableDateInput type="datetime-local" value={draft.insuranceAdjusterMeetingAt||""} onChange={v=>field("insuranceAdjusterMeetingAt",v)} onClear={()=>void clearInsuranceDate("insuranceAdjusterMeetingAt")} ariaLabel="Clear adjuster meeting date and time"/></label><label>ADJUSTER NAME<input value={draft.insuranceAdjusterName||""} onChange={e=>field("insuranceAdjusterName",e.target.value)} maxLength={160}/></label><label>ADJUSTER PHONE<input type="tel" inputMode="tel" value={formatPhoneInput(draft.insuranceAdjusterPhone||"")} onChange={e=>field("insuranceAdjusterPhone",formatPhoneInput(e.target.value))} maxLength={40}/></label><label>ADJUSTER EMAIL<input type="email" value={draft.insuranceAdjusterEmail||""} onChange={e=>field("insuranceAdjusterEmail",e.target.value)} maxLength={160}/></label></div></div><div className="prop-group"><div className="prop-group-title">INSURANCE CARRIER & CLAIMS DESK</div><div className="customer-edit-grid"><label>CLAIMS DEPT PHONE<input type="tel" inputMode="tel" value={formatPhoneInput(draft.insuranceClaimsPhone||"")} onChange={e=>field("insuranceClaimsPhone",formatPhoneInput(e.target.value))} maxLength={40}/></label><label>CLAIMS DEPT EMAIL<input type="email" value={draft.insuranceClaimsEmail||""} onChange={e=>field("insuranceClaimsEmail",e.target.value)} maxLength={160}/></label></div></div><div className="prop-group"><div className="prop-group-title">COVERAGE</div><div className="customer-edit-grid"><label>POLICY TYPE<EnumSelect value={draft.insurancePolicyType} options={policyTypeOptions} onChange={(value:string)=>field("insurancePolicyType",value)}/></label></div><div className="yesno-row"><span>SUPPLEMENT NEEDED</span><YesNoToggle value={draft.insuranceSupplementNeeded} onChange={(value:number)=>field("insuranceSupplementNeeded",value)}/></div>{draft.insuranceSupplementNeeded===1&&<div className="supplement-chip">SUPPLEMENT NEEDED</div>}</div><FrontExpander name="SCOPE & FINANCIALS"><div className="yesno-row"><span>SCOPE OF LOSS RECEIVED</span><YesNoToggle value={draft.insuranceScopeReceived} onChange={(value:number)=>field("insuranceScopeReceived",value)}/></div>{draft.insuranceScopeReceived===1&&<div className="customer-edit-grid"><label className="bold-label">DATE RECEIVED<ClearableDateInput type="date" value={draft.insuranceScopeReceivedDate||""} onChange={v=>field("insuranceScopeReceivedDate",v)} onClear={()=>void clearInsuranceDate("insuranceScopeReceivedDate")} ariaLabel="Clear date received"/></label></div>}<div className="customer-edit-grid"><label className="bold-label">RCV TOTAL ($)<input type="number" min={0} step="0.01" value={draft.insuranceRcvTotal??""} onChange={e=>field("insuranceRcvTotal",e.target.value)}/></label><label className="bold-label">ACV PAID / RELEASED ($)<input type="number" min={0} step="0.01" value={draft.insuranceAcvPaid??""} onChange={e=>field("insuranceAcvPaid",e.target.value)}/></label><label className="bold-label">DEPRECIATION ($)<input type="number" min={0} step="0.01" value={draft.insuranceDepreciation??""} onChange={e=>field("insuranceDepreciation",e.target.value)}/></label></div><div className="yesno-row"><span>DEPRECIATION RECOVERABLE</span><YesNoToggle value={draft.insuranceDepreciationRecoverable} onChange={(value:number)=>field("insuranceDepreciationRecoverable",value)}/></div></FrontExpander>
<FrontExpander name="MORTGAGE / LOSS PAYEE"><div className="yesno-row"><span>MORTGAGE COMPANY ON CHECK</span><YesNoToggle value={draft.insuranceMortgageOnCheck} onChange={(value:number)=>field("insuranceMortgageOnCheck",value)}/></div>{draft.insuranceMortgageOnCheck===1&&<div className="customer-edit-grid"><label className="bold-label">LENDER NAME<input value={draft.insuranceMortgageName||""} onChange={e=>field("insuranceMortgageName",e.target.value)} maxLength={160}/></label></div>}</FrontExpander>
<label className="customer-notes">INSURANCE NOTES<textarea value={draft.insuranceNotes||""} onChange={e=>field("insuranceNotes",e.target.value)} maxLength={3000} placeholder="Claim status, adjuster meeting, approvals, anything pending"/></label></section>}
 </div><footer><span className={message.includes("saved")?"saved":""}>{message}</span><button className="cancel-edit" onClick={onClose}>Cancel</button><button className="save-customer" onClick={save} disabled={saving||Boolean(deleting)||converting}>{saving?"Saving…":"Save customer details"}</button></footer></div></div>
}

export function CRMWorkspace({openRecord,onOpenRecordHandled,view="all"}:{openRecord?:{propertyId:string;customerId:string|null}|null;onOpenRecordHandled?:()=>void;view?:"all"|"prospects"|"customers"|"commercial"}){
 const[data,setData]=useState<{customers:any[];unassignedProperties:any[];trashProperties:any[]}>({customers:[],unassignedProperties:[],trashProperties:[]}),[loading,setLoading]=useState(true),[error,setError]=useState(""),[query,setQuery]=useState(""),[scoutingPeriod,setScoutingPeriod]=useState("All"),[dayDate,setDayDate]=useState(""),[editing,setEditing]=useState<any|null>(null),[editingProperty,setEditingProperty]=useState<any|null>(null),[selectedProperties,setSelectedProperties]=useState<Set<string>>(new Set()),[selectedCustomers,setSelectedCustomers]=useState<Set<string>>(new Set()),[bulkDeleting,setBulkDeleting]=useState(false),[selectMode,setSelectMode]=useState(false),[confirmingDelete,setConfirmingDelete]=useState(false),[pendingDelete,setPendingDelete]=useState<any>(null),[deleteError,setDeleteError]=useState("");
 async function load(){const response=await fetch(`/api/crm?fresh=${Date.now()}`,{cache:"no-store"}),body=await response.json() as {customers:any[];unassignedProperties:any[];trashProperties:any[]}&{error?:string};if(!response.ok)throw new Error(body.error);setData(body);return body}
 useEffect(()=>{load().catch(error=>setError(error.message)).finally(()=>setLoading(false))},[]);
 useEffect(()=>{if(loading||!openRecord)return;if(openRecord.customerId){const customer=data.customers.find(item=>item.id===openRecord.customerId);if(customer){setEditingProperty(null);setEditing(customer);onOpenRecordHandled?.();return}}const property=data.unassignedProperties.find(item=>item.id===openRecord.propertyId);if(property){setEditing(null);setEditingProperty(property);onOpenRecordHandled?.()}},[loading,openRecord,data.customers,data.unassignedProperties,onOpenRecordHandled]);
 const rows=useMemo(()=>data.customers.filter(customer=>{const searchable=customerSearchText(customer).toLowerCase();const typeMatch=view==="commercial"?customer.properties.some((p:any)=>p.propertyCategory==="Commercial"):view==="customers"?customer.properties.some((p:any)=>p.propertyCategory!=="Commercial"):true;const propertyMatch=customer.properties.some((p:any)=>scoutingMatch(p,scoutingPeriod,dayDate));return typeMatch&&searchable.includes(query.toLowerCase())&&propertyMatch}),[data,view,query,scoutingPeriod,dayDate]);
 const partitioned=useMemo(()=>partitionByLifecycle(rows),[rows]);
 const prospectRows=useMemo(()=>sortProspectRows(partitioned.prospects,"newest"),[partitioned]);
 const customerRows=useMemo(()=>sortProspectRows(partitioned.customers,"newest"),[partitioned]);
 const commercialRows=useMemo(()=>sortProspectRows(rows,"newest"),[rows]);
 useEffect(()=>{setSelectedCustomers(new Set());setSelectedProperties(new Set());setPendingDelete(null);setConfirmingDelete(false)},[view,query,scoutingPeriod,dayDate]);
 const awaiting=useMemo(()=>data.unassignedProperties.filter(property=>(view==="commercial"?property.propertyCategory==="Commercial":view==="prospects"?property.propertyCategory!=="Commercial":true)&&property.propertyAddress.toLowerCase().includes(query.toLowerCase())&&scoutingMatch(property,scoutingPeriod,dayDate)),[data,view,query,scoutingPeriod,dayDate]);
 const scoutingProperties=useMemo(()=>view==="prospects"?data.unassignedProperties:view==="customers"?data.customers.flatMap(customer=>customer.properties):view==="commercial"?data.customers.flatMap(customer=>customer.properties).filter(property=>property.propertyCategory==="Commercial"):[...data.unassignedProperties,...data.customers.flatMap(customer=>customer.properties)],[data,view]);
 const periodCount=useMemo(()=>scoutingProperties.filter(property=>scoutingMatch(property,scoutingPeriod,dayDate)).length,[scoutingProperties,scoutingPeriod,dayDate]);
 const periodLabel=scoutingPeriod==="Day"?scoutDayLabel(dayDate):scoutingPeriod==="This week"?"This Week":scoutingPeriod;
 const scoutedResults=useMemo(()=>scoutingProperties.filter(property=>scoutingMatch(property,scoutingPeriod,dayDate)).sort((a,b)=>{const av=scoutedDateOf(a)?.valueOf()??-Infinity,bv=scoutedDateOf(b)?.valueOf()??-Infinity;return bv-av}),[scoutingProperties,scoutingPeriod,dayDate]);
 async function saved(customer:any){setData(current=>({...current,customers:current.customers.map(item=>item.id===customer.id?customer:item)}));await load()}
 async function deleted(id:string){setData(current=>({...current,customers:current.customers.filter(item=>item.id!==id)}));await load()}
 async function savedProperty(property:any){setData(current=>({...current,unassignedProperties:current.unassignedProperties.map(item=>item.id===property.id?property:item)}));await load()}
 async function openLinkedCustomer(customerId:string){const fresh=await load(),customer=fresh.customers.find((item:any)=>item.id===customerId);if(!customer)throw new Error("The homeowner was saved, but the customer record could not be opened. Refresh and reopen this record.");setEditingProperty(null);setEditing(customer)}
 async function linkPropertyToCustomer(propertyId:string,customerId:string){const response=await fetch("/api/properties",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:propertyId,customerId})}),body=await response.json() as {error?:string};if(!response.ok)throw new Error(body.error||"Property could not be linked.");const fresh=await load(),customer=fresh.customers.find((item:any)=>item.id===customerId);if(!customer)throw new Error("Property was linked, but the customer record could not be refreshed.");setEditing(customer);return customer}
  function toggleSelected(type:"property"|"customer",id:string){const setter=type==="property"?setSelectedProperties:setSelectedCustomers;setter(current=>{const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next})} async function lifecycleChanged(id:string,lifecycleStatus:string,convertedAt:string|null){setData(current=>({...current,customers:current.customers.map(item=>item.id===id?{...item,lifecycleStatus,convertedAt}:item)}));await load()}
 function handlePersonCardClick(customer:any){if(selectMode){toggleSelected("customer",customer.id)}else{setEditing(customer)}}
 function handlePersonCardKey(event:any,customer:any){if(event.target!==event.currentTarget)return;if(event.key==="Enter"||event.key===" "){event.preventDefault();handlePersonCardClick(customer)}}
 function handleAwaitingCardClick(property:any){if(selectMode){toggleSelected("property",property.id)}else{setEditingProperty(property)}}
 function handleAwaitingCardKey(event:any,property:any){if(event.target!==event.currentTarget)return;if(event.key==="Enter"||event.key===" "){event.preventDefault();handleAwaitingCardClick(property)}}
 function requestDeleteSelection(){const visibleCustomers=view==="prospects"?new Set(prospectRows.map((customer:any)=>customer.id)):view==="customers"?new Set(customerRows.map((customer:any)=>customer.id)):view==="commercial"?new Set(commercialRows.map((customer:any)=>customer.id)):new Set([...prospectRows,...customerRows].map((customer:any)=>customer.id));const visibleProperties=view==="customers"?new Set<string>():new Set(awaiting.map((property:any)=>property.id));const prunedCustomers=new Set([...selectedCustomers].filter(id=>visibleCustomers.has(id))),prunedProperties=new Set([...selectedProperties].filter(id=>visibleProperties.has(id)));setSelectedCustomers(prunedCustomers);setSelectedProperties(prunedProperties);if(!prunedCustomers.size&&!prunedProperties.size)return;if(bulkDeleting)return;setDeleteError("");setPendingDelete({customers:[...prunedCustomers],properties:[...prunedProperties]});setConfirmingDelete(true)}
 function requestDeleteSingleProperty(property:any){if(bulkDeleting)return;setDeleteError("");setPendingDelete({customers:[],properties:[property.id]});setConfirmingDelete(true)}
 function cancelDelete(){setConfirmingDelete(false);setPendingDelete(null)}
 function exitSelectMode(){setSelectMode(false);setSelectedCustomers(new Set());setSelectedProperties(new Set());setPendingDelete(null);setConfirmingDelete(false)}
 function selectAllVisible(){if(view==="prospects"){setSelectedCustomers(new Set(prospectRows.map((customer:any)=>customer.id)));setSelectedProperties(new Set(awaiting.map((property:any)=>property.id)))}else if(view==="customers"){setSelectedCustomers(new Set(customerRows.map((customer:any)=>customer.id)));setSelectedProperties(new Set())}else if(view==="commercial"){setSelectedCustomers(new Set(commercialRows.map((customer:any)=>customer.id)));setSelectedProperties(new Set(awaiting.map((property:any)=>property.id)))}else{setSelectedCustomers(new Set([...prospectRows,...customerRows].map((customer:any)=>customer.id)));setSelectedProperties(new Set(awaiting.map((property:any)=>property.id)))}}
 async function confirmDelete(){if(bulkDeleting||!pendingDelete)return;const targets=[...pendingDelete.properties.map((id:any)=>({type:"property",id})),...pendingDelete.customers.map((id:any)=>({type:"customer",id}))];if(!targets.length){cancelDelete();return}setBulkDeleting(true);setError("");setDeleteError("");try{const response=await fetch("/api/crm/bulk-delete",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({targets})}),body=await response.json() as {error?:string};if(!response.ok)throw new Error(body.error||"Selected records could not be permanently deleted.");setSelectedProperties(new Set());setSelectedCustomers(new Set());setPendingDelete(null);setConfirmingDelete(false);setSelectMode(false);setEditing(null);setEditingProperty(null);await load()}catch(error){setDeleteError(error instanceof Error?error.message:"Selected records could not be permanently deleted.");setConfirmingDelete(false);setPendingDelete(null)}finally{setBulkDeleting(false)}}
 const selectedCount=selectedProperties.size+selectedCustomers.size;
 const title=view==="prospects"?"Prospects":view==="commercial"?"Commercial Customers":view==="customers"?"Customers":"Prospects, Customers & Properties";
 const countBadge=view==="prospects"?`${prospectRows.length+awaiting.length} prospects`:view==="customers"?`${customerRows.length} customers`:view==="commercial"?`${rows.length} customers · ${data.customers.reduce((sum,c)=>sum+c.properties.length,0)+data.unassignedProperties.length} properties`:`${partitioned.prospects.length} prospects · ${partitioned.customers.length} customers · ${data.customers.reduce((sum,c)=>sum+c.properties.length,0)+data.unassignedProperties.length} properties`;
  function renderLinkedSection(heading:string,list:any[],emptyText:string){return <div className="customer-results"><div className="linked-head"><h3>{heading}</h3><span>{list.length}</span></div>{list.map(customer=>{const flagged=customer.phones.some((p:any)=>p.dncFlag||p.tcpaFlag),firstProperty=customer.properties[0],href=phoneHref(customer.primaryPhone),phoneLabel=formatPhone(customer.primaryPhone),email=typeof customer.primaryEmail==="string"?customer.primaryEmail.trim():"",dirUrl=firstProperty?"https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(firstProperty.propertyAddress):"",gmailUrl=email?"https://mail.google.com/mail/?authuser=info@roofmaxusa.com&view=cm&fs=1&to="+encodeURIComponent(email):"";return <article key={customer.id}><div className="customer-row prospect-card" role="button" tabIndex={0} onClick={()=>handlePersonCardClick(customer)} onKeyDown={event=>handlePersonCardKey(event,customer)}>{selectMode&&<label className="record-checkbox" onClick={event=>event.stopPropagation()}><input type="checkbox" checked={selectedCustomers.has(customer.id)} onChange={()=>toggleSelected("customer",customer.id)} aria-label={`Select ${customer.displayName}`}/></label>}<div className="prospect-main"><div className="prospect-row1"><b className="prospect-name">{customer.displayName}</b><span className="prospect-stage">{prospectStage(customer)}</span>{flagged&&<em className="prospect-flag">⚠ Compliance flag</em>}</div><div className="prospect-row2"><span className="prospect-address">{firstProperty?firstProperty.propertyAddress+(customer.properties.length>1?" · +"+(customer.properties.length-1)+" more":""):"No property linked"}</span><span className="prospect-chevron" aria-hidden="true">›</span></div><div className="prospect-row3">{phoneLabel?<b className="prospect-phone">{phoneLabel}</b>:<span className="prospect-no-phone">No phone</span>}</div>{(href||dirUrl)&&<div className="prospect-row-actions"><span className="prospect-actions">{href&&<a className={"prospect-action action-call"+(selectMode?" is-disabled":"")} href={"tel:"+href} onClick={event=>{event.stopPropagation();if(selectMode)event.preventDefault()}} aria-disabled={selectMode||undefined}>Call</a>}{href&&<a className={"prospect-action action-text"+(selectMode?" is-disabled":"")} href={"sms:"+href} onClick={event=>{event.stopPropagation();if(selectMode)event.preventDefault()}} aria-disabled={selectMode||undefined}>Text</a>}{dirUrl&&<a className={"prospect-action action-dir"+(selectMode?" is-disabled":"")} href={dirUrl} target="_blank" rel="noreferrer" onClick={event=>{event.stopPropagation();if(selectMode)event.preventDefault()}} aria-disabled={selectMode||undefined}>Directions</a>}</span></div>}{email&&<div className="prospect-row4"><a className={"prospect-email"+(selectMode?" is-disabled":"")} href={gmailUrl} target="_blank" rel="noreferrer" onClick={event=>{event.stopPropagation();if(selectMode)event.preventDefault()}} aria-disabled={selectMode||undefined}>{email}</a></div>}</div></div></article>})}{list.length===0&&<div className="crm-state">{emptyText}</div>}</div>}
 return <section className="crm-workspace"><div className="crm-page-title"><div><h2>{title}</h2><p className="crm-subtitle">{scoutingPeriod==="All"?countBadge:`${periodCount} scouted · ${periodLabel}`}</p></div>{!selectMode&&<button type="button" className="select-text-button" onClick={()=>setSelectMode(true)}>Select</button>}</div>
  <div className="crm-search"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name, LLC, phone, email, or address"/>{query&&<button type="button" className="search-clear" aria-label="Clear search" onClick={()=>setQuery("")}>×</button>}</div>
  <div className="scout-pills" role="group" aria-label="Scouted date filter">{scoutingPeriods.map(p=><button key={p} type="button" className={`scout-pill${scoutingPeriod===p?" active":""}`} onClick={()=>setScoutingPeriod(p)}>{p==="Day"?(dayDate?`📅 ${scoutDayLabel(dayDate)}`:"📅 Day"):p==="This week"?"This Week":p}</button>)}{scoutingPeriod==="Day"&&dayDate&&<button type="button" className="scout-pill-clear" aria-label="Clear day filter" onClick={()=>{setDayDate("");setScoutingPeriod("All")}}>×</button>}</div>
  {scoutingPeriod==="Day"&&<div className="scout-day-row"><input aria-label="Scouted day" type="date" className="scout-day-input" value={dayDate} onChange={e=>setDayDate(e.target.value)}/></div>}
  {!loading&&!error&&selectMode&&<div className="select-bar"><span>{selectedCount} selected</span><button type="button" onClick={selectAllVisible}>Select All</button><button type="button" className="delete-selected" onClick={requestDeleteSelection} disabled={!selectedCount||bulkDeleting}>Delete Selected ({selectedCount})</button><button type="button" onClick={exitSelectMode}>Done</button></div>}
{confirmingDelete&&pendingDelete&&<div className="delete-confirm" role="alertdialog" aria-label="Confirm permanent deletion"><p>Delete {pendingDelete.customers.length+pendingDelete.properties.length} selected record(s)? This cannot be undone.</p><p className="delete-confirm-warning">Deleting a record also permanently deletes its linked properties, estimates, activities, and tasks.</p><div className="delete-confirm-actions"><button type="button" onClick={cancelDelete} disabled={bulkDeleting}>Cancel</button><button type="button" className="delete-permanently" onClick={confirmDelete} disabled={bulkDeleting}>{bulkDeleting?"Deleting…":"Delete permanently"}</button></div></div>}
  {deleteError&&<div className="delete-error" role="alert">{deleteError}</div>}
  {scoutingPeriod!=="All"&&<div className="scouted-results"><div><h3>{periodLabel} Scouted Properties</h3><b>{scoutedResults.length}</b></div>{scoutedResults.map(property=><button key={property.id} onClick={()=>{const customer=data.customers.find(item=>item.id===property.customerId);if(customer)setEditing(customer);else setEditingProperty(property)}}><span><b>{property.propertyAddress}</b><small>Scouted {new Date(property.scoutedAt||property.createdAt).toLocaleString()}</small></span><strong>{estimateLabel(property)}</strong></button>)}{scoutedResults.length===0&&<p>No properties match this scouting date.</p>}</div>}
  {loading&&<div className="crm-state">Loading customer records…</div>}{error&&<div className="crm-state error">{error}</div>}
  {!loading&&!error&&<>{view!=="customers"&&awaiting.length>0&&<div className="awaiting-properties"><div className="awaiting-head"><div><h3>Unlinked Prospects</h3><p>Properties awaiting a homeowner. Open a property to pull the homeowner and continue working.</p></div><b>{awaiting.length}</b></div>{awaiting.map(property=><article className="openable-property" key={property.id} role="button" tabIndex={0} onClick={()=>handleAwaitingCardClick(property)} onKeyDown={event=>handleAwaitingCardKey(event,property)}>{selectMode&&<label className="record-checkbox" onClick={event=>event.stopPropagation()}><input type="checkbox" checked={selectedProperties.has(property.id)} onChange={()=>toggleSelected("property",property.id)} aria-label={`Select ${property.propertyAddress}`}/></label>}<PropertyPhoto property={property} compact/><div><b className="customer-highlight-address">{property.propertyAddress}</b><span>{Number(property.measuredRoofSqFt||0).toLocaleString()} sq ft · {property.roofingSquares||0} squares · {property.imageryQuality||"Unknown"} imagery</span></div><em>{property.ownershipClassification}</em><strong>{property.leadStatus}</strong><button className="open-property" onClick={event=>{event.stopPropagation();setEditingProperty(property)}}>Open Property →</button><button className="delete-property" onClick={event=>{event.stopPropagation();requestDeleteSingleProperty(property)}} disabled={bulkDeleting}>Delete</button></article>)}</div>}{(view==="prospects"||view==="all")&&renderLinkedSection("Linked Prospects",prospectRows,"No linked prospects match these filters.")}{view!=="prospects"&&renderLinkedSection("Linked Customers",view==="commercial"?commercialRows:customerRows,"No linked customers match these filters.")}</>}
  {editingProperty&&<PropertyEditor property={editingProperty} onClose={()=>setEditingProperty(null)} onLinked={openLinkedCustomer} onSaved={savedProperty}/>}
  {editing&&<CustomerEditor customer={editing} availableProperties={data.unassignedProperties} onClose={()=>setEditing(null)} onSaved={saved} onDeleted={deleted} onLinkProperty={linkPropertyToCustomer} onLifecycleChanged={lifecycleChanged}/>}
 </section>
}
