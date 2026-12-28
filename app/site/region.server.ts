// Where Cardbit may sell and ship. One check, used by top-ups, pack purchases and shipping.
// Published policy: US only, never HI, ID, NV, UT or WA (AL, MN and NY reopened Dec 2 2026, Trevor). The billing address, the
// delivery address (when there is one) and the request IP must all pass, checked on the server.

import { staffEmails } from "./shipping/staff.server";

export const EXCLUDED_STATES = ["HI", "ID", "NV", "UT", "WA"] as const;

export const US_STATES = new Set([
  "AK", "AL", "AR", "AZ", "CA", "CO", "CT", "DC", "DE", "FL", "GA", "HI", "IA", "ID", "IL", "IN",
  "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "MS", "MT", "NC", "ND", "NE", "NH", "NJ",
  "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WA",
  "WI", "WV", "WY",
]);

export type RegionAction = "topup" | "pack_purchase" | "shipping";

/** anonymous: the connection is a VPN, proxy or Tor exit (ipinfo is_anonymous / privacy flags). */
export type GeoResult = { country: string; region?: string | null; anonymous?: boolean; network?: string | null } | null;

/** IP → country/state. Return null when unknown. Injected so tests and providers can swap. */
export type GeoLookup = (ip: string) => Promise<GeoResult>;

export class RegionBlocked extends Error {
  constructor(
    public code: "NOT_US" | "EXCLUDED_STATE" | "UNKNOWN_STATE" | "IP_NOT_US" | "IP_EXCLUDED_STATE" | "IP_ANONYMOUS",
    public source: "billing" | "shipping" | "ip",
    message: string,
  ) {
    super(message);
    this.name = "RegionBlocked";
  }
}

export type RegionInput = {
  action: RegionAction;
  billing?: { country?: string | null; state?: string | null } | null;
  shipping?: { country?: string | null; state?: string | null } | null;
  ip?: string | null;
};

/** The carrier placed the ZIP code in a different state from the one typed. */
export function zipStateMismatch(typed: string, carrier: string) {
  return new RegionBlocked("UNKNOWN_STATE", "shipping", `That ZIP code is in ${carrier}, not ${typed}. Check the state and ZIP code.`);
}

/** Asked only when the connection is in an excluded state: true = this account has proved it is elsewhere (region-proof.server.ts). */
export type RegionProof = (ipState: string) => Promise<boolean>;

export type RegionResult = { ipChecked: boolean; ipRegion: string | null };

const norm = (v?: string | null) => (v ?? "").trim().toUpperCase();

const customerMessage =
  "Cardbit isn't available in your state yet. We can only sell and ship to US addresses outside HI, ID, NV, UT and WA.";

function checkAddress(source: "billing" | "shipping", addr: { country?: string | null; state?: string | null }) {
  const country = norm(addr.country);
  const state = norm(addr.state);
  if (country !== "US") throw new RegionBlocked("NOT_US", source, customerMessage);
  if (!US_STATES.has(state)) throw new RegionBlocked("UNKNOWN_STATE", source, "Enter a valid US state.");
  if ((EXCLUDED_STATES as readonly string[]).includes(state))
    throw new RegionBlocked("EXCLUDED_STATE", source, customerMessage);
}

/**
 * Throws RegionBlocked unless every supplied location is allowed.
 * Billing is required for every action; shipping is required for "shipping".
 * IP: checked when a lookup is configured. A lookup that knows the country but not the state
 * still blocks non-US IPs. A lookup failure or unknown IP does not block (addresses still must pass);
 * callers get ipChecked=false so the fraud guard can log it.
 * Top-ups (and Club, which uses "topup") also refuse VPN, proxy and Tor connections (Trevor 2026-11-25),
 * because a VPN shows its own state instead of the customer's.
 * `proof` can let a connection in an excluded state through for an account with a delivered order; nothing else is skipped.
 */
