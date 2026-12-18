import { describe, expect, it } from "vitest";
import { pickWelcomePack, welcomeCandidates, welcomeTarget } from "./welcome-pack.server";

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
