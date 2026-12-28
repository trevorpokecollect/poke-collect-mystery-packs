// Dec 28 2026: staff close accounts and take their vault cards back to inventory.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { takeBackCsv } from "../../routes/staff.take-back";
import { priceKey } from "./stock.server";
import { TakeBackError, parseIds, takeBackAndClose, takeBackMany, takeBackPreview } from "./take-back.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const ACTOR = "staff@cardbit.test";
const WHY = "One account per person";

it("reads a pasted list, each id once", () => {
  expect(parseIds("cmaaaaaaaa1\n cmaaaaaaaa2, cmaaaaaaaa1\r\n\n")).toEqual(["cmaaaaaaaa1", "cmaaaaaaaa2"]);
  expect(parseIds(null)).toEqual([]);
});

describe.skipIf(!url)("take cards back and close", () => {
  let n = 0;
  const wipe = async () => {
    const ids = (await db.siteCustomer.findMany({ where: { email: { endsWith: "@takeback.test" } }, select: { id: true } })).map((c) => c.id);
    const copies = (await db.siteCopy.findMany({ where: { receiptKey: { startsWith: "tb-" } }, select: { id: true } })).map((c) => c.id);
    await db.siteTrade.deleteMany({ where: { fromId: { in: ids } } });
    await db.siteStaffAction.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCopyEvent.deleteMany({ where: { copyId: { in: copies } } });
    await db.siteCopy.deleteMany({ where: { id: { in: copies } } });
    await db.sitePrice.deleteMany({ where: { printingKey: { startsWith: "tb-" } } });
    await db.siteTopup.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteSession.deleteMany({ where: { customerId: { in: ids } } });
    await db.siteCustomer.deleteMany({ where: { id: { in: ids } } });
  };
  const person = (frozen = true) => db.siteCustomer.create({ data: { email: `p${++n}@takeback.test`, frozenAt: frozen ? new Date() : null } });
  const card = async (ownerId: string, status = "VAULTED", offer: number | null = 400) => {
    const key = `tb-${++n}-${Date.now()}`;
    if (offer != null) await db.sitePrice.create({ data: { printingKey: priceKey(key, "Near Mint"), retailBits: 500, buybackBits: offer } });
    return db.siteCopy.create({
      data: { receiptKey: key, printingKey: key, title: `Card "${n}"`, game: "pokemon", setName: "Take Back Set", number: String(n), name: `Card ${n}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: key, faceKey: key, status, ownerId },
    });
  };
  const pay = (customerId: string, status: string) =>
    db.siteTopup.create({ data: { customerId, cents: 1000, baseBits: 1000, bonusBits: 0, status, provider: "stripe", billingState: "AL", billingZip: "35758" } });

  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("returns every vault card to inventory, closes the account, ends sessions and offers, and logs the cards", async () => {
    const [a, other] = [await person(), await person(false)];
    const [x, y, theirs] = [await card(a.id), await card(a.id, "VAULTED", null), await card(other.id)];
    const shipped = await card(a.id, "SHIPPED");
    await db.siteSession.create({ data: { id: `tb-${a.id}`, customerId: a.id, expiresAt: new Date(Date.now() + 1e7) } });
    const offer = await db.siteTrade.create({ data: { fromId: a.id, toId: other.id, friendId: "open:x", fromCopyIds: [x.id], toCopyIds: [theirs.id], requestKey: `tb-${a.id}`, expiresAt: new Date(Date.now() + 1e7) } });

    const [seen] = await takeBackPreview(db, [a.id]);
    expect(seen).toMatchObject({ blocked: null, value: 400, unpriced: 1 });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: x.id } })).status).toBe("VAULTED"); // a preview changes nothing

    expect(await takeBackAndClose(db, ACTOR, { customerId: a.id, reason: WHY })).toEqual({ replay: false, cards: 2, value: 400 });
    for (const c of [x, y]) expect(await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "DRAFT", ownerId: null, autoRestock: true });
    expect(await db.siteCopyEvent.count({ where: { copyId: { in: [x.id, y.id] }, fromStatus: "VAULTED", toStatus: "DRAFT", actor: `staff:${ACTOR}` } })).toBe(2);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: shipped.id } })).toMatchObject({ status: "SHIPPED", ownerId: a.id });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ status: "VAULTED", ownerId: other.id });
    expect((await db.siteCustomer.findUniqueOrThrow({ where: { id: a.id } })).closedAt).toBeTruthy();
    expect((await db.siteSession.findUniqueOrThrow({ where: { id: `tb-${a.id}` } })).revokedAt).toBeTruthy();
    expect(await db.siteTrade.findUniqueOrThrow({ where: { id: offer.id } })).toMatchObject({ status: "cancelled", reason: "account_closed" });
    const log = await db.siteStaffAction.findFirstOrThrow({ where: { customerId: a.id, action: "take_back" } });
    expect(log).toMatchObject({ actor: ACTOR, reason: WHY });
    expect((log.detail as { cards: { id: string }[] }).cards.map((c) => c.id).sort()).toEqual([x.id, y.id].sort());

    // A retry never acts twice, even after the card has gone to someone else.
    await db.siteCopy.update({ where: { id: x.id }, data: { status: "VAULTED", ownerId: other.id } });
    expect(await takeBackAndClose(db, ACTOR, { customerId: a.id, reason: WHY })).toEqual({ replay: true, cards: 2, value: 400 });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: x.id } })).ownerId).toBe(other.id);
    expect(await db.siteStaffAction.count({ where: { customerId: a.id } })).toBe(1);
  });

  it("changes nothing on an account that isn't frozen, still has a payment, or is shipping", async () => {
    const [open, paid, refunded, shipping] = [await person(false), await person(), await person(), await person()];
    await pay(paid.id, "CREDITED");
    await pay(refunded.id, "REFUNDED");
    await card(shipping.id, "SHIP_LOCKED");
    const cards = await Promise.all([open, paid, refunded, shipping].map((p) => card(p.id)));
    expect((await takeBackPreview(db, [open.id, paid.id, refunded.id, shipping.id, "cmnosuchone"])).map((r) => r.blocked)).toEqual([
      "Not frozen", "1 payment not refunded yet", null, "1 card being packed for shipping", "No such account",
    ]);
    await expect(takeBackAndClose(db, ACTOR, { customerId: paid.id, reason: WHY })).rejects.toThrow(TakeBackError);
    const r = await takeBackMany(db, ACTOR, [open.id, paid.id, refunded.id, shipping.id, "cmnosuchone"], WHY);
    expect(r).toMatchObject({ closed: 1, cards: 1, value: 400, left: [] });
    expect(r.skipped).toHaveLength(4);
    expect((await db.siteCopy.findMany({ where: { id: { in: cards.map((c) => c.id) }, status: "VAULTED" } })).length).toBe(3);
    expect(await db.siteCustomer.count({ where: { id: { in: [open.id, paid.id, shipping.id] }, closedAt: null } })).toBe(3);
  });

  it("hands back the rest when time runs out, and two runs at once act once", async () => {
    const a = await person();
    await card(a.id);
    expect(await takeBackMany(db, ACTOR, [a.id], WHY, -1)).toMatchObject({ closed: 0, left: [a.id] });
    const [r1, r2] = await Promise.all([takeBackMany(db, ACTOR, [a.id], WHY), takeBackMany(db, ACTOR, [a.id], WHY)]);
    expect(r1.closed + r2.closed).toBe(1);
    expect(await db.siteStaffAction.count({ where: { customerId: a.id } })).toBe(1);
  });

  it("lists each card on its own line and keeps quotes and formulas safe", async () => {
    const a = await person();
    await card(a.id);
    await card(a.id);
    const rows = await takeBackPreview(db, [a.id]);
    rows[0].cards[0].title = '=1+"x"';
    const csv = takeBackCsv(rows).split("\r\n");
    expect(csv).toHaveLength(3);
    expect(csv.join("\n")).toContain(`"'=1+""x"""`);
  });
});
