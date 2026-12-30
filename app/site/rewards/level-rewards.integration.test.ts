import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { awardXp, reverseXp } from "../../lib/cardbit-levels.server";
import { xpForLevel } from "../../lib/cardbit-levels";
import { SITE_REWARDS_SHOP as SHOP } from "../../lib/cardbit-flags.server";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { RINGS, levelRings, ringLock, ringPicker, ringUrl } from "../play/pass-rings";
import { levelUnlocks } from "../engage/unlocks.server";
import { levelCapFor, levelCapForEmail } from "./level-cap.server";
import { claimLevelRewards, claimLevelShip, clawLevelRewards, levelBits, levelRewardsView, levelShipCount, levelShipsPerMonth, levelStep } from "./level-rewards.server";

describe("Level Rewards schedule", () => {
  it("pays the approved amounts: 51,000 in all from 51 to 100, then 2,500 a star", () => {
    const all = Array.from({ length: 50 }, (_, i) => levelBits(51 + i));
    expect(all.reduce<number>((a, b) => a + b, 0)).toBe(51_000);
    expect([50, 51, 54, 55, 60, 65, 70, 75, 80, 85, 90, 95, 99, 100].map(levelBits)).toEqual([0, 500, 500, 1500, 2500, 1500, 2500, 5000, 2500, 1500, 2500, 1500, 500, 10000]);
    expect(levelStep(103)).toMatchObject({ label: "Star 3", star: 3, bits: 2_500, xpAt: 498_650 + 75_000 });
    expect(levelStep(60)).toMatchObject({ rank: "Titan", icon: { id: "vaultitan" }, ring: { id: "level-titan" }, ship: 1 });
    expect(levelStep(75)).toMatchObject({ rank: null, icon: { id: "meteorix" }, ring: null, ship: 2 });
    expect(levelStep(80).ship).toBeNull();
    expect([59, 60, 74, 75, 100].map(levelShipsPerMonth)).toEqual([0, 1, 1, 2, 2]);
    for (let s = 55; s <= 100; s += 5) expect(levelStep(s).icon).toBeTruthy();
    expect(RINGS.filter((r) => r.level).map((r) => r.level)).toEqual([60, 70, 80, 90, 100]);
    for (const r of RINGS.filter((x) => x.level)) for (const small of [false, true]) expect(existsSync("public" + ringUrl(r.id, small))).toBe(true);
  });

  it("opens by the switch: everyone, staff only, or nobody", () => {
    const env = (v?: string) => ({ SITE_LEVELS_100: v, SITE_STAFF_EMAILS: "boss@example.com" }) as unknown as NodeJS.ProcessEnv;
    expect([undefined, "off", "staff", "on"].map((v) => levelCapForEmail("a@example.com", env(v)))).toEqual([50, 50, 50, 100]);
    expect([undefined, "off", "staff", "on"].map((v) => levelCapForEmail("boss@example.com", env(v)))).toEqual([50, 50, 100, 100]);
    expect(ringPicker(null, null, new Set(), 50).rings.some((r) => r.level)).toBe(false);
    expect(ringPicker(null, null, new Set(levelRings(70)), 100).rings.filter((r) => r.level).map((r) => r.unlocked)).toEqual([true, true, false, false, false]);
    expect(ringLock("level-eternal", null, new Set(levelRings(89)))).toMatchObject({ code: "level", text: "Unlocks at Level 90." });
    expect(levelUnlocks(50)[51]).toBeUndefined();
    expect(levelUnlocks(100)[60]).toEqual(["2,500 Bonus Cardbits", "Titan Rank", "Vaultitan Icon", "Titan Ring"]);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe.skipIf(!url)("Level Rewards", () => {
  const ids: string[] = [];
  const saved = { ...process.env };
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(() => { process.env.CARDBIT_SITE = "on"; process.env.CARDBIT_LEVELS = "on"; process.env.SITE_LEVELS_100 = "on"; });
  afterEach(() => { for (const k of ["CARDBIT_SITE", "CARDBIT_LEVELS", "SITE_LEVELS_100", "SITE_STAFF_EMAILS"]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
  afterAll(async () => {
    const where = { customerId: { in: ids } };
    await db.sitePlayEvent.deleteMany({ where });
    await db.siteShipment.deleteMany({ where });
    await db.siteLedger.deleteMany({ where });
    await db.siteWallet.deleteMany({ where });
    await db.cardbitXpEvent.deleteMany({ where });
    await db.cardbitProfile.deleteMany({ where });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });
  let n = 0;
  const mk = async (xp: number) => {
    const c = await db.siteCustomer.create({ data: { email: `lr-${Date.now()}-${n++}@example.com` } });
    ids.push(c.id);
    if (xp) await db.cardbitProfile.create({ data: { shop: SHOP, customerId: c.id, xp } });
    return c.id;
  };
  const give = (customerId: string, key: string, xp: number) => db.$transaction((tx) => awardXp(tx, { shop: SHOP, customerId, eventKey: key, kind: "pack", xp }));
  /** What a staff pack reversal does: Cardbits back first (wallet row held), then the XP, then the level rewards. */
  const reverse = (customerId: string, key: string, refund = 0) => db.$transaction(async (tx) => {
    if (refund) await applyLedger(tx, { customerId, delta: refund, kind: "REFUND", idempotencyKey: `t-refund:${key}`, ref: key });
    await reverseXp(tx, SHOP, key, "test");
    return clawLevelRewards(tx, customerId, key);
  });

  it("lists what Levels 5 to 50 unlock, by level and with nothing to claim (Dec 30 2026)", async () => {
    const v = (await levelRewardsView(db, await mk(8_480)))!; // Level 30
    expect(v.early.map((s) => s.level)).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
    expect(v.early.filter((s) => s.reached).at(-1)?.level).toBe(30);
    expect(v.early[0]).toMatchObject({ xpAt: 80, spin: { name: "Ember Spin" }, rank: "Collector", extras: ["Streak Saver", "Hmm Emote"] });
    expect(v.early[0].icons.map((i) => i.name)).toEqual(["Zappix", "Cryobyte", "Gloopix"]);
    expect(v.nextEarly).toMatchObject({ label: "Level 35", xpAway: 5_090, pct: 0 });
    expect(v.ready).toHaveLength(0);
    expect((await levelRewardsView(db, await mk(42_400)))!.nextEarly).toBeNull();
  });
  it("pays every level already passed once, however the claim is sent", async () => {
    const c = await mk(150_252); // Level 70, like the top account on Dec 30
    const v = (await levelRewardsView(db, c))!;
    expect(v).toMatchObject({ level: 70, stars: 0, rank: "Celestial", claimed: 0, ship: { perMonth: 1, left: 1 }, next: { step: 71 } });
    expect(v.ready).toHaveLength(20);
    const all = v.readyBits; // 16 x 500 + 2 x 1,500 + 2 x 2,500
    expect(all).toBe(16_000);
    expect((await claimLevelRewards(db, c, 60)).bits).toBe(2_500);
    await expect(claimLevelRewards(db, c, 60)).rejects.toMatchObject({ code: "claimed" });
    await expect(claimLevelRewards(db, c, 71)).rejects.toMatchObject({ code: "not_reached" });
    await expect(claimLevelRewards(db, c, 50)).rejects.toMatchObject({ code: "unknown" });
    // Eight taps at once: the total is still paid exactly once.
    const many = await Promise.all(Array.from({ length: 8 }, () => claimLevelRewards(db, c, null)));
    expect(many.reduce((s, r) => s + r.bits, 0)).toBe(all - 2_500);
    expect(await balanceOf(db, c)).toBe(all);
    expect(await levelRewardsView(db, c)).toMatchObject({ ready: [], readyBits: 0, claimed: 20, claimedBits: all });
  });

  it("starts at Level 51 and shows the way there from Level 50", async () => {
    const c = await mk(42_400);
    expect(await levelRewardsView(db, c)).toMatchObject({ level: 50, ready: [], next: { step: 51, bits: 500, xpAway: 3_000, pct: 0 }, ship: { perMonth: 0, left: 0 } });
    expect(await claimLevelRewards(db, c, null)).toMatchObject({ claimed: [], bits: 0 });
    expect(await levelRewardsView(db, await mk(0))).toMatchObject({ level: 1, ready: [], next: { step: 51 } });
  });

  it("takes a level's Cardbits back when a reversed pack drops the account, and never pays a level more than once in total", async () => {
    const c = await mk(xpForLevel(54));
    await claimLevelRewards(db, c, null); // 51-54
    await give(c, `lr-a-${c}`, xpForLevel(55) - xpForLevel(54));
    expect((await claimLevelRewards(db, c, 55)).bits).toBe(1_500);
    expect(await reverse(c, `lr-a-${c}`)).toBe(1_500);
    expect(await reverse(c, `lr-a-${c}`)).toBe(0); // replay
    expect(await balanceOf(db, c)).toBe(2_000);
    // Reached again: claimable again for what was taken back.
    await give(c, `lr-b-${c}`, xpForLevel(55) - xpForLevel(54));
    expect((await claimLevelRewards(db, c, 55)).bits).toBe(1_500);
    // Spent before the next reversal: only 400 can go back, so only 400 is paid the third time.
    await db.$transaction((tx) => applyLedger(tx, { customerId: c, delta: -3_100, kind: "PACK", idempotencyKey: `lr-spend-${c}` }));
    expect(await reverse(c, `lr-b-${c}`)).toBe(400);
    expect(await balanceOf(db, c)).toBe(0);
    await give(c, `lr-c-${c}`, xpForLevel(55) - xpForLevel(54));
    expect((await claimLevelRewards(db, c, 55)).bits).toBe(400);
    await expect(claimLevelRewards(db, c, 55)).rejects.toMatchObject({ code: "claimed" });
  });

  it("a claim and a reversal at the same moment always settle, with nothing left paid", async () => {
    for (let i = 0; i < 6; i++) {
      const c = await mk(xpForLevel(52) - 1);
      await give(c, `lr-r-${c}`, 1);
      await claimLevelRewards(db, c, 51);
      await Promise.all([claimLevelRewards(db, c, 52).catch((e) => { expect(e.code).toBe("not_reached"); }), reverse(c, `lr-r-${c}`, 700)]);
      expect(await balanceOf(db, c)).toBe(500 + 700);
    }
  }, 60_000);

  it("adds 2,500 for each star past Level 100", async () => {
    const c = await mk(498_650 + 50_000);
    const v = (await levelRewardsView(db, c))!;
    expect(v).toMatchObject({ level: 100, stars: 2, rank: "Infinite", readyBits: 51_000 + 5_000, next: { step: 103, label: "Star 3", xpAway: 25_000 } });
    expect((await claimLevelRewards(db, c, null)).claimed).toHaveLength(52);
    expect(await balanceOf(db, c)).toBe(56_000);
  });

  it("gives one free shipment a month from Level 60 and two from 75; canceling gives it back", async () => {
    const jan = new Date("2027-01-05T18:00:00Z"), feb = new Date("2027-02-01T12:00:00Z");
    const ship = (customerId: string) => db.siteShipment.create({ data: { customerId, toName: "T", toAddress: {}, cardCount: 1, feeKind: "FREE", processBy: jan, idempotencyKey: `lr-ship-${Date.now()}-${n++}` } });
    const a = await mk(xpForLevel(60));
    expect(await levelShipCount(db, a, process.env, jan)).toBe(1);
    const s1 = await ship(a), s2 = await ship(a);
    // Two shipments at once: only one gets the free shipment.
    const got = await Promise.all([s1, s2].map((s) => db.$transaction((tx) => claimLevelShip(tx, a, s.id, jan))));
    expect(got.filter(Boolean)).toHaveLength(1);
    expect(await levelShipCount(db, a, process.env, jan)).toBe(0);
    await db.siteShipment.update({ where: { id: got[0] ? s1.id : s2.id }, data: { status: "CANCELED" } });
    expect(await levelShipCount(db, a, process.env, jan)).toBe(1);
    expect(await levelShipCount(db, a, process.env, feb)).toBe(1); // no carry-over
    expect(await levelShipCount(db, await mk(xpForLevel(75)), process.env, jan)).toBe(2);
    expect(await levelShipCount(db, await mk(xpForLevel(59)), process.env, jan)).toBe(0);
  });

  it("stays closed to customers while it is off or staff only", async () => {
    const c = await mk(150_252);
    for (const mode of ["off", "staff"]) {
      process.env.SITE_LEVELS_100 = mode;
      expect(await levelRewardsView(db, c)).toBeNull();
      expect(await levelShipCount(db, c)).toBe(0);
      expect(await db.$transaction((tx) => claimLevelShip(tx, c, "x"))).toBe(false);
      await expect(claimLevelRewards(db, c, null)).rejects.toMatchObject({ code: "off" });
    }
    process.env.SITE_STAFF_EMAILS = (await db.siteCustomer.findUniqueOrThrow({ where: { id: c } })).email;
    expect(await levelCapFor(db, c)).toBe(100);
    expect(await levelRewardsView(db, c)).toMatchObject({ level: 70 });
  });
});
