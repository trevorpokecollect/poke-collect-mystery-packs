import { describe, expect, it } from "vitest";
import { defaultGeoLookup, geoFromIpinfo, isAnonymous } from "./region.server";

describe("ipinfo anonymity", () => {
  it("Plus lookup: VPN, proxy, Tor block; Private Relay alone does not", () => {
    expect(isAnonymous({ is_anonymous: true, anonymous: { name: "NordVPN", is_vpn: true } })).toBe(true);
    expect(isAnonymous({ is_anonymous: true, anonymous: { is_proxy: true } })).toBe(true);
    expect(isAnonymous({ is_anonymous: true, anonymous: { is_tor: true } })).toBe(true);
    expect(isAnonymous({ is_anonymous: true, anonymous: { name: "iCloud Private Relay", is_relay: true } })).toBe(false);
    expect(isAnonymous({ is_anonymous: false, anonymous: { is_vpn: false, is_proxy: false, is_tor: false, is_relay: false } })).toBe(false);
  });
  it("is_anonymous or a named service with no kind still blocks", () => {
    expect(isAnonymous({ is_anonymous: true, anonymous: { is_vpn: false, is_proxy: false, is_tor: false, is_relay: false } })).toBe(true);
    expect(isAnonymous({ privacy: { vpn: false, proxy: false, tor: false, relay: false, service: "Opera Free VPN Proxy" } })).toBe(true);
    expect(isAnonymous({ privacy: { vpn: false, proxy: false, tor: false, relay: false, service: "" } })).toBe(false);
    expect(isAnonymous({ privacy: { relay: true, service: "iCloud Private Relay" } })).toBe(false);
  });
  it("Core: only is_anonymous", () => {
    expect(isAnonymous({ is_anonymous: true })).toBe(true);
    expect(isAnonymous({ is_anonymous: false })).toBe(false);
  });
  it("reads geo from the lookup shape and the legacy shape", () => {
    expect(geoFromIpinfo({ geo: { country_code: "US", region: "Virginia", region_code: "VA" }, is_anonymous: true, anonymous: { name: "Opera VPN", is_vpn: true } })).toEqual({ country: "US", region: "VA", anonymous: true });
    expect(geoFromIpinfo({ country: "US", region: "Utah", privacy: { vpn: false } })).toEqual({ country: "US", region: "UT", anonymous: false });
    expect(geoFromIpinfo({ geo: { country_code: "CA", region: "Ontario" } })).toEqual({ country: "CA", region: null, anonymous: false });
    expect(geoFromIpinfo({})).toBeNull();
  });
  it("uses api.ipinfo.io/lookup first and falls back to the legacy endpoint", async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(String(url).split("?")[0]);
      if (String(url).includes("api.ipinfo.io")) return new Response("nope", { status: 403 });
      return new Response(JSON.stringify({ country: "US", region: "Virginia", privacy: { vpn: true } }));
    }) as typeof fetch;
    const geo = defaultGeoLookup({ CARDBIT_SITE_IPINFO_TOKEN: "t" } as NodeJS.ProcessEnv, fetcher)!;
    expect(await geo("198.51.100.7")).toEqual({ country: "US", region: "VA", anonymous: true });
    expect(urls).toEqual(["https://api.ipinfo.io/lookup/198.51.100.7", "https://ipinfo.io/198.51.100.7"]);
  });
  it("a failed lookup returns null (does not block)", async () => {
    const fetcher = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    const geo = defaultGeoLookup({ CARDBIT_SITE_IPINFO_TOKEN: "t" } as NodeJS.ProcessEnv, fetcher)!;
    expect(await geo("198.51.100.8")).toBeNull();
  });
});
