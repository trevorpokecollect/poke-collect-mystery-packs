// Shared-pool packs get their Mythic back (Trevor, Dec 19 2026: "a lot of packs are missing mythics" = Pixel, Crown and
// Sapphire, the three blends, which the Mythic refill skipped because they have no Target EV or Auto-Fill).
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { blendMythicFits, blendRebalanceEv, runAutoRestock } from "./restock.server";
import { DEFAULT_MIX } from "../store/tiers";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["bm-src", "bm-blend", "bm-lend"];
let seq = 0;
async function put(packId: string, name: string, n: number, priceBits: number, language = "English") {
  const k = ++seq;
  await receiveSiteIntake(db, {
    eventKey: `bm:${k}`, quantity: n, title: `${name} - ${k}/999`, game: "pokemon", setName: "Blend Mythic Set", number: `${k}/999`,
    name, finish: "Holofoil", language, condition: "Near Mint", priceBits, buybackBits: Math.round(priceBits * 0.9),
  } as never);
  await db.siteCopy.updateMany({ where: { name, status: { not: "POOLED" } }, data: { status: "POOLED", packId } });
}
const wipe = async () => {
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:" } } });
  await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
};

describe.skipIf(!url)("Mythic refill for shared-pool packs (Dec 19 2026)", () => {
  const prev = process.env.SITE_BLEND_PACKS;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    process.env.SITE_BLEND_PACKS = "bm-blend=bm-src|en";
  });
  beforeEach(async () => {
    await wipe();
    const mix = [...DEFAULT_MIX.map((t) => ({ ...t })), { name: "Mythic", pct: 0.5 }];
    await db.sitePack.createMany({
      data: [
        { id: "bm-src", title: "Source", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack" },
        { id: "bm-blend", title: "Blend", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack", tierMix: mix as never, topTierMin: 4000 },
        { id: "bm-lend", title: "Lender", priceBits: 3500, cardsPerPack: 1, active: true, kind: "pack" },
      ],
    });
  });
  afterAll(async () => {
    await wipe();
    process.env.SITE_BLEND_PACKS = prev;
    await db.$disconnect();
  });

  it("English-only blend with no Mythic in its union borrows an English extra copy, room made from its own chases", async () => {
    // Union 306 cards at ~98% EV, no card worth the 4,000 Mythic floor.
    await put("bm-src", "SrcCard", 300, 370);
    await put("bm-blend", "OwnChase", 6, 1500);
    // The lender holds two copies each of a Japanese and an English Mythic-value card; the cheaper Japanese one
    // can't be drawn by an English-only pack.
    await put("bm-lend", "JpPair", 2, 4200, "Japanese");
    await put("bm-lend", "EnPair", 2, 4500);
    await put("bm-lend", "LendFill", 20, 3300);
    await runAutoRestock(db, { force: true });
    const own = await db.siteCopy.findMany({ where: { packId: "bm-blend", status: "POOLED" } });
    expect(own.filter((c) => c.name === "EnPair").length).toBe(1);
    expect(own.some((c) => c.name === "JpPair")).toBe(false);
    expect(await db.siteCopy.count({ where: { packId: "bm-lend", status: "POOLED", name: "EnPair" } })).toBe(1);
    const union = [...own, ...(await db.siteCopy.findMany({ where: { packId: "bm-src", status: "POOLED" } }))];
    const worth: Record<string, number> = { SrcCard: 370, OwnChase: 1500, EnPair: 4500 };
    const ev = (union.reduce((a, c) => a + worth[c.name ?? ""], 0) / union.length / 400) * 100;
    expect(ev).toBeLessThanOrEqual(98.89);
    expect(ev).toBeGreaterThanOrEqual(95);
    const notes = (await db.siteRestock.findMany({ where: { status: "LIVE" } })).map((r) => `${r.packId}:${r.note}`);
    expect(notes).toContain("bm-lend:Mythic lent to Blend");
    expect(notes).toContain("bm-blend:Mythic Refill");
    // A second run leaves it alone: the pack has its Mythic.
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:" } } });
    await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { packId: "bm-blend", status: "POOLED", name: "EnPair" } })).toBe(1);
  });

  it("a blend below its band borrows extra English chase copies from another pack; the lender keeps one and stays in band", async () => {
    // Union: 300 cheap source cards + 4 own chases = about 80% EV (band 95-98.89), nothing unpooled to refill with.
    await put("bm-src", "SrcCard2", 300, 300);
    await put("bm-blend", "OwnChase2", 4, 1500);
    // The lender (a retired-looking Collector: no Target EV) holds pairs of English 1,200-2,000 cards, a Japanese pair, and singles.
    const names: string[] = [];
    for (let i = 0; i < 12; i++) {
      names.push(`EnPair${i}`);
      await put("bm-lend", `EnPair${i}`, 2, 1200 + i * 50);
    }
    await put("bm-lend", "JpPair2", 2, 1300, "Japanese");
    await put("bm-lend", "EnSolo", 1, 1250);
    await runAutoRestock(db, { force: true });
    const own = await db.siteCopy.findMany({ where: { packId: "bm-blend", status: "POOLED" } });
    const borrowed = own.filter((c) => c.name?.startsWith("EnPair"));
    expect(borrowed.length).toBeGreaterThan(0);
    expect(own.some((c) => c.name === "JpPair2" || c.name === "EnSolo")).toBe(false);
    // Each borrowed printing: one copy stays with the lender, one in the blend.
    for (const n of new Set(borrowed.map((c) => c.name!))) {
      expect(await db.siteCopy.count({ where: { packId: "bm-lend", status: "POOLED", name: n } })).toBe(1);
      expect(own.filter((c) => c.name === n).length).toBe(1);
    }
    const src = await db.siteCopy.count({ where: { packId: "bm-src", status: "POOLED" } });
    const ownVal = own.reduce((a, c) => a + (c.name === "OwnChase2" ? 1500 : 1200 + Number(c.name!.slice(6)) * 50), 0);
    const ev = ((src * 300 + ownVal) / (src + own.length) / 400) * 100;
    expect(ev).toBeGreaterThan(80.5);
    expect(ev).toBeLessThanOrEqual(98.89);
    const notes = (await db.siteRestock.findMany({ where: { status: "LIVE" } })).map((r) => `${r.packId}:${r.note}`);
    expect(notes).toContain("bm-lend:Lent To Blend");
    expect(notes).toContain("bm-blend:Borrowed From Lender");
  });

  it("a blend in band but short of Legendaries swaps an off-shelf lender's single Legendaries in for its own extra Epics (Dec 20 2026)", async () => {
    // Blend tiers: Epic 1,000+ (4%), Legendary 2,500+ (1.8%). Union 400 cheap + 30 own Epics (2x share), no Legendary, EV in band.
    const mix = [
      { name: "Common", pct: 40 }, { name: "Uncommon", pct: 33, min: 150 }, { name: "Rare", pct: 21, min: 350 },
      { name: "Epic", pct: 4, min: 1000 }, { name: "Legendary", pct: 1.8, min: 2500 }, { name: "Mythic", pct: 0.2 },
    ];
    const rules = [{ name: "Common", min: 0 }, { name: "Uncommon", min: 150 }, { name: "Rare", min: 350 }, { name: "Epic", min: 1000 }, { name: "Legendary", min: 2500 }, { name: "Mythic", min: 8000 }];
    await db.sitePack.update({ where: { id: "bm-blend" }, data: { priceBits: 350, tierMix: mix as never, tierRules: rules as never, topTierMin: 8000, minValueBits: 1000 } });
    // The lender is off the shelf (like Collector after Dec 18).
    await db.sitePack.update({ where: { id: "bm-lend" }, data: { limitedEnds: true, limitedUntil: new Date(Date.now() - 3600_000) } });
    await put("bm-src", "Cheap", 400, 230);
    for (let i = 0; i < 30; i++) await put("bm-blend", `OwnEpic${i}`, 1, 1500 + i * 20);
    for (let i = 0; i < 10; i++) await put("bm-lend", `LendLeg${i}`, 1, 2600 + i * 100);
    for (let i = 0; i < 40; i++) await put("bm-lend", `LendFill${i}`, 1, 1200);
    await runAutoRestock(db, { force: true });
    const own = await db.siteCopy.findMany({ where: { packId: "bm-blend", status: "POOLED" } });
    const legs = own.filter((c) => c.name?.startsWith("LendLeg"));
    expect(legs.length).toBeGreaterThanOrEqual(2);
    expect(own.some((c) => c.name?.startsWith("LendFill"))).toBe(false);
    const epicsLeft = own.filter((c) => c.name?.startsWith("OwnEpic")).length;
    expect(epicsLeft).toBeLessThan(30);
    // The Epics that made room went to the Card Shop.
    expect(await db.siteCopy.count({ where: { name: { startsWith: "OwnEpic" }, status: { not: "POOLED" } } })).toBe(30 - epicsLeft);
    const worth = (n: string) => (n === "Cheap" ? 230 : n.startsWith("OwnEpic") ? 1500 + Number(n.slice(7)) * 20 : 2600 + Number(n.slice(7)) * 100);
    const union = [...own, ...(await db.siteCopy.findMany({ where: { packId: "bm-src", status: "POOLED" } }))];
    const ev = (union.reduce((a, c) => a + worth(c.name ?? ""), 0) / union.length / 350) * 100;
    expect(ev).toBeGreaterThanOrEqual(95);
    expect(ev).toBeLessThanOrEqual(98.89);
  });

  it("blendMythicFits: English only for English-only and Japanese-capped blends", () => {
    const prevEnv = process.env.SITE_BLEND_PACKS;
    process.env.SITE_BLEND_PACKS = "a=x|en;b=x|jp40;c=x";
    try {
      const jp = { id: "1", language: "Japanese" }, en = { id: "2", language: "English" };
      expect([blendMythicFits("a", jp), blendMythicFits("a", en)]).toEqual([false, true]);
      expect([blendMythicFits("b", jp), blendMythicFits("b", en)]).toEqual([false, true]);
      expect([blendMythicFits("c", jp), blendMythicFits("c", en)]).toEqual([true, true]);
    } finally {
      process.env.SITE_BLEND_PACKS = prevEnv;
    }
  });

  it("a pack padded with fill cards still gets Legendaries and Epics, from its own source too (Dec 28 2026)", async () => {
    // Sapphire's shape: 200 cheap cards plus as many 500 fill cards as an average of 340 holds, about 97% EV, no hits.
    process.env.SITE_BLEND_PACKS = "bm-blend=bm-src|en|lendmax350|fill700avg340";
    try {
      const rules = [["Common", 0], ["Uncommon", 150], ["Rare", 350], ["Epic", 800], ["Legendary", 1700], ["Mythic", 3500]].map(([name, min]) => ({ name, min }));
      const mix = [["Common", 27], ["Uncommon", 45], ["Rare", 20.1], ["Epic", 4], ["Legendary", 3.5], ["Mythic", 0.4]].map(([name, pct]) => ({ name, pct }));
      await db.sitePack.update({ where: { id: "bm-src" }, data: { priceBits: 1000 } });
      await db.sitePack.update({ where: { id: "bm-blend" }, data: { priceBits: 350, tierMix: mix as never, tierRules: rules as never, topTierMin: 3500, minValueBits: 100 } });
      await put("bm-src", "Cheap", 200, 200);
      await put("bm-src", "Fill", 250, 500);
      for (let i = 0; i < 8; i++) await put("bm-src", `HitPair${i}`, 2, 1750 + i * 10);
      for (let i = 0; i < 8; i++) await put("bm-src", `EpicPair${i}`, 2, 820 + i * 10);
      await runAutoRestock(db, { force: true });
      const own = await db.siteCopy.findMany({ where: { packId: "bm-blend", status: "POOLED" } });
      expect(own.filter((c) => c.name!.startsWith("HitPair")).length).toBeGreaterThanOrEqual(4);
      expect(own.filter((c) => c.name!.startsWith("EpicPair")).length).toBeGreaterThanOrEqual(1);
      expect(own.every((c) => /^(HitPair|EpicPair)/.test(c.name!))).toBe(true);
      // The source keeps a copy of every card it lent, and its fill cards stay in its own pool.
      for (let i = 0; i < 8; i++) expect(await db.siteCopy.count({ where: { packId: "bm-src", status: "POOLED", name: `HitPair${i}` } })).toBeGreaterThanOrEqual(1);
      expect(await db.siteCopy.count({ where: { packId: "bm-src", status: "POOLED", name: "Fill" } })).toBe(250);
      const ev = (await blendRebalanceEv(db, { id: "bm-blend", priceBits: 350, cardsPerPack: 1 }))!.evPct;
      expect(ev).toBeGreaterThanOrEqual(95);
      expect(ev).toBeLessThanOrEqual(98.89);
    } finally {
      process.env.SITE_BLEND_PACKS = "bm-blend=bm-src|en";
    }
  });

  it("a lender at the top of its range is skipped, and the other packs still lend (Dec 29 2026: Gold stopped every Sapphire top-up)", async () => {
    process.env.SITE_BLEND_PACKS = "bm-blend=bm-src|en|lendmax350|fill700avg340";
    try {
      const rules = [["Common", 0], ["Uncommon", 150], ["Rare", 350], ["Epic", 800], ["Legendary", 1700], ["Mythic", 3500]].map(([name, min]) => ({ name, min }));
      const mix = [["Common", 27], ["Uncommon", 45], ["Rare", 20.1], ["Epic", 4], ["Legendary", 3.5], ["Mythic", 0.4]].map(([name, pct]) => ({ name, pct }));
      await db.sitePack.update({ where: { id: "bm-src" }, data: { priceBits: 1000 } });
      await db.sitePack.update({ where: { id: "bm-blend" }, data: { priceBits: 350, tierMix: mix as never, tierRules: rules as never, topTierMin: 3500, minValueBits: 100 } });
      // Gold's shape: 98.7% of its price against a top of 98.89, so giving up any card under its average takes it over.
      await db.sitePack.update({ where: { id: "bm-lend" }, data: { targetEvPct: 97, evBandPct: 1.89 } });
      for (let i = 0; i < 21; i++) await put("bm-lend", `GoldBig${i}`, 4, 3730, "Japanese");
      for (let i = 0; i < 4; i++) await put("bm-lend", `GoldHit${i}`, 4, 2000);
      await put("bm-src", "Cheap", 200, 200);
      await put("bm-src", "Fill", 250, 500);
      for (let i = 0; i < 8; i++) await put("bm-src", `EpicPair${i}`, 2, 820 + i * 10);
      await runAutoRestock(db, { force: true });
      const own = await db.siteCopy.findMany({ where: { packId: "bm-blend", status: "POOLED" } });
      expect(own.filter((c) => c.name!.startsWith("EpicPair")).length).toBeGreaterThanOrEqual(4);
      expect(own.some((c) => c.name!.startsWith("GoldHit"))).toBe(false);
      expect(await db.siteCopy.count({ where: { packId: "bm-lend", status: "POOLED" } })).toBe(100);
    } finally {
      process.env.SITE_BLEND_PACKS = "bm-blend=bm-src|en";
    }
  });
});