export async function assertAllowedRegion(input: RegionInput, geo?: GeoLookup | null, proof?: RegionProof): Promise<RegionResult> {
  if (!input.billing) throw new RegionBlocked("UNKNOWN_STATE", "billing", "Enter your billing address.");
  checkAddress("billing", input.billing);
  if (input.action === "shipping") {
    if (!input.shipping) throw new RegionBlocked("UNKNOWN_STATE", "shipping", "Enter the delivery address.");
    checkAddress("shipping", input.shipping);
  } else if (input.shipping) {
    checkAddress("shipping", input.shipping);
  }

  const ip = (input.ip ?? "").trim();
  if (!geo || !ip || isPrivateIp(ip)) return { ipChecked: false, ipRegion: null };
  let found: GeoResult = null;
  try {
    found = await geo(ip);
  } catch {
    return { ipChecked: false, ipRegion: null };
  }
  if (!found || !found.country) return { ipChecked: false, ipRegion: null };
  // Trevor, Dec 6 2026: phone carriers and home ISPs that ipinfo flags as anonymous (his own iPhone on a carrier network
  // was refused) can top up, like the Welcome Pack spin. VPN servers, hosting and business networks are still refused,
  // and the US + state checks below still apply. One log line per decision so false blocks can be measured.
  if (input.action === "topup" && found.anonymous) {
    if (!homeNetwork(found.network)) {
      console.warn(`[topup-region] refused IP_ANONYMOUS country=${found.country} region=${found.region ?? "?"} net=${maskIp(ip)} isp="${found.network ?? "?"}"`);
      throw new RegionBlocked(
        "IP_ANONYMOUS",
        "ip",
        "It looks like you're using a VPN or proxy. Turn it off and try again, so we can confirm you're in a state where Cardbit is available.",
      );
    }
    console.info(`[topup-region] allowed anonymous-flag on home network net=${maskIp(ip)} isp="${found.network ?? "?"}"`);
  }
  if (norm(found.country) !== "US") throw new RegionBlocked("IP_NOT_US", "ip", customerMessage);
  const region = norm(found.region);
  if ((EXCLUDED_STATES as readonly string[]).includes(region) && !(proof && (await proof(region))))
    throw new RegionBlocked(
      "IP_EXCLUDED_STATE",
      "ip",
      `Your internet connection looks like it's in ${region}, where Cardbit isn't available yet. We can only sell and ship to customers outside HI, ID, NV, UT and WA.`,
    );
  return { ipChecked: true, ipRegion: region || null };
}

export function isPrivateIp(ip: string) {
  return (
    ip === "::1" ||
    ip.startsWith("127.") ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80")
  );
}

/**
 * The visitor's IP. Railway's edge sets X-Real-IP to the address that actually connected; the
 * left-most X-Forwarded-For entry is whatever the client sent, so it is only a fallback for local
 * runs with no edge in front.
 */
export function clientIp(request: Request): string | null {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const first = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/**
 * Default lookup: ipinfo.io when CARDBIT_SITE_IPINFO_TOKEN is set, otherwise none (IP not checked).
 * Asks the current lookup API first (api.ipinfo.io/lookup: `geo` + `anonymous` on Plus, `is_anonymous`
 * on Core) and falls back to the legacy ipinfo.io/{ip} shape (`privacy`) if that call fails.
 * Results are cached in memory for an hour.
 */
const cache = new Map<string, { at: number; value: GeoResult }>();
export function defaultGeoLookup(env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): GeoLookup | null {
  const token = env.CARDBIT_SITE_IPINFO_TOKEN;
  if (!token) return null;
  const get = async (url: string): Promise<IpinfoBody | null> => {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(3000) });
      return res.ok ? ((await res.json()) as IpinfoBody) : null;
    } catch {
      return null;
    }
  };
  return async (ip) => {
    const hit = cache.get(ip);
    if (hit && Date.now() - hit.at < 3_600_000) return hit.value;
    const q = `${encodeURIComponent(ip)}?token=${encodeURIComponent(token)}`;
    const body = (await get(`https://api.ipinfo.io/lookup/${q}`)) ?? (await get(`https://ipinfo.io/${q}`));
    if (!body) return null;
    const value = geoFromIpinfo(body);
    cache.set(ip, { at: Date.now(), value });
    return value;
  };
}

export function geoFromIpinfo(body: IpinfoBody): GeoResult {
  const country = body.geo?.country_code ?? body.country;
  if (!country) return null;
  const region = country === "US" ? stateCode(body.geo?.region_code) ?? stateCode(body.geo?.region ?? body.region) : null;
  const network = [body.as?.asn, body.as?.name ?? body.org, body.as?.type].filter(Boolean).join(" ") || null;
  return { country, region, anonymous: isAnonymous(body), ...(network ? { network } : {}) };
}

export type IpinfoBody = {
  country?: string;
  org?: string;
  as?: { asn?: string; name?: string; type?: string };
  region?: string;
  geo?: { country_code?: string; region?: string; region_code?: string };
  is_anonymous?: boolean;
  privacy?: { vpn?: boolean; proxy?: boolean; tor?: boolean; relay?: boolean; service?: string };
  anonymous?: { name?: string; is_vpn?: boolean; is_proxy?: boolean; is_tor?: boolean; is_relay?: boolean };
};

