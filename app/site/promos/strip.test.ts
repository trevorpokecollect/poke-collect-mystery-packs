import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PROMO_ART, homePromos as allPromos, homePromosAttr, HOLIDAY_PATH } from "./strip";

// After the Pixel launch tile comes off (Dec 22 2026), so these checks see the standing tiles.
const LATER = new Date("2026-12-23T12:00:00Z");
const homePromos = (env: NodeJS.ProcessEnv, path: string = HOLIDAY_PATH) => allPromos(env, path, LATER);

describe("home promotions strip", () => {
  it("shows Gift Cards, the 2,000 bonus, then the Holiday Event (Welcome Rewards off by default, Dec 9 2026)", () => {
    expect(homePromos({}).map((p) => p.kind)).toEqual(["gift", "whatnot", "holiday"]);
    expect(homePromos({}).map((p) => p.href)).toEqual(["/gift-cards", "/whatnot-bonus", "/holiday"]);
    const all = homePromos({ SITE_PROMO_WELCOME: "on" });
    expect(all.map((p) => p.kind)).toEqual(["welcome", "gift", "whatnot", "holiday"]);
    expect(all.every((p) => p.text.length <= 42)).toBe(true); // one line in a tile
  });

  it("follows each promo's own switch, and SITE_PROMOS=off hides the strip", () => {
    expect(homePromos({ SITE_PROMO_WELCOME: "off" }).map((p) => p.kind)).toEqual(["gift", "whatnot", "holiday"]);
    expect(homePromos({ SITE_GIFT_CARDS: "off" }).map((p) => p.kind)).toEqual(["whatnot", "holiday"]);
    expect(homePromos({ SITE_WHATNOT_BONUS: "off" }).map((p) => p.kind)).toEqual(["gift", "holiday"]);
    expect(homePromos({ SITE_PROMO_HOLIDAY: "off" }).map((p) => p.kind)).toEqual(["gift", "whatnot"]);
    expect(homePromosAttr({ SITE_PROMOS: "off" })).toBe("");
  });

  it("keeps the Holiday Event tile a Coming Soon teaser until the holiday page exists", () => {
    const teaser = homePromos({}, "").find((p) => p.kind === "holiday")!;
    expect(teaser).toMatchObject({ href: "", cta: "Coming Soon" });
    expect(teaser.text).not.toMatch(/giveaway/i);
    expect(teaser.title).toBe("Holiday Event"); // "Christmas" only for dates (Trevor, Dec 4 2026)
    const live = homePromos({}, "/holiday").find((p) => p.kind === "holiday")!;
    expect(live).toMatchObject({ href: "/holiday", cta: "See the Event" });
  });

  it("leads with the Pixel Pack launch tile until its NEW badge comes off (Dec 15 2026)", () => {
    const launch = allPromos({}, HOLIDAY_PATH, new Date("2026-12-16T12:00:00Z"));
    expect(launch.map((p) => p.kind)).toEqual(["pixel", "gift", "whatnot", "holiday"]);
    expect(launch[0]).toMatchObject({ href: "/packs/pixel", cta: "Open Pixel", chasePack: "pixel" });
    expect(launch[0].text.length).toBeLessThanOrEqual(42);
    expect("Chases up to 999x the pack price.".length).toBeLessThanOrEqual(42);
    expect(launch[0].art).toMatch(/^\/site\/fast\/pack-pixel\.webp\?v=/);
    expect(allPromos({ SITE_PROMO_PIXEL: "off" }, HOLIDAY_PATH, new Date("2026-12-16T12:00:00Z")).map((p) => p.kind)).toEqual(["gift", "whatnot", "holiday"]);
    expect(allPromos({}, HOLIDAY_PATH, new Date("2026-12-23T12:00:00Z")).map((p) => p.kind)).toEqual(["gift", "whatnot", "holiday"]);
  });

  it("versions the promo art by content", () => {
    for (const url of Object.values(PROMO_ART)) {
      const [path, v] = url.split("?v=");
      const hash = createHash("sha256").update(readFileSync(new URL(`../../../public${path}`, import.meta.url))).digest("hex").slice(0, 10);
      expect(v).toBe(hash);
    }
  });

  it("draws the strip above Shop Packs on the home page", () => {
    const sf = readFileSync(new URL("../../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
    const patch = JSON.parse(readFileSync(new URL("../../../scripts/site/patches/promo-strip.json", import.meta.url), "utf8"));
    // The home-order line was later rewritten by home-chases.json (Top Chases first, Live Pulls under the packs, Dec 5 2026).
    // Big Chases (Dec 11 2026) sits between promoStrip() and giveawayBar(), so each function is checked on its own.
    for (const [, to] of patch["cardbit-storefront.js"])
      if (!to.includes("pullFeed()+promoStrip()")) for (const part of (to as string).split(/(?=\n  function giveawayBar\(\))/)) expect(sf).toContain(part);
    expect(sf).toContain("site() ? promoStrip() : ''");
  });
});
