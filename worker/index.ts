/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

/**
 * Identity translation — ChatGPT Sites headers → Cloudflare Access.
 *
 * On Sites, the platform injected `oai-authenticated-user-*` headers and the
 * app reads identity from them (every API route reads
 * `oai-authenticated-user-id`; app/chatgpt-auth.ts also reads the email and
 * full-name headers). On Cloudflare there is no Sites platform. Instead,
 * Cloudflare Access authenticates the visitor at the edge and injects its
 * own identity headers:
 *   - `Cf-Access-Jwt-Assertion` — the signed Access JWT (email/name claims)
 *   - `cf-access-authenticated-user-email` — the authenticated email
 *
 * This worker translates the Access identity into the oai-* headers the app
 * already expects, so no app code changes. The stable user id is the
 * lowercased authenticated email: the same person always maps to the same
 * id, which is what the CRM stores in `created_by`.
 *
 * Requests with no Access identity pass through untouched: public routes
 * (e.g. /api/analyze without a propertyId) keep working, and the app itself
 * still answers 401 "Authentication required." on identity-gated routes.
 *
 * Local development: no Access sits in front of `npm run dev`, so no
 * translation happens locally. To exercise signed-in behavior, send the
 * headers the app reads directly, e.g.:
 *   curl -H "oai-authenticated-user-id: info@roofmaxusa.com" \
 *        -H "oai-authenticated-user-email: info@roofmaxusa.com" \
 *        http://localhost:5173/api/scouting/maps-config
 * Any stable string works as the local user id; using the email keeps local
 * records consistent with production's email-derived ids.
 */
const ACCESS_JWT_HEADER = "cf-access-jwt-assertion";
const ACCESS_EMAIL_HEADER = "cf-access-authenticated-user-email";
const USER_ID_HEADER = "oai-authenticated-user-id";
const USER_EMAIL_HEADER = "oai-authenticated-user-email";
const USER_FULL_NAME_HEADER = "oai-authenticated-user-full-name";
const USER_FULL_NAME_ENCODING_HEADER =
  "oai-authenticated-user-full-name-encoding";

type AccessIdentity = { email: string; name: string | null };

function accessIdentityFromJwt(token: string): AccessIdentity | null {
  try {
    const payloadSegment = token.split(".")[1];
    if (!payloadSegment) return null;
    const base64 = payloadSegment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "=",
    );
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as {
      email?: unknown;
      name?: unknown;
    };
    if (typeof claims.email !== "string" || !claims.email) return null;
    return {
      email: claims.email,
      name: typeof claims.name === "string" && claims.name ? claims.name : null,
    };
  } catch {
    return null;
  }
}

function withAccessIdentity(request: Request): Request {
  const jwt = request.headers.get(ACCESS_JWT_HEADER);
  const fromJwt = jwt ? accessIdentityFromJwt(jwt) : null;
  const emailHeader = request.headers.get(ACCESS_EMAIL_HEADER);
  const email = (fromJwt?.email ?? emailHeader)?.trim().toLowerCase();
  if (!email) return request;

  const headers = new Headers(request.headers);
  // The id is derived from the Access identity, never copied from an
  // inbound oai-* header: overwrite whatever the client sent.
  headers.set(USER_ID_HEADER, email);
  headers.set(USER_EMAIL_HEADER, email);
  const name = fromJwt?.name;
  if (name) {
    // app/chatgpt-auth.ts expects the Sites contract: a percent-encoded
    // UTF-8 name plus its encoding marker header.
    headers.set(USER_FULL_NAME_HEADER, encodeURIComponent(name));
    headers.set(USER_FULL_NAME_ENCODING_HEADER, "percent-encoded-utf-8");
  } else {
    headers.delete(USER_FULL_NAME_HEADER);
    headers.delete(USER_FULL_NAME_ENCODING_HEADER);
  }
  return new Request(request, { headers });
}


const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(withAccessIdentity(request), env, ctx);
  },
};

export default worker;
