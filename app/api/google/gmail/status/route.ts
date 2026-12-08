import { NextRequest, NextResponse } from "next/server";
import { readGmailToken } from "../oauth";

export async function GET(request: NextRequest) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return NextResponse.json({ connected: false }, { status: 401 });
  return NextResponse.json({ connected: Boolean(await readGmailToken(request, user)) }, { headers: { "Cache-Control": "no-store" } });
}
