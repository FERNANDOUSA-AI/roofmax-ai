import { NextRequest, NextResponse } from "next/server";
import { GMAIL_SCOPE, GMAIL_STATE_COOKIE, getGmailConfig } from "../oauth";

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const { clientId, redirectUri } = getGmailConfig(), state = crypto.randomUUID();
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: GMAIL_SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state }).toString();
    const response = NextResponse.redirect(url);
    response.cookies.set(GMAIL_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google/gmail", maxAge: 600 });
    return response;
  } catch { return NextResponse.json({ error: "Gmail integration is not configured." }, { status: 503 }); }
}
