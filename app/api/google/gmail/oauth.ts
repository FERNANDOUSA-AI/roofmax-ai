import { env } from "cloudflare:workers";
import { NextRequest } from "next/server";

export const GMAIL_TOKEN_COOKIE = "roofmax_gmail_token";
export const GMAIL_STATE_COOKIE = "roofmax_gmail_state";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.compose";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64UrlEncode(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded), bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function gmailEnv() {
  const values = env as any;
  const clientId = String(values.GOOGLE_GMAIL_CLIENT_ID || ""), clientSecret = String(values.GOOGLE_GMAIL_CLIENT_SECRET || ""), redirectUri = String(values.GOOGLE_GMAIL_REDIRECT_URI || ""), encryptionKey = String(values.GMAIL_TOKEN_ENCRYPTION_KEY || "");
  if (!clientId || !clientSecret || !redirectUri || !encryptionKey) throw new Error("Gmail integration is not configured.");
  return { clientId, clientSecret, redirectUri, encryptionKey };
}

async function cryptoKey() {
  const { encryptionKey } = gmailEnv(), raw = base64UrlDecode(encryptionKey);
  if (raw.length !== 32) throw new Error("Gmail token encryption is misconfigured.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export function getGmailConfig() { return gmailEnv(); }

export async function encryptGmailToken(payload: { refreshToken: string; userId: string }) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), textEncoder.encode(JSON.stringify(payload)));
  return `${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(encrypted))}`;
}

export async function readGmailToken(request: NextRequest, userId: string) {
  const value = request.cookies.get(GMAIL_TOKEN_COOKIE)?.value;
  if (!value) return null;
  try {
    const [iv, encrypted] = value.split(".");
    if (!iv || !encrypted) return null;
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64UrlDecode(iv) }, await cryptoKey(), base64UrlDecode(encrypted));
    const payload = JSON.parse(textDecoder.decode(decrypted));
    return payload.userId === userId && payload.refreshToken ? String(payload.refreshToken) : null;
  } catch { return null; }
}

export async function refreshGmailAccessToken(refreshToken: string) {
  const { clientId, clientSecret } = gmailEnv();
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }) });
  const body = await response.json() as any;
  if (!response.ok || !body.access_token) throw new Error("Gmail authorization expired. Connect Gmail again.");
  return String(body.access_token);
}

export function bytesToBase64Url(value: string) {
  return base64UrlEncode(textEncoder.encode(value));
}

export function utf8Base64(value: string) {
  const bytes = textEncoder.encode(value); let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}
