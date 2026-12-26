// The free pack page for ad clicks (Dec 24 2026): who sees it, what it draws, and how the two halves are told apart.
import { describe, expect, it } from "vitest";
import { storefrontShell } from "../shell.server";
import { adPackArm, adPackBlock, adPackLanding, adPackMode, adPackPreview, adPackTrying, landingLabel, REEL_FALLBACK, reelOrder } from "./ad-pack";
import { adPackStatsHtml } from "./ad-pack.server";

const AD = "?utm_source=meta&utm_medium=paid_social&utm_campaign=free-pack&fbclid=";
const on = { SITE_AD_PACK: "on" }, half = { SITE_AD_PACK: "half" };
/** Two clicks that fall in different halves. */
const clicks = Array.from({ length: 40 }, (_, i) => `${AD}click-${i}`), pageClick = clicks.find((c) => adPackArm(c, null, half) === "page")!, homeClick = clicks.find((c) => adPackArm(c, null, half) === "home")!;

describe("who sees it", () => {
  it("is off for customers until the switch is turned", () => {
    expect([adPackMode({}), adPackMode({ SITE_AD_PACK: " Half " }), adPackMode(on), adPackMode({ SITE_AD_PACK: "off" })]).toEqual(["staff", "half", "on", "off"]);
    expect(adPackArm(pageClick, null, {})).toBeNull();
    expect([adPackPreview("a=1; cb_adp=1", {}), adPackPreview("a=1", {}), adPackPreview("cb_adp=1", { SITE_AD_PACK: "off" })]).toEqual([true, false, false]);
  });
  it("only signed-out people from an ad, on an address that asks for nothing else", () => {
    expect(adPackArm(AD + "x", null, on)).toBe("page");
    expect(adPackArm("?utm_source=google&utm_medium=cpc", "cb_vid=1", on)).toBe("page");
    for (const search of ["", "?utm_source=klaviyo&utm_medium=email", "?utm_source=ig&utm_medium=social", `${AD}x&giveaway=open`, `${AD}x&cb_buy=1000`, `${AD}x&tour=1`]) expect(adPackArm(search, null, on)).toBeNull();
    expect(adPackArm(AD + "x", "cb_vid=1; cb_site=abc", on)).toBeNull();
  });
  it("half: the same click always gets the same answer, and a click without an id stays out of the test", () => {
    const page = clicks.filter((c) => adPackArm(c, null, half) === "page").length;
    expect(page).toBeGreaterThan(10);
    expect(page).toBeLessThan(30);
    expect(adPackArm(pageClick, "cb_vid=2", half)).toBe("page");
    expect(adPackArm("?utm_medium=paid_social", null, half)).toBeNull();
  });
});

describe("how Analytics tells the halves apart", () => {
  it("names the landing page of a test click and of its hop to Chrome, and nothing else", () => {
    expect(landingLabel("/", pageClick, null, half)).toBe("/ (Free Pack Page)");
    expect(landingLabel("/", homeClick, null, half)).toBe("/ (Home, Free Pack Test)");
    const again = [landingLabel("/sign-in/app", pageClick, null, half), landingLabel("/packs", `?free-pack=1&${pageClick.slice(1)}`, null, half)];
    expect(again).toEqual(["/sign-in/app (Free Pack Page)", "/packs (Free Pack Page)"]);
    expect(adPackLanding("page")).toEqual({ click: "/ (Free Pack Page)", again });
    expect(landingLabel("/sign-in", pageClick, null, half)).toBe("/sign-in");
    expect([landingLabel("/packs", pageClick, null, half), landingLabel("/", "", null, half), landingLabel("/", pageClick, null, {})]).toEqual(["/packs", "/", "/"]);
  });
  it("shows results once there are clicks", () => {
    const none = { clicks: 0, signedIn: 0, texts: 0, opened: 0, bought: 0, cents: 0 };
    expect(adPackStatsHtml({ page: none, home: none })).toBe("");
    const html = adPackStatsHtml({ page: { clicks: 200, signedIn: 80, texts: 70, opened: 66, bought: 4, cents: 123450 }, home: { ...none, clicks: 10 } });
    expect(html).toContain("200 ad clicks, 80 (40%) signed in, 70 (35%) joined texts, 66 (33%) opened the free pack, 4 (2%) bought for the first time ($1,235 so far).");
    expect(html).toContain("10 ad clicks, 0 (0%) signed in, 0 (0%) joined texts, 0 (0%) opened the free pack, 0 (0%) bought for the first time.");
  });
});

