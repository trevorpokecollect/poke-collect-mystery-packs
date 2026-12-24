// The free pack page for ad clicks (Dec 24 2026): who sees it, what it draws, and how the two halves are told apart.
import { describe, expect, it } from "vitest";
import { storefrontShell } from "../shell.server";
import { adPackArm, adPackBlock, adPackLanding, adPackMode, adPackPreview, landingLabel, REEL_FALLBACK, reelOrder } from "./ad-pack";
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
    expect(landingLabel("/packs", `?free-pack=1&${pageClick.slice(1)}`, null, half)).toBe(adPackLanding("page").chrome);
    expect([landingLabel("/packs", pageClick, null, half), landingLabel("/", "", null, half), landingLabel("/", pageClick, null, {})]).toEqual(["/packs", "/", "/"]);
  });
  it("shows results once there are clicks", () => {
    const none = { clicks: 0, signedIn: 0, texts: 0, opened: 0 };
    expect(adPackStatsHtml({ page: none, home: none })).toBe("");
    expect(adPackStatsHtml({ page: { clicks: 200, signedIn: 80, texts: 70, opened: 66 }, home: none })).toContain("200 ad clicks, 80 (40%) signed in, 70 (35%) joined texts, 66 (33%) opened");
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
    const { html } = adPackBlock(["booster"], `${AD}abc&promo=<script>`);
    const go = /class="cbfp-go" href="([^"]+)"/.exec(html)![1].replace(/&#38;/g, "&"), url = new URL(go, "https://cardbit.com");
    expect([url.pathname, url.searchParams.get("return_to"), url.searchParams.get("utm_campaign"), url.searchParams.get("fbclid")]).toEqual(["/sign-in", "/packs?free-pack=1", "free-pack", "abc"]);
    expect(html).not.toContain("promo");
    expect(adPackBlock(["booster"], "", true).html).toContain('href="/new-buyer-offers?show=visit"');
  });
  it("goes ahead of the store without the Shuffling loader; the normal Home keeps both as they were", () => {
    const top = adPackBlock(["booster", "gold"]), page = storefrontShell({ indexPath: "/", top }), home = storefrontShell({ indexPath: "/" });
    expect(page.indexOf('id="cb-first-pack"')).toBeGreaterThan(page.indexOf("<body>"));
    expect(page.indexOf('id="cb-first-pack"')).toBeLessThan(page.indexOf('id="cardbit-store"'));
    expect(page).not.toContain('id="cbl"');
    expect(home).toContain('id="cbl"');
    expect(home).not.toContain("cb-first-pack");
  });
});
