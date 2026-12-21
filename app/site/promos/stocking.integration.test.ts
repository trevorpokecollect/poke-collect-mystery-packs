import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { STOCKING_ODDS, amountFor, pickKind, reverseStockingForOpening, stockingForOpening, stockingFreeReady, stockingsFor, stockingView } from "./stocking.server";
import { clearEventCache, createEvent } from "../engage/events.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("stocking tables", () => {
  it("adds up to 100% and rolls in order", () => {
    for (const t of Object.values(STOCKING_ODDS)) expect(t.reduce((n, [, w]) => n + w, 0)).toBe(10_000);
    expect(pickKind(1, 0)).toBe("sparks");
    expect(pickKind(1, 4499)).toBe("sparks");
    expect(pickKind(1, 4500)).toBe("xp");
    expect(pickKind(1, 7000)).toBe("bits");
    expect(pickKind(1, 9000)).toBe("bits_big");
    expect(pickKind(1, 9799)).toBe("bits_big");
    expect(pickKind(1, 9800)).toBe("free_pack");
    expect(pickKind(2, 9500)).toBe("free_pack");
  });
  it("pays by pack price", () => {
    expect(amountFor("bits", 1000)).toBe(50);
    expect(amountFor("bits_big", 1000)).toBe(200);
    expect(amountFor("bits", 100)).toBe(10);
    expect(amountFor("sparks", 1000, 100)).toBe(100);
    expect(amountFor("sparks", 6500, 150)).toBe(975);
  });
});

describe.skipIf(!url)("stocking stuffers", () => {
  let a = "";
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    a = (await db.siteCustomer.upsert({ where: { email: "stk-a@example.com" }, update: {}, create: { email: "stk-a@example.com" } })).id;
    await db.siteEvent.deleteMany({});
    await db.appValue.deleteMany({ where: { key: { startsWith: "stocking" } } });
    await db.siteLedger.deleteMany({ where: { customerId: a } });
    await db.siteWallet.deleteMany({ where: { customerId: a } });
    await db.siteOpening.deleteMany({ where: { customerId: a } });
    clearEventCache();
  });
  afterAll(() => db.$disconnect());

  const event = () => createEvent(db, "test", { kind: "pack_bonus", multiplier: 1, capBits: 500, startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() });
  const pack = async () => (await db.sitePack.findFirst()) ?? db.sitePack.create({ data: { id: "stk-pack", title: "Test", priceBits: 1000, cardsPerPack: 1 } as never });
  const opening = async (priceBits = 1000) => db.siteOpening.create({ data: { customerId: a, packId: (await pack()).id, priceBits, sealed: false } });

  it("does nothing without the event or for free packs", async () => {
    const o = await opening();
    expect(await db.$transaction((tx) => stockingForOpening(tx, a, o.id, { id: o.packId, priceBits: 1000 }))).toBeNull();
    await event();
    expect(await db.$transaction((tx) => stockingForOpening(tx, a, o.id, { id: o.packId, priceBits: 0 }))).toBeNull();
  });

  it("rolls once per opening, shows the same stocking on replay, and pays it", async () => {
    const ev = await event();
    expect((await stockingView(db))?.odds.find((x) => x.kind === "free_pack")?.pct).toBe(2);
    const kinds = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const o = await opening();
      const first = await db.$transaction((tx) => stockingForOpening(tx, a, o.id, { id: o.packId, priceBits: 1000 }));
      const again = await db.$transaction((tx) => stockingForOpening(tx, a, o.id, { id: o.packId, priceBits: 1000 }));
      expect(again).toEqual(first);
      expect(first?.eventId).toBe(ev.id);
      kinds.add(first!.kind);
      expect((await stockingsFor(db, a, [o.id])).get(o.id)).toEqual(first);
      if (first!.kind === "bits" || first!.kind === "bits_big") {
        const rows = await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}` } });
        expect(rows.map((r) => r.delta)).toEqual([first!.amount]);
        await db.$transaction((tx) => reverseStockingForOpening(tx, o.id, "test"));
        expect((await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}:reverse` } })).map((r) => r.delta)).toEqual([-first!.amount]);
      }
    }
    expect(kinds.size).toBeGreaterThan(1);
  });

  it("a Free Pack stocking waits until used, then is gone", async () => {
    await event();
    const o = await opening();
    // Force a free pack: write the roll the way the server does.
    await db.appValue.create({ data: { key: `stocking-free:${a}`, value: JSON.stringify([{ openingId: o.id, eventId: "e", target: 500, at: new Date().toISOString() }]) } });
    const ready = await stockingFreeReady(db, a);
    expect(ready?.eventId).toBe(`stk_${o.id}`);
    expect(ready?.source).toBe("stocking");
    await db.siteOpening.create({ data: { customerId: a, packId: o.packId, priceBits: 0, sealed: false, promo: `topup-spin:stk_${o.id}` } });
    expect(await stockingFreeReady(db, a)).toBeNull();
  });
});

describe.skipIf(!url)("unlimited free packs", () => {
  it("gives one free pack per full $50 topped up during an Every event", async () => {
    const { topupSpinFor } = await import("./topup-spin.server");
    const c = (await db.siteCustomer.upsert({ where: { email: "stk-u@example.com" }, update: {}, create: { email: "stk-u@example.com" } })).id;
    await db.siteEvent.deleteMany({}); clearEventCache();
    await db.siteOpening.deleteMany({ where: { customerId: c } });
    await db.siteTopup.deleteMany({ where: { customerId: c } });
    const ev = await createEvent(db, "test", { kind: "topup_spin", multiplier: 50, capBits: 500, title: "Free Pack for Every $50 Topped Up", startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() });
    const mk = (cents: number) => db.siteTopup.create({ data: { customerId: c, kind: "CARDBITS", status: "CREDITED", cents, baseBits: cents, bonusBits: 0, billingState: "AL", billingZip: "35758" } as never });
    await mk(12_000); await mk(4_000); await mk(5_000);
    const pack = (await db.sitePack.findFirst())!;
    for (let n = 1; n <= 3; n++) {
      const r = await topupSpinFor(db, c);
      expect(r.ready?.eventId).toBe(`${ev.id}#${n}`);
      expect(r.offer?.every).toBe(true);
      await db.siteOpening.create({ data: { customerId: c, packId: pack.id, priceBits: 0, sealed: false, promo: `topup-spin:${ev.id}#${n}` } });
    }
    expect((await topupSpinFor(db, c)).ready).toBeNull();
  });
});
