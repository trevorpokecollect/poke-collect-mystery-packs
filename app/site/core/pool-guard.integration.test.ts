// Pool safety check (Dec 16 2026) end to end: staff publish refused over the band, typed override, Mythic cap, alert mode,
// and the money watch catching a pool that went over its band through a price change (no pool write).
import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { PoolGuardRefused, publishRestock, runAutoRestock, savePackEv, stageRestock } from "./restock.server";
import { moneyLines, wirePoolGuardSink } from "./money-watch.server";
import { DEFAULT_MIX } from "../store/tiers";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
let seq = 0;
async function stock(key: string, n: number, retail: number) {
  for (let i = 0; i < n; i += 5)
    await receiveSiteIntake(db, {
      eventKey: `${key}:${i}`, quantity: Math.min(5, n - i), title: `${key} - 1/100`, game: "pokemon", setName: "Guard Set", number: `${++seq}/100`,
      name: key, finish: "Holofoil", language: "English", condition: "Near Mint", priceBits: retail, buybackBits: Math.round(retail * 0.9),
    } as never);
  return db.siteCopy.findMany({ where: { name: key }, orderBy: { id: "asc" } });
}
const ids = (cs: { id: string }[]) => cs.map((c) => c.id);
const pooled = () => db.siteCopy.count({ where: { packId: "cobalt", status: "POOLED" } });
let pack0: Prisma.JsonValue = null;
const wipe = async () => {
  await db.siteStaffAction.deleteMany({ where: { action: "pool_guard" } });
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:money-watch" } } });
  await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, targetEvPct: null, evBandPct: 5, tierMix: Prisma.DbNull, topTierMin: null, tierRules: pack0 ?? Prisma.DbNull, autoDrafts: false } });
};

