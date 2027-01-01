import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { priceKey } from "../core/stock.server";
import { lockPrizes, oneIn, reverseXmasForOpening, rollWins, useTicket, xmasEveConfig, xmasFor, xmasForOpening, xmasTick, xmasView } from "./christmas-eve.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

describe("christmas eve odds", () => {
  it("weights by Cardbits paid and matches the shown odds", () => {
    expect(oneIn(750_000, 6500)).toBe(115);
    expect(oneIn(750_000, 500)).toBe(1500);
    expect(oneIn(30_000, 3750)).toBe(8);
    expect(rollWins(750_000, 6500, 6499)).toBe(true);
    expect(rollWins(750_000, 6500, 6500)).toBe(false);
    expect(rollWins(1000, 6500, 999)).toBe(true); // price above bitsPer always wins
  });
  it("turns off on a bad setting", () => {
    expect(xmasEveConfig({ SITE_XMAS_EVE: "{bad" })).toBeNull();
    expect(xmasEveConfig({ SITE_XMAS_EVE: JSON.stringify({ id: "xm1", startsAt: "2026-12-24T22:00:00Z", endsAt: "2026-12-24T21:00:00Z", ticket: { count: 5, bitsPer: 750000, vault: ["aaaaaaaa"] } }) })).toBeNull();
    expect(xmasEveConfig({ SITE_XMAS_EVE: JSON.stringify({ id: "xm1", startsAt: "2026-12-24T22:00:00Z", endsAt: "2026-12-25T06:00:00Z", ticket: { count: 5, bitsPer: 750000, vault: ["aaaaaaaa"] } }) })?.ticket?.maxBits).toBe(20000);
  });
});

