// Pool safety check (Dec 16 2026) end to end: staff publish refused over the band, typed override, Mythic cap, alert mode,
// and the money watch catching a pool that went over its band through a price change (no pool write).
import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { exactEvCards, PoolGuardRefused, publishRestock, reshufflePack, runAutoRestock, savePackEv, stageRestock } from "./restock.server";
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
      expect((share as PoolGuardRefused).violations.map((v) => v.message).join()).toMatch(/of Mystery Pack's value in Mythics/);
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

  it("cheap pack with no Mythic: one at up to 1.5x the floor is allowed, borrowed from Gold's extra copies, room made (Dec 17 2026)", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    const gold = await db.sitePack.findUniqueOrThrow({ where: { id: "gold" } });
    const mix = [...DEFAULT_MIX.map((t) => ({ ...t })), { name: "Mythic", pct: 0.5 }];
    await db.sitePack.update({ where: { id: "cobalt" }, data: { tierMix: mix as never, topTierMin: price * 5, autoDrafts: true } });
    try {
      await db.sitePack.update({ where: { id: "gold" }, data: { active: true, targetEvPct: null, tierMix: Prisma.DbNull, topTierMin: null, autoDrafts: false } });
      // Cobalt sits inside its band (92-98) with a Mythic tier but no Mythic, and no Draft is worth a Mythic.
      const base = [...(await stock("LoanBase", 40, Math.round(price * 0.9))), ...(await stock("LoanHigh", 10, Math.round(price * 1.2)))];
      await stageRestock(db, "staff:t", "cobalt", ids(base), "add");
      await publishRestock(db, "staff:t", "cobalt");
      await stock("LoanCheap", 20, Math.round(price * 0.5)); // in their 2-hour hold: only the room-making plan uses them
      // Gold holds 2 copies of a Mythic-value card (5.5x cobalt's price: over 3% of cobalt's value, under 1.5x its floor)
      // and 1 copy of another (never lent: Gold keeps every printing).
      const two = await stock("LoanPair", 2, price * 5.5);
      const solo = await stock("LoanSolo", 1, price * 5.2);
      const filler = await stock("GoldFill", 10, Math.round(gold.priceBits * 0.9));
      await stageRestock(db, "staff:t", "gold", ids([...two, ...solo, ...filler]), "add");
      await publishRestock(db, "staff:t", "gold", null, "test setup for gold");
      await runAutoRestock(db, { force: true });
      const cobalt = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" } });
      expect(cobalt.filter((c) => c.name === "LoanPair" || c.name === "LoanSolo").map((c) => c.name)).toEqual(["LoanPair"]);
      expect(await db.siteCopy.count({ where: { packId: "gold", status: "POOLED", name: "LoanPair" } })).toBe(1);
      expect(await db.siteCopy.count({ where: { packId: "gold", status: "POOLED", name: "LoanSolo" } })).toBe(1);
      const worth: Record<string, number> = { LoanBase: 0.9, LoanHigh: 1.2, LoanCheap: 0.5, LoanPair: 5.5 };
      const ev = (cobalt.reduce((a, c) => a + Math.round(price * worth[c.name]), 0) / cobalt.length / price) * 100;
      expect(ev).toBeLessThanOrEqual(98.5);
      expect(ev).toBeGreaterThanOrEqual(92);
      const notes = (await db.siteRestock.findMany({ where: { status: "LIVE" }, orderBy: { createdAt: "asc" } })).map((r) => `${r.packId}:${r.note}`);
      expect(notes).toContain("gold:Mythic lent to Mystery Pack");
      expect(notes).toContain("cobalt:Mythic Refill");
      await new Promise((r) => setTimeout(r, 200));
      const refused = await db.siteStaffAction.findMany({ where: { action: "pool_guard" } });
      expect(refused.filter((r) => (r.detail as { refused: boolean }).refused)).toEqual([]);
    } finally {
      await db.sitePack.update({ where: { id: "gold" }, data: { active: gold.active, targetEvPct: gold.targetEvPct, tierMix: gold.tierMix ?? Prisma.DbNull, topTierMin: gold.topTierMin, autoDrafts: gold.autoDrafts } });
    }
  });

  it("pools borrow from pools: a pack short in a tier borrows spare copies from another pack, both stay in range (Dec 17 2026)", async () => {
    const price = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits;
    const gold = await db.sitePack.findUniqueOrThrow({ where: { id: "gold" } });
    const mins = [0.5, 0.8, 1.5].map((x) => Math.round(price * x));
    const mix = DEFAULT_MIX.map((t, i) => (i > 0 && i < 4 ? { ...t, min: mins[i - 1] } : { ...t }));
    await db.sitePack.update({ where: { id: "cobalt" }, data: { tierMix: mix as never, topTierMin: price * 3, autoDrafts: true } });
    try {
      await db.sitePack.update({ where: { id: "gold" }, data: { active: true, tierMix: Prisma.DbNull, topTierMin: null, autoDrafts: true } });
      await savePackEv(db, "gold", { targetEvPct: 95, evBandPct: 5 });
      // Cobalt (band 92-98): 48 cards, no Epic (8% share = 4 short).
      const base = [
        ...(await stock("BorC", 25, Math.round(price * 0.48))),
        ...(await stock("BorU", 13, Math.round(price * 0.75))),
        ...(await stock("BorR", 8, Math.round(price * 1.3))),
        ...(await stock("BorL", 2, Math.round(price * 6.1))),
      ];
      await stageRestock(db, "staff:t", "cobalt", ids(base), "add");
      await publishRestock(db, "staff:t", "cobalt");
      // Gold holds 4 copies of an Epic-range card for cobalt, and its own fillers.
      const spare = await stock("BorSpare", 4, Math.round(price * 1.6));
      const fill = await stock("BorGold", 30, Math.round(gold.priceBits * 0.97));
      await stageRestock(db, "staff:t", "gold", ids([...spare, ...fill]), "add");
      await publishRestock(db, "staff:t", "gold", null, "test setup for gold");
      const r = await runAutoRestock(db, { force: true });
      expect((r as { poolBorrow?: unknown[] }).poolBorrow?.length).toBe(1);
      const lent = await db.siteCopy.count({ where: { packId: "cobalt", status: "POOLED", name: "BorSpare" } });
      expect(lent).toBeGreaterThanOrEqual(2);
      expect(await db.siteCopy.count({ where: { packId: "gold", status: "POOLED", name: "BorSpare" } })).toBe(4 - lent);
      const notes = (await db.siteRestock.findMany({ where: { status: "LIVE" }, orderBy: { createdAt: "asc" } })).map((x) => `${x.packId}:${x.note}`);
      expect(notes.some((n) => n.startsWith("gold:Lent To"))).toBe(true);
      expect(notes.some((n) => n.startsWith("cobalt:Borrowed From"))).toBe(true);
      const pool = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" } });
      const ev = (pool.reduce((a, c) => a + (c.retailBits ?? 0), 0) / pool.length / price) * 100;
      expect(ev).toBeLessThanOrEqual(98);
    } finally {
      await db.sitePack.update({ where: { id: "gold" }, data: { active: gold.active, targetEvPct: gold.targetEvPct, evBandPct: gold.evBandPct, tierMix: gold.tierMix ?? Prisma.DbNull, topTierMin: gold.topTierMin, autoDrafts: gold.autoDrafts } });
    }
  });

  it("Mythic refill in a box: priciest Legendary items swap back out so the exact EV fits (Dec 17 2026)", async () => {
    const box = await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } });
    const pack = (key: string, n: number, retail: number) =>
      receiveSiteIntake(db, {
        eventKey: `box:${key}`, quantity: n, title: `${key} Booster Pack`, game: "pokemon", setName: `Box ${key}`, number: "Sealed",
        name: `${key} Booster Pack`, finish: "Sealed", condition: "Sealed", tcgplayerId: 70000 + ++seq, kind: "sealed", sealedType: "Booster Pack",
        weightOz: 1, language: "English", priceBits: retail, buybackBits: Math.round(retail * 0.9),
      } as never).then(async () => {
        const cs = await db.siteCopy.findMany({ where: { name: `${key} Booster Pack` } });
        for (const c of cs) val.set(c.id, retail);
        return cs;
      });
    const val = new Map<string, number>();
    process.env.SITE_MYTHIC_RULES = '{"booster-box":{"sharePct":60}}';
    try {
      const mix = [...DEFAULT_MIX.map((t) => ({ ...t })), { name: "Mythic", pct: 0.5 }];
      await db.sitePack.update({ where: { id: "booster-box" }, data: { active: true, priceBits: 5000, tierMix: mix as never, topTierMin: 11000, autoDrafts: false } });
      const priced = { ...box, priceBits: 5000 };
      const all = [];
      for (let i = 0; i < 60; i++) all.push(...(await pack(`Cheap${i}`, 3, 300 + i * 5)));
      const solo = await pack("LegSolo", 1, 10000); // the only copy of its product: never taken out
      const legs = [...(await pack("LegA", 4, 9000)), ...(await pack("LegB", 4, 8000)), ...(await pack("LegC", 1, 7000)), ...solo];
      all.push(...legs);
      const card = (c: { id: string; printingKey: string }) => ({ id: c.id, key: c.printingKey, language: "English", v: val.get(c.id) ?? 0 });
      const before = exactEvCards(priced, all.map(card))!;
      await savePackEv(db, "booster-box", { targetEvPct: Math.round(before), evBandPct: 1 });
      await stageRestock(db, "staff:t", "booster-box", ids(all), "add");
      await publishRestock(db, "staff:t", "booster-box", null, "test setup for the box");
      const [m] = await pack("Mythic", 1, 12000);
      expect(exactEvCards(priced, [...all, m].map(card))!).toBeGreaterThan(Math.round(before) + 1.5); // no room as is
      await reshufflePack(db, "auto-restock", "booster-box", true, { forceAdd: m.id });
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: m.id } })).status).toBe("POOLED");
      const pool = await db.siteCopy.findMany({ where: { packId: "booster-box", status: "POOLED" } });
      expect(exactEvCards(priced, pool.map(card))!).toBeLessThanOrEqual(Math.round(before) + 1.5);
      // Extra copies of the priciest multi-copy Legendary made room; every product kept at least one copy.
      expect(pool.some((c) => c.id === solo[0].id)).toBe(true);
      expect(pool.filter((c) => c.name === "LegA Booster Pack").length).toBeLessThan(4);
      for (const k of new Set(all.map((c) => c.printingKey))) expect(pool.some((c) => c.printingKey === k)).toBe(true);
      const last = await db.siteRestock.findFirstOrThrow({ where: { packId: "booster-box" }, orderBy: { version: "desc" } });
      expect(last.note).toBe("Mythic Refill");
    } finally {
      delete process.env.SITE_MYTHIC_RULES;
      await db.siteRestock.deleteMany({ where: { packId: "booster-box" } });
      await db.siteCopy.deleteMany({ where: { setName: { startsWith: "Box " } } });
      await db.sitePack.update({ where: { id: "booster-box" }, data: { active: box.active, priceBits: box.priceBits, targetEvPct: box.targetEvPct, evBandPct: box.evBandPct, tierMix: box.tierMix ?? Prisma.DbNull, topTierMin: box.topTierMin, autoDrafts: box.autoDrafts } });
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

  it("the refusal and the alert email name the pack by its title, never its id (Dec 26 2026)", async () => {
    const pack = await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } });
    const price = pack.priceBits;
    await stageRestock(db, "staff:t", "cobalt", ids(await stock("NameBase", 10, Math.round(price * 0.95))), "add");
    await publishRestock(db, "staff:t", "cobalt");
    await stageRestock(db, "staff:t", "cobalt", ids(await stock("NameBig", 1, price * 3)), "add");
    const err = (await publishRestock(db, "staff:t", "cobalt").catch((e) => e)) as Error;
    expect(err.message).toMatch(/^Blocked by the pool safety check: this change would take Mystery Pack to /);
    await new Promise((r) => setTimeout(r, 200)); // sink writes outside the transaction
    // A reason logged before Dec 26 2026, with the pack's id in it.
    await db.siteStaffAction.create({ data: { action: "pool_guard", actor: "auto-restock", orderType: "POOL", orderRef: "prism", reason: "would take prism to 105.73% EV (was 103.68%; range tops out at 98.89%)", detail: { refused: true } } });
    const text = (await moneyLines(db)).filter((l) => l.key.startsWith("guard:")).map((l) => l.text);
    expect(text).toEqual([
      expect.stringMatching(/^Refused: Mystery Pack change by staff:t: would take Mystery Pack to /),
      "Refused: Booster Pack change by auto-restock: would take Booster Pack to 105.73% EV (was 103.68%; range tops out at 98.89%)",
    ]);
    expect(text.join()).not.toMatch(/cobalt|prism/);
    // Renamed in Card Broker: the next alert follows.
    await db.sitePack.update({ where: { id: "cobalt" }, data: { title: "Enigma Pack" } });
    try {
      expect((await publishRestock(db, "staff:t", "cobalt").catch((e) => e)).message).toMatch(/would take Enigma Pack to /);
    } finally {
      await db.sitePack.update({ where: { id: "cobalt" }, data: { title: pack.title } });
    }
  });
});
