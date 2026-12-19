// Shared-pool packs get their Mythic back (Trevor, Dec 19 2026: "a lot of packs are missing mythics" = Pixel, Crown and
// Sapphire, the three blends, which the Mythic refill skipped because they have no Target EV or Auto-Fill).
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { blendMythicFits, runAutoRestock } from "./restock.server";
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
    expect(notes).toContain("bm-lend:Mythic lent to bm-blend");
    expect(notes).toContain("bm-blend:Mythic Refill");
    // A second run leaves it alone: the pack has its Mythic.
    await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:" } } });
    await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { packId: "bm-blend", status: "POOLED", name: "EnPair" } })).toBe(1);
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
});
