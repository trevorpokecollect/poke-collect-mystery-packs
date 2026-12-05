import { createHash } from "node:crypto";
import type { SiteTopup } from "@prisma/client";

/**
 * Meta Conversions API: the server sends the same Purchase the browser pixel sends, with the same event ID
 * (the top-up id), so Meta counts it once and still sees purchases the browser missed (ad blockers, Safari,
 * buyers who never reach the Cardbits Added page). Trevor, Dec 5 2026.
 *
 * Only for buyers who accepted ad cookies: checkout saves `adMatch` only when cb_consent=granted and the
 * browser sends no Global Privacy Control signal. No name, email, phone or address is sent; the account id
 * goes as a SHA-256 hash (external_id), as Meta requires for matching keys.
 * Off unless CARDBIT_SITE_META_CAPI_TOKEN and CARDBIT_SITE_META_PIXEL_ID are set.
 */

export type AdMatch = { fbp?: string; fbc?: string };

const FBP = /^fb\.\d\.\d{10,13}\.\d{5,25}$/;
const FBC = /^fb\.\d\.\d{10,13}\.[A-Za-z0-9_-]{10,500}$/;

const cookie = (header: string, name: string) => {
  const m = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return null; }
};

/** What checkout saves on the top-up: null unless the buyer opted in to ad cookies. */
export function adMatchFromRequest(request: Request): AdMatch | null {
  const header = request.headers.get("cookie") || "";
  if (cookie(header, "cb_consent") !== "granted") return null;
  if (request.headers.get("sec-gpc") === "1") return null;
  const fbp = cookie(header, "_fbp");
  const fbc = cookie(header, "_fbc");
  return {
    ...(fbp && FBP.test(fbp) ? { fbp } : {}),
    ...(fbc && FBC.test(fbc) ? { fbc } : {}),
  };
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export function metaCapiConfig(env: NodeJS.ProcessEnv = process.env) {
  const pixel = (env.CARDBIT_SITE_META_PIXEL_ID || "").trim();
  const token = (env.CARDBIT_SITE_META_CAPI_TOKEN || "").trim();
  if (!/^\d{6,20}$/.test(pixel) || token.length < 20) return null;
  const version = /^v\d{2}\.\d$/.test(env.CARDBIT_SITE_META_API_VERSION || "") ? env.CARDBIT_SITE_META_API_VERSION! : "v26.0";
  const testCode = (env.CARDBIT_SITE_META_TEST_EVENT_CODE || "").trim();
  return { pixel, token, version, testCode: /^TEST\w{2,20}$/.test(testCode) ? testCode : "" };
}

/** The Graph API request body for one credited top-up, or null when it must not be sent. */
export function purchasePayload(t: Pick<SiteTopup, "id" | "customerId" | "cents" | "kind" | "ip" | "userAgent" | "adMatch" | "updatedAt">, now = new Date()) {
  if (t.kind !== "CARDBITS") return null;
  const m = t.adMatch as AdMatch | null;
  if (!m || typeof m !== "object") return null; // no ad consent at checkout
  const user_data: Record<string, unknown> = { external_id: [sha256(t.customerId)] };
  if (t.ip) user_data.client_ip_address = t.ip;
  if (t.userAgent) user_data.client_user_agent = t.userAgent;
  if (m.fbp) user_data.fbp = m.fbp;
  if (m.fbc) user_data.fbc = m.fbc;
  return {
    event_name: "Purchase",
    event_time: Math.floor(now.getTime() / 1000),
    event_id: t.id, // same as the browser pixel's eventID: Meta keeps one
    action_source: "website",
    event_source_url: "https://cardbit.com/checkout/cardbits/return",
    user_data,
    custom_data: { value: t.cents / 100, currency: "USD", content_type: "product", content_name: "Cardbits", order_id: t.id },
  };
}

/** Send one Purchase. Never throws: ad measurement must not affect crediting. Returns a short result. */
export async function sendMetaPurchase(t: Parameters<typeof purchasePayload>[0], deps: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv } = {}) {
  const cfg = metaCapiConfig(deps.env);
  if (!cfg) return "off";
  const event = purchasePayload(t);
  if (!event) return "skipped";
  const body: Record<string, unknown> = { data: [event], access_token: cfg.token };
  if (cfg.testCode) body.test_event_code = cfg.testCode;
  try {
    const res = await (deps.fetch ?? fetch)(`https://graph.facebook.com/${cfg.version}/${cfg.pixel}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error("[site] meta capi purchase failed", t.id, res.status, (await res.text().catch(() => "")).slice(0, 300));
      return `error:${res.status}`;
    }
    return "sent";
  } catch (e) {
    console.error("[site] meta capi purchase error", t.id, e instanceof Error ? e.message : e);
    return "error";
  }
}
