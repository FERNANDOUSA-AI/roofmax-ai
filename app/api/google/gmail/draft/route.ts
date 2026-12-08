import { NextRequest, NextResponse } from "next/server";
import { bytesToBase64Url, readGmailToken, refreshGmailAccessToken, utf8Base64 } from "../oauth";

function cleanHeader(value: unknown, max: number) { return String(value || "").replace(/[\r\n]+/g, " ").trim().slice(0, max); }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character]!)); }

export async function POST(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const refreshToken = await readGmailToken(request, user);
    if (!refreshToken) return NextResponse.json({ error: "Connect Gmail before creating the email draft.", reconnect: true }, { status: 401 });
    const body = await request.json() as any, to = cleanHeader(body.to, 254), subject = cleanHeader(body.subject, 500), message = String(body.body || "").trim().slice(0, 4000), flyerBase64 = String(body.flyerBase64 || "").replace(/^data:image\/png;base64,/, "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !message || !/^[A-Za-z0-9+/=]+$/.test(flyerBase64) || flyerBase64.length > 12_000_000) return NextResponse.json({ error: "The Gmail draft information is incomplete." }, { status: 400 });
    const boundary = `roofmax-related-${crypto.randomUUID()}`, htmlMessage = escapeHtml(message).replace(/\n/g, "<br>"), mime = [
      `To: ${to}`, `Subject: =?UTF-8?B?${utf8Base64(subject)}?=`, "MIME-Version: 1.0", `Content-Type: multipart/related; boundary=\"${boundary}\"`, "", `--${boundary}`,
      "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", utf8Base64(`<div style="font-family:Arial,sans-serif;color:#172016;line-height:1.55;max-width:680px"><p>${htmlMessage}</p><img src="cid:roofmax-oneprice" alt="RoofMax OnePrice digital estimate" style="display:block;width:100%;max-width:680px;height:auto;margin-top:20px"></div>`),
      `--${boundary}`, "Content-Type: image/png; name=\"RoofMax-OnePrice.png\"", "Content-Transfer-Encoding: base64", "Content-ID: <roofmax-oneprice>", "Content-Disposition: inline; filename=\"RoofMax-OnePrice.png\"", "", flyerBase64, `--${boundary}--`, "",
    ].join("\r\n");
    const accessToken = await refreshGmailAccessToken(refreshToken), gmailResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: JSON.stringify({ message: { raw: bytesToBase64Url(mime) } }) }), draft = await gmailResponse.json() as any;
    if (!gmailResponse.ok || !draft.id) return NextResponse.json({ error: "Gmail could not create the draft." }, { status: 502 });
    return NextResponse.json({ draftId: draft.id, messageId: draft.message?.id || "", gmailUrl: `https://mail.google.com/mail/u/0/#drafts${draft.message?.id ? `/${draft.message.id}` : ""}` });
  } catch (error) {
    const reconnect = error instanceof Error && error.message.includes("Connect Gmail again");
    return NextResponse.json({ error: reconnect ? error.message : "Gmail could not create the flyer draft.", reconnect }, { status: reconnect ? 401 : 500 });
  }
}