describe.skipIf(!url)("christmas eve golden ticket + sealed pack drop", () => {
  let a = "", b = "", n = 0;
  const start = new Date(Date.now() - 60_000), end = new Date(Date.now() + 3600_000);
  // Like the live site: the price is in SitePrice and the copy's own retailBits stays empty.
  const copy = async (kind: string, bits: number | null, extra: Record<string, unknown> = {}) => {
    n++;
    const k = priceKey("xm-pk-" + n, "PSA 10");
    if (bits != null) await db.sitePrice.upsert({ where: { printingKey: k }, create: { printingKey: k, retailBits: bits, buybackBits: Math.round(bits * 0.9) }, update: { retailBits: bits } });
    return db.siteCopy.create({ data: { receiptKey: "xmas-t:" + n, printingKey: "xm-pk-" + n, title: kind + " " + n, game: "pokemon", setName: "Set", number: "1", name: kind + " " + n, finish: "Holofoil", language: "English", condition: "PSA 10", lookKey: "l" + n, faceKey: "f" + n, status: "DRAFT", kind, ...extra } });
  };
  let env: NodeJS.ProcessEnv = {};
  const setEnv = (cfg: object) => { env = { SITE_XMAS_EVE: JSON.stringify({ id: "xmas-test", startsAt: start.toISOString(), endsAt: end.toISOString(), ...cfg }) }; return env; };
  const pack = async () => (await db.sitePack.findFirst({ where: { id: "xm-pack" } })) ?? db.sitePack.create({ data: { id: "xm-pack", title: "Test", priceBits: 1000, cardsPerPack: 1 } as never });
  const opening = async (customerId = a, priceBits = 1000) => db.siteOpening.create({ data: { customerId, packId: (await pack()).id, priceBits, sealed: false } });
  const roll = (customerId: string, openingId: string, priceBits: number, rand: { ticket?: number; drop?: number }, who: Partial<{ staff: boolean; preview: boolean }> = {}) =>
    db.$transaction((tx) => xmasForOpening(tx, { customerId, staff: false, preview: false, ...who }, openingId, { priceBits }, new Date(), env, rand));

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    a = (await db.siteCustomer.upsert({ where: { email: "xm-a@example.com" }, update: {}, create: { email: "xm-a@example.com" } })).id;
    b = (await db.siteCustomer.upsert({ where: { email: "xm-b@example.com" }, update: {}, create: { email: "xm-b@example.com" } })).id;
    await db.appValue.deleteMany({ where: { key: { startsWith: "xmas:" } } });
    const ids = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "xmas-t:" } }, select: { id: true } })).map((c) => c.id);
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: ids } } });
    await db.siteCopy.deleteMany({ where: { id: { in: ids } } });
    await db.siteOpening.deleteMany({ where: { customerId: { in: [a, b] } } });
  });
  afterAll(() => db.$disconnect());

  it("locks only free prizes under the value limit, never issues more tickets than slabs, and two winners can't share a slab", async () => {
    const s1 = await copy("slab", 15000), s2 = await copy("slab", 18000), big = await copy("slab", 25000), pooled = await copy("slab", 12000, { status: "POOLED" }), unpriced = await copy("slab", null);
    setEnv({ ticket: { count: 5, bitsPer: 750000, vault: [s1.id, s2.id, big.id, pooled.id, unpriced.id], claimDays: 3 } });
    const s = await lockPrizes(db, xmasEveConfig(env)!);
    expect(s.vault).toBe(2); // big (over $200), the pooled slab and the unpriced slab are skipped
    const wins: number[] = [];
    for (let i = 0; i < 4; i++) {
      const o = await opening(i % 2 ? b : a);
      const r = await roll(i % 2 ? b : a, o.id, 1000, { ticket: 0 });
      if (r?.ticket) wins.push(r.ticket.n);
      expect(await roll(i % 2 ? b : a, o.id, 1000, { ticket: 0 })).toEqual(r); // replay never rolls again
    }
    expect(wins).toEqual([1, 2]); // 5 configured, but only 2 slabs locked
    const view = await xmasView(db, [{ id: "xm-pack", priceBits: 1000 }], a, new Date(), env);
    expect(view?.ticket?.left).toBe(0);
    expect(view?.ticket?.odds[0].oneIn).toBe(750);
    expect(view?.ticket?.vault?.map((v) => [v.id, v.valueBits])).toEqual([[s2.id, 18000], [s1.id, 15000]]);
    // The bar shows every slab still in the vault, best first, and closes the gap when one is claimed.
    expect(view?.ticket?.featured.map((x) => x.id)).toEqual([s2.id, s1.id]);
    await db.$transaction((tx) => useTicket(tx, a, s2.id, new Date(), env));
    const next = (await xmasView(db, [{ id: "xm-pack", priceBits: 1000 }], b, new Date(), env))?.ticket;
    expect([next?.vaultCount, next?.featured.map((x) => x.id)]).toEqual([1, [s1.id]]);
    await expect(db.$transaction((tx) => useTicket(tx, b, s2.id, new Date(), env))).rejects.toThrow(/Someone just picked/);
    await expect(db.$transaction((tx) => useTicket(tx, a, s1.id, new Date(), env))).rejects.toThrow(/don't have/);
    await db.$transaction((tx) => useTicket(tx, b, s1.id, new Date(), env));
    expect((await db.siteCopy.findUnique({ where: { id: s1.id } }))?.ownerId).toBe(b);
    expect((await db.siteCopy.findUnique({ where: { id: big.id } }))?.restockId).toBeNull();
  });

  it("drops a real sealed pack into the vault until they run out, staff only preview, and reversal takes it back", async () => {
    const p1 = await copy("sealed", 695), p2 = await copy("sealed", 695);
    setEnv({ drop: { count: 100, bitsPer: 30000, copyIds: [p1.id, p2.id] } });
    await lockPrizes(db, xmasEveConfig(env)!);
    const o0 = await opening();
    expect((await roll(a, o0.id, 1000, { drop: 0 }, { staff: true }))?.drop?.preview).toBe(true);
    expect((await db.siteCopy.findUnique({ where: { id: p1.id } }))?.status).toBe("DRAFT");
    const o1 = await opening(), o2 = await opening(), o3 = await opening(), lose = await opening();
    expect((await roll(a, lose.id, 1000, { drop: 1000 }))).toBeNull();
    expect((await roll(a, o1.id, 1000, { drop: 0 }))?.drop?.title).toMatch(/sealed/);
    expect((await roll(a, o2.id, 1000, { drop: 0 }))?.drop).toBeTruthy();
    expect((await roll(a, o3.id, 1000, { drop: 0 }))).toBeNull(); // all gone
    expect(await db.siteCopy.count({ where: { id: { in: [p1.id, p2.id] }, ownerId: a, status: "VAULTED" } })).toBe(2);
    expect((await xmasFor(db, [o1.id], env)).get(o1.id)?.drop).toBeTruthy();
    await db.$transaction((tx) => reverseXmasForOpening(tx, o1.id, a, "test", env));
    expect(await db.siteCopy.count({ where: { id: { in: [p1.id, p2.id] }, ownerId: a, status: "VAULTED" } })).toBe(1);
  });

  it("hides the bar once every ticket and pack is found, except for a member who still has a ticket to use", async () => {
    const slab = await copy("slab", 9000), pk = await copy("sealed", 695);
    setEnv({ ticket: { count: 1, bitsPer: 750000, vault: [slab.id] }, drop: { count: 1, bitsPer: 30000, copyIds: [pk.id] } });
    await lockPrizes(db, xmasEveConfig(env)!);
    const view = (who: string | null) => xmasView(db, [{ id: "xm-pack", priceBits: 1000 }], who, new Date(), env);
    await roll(a, (await opening()).id, 1000, { ticket: 0 });
    expect((await view(b))?.live).toBe(true); // a sealed pack is still out there
    await roll(b, (await opening(b)).id, 1000, { drop: 0 });
    expect((await view(null))?.live).toBe(false);
    expect((await view(b))?.live).toBe(false);
    expect((await view(a))?.ticket?.mine.unused).toBe(1); // the bar's Pick Your Slab state
    expect((await view(a))?.ticket?.vault?.length).toBe(1);
    await useTicket(db, a, slab.id, new Date(), env);
    const after = await view(a);
    expect(after?.live).toBe(false);
    expect(after?.ticket?.mine).toMatchObject({ unused: 0, used: [{ n: 1, copyId: slab.id }] });
  });

  it("staffFrom: staff see the bar with the free configured slabs and roll previews before the start; customers get nothing", async () => {
    const s1 = await copy("slab", 15000), big = await copy("slab", 25000);
    const later = new Date(Date.now() + 30 * 3600_000), laterEnd = new Date(Date.now() + 38 * 3600_000);
    env = { SITE_XMAS_EVE: JSON.stringify({ id: "xmas-test", startsAt: later.toISOString(), endsAt: laterEnd.toISOString(), staffFrom: new Date(Date.now() - 60_000).toISOString(), ticket: { count: 5, bitsPer: 750000, vault: [s1.id, big.id], featured: [s1.id] }, drop: { count: 3, bitsPer: 30000, copyIds: ["zzzzzzzz"] } }) };
    const v = await xmasView(db, [{ id: "xm-pack", priceBits: 1000 }], a, new Date(), env, true);
    expect(v?.live).toBe(false);
    expect(v?.ticket?.featured.map((x) => x.id)).toEqual([s1.id]); // big is over $200
    expect(await xmasView(db, [{ id: "xm-pack", priceBits: 1000 }], a, new Date(), env, false)).toBeNull();
    const o = await opening();
    expect((await roll(a, o.id, 1000, { ticket: 0, drop: 0 }, { staff: true }))?.ticket?.preview).toBe(true);
    const o2 = await opening();
    expect(await roll(a, o2.id, 1000, { ticket: 0, drop: 0 })).toBeNull();
    expect((await db.siteCopy.findUnique({ where: { id: s1.id } }))?.restockId).toBeNull();
  });
  it("keeps checking until the start: late prizes and a changed list count, nothing locked shows 0 left, then the supply is fixed", async () => {
    const s1 = await copy("slab", 15000), s2 = await copy("slab", 9000), p1 = await copy("sealed", 695, { status: "POOLED" });
    const soon = new Date(Date.now() + 3600_000), soonEnd = new Date(Date.now() + 9 * 3600_000);
    const cfg = (vault: string[], copyIds: string[]) => { env = { SITE_XMAS_EVE: JSON.stringify({ id: "xmas-test", startsAt: soon.toISOString(), endsAt: soonEnd.toISOString(), ticket: { count: 5, bitsPer: 750000, vault }, drop: { count: 100, bitsPer: 30000, copyIds } }) }; };
    cfg([s1.id], ["pending-restock"]);
    expect(await xmasTick(db, new Date(), env)).toMatchObject({ locked: true, vault: 1, drops: 0 });
    const v = await xmasView(db, [{ id: "xm-pack", priceBits: 1000 }], a, new Date(), env, true);
    expect([v?.ticket?.total, v?.ticket?.left, v?.drop?.total, v?.drop?.left]).toEqual([1, 1, 0, 0]); // never "100 left" with none held
    await db.siteCopy.update({ where: { id: p1.id }, data: { status: "DRAFT" } });
    cfg([s2.id], [p1.id]);
    expect(await xmasTick(db, new Date(), env)).toMatchObject({ vault: 1, drops: 1 });
    expect((await db.siteCopy.findUnique({ where: { id: s1.id } }))?.restockId).toBeNull(); // off the list, back in Drafts
    expect((await db.siteCopy.findUnique({ where: { id: s2.id } }))?.restockId).toBe("xmas:xmas-test:vault");
    cfg([s1.id, s2.id], [p1.id]);
    expect(await xmasTick(db, new Date(soon.getTime() + 60_000), env)).toMatchObject({ vault: 1, drops: 1 }); // started: fixed
  });

  it("lockFrom: prizes lock that early; without it only from 6 hours before", async () => {
    const s1 = await copy("slab", 15000), start = new Date(Date.now() + 48 * 3600_000), stop = new Date(start.getTime() + 24 * 3600_000);
    const cfg = (extra: object) => { env = { SITE_XMAS_EVE: JSON.stringify({ id: "xmas-test", startsAt: start.toISOString(), endsAt: stop.toISOString(), ticket: { count: 1, bitsPer: 750000, vault: [s1.id] }, ...extra }) }; };
    cfg({});
    expect(await xmasTick(db, new Date(), env)).toBeNull();
    cfg({ lockFrom: new Date(Date.now() - 60_000).toISOString() });
    expect(await xmasTick(db, new Date(), env)).toMatchObject({ locked: true, vault: 1 });
  });

  it("after the window: unused packs go back, an unused ticket gets the top slab at the deadline, then the vault is released", async () => {
    const s1 = await copy("slab", 15000), s2 = await copy("slab", 18000), s3 = await copy("slab", 11000), p1 = await copy("sealed", 695);
    setEnv({ ticket: { count: 5, bitsPer: 750000, vault: [s1.id, s2.id, s3.id], claimDays: 3 }, drop: { count: 10, bitsPer: 30000, copyIds: [p1.id] } });
    await xmasTick(db, new Date(), env);
    const o = await opening();
    expect((await roll(a, o.id, 1000, { ticket: 0 }))?.ticket?.n).toBe(1);
    await xmasTick(db, new Date(end.getTime() + 60_000), env);
    expect((await db.siteCopy.findUnique({ where: { id: p1.id } }))?.restockId).toBeNull();
    expect((await db.siteCopy.findUnique({ where: { id: s2.id } }))?.restockId).toBe("xmas:xmas-test:vault"); // ticket still open
    await xmasTick(db, new Date(end.getTime() + 4 * 86_400_000), env);
    expect((await db.siteCopy.findUnique({ where: { id: s2.id } }))?.ownerId).toBe(a);
    expect((await db.siteCopy.findUnique({ where: { id: s1.id } }))?.restockId).toBeNull();
    expect((await db.siteCopy.findUnique({ where: { id: s3.id } }))?.restockId).toBeNull();
  });
});
