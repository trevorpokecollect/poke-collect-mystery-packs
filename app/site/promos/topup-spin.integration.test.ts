// Free Pack Spin on a $20+ top-up (Trevor, Dec 16 2026, $5 average). Runs against TEST_DATABASE_URL.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { storeAction, storeState } from "../store/store.server";
import { clearEventCache } from "../engage/events.server";
import { nightDealsView } from "./topup-event.server";
import { topupSpinFor } from "./topup-spin.server";
import { welcomeBlock } from "./welcome-pack.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Test Set", number: "1/100",
  name, finish: "Holofoil", language: "English", condition: "Near Mint",
});
const EV = "test_topup_spin";
const wipe = async () => {
  await db.siteRequest.deleteMany();
  await db.siteOpeningFair.deleteMany();
  await db.siteFairSeed.deleteMany();
  await db.siteOpening.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.siteTopup.deleteMany({ where: { billingZip: "99998" } });
  await db.siteEvent.deleteMany({ where: { id: { startsWith: EV } } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@spin.test" } } });
};

describe.skipIf(!url)("Free Pack Spin on a $20+ top-up", () => {
  const H = 3600_000;
  const newCustomer = async () => {
    const c = await db.siteCustomer.create({ data: { email: `c-${randomUUID().slice(0, 8)}@spin.test` } });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const topUp = async (customerId: string, cents: number, data: Partial<{ status: string; kind: string; createdAt: Date }> = {}) => {
    const t = await db.siteTopup.create({ data: { customerId, baseBits: cents, bonusBits: 0, cents, provider: "stripe", status: "CREDITED", billingState: "TX", billingZip: "99998", ...data } });
    if ((data.status ?? "CREDITED") === "CREDITED") await postLedger(db, { customerId, delta: cents, kind: "TOPUP", idempotencyKey: `topup:${t.id}:base`, ref: t.id });
    return t;
  };
  const event = (id: string, startsAt: Date, endsAt: Date) =>
    db.siteEvent.create({ data: { id, kind: "topup_spin", title: "Free Pack Spin", multiplier: 20, capBits: 500, startsAt, endsAt } });

  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    await wipe();
    process.env.SITE_WELCOME_PACK = "on";
    process.env.SITE_WELCOME_SIGNUP = "off";
    await receiveSiteIntake(db, card("spin:" + randomUUID(), 8, "Snorlax"));
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { status: "POOLED", packId: "cobalt" } });
    const c = await db.siteCopy.findFirstOrThrow();
    await db.sitePrice.upsert({ where: { printingKey: priceKey(c.printingKey, c.condition) }, create: { printingKey: priceKey(c.printingKey, c.condition), retailBits: 300, buybackBits: 270 }, update: { retailBits: 300, buybackBits: 270 } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 500, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false } });
    delete process.env.SITE_WELCOME_PACK;
    await db.$disconnect();
  });

  it("a $20+ credited top-up during the event earns one spin; it opens a free pack once and isn't the Welcome Pack", async () => {
    const now = Date.now();
    await event(EV, new Date(now - H), new Date(now + H));
    const a = await newCustomer();
    expect(await topupSpinFor(db, a.id)).toMatchObject({ ready: null, offer: { eventId: EV, minDollars: 20, target: 500 } });
    await expect(storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "topup_spin_none" });

    await topUp(a.id, 1999); // $19.99: not enough
    await topUp(a.id, 5000, { status: "REFUNDED" }); // refunded: doesn't count
    await topUp(a.id, 5000, { kind: "GIFT" }); // gift card purchase: doesn't count
    await topUp(a.id, 5000, { createdAt: new Date(now - 2 * H) }); // before the event
    expect((await topupSpinFor(db, a.id)).ready).toBeNull();

    await topUp(a.id, 2000);
    const state = await storeState(db, a);
    expect(state.account?.topupSpin).toMatchObject({ ready: { eventId: EV, minDollars: 20, target: 500 }, offer: null });
    const before = await balanceOf(db, a.id);
    const r = await storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() });
    expect(r.packId).toBe("cobalt");
    expect(await balanceOf(db, a.id)).toBe(before); // free
    const o = await db.siteOpening.findUniqueOrThrow({ where: { id: r.openingId as string } });
    expect(o).toMatchObject({ priceBits: 0, demo: false, promo: `topup-spin:${EV}` });
    expect(await db.siteCopy.count({ where: { openingId: o.id, ownerId: a.id, status: "VAULTED" } })).toBe(1);
    // One per account per event, even with another qualifying top-up.
    await topUp(a.id, 10000);
    await expect(storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "topup_spin_none" });
    expect(await topupSpinFor(db, a.id)).toEqual({ ready: null, offer: null });
    // Not the Welcome Pack: the account can still open that.
    expect(await welcomeBlock(db, a.id)).toBeNull();
    expect((await storeState(db, a)).account?.welcomePack).toMatchObject({ ready: true });
  });

  it("an earned spin can be used after the event ends (7 days), never before or after that", async () => {
    const now = Date.now();
    await event(EV, new Date(now - 5 * H), new Date(now - H));
    const a = await newCustomer();
    await topUp(a.id, 2500, { createdAt: new Date(now - 2 * H) });
    expect(await topupSpinFor(db, a.id)).toMatchObject({ ready: { eventId: EV }, offer: null });
    const b = await newCustomer();
    expect(await topupSpinFor(db, b.id)).toEqual({ ready: null, offer: null }); // ended: no offer
    await storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() });
    await db.siteEvent.update({ where: { id: EV }, data: { startsAt: new Date(now - 9 * 24 * H), endsAt: new Date(now - 8 * 24 * H) } });
    const c = await newCustomer();
    await topUp(c.id, 2500, { createdAt: new Date(now - 8.5 * 24 * H) });
    expect((await topupSpinFor(db, c.id)).ready).toBeNull();
  });

  it("every $35 (Trevor, Dec 28 2026): one pack per full $35 in a top-up, each top-up on its own, never the Booster Pack", async () => {
    const now = Date.now();
    // A Booster Pack on sale beside Mystery, at the event's own average: without the rule it would take every pick.
    await receiveSiteIntake(db, card("spin:" + randomUUID(), 8, "Pikachu"));
    await db.siteCopy.updateMany({ where: { name: "Pikachu" }, data: { status: "POOLED", packId: "prism", retailBits: 500 } });
    await db.sitePack.upsert({ where: { id: "prism" }, create: { id: "prism", title: "Booster", priceBits: 500, cardsPerPack: 1, active: true }, update: { active: true, priceBits: 500, cardsPerPack: 1, limitedUntil: null, limitedEnds: false } });
    try {
      await db.siteEvent.create({ data: { id: EV, kind: "topup_spin", title: "Free Pack for Every $35 Topped Up", multiplier: 35, capBits: 500, startsAt: new Date(now - H), endsAt: new Date(now + H) } });
      const a = await newCustomer();
      expect((await topupSpinFor(db, a.id)).offer).toMatchObject({ minDollars: 35, every: true, allDay: false });
      for (const cents of [3400, 2500]) await topUp(a.id, cents); // $59 in two top-ups: neither has a full $35
      expect((await topupSpinFor(db, a.id)).ready).toBeNull();
      for (const cents of [3500, 6900, 7000]) await topUp(a.id, cents); // 1 + 1 + 2
      expect((await topupSpinFor(db, a.id)).ready).toMatchObject({ left: 4, minDollars: 35 });
      for (let i = 0; i < 4; i++) expect((await storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() })).packId).toBe("cobalt");
      await expect(storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() })).rejects.toMatchObject({ code: "topup_spin_none" });
    } finally {
      await db.sitePack.update({ where: { id: "prism" }, data: { active: false } });
    }
  });

  it("Monday Dec 28 2026: the $35 promo runs all day, right after Sunday's 10% bonus, and says Today", async () => {
    const id = "evt_topup_spin_20261228";
    const e = await db.siteEvent.findUniqueOrThrow({ where: { id } }); // from its migration
    expect([e.startsAt.toISOString(), e.endsAt.toISOString()]).toEqual(["2026-12-28T06:00:00.000Z", "2026-12-29T06:00:00.000Z"]); // midnight to midnight CT
    const a = await newCustomer();
    const at = (iso: string) => { clearEventCache(); return new Date(iso); };
    for (const iso of ["2026-12-28T05:59:59Z", "2026-12-29T06:00:00Z"]) {
      expect((await topupSpinFor(db, a.id, at(iso))).offer).toBeNull();
      expect(await nightDealsView(db, at(iso))).toBeNull();
    }
    for (const iso of ["2026-12-28T06:00:00Z", "2026-12-28T15:00:00Z", "2026-12-29T05:59:00Z"]) {
      expect((await topupSpinFor(db, a.id, at(iso))).offer).toMatchObject({ eventId: id, minDollars: 35, every: true, allDay: true });
      expect(await nightDealsView(db, at(iso))).toMatchObject({ freePackMin: 35, freePackEvery: true, allDay: true });
    }
    clearEventCache();
  });

  it("two spins at once give one pack", async () => {
    const now = Date.now();
    await event(EV, new Date(now - H), new Date(now + H));
    const a = await newCustomer();
    await topUp(a.id, 2000);
    const out = await Promise.allSettled([1, 2, 3].map(() => storeAction(db, a, { action: "topup-spin-open", requestId: randomUUID() })));
    expect(out.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.siteOpening.count({ where: { customerId: a.id, promo: `topup-spin:${EV}` } })).toBe(1);
  });

  it("staff preview: a top-up after `earliest` counts toward an event that hasn't started for real yet", async () => {
    const now = Date.now();
    await event(EV + "_pv", new Date(now + 3 * H), new Date(now + 6 * H));
    const a = await newCustomer();
    await topUp(a.id, 2000, { createdAt: new Date(now - 60_000) });
    expect(await topupSpinFor(db, a.id)).toMatchObject({ ready: null, offer: null }); // not live yet for anyone
    const at = new Date(now + 3 * H + 60_000);
    expect((await topupSpinFor(db, a.id, at)).ready).toBeNull(); // the top-up was before the event
    expect((await topupSpinFor(db, a.id, at, new Date(now - H))).ready).toMatchObject({ eventId: EV + "_pv" });
  });
});
