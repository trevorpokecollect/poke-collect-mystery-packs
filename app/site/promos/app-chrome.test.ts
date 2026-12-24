// Google sign-in from Facebook's and Instagram's browser on Android opens Chrome (Dec 24 2026): who gets it, and where it goes.
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { appNavTags } from "../shell.server";
import { adMatchFromRequest } from "../marketing/meta-capi.server";
import { appChromeMode, appChromeOn, appChromeTag, awayFor, awayLink, carriedChoice, chromeGoogleLink, withCarriedChoice } from "./app-chrome";

const FB = "Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.0;]";
const IG = "Mozilla/5.0 (Linux; Android 15; SM-S921U; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0 Mobile Safari/537.36 Instagram 400.0.0.0 Android";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/540.0]";
const CHROME = "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";
const req = (ua: string, cookie = "") => new Request("https://cardbit.com/sign-in", { headers: { "user-agent": ua, ...(cookie ? { cookie } : {}) } });
/** Runs the <head> tag in a browser at this address: what <html> carries, and the cookie it wrote. */
const run = (env: Record<string, string>, search = "", cookie = "") => {
  const dataset: Record<string, string> = {}, wrote: string[] = [];
  const code = /<script>([\s\S]*)<\/script>/.exec(appChromeTag(env))?.[1];
  const document = { documentElement: { dataset }, get cookie() { return cookie; }, set cookie(v: string) { wrote.push(v); cookie = /max-age=0/.test(v) ? "" : v.split(";")[0]; } };
  if (code) vm.runInNewContext(code, { document, location: { search } });
  return [dataset.ac, wrote.length];
};

describe("switch", () => {
  it("is off for customers until SITE_APP_CHROME=on", () => {
    expect([appChromeMode({}), appChromeMode({ SITE_APP_CHROME: " On " }), appChromeMode({ SITE_APP_CHROME: "off" })]).toEqual(["staff", "on", "off"]);
    expect(run({})).toEqual([undefined, 0]);
    expect(run({}, "?open-chrome=10")).toEqual([undefined, 0]);
    expect(appChromeOn(req(FB), {})).toBe(false);
  });
  it("a device that opened ?open-chrome=1 keeps it until ?open-chrome=0", () => {
    expect(run({}, "?utm_source=fb&open-chrome=1")).toEqual(["1", 1]);
    expect(run({}, "", "a=1; cb_chrome=1")).toEqual(["1", 0]);
    expect(run({}, "?open-chrome=0", "cb_chrome=1")).toEqual([undefined, 1]);
    expect(appChromeOn(req(FB, "cb_chrome=1"), {})).toBe(true);
    expect(run({ SITE_APP_CHROME: "off" }, "?open-chrome=1", "cb_chrome=1")).toEqual([undefined, 0]);
  });
  it("on: only Facebook's and Instagram's browsers on Android", () => {
    const on = { SITE_APP_CHROME: "on" };
    expect([FB, IG, IPHONE, CHROME, FB + " CardbitApp/0.6.0"].map((ua) => appChromeOn(req(ua), on))).toEqual([true, true, false, false, false]);
    expect(run(on)).toEqual(["1", 0]);
  });
  it("is set in <head> ahead of the scripts that read it", () => {
    const head = appNavTags();
    expect(head.indexOf("dataset.ac")).toBeGreaterThan(-1);
    expect(head.indexOf("dataset.ac")).toBeLessThan(head.indexOf("cardbit-site-appnav.js"));
  });
});

