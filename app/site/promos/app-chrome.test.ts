// Google sign-in from Facebook's and Instagram's browser on Android opens Chrome (Dec 24 2026): who gets it, and where it goes.
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { appNavTags } from "../shell.server";
import { appChromeMode, appChromeOn, appChromeTag, chromeGoogleLink } from "./app-chrome";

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
