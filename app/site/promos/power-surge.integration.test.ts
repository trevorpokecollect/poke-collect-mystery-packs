import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SURGE_ODDS, pickSurge, surgeForOpening, surgeView } from "./power-surge.server";
import { doubleDayView } from "./topup-event.server";
import { clearEventCache, createEvent } from "../engage/events.server";
import { openingRewards, reverseOpeningRewards, siteRewardsForOpening } from "../rewards/rewards.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

const FLAGS = ["CARDBIT_SITE", "CARDBIT_LEVELS", "CARDBIT_SPARKS"];

describe("surge tables", () => {
  it("adds up to 100%, never under 2x, and rolls in order", () => {
    for (const t of Object.values(SURGE_ODDS)) {
      expect(t.reduce((n, [, w]) => n + w, 0)).toBe(10_000);
      expect(Math.min(...t.map(([x]) => x))).toBe(2);
    }
    expect([0, 5999, 6000, 8499, 8500, 9499, 9500, 9999].map((r) => pickSurge(1, r))).toEqual([2, 2, 3, 3, 5, 5, 10, 10]);
  });
});

describe.skipIf(!url)("power surge", () => {
  let a = "";
  const keep = { ...process.env };
  beforeAll(() => {
    for (const k of FLAGS) process.env[k] = "on";
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    a = (await db.siteCustomer.upsert({ where: { email: "srg-a@example.com" }, update: {}, create: { email: "srg-a@example.com" } })).id;
    await db.siteEvent.deleteMany({});
    await db.appValue.deleteMany({ where: { key: { startsWith: "surge:" } } });
    await db.siteOpening.deleteMany({ where: { customerId: a } });
    clearEventCache();
  });
  afterAll(async () => {
    for (const k of FLAGS) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; }
    await db.$disconnect();
  });
  const span = { startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() };
  const event = (kind: string, multiplier: number) => createEvent(db, "test", { kind, multiplier, ...span });
  const opening = async (priceBits = 1000) => {
    const pack = (await db.sitePack.findFirst()) ?? (await db.sitePack.create({ data: { id: "srg-pack", title: "Test", priceBits: 1000, cardsPerPack: 1 } as never }));
    return db.siteOpening.create({ data: { customerId: a, packId: pack.id, priceBits, sealed: false } });
  };
  // One paid pack the way the store pays it: roll, then XP and Sparks at that multiplier.
  const pay = (id: string, r: number) => db.$transaction(async (tx) => {
    const s = await surgeForOpening(tx, a, id, { priceBits: 1000 }, new Date(), () => r);
    return { s, r: await siteRewardsForOpening(tx, a, id, 1000, 300, null, s?.x) };
  });

  it("does nothing without the event or for free packs", async () => {
    const o = await opening();
    expect((await pay(o.id, 9999)).s).toBeNull();
    await event("power_surge", 1);
    expect(await db.$transaction((tx) => surgeForOpening(tx, a, o.id, { priceBits: 0 }))).toBeNull();
  });

  it("pays XP and Sparks at the rolled multiplier, once, instead of the Double event", async () => {
    const plain = await pay((await opening()).id, 0);
    expect(plain.r).toEqual({ xp: 10, sparks: 14 });
    await event("double_xp", 2); await event("double_sparks", 2); await event("power_surge", 1);
    for (const [r, x] of [[0, 2], [6000, 3], [8500, 5], [9999, 10]] as const) {
      const o = await opening();
      const first = await pay(o.id, r);
      expect(first.s?.x).toBe(x);
      expect(first.r).toEqual({ xp: 10 * x, sparks: 14 * x });
      // A retry with another roll changes nothing.
      const again = await pay(o.id, 0);
      expect(again).toEqual(first);
      expect((await openingRewards(db, a, [o.id])).get(o.id)).toMatchObject({ xp: 10 * x, sparks: 14 * x, surge: { x } });
    }
  });

  it("a staff reversal takes the whole surge back", async () => {
    await event("power_surge", 1);
    const o = await opening();
    const total = async () => (await db.cardbitXpEvent.aggregate({ where: { customerId: a }, _sum: { xp: true } }))._sum.xp ?? 0;
    const before = await total();
    await pay(o.id, 9999);
    expect(await total()).toBe(before + 100);
    await db.$transaction((tx) => reverseOpeningRewards(tx, [o.id], "test"));
    expect(await total()).toBe(before);
  });

  it("shows its bar, and a plain Double day has one without a Top-Up Bonus", async () => {
    expect(await surgeView(db)).toBeNull();
    expect(await doubleDayView(db)).toBeNull();
    await event("double_xp", 2); await event("double_sparks", 2); await event("power_surge", 1);
    expect((await surgeView(db))?.odds).toEqual([{ x: 2, pct: 60 }, { x: 3, pct: 25 }, { x: 5, pct: 10 }, { x: 10, pct: 5 }]);
    expect((await doubleDayView(db))?.also).toEqual(["Double XP", "Double Sparks"]);
    await expect(event("power_surge", 3)).rejects.toThrow();
  });
});
