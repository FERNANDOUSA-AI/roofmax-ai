"use client";

import "./customer-contact-actions.css";

function phoneHref(prefix: "tel" | "sms", value: string) {
  const normalized = value.replace(/[^\d+]/g, "");
  return `${prefix}:${normalized}`;
}

export function CustomerQuickContact({ customer }: { customer: any }) {
  const phones = (customer.phones || []).filter((item: any) => String(item.phone || "").trim());
  const emails = (customer.emails || []).filter((item: any) => String(item.email || "").trim());
  if (!phones.length && !emails.length) return null;

  return <section className="quick-contact">
    <div className="editor-section-title"><div><h3>Contact customer</h3><p>Mobile opens Phone, Messages, or Mail. Desktop opens the app registered on this computer.</p></div></div>
    <div className="quick-contact-list">
      {phones.map((phone: any, index: number) => {
        const blocked = Boolean(phone.dncFlag || phone.tcpaFlag);
        return <article className={blocked ? "contact-action-row blocked" : "contact-action-row"} key={phone.id || `contact-phone-${index}`}>
          <div><span>{phone.phoneType || "Phone"}{phone.isPrimary ? " · Primary" : ""}</span><b>{phone.phone}</b>{blocked && <small>{phone.dncFlag ? "DNC" : ""}{phone.dncFlag && phone.tcpaFlag ? " · " : ""}{phone.tcpaFlag ? "TCPA" : ""} — outreach disabled</small>}</div>
          {blocked ? <strong>Contact blocked</strong> : <nav aria-label={`Contact ${customer.displayName} at ${phone.phone}`}><a href={phoneHref("tel", phone.phone)} aria-label={`Call ${phone.phone}`}>Call</a><a href={phoneHref("sms", phone.phone)} aria-label={`Text ${phone.phone}`}>Text</a></nav>}
        </article>;
      })}
      {emails.map((email: any, index: number) => <article className="contact-action-row" key={email.id || `contact-email-${index}`}><div><span>Email{email.isPrimary ? " · Primary" : ""}</span><b>{email.email}</b></div><nav><a href={`mailto:${encodeURIComponent(email.email)}`} aria-label={`Email ${email.email}`}>Email</a></nav></article>)}
    </div>
  </section>;
}
