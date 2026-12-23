import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { receiveSiteIntake } from "./stock.server";
import { DeskError, boxSummary, listStock, moveToSlot, movePool, packRoom, removeCopies, setListing, setPrice, stockCounts } from "./stock-desk.server";
import { publishRestock } from "./restock.server";

// Fixture pools here have no Target EV and extreme values; the pool safety check has its own suite (pool-guard.integration.test.ts).
process.env.SITE_POOL_GUARD ??= "off";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 2/100`, game: "pokemon", setName: "Desk Set", number: "2/100",
  name, finish: "Normal", language: "English", condition: "Near Mint",
});

describe.skipIf(!url)("stock desk", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.sitePrice.deleteMany();
    await db.siteCopyEvent.deleteMany();
    await db.siteRestock.deleteMany();
    await db.siteCopy.deleteMany();
    await db.siteIntakeReceipt.deleteMany();
  });
  afterAll(() => db.$disconnect());

  it("counts held copies per printing by where they are (List Cards search)", async () => {
    const pika = { ...card("cnt:1", 7, "Pikachu"), tcgplayerId: 111 };
    await receiveSiteIntake(db, pika);
    await receiveSiteIntake(db, { ...card("cnt:2", 1, "Pikachu"), tcgplayerId: 111, condition: "Lightly Played" });
    // A stamped twin: same set, number, finish and language, its own product id. Not the same card.
    await receiveSiteIntake(db, { ...card("cnt:3", 2, "Pikachu Stamped"), tcgplayerId: 222 });
    const ids = (await db.siteCopy.findMany({ where: { tcgplayerId: 111 }, orderBy: { id: "asc" }, select: { id: true } })).map((c) => c.id);
    const set = (i: number, status: string, extra = {}) => db.siteCopy.update({ where: { id: ids[i] }, data: { status, ...extra } });
    await set(0, "DRAFT");
    await set(1, "POOLED");
    await set(2, "POOLED");
    await set(3, "VAULTED");
    await set(4, "SHIP_LOCKED");
    await set(5, "SHIPPED"); // gone to the customer: not stock
    await set(6, "FOR_SALE", { demo: true }); // demo stock isn't real
    // ids[7] stays Active (the Lightly Played copy: every condition counts)
    const q = { game: "pokemon", setName: "Desk Set", number: "2/100", finish: "Normal", language: "English" };
    const counts = await stockCounts(db, [
      { key: "a", ...q, tcgplayerId: 111 },
      { key: "b", ...q, tcgplayerId: 222 },
      { key: "c", ...q, tcgplayerId: 333 },
      { key: "bad" },
    ]);
    expect(counts.a).toEqual({ active: 1, draft: 1, pools: 2, vaults: 1, shipping: 1, giveaway: 0, total: 6 });
    expect(counts.b).toMatchObject({ active: 2, total: 2 });
    expect(counts.c).toMatchObject({ total: 0 });
    expect(counts.bad).toBeUndefined();
    expect(await stockCounts(db, "nope")).toEqual({});
  });

  it("works out the room left for a card from Pool Rules and the 5-copy cap (listing guide)", async () => {
    await db.sitePack.upsert({
      where: { id: "room-test" },
      create: { id: "room-test", title: "Room Test", priceBits: 500, active: true, languages: ["English"], conditions: ["Near Mint"], minValueBits: 100, maxValueBits: 1000 },
      update: { active: true },
    });
    try {
      await receiveSiteIntake(db, { ...card("room:1", 3, "Eevee"), tcgplayerId: 444 });
      const q = { key: "e", game: "pokemon", setName: "Desk Set", number: "2/100", finish: "Normal", language: "English", tcgplayerId: 444 };
      const nm = (await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 300 }])).e;
      expect(nm.packs).toContain("Room Test");
      expect(nm.active).toBe(3);
      expect(nm.score).toBeGreaterThanOrEqual(0);
      expect(nm.score).toBeLessThanOrEqual(100);
      // No condition/value sent: counts only.
      expect((await stockCounts(db, [q])).e.room).toBeUndefined();
      // Pooling 2 Active copies into Room Test uses 2 of its 5 but frees 2 Active: room for new listings is the same.
      const ids = (await db.siteCopy.findMany({ where: { tcgplayerId: 444 }, select: { id: true } })).map((c) => c.id);
      await db.siteCopy.updateMany({ where: { id: { in: ids.slice(0, 2) } }, data: { status: "POOLED", packId: "room-test" } });
      expect((await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 300 }])).e.room).toBe(nm.room);
      // One more listed copy takes one place.
      await receiveSiteIntake(db, { ...card("room:2", 1, "Eevee"), tcgplayerId: 444 });
      expect((await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 300 }])).e.room).toBe(Math.max(0, nm.room! - 1));
      // Pool Rules: over the value range, or a condition the pool doesn't take, and Room Test isn't counted.
      expect((await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 5000 }])).e.packs).not.toContain("Room Test");
      expect((await stockCounts(db, [{ ...q, condition: "Damaged", valueBits: 300 }])).e.packs).not.toContain("Room Test");
      // A prize pool counts only with Auto-Fill on, and only up to what its Fill Rule still needs.
      await db.sitePack.create({ data: { id: "room-spin", title: "Room Spin", priceBits: 0, kind: "spin", autoDrafts: false, fillTargets: [{ minBits: 100, maxBits: 500, count: 2 }] } });
      expect((await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 300 }])).e.packs).not.toContain("Room Spin");
      await db.sitePack.update({ where: { id: "room-spin" }, data: { autoDrafts: true } });
      const withSpin = (await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 300 }])).e;
      expect(withSpin.packs).toContain("Room Spin");
      await receiveSiteIntake(db, { ...card("room:3", 2, "Ditto"), tcgplayerId: 555 });
      await db.siteCopy.updateMany({ where: { tcgplayerId: 555 }, data: { status: "POOLED", packId: "room-spin", retailBits: 200 } });
      const full = (await stockCounts(db, [{ ...q, condition: "Near Mint", valueBits: 300 }])).e;
      expect(full.packs).not.toContain("Room Spin"); // its 100-500 range already has 2
      expect(full.room).toBe(withSpin.room! - 2);
    } finally {
      await db.siteCopy.updateMany({ where: { packId: "room-spin" }, data: { packId: null, status: "REMOVED" } });
      await db.sitePack.deleteMany({ where: { id: "room-spin" } });
      await db.siteCopy.updateMany({ where: { packId: "room-test" }, data: { packId: null, status: "REMOVED" } });
      await db.sitePack.delete({ where: { id: "room-test" } });
    }
  });

  it("room per pool: rules, copy cap, mix caps", () => {
    const pack = { languages: ["English"], eras: null, conditions: ["Near Mint"], minValueBits: 100, maxValueBits: 1000, typeCaps: { Japanese: 40 } };
    const en = { language: "English", era: null, setName: "Desk Set", condition: "Near Mint", kind: "card" };
    expect(packRoom(pack, en, 300, 0)).toBe(5);
    expect(packRoom(pack, en, 300, 4)).toBe(1);
    expect(packRoom(pack, en, 300, 7)).toBe(0);
    expect(packRoom(pack, en, null, 0)).toBe(0); // no price: can't check the value range
    expect(packRoom(pack, { ...en, language: "Japanese" }, 300, 0)).toBe(0);
    const jpPack = { ...pack, languages: null };
    const jp = { ...en, language: "Japanese" };
    // A pool of 100 already 40% Japanese can't take another Japanese card.
    expect(packRoom(jpPack, jp, 300, 0, { mix: { English: 60, Japanese: 40, Modern: 100, Vintage: 0 }, total: 100 })).toBe(0);
    expect(packRoom(jpPack, en, 300, 0, { mix: { English: 60, Japanese: 40, Modern: 100, Vintage: 0 }, total: 100 })).toBe(5);
  });

  it("lists with totals and cursor, prices printings, moves pools", async () => {
    await receiveSiteIntake(db, card("desk:1", 3, "Oddish"));
    const first = await listStock(db, { limit: 2 });
    expect(first.copies).toHaveLength(2);
    expect(first.next).toBeTruthy();
    expect(first.totals).toMatchObject({ all: 3, FOR_SALE: 3 }); // new stock is listed in the market right away
    const rest = await listStock(db, { limit: 2, cursor: first.next! });
    // Singles / Slabs / Sealed filter: no sealed copies here, every card is kind "card"
    expect((await listStock(db, { kind: "sealed" })).total).toBe(0);
    expect((await listStock(db, { kind: "card" })).total).toBe((await listStock(db, {})).total);
    expect(rest.copies).toHaveLength(1);
    expect(rest.next).toBeNull();
    expect(first.copies[0]).not.toHaveProperty("ownerId");

    await expect(setPrice(db, "t", first.copies[0].printingKey, "Near Mint", 100, 200)).rejects.toThrow(DeskError);
    await setPrice(db, "t", first.copies[0].printingKey, "near mint", 300, 150);
    await expect(setPrice(db, "t", first.copies[0].printingKey, "Damaged", 300, 150)).rejects.toThrow(DeskError);
    expect((await listStock(db, {})).copies.every((c) => c.retailBits === 300 && c.buybackBits === 150)).toBe(true);

    const ids = first.copies.map((c) => c.id);
    // Pools change only through published restocks: "pool" stages, publish applies.
    expect(await movePool(db, "t", ids, "cobalt")).toMatchObject({ moved: 2, skipped: 0 });
    expect((await listStock(db, { status: "POOLED" })).total).toBe(0);
    expect(await setListing(db, "t", ids, true)).toEqual({ moved: 0, skipped: 2 }); // staged copies are locked
    await publishRestock(db, "t", "cobalt");
    expect((await listStock(db, { status: "POOLED" })).total).toBe(2);
    expect(await movePool(db, "t", ids, null)).toMatchObject({ moved: 2, skipped: 0 });
    expect((await listStock(db, { status: "POOLED" })).total).toBe(2); // still in the pool until publish
    await publishRestock(db, "t", "cobalt");
    // Cards leaving a pool go back on the market.
    expect((await listStock(db, { q: "oddish", status: "FOR_SALE" })).total).toBe(3);
    // Move To Drafts holds them off the market; pools still pull from Drafts as well as Active listings.
    expect(await setListing(db, "t", ids, false)).toEqual({ moved: 2, skipped: 0 });
    expect((await listStock(db, { status: "FOR_SALE" })).total).toBe(1);
    expect(await movePool(db, "t", ids, "cobalt")).toMatchObject({ moved: 2, skipped: 0 });
    await publishRestock(db, "t", "cobalt");
    expect((await listStock(db, { status: "POOLED" })).total).toBe(2);
  });

  it("filters by pool, by the packs that can draw a card, price, condition and words, and sorts (Dec 22 2026)", async () => {
    const one = async (key: string, name: string, bits: number | null, extra: Record<string, unknown> = {}) => {
      const r = await receiveSiteIntake(db, { ...card(key, 1, name), tcgplayerId: Number(key.split(":")[1]), ...extra, ...(bits ? { priceBits: bits } : {}) });
      return r.copies[0].id;
    };
    const a = await one("flt:901", "Abra", 300);
    const b = await one("flt:902", "Bulbasaur", 1500, { condition: "Lightly Played" });
    const c = await one("flt:903", "Caterpie", 800, { language: "Japanese", game: "pokemon-japan" });
    const d = await one("flt:904", "Drowzee", null);
    const e = await one("flt:905", "Ekans", 5000);
    const pool = (ids: string[], packId: string) => db.siteCopy.updateMany({ where: { id: { in: ids } }, data: { status: "POOLED", packId } });
    await pool([a, b], "cobalt");
    await pool([c, d], "gold");
    // "shared" borrows b from cobalt; gold isn't on sale, and only c is drawn by the shared pack.
    const sale = async () => [{ id: "cobalt", title: "Mystery", cardIds: [a, b] }, { id: "shared", title: "Shared", cardIds: [b, c] }];
    const ids = async (q: Parameters<typeof listStock>[1]) => (await listStock(db, q, sale)).copies.map((x) => x.id);

    expect(await ids({ pack: "cobalt", sort: "name" })).toEqual([a, b]);
    expect(await ids({ from: "shared", sort: "name" })).toEqual([b, c]);
    expect(await ids({ from: "none" })).toEqual([d]); // e is on the market, not in a pool
    expect(await ids({ pack: "gold", from: "none" })).toEqual([d]);
    expect(await ids({ pack: "cobalt", status: "FOR_SALE" })).toEqual([]);
    expect(await ids({ from: "gone" })).toEqual([]);
    // Price range: both ends count, no price never matches; sorting puts no price last both ways.
    expect(await ids({ minBits: 800, maxBits: 1500, sort: "low" })).toEqual([c, b]);
    expect(await ids({ sort: "high" })).toEqual([e, b, c, a, d]);
    expect(await ids({ sort: "low" })).toEqual([a, c, b, e, d]);
    expect(await ids({ sort: "old" })).toEqual([a, b, c, d, e]);
    expect(await ids({ sort: "place" })).toEqual([a, b, c, d, e]);
    expect(await ids({ condition: "lightly played" })).toEqual([b]);
    expect(await ids({ language: "Japanese" })).toEqual([c]);
    expect(await ids({ q: "desk bulba" })).toEqual([b]); // any order, across fields
    expect(await ids({ q: "desk nothing" })).toEqual([]);

    const p1 = await listStock(db, { sort: "high", limit: 2, pools: true }, sale);
    expect(p1).toMatchObject({ total: 5, matchBits: 7600, onSale: [{ id: "cobalt", cards: 2 }, { id: "shared", cards: 2 }] });
    expect(p1.copies.map((x) => (x as { drawnBy?: string[] }).drawnBy)).toEqual([undefined, ["cobalt", "shared"]]);
    const p2 = await listStock(db, { sort: "high", limit: 2, cursor: p1.next! }, sale);
    expect(p2.copies.map((x) => x.id)).toEqual([c, a]);
    // The last card shown left the list: the next page still carries on without skipping one.
    await db.siteCopy.update({ where: { id: a }, data: { status: "REMOVED" } });
    const p3 = await listStock(db, { sort: "high", limit: 2, cursor: p2.next! }, sale);
    expect(p3.copies.map((x) => x.id)).toEqual([d]);
    expect(p3.next).toBeNull();
    // Without the new filters nothing extra is worked out.
    const plain = await listStock(db, {}, sale);
    expect(plain.matchBits).toBeNull();
    expect(plain).not.toHaveProperty("onSale");
  });

  it("deletes only unsold Draft/Active copies, frees the pocket, logs it, and hides them from All", async () => {
    const r = await receiveSiteIntake(db, card("del:1", 4, "Bellsprout"));
    const [a, b, c, d] = r.copies.map((x) => x.id);
    await setListing(db, "t", [b], true);
    await db.siteCopy.update({ where: { id: c }, data: { status: "VAULTED", ownerId: "cust" } });
    await movePool(db, "t", [d], "cobalt"); // staged for a restock
    const out = await removeCopies(db, "card-broker:emily", [a, b, c, d, "nope"], "Listed twice");
    expect(out).toMatchObject({ removed: 2, missing: 1, skipped: 3 });
    expect(Object.fromEntries(out.blocked.map((x) => [x.id, x.reason]))).toEqual({ [c]: "in a customer's vault", [d]: "staged for a restock (unstage it first)" });
    const gone = await db.siteCopy.findUnique({ where: { id: a } });
    expect(gone).toMatchObject({ status: "REMOVED", slot: null, pocket: null });
    const ev = await db.siteCopyEvent.findFirst({ where: { copyId: b, toStatus: "REMOVED" } });
    expect(ev).toMatchObject({ fromStatus: "FOR_SALE", actor: "card-broker:emily" });
    expect(ev!.reason).toMatch(/^deleted: Listed twice \(was slot 1000\d pocket \d+\)$/);
    const all = await listStock(db, {});
    expect(all.copies.map((x) => x.id).sort()).toEqual([c, d].sort());
    expect(all.totals).toMatchObject({ all: 2, REMOVED: 2 });
    expect((await listStock(db, { status: "REMOVED" })).total).toBe(2);
    expect((await removeCopies(db, "t", [a], "")).blocked[0].reason).toBe("already deleted");
    await expect(removeCopies(db, "t", [], "x")).rejects.toThrow(DeskError);
  });

  it("moves a copy to a chosen slot and pocket; cards with the same name may share a slot", async () => {
    const [x] = (await receiveSiteIntake(db, card("mv:1", 1, "Pidgey"))).copies;
    const [y] = (await receiveSiteIntake(db, { ...card("mv:2", 1, "Rattata"), number: "9/100", title: "Rattata - 9/100" })).copies;
    const [z] = (await receiveSiteIntake(db, { ...card("mv:3", 1, "Pidgey"), number: "3/100", title: "Pidgey - 3/100" })).copies;
    expect(x.slot).toBe(10001);
    expect(z.slot).toBe(10001); // same-name cards share a slot since Dec 3 2026
    expect(await moveToSlot(db, "card-broker:momo", y.id, 10050, null)).toMatchObject({ slot: 10050, pocket: 1, moved: true });
    expect(await moveToSlot(db, "t", x.id, 10050, 5)).toMatchObject({ slot: 10050, pocket: 5 });
    expect(await moveToSlot(db, "t", z.id, 10050, null)).toMatchObject({ slot: 10050, pocket: 2 });
    await expect(moveToSlot(db, "t", z.id, 10051, 0)).rejects.toThrow("Card position must be 1");
    await expect(moveToSlot(db, "t", z.id, 500, null)).rejects.toThrow("Choose a Box, Row and Slot");
    await moveToSlot(db, "t", z.id, 10060, 3);
    await expect(moveToSlot(db, "t", y.id, 10060, 3)).rejects.toThrow("Card 3 in Shelf 1 · Box 1 · Row 2 · Slot 30 is taken");
    const ev = await db.siteCopyEvent.findFirst({ where: { copyId: x.id, reason: { startsWith: "moved" } } });
    expect(ev).toMatchObject({ actor: "t", reason: "moved from slot 10001 pocket 1 to slot 10050 pocket 5", fromStatus: "FOR_SALE", toStatus: "FOR_SALE" });
    await db.siteCopy.update({ where: { id: z.id }, data: { status: "SHIP_LOCKED" } });
    await expect(moveToSlot(db, "t", z.id, 10070, null)).rejects.toThrow("locked for a shipment");
  });

  it("receives into a claimed box or row only, refuses when it's full, and reports cards per row", async () => {
    // Row 2 of box 1 = slots 10031..10060.
    const r = await receiveSiteIntake(db, { ...card("claim:1", 2, "Zubat"), firstSlot: 10031, lastSlot: 10060, area: "Box 1 · Row 2" });
    expect(r.copies.map((c) => c.slot)).toEqual([10031, 10031]); // copies share a slot
    const b2 = await receiveSiteIntake(db, { ...card("claim:2", 1, "Golbat"), firstSlot: 10151, lastSlot: 10300, area: "Box 2" });
    expect(b2.copies[0].slot).toBe(10151);
    await expect(receiveSiteIntake(db, { ...card("claim:3", 41, "Onix"), firstSlot: 10001, lastSlot: 10002, area: "Test Row" })).rejects.toThrow("Test Row has no room");
    expect(await db.siteCopy.count({ where: { name: "Onix" } })).toBe(0);
    await expect(receiveSiteIntake(db, { ...card("claim:4", 1, "Onix"), firstSlot: 500, lastSlot: 520 })).rejects.toThrow("Invalid slot range");
    expect(await boxSummary(db)).toEqual([
      { box: 1, row: 2, cards: 2, slotsUsed: 1, here: 2, last: 2, empty: {} },
      { box: 2, row: 1, cards: 1, slotsUsed: 1, here: 1, last: 1, empty: {} },
    ]);
  });
});
