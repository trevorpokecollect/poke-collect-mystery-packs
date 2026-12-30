import { describe, expect, it } from "vitest";
import { freePackSkips, freeSpinKind, pickWelcomePack, welcomeCandidates, welcomeTarget } from "./welcome-pack.server";

const copy = (packId: string, printingKey: string, retailBits = 1000) => ({ packId, printingKey, condition: "NM", retailBits });
const fake = (packs: { id: string; cardsPerPack: number }[], copies: ReturnType<typeof copy>[]) =>
  ({
    sitePack: { findMany: async () => packs.map((p) => ({ ...p, active: true, priceBits: 1000, endsAt: null })) },
    siteCopy: { findMany: async () => copies },
    sitePrice: { findMany: async () => [] },
  }) as never;

describe("Welcome Pack stock (Trevor, Dec 6 2026)", () => {
  it("averages $8 by default", () => {
    expect(welcomeTarget({})).toBe(800);
    expect(welcomeTarget({ SITE_WELCOME_PACK_TARGET: "1000" })).toBe(1000);
  });
  it("never offers a pack that can't fill one opening (no printing twice)", async () => {
    // Booster (5 cards): 6 copies but only 4 different printings -> no full pack. Wildcard: 1 card -> fine.
    const db = fake([{ id: "booster", cardsPerPack: 5 }, { id: "wildcard", cardsPerPack: 1 }], [
      copy("booster", "a"), copy("booster", "a"), copy("booster", "b"), copy("booster", "c"), copy("booster", "d"), copy("booster", "d"),
      copy("wildcard", "x", 500),
    ]);
    expect((await welcomeCandidates(db)).map((c) => c.id)).toEqual(["wildcard"]);
    for (let i = 0; i < 20; i++) expect(await pickWelcomePack(db, {}, (n) => Math.floor(Math.random() * n))).toBe("wildcard");
  });
  it("skips excluded packs and returns null when none are left", async () => {
    const db = fake([{ id: "wildcard", cardsPerPack: 1 }], [copy("wildcard", "x", 500)]);
    expect(await pickWelcomePack(db, {}, () => 0, new Set(["wildcard"]))).toBeNull();
  });
  it("never lands on the Booster Pack, even while it's on sale and in stock (Trevor, Dec 27 2026)", async () => {
    const db = fake([{ id: "prism", cardsPerPack: 1 }, { id: "cobalt", cardsPerPack: 1 }], [copy("prism", "a", 500), copy("cobalt", "x", 900)]);
    expect((await welcomeCandidates(db)).map((c) => c.id)).toEqual(["cobalt"]);
    expect(await pickWelcomePack(db, {}, () => 0, new Set(), 500)).toBe("cobalt");
    const pack = { id: "prism", active: true, priceBits: 1200, itemKinds: ["card"] };
    expect(freeSpinKind(pack, new Map())).toBe(false); // the reel doesn't show it either
    expect(freeSpinKind(pack, new Map(), { SITE_FREE_PACK_SKIP: "none" })).toBe(true);
    expect([...freePackSkips({ SITE_FREE_PACK_SKIP: " Booster, gold " })]).toEqual(["friday-five", "prism", "gold"]); // Friday Five never comes up, whatever is set
  });
  it("keeps packs during a live Slab Invasion (kinds before the event) and reads singles only", async () => {
    let where: unknown = null;
    const packs = [{ id: "bit", cardsPerPack: 1, itemKinds: ["card", "slab"] }, { id: "slab", cardsPerPack: 1, itemKinds: ["slab"] }];
    const db = (live: boolean) => ({
      sitePack: { findMany: async () => packs.map((p) => ({ ...p, active: true, priceBits: 1000, endsAt: null })) },
      siteCopy: { findMany: async (q: { where: unknown }) => { where = q.where; return [copy("bit", "x", 500), copy("slab", "s", 500)]; } },
      sitePrice: { findMany: async () => [] },
      appValue: { findUnique: async () => ({ value: JSON.stringify({ eventId: "e", ended: !live, packs: { bit: ["card"] } }) }) },
    }) as never;
    expect((await welcomeCandidates(db(true))).map((c) => c.id)).toEqual(["bit"]);
    expect(where).toMatchObject({ kind: "card" });
    expect((await welcomeCandidates(db(false))).map((c) => c.id)).toEqual([]);
  });
});

describe("Welcome Pack + Free Pack Spin with shared-pool packs (Crown, Sapphire; Dec 18 2026)", () => {
  const env = { SITE_BLEND_PACKS: "sapphire=bit*,amethyst|en", SITE_BLEND_MIN_PACKS: "1" };
  const bit = { id: "bit", cardsPerPack: 1, active: true, priceBits: 150, endsAt: null, limitedEnds: true, limitedUntil: new Date(Date.now() - 1000) };
  const amethyst = { id: "amethyst", cardsPerPack: 1, active: true, priceBits: 500, endsAt: null };
  const sapphire = { id: "sapphire", cardsPerPack: 1, active: true, priceBits: 350, endsAt: null };
  const c = (id: string, packId: string, retailBits: number, language = "English") => ({ id, packId, printingKey: id, condition: "NM", retailBits, language, setName: "Set", era: "Modern" });
  const db = (blendsEnv: Record<string, string>) => {
    Object.assign(process.env, env, blendsEnv);
    return {
      sitePack: { findMany: async (q: { where: { id?: { in: string[] } } }) => (q.where.id ? [bit, amethyst, sapphire].filter((p) => q.where.id!.in.includes(p.id)) : [amethyst, sapphire]) },
      siteCopy: { findMany: async () => [c("a1", "amethyst", 400), c("b1", "bit", 200), c("b2", "bit", 300, "Japanese"), c("s1", "sapphire", 3000)] },
      sitePrice: { findMany: async () => [] },
    } as never;
  };
  it("values a blend on its union pool (retired Bit keeps lending, English only)", async () => {
    const got = await welcomeCandidates(db({ SITE_WELCOME_BLENDS: "on" }));
    const sap = got.find((x) => x.id === "sapphire");
    // union = a1 400 + b1 200 + s1 3000 (b2 is Japanese, left out) -> avg 1,200
    expect(sap?.value).toBe(1200);
    expect(got.map((x) => x.id).sort()).toEqual(["amethyst", "sapphire"]);
  });
  it("SITE_WELCOME_BLENDS=off leaves blends out", async () => {
    expect((await welcomeCandidates(db({ SITE_WELCOME_BLENDS: "off" }))).map((x) => x.id)).toEqual(["amethyst"]);
    process.env.SITE_WELCOME_BLENDS = "on";
  });
  it("reel flag: boxes, slab packs and switched-off packs never show", () => {
    const none = new Map<string, string[]>();
    expect(freeSpinKind({ id: "x", active: true, priceBits: 500, style: "box", itemKinds: ["card"] }, none)).toBe(false);
    expect(freeSpinKind({ id: "slab", active: true, priceBits: 500, itemKinds: ["slab"] }, none)).toBe(false);
    expect(freeSpinKind({ id: "x", active: false, priceBits: 500, itemKinds: ["card"] }, none)).toBe(false);
    expect(freeSpinKind({ id: "gold", active: true, priceBits: 3500, itemKinds: ["card", "slab"] }, new Map([["gold", ["card"]]]))).toBe(true);
    expect(freeSpinKind({ id: "sapphire", active: true, priceBits: 350, itemKinds: ["card"] }, none, env)).toBe(true);
  });
});
