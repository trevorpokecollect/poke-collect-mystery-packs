import { afterEach, describe, expect, it, vi } from "vitest";
import { JAPANESE_GUIDE, LEGIT_GUIDE, guidePaths, guidesMode } from "./guides-mode";
import type { PrismaClient } from "@prisma/client";
import { type GuidePack, guideResponse, japaneseGuidePage, legitGuidePage, topCards, topSets } from "./guides.server";
import { siteFooter } from "./pages.server";
import { sitemapXml } from "./seo.server";

const card = (name: string, set: string, number: string, priceBits: number, extra: Partial<GuidePack["cards"][number]> = {}) => ({
  name, set, number, priceBits, language: "Japanese", kind: "card", image: "https://product-images.tcgplayer.com/fit-in/400x400/123.jpg", ...extra,
});
const jp: GuidePack = {
  id: "ember", title: "Japanese Pack", priceBits: 1000, cardsPerPack: 1, remaining: 261, conditions: ["Near Mint", "Lightly Played"],
  cards: [
    card("Ralts - 083/078", "SV1S: Scarlet ex", "083/078", 1500),
    card("Pikachu - 236/190", "SV4a: Shiny Treasure ex", "236/190", 98765),
    card("Pikachu - 236/190", "SV4a: Shiny Treasure ex", "236/190", 98765),
    card("Persian - 075/064", "SV6a: Night Wanderer", "075/064", 99999, { kind: "slab" }),
    card("<b>Eevee</b>", "SV8a: Terastal Fest ex", "1/2", 900),
    card("No Picture", "SV8a: Terastal Fest ex", "2/2", 5000, { image: "https://elsewhere.example/x.jpg" }),
  ],
};
const box: GuidePack = { id: "booster-box", title: "Booster Mystery Box", priceBits: 3750, cardsPerPack: 5, remaining: 600, maxJapanese: 3, cards: [card("Pack", "S", "", 1)] };
const mixed: GuidePack = { id: "gold", title: "Gold Pack", priceBits: 3500, cardsPerPack: 1, remaining: 496, cards: [card("Mew", "S", "1", 1), card("Mew", "S", "1", 1, { language: "English" })] };
const english: GuidePack = { id: "sapphire", title: "Sapphire Pack", priceBits: 350, cardsPerPack: 1, remaining: 482, cards: [card("Mew", "S", "1", 1, { language: "English" })] };
const all = [jp, box, mixed, english];
const text = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const main = (html: string) => /<main[\s\S]*<\/main>/.exec(html)![0];

afterEach(() => vi.unstubAllEnvs());

