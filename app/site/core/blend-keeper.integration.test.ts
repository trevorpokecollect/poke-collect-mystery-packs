// Shared-pool keeper (Trevor, Dec 20 2026: "Sapphire keeps getting stuck out of its EV range, we need to implement
// something that makes sure this doesn't happen, same for other packs that share pools").
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { blendFillTo, blendKeeperMinutes, blendKeeperOn, blendRebalanceEv, keepBlendsInBand, stageRestock } from "./restock.server";
import { DEFAULT_MIX } from "../store/tiers";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["bk-src", "bk-blend", "bk-lend"];
let seq = 0;
async function put(packId: string, name: string, n: number, priceBits: number, language = "English") {
  const k = ++seq;
  await receiveSiteIntake(db, {
    eventKey: `bk:${k}`, quantity: n, title: `${name} - ${k}/999`, game: "pokemon", setName: "Blend Keeper Set", number: `${k}/999`,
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
const blend = { id: "bk-blend", priceBits: 400, cardsPerPack: 1 };
const ev = async () => (await blendRebalanceEv(db, blend))!.evPct;

describe.skipIf(!url)("Shared-pool keeper (Dec 20 2026)", () => {
  const prev = process.env.SITE_BLEND_PACKS;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    process.env.SITE_BLEND_PACKS = "bk-blend=bk-src|en";
  });
  beforeEach(async () => {
    await wipe();
    const mix = [...DEFAULT_MIX.map((t) => ({ ...t })), { name: "Mythic", pct: 0.5 }];
    await db.sitePack.createMany({
      data: [
        { id: "bk-src", title: "Source", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack" },
        { id: "bk-blend", title: "Blend", priceBits: 400, cardsPerPack: 1, active: true, kind: "pack", tierMix: mix as never, topTierMin: 8000, minValueBits: 1000 },
        { id: "bk-lend", title: "Lender", priceBits: 3500, cardsPerPack: 1, active: true, kind: "pack" },
      ],
    });
  });
  afterAll(async () => {
    await wipe();
    process.env.SITE_BLEND_PACKS = prev;
    await db.$disconnect();
  });

  it("chases pulled right after an hourly borrow: the keeper borrows again at once, to the upper middle of the band", async () => {
    // Union 300 source cards at 300 + 8 own chases at 3,000 = 92.5% (band 95-98.89). Nothing unpooled to Reshuffle with.
    await put("bk-src", "Src", 300, 300);
    await put("bk-blend", "OwnChase", 8, 3000);
    for (let i = 0; i < 12; i++) await put("bk-lend", `LendPair${i}`, 2, 1500 + i * 100);
    // The Dec 19 borrow already ran this hour: before Dec 20 it would wait up to an hour with the pack out of range.
    await db.appValue.create({ data: { key: "cardbit-site:blend-borrow-at:bk-blend", value: new Date().toISOString() } });
    expect(await ev()).toBeLessThan(95);
    const run = await keepBlendsInBand(db);
    expect(run.map((r) => r.packId)).toEqual(["bk-blend"]);
    expect(run[0].borrowed).toBeGreaterThan(0);
    const after = await ev();
    expect(after).toBeGreaterThanOrEqual(96.5);
    expect(after).toBeLessThanOrEqual(98.89);
    // Source pools are never touched; the lender keeps one copy of every printing it lent.
    expect(await db.siteCopy.count({ where: { packId: "bk-src", status: "POOLED" } })).toBe(300);
    for (let i = 0; i < 12; i++) expect(await db.siteCopy.count({ where: { packId: "bk-lend", status: "POOLED", name: `LendPair${i}` } })).toBeGreaterThanOrEqual(1);
  });

  it("over the band: the keeper's Reshuffle sends the pack's own chases back out, never source cards", async () => {
    // 300 at 370 + 10 own at 2,000 = 105.6%.
    await put("bk-src", "Src", 300, 370);
    await put("bk-blend", "OwnHigh", 10, 2000);
    expect(await ev()).toBeGreaterThan(98.89);
    await keepBlendsInBand(db);
    const after = await ev();
    expect(after).toBeLessThanOrEqual(98.89);
    expect(after).toBeGreaterThanOrEqual(95);
    expect(await db.siteCopy.count({ where: { packId: "bk-src", status: "POOLED" } })).toBe(300);
  });

  it("in band: leaves the pack alone; a big pull that drops it out is fixed on the next keeper run", async () => {
    await put("bk-src", "Src", 300, 300);
    await put("bk-blend", "OwnChase", 10, 3000);
    for (let i = 0; i < 12; i++) await put("bk-lend", `LendPair${i}`, 2, 1500 + i * 100);
    const start = await ev();
    expect(start).toBeGreaterThanOrEqual(95);
    expect(await keepBlendsInBand(db)).toEqual([]);
    // Three of its chases get pulled (a Legendary run): ~7 points gone.
    const pulled = await db.siteCopy.findMany({ where: { packId: "bk-blend", name: "OwnChase" }, take: 3 });
    await db.siteCopy.updateMany({ where: { id: { in: pulled.map((c) => c.id) } }, data: { status: "VAULTED" } });
    expect(await ev()).toBeLessThan(95);
    await keepBlendsInBand(db);
    expect(await ev()).toBeGreaterThanOrEqual(95);
  });

  it("own copies its draw leaves out (English-only / Japanese cap) don't count: the keeper sees the EV customers get", async () => {
    // Crown on Dec 20 2026 read 96.4% to the Reshuffle but sold at 94.1%: five own Japanese chases sat out of its 40% cap.
    // Here: 300 English source cards at 300 + 4 own English chases at 3,000 = 83.9% drawn; 6 own Japanese chases at 3,000
    // the English-only draw never counts would make it read 96.8%.
    await put("bk-src", "Src", 300, 300);
    await put("bk-blend", "OwnEn", 4, 3000);
    await put("bk-blend", "OwnJp", 6, 3000, "Japanese");
    for (let i = 0; i < 12; i++) await put("bk-lend", `LendPair${i}`, 2, 1500 + i * 100);
    expect(await ev()).toBeLessThan(85);
    const run = await keepBlendsInBand(db);
    expect(run[0]?.borrowed).toBeGreaterThan(0);
    expect(await ev()).toBeGreaterThanOrEqual(95);
    // The left-out Japanese copies were not moved.
    expect(await db.siteCopy.count({ where: { packId: "bk-blend", status: "POOLED", name: "OwnJp" } })).toBe(6);
  });

  it("staff cards staged on the pack and its lender don't stop the fix, and stay staged and unpublished (Dec 21 2026)", async () => {
    // Dec 21 2026: an Auto-Pick left staged for 37 minutes kept every lender out, and Sapphire fell to 79%.
    await put("bk-src", "Src", 300, 300);
    await put("bk-blend", "OwnChase", 8, 3000);
    for (let i = 0; i < 12; i++) await put("bk-lend", `LendPair${i}`, 2, 1500 + i * 100);
    for (const name of ["StagedLend", "StagedBlend"]) {
      await put("bk-lend", name, 1, 1000);
      await db.siteCopy.updateMany({ where: { name }, data: { status: "DRAFT", packId: null } });
    }
    const id = async (name: string) => (await db.siteCopy.findFirstOrThrow({ where: { name } })).id;
    const [addLend, addBlend, outLend] = [await id("StagedLend"), await id("StagedBlend"), await id("LendPair11")];
    expect((await stageRestock(db, "staff:t", "bk-lend", [addLend], "add")).staged).toBe(1);
    expect((await stageRestock(db, "staff:t", "bk-lend", [outLend], "remove")).staged).toBe(1);
    expect((await stageRestock(db, "staff:t", "bk-blend", [addBlend], "add")).staged).toBe(1);
    const staged = await db.siteRestock.findMany({ where: { status: "STAGED" }, orderBy: { id: "asc" } });
    expect(await ev()).toBeLessThan(95);
    const run = await keepBlendsInBand(db);
    expect(run[0]?.borrowed).toBeGreaterThan(0);
    expect(await ev()).toBeGreaterThanOrEqual(95);
    expect(await ev()).toBeLessThanOrEqual(98.89);
    // Exactly what staff staged is still waiting for them.
    expect(await db.siteRestock.findMany({ where: { status: "STAGED" }, orderBy: { id: "asc" } })).toEqual(staged);
    const byPack = (packId: string) => staged.find((r) => r.packId === packId)!.id;
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: addLend } })).toMatchObject({ status: "DRAFT", packId: null, restockId: byPack("bk-lend") });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: addBlend } })).toMatchObject({ status: "DRAFT", packId: null, restockId: byPack("bk-blend") });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: outLend } })).toMatchObject({ status: "POOLED", packId: "bk-lend", restockId: byPack("bk-lend") });
    expect(await db.siteCopy.count({ where: { restockId: { not: null } } })).toBe(3);
    // Each loan is one version on each side.
    const live = await db.siteRestock.findMany({ where: { status: "LIVE", actor: "auto-restock", note: { not: "Starting Pool" } } });
    expect(live.map((r) => r.note).sort()).toEqual(["Borrowed From Lender", "Lent To Blend"]);
  });

  it("over the band with staff cards staged: the Reshuffle still brings it down and leaves the staged cards", async () => {
    await put("bk-src", "Src", 300, 370);
    await put("bk-blend", "OwnHigh", 10, 2000);
    const own = await db.siteCopy.findMany({ where: { name: "OwnHigh" }, take: 2 });
    expect((await stageRestock(db, "staff:t", "bk-blend", own.map((c) => c.id), "remove")).staged).toBe(2);
    expect(await ev()).toBeGreaterThan(98.89);
    await keepBlendsInBand(db);
    expect(await ev()).toBeLessThanOrEqual(98.89);
    expect(await ev()).toBeGreaterThanOrEqual(95);
    // Staff's two staged removals are still in the pool, still staged.
    const after = await db.siteCopy.findMany({ where: { id: { in: own.map((c) => c.id) } } });
    for (const c of after) expect(c).toMatchObject({ status: "POOLED", packId: "bk-blend" });
    expect(after.every((c) => c.restockId != null)).toBe(true);
  });

  it("an inactive blend is left alone", async () => {
    await db.sitePack.update({ where: { id: "bk-blend" }, data: { active: false } });
    await put("bk-src", "Src", 300, 300);
    await put("bk-blend", "OwnChase", 4, 3000);
    expect(await keepBlendsInBand(db)).toEqual([]);
  });

  it("settings: on by default every 2 minutes; SITE_BLEND_KEEPER=off and SITE_BLEND_KEEPER_MIN; fill point", () => {
    expect(blendKeeperOn({})).toBe(true);
    expect(blendKeeperOn({ SITE_BLEND_KEEPER: "off" })).toBe(false);
    expect(blendKeeperMinutes({})).toBe(2);
    expect(blendKeeperMinutes({ SITE_BLEND_KEEPER_MIN: "5" })).toBe(5);
    expect(blendKeeperMinutes({ SITE_BLEND_KEEPER_MIN: "0" })).toBe(2);
    expect(blendFillTo({ aim: 96.95, hi: 98.89 })).toBe(97.92);
  });
});
