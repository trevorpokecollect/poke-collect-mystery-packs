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
  // Gift cards are real money too (Trevor, Dec 6 2026: Meta value optimization learns from every dollar paid).
  if (t.kind !== "CARDBITS" && t.kind !== "GIFT") return null;
  if (!(t.cents > 0)) return null;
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
    custom_data: { value: t.cents / 100, currency: "USD", content_type: "product", content_name: t.kind === "GIFT" ? "Cardbits Gift Card" : "Cardbits", order_id: t.id },
  };
}



/** Stripe metadata keys for a consenting Pack Pass buyer (each value well under Stripe's 500-character limit). */
export function passAdMetadata(request: Request, ip: string | null): Record<string, string> {
  const m = adMatchFromRequest(request);
  if (!m) return {};
  const ua = (request.headers.get("user-agent") || "").slice(0, 300);
  return {
    ad_ok: "1",
    ...(m.fbp ? { ad_fbp: m.fbp } : {}),
    ...(m.fbc ? { ad_fbc: m.fbc.slice(0, 480) } : {}),
    ...(ip ? { ad_ip: ip.slice(0, 64) } : {}),
    ...(ua ? { ad_ua: ua } : {}),
  };
}

/** The first Pack Pass payment as a Purchase (renewals are not ad conversions). Null without ad consent. */
export function passPurchasePayload(
  p: { paymentId: string; customerId: string; cents: number; plan: string; metadata: Record<string, string | undefined> | null | undefined },
  now = new Date(),
) {
  const md = p.metadata ?? {};
  if (md.ad_ok !== "1" || !(p.cents > 0)) return null;
  const user_data: Record<string, unknown> = { external_id: [sha256(p.customerId)] };
  if (md.ad_ip) user_data.client_ip_address = md.ad_ip;
  if (md.ad_ua) user_data.client_user_agent = md.ad_ua;
  if (md.ad_fbp && FBP.test(md.ad_fbp)) user_data.fbp = md.ad_fbp;
  if (md.ad_fbc && FBC.test(md.ad_fbc)) user_data.fbc = md.ad_fbc;
  return {
    event_name: "Purchase",
    event_time: Math.floor(now.getTime() / 1000),
    event_id: p.paymentId,
    action_source: "website",
    event_source_url: "https://cardbit.com/pass",
    user_data,
    custom_data: { value: p.cents / 100, currency: "USD", content_type: "product", content_name: `Pack Pass ${p.plan}`, order_id: p.paymentId },
  };
}

/**
 * A NEW account's first sign-in, as Meta's standard CompleteRegistration (Trevor, Dec 17 2026: Free Pack ads
 * should aim at sign-ups, target about $1 each). Same consent rule as Purchase: only when the visitor accepted ad
 * cookies (cb_consent=granted) and sends no Global Privacy Control signal. No email, name or phone: the account id
 * goes as a SHA-256 hash. event_id "signup:<account id>" so a retry is counted once.
 */
export function signupPayload(
  p: { customerId: string; method?: string | null; ip?: string | null; userAgent?: string | null; adMatch: AdMatch | null },
  now = new Date(),
) {
  if (!p.adMatch) return null;
  if (p.method === "demo" || p.method === "qa") return null;
  const user_data: Record<string, unknown> = { external_id: [sha256(p.customerId)] };
  if (p.ip) user_data.client_ip_address = p.ip;
  if (p.userAgent) user_data.client_user_agent = p.userAgent.slice(0, 300);
  if (p.adMatch.fbp) user_data.fbp = p.adMatch.fbp;
  if (p.adMatch.fbc) user_data.fbc = p.adMatch.fbc;
  return {
    event_name: "CompleteRegistration",
    event_time: Math.floor(now.getTime() / 1000),
    event_id: `signup:${p.customerId}`,
    action_source: "website",
    event_source_url: "https://cardbit.com/sign-in",
    user_data,
    custom_data: { status: "registered", content_name: p.method ? `Sign Up (${p.method})` : "Sign Up" },
  };
}

/** Send one CompleteRegistration. Never throws. */
export async function sendMetaSignup(p: Parameters<typeof signupPayload>[0], deps: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv } = {}) {
  return postEvent(`signup:${p.customerId}`, signupPayload(p), deps);
}

/** Send one Pack Pass Purchase. Never throws. */
export async function sendMetaPassPurchase(p: Parameters<typeof passPurchasePayload>[0], deps: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv } = {}) {
  return postEvent(p.paymentId, passPurchasePayload(p), deps);
}

/**
 * A buyer's first paid top-up, as its own event, so ads can be optimized for NEW payers instead of repeat
 * buyers (Trevor, Dec 13 2026). Same consent rules and matching keys as the Purchase; value = dollars paid.
 * event_id "first:<topup id>" matches the browser pixel's FirstPurchase, so Meta keeps one.
 */
export function firstPurchasePayload(t: Parameters<typeof purchasePayload>[0], now = new Date()) {
  const p = purchasePayload(t, now);
  if (!p) return null;
  return { ...p, event_name: "FirstPurchase", event_id: `first:${t.id}` };
}

/** Is this credited top-up the customer's first paid one? (Only earlier non-pending CARDBITS/GIFT top-ups count.) */
export async function isFirstTopup(
  db: { siteTopup: { count(args: { where: Record<string, unknown> }): Promise<number> } },
  t: Pick<SiteTopup, "id" | "customerId" | "createdAt">,
) {
  const earlier = await db.siteTopup.count({
    where: { customerId: t.customerId, id: { not: t.id }, status: { not: "PENDING" }, kind: { in: ["CARDBITS", "GIFT"] }, cents: { gt: 0 }, createdAt: { lt: t.createdAt } },
  });
  return earlier === 0;
}

/** Send one Purchase (plus FirstPurchase when `first`). Never throws: ad measurement must not affect crediting. Returns a short result. */
export async function sendMetaPurchase(t: Parameters<typeof purchasePayload>[0], deps: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv; first?: boolean } = {}) {
  const purchase = purchasePayload(t);
  const first = deps.first ? firstPurchasePayload(t) : null;
  return postEvents(t.id, purchase ? (first ? [purchase, first] : [purchase]) : [], deps);
}

async function postEvent(id: string, event: Record<string, unknown> | null, deps: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv }) {
  return postEvents(id, event ? [event] : [], deps);
}

async function postEvents(id: string, events: Record<string, unknown>[], deps: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv }) {
  const cfg = metaCapiConfig(deps.env);
  if (!cfg) return "off";
  if (!events.length) return "skipped";
  const body: Record<string, unknown> = { data: events, access_token: cfg.token };
  if (cfg.testCode) body.test_event_code = cfg.testCode;
  try {
    const res = await (deps.fetch ?? fetch)(`https://graph.facebook.com/${cfg.version}/${cfg.pixel}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error("[site] meta capi purchase failed", id, res.status, (await res.text().catch(() => "")).slice(0, 300));
      return `error:${res.status}`;
    }
    return "sent";
  } catch (e) {
    console.error("[site] meta capi purchase error", id, e instanceof Error ? e.message : e);
    return "error";
  }
}