describe("search pages switch (SITE_SEARCH_PAGES)", () => {
  it("is staff only by default, and nothing links to the pages until it's on", () => {
    expect(guidesMode({} as NodeJS.ProcessEnv)).toBe("staff");
    expect(guidesMode({ SITE_SEARCH_PAGES: " ON " } as unknown as NodeJS.ProcessEnv)).toBe("on");
    expect(guidesMode({ SITE_SEARCH_PAGES: "off" } as unknown as NodeJS.ProcessEnv)).toBe("off");
    expect(guidePaths({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(sitemapXml({} as NodeJS.ProcessEnv)).not.toContain(JAPANESE_GUIDE);
    expect(siteFooter()).not.toContain(LEGIT_GUIDE);
    vi.stubEnv("SITE_SEARCH_PAGES", "on");
    expect(sitemapXml()).toContain(`${JAPANESE_GUIDE}</loc>`);
    expect(sitemapXml()).toContain(`${LEGIT_GUIDE}</loc>`);
    expect(siteFooter()).toContain(`href="${JAPANESE_GUIDE}"`);
    expect(siteFooter()).toContain(`href="${LEGIT_GUIDE}"`);
  });
  it("is indexable with its own canonical when live, and never indexable as a staff preview", () => {
    for (const [make, path] of [[japaneseGuidePage, JAPANESE_GUIDE], [legitGuidePage, LEGIT_GUIDE]] as const) {
      expect(make(all)).toContain(`<link rel="canonical" href="https://cardbit.com${path}">`);
      expect(make(all)).toContain('content="index, follow"');
      expect(main(make(all))).not.toContain("Staff Preview");
      expect(make(all, { preview: true })).toContain('content="noindex, nofollow"');
      expect(main(make(all, { preview: true }))).toContain("Staff Preview");
    }
  });
});

describe("who can open the pages", () => {
  const db = {} as PrismaClient; // no packs load: the pages must still answer
  const open = (which: "japanese" | "legit") => guideResponse(db, new Request("https://cardbit.com/x"), which);
  it("answers Page Not Found for visitors unless the switch is on", async () => {
    for (const v of ["", "staff", "off"]) {
      vi.stubEnv("SITE_SEARCH_PAGES", v);
      const res = await open("japanese");
      expect(res.status).toBe(404);
      expect(await res.text()).toContain("noindex, nofollow");
    }
    vi.stubEnv("SITE_SEARCH_PAGES", "on");
    for (const which of ["japanese", "legit"] as const) {
      const res = await open(which);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("index, follow");
    }
  });
});

describe("Open Japanese Pokémon Packs Online", () => {
  it("reads price, pool size, cards and sets from the live pack, and escapes names", () => {
    const html = japaneseGuidePage(all);
    expect(html).toContain("<title>Open Japanese Pokémon Packs Online · cardbit</title>");
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("1,000 Cardbits ($10)");
    expect(html).toContain("pool of 261 packs");
    expect(html).toContain("The pool also has 1 graded slab.");
    expect(html).toContain("Near Mint or Lightly Played");
    expect(html).not.toContain("<b>Eevee</b></b>");
    expect(topCards(jp).map((c) => c.name)).toEqual(["Pikachu", "Ralts", "<b>Eevee</b>"]);
    expect(topSets(jp)[0]).toBe("Shiny Treasure ex");
  });
  it("never shows a card's price", () => {
    expect(japaneseGuidePage(all)).not.toMatch(/98,?765|99,?999/);
  });
  it("lists only other packs with Japanese cards, and keeps the sealed box apart", () => {
    const html = main(japaneseGuidePage(all));
    expect(html).toContain('href="/packs/gold"');
    expect(html).not.toContain('href="/packs/sapphire"');
    expect(html).toContain("up to 3 of them can be Japanese");
    expect(main(japaneseGuidePage([jp]))).not.toContain("factory-sealed packs to rip");
  });
  it("still works when the Japanese Pack is off sale or packs can't load", () => {
    const html = main(japaneseGuidePage([]));
    expect(html).toContain('href="/packs">See Packs on Sale');
    expect(html).not.toMatch(/undefined|NaN|null/);
    expect(html).not.toContain("/packs/japanese");
  });
});

describe("Are Online Pack Openings Legit?", () => {
  it("answers all eight checks with Cardbit's own terms", () => {
    const html = legitGuidePage(all);
    expect(html.match(/<b>On Cardbit<\/b>/g)).toHaveLength(8);
    expect(html).toContain("Sell Back pays Cardbits, not cash");
    expect(html).toContain("Cardbits purchases are final sale");
    expect(html).toContain("Hawaii, Idaho, Nevada, Utah or Washington");
    expect(html).toContain("600 Cardbits ($6) flat");
    expect(html).toContain("https://www.trustpilot.com/review/cardbit.com");
    expect(html).not.toMatch(/\d(\.\d)? stars|TrustScore/i); // Trustpilot's rules: link only
    expect(main(legitGuidePage([]))).not.toMatch(/undefined|NaN|null/);
  });
  it("follows the copy rules on both pages", () => {
    for (const html of [japaneseGuidePage(all), legitGuidePage(all)]) {
      const t = text(main(html));
      expect(t).not.toMatch(/\breal\b/i);
      expect(t).not.toMatch(/poke-collect|coins?\b|—/i);
      expect(t).not.toMatch(/mythic|legendary|epic/i);
    }
  });
});
