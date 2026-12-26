// Free Pack Chance (Trevor, Dec 25 2026: "a chance to pull a free random pack with every pack", then "We just need to fully
// test how the free pack works"). Every check goes through the real buy, open, state and staff actions.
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
import { freePackChanceView, freePackForOpening, freePackOneIn } from "./free-pack-chance.server";
import { stockingFreeReady } from "./stocking.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const H = 3600_000, DAY = 24 * H;

const winOf = (o: { rewards: object | null }) => (o.rewards as { freePack?: { state: string } } | null)?.freePack;

describe("free pack odds", () => {
  it("follow the pack's price, so every pack gives back about the same share", () => {
    const at = (price: number) => freePackOneIn(12, price);
    expect([350, 400, 500, 1000, 1200, 1500, 2500, 3500, 3750, 6000].map(at)).toEqual([34, 30, 24, 12, 10, 8, 5, 3, 3, 2]);
    expect(at(50_000)).toBe(2); // never better than 1 in 2
    // A 500 Cardbit Free Pack costs 4 to 5% of any pack's price.
    for (const price of [350, 400, 500, 1000, 1200, 1500, 2500, 3500, 3750, 6000]) {
      const pct = (100 * 500) / at(price) / price;
      expect(pct).toBeGreaterThan(3.9);
      expect(pct).toBeLessThan(5);
    }
  });
});