/**
 * VPN, proxy or Tor. Core plan sends only is_anonymous; Plus/Max (and the privacy add-on) say which
 * kind, and then iCloud Private Relay alone (which keeps the customer's real region) is not counted.
 * A named anonymizer service, or is_anonymous with no kind that explains it, counts too (Dec 4 2026:
 * an Opera Free VPN address passed when only the vpn/proxy/tor flags were read).
 */
export function isAnonymous(b: IpinfoBody): boolean {
  const a = b.anonymous;
  if (a) {
    if (a.is_vpn || a.is_proxy || a.is_tor) return true;
    if (a.is_relay) return false;
    return b.is_anonymous === true || Boolean(a.name?.trim());
  }
  const p = b.privacy;
  if (p) {
    if (p.vpn || p.proxy || p.tor) return true;
    if (p.relay) return false;
    return b.is_anonymous === true || Boolean(p.service?.trim());
  }
  return b.is_anonymous === true;
}

const STATE_NAMES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
  connecticut: "CT", delaware: "DE", "district of columbia": "DC", "washington, d.c.": "DC", florida: "FL",
  georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS",
  kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI",
  minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC",
  "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
export function stateCode(name?: string | null): string | null {
  if (!name) return null;
  const n = name.trim();
  if (/^[A-Za-z]{2}$/.test(n)) return n.toUpperCase();
  return STATE_NAMES[n.toLowerCase()] ?? null;
}

/**
 * The IP lookup for a paid action by this customer. Staff test accounts (SITE_STAFF_EMAILS) skip only
 * the connection check, so the team can test from the Madison, AL office; billing and delivery
 * addresses are still checked for everyone.
 */
export function geoLookupFor(email: string | null | undefined, env: NodeJS.ProcessEnv = process.env): GeoLookup | null {
  if (email && staffEmails(env).has(email.trim().toLowerCase())) return null;
  return defaultGeoLookup(env);
}

/**
 * Free Welcome Pack (Dec 5 2026): no billing address exists, so only the connection is checked. Same rules as a top-up:
 * no VPN, proxy or Tor (also stops one person rotating connections for extra free packs), US only, not an excluded state.
 * A lookup failure lets it through, like top-ups; staff accounts skip it (geoLookupFor returns null).
 */
export async function assertWelcomeRegion(ip: string | null, geo?: GeoLookup | null) {
  const addr = (ip ?? "").trim();
  if (!geo || !addr || isPrivateIp(addr)) return;
  let found: GeoResult = null;
  try {
    found = await geo(addr);
  } catch {
    return;
  }
  if (!found || !found.country) return;
  // One line per refusal so false blocks can be measured (network = ISP/ASN from ipinfo; the IP is cut to its /24 or /48).
  const refuse = (e: RegionBlocked) => {
    console.warn(`[welcome-region] refused ${e.code} country=${found!.country} region=${found!.region ?? "?"} net=${maskIp(addr)} isp="${found!.network ?? "?"}"`);
    return e;
  };
  // Trevor, Dec 6 2026: home and mobile internet that ipinfo flags as anonymous (overnight: Charter, Hunter, Allo
  // households retrying 5-9 times) can still spin. Only VPN servers and hosting networks are refused here; the US and
  // state checks still apply, and one-per-connection + one-phone-per-account still stop extra accounts. Top-ups keep the
  // full VPN check.
  if (found.anonymous && !homeNetwork(found.network))
    throw refuse(new RegionBlocked("IP_ANONYMOUS", "ip", "It looks like you're using a VPN or proxy. Turn it off and try again to open your Welcome Pack."));
  if (found.anonymous) console.info(`[welcome-region] allowed anonymous-flag on home network net=${maskIp(addr)} isp="${found.network ?? "?"}"`);
  if (norm(found.country) !== "US") throw refuse(new RegionBlocked("IP_NOT_US", "ip", customerMessage));
  const region = norm(found.region);
  if ((EXCLUDED_STATES as readonly string[]).includes(region))
    throw refuse(new RegionBlocked("IP_EXCLUDED_STATE", "ip", `Your internet connection looks like it's in ${region}, where Cardbit isn't available yet. The Welcome Pack isn't offered in HI, ID, NV, UT or WA.`));
}

/** A consumer ISP or mobile carrier (ipinfo as.type "isp", the last word of `network`), not a VPN, hosting or business network. */
export function homeNetwork(network: string | null | undefined) {
  return /\sisp$/i.test(String(network ?? "").trim());
}

/** 203.0.113.7 -> 203.0.113.x; IPv6 keeps the first three groups. */
export function maskIp(ip: string) {
  if (ip.includes(":")) return `${ip.split(":").slice(0, 3).join(":")}::/48`;
  return ip.replace(/\.\d+$/, ".x");
}
