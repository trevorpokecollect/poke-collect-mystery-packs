import { describe, expect, it, vi } from "vitest";

const pack = (id: string, title: string, priceBits: number, cardsPerPack = 1, staffTest = false) => ({
  id, title, priceBits, cardsPerPack, staffTest, remaining: 12, limited: null,
  cards: [
    { name: "Charizard ex", set: "Obsidian Flames", language: "English", kind: "card", retailBits: 99999 },
    { name: "Charizard ex", set: "Obsidian Flames", language: "English", kind: "card", retailBits: 99999 },
    { name: "Pikachu", set: "Aura Seeker", language: "Japanese", kind: "card", retailBits: 500 },
  ],
});
vi.mock("./store/store.server", () => ({
  shopCatalog: async () => ({
    packViews: [pack("cobalt", "Mystery Edition", 1000), pack("prism", "Booster Edition", 1200, 5), pack("secret", "Staff Test", 100, 1, true)],
    singles: [{ name: "Umbreon ex", set: "Prismatic Evolutions", language: "English", kind: "card", priceBits: 120000 }],
  }),
}));

const { pageSeo, packSlug, packSitemapPaths, homeJsonLd, seoBlock } = await import("./seo-content.server");
const db = {} as never;

describe("search-readable page content", () => {
  it("home lists every public pack as a real link, never Staff Test packs", async () => {
    const { html } = await pageSeo(db, "");
    expect(html).toContain("<h1>Open Real Pokémon Packs Online</h1>");
    expect(html).toContain('<a href="/packs/mystery">Mystery Edition</a>');
    expect(html).toContain('<a href="/packs/booster">Booster Edition</a>: Five Pokémon cards per pack. 1,200 Cardbits ($12).');
    expect(html).not.toContain("Staff Test");
  });
  it("pack pages get their own title, description and card names, without card values", async () => {
    const seo = await pageSeo(db, "packs/mystery");
    expect(seo.title).toBe("Mystery Edition Pack: Open Real Pokémon Cards Online · cardbit");
    expect(seo.description).toContain("1,000 Cardbits ($10)");
    expect(seo.html).toContain("<h1>Mystery Edition</h1>");
    expect(seo.html.match(/Charizard ex · Obsidian Flames/g)).toHaveLength(1);
    expect(seo.html).toContain("Pikachu · Aura Seeker (Japanese)");
    expect(seo.html).not.toMatch(/99999|99,999/);
    expect(seo.html).toContain('<a href="/packs/booster">');
  });
  it("unknown packs and other pages add nothing", async () => {
    expect((await pageSeo(db, "packs/nope")).html).toBe("");
    expect((await pageSeo(db, "rewards")).html).toBe("");
    expect(seoBlock("")).toBe("");
  });
  it("shop lists card names; sitemap gets pack pages; home has Organization data", async () => {
    expect((await pageSeo(db, "shop")).html).toContain("Umbreon ex · Prismatic Evolutions");
    expect(await packSitemapPaths(db)).toEqual(["/packs/mystery", "/packs/booster"]);
    expect(packSlug("amethyst")).toBe("wildcard");
    expect(homeJsonLd({ SITE_ORIGIN: "https://cardbit.com" } as NodeJS.ProcessEnv)).toContain('"@type":"Organization"');
  });
});