describe.skipIf(!url)("free pack chance", () => {
  const wipe = async () => {
    for (const t of ["siteStaffAction", "siteRequest", "siteOpeningFair", "siteFairSeed", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteIntakeReceipt", "siteLedger", "siteWallet", "siteEvent"] as const) await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
    await db.appValue.deleteMany({ where: { key: { startsWith: "stocking" } } });
    await db.cardbitXpEvent.deleteMany({ where: { shop: "cardbit-site" } });
    await db.cardbitSparkTxn.deleteMany({ where: { shop: "cardbit-site" } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@fpk.test" } } });
    clearEventCache();
  };
  const buyer = async () => {
    const c = await db.siteCustomer.create({ data: { email: `c-${randomUUID().slice(0, 8)}@fpk.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    await postLedger(db, { customerId: c.id, delta: 1_000_000, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
    return c;
  };
  type Buyer = Awaited<ReturnType<typeof buyer>>;
  /** 5 = one per 5,000 Cardbits, so a 2,500 pack is 1 in 2. */
  const event = async (from = -H, to = H, multiplier = 5) => {
    const e = await db.siteEvent.create({ data: { kind: "free_pack_chance", title: "Free Pack Chance", multiplier, capBits: 500, startsAt: new Date(Date.now() + from), endsAt: new Date(Date.now() + to) } });
    clearEventCache();
    return e;
  };
  const buy = (c: Buyer, quantity: number, requestId = randomUUID()) => storeAction(db, c, { action: "open-many", requestId, id: "cobalt", quantity, amount: quantity * 2500 });
  const claim = (c: Buyer) => storeAction(db, c, { action: "topup-spin-open", requestId: randomUUID() });
  const ready = async (c: Buyer) => (await storeState(db, c)).account?.topupSpin?.ready ?? null;
  type Opened = { openingId: string; rewards: { freePack?: { state: string }; xp: number; sparks: number } };
  const winsOf = (r: unknown) => ((r as { openings: Opened[] }).openings ?? []).filter((o) => o.rewards.freePack).map((o) => o.openingId);
  /** Buys until at least `n` Free Packs are waiting (1 in 2 each). */
  const winAtLeast = async (c: Buyer, n: number) => {
    const won: string[] = [];
    while (won.length < n) won.push(...winsOf(await buy(c, 10)));
    return won;
  };

  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    await wipe();
    process.env.SITE_WELCOME_PACK = "on";
    process.env.SITE_WELCOME_SIGNUP = "off";
    await receiveSiteIntake(db, { eventKey: "fpk:" + randomUUID(), quantity: 100, title: "Snorlax - 1/100", game: "pokemon", setName: "Test Set", number: "1/100", name: "Snorlax", finish: "Holofoil", language: "English", condition: "Near Mint" });
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow(), key = priceKey(c.printingKey, c.condition);
    await db.sitePrice.upsert({ where: { printingKey: key }, create: { printingKey: key, retailBits: 500, buybackBits: 450 }, update: { retailBits: 500, buybackBits: 450 } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 2500, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  }, 60_000);
  afterAll(async () => {
    await wipe();
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    delete process.env.SITE_WELCOME_PACK;
    delete process.env.SITE_WELCOME_SIGNUP;
    await db.$disconnect();
  });

  it("no event: no Free Pack, no odds and nothing on the page", async () => {
    const c = await buyer();
    expect(winsOf(await buy(c, 10))).toEqual([]);
    const s = await storeState(db, c);
    expect(s.freePackChance).toBeNull();
    expect(s.account?.topupSpin?.ready ?? null).toBeNull();
    await expect(claim(c)).rejects.toMatchObject({ code: "topup_spin_none", message: "No Free Pack Is Waiting on Your Account." });
  }, 60_000);

  it("staff can make the event only for every pack, with a sane number", async () => {
    const t = { startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + H).toISOString() };
    await expect(createEvent(db, "t", { kind: "free_pack_chance", multiplier: 2, capBits: 500, ...t })).rejects.toThrow(/from 5 to 100/);
    await expect(createEvent(db, "t", { kind: "free_pack_chance", multiplier: 12, capBits: 50, ...t })).rejects.toThrow(/every pack/);
    await expect(createEvent(db, "t", { kind: "free_pack_chance", multiplier: 12, capBits: 500, packId: "cobalt", ...t })).rejects.toThrow(/every pack/);
    expect(await createEvent(db, "t", { kind: "free_pack_chance", multiplier: 12, capBits: 500, ...t })).toMatchObject({ title: "Free Pack Chance", capBits: 500, packId: null });
    clearEventCache();
    expect(await freePackChanceView(db, [{ id: "a", priceBits: 1500 }, { id: "b", priceBits: 6000 }])).toMatchObject({ title: "Free Pack Chance", oneIn: { a: 8, b: 2 } });
  });

  it("the roll uses the pack's own odds, and a free pack never rolls", async () => {
    await event(-H, H, 12);
    const c = await buyer(), asked: number[] = [];
    const roll = (price: number, hit: number) => db.$transaction((tx) => freePackForOpening(tx, c.id, "o" + randomUUID(), { priceBits: price }, new Date(), (n) => { asked.push(n); return hit; }));
    expect(await roll(1500, 1)).toBe(false);
    expect(await roll(1500, 7)).toBe(false);
    expect(await roll(6000, 0)).toBe(true);
    expect(await roll(0, 0)).toBe(false);
    expect(asked).toEqual([8, 8, 2]);
  });

  it("several packs: every win waits, a repeated request changes nothing, and each opens once for free", async () => {
    await event();
    const c = await buyer(), req = randomUUID();
    let first = await buy(c, 20, req), won = winsOf(first);
    expect(await buy(c, 20, req).then(winsOf)).toEqual(won); // same request again (lost reply, double tap)
    if (won.length < 2) { first = await buy(c, 20); won = [...won, ...winsOf(first)]; }
    expect(won.length).toBeGreaterThanOrEqual(2);
    expect(await ready(c)).toMatchObject({ source: "chance", title: "Free Pack", left: won.length });
    // Results after a refresh or from My Packs show the same wins.
    const shown = (await storeState(db, c)).openings.filter(winOf);
    expect(shown.map((o) => o.id).sort()).toEqual([...won].sort());
    expect(shown.every((o) => winOf(o)!.state === "waiting" && !o.free)).toBe(true);

    const xp = await db.cardbitXpEvent.count({ where: { customerId: c.id } }), sparks = await db.cardbitSparkTxn.count({ where: { customerId: c.id } });
    const before = await balanceOf(db, c.id);
    for (let left = won.length; left > 0; left--) {
      expect((await ready(c))!.left).toBe(left);
      const r = (await claim(c)) as { openingId: string; packId: string };
      const o = await db.siteOpening.findUniqueOrThrow({ where: { id: r.openingId } });
      expect(o).toMatchObject({ customerId: c.id, priceBits: 0, demo: false, sealed: false });
      expect(o.promo).toMatch(/^topup-spin:fpk_/);
      expect(await db.siteCopy.count({ where: { openingId: o.id, ownerId: c.id, status: "VAULTED" } })).toBe(1);
    }
    expect(await ready(c)).toBeNull(); // and a Free Pack never wins another one
    await expect(claim(c)).rejects.toMatchObject({ code: "topup_spin_none" });
    expect(await balanceOf(db, c.id)).toBe(before);
    expect(await db.cardbitXpEvent.count({ where: { customerId: c.id } })).toBe(xp);
    expect(await db.cardbitSparkTxn.count({ where: { customerId: c.id } })).toBe(sparks);
    const after = (await storeState(db, c)).openings.filter(winOf);
    expect(after).toHaveLength(won.length);
    expect(after.every((o) => winOf(o)!.state === "opened")).toBe(true);
  }, 90_000);

  it("one pack at a time wins too, and the reply says so", async () => {
    await event();
    const c = await buyer();
    let won: Opened | null = null;
    for (let i = 0; i < 30 && !won; i++) {
      const r = (await storeAction(db, c, { action: "open", requestId: randomUUID(), id: "cobalt" })) as unknown as Opened & { state: { account: { topupSpin: { ready: { left: number } | null } } } };
      if (r.rewards.freePack) { won = r; expect(r.rewards.freePack).toEqual({ state: "waiting" }); }
    }
    expect(won).not.toBeNull();
    expect(await ready(c)).toMatchObject({ source: "chance", left: 1 });
  }, 60_000);

  it("taps at the same moment never open more Free Packs than were won", async () => {
    await event();
    const c = await buyer(), won = await winAtLeast(c, 2);
    const out = await Promise.allSettled(Array.from({ length: won.length + 4 }, () => claim(c)));
    const opened = await db.siteOpening.findMany({ where: { customerId: c.id, promo: { startsWith: "topup-spin:" } }, select: { promo: true } });
    expect(opened.length).toBe(out.filter((x) => x.status === "fulfilled").length);
    expect(opened.length).toBeLessThanOrEqual(won.length);
    expect(new Set(opened.map((o) => o.promo)).size).toBe(opened.length);
    while (await ready(c)) await claim(c);
    expect(await db.siteOpening.count({ where: { customerId: c.id, promo: { startsWith: "topup-spin:" } } })).toBe(won.length);
  }, 90_000);

  it("belongs to the account that won it", async () => {
    await event();
    const a = await buyer(), b = await buyer();
    await winAtLeast(a, 1);
    expect(await ready(b)).toBeNull();
    await expect(claim(b)).rejects.toMatchObject({ code: "topup_spin_none" });
  }, 60_000);

  it("a reversed pack takes its own unopened Free Pack with it, never the others", async () => {
    await event();
    const c = await buyer(), won = await winAtLeast(c, 3);
    const reverse = (openingId: string) => reversePack(db, "staff@test", { openingId, reason: "test reversal", requestId: randomUUID() });
    await reverse(won[0]); // the oldest one, which would be offered first
    expect(await ready(c)).toMatchObject({ left: won.length - 1 });
    await reverse(won[1]);
    expect(await ready(c)).toMatchObject({ left: won.length - 2 });
    await claim(c);
    expect(await db.siteOpening.count({ where: { customerId: c.id, promo: `topup-spin:fpk_${won[2]}` } })).toBe(1);
  }, 60_000);

  it("after the event: no new wins, and a won Free Pack stays for 7 days", async () => {
    const ev = await event();
    const c = await buyer(), won = await winAtLeast(c, 1);
    await db.siteEvent.update({ where: { id: ev.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    clearEventCache();
    expect(winsOf(await buy(c, 10))).toEqual([]);
    expect(await ready(c)).toMatchObject({ left: won.length });
    const key = `stocking-free:${c.id}`;
    const age = async (ms: number) => {
      const row = await db.appValue.findUniqueOrThrow({ where: { key } });
      await db.appValue.update({ where: { key }, data: { value: JSON.stringify((JSON.parse(row.value) as { at: string }[]).map((f) => ({ ...f, at: new Date(Date.now() - ms).toISOString() }))) } });
    };
    await age(7 * DAY - H);
    expect(await ready(c)).toMatchObject({ left: won.length });
    await age(7 * DAY + H);
    expect(await ready(c)).toBeNull();
    await expect(claim(c)).rejects.toMatchObject({ code: "topup_spin_none" });
    expect(winOf((await storeState(db, c)).openings.find((o) => o.id === won[0])!)!.state).toBe("expired");
  }, 60_000);

  it("a stocking's Free Pack from the same opening is a second one", async () => {
    await event();
    const c = await buyer(), [id] = await winAtLeast(c, 1), key = `stocking-free:${c.id}`;
    const row = await db.appValue.findUniqueOrThrow({ where: { key } });
    const mine = (JSON.parse(row.value) as { openingId: string }[]).filter((f) => f.openingId === id);
    await db.appValue.update({ where: { key }, data: { value: JSON.stringify([...mine, { ...mine[0], label: undefined }]) } });
    expect(await stockingFreeReady(db, c.id)).toMatchObject({ eventId: `fpk_${id}`, left: 2 });
    await claim(c);
    expect(await stockingFreeReady(db, c.id)).toMatchObject({ eventId: `stk_${id}`, source: "stocking", left: 1 });
    await claim(c);
    expect(await stockingFreeReady(db, c.id)).toBeNull();
  }, 60_000);

  // Saturday, Dec 26 2026: both offers on the same night.
  it("runs next to a Free Pack for Every $50: top-up packs open first, then the won ones, and none is lost", async () => {
    await event();
    const every = await db.siteEvent.create({ data: { kind: "topup_spin", title: "Free Pack for Every $50 Topped Up", multiplier: 50, capBits: 500, startsAt: new Date(Date.now() - H), endsAt: new Date(Date.now() + H) } });
    clearEventCache();
    const c = await buyer(), won = await winAtLeast(c, 2);
    // Each top-up counts on its own: $75 = 1, $100 = 2, and two of $40 = 0.
    for (const cents of [7500, 10_000, 4000, 4000]) await db.siteTopup.create({ data: { customerId: c.id, baseBits: cents, bonusBits: 0, cents, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99998" } });
    for (const left of [3, 2, 1]) {
      expect(await ready(c)).toMatchObject({ eventId: `${every.id}#${4 - left}`, left });
      await claim(c);
    }
    expect(await ready(c)).toMatchObject({ eventId: `fpk_${won[0]}`, left: won.length });
    for (let i = 0; i < won.length; i++) await claim(c);
    expect(await ready(c)).toBeNull();
    const free = await db.siteOpening.findMany({ where: { customerId: c.id, priceBits: 0 } });
    expect(free).toHaveLength(3 + won.length);
    expect(free.some((o) => winOf(o as unknown as { rewards: object | null }))).toBe(false); // a free pack never wins another one
  }, 60_000);
});
