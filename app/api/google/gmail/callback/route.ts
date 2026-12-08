import { NextRequest, NextResponse } from "next/server";
import { GMAIL_STATE_COOKIE, GMAIL_TOKEN_COOKIE, encryptGmailToken, getGmailConfig } from "../oauth";

function resultPage(title: string, message: string, success = false) {
  const color = success ? "#315d20" : "#a13e2b";
  return new NextResponse(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head><body style="font-family:Arial,sans-serif;background:#f5f7f2;padding:50px;color:#172016"><main style="max-width:560px;margin:auto;background:white;padding:30px;border-radius:16px;border:1px solid #dfe6dc"><h1 style="color:${color};font-size:24px">${title}</h1><p style="line-height:1.6">${message}</p>${success ? "<p>You can close this window, return to RoofMax, and click <b>Send Email</b> again.</p><script>setTimeout(()=>window.close(),2500)</script>" : ""}</main></body></html>`, { status: success ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8" } });
}

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return resultPage("Gmail connection failed", "RoofMax authentication is required.");
  const state = request.nextUrl.searchParams.get("state"), savedState = request.cookies.get(GMAIL_STATE_COOKIE)?.value, code = request.nextUrl.searchParams.get("code"), oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError) return resultPage("Gmail connection canceled", "Google authorization was not completed.");
  if (!state || !savedState || state !== savedState || !code) return resultPage("Gmail connection failed", "The secure authorization response could not be verified. Please try Connect Gmail again.");
  try {
    const { clientId, clientSecret, redirectUri } = getGmailConfig();
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }) });
    const token = await tokenResponse.json() as any;
    if (!tokenResponse.ok || !token.refresh_token) return resultPage("Gmail connection incomplete", "Google did not return long-term draft permission. Please reconnect and approve Gmail draft access.");
    const response = resultPage("Gmail connected", "RoofMax can now create reviewable Gmail drafts with the OnePrice flyer displayed inline.", true);
    response.cookies.set(GMAIL_TOKEN_COOKIE, await encryptGmailToken({ refreshToken: String(token.refresh_token), userId: user }), { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google/gmail", maxAge: 60 * 60 * 24 * 180 });
    response.cookies.set(GMAIL_STATE_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google/gmail", maxAge: 0 });
    return response;
  } catch { return resultPage("Gmail connection failed", "Google authorization could not be completed. Please try again."); }
}