describe.skipIf(!url)("pool safety check (Dec 16 2026)", () => {
  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    pack0 = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).tierRules;
    wirePoolGuardSink(db);
  });
  beforeEach(async () => {
    delete process.env.SITE_POOL_GUARD;
    delete process.env.SITE_POOL_GUARD_SLACK;
    await wipe();
    await savePackEv(db, "cobalt", { targetEvPct: 95, evBandPct: 3 }); // band 92-98
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    await db.$disconnect();
  });

  it("refuses a staff publish that pushes EV over the band (nothing changes), allows it with a typed override, and records both", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    const base = await stock("GuardBase", 20, Math.round(price * 0.95));
    await stageRestock(db, "staff:t", "cobalt", ids(base), "add");
    await publishRestock(db, "staff:t", "cobalt");
    expect(await pooled()).toBe(20);
    const big = await stock("GuardBig", 1, price * 3); // like the 9:38 AM Legendary Treasures add
    await stageRestock(db, "staff:t", "cobalt", ids(big), "add");
    const err = await publishRestock(db, "staff:t", "cobalt").catch((e) => e);
    expect(err).toBeInstanceOf(PoolGuardRefused);
    expect((err as PoolGuardRefused).violations.map((v) => v.rule)).toEqual(["ev"]);
    expect(await pooled()).toBe(20); // rolled back
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: big[0].id } })).restockId).not.toBeNull(); // still staged
    // A too-short reason is not an override.
    await expect(publishRestock(db, "staff:t", "cobalt", null, "ok")).rejects.toBeInstanceOf(PoolGuardRefused);
    const v = await publishRestock(db, "staff:t", "cobalt", "Trevor's chase", "Trevor approved this chase");
    expect((v.addIds as string[]).length).toBe(1);
    expect(await pooled()).toBe(21);
    await new Promise((r) => setTimeout(r, 200)); // sink writes outside the transaction
    const rows = await db.siteStaffAction.findMany({ where: { action: "pool_guard", orderRef: "cobalt" }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => (r.detail as { refused: boolean }).refused)).toEqual([true, true, false]);
    expect((rows[2].detail as { override: string }).override).toBe("Trevor approved this chase");
  });

  it("alert mode lets the change through but still records it; a change that lowers a high pool is always allowed", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    process.env.SITE_POOL_GUARD = "alert";
    const hot = await stock("GuardHot", 5, Math.round(price * 1.04));
    await stageRestock(db, "staff:t", "cobalt", ids(hot), "add");
    await publishRestock(db, "staff:t", "cobalt");
    expect(await pooled()).toBe(5);
    delete process.env.SITE_POOL_GUARD;
    const cool = await stock("GuardCool", 5, Math.round(price * 0.9));
    await stageRestock(db, "staff:t", "cobalt", ids(cool), "add");
    await publishRestock(db, "staff:t", "cobalt"); // 104% -> 97%: allowed
    expect(await pooled()).toBe(10);
  });

  it("Mythic rule: second Mythic refused (cap 1), allowed when SITE_MYTHIC_RULES raises the cap, refused over the value share", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    const mix = [...DEFAULT_MIX.map((t) => ({ ...t })), { name: "Mythic", pct: 0.5 }];
    await db.sitePack.update({ where: { id: "cobalt" }, data: { tierMix: mix as never, topTierMin: price * 5 } });
    process.env.SITE_POOL_GUARD_SLACK = "20"; // isolate the Mythic rule from the EV rule
    process.env.SITE_MYTHIC_RULES = '{"cobalt":{"sharePct":20}}'; // one 6x Mythic in 61 packs = 9.8% of the value
    const base = await stock("MythBase", 60, Math.round(price * 0.88));
    const m1 = await stock("MythOne", 1, price * 6);
    await stageRestock(db, "staff:t", "cobalt", [...ids(base), ...ids(m1)], "add");
    await publishRestock(db, "staff:t", "cobalt");
    const m2 = await stock("MythTwo", 1, price * 6);
    await stageRestock(db, "staff:t", "cobalt", ids(m2), "add");
    const err = await publishRestock(db, "staff:t", "cobalt").catch((e) => e);
    expect((err as PoolGuardRefused).violations.map((v) => v.rule)).toEqual(["mythic"]);
    process.env.SITE_MYTHIC_RULES = '{"cobalt":{"cap":3,"sharePct":20}}';
    try {
      await publishRestock(db, "staff:t", "cobalt"); // 2 Mythics = 19.4% of the value: allowed
      const m3 = await stock("MythThree", 1, price * 6);
      await stageRestock(db, "staff:t", "cobalt", ids(m3), "add");
      const share = await publishRestock(db, "staff:t", "cobalt").catch((e) => e); // 3 = 28.6% > 20%
      expect((share as PoolGuardRefused).violations.map((v) => v.message).join()).toMatch(/of cobalt's value in Mythics/);
    } finally {
      delete process.env.SITE_MYTHIC_RULES;
    }
    expect(await pooled()).toBe(62);
  });

  it("auto restock: a Mythic refill the safety check would refuse goes in with room made for it (Dec 17 2026)", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    const mix = [...DEFAULT_MIX.map((t) => ({ ...t })), { name: "Mythic", pct: 0.5 }];
    await db.sitePack.update({ where: { id: "cobalt" }, data: { tierMix: mix as never, topTierMin: price * 5, autoDrafts: true } });
    // Range 94-96 with no slack: the refill's own check (ceiling ~96.8) passes the Mythic, the safety check would not,
    // like the Booster Mystery Box's stale draw factor (Dec 17 2026).
    await savePackEv(db, "cobalt", { targetEvPct: 95, evBandPct: 1 });
    process.env.SITE_POOL_GUARD_SLACK = "0";
    process.env.SITE_MYTHIC_RULES = '{"cobalt":{"sharePct":20}}';
    try {
      const base = await stock("RoomBase", 60, Math.round(price * 0.894)); // + Mythic = ~96.1% EV
      await stageRestock(db, "staff:t", "cobalt", ids(base), "add");
      await publishRestock(db, "staff:t", "cobalt");
      // Cheap Drafts still inside their 2-hour hold: not in the automatic batch, but the room-making plan may use them.
      await stock("RoomCheap", 20, Math.round(price * 0.5));
      // A sold-back Mythic-value card: alone it lifts EV over what the safety check allows.
      const m = await stock("RoomMythic", 1, price * 5);
      await db.siteCopy.updateMany({ where: { id: m[0].id }, data: { autoRestock: true } });
      await runAutoRestock(db, { force: true });
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: m[0].id } })).status).toBe("POOLED");
      const last = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt" }, orderBy: { version: "desc" } });
      expect(last).toMatchObject({ note: "Mythic Refill", actor: "auto-restock", auto: true });
      await new Promise((r) => setTimeout(r, 200));
      const refused = await db.siteStaffAction.findMany({ where: { action: "pool_guard", orderRef: "cobalt" } });
      expect(refused.filter((r) => (r.detail as { refused: boolean }).refused)).toEqual([]);
      const pool = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" } });
      const ev = (pool.reduce((a, c) => a + (c.retailBits ?? 0), 0) / pool.length / price) * 100;
      expect(ev).toBeLessThanOrEqual(96);
    } finally {
      delete process.env.SITE_MYTHIC_RULES;
    }
  });

  it("money watch: a price change that lifts a pool over its band (no pool write) is reported, and refusals are listed", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    const base = await stock("WatchBase", 10, Math.round(price * 0.95));
    await stageRestock(db, "staff:t", "cobalt", ids(base), "add");
    await publishRestock(db, "staff:t", "cobalt");
    expect((await moneyLines(db)).filter((l) => l.key.endsWith(":cobalt"))).toEqual([]);
    // Card Broker price refresh: +20% on every copy -> 114% EV, positive-loop.
    await db.sitePrice.updateMany({ data: { retailBits: Math.round(price * 1.14) } });
    const lines = (await moneyLines(db)).filter((l) => l.key.endsWith(":cobalt"));
    expect(lines.map((l) => [l.key, l.level])).toEqual([["loop:cobalt", "critical"]]);
  });
});
