import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { restockHistory } from "../core/restock.server";
import { pooledIn, resetShelfCopies, shelfCopies } from "./shelf-copies.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ log: [{ emit: "event", level: "query" }], datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const tag = `shelf-${randomUUID().slice(0, 8)}`;
const packId = `${tag}-pack`;
const make = (n: number, data: Record<string, unknown> = {}) =>
  db.siteCopy.create({
    data: {
      receiptKey: `${tag}:${n}`, printingKey: `${tag}|${n}`, title: `Shelf ${n}`, game: "pokemon", setName: "Set", number: `${n}`, name: `Shelf ${n}`,
      finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: "l", faceKey: "f", status: "POOLED", packId, retailBits: 100, ...data,
    },
  });
const mine = (rows: { receiptKey: string }[]) => rows.filter((r) => r.receiptKey.startsWith(tag));
/** What a plain read of both shelves returns. */
const truth = async () => ({
  pooled: await db.siteCopy.findMany({ where: { status: "POOLED", packId } , orderBy: { id: "asc" } }),
  forSale: await db.siteCopy.findMany({ where: { status: "FOR_SALE", restockId: null, kind: "card", receiptKey: { startsWith: tag } }, orderBy: { id: "asc" } }),
});
const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
const same = async () => {
  const got = await shelfCopies(db), want = await truth();
  expect(byId(mine(got.pooled) as never)).toEqual(want.pooled);
  expect(byId(mine(got.forSale) as never)).toEqual(want.forSale);
  return got;
};

describe.skipIf(!url)("shelf copies", () => {
  beforeAll(() => { process.env.SITE_CACHE = "on"; });
  beforeEach(async () => {
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: tag } } });
    resetShelfCopies();
  });
  afterAll(async () => {
    delete process.env.SITE_CACHE;
    await db.siteCopy.deleteMany({ where: { receiptKey: { startsWith: tag } } });
    await db.siteRestock.deleteMany({ where: { packId } });
    await db.$disconnect();
  });

  it("matches a full read after every kind of change", async () => {
    const [a, b, c, d] = [await make(1), await make(2), await make(3, { status: "FOR_SALE", packId: null }), await make(4, { status: "FOR_SALE", packId: null })];
    await same();
    // Pulled from a pack.
    await db.siteCopy.update({ where: { id: a.id }, data: { status: "VAULTED", packId: null, ownerId: "x" } });
    expect((await same()).pooled.some((r) => r.id === a.id)).toBe(false);
    // Sold back, then pooled again.
    await db.siteCopy.update({ where: { id: a.id }, data: { status: "POOLED", packId, ownerId: null } });
    expect((await same()).pooled.some((r) => r.id === a.id)).toBe(true);
    // Moved from the Card Shop into a pack, staged for a restock, and a new listing.
    await db.siteCopy.update({ where: { id: c.id }, data: { status: "POOLED", packId } });
    await db.siteCopy.update({ where: { id: d.id }, data: { restockId: "r1" } });
    await make(5, { status: "FOR_SALE", packId: null });
    await same();
    // Raw SQL that leaves updatedAt alone still counts as a change.
    await db.$executeRaw`UPDATE "SiteCopy" SET "retailBits" = 777 WHERE id = ${b.id}`;
    expect((await same()).pooled.find((r) => r.id === b.id)?.retailBits).toBe(777);
    // Removed.
    await db.siteCopy.delete({ where: { id: b.id } });
    await same();
  });

  it("loads only the rows that changed", async () => {
    const a = await make(1);
    await make(2);
    await shelfCopies(db);
    // Full-row reads of SiteCopy (the version check selects only id and xmin).
    const full: string[] = [];
    db.$on("query", (e) => { if (/^SELECT "public"\."SiteCopy"/.test(e.query)) full.push(e.params); });
    await shelfCopies(db);
    expect(full).toEqual([]);
    await db.siteCopy.update({ where: { id: a.id }, data: { retailBits: 5 }, select: { id: true } });
    full.length = 0; // the update reads its own row back
    const { pooled } = await shelfCopies(db);
    expect(pooled.find((r) => r.id === a.id)?.retailBits).toBe(5);
    expect(full).toHaveLength(1);
    expect(full[0]).toContain(a.id);
  });

  it("restock history keeps the newest versions, newest first, with the card counts", async () => {
    const at = new Date("2026-12-01T12:00:00.000Z");
    for (let v = 1; v <= 25; v++)
      await db.siteRestock.create({ data: { packId, status: "LIVE", version: v, addIds: Array.from({ length: v }, (_, i) => `a${i}`), removeIds: ["r"], poolHash: `h${v}`, poolSize: 10, tiers: { Common: v }, auto: v % 2 === 0, note: v === 1 ? "Starting Pool" : null, liveAt: at } });
    await db.siteRestock.create({ data: { packId } }); // staged: never listed
    const list = (await restockHistory(db, [packId, `${tag}-none`])).get(packId)!;
    expect(list.map((r) => r.version)).toEqual(Array.from({ length: 20 }, (_, i) => 25 - i));
    expect(list[0]).toEqual({ version: 25, at: at.toISOString(), added: 25, removed: 1, poolSize: 10, poolHash: "h25", addedTiers: { Common: 25 }, starting: false, note: null, auto: false });
    expect((await restockHistory(db, [packId], 200)).get(packId)).toHaveLength(25);
    expect((await restockHistory(db, [`${tag}-none`])).size).toBe(0);
  });

  it("the draw's pool read matches a plain read, before and after changes, inside a transaction too", async () => {
    const other = `${tag}-other`;
    const plain = (ids: string[]) => db.siteCopy.findMany({ where: { packId: { in: ids }, status: "POOLED" }, orderBy: { id: "asc" } });
    const [a, b] = [await make(20), await make(21), await make(22, { packId: other }), await make(23, { status: "FOR_SALE", packId: null })];
    expect(await pooledIn(db, [packId])).toEqual(await plain([packId]));
    await shelfCopies(db);
    expect(await pooledIn(db, [packId, other])).toEqual(await plain([packId, other]));
    await db.siteCopy.update({ where: { id: a.id }, data: { status: "VAULTED", packId: null } });
    await db.siteCopy.update({ where: { id: b.id }, data: { packId: other } });
    expect((await pooledIn(db, [packId])).map((r) => r.id)).toEqual([]);
    expect(await pooledIn(db, [other])).toEqual(await plain([other]));
    // A change that is rolled back must not be remembered.
    await db.$transaction(async (tx) => {
      await tx.siteCopy.update({ where: { id: b.id }, data: { retailBits: 9_999 } });
      expect((await pooledIn(tx, [other])).find((r) => r.id === b.id)?.retailBits).toBe(9_999);
      throw new Error("roll back");
    }).catch(() => {});
    expect((await pooledIn(db, [other])).find((r) => r.id === b.id)?.retailBits).toBe(100);
    expect(await pooledIn(db, [other])).toEqual(await plain([other]));
  });
});
