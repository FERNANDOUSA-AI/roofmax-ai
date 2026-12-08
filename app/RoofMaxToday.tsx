"use client";

export type TodayAction = { id:string; customerId:string|null; initials:string; name:string; address:string; stage:string; tone:string; value:number; phone:string; email:string; phoneBlocked:boolean; actionLabel:string; ageDays:number; priority:number };

function gmailUrl(action: TodayAction) {
  const subject = `${action.name} – ${action.address}`;
  const body = `Hello ${action.name},\n\nThis is Fernando with RoofMax USA. I am following up regarding the roof at ${action.address}.\n\nThank you,\nFernando Guerrero\nRoofMax USA`;
  const params = new URLSearchParams({ view: "cm", fs: "1", to: action.email, su: subject, body });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function RoofMaxToday({ actions, loading, onStatus, onOpenRecord }: { actions:TodayAction[]; loading:boolean; onStatus:(id:string,status:string)=>Promise<void>; onOpenRecord:(action:TodayAction)=>void }) {
  return <section className="roofmax-today">
    <div className="today-command-head"><div><span>ROOFMAX FIELD COMMAND</span><h2>What needs attention today</h2><p>The fastest next action for every active RoofMax opportunity.</p></div><b>{loading ? "…" : actions.length} active</b></div>
    {loading ? <div className="today-command-state">Loading today&apos;s RoofMax opportunities…</div> : actions.length === 0 ? <div className="today-command-state"><b>Your action list is clear.</b><span>Analyze a property to create the next opportunity.</span></div> : <div className="today-action-list">{actions.map((action,index)=><article key={action.id}>
      <div className={`today-rank ${index < 2 ? "urgent" : ""}`}><span>{index < 2 ? "DO NOW" : `#${index+1}`}</span><i>{action.initials}</i></div>
      <div className="today-lead"><div><b>{action.name}</b><em className={`status ${action.tone}`}>● {action.stage}</em></div><span>{action.address}</span><small>{action.actionLabel}{action.ageDays ? ` · updated ${action.ageDays}d ago` : " · updated today"}</small></div>
      <strong className="today-value">{action.value ? `$${action.value.toLocaleString()}` : "Estimate not set"}</strong>
      <div className="today-field-actions">
        {action.phone && !action.phoneBlocked && <><a href={`tel:${action.phone}`} aria-label={`Call ${action.name}`}>Call</a><a href={`sms:${action.phone}?&body=${encodeURIComponent(`${action.name} – ${action.address}\nHello, this is Fernando with RoofMax USA.`)}`} aria-label={`Text ${action.name}`}>Text</a></>}
        {action.phoneBlocked && <span title="This phone is DNC/TCPA flagged">Phone flagged</span>}
        {action.email && <a href={gmailUrl(action)} target="_blank" rel="noreferrer">Email</a>}
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(action.address)}`} target="_blank" rel="noreferrer">Directions</a>
        <button onClick={()=>onOpenRecord(action)} aria-label={`Open ${action.customerId?action.name:"property"} record`}>Open</button>
        <button className={`follow-button ${action.stage === "Follow-Up" ? "done" : ""}`} onClick={()=>onStatus(action.id,action.stage === "Follow-Up" ? "Follow-Up Done" : "Follow-Up")}>{action.stage === "Follow-Up" ? "Follow-Up Done ✓" : "Follow Up"}</button>
      </div>
    </article>)}</div>}
    <div className="today-command-note"><span>Nothing sends automatically.</span> Every call, text, email, and status change requires your action.</div>
  </section>;
}
