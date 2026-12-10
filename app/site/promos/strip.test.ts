import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PROMO_ART, homePromos, homePromosAttr } from "./strip";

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
    for (const [, to] of patch["cardbit-storefront.js"]) if (!to.includes("pullFeed()+promoStrip()")) expect(sf).toContain(to);
    expect(sf).toContain("site() ? promoStrip() : ''");
  });
});
