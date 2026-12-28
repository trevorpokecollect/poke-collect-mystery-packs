// Shared-pool packs in the automatic restock (Trevor, Dec 26 2026: "492 sold back cards waiting for auto restock but
// wont go into anything"). Pixel, Sapphire and Crown have no Target EV, so cheap sell-backs had no pack to go to once
// Booster went off sale.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { planListReturn, runAutoRestock } from "./restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["ba-src", "ba-blend"];
let seq = 0;
async function put(name: string, n: number, priceBits: number, opts: { packId?: string; language?: string; sold?: boolean } = {}) {
  const k = ++seq;
  await receiveSiteIntake(db, {
    eventKey: `ba:${k}`, quantity: n, title: `${name} - ${k}/999`, game: "pokemon", setName: "Blend Fill Set", number: `${k}/999`,
    name, finish: "Holofoil", language: opts.language ?? "English", condition: "Near Mint", priceBits, buybackBits: Math.round(priceBits * 0.8),
  } as never);
  if (opts.packId) await db.siteCopy.updateMany({ where: { name, status: { not: "POOLED" } }, data: { status: "POOLED", packId: opts.packId } });
  else if (opts.sold) await db.siteCopy.updateMany({ where: { name }, data: { autoRestock: true } });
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
const unionEv = async () => {
  const rows = await db.siteCopy.findMany({ where: { packId: { in: PACKS }, status: "POOLED" } });
  return (rows.reduce((a, c) => a + (c.name?.startsWith("Src") ? 390 : 200), 0) / rows.length / 400) * 100;
};

describe.skipIf(!url)("Auto Restock fills shared-pool packs (Dec 26 2026)", () => {
  const prev = { blend: process.env.SITE_BLEND_PACKS, fill: process.env.SITE_BLEND_AUTOFILL };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    process.env.SITE_BLEND_PACKS = "ba-blend=ba-src|en";
  });
  beforeEach(async () => {
    delete process.env.SITE_BLEND_AUTOFILL;
    await wipe();
    await db.sitePack.createMany({
      data: [
        { id: "ba-src", title: "Source", priceBits: 1000, cardsPerPack: 1, active: true, kind: "pack" },
        { id: "ba-blend", title: "Blend", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack", minValueBits: 100 },
      ],
    });
    // Union 300 cards at 97.5% of the blend's 400 price: inside its 95-98.89 band, with room for cheap cards.
    for (let i = 0; i < 30; i++) await put(`Src${i}`, 10, 390, { packId: "ba-src" });
    // 60 cheap English and 20 cheap Japanese sell-backs, all different printings.
    for (let i = 0; i < 60; i++) await put(`CheapEn${i}`, 1, 200, { sold: true });
    for (let i = 0; i < 20; i++) await put(`CheapJp${i}`, 1, 200, { sold: true, language: "Japanese" });
  });
  afterAll(async () => {
    await wipe();
    process.env.SITE_BLEND_PACKS = prev.blend;
    if (prev.fill == null) delete process.env.SITE_BLEND_AUTOFILL;
    else process.env.SITE_BLEND_AUTOFILL = prev.fill;
    await db.$disconnect();
  });

  it("cheap English sell-backs go into the English-only blend's own pool until its union EV is inside the band", async () => {
    expect(await unionEv()).toBeCloseTo(97.5, 1);
    await runAutoRestock(db, { force: true });
    const own = await db.siteCopy.findMany({ where: { packId: "ba-blend", status: "POOLED" } });
    expect(own.length).toBeGreaterThanOrEqual(8); // 300 x 390 + 9 x 200 = 96.1%
    expect(own.every((c) => c.language === "English")).toBe(true);
    const ev = await unionEv();
    // Down toward the aim (96.95) but not under the cushion halfway to the band's bottom (95.97).
    expect(ev).toBeGreaterThanOrEqual(95.97);
    expect(ev).toBeLessThan(96.5);
    // The source pool is never touched.
    expect(await db.siteCopy.count({ where: { packId: "ba-src", status: "POOLED" } })).toBe(300);
    expect((await db.siteRestock.findMany({ where: { packId: "ba-blend", status: "LIVE" } })).length).toBeGreaterThan(0);
  });

  it("SITE_BLEND_AUTOFILL=off leaves the blend alone", async () => {
    process.env.SITE_BLEND_AUTOFILL = "off";
    await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { packId: "ba-blend", status: "POOLED" } })).toBe(0);
  });

  it("a blend that is off sale takes nothing", async () => {
    await db.sitePack.update({ where: { id: "ba-blend" }, data: { active: false } });
    await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { packId: "ba-blend", status: "POOLED" } })).toBe(0);
  });

  it("low tiers over their share don't keep cheap sell-backs out; the value band is the limit (Dec 28 2026)", async () => {
    // Every cheap card is an Uncommon, and the pack's Uncommon share is 0.1%: before, none of them went in after the first.
    const mix = [["Common", 94.9], ["Uncommon", 0.1], ["Rare", 2], ["Epic", 1], ["Legendary", 1.5], ["Mythic", 0.5]].map(([name, pct], i) => ({ name, pct, ...([0, 150, 380, 800, 1700][i] ? { min: [0, 150, 380, 800, 1700][i] } : {}) }));
    await db.sitePack.update({ where: { id: "ba-blend" }, data: { tierMix: mix as never, topTierMin: 4000 } });
    await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { packId: "ba-blend", status: "POOLED" } })).toBeGreaterThanOrEqual(8);
    expect(await unionEv()).toBeGreaterThanOrEqual(95.97);
  });

  it("a card whose pack holds 5 copies already goes to the shared-pool pack instead of waiting forever (Dec 28 2026)", async () => {
    // The source takes 900-Cardbit cards by its own Target EV, but already has 5 of this one.
    await db.siteCopy.deleteMany({ where: { name: { startsWith: "Cheap" } } });
    await db.sitePack.update({ where: { id: "ba-src" }, data: { targetEvPct: 98, evBandPct: 3, autoDrafts: true } });
    // 20 cheap cards make room for them in the shared-pool pack (union about 96.5%).
    await put("CheapOwn", 1, 200, { packId: "ba-blend" });
    for (let i = 0; i < 19; i++) await put(`CheapOwn${i}`, 1, 200, { packId: "ba-blend" });
    await put("SrcDup", 7, 900);
    const dup = await db.siteCopy.findMany({ where: { name: "SrcDup" }, orderBy: { id: "asc" } });
    await db.siteCopy.updateMany({ where: { id: { in: dup.slice(0, 5).map((c) => c.id) } }, data: { status: "POOLED", packId: "ba-src" } });
    await db.siteCopy.updateMany({ where: { id: { in: dup.slice(5).map((c) => c.id) } }, data: { autoRestock: true } });
    await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { name: "SrcDup", packId: "ba-src", status: "POOLED" } })).toBe(5);
    expect(await db.siteCopy.count({ where: { name: "SrcDup", packId: "ba-blend", status: "POOLED" } })).toBeGreaterThanOrEqual(1);
  });

  it("a singles shop card goes to a list-only pack that fits it, sold back or not; other Drafts and demo cards don't (Dec 28 2026)", () => {
    const chase = { id: "chase", active: true, targetEvPct: null, kind: "pack", itemKinds: ["card"] };
    const states = new Map([["chase", { pack: chase, cards: 0, retail: 0 }]]) as never;
    const card = (id: string, status: string, x: object = {}) => ({ id, status, kind: "card", autoRestock: false, demo: false, printingKey: id, ...x });
    const cards = [card("shop", "FOR_SALE"), card("draft", "DRAFT"), card("sold", "DRAFT", { autoRestock: true }), card("demo", "FOR_SALE", { demo: true }), card("mythic", "FOR_SALE")];
    const values = new Map(cards.map((c) => [c.id, c.id === "mythic" ? 50_000 : 18_725]));
    const plan = planListReturn(states, new Map(), cards as never, values, new Set(), { SITE_LIST_PACKS: "chase:on" } as never);
    expect((plan.get("chase") ?? []).map((c) => c.id)).toEqual(["shop", "sold"]);
  });
});
