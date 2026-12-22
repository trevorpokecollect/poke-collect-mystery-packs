import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PresentError, pickPresent, pickPresents, presentView, presentsFor, presentsForOpening, viewOf } from "./presents.server";
import { reverseStockingForOpening, stockingFreeReady } from "./stocking.server";
import { clearEventCache, createEvent } from "../engage/events.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("present view", () => {
  it("hides every gift until one is picked", () => {
    const s = { eventId: "e", title: "Pick a Present", capBits: null, gifts: [{ kind: "sparks" as const, amount: 100 }, { kind: "bits" as const, amount: 50 }, { kind: "free_pack" as const, amount: 1 }], picked: null, at: new Date().toISOString() };
    const hidden = viewOf(s);
    expect(hidden.gifts).toBeUndefined();
    expect(JSON.stringify(hidden)).not.toContain("free_pack");
    expect(hidden.count).toBe(3);
    expect(viewOf({ ...s, picked: 1, paid: 50 }).gifts).toEqual(s.gifts);
  });
});

describe.skipIf(!url)("pick a present", () => {
  let a = "", b = "";
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    a = (await db.siteCustomer.upsert({ where: { email: "pp-a@example.com" }, update: {}, create: { email: "pp-a@example.com" } })).id;
    b = (await db.siteCustomer.upsert({ where: { email: "pp-b@example.com" }, update: {}, create: { email: "pp-b@example.com" } })).id;
    await db.siteEvent.deleteMany({});
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "present" } }, { key: { startsWith: "stocking" } }] } });
    for (const c of [a, b]) {
      await db.siteLedger.deleteMany({ where: { customerId: c } });
      await db.siteWallet.deleteMany({ where: { customerId: c } });
      await db.siteOpening.deleteMany({ where: { customerId: c } });
    }
    clearEventCache();
  });
  afterAll(() => db.$disconnect());

  const event = () => createEvent(db, "test", { kind: "pack_present", multiplier: 1, capBits: 500, startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() });
  const pack = async () => (await db.sitePack.findFirst()) ?? db.sitePack.create({ data: { id: "pp-pack", title: "Test", priceBits: 1000, cardsPerPack: 1 } as never });
  const opening = async (who = a) => db.siteOpening.create({ data: { customerId: who, packId: (await pack()).id, priceBits: 1000, sealed: false } });
  const fill = (o: { id: string; packId: string }, who = a) => db.$transaction((tx) => presentsForOpening(tx, who, o.id, { id: o.packId, priceBits: 1000 }));
  const pick = (o: { id: string }, i: number, who = a) => db.$transaction((tx) => pickPresent(tx, who, o.id, i));

  it("does nothing without the event or for free packs", async () => {
    const o = await opening();
    expect(await fill(o)).toBeNull();
    await event();
    expect(await db.$transaction((tx) => presentsForOpening(tx, a, o.id, { id: o.packId, priceBits: 0 }))).toBeNull();
  });

  it("fills three hidden presents once, pays only the picked one, once", async () => {
    const ev = await event();
    expect((await presentView(db))?.title).toBe("Pick a Present");
    const o = await opening();
    const first = await fill(o);
    expect(first).toMatchObject({ eventId: ev.id, count: 3, picked: null });
    expect(first?.gifts).toBeUndefined();
    expect(await fill(o)).toEqual(first);
    expect((await presentsFor(db, a, [o.id])).get(o.id)?.gifts).toBeUndefined();
    const got = await pick(o, 2);
    expect(got.picked).toBe(2);
    expect(got.gifts).toHaveLength(3);
    // A second pick (another tab, double tap) keeps the first one.
    const again = await pick(o, 0);
    expect(again).toEqual(got);
    const g = got.gifts![2];
    const rows = await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}` } });
    if (g.kind === "bits" || g.kind === "bits_big") {
      expect(rows.map((r) => r.delta)).toEqual([g.amount]);
      expect(rows[0].ref).toBe(`promo:present:${ev.id}`);
      await db.$transaction((tx) => reverseStockingForOpening(tx, o.id, "test"));
      expect((await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}:reverse` } })).map((r) => r.delta)).toEqual([-g.amount]);
    } else expect(rows).toEqual([]);
    if (g.kind === "free_pack") expect((await stockingFreeReady(db, a))?.source).toBe("present");
  });

  it("pays every kind across many packs and never pays an unpicked gift", async () => {
    await event();
    const kinds = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const o = await opening();
      await fill(o);
      const v = await pick(o, i % 3);
      kinds.add(v.gifts![v.picked!].kind);
      const bits = (await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}` } })).reduce((n, r) => n + r.delta, 0);
      const g = v.gifts![v.picked!];
      expect(bits).toBe(g.kind === "bits" || g.kind === "bits_big" ? g.amount : 0);
    }
    expect(kinds.size).toBeGreaterThan(1);
  });

  it("refuses another member's pack, a bad index, and a reversed pack", async () => {
    await event();
    const o = await opening();
    await fill(o);
    await expect(pick(o, 0, b)).rejects.toBeInstanceOf(PresentError);
    await expect(pick(o, 3)).rejects.toMatchObject({ code: "invalid" });
    await db.siteOpening.update({ where: { id: o.id }, data: { reversedAt: new Date() } });
    await expect(pick(o, 1)).rejects.toMatchObject({ code: "reversed" });
  });

  it("two picks at once pay one present", async () => {
    await event();
    const o = await opening();
    await fill(o);
    const lockPick = (i: number) => db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`site-customer:${a}`}, 0))::text`;
      return pickPresent(tx, a, o.id, i);
    });
    const [x, y] = await Promise.all([lockPick(0), lockPick(1)]);
    expect(x.picked).toBe(y.picked);
    expect((await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}` } })).length).toBeLessThanOrEqual(1);
  });

  it("one pick opens every waiting pack once, keeps earlier picks and leaves out a pack that can't be picked", async () => {
    await event();
    const os: Awaited<ReturnType<typeof opening>>[] = [];
    for (let i = 0; i < 5; i++) { const o = await opening(); await fill(o); os.push(o); }
    const before = await pick(os[0], 2);
    await db.siteOpening.update({ where: { id: os[4].id }, data: { reversedAt: new Date() } });
    const many = (who = a) => db.$transaction((tx) => pickPresents(tx, who, os.map((o) => o.id), 1));
    const got = await many();
    expect(Object.keys(got).sort()).toEqual(os.slice(0, 4).map((o) => o.id).sort());
    expect(got[os[0].id].picked).toBe(before.picked);
    expect(os.slice(1, 4).every((o) => got[o.id].picked === 1)).toBe(true);
    expect(await many()).toEqual(got);
    for (const o of os.slice(0, 4)) {
      const g = got[o.id].gifts![got[o.id].picked!];
      const paid = (await db.siteLedger.findMany({ where: { idempotencyKey: `stocking:${o.id}` } })).reduce((n, r) => n + r.delta, 0);
      expect(paid).toBe(g.kind === "bits" || g.kind === "bits_big" ? g.amount : 0);
    }
    await expect(many(b)).rejects.toMatchObject({ code: "not_found" });
    await expect(db.$transaction((tx) => pickPresents(tx, a, [], 1))).rejects.toMatchObject({ code: "invalid" });
  });
});