describe("the address", () => {
  it("opens Chrome, and falls back to the same sign-in in the app", () => {
    const link = chromeGoogleLink("https://cardbit.com", "/packs?free-pack=1&utm_source=fb");
    expect(link).toMatch(/^intent:\/\/cardbit\.com\/auth\/google\/app\?return_to=%2Fpacks%3Ffree-pack%3D1%26utm_source%3Dfb#Intent;scheme=https;package=com\.android\.chrome;S\.browser_fallback_url=[^;]+;end$/);
    expect(decodeURIComponent(/fallback_url=([^;]+)/.exec(link)![1])).toBe("https://cardbit.com/auth/google?return_to=%2Fpacks%3Ffree-pack%3D1%26utm_source%3Dfb");
  });
});

describe("the free pack page's button", () => {
  const IPHONE_IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 Instagram 421.1.0 (iPhone16,1; iOS 26_3)";
  const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.3 Mobile/15E148 Safari/604.1";
  const all = (env: Record<string, string>, trying = false) => [FB, IG, IPHONE, IPHONE_IG, CHROME, SAFARI, IPHONE + " CardbitApp/0.6.0"].map((ua) => awayFor(req(ua), trying, env));
  it("Android follows SITE_APP_CHROME; an iPhone stays put for customers until SITE_APP_SAFARI=on", () => {
    expect(all({})).toEqual([null, null, null, null, null, null, null]);
    expect(all({ SITE_APP_CHROME: "on" })).toEqual(["chrome", "chrome", null, null, null, null, null]);
    expect(all({ SITE_APP_CHROME: "on", SITE_APP_SAFARI: "on" })).toEqual(["chrome", "chrome", "safari", "browser", null, null, null]);
  });
  it("opened to try it: every app browser, unless its switch is off", () => {
    expect(all({}, true)).toEqual(["chrome", "chrome", "safari", "browser", null, null, null]);
    expect(all({ SITE_APP_CHROME: "off", SITE_APP_SAFARI: "off" }, true)).toEqual([null, null, null, null, null, null, null]);
  });
  it("uses each app's own way out", () => {
    const url = "https://cardbit.com/sign-in/app?return_to=%2Fpacks";
    expect(awayLink("safari", url)).toBe("x-safari-https://cardbit.com/sign-in/app?return_to=%2Fpacks");
    expect(awayLink("browser", url)).toBe(`instagram://extbrowser/?url=${encodeURIComponent(url)}`);
    expect(awayLink("chrome", url)).toContain("S.browser_fallback_url=https%3A%2F%2Fcardbit.com%2Fsign-in%2Fapp");
  });
});

describe("the ad cookie choice that comes along", () => {
  const now = 1798146000000, click = "IwAR" + "x".repeat(60);
  const go = (cc: string, headers: Record<string, string> = {}, path = "/auth/google/app") =>
    new Request(`https://cardbit.com${path}?return_to=${encodeURIComponent(`/packs?free-pack=1&fbclid=${click}&utm_source=meta`)}&age=1${cc}`, { headers });

  it("keeps a yes, with the ad click's id for the sign-up report", () => {
    const [consent, fbc, ...rest] = carriedChoice(go(`&cc=1-${now - 5000}`), now);
    expect(consent).toBe("cb_consent=granted; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
    expect(fbc).toBe(`_fbc=fb.1.${now - 5000}.${click}; Path=/; Max-Age=7776000; SameSite=Lax; Secure`);
    expect(rest).toEqual([]);
    const back = new Request("https://cardbit.com/auth/google/callback", { headers: { cookie: [consent, fbc].map((c) => c.split(";")[0]).join("; ") } });
    expect(adMatchFromRequest(back)).toEqual({ fbc: `fb.1.${now - 5000}.${click}` });
  });
  it("keeps a no, and sets nothing else", () => {
    expect(carriedChoice(go(`&cc=0-${now}`), now)).toEqual(["cb_consent=denied; Path=/; Max-Age=31536000; SameSite=Lax; Secure"]);
  });
  it("never decides for anyone: no choice made, an old link, a choice made here, or a privacy signal", () => {
    for (const cc of ["", "&cc=1", "&cc=2-" + now, `&cc=1-${now - 31 * 60_000}`, `&cc=1-${now + 31 * 60_000}`]) expect(carriedChoice(go(cc), now), cc).toEqual([]);
    expect(carriedChoice(go(`&cc=1-${now}`, { cookie: "x=1; cb_consent=denied" }), now)).toEqual([]);
    expect(carriedChoice(go(`&cc=1-${now}`, { "sec-gpc": "1" }), now)).toEqual([]);
  });
  it("adds to the page's own cookies instead of replacing them", () => {
    const res = withCarriedChoice(go(`&cc=0-${Date.now()}`), new Response(null, { status: 303, headers: { Location: "https://accounts.google.com/x", "Set-Cookie": "cb_oauth=1" } }));
    expect([res.status, res.headers.get("location"), res.headers.getSetCookie().length]).toEqual([303, "https://accounts.google.com/x", 2]);
    const plain = new Response("x");
    expect(withCarriedChoice(go(""), plain)).toBe(plain);
  });
});
