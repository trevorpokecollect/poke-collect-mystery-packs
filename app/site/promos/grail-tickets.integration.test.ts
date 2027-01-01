// Grail Tickets (Trevor, Dec 31 2026): a fixed number of free Grail Packs hidden in paid packs, through the real buy, open,
// state and staff actions.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { reversePack } from "../core/admin-desk.server";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { clearEventCache, createEvent } from "../engage/events.server";
import { storeAction, storeState } from "../store/store.server";
import { grailOneIn, grailTicketView } from "./grail-tickets.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000;

const winOf = (o: { rewards: object | null }) => (o.rewards as { freePack?: { state: string; grail?: boolean } } | null)?.freePack;

describe("grail ticket odds", () => {
  it("grow with the price", () => {
    expect([400, 1000, 1500, 3500, 6500].map((p) => grailOneIn(400, p))).toEqual([1000, 400, 267, 114, 62]);
  });
});

describe.skipIf(!url)("grail tickets", () => {
  const wipe = async () => {
    for (const t of ["siteStaffAction", "siteRequest", "siteOpeningFair", "siteFairSeed", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteIntakeReceipt", "siteLedger", "siteWallet", "siteEvent"] as const) await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "stocking" } }, { key: { startsWith: "grail-tickets:" } }] } });
    await db.cardbitXpEvent.deleteMany({ where: { shop: "cardbit-site" } });
    await db.cardbitSparkTxn.deleteMany({ where: { shop: "cardbit-site" } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@grl.test" } } });
    clearEventCache();
  };
  const buyer = async () => {
    const c = await db.siteCustomer.create({ data: { email: `c-${randomUUID().slice(0, 8)}@grl.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    await postLedger(db, { customerId: c.id, delta: 1_000_000, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
    return c;
  };
  type Buyer = Awaited<ReturnType<typeof buyer>>;
  /** 20 = one per 20,000 Cardbits, so a 20,000 pack always wins. */
  const event = async (tickets = 10, multiplier = 20) => {
    const e = await db.siteEvent.create({ data: { kind: "grail_ticket", title: "Grail Tickets", multiplier, capBits: tickets, startsAt: new Date(Date.now() - H), endsAt: new Date(Date.now() + H) } });
    clearEventCache();
    return e;
  };
  const PRICE = 20_000;
  const buy = (c: Buyer, quantity: number, requestId = randomUUID()) => storeAction(db, c, { action: "open-many", requestId, id: "cobalt", quantity, amount: quantity * PRICE });
  const claim = (c: Buyer, requestId = randomUUID()) => storeAction(db, c, { action: "topup-spin-open", requestId });
  const ready = async (c: Buyer) => (await storeState(db, c)).account?.topupSpin?.ready ?? null;
  type Opened = { openingId: string; rewards: { freePack?: { state: string; grail?: boolean } } };
  const winsOf = (r: unknown) => ((r as { openings: Opened[] }).openings ?? []).filter((o) => o.rewards.freePack?.grail).map((o) => o.openingId);
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    await wipe();
    process.env.SITE_WELCOME_PACK = "on";
    process.env.SITE_WELCOME_SIGNUP = "off";
    await receiveSiteIntake(db, { eventKey: "grl:" + randomUUID(), quantity: 100, title: "Snorlax - 1/100", game: "pokemon", setName: "Test Set", number: "1/100", name: "Snorlax", finish: "Holofoil", language: "English", condition: "Near Mint" });
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow(), key = priceKey(c.printingKey, c.condition);
    await db.sitePrice.upsert({ where: { printingKey: key }, create: { printingKey: key, retailBits: 500, buybackBits: 450 }, update: { retailBits: 500, buybackBits: 450 } });
    const cards = await db.siteCopy.findMany({ select: { id: true }, take: 30 });
    await db.siteCopy.updateMany({ where: { id: { in: cards.map((x) => x.id) } }, data: { packId: "grail" } });
    await db.sitePack.update({ where: { id: "grail" }, data: { active: true, priceBits: 6500, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 20_000, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  }, 60_000);
  afterAll(async () => {
    await wipe();
    await db.sitePack.updateMany({ where: { id: { in: ["cobalt", "grail"] } }, data: { active: false } });
    delete process.env.SITE_WELCOME_PACK;
    delete process.env.SITE_WELCOME_SIGNUP;
    await db.$disconnect();
  });

  it("no event: nothing", async () => {
    const c = await buyer();
    expect(winsOf(await buy(c, 3))).toEqual([]);
    expect((await storeState(db, c)).grailTickets).toBeNull();
  }, 60_000);

  it("staff make it with sane numbers, for every pack", async () => {
    const t = { startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + H).toISOString(), kind: "grail_ticket" };
    await expect(createEvent(db, "t", { ...t, multiplier: 400 })).rejects.toThrow(/1 to 100 tickets/);
    await expect(createEvent(db, "t", { ...t, multiplier: 400, capBits: 101 })).rejects.toThrow(/1 to 100 tickets/);
    await expect(createEvent(db, "t", { ...t, multiplier: 400, capBits: 10, packId: "cobalt" })).rejects.toThrow(/every pack/);
    expect(await createEvent(db, "t", { ...t, multiplier: 400, capBits: 10 })).toMatchObject({ title: "Grail Tickets", capBits: 10, packId: null });
    expect(await grailTicketView(db, [{ id: "a", priceBits: 1000 }])).toMatchObject({ total: 10, left: 10, oneIn: { a: 400 } });
  });

  it("buyers at the same moment never get more than the supply, and the bar goes away", async () => {
    await event(10);
    const people = await Promise.all(Array.from({ length: 6 }, buyer));
    const won: string[] = [];
    // Busy packs ask the buyer to try again, like the site does.
    await Promise.all(people.map(async (c) => {
      for (let tries = 0, done = 0; done < 2 && tries < 20; tries++) await buy(c, 2).then((r) => { won.push(...winsOf(r)); done++; }, () => new Promise((f) => setTimeout(f, 100)));
    }));
    expect(won).toHaveLength(10); // 24 packs, every one a winning roll
    const lists = await db.appValue.findMany({ where: { key: { startsWith: "stocking-free:" } } });
    expect(lists.flatMap((l) => JSON.parse(l.value) as unknown[])).toHaveLength(10);
    clearEventCache();
    expect((await storeState(db, people[0])).grailTickets).toBeNull();
  }, 120_000);

  it("a ticket opens one free Grail Pack, once, even on a repeated or doubled request", async () => {
    await event(2);
    const c = await buyer(), req = randomUUID();
    const won = winsOf(await buy(c, 3, req));
    expect(won).toHaveLength(2);
    expect(winsOf(await buy(c, 3, req))).toEqual(won); // same request again
    expect(await ready(c)).toMatchObject({ source: "grail", title: "Grail Ticket", packId: "grail", left: 2 });
    const before = await balanceOf(db, c.id), again = randomUUID();
    const r = (await claim(c, again)) as { openingId: string; packId: string };
    expect(((await claim(c, again)) as { openingId: string }).openingId).toBe(r.openingId);
    expect(r.packId).toBe("grail");
    await Promise.allSettled([claim(c), claim(c), claim(c)]);
    while (await ready(c)) await claim(c);
    const opened = await db.siteOpening.findMany({ where: { customerId: c.id, promo: { startsWith: "topup-spin:grl_" } } });
    expect(opened).toHaveLength(2);
    expect(opened.every((o) => o.packId === "grail" && o.priceBits === 0)).toBe(true);
    await expect(claim(c)).rejects.toMatchObject({ code: "topup_spin_none" });
    expect(await balanceOf(db, c.id)).toBe(before);
    const shown = (await storeState(db, c)).openings.filter(winOf);
    expect(shown.map((o) => winOf(o))).toEqual([expect.objectContaining({ grail: true, state: "opened" }), expect.objectContaining({ grail: true, state: "opened" })]);
  }, 90_000);

  it("waits when Grail Packs are out of stock, instead of opening another pack", async () => {
    await event(1);
    const c = await buyer();
    await buy(c, 2);
    await db.sitePack.update({ where: { id: "grail" }, data: { active: false } });
    await expect(claim(c)).rejects.toMatchObject({ code: "sold_out", message: expect.stringContaining("Grail Ticket will wait") });
    await db.sitePack.update({ where: { id: "grail" }, data: { active: true } });
    expect(((await claim(c)) as { packId: string }).packId).toBe("grail");
  }, 60_000);

  it("staff and test accounts never take one, and a reversed pack loses its ticket", async () => {
    await event(1);
    const staff = await buyer();
    await db.siteCustomer.update({ where: { id: staff.id }, data: { email: "trevor@cardbit.com" } });
    try {
      expect(winsOf(await buy({ ...staff, email: "trevor@cardbit.com" }, 2))).toEqual([]);
    } finally {
      await db.siteCustomer.update({ where: { id: staff.id }, data: { email: staff.email } });
    }
    const c = await buyer(), [id] = winsOf(await buy(c, 2));
    expect(id).toBeTruthy();
    await reversePack(db, "staff@test", { openingId: id, reason: "test reversal", requestId: randomUUID() });
    expect(await ready(c)).toBeNull();
  }, 60_000);
});