describe("the page", () => {
  it("shows the packs that can come up, starting with Booster, and never a box", () => {
    expect(reelOrder(["wildcard", "gold", "booster-box", "booster", "gold"])).toEqual(["booster", "gold", "wildcard"]);
    const { html, hints } = adPackBlock(["booster", "gold", "wildcard"]);
    expect(html.match(/<i><img/g)).toHaveLength(3 + 9);
    expect(hints).toContain("pack-booster");
    expect(adPackBlock([]).html).toContain(`pack-${REEL_FALLBACK[1]}.webp`);
  });
  it("goes to sign-in before the spin and keeps the ad's tags; the staff preview goes to the sample spin", () => {
    const { html } = adPackBlock(["booster"], `${AD}abc&hello=<script>`);
    const go = /class="cbfp-go" href="([^"]+)"/.exec(html)![1].replace(/&#38;/g, "&"), url = new URL(go, "https://cardbit.com");
    expect([url.pathname, url.searchParams.get("return_to"), url.searchParams.get("utm_campaign"), url.searchParams.get("fbclid")]).toEqual(["/sign-in", "/packs?free-pack=1", "free-pack", "abc"]);
    expect(html).not.toContain("hello");
    expect(html).not.toContain("data-url=");
    expect(adPackBlock(["booster"], "", true).html).toContain('href="/new-buyer-offers?show=visit"');
  });
  it("inside Facebook and Instagram the button leaves for the phone's browser, with the ad's tags for the sign-in page and for after it", () => {
    const go = (to: "chrome" | "safari", search = `${AD}abc`, preview = false) => {
      const tag = /<a class="cbfp-go" ([^>]+)>/.exec(adPackBlock(["booster"], search, preview, { to, origin: "https://cardbit.com" }).html)![1];
      const at = (name: string) => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(tag)?.[1].replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)));
      return { href: at("href")!, away: at("data-away"), url: at("data-url") };
    };
    const android = go("chrome"), url = new URL(android.url!), back = new URL(url.searchParams.get("return_to")!, url);
    expect([url.origin, url.pathname, url.searchParams.get("fbclid"), url.searchParams.get("utm_medium")]).toEqual(["https://cardbit.com", "/sign-in/app", "abc", "paid_social"]);
    expect([back.pathname, back.searchParams.get("free-pack"), back.searchParams.get("fbclid"), back.searchParams.get("utm_campaign")]).toEqual(["/packs", "1", "abc", "free-pack"]);
    expect(android.href).toBe(`intent://cardbit.com/sign-in/app${url.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(android.url!)};end`);
    const iphone = go("safari");
    expect([iphone.href.split("?")[0], iphone.away, iphone.url]).toEqual(["/sign-in", "safari", android.url]);
    // safeReturn cuts at 500: a long campaign name is left out before the click's own id is.
    const long = new URL(go("chrome", `?utm_medium=paid_social&utm_campaign=${"c".repeat(290)}&utm_content=${"d".repeat(290)}&fbclid=${"f".repeat(200)}`).url!).searchParams.get("return_to")!;
    expect(long.length).toBeLessThanOrEqual(440);
    expect(long).toContain(`fbclid=${"f".repeat(200)}`);
    expect(go("safari", "", true)).toEqual({ href: "/new-buyer-offers?show=visit", away: undefined, url: undefined });
  });
  it("can be tried by address, unless it is off", () => {
    expect([adPackTrying("?free-pack-page=1", {}), adPackTrying("?free-pack-page=1", { SITE_AD_PACK: "off" }), adPackTrying("?free-pack-page=11", on), adPackTrying("?free-pack=1", on)]).toEqual([true, false, false, false]);
  });
  it("goes ahead of the store without the Shuffling loader; the normal Home keeps both as they were", () => {
    const top = adPackBlock(["booster", "gold"]), page = storefrontShell({ indexPath: "/", top }), home = storefrontShell({ indexPath: "/" });
    expect(page.indexOf('id="cb-first-pack"')).toBeGreaterThan(page.indexOf("<body>"));
    expect(page.indexOf('id="cb-first-pack"')).toBeLessThan(page.indexOf('id="cardbit-store"'));
    expect(page).not.toContain('id="cbl"');
    expect(home).toContain('id="cbl"');
    expect(page).toMatch(/Get My Free Pack<\/a><a class="cbfp-on" href="\/" data-on>Continue to Cardbit<\/a>/);
    expect(home).not.toContain("cb-first-pack");
    // Its button needs the sign-in script, so that one runs before Home's own; the normal Home keeps its order.
    const auth = "/site/js/cardbit-site-auth.js", first = (html: string) => /<script src="([^"?]+)[^>]* defer>/.exec(html)?.[1];
    expect([page, home].map((html) => html.split(auth).length - 1)).toEqual([1, 1]);
    expect([first(page) === auth, first(home) === auth]).toEqual([true, false]);
  });
});
