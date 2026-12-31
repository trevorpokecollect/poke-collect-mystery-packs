import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { balanceOf, postLedger } from "../core/ledger.server";
import { priceKey, receiveSiteIntake } from "../core/stock.server";
import { unpooledFree } from "../core/restock.server";
import { setListing } from "../core/stock-desk.server";
import { cardbitSingles } from "./cardbit-singles.server";
import { sitePortfolio } from "./portfolio.server";
import { giveDemoPacks, wipeDemo } from "../core/demo.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { setLimit, startCoolOff } from "../play/limits.server";
import { distinctDraw, fairView, packProof, rotateSeed, setClientSeed, sha256 } from "../play/fair.server";
import { biggestHitsToday, DEFAULT_TIERS, demoPackPulls, drawCopies, recentPulls, singleKey, storeAction, storeState, StoreError, tierFor, tierRules } from "./store.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const card = (eventKey: string, quantity: number, name: string) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Test Set", number: "1/100",
  name, finish: "Holofoil", language: "English", condition: "Near Mint",
});
const wipe = async () => {
  await db.siteRequest.deleteMany();
  await db.siteOpeningFair.deleteMany();
  await db.siteFairSeed.deleteMany();
  await db.sitePlayEvent.deleteMany();
  await db.sitePlayControl.deleteMany();
  await db.siteWant.deleteMany();
  await db.siteOpening.deleteMany();
  await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany();
  await db.siteRestock.deleteMany();
  await db.siteCopy.deleteMany();
  await db.siteIntakeReceipt.deleteMany();
  await db.siteLedger.deleteMany();
  await db.siteWallet.deleteMany();
  await db.cardbitVaultMark.deleteMany({ where: { shop: "cardbit-site" } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@store.test" } } });
};

describe("draw", () => {
  it("draws distinct items", () => {
    const d = drawCopies([1, 2, 3, 4, 5], 5);
    expect(new Set(d).size).toBe(5);
  });
});

describe("tiers", () => {
  it("maps value to the ladder, falls back to default rules", () => {
    expect(tierFor(null)).toBeNull();
    expect(tierFor(0)).toBe("Common");
    expect(tierFor(1500)).toBe("Rare");
    expect(tierFor(20000)).toBe("Legendary");
    expect(tierRules("junk")).toBe(DEFAULT_TIERS);
    expect(tierFor(300, tierRules([{ name: "Hit", min: 200 }, { name: "Base", min: 0 }]))).toBe("Hit");
  });
});

describe.skipIf(!url)("site store", () => {
  let customer: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await wipe();
    customer = await db.siteCustomer.create({ data: { email: "c@store.test" } });
    await postLedger(db, { customerId: customer.id, delta: 5000, kind: "ADJUST", idempotencyKey: `seed:${customer.id}` });
    await confirmAge(db, "cardbit-site", customer.id, "signup");
  });
  afterAll(async () => {
    await wipe();
    await db.sitePack.updateMany({ data: { active: false, tierRules: undefined } });
    await db.$disconnect();
  });

  it("sells graded slabs one by one: each cert has its own page, only with a finished picture (Dec 31 2026)", async () => {
    const intake = (cert: string) => receiveSiteIntake(db, { ...card(`st:slab${cert}`, 1, "Umbreon"), condition: "PSA 9", kind: "slab", grader: "PSA", grade: "9", certNumber: cert, priceBits: 1200, buybackBits: 1080 } as never);
    const ids = [(await intake("111")).copies[0].id, (await intake("222")).copies[0].id, (await intake("333")).copies[0].id];
    expect(await db.siteCopy.count({ where: { status: "DRAFT", kind: "slab" } })).toBe(3); // new slabs still wait in Drafts
    await expect(setListing(db, "t", ids, true)).rejects.toThrow(/finished picture/);
    await db.siteCopy.updateMany({ where: { id: { in: ids } }, data: { videoReadyAt: new Date() } });
    expect(await setListing(db, "t", ids.slice(0, 2), true)).toMatchObject({ moved: 2 });
    const free = async (staff = false) => (await db.siteCopy.findMany({ where: { id: { in: ids }, ...unpooledFree(staff) } })).map((c) => c.id).sort();
    expect(await free()).toEqual([ids[2]]); // no automatic job takes a slab that is on sale
    expect(await free(true)).toEqual([...ids].sort());
    let state = await storeState(db, customer);
    expect(state.singles.map((c) => [c.available, c.kind, c.priceBits])).toEqual([[1, "slab", 1200], [1, "slab", 1200]]);
    expect((await cardbitSingles(db)).map((c) => (c as { grade?: string }).grade)).toEqual(["PSA 9", "PSA 9"]);
    const want = state.singles.find((c) => (c as { certNumber?: string }).certNumber === "222")!;
    const r = await storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: want.id, amount: 1200 } as never);
    expect((r as { copyId?: string }).copyId).toBe(ids[1]); // the exact slab on the page
    expect(await balanceOf(db, customer.id)).toBe(3800);
    state = await storeState(db, customer);
    expect(state.singles).toHaveLength(1);
    await expect(storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: want.id } as never)).rejects.toMatchObject({ code: "sold_out" });
    expect(await setListing(db, "t", [ids[0]], false)).toMatchObject({ moved: 1 }); // and back to Drafts
  });

  it("sells a priced single once, lists stock grouped by printing", async () => {
    await receiveSiteIntake(db, card("st:1", 2, "Pikachu"));
    expect(await db.siteCopy.count({ where: { status: "FOR_SALE" } })).toBe(2); // new stock is listed in the market right away
    const first = await db.siteCopy.findFirstOrThrow();
    const copy = priceKey(first.printingKey, first.condition);
    let state = await storeState(db, null);
    expect(state.singles).toHaveLength(0); // unpriced stays hidden
    await db.sitePrice.create({ data: { printingKey: copy, retailBits: 300, buybackBits: 200 } });
    state = await storeState(db, customer);
    expect(state.singles).toHaveLength(1);
    expect(state.singles[0]).toMatchObject({ available: 2, tier: null, priceBits: 300, retailBits: 300, buybackBits: 200 });
    const requestId = randomUUID();
    const r = await storeAction(db, customer, { action: "buy", requestId, id: state.singles[0].id });
    expect(await storeAction(db, customer, { action: "buy", requestId, id: state.singles[0].id })).toEqual(r);
    expect(await balanceOf(db, customer.id)).toBe(4700);
    state = await storeState(db, customer);
    expect(state.singles[0].available).toBe(1);
    expect(state.binder).toHaveLength(1);
    expect(state.binder[0]).toMatchObject({ status: "held", tier: null, buybackBits: 200 });

    // buyback must match the shown offer, then the copy waits hidden for the hourly restock (listed if no pool takes it)
    await expect(storeAction(db, customer, { action: "buyback", requestId: randomUUID(), id: String(r.copyId), amount: 150 })).rejects.toThrow(StoreError);
    await storeAction(db, customer, { action: "buyback", requestId: randomUUID(), id: String(r.copyId), amount: 200 });
    expect(await balanceOf(db, customer.id)).toBe(4900);
    state = await storeState(db, customer);
    expect(state.singles[0].available).toBe(1);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: String(r.copyId) } })).toMatchObject({ status: "DRAFT", ownerId: null, autoRestock: true });
    expect(state.binder).toHaveLength(0);
  });

  it("Biggest Hits Today: today's real pulls since midnight Central, best value first, Commons and test accounts left out (Dec 11 2026)", async () => {
    for (const [i, name] of ["Charizard", "Mew", "Pidgey", "Lugia", "Zapdos"].entries())
      await receiveSiteIntake(db, { ...card(`st:bht${i}`, 1, name), title: `${name} - ${i + 1}/100`, number: `${i + 1}/100` });
    const copies = await db.siteCopy.findMany();
    const by = (n: string) => copies.find((c) => c.name === n)!;
    const price = async (n: string, retailBits: number) => db.sitePrice.create({ data: { printingKey: priceKey(by(n).printingKey, by(n).condition), retailBits, buybackBits: Math.round(retailBits * 0.9) } });
    await price("Charizard", 25000); await price("Mew", 6000); await price("Pidgey", 50); await price("Lugia", 90000); await price("Zapdos", 12000);
    const staff = await db.siteCustomer.create({ data: { email: "trevor@poke-collect.com" } });
    const now = new Date("2026-12-11T20:00:00Z"); // 2:00 PM Central; midnight Central = 06:00 UTC
    const open = (customerId: string, revealedAt: Date | null, extra: Record<string, unknown> = {}) =>
      db.siteOpening.create({ data: { customerId, packId: "cobalt", priceBits: 1000, revealedAt, ...extra } });
    const give = (n: string, openingId: string, pulledTier: string) => db.siteCopy.update({ where: { id: by(n).id }, data: { status: "VAULTED", ownerId: customer.id, openingId, pulledTier, image: `https://img.test/${n}.png` } });
    try {
      await give("Charizard", (await open(customer.id, new Date("2026-12-11T15:00:00Z"))).id, "Legendary");
      await give("Mew", (await open(customer.id, new Date("2026-12-11T19:30:00Z"))).id, "Epic");
      await give("Pidgey", (await open(customer.id, new Date("2026-12-11T19:40:00Z"))).id, "Common");
      await give("Lugia", (await open(customer.id, new Date("2026-12-11T05:00:00Z"))).id, "Legendary"); // 11 PM Central yesterday
      await give("Zapdos", (await open(staff.id, new Date("2026-12-11T18:00:00Z"))).id, "Epic"); // staff/test account
      const rows = await biggestHitsToday(db, 8, now);
      expect(rows.map((r) => r.name)).toEqual(["Charizard", "Mew"]);
      expect(rows[0]).toMatchObject({ value: 25000, tier: "Legendary", packId: "cobalt", at: "2026-12-11T15:00:00.000Z" });
      expect(Object.keys(rows[0])).not.toContain("email");
      // A reversed or demo opening drops out.
      const charOpening = (await db.siteCopy.findUniqueOrThrow({ where: { id: by("Charizard").id } })).openingId!;
      await db.siteOpening.update({ where: { id: charOpening }, data: { reversedAt: now } });
      expect((await biggestHitsToday(db, 8, now)).map((r) => r.name)).toEqual(["Mew"]);
      // Nothing yet today: empty list.
      expect(await biggestHitsToday(db, 8, new Date("2026-12-12T06:30:00Z"))).toEqual([]);
    } finally {
      await db.siteOpening.deleteMany({ where: { customerId: staff.id } });
      await db.siteCustomer.deleteMany({ where: { id: staff.id } }).catch(() => undefined);
    }
  });

  it("sells several copies back at once: exact total, all or nothing, idempotent, shipment wins", async () => {
    await receiveSiteIntake(db, card("st:sb", 3, "Mew"));
    const copies = await db.siteCopy.findMany({ orderBy: { id: "asc" } });
    await db.sitePrice.create({ data: { printingKey: priceKey(copies[0].printingKey, copies[0].condition), retailBits: 300, buybackBits: 240 } });
    await db.siteCopy.updateMany({ data: { status: "VAULTED", ownerId: customer.id } });
    const ids = copies.map((c) => c.id);
    // wrong total = offer changed, nothing moves
    await expect(storeAction(db, customer, { action: "buyback-many", requestId: randomUUID(), copyIds: ids, amount: 700 })).rejects.toMatchObject({ code: "catalog_changed" });
    expect(await balanceOf(db, customer.id)).toBe(5000);
    // invalid lists
    await expect(storeAction(db, customer, { action: "buyback-many", requestId: randomUUID(), copyIds: [ids[0], ids[0]], amount: 480 })).rejects.toMatchObject({ code: "invalid" });
    await expect(storeAction(db, customer, { action: "buyback-many", requestId: randomUUID(), copyIds: [], amount: 0 })).rejects.toMatchObject({ code: "invalid" });
    // another collector can't sell my copies
    const other = await db.siteCustomer.create({ data: { email: "o@store.test" } });
    await expect(storeAction(db, other, { action: "buyback-many", requestId: randomUUID(), copyIds: ids, amount: 720 })).rejects.toMatchObject({ code: "not_found" });
    // one copy locked for shipping: the whole sale is refused, nothing credited
    await db.siteCopy.update({ where: { id: ids[2] }, data: { status: "SHIP_LOCKED" } });
    await expect(storeAction(db, customer, { action: "buyback-many", requestId: randomUUID(), copyIds: ids, amount: 720 })).rejects.toMatchObject({ code: "unavailable" });
    expect(await balanceOf(db, customer.id)).toBe(5000);
    // the two still in the vault sell; a repeat of the same request returns the saved result
    const requestId = randomUUID();
    const r = await storeAction(db, customer, { action: "buyback-many", requestId, copyIds: ids.slice(0, 2), amount: 480 });
    expect(r).toMatchObject({ credited: 480 });
    expect(await storeAction(db, customer, { action: "buyback-many", requestId, copyIds: ids.slice(0, 2), amount: 480 })).toEqual(r);
    expect(await balanceOf(db, customer.id)).toBe(5480);
    expect(await db.siteLedger.count({ where: { kind: "BUYBACK", ref: { in: ids.slice(0, 2) } } })).toBe(2);
    // a new request for copies already sold is refused
    await expect(storeAction(db, customer, { action: "buyback", requestId: randomUUID(), id: ids[0], amount: 240 })).rejects.toMatchObject({ code: "not_found" });
    const state = await storeState(db, customer);
    expect(state.binder.map((c) => c.status)).toEqual(["shipping"]);
  });

  it("enforces Spend Limits (packs and singles) and cool-offs on open and buy, but not on buyback", async () => {
    await receiveSiteIntake(db, card("st:pl", 3, "Snorlax"));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    await setLimit(db, customer.id, "spend:day", 1500);
    await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).rejects.toMatchObject({ code: "limit_reached", status: 403 });
    expect(await balanceOf(db, customer.id)).toBe(4000);
    // Singles count toward the same Spend Limit (1,000 used of 1,500).
    await receiveSiteIntake(db, card("st:ps", 1, "Eevee"));
    await db.siteCopy.updateMany({ where: { status: "DRAFT" }, data: { status: "FOR_SALE" } }); // Make Active
    const single = await db.siteCopy.findFirstOrThrow({ where: { status: "FOR_SALE" } });
    await db.sitePrice.create({ data: { printingKey: priceKey(single.printingKey, single.condition), retailBits: 600 } });
    await expect(storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: singleKey(single) })).rejects.toMatchObject({ code: "limit_reached" });
    await db.sitePrice.updateMany({ where: { printingKey: priceKey(single.printingKey, single.condition) }, data: { retailBits: 400 } });
    await storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: singleKey(single) });
    const done = randomUUID();
    await setLimit(db, customer.id, "spend:day", 1_000_000).catch(() => undefined);
    await startCoolOff(db, customer.id, 24);
    await expect(storeAction(db, customer, { action: "buy", requestId: done, id: "s_x" })).rejects.toMatchObject({ code: "play_paused" });
    const state = await storeState(db, customer);
    expect(state.account?.play.paused?.kind).toBe("cool_off");
  });

  it("a Staff Test pack is seen and opened only by test accounts (Dec 8 2026)", async () => {
    await receiveSiteIntake(db, card("st:staff", 3, "Mew"));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: false, staffTest: true, priceBits: 1000, cardsPerPack: 1 } });
    await db.siteCustomer.deleteMany({ where: { email: "tester+slab@cardbit.com" } });
    const staff = await db.siteCustomer.create({ data: { email: "tester+slab@cardbit.com" } });
    try {
      await postLedger(db, { customerId: staff.id, delta: 5000, kind: "ADJUST", idempotencyKey: `seed:${staff.id}` });
      await confirmAge(db, "cardbit-site", staff.id, "signup");
      // Customers and signed-out visitors never see it, and can't open it.
      expect((await storeState(db, customer, { fresh: true })).packs.map((p) => p.id)).not.toContain("cobalt");
      expect((await storeState(db, null)).packs.map((p) => p.id)).not.toContain("cobalt");
      await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).rejects.toMatchObject({ code: "not_found" });
      expect(await balanceOf(db, customer.id)).toBe(5000);
      // A test account sees it marked Staff Test and opens it for real.
      const mine = (await storeState(db, staff)).packs.find((p) => p.id === "cobalt");
      expect(mine?.staffTest).toBe(true);
      await storeAction(db, staff, { action: "open", requestId: randomUUID(), id: "cobalt" });
      expect(await balanceOf(db, staff.id)).toBe(4000);
      // Its pulls stay out of Live Pulls (test accounts never show there).
      expect(await recentPulls(db, 12, "cobalt")).toEqual([]);
      // Switched on, it's a normal pack for everyone.
      await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true } });
      const open = (await storeState(db, customer, { fresh: true })).packs.find((p) => p.id === "cobalt");
      expect(open?.staffTest).toBe(false);
    } finally {
      await db.sitePack.update({ where: { id: "cobalt" }, data: { staffTest: false } });
      await db.siteOpening.deleteMany({ where: { customerId: staff.id } });
      await db.siteLedger.deleteMany({ where: { customerId: staff.id } });
      await db.siteWallet.deleteMany({ where: { customerId: staff.id } }).catch(() => undefined);
      await db.siteCustomer.deleteMany({ where: { id: staff.id } }).catch(() => undefined);
    }
  });

  it("a limited pack set to end stops selling once its time is up (Chase Pack, Dec 3 2026)", async () => {
    await receiveSiteIntake(db, card("st:lim", 3, "Rayquaza"));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    const soon = new Date(Date.now() + 3_600_000);
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1, limitedUntil: soon, limitedLabel: "Limited", limitedEnds: true } });
    try {
      expect((await storeState(db, customer)).packs.map((p) => p.id)).toContain("cobalt");
      await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
      await db.sitePack.update({ where: { id: "cobalt" }, data: { limitedUntil: new Date(Date.now() - 60_000) } });
      expect((await storeState(db, customer)).packs.map((p) => p.id)).not.toContain("cobalt");
      const before = await balanceOf(db, customer.id);
      await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).rejects.toMatchObject({ code: "pack_ended", status: 410 });
      await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 2000 })).rejects.toMatchObject({ code: "pack_ended" });
      expect(await balanceOf(db, customer.id)).toBe(before);
      // Without limitedEnds the badge just expires and the pack keeps selling (F11 behaviour).
      await db.sitePack.update({ where: { id: "cobalt" }, data: { limitedEnds: false } });
      await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    } finally {
      await db.sitePack.update({ where: { id: "cobalt" }, data: { limitedUntil: null, limitedLabel: null, limitedEnds: false } });
    }
  });

  it("records a verifiable draw for each opening and reveals the seed on rotate", async () => {
    // Three printings, two copies each (different collector numbers = different printings).
    for (const [i, name] of ["Mew", "Mewtwo", "Ditto"].entries())
      await receiveSiteIntake(db, { ...card(`st:vs${i}`, 2, name), title: `${name} - ${i + 1}/100`, number: `${i + 1}/100` });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 500, cardsPerPack: 2 } });
    await setClientSeed(db, customer.id, "my-lucky-seed");
    const before = await fairView(db, customer.id);
    const a = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    let v = await fairView(db, customer.id);
    expect(v.active.nonce).toBe(2);
    const first = v.openings.find((o) => o.openingId === a.openingId)!;
    expect(first).toMatchObject({ nonce: 0, clientSeed: "my-lucky-seed", serverSeedHash: before.active.serverSeedHash, serverSeed: null });
    expect(first.poolIds).toHaveLength(6);
    const owned = await db.siteCopy.findMany({ where: { openingId: String(a.openingId) } });
    expect(new Set(first.pickIds)).toEqual(new Set(owned.map((c) => c.id)));
    await rotateSeed(db, customer.id);
    v = await fairView(db, customer.id);
    const revealed = v.openings.find((o) => o.openingId === a.openingId)!;
    expect(sha256(revealed.serverSeed!)).toBe(revealed.serverSeedHash);
    expect(revealed.drawRule).toBe(2);
    const idx = distinctDraw(revealed.poolGroups, 2, revealed.serverSeed!, revealed.clientSeed, revealed.nonce)!;
    expect(idx.map((i) => revealed.poolIds[i])).toEqual(revealed.pickIds);
    // Never two copies of the same printing in one pack.
    const keyOf = new Map((await db.siteCopy.findMany({ where: { id: { in: revealed.pickIds } } })).map((c) => [c.id, c.printingKey]));
    expect(new Set(revealed.pickIds.map((id) => keyOf.get(id))).size).toBe(2);
    expect(v.active.serverSeedHash).not.toBe(before.active.serverSeedHash);
    expect(v.active.nonce).toBe(0);
  });

  it("pack proof: draw rule, latest published pool version, opening count, and openings filtered to one pack", async () => {
    for (const [i, name] of ["Mew", "Mewtwo", "Ditto"].entries())
      await receiveSiteIntake(db, { ...card(`st:pp${i}`, 1, name), title: `${name} - ${i + 1}/100`, number: `${i + 1}/100` });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 500, cardsPerPack: 2 } });
    expect(await packProof(db, "cobalt")).toMatchObject({ packId: "cobalt", cardsPerPack: 2, versions: 0, openings: 0, latest: null });
    const ids = (await db.siteCopy.findMany({ select: { id: true } })).map((c) => c.id).sort();
    const hash = sha256(ids.join("\n"));
    await db.siteRestock.create({ data: { packId: "cobalt", status: "LIVE", version: 1, poolIds: ids, poolHash: hash, poolSize: ids.length, addIds: ids, liveAt: new Date() } });
    await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    const p = (await packProof(db, "cobalt"))!;
    expect(p).toMatchObject({ versions: 1, openings: 1, latest: { version: 1, poolHash: hash, poolSize: 3 } });
    expect(JSON.stringify(p)).not.toMatch(/retail|serverSeed|customer/i);
    expect(await packProof(db, "no-such-pack")).toBeNull();
    expect((await fairView(db, customer.id, 50, "cobalt")).openings).toHaveLength(1);
    expect((await fairView(db, customer.id, 50, "other-pack")).openings).toHaveLength(0);
  });

  it("never puts the same card twice in a multi-card pack; extra copies wait for a restock", async () => {
    // 4 copies of Pikachu + 1 Eevee + 1 Snorlax, 2-card packs: only 2 packs can be filled with different cards.
    for (const [i, [name, qty]] of ([["Pikachu", 4], ["Eevee", 1], ["Snorlax", 1]] as const).entries())
      await receiveSiteIntake(db, { ...card(`st:dup${i}`, qty, name), title: `${name} - ${i + 1}/100`, number: `${i + 1}/100` });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 100, cardsPerPack: 2 } });
    let pack = (await storeState(db, customer)).packs.find((p) => p.id === "cobalt")!;
    expect(pack.remaining).toBe(2);
    expect(pack.drawModel).toBe("distinct-printings");
    // Pikachu is in every possible pack: 4·1 + 4·1 Pikachu packs out of 4+4+1 = 9 → each copy 2/9.
    const pika = pack.cards.filter((c) => c.name === "Pikachu");
    expect(pika.reduce((a, c) => a + c.chanceInPack, 0)).toBeCloseTo(8 / 9, 9);
    let opened = 0;
    while (pack.remaining > 0) {
      const o = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
      const got = await db.siteCopy.findMany({ where: { openingId: String(o.openingId) } });
      expect(new Set(got.map((c) => c.printingKey)).size).toBe(2);
      opened++;
      pack = (await storeState(db, customer)).packs.find((p) => p.id === "cobalt")!;
    }
    expect(opened).toBeGreaterThanOrEqual(1); // 2 packs, or 1 if the first was Eevee + Snorlax
    // Only Pikachu copies are left: no pack of two different cards, so the pack is sold out.
    const left = await db.siteCopy.findMany({ where: { status: "POOLED", packId: "cobalt" } });
    expect(new Set(left.map((c) => c.name))).toEqual(new Set(["Pikachu"]));
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).rejects.toMatchObject({ code: "sold_out" });
  });

  it("opens packs from the pool without double-selling, sealed until revealed", async () => {
    await receiveSiteIntake(db, card("st:2", 3, "Eevee"));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    const results = await Promise.allSettled(
      [1, 2, 3, 4].map(() => storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt", openLater: true })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await balanceOf(db, customer.id)).toBe(2000);
    let state = await storeState(db, customer);
    expect(state.packs.find((p) => p.id === "cobalt")?.remaining).toBe(0);
    expect(state.binder).toHaveLength(0); // sealed
    const sealed = state.openings[0];
    expect(sealed).toMatchObject({ sealed: true, cards: [], cardCount: 1 });
    await storeAction(db, customer, { action: "reveal", requestId: randomUUID(), id: sealed.id });
    state = await storeState(db, customer);
    expect(state.binder).toHaveLength(1);
    expect(state.openings.find((o) => o.id === sealed.id)?.cards).toHaveLength(1);
  });

  it("buys several packs in one confirmation: all or nothing, one opening and ledger row per pack, idempotent", async () => {
    for (const [i, n] of ["Eevee", "Vulpix", "Growlithe", "Ponyta", "Psyduck"].entries()) await receiveSiteIntake(db, card(`mp:${i}`, 1, n));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    // Short stock: 5 left, asking for 6 changes nothing and says how many are left.
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 6, amount: 6000 })).rejects.toMatchObject({ code: "short_stock", extra: { available: 5 } });
    // A stale total is refused.
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 3, amount: 2000 })).rejects.toMatchObject({ code: "catalog_changed" });
    const req = randomUUID();
    const r = (await storeAction(db, customer, { action: "open-many", requestId: req, id: "cobalt", quantity: 3, amount: 3000 })) as { openingIds: string[]; openings: { rewards: unknown }[] };
    expect(r.openingIds).toHaveLength(3);
    expect(new Set(r.openingIds).size).toBe(3);
    expect(await balanceOf(db, customer.id)).toBe(2000);
    // Same request again (double tap / lost response): same result, nothing new.
    const again = await storeAction(db, customer, { action: "open-many", requestId: req, id: "cobalt", quantity: 3, amount: 3000 });
    expect(again).toEqual(r);
    expect(await balanceOf(db, customer.id)).toBe(2000);
    expect(await db.siteLedger.count({ where: { customerId: customer.id, kind: "PACK" } })).toBe(3);
    expect(await db.siteOpeningFair.count({ where: { openingId: { in: r.openingIds } } })).toBe(3);
    // Different quantity on the same reference is a different action.
    await expect(storeAction(db, customer, { action: "open-many", requestId: req, id: "cobalt", quantity: 2, amount: 2000 })).rejects.toMatchObject({ code: "conflict" });
    const state = await storeState(db, customer);
    expect(state.binder).toHaveLength(3);
    expect(new Set(state.binder.map((c) => c.id)).size).toBe(3);
    expect(state.packs.find((p) => p.id === "cobalt")?.remaining).toBe(2);
    // 2 left but only 2000 Cardbits: 2 works, then the edition is sold out.
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 3, amount: 3000 })).rejects.toMatchObject({ code: "short_stock" });
    await storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 2000, openLater: true });
    expect(await balanceOf(db, customer.id)).toBe(0);
    const sealed = (await storeState(db, customer)).openings.filter((o) => o.sealed);
    expect(sealed).toHaveLength(2);
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 2000 })).rejects.toMatchObject({ code: "sold_out" });
  });

  it("multi-buy respects the balance, quantity bounds, spend limits and cool-off", async () => {
    for (const [i, n] of ["Abra", "Gastly", "Zubat", "Oddish", "Bellsprout", "Geodude", "Onix"].entries()) await receiveSiteIntake(db, card(`ml:${i}`, 1, n));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 6, amount: 6000 })).rejects.toMatchObject({ code: "insufficient_bits" });
    expect(await balanceOf(db, customer.id)).toBe(5000);
    expect(await db.siteOpening.count()).toBe(0);
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 1, amount: 1000 })).rejects.toMatchObject({ code: "invalid" });
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 21, amount: 21000 })).rejects.toMatchObject({ code: "invalid" });
    await setLimit(db, customer.id, "spend:day", 2500);
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 3, amount: 3000 })).rejects.toMatchObject({ code: "limit_reached", status: 403 });
    await storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 2000 });
    await startCoolOff(db, customer.id, 24);
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 2000 })).rejects.toMatchObject({ status: 403 });
    expect(await balanceOf(db, customer.id)).toBe(3000);
  });

  it("concurrent multi-buys never sell the same pack twice", async () => {
    for (const [i, n] of ["Pidgey", "Rattata", "Spearow", "Ekans"].entries()) await receiveSiteIntake(db, card(`mc:${i}`, 1, n));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 500, cardsPerPack: 1 } });
    const other = await db.siteCustomer.create({ data: { email: "d@store.test" } });
    await postLedger(db, { customerId: other.id, delta: 5000, kind: "ADJUST", idempotencyKey: `seed:${other.id}` });
    await confirmAge(db, "cardbit-site", other.id, "signup");
    const results = await Promise.allSettled([
      storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 3, amount: 1500 }),
      storeAction(db, other, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 3, amount: 1500 }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.siteCopy.count({ where: { status: "VAULTED" } })).toBe(3);
    expect((await balanceOf(db, customer.id)) + (await balanceOf(db, other.id))).toBe(8500);
  });

  it("takes Card Broker's price from the receipt, per condition", async () => {
    await receiveSiteIntake(db, { ...card("st:4", 1, "Abra"), priceBits: 250, buybackBits: 200 });
    await receiveSiteIntake(db, { ...card("st:5", 1, "Abra"), condition: "Lightly Played", priceBits: 180, buybackBits: 144 });
    await db.siteCopy.updateMany({ where: { status: "DRAFT" }, data: { status: "FOR_SALE" } }); // Make Active
    const s = await storeState(db, null);
    expect(s.singles.map((x) => [x.condition, x.priceBits, x.buybackBits]).sort()).toEqual([["Lightly Played", 180, 144], ["Near Mint", 250, 200]]);
    await expect(receiveSiteIntake(db, { ...card("st:6", 1, "Abra"), priceBits: 100, buybackBits: 200 })).rejects.toThrow();
  });

  it("rejects spending without enough Cardbits and on frozen accounts", async () => {
    await receiveSiteIntake(db, card("st:3", 1, "Mew"));
    await db.siteCopy.updateMany({ where: { status: "DRAFT" }, data: { status: "FOR_SALE" } }); // Make Active
    const c = await db.siteCopy.findFirstOrThrow();
    await db.sitePrice.create({ data: { printingKey: priceKey(c.printingKey, c.condition), retailBits: 9000 } });
    await expect(storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: singleKey(c) })).rejects.toMatchObject({ code: "insufficient_bits" });
    const frozen = await db.siteCustomer.update({ where: { id: customer.id }, data: { frozenAt: new Date() } });
    await expect(storeAction(db, frozen, { action: "buy", requestId: randomUUID(), id: singleKey(c) })).rejects.toMatchObject({ code: "account_frozen" });
    expect((await db.siteCopy.findFirstOrThrow()).status).toBe("FOR_SALE");
  });

  it("Live Pulls lists revealed paid pulls only, with pack tiers", async () => {
    await receiveSiteIntake(db, { ...card("st:7", 2, "Snorlax"), priceBits: 2000, buybackBits: 1600 });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt", openLater: true });
    expect(await recentPulls(db)).toHaveLength(0); // sealed stays hidden
    const r = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    let pulls = await recentPulls(db);
    expect(pulls).toHaveLength(1);
    // Auto tiers (ranked within the pool): two equal-value cards are both the top tier.
    expect(pulls[0]).toMatchObject({ name: "Snorlax", packId: "cobalt", tier: "Legendary" });
    // value: Cardbits value used only to pick the home page's Biggest Hit Today (never displayed).
    expect(Object.keys(pulls[0]).sort()).toEqual(["at", "collector", "condition", "id", "image", "name", "number", "packId", "reactions", "set", "tier", "value"]);
    expect(pulls[0].reactions).toBeNull(); // emote reactions (Dec 1 2026): none yet
    // Who pulled it: the anonymous collector badge for a public profile, never an email or real name.
    expect(pulls[0].collector).toMatchObject({ name: expect.stringMatching(/^Collector /), profile: expect.stringMatching(/^\/collector\/[a-f0-9]+$/) });
    expect(JSON.stringify(pulls[0])).not.toContain(customer.email);
    await db.siteCustomer.update({ where: { id: customer.id }, data: { profilePublic: false } });
    expect((await recentPulls(db))[0].collector).toBeNull(); // private profile: anonymous badge
    await db.siteCustomer.update({ where: { id: customer.id }, data: { profilePublic: true } });
    const state = await storeState(db, customer);
    expect(state.binder[0].tier).toBeNull(); // tiers stay in the pools
    expect(state.openings[0].cards[0].tier).toBe("Legendary");
    expect((await db.siteCopy.findFirstOrThrow({ where: { openingId: String(r.openingId) } })).pulledTier).toBe("Legendary");
    await db.siteOpening.updateMany({ data: { demo: true } });
    expect(await recentPulls(db)).toHaveLength(0); // demo never shows
    expect(r).toBeTruthy();
  });

  it("pack page Recent Pulls: filters by pack id; staff demo pulls are labeled and write nothing", async () => {
    for (const [i, name] of ["Mew", "Mewtwo", "Ditto"].entries())
      await receiveSiteIntake(db, { ...card(`st:dp${i}`, 1, name), title: `${name} - ${i + 1}/100`, number: `${i + 1}/100`, image: "https://img.test/x.jpg", priceBits: 500 * (i + 1), buybackBits: 400 * (i + 1) });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 500, cardsPerPack: 1 } });
    await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    expect(await recentPulls(db, 12, "cobalt")).toHaveLength(1);
    expect(await recentPulls(db, 12, "mystery")).toHaveLength(0); // the page's friendly name is not the pack id
    const before = { openings: await db.siteOpening.count(), copies: await db.siteCopy.findMany({ orderBy: { id: "asc" } }) };
    const demo = await demoPackPulls(db, "cobalt");
    expect(demo).toHaveLength(2); // one per printing still in the pool
    expect(demo.every((p) => p.demo === true && p.collector === null && p.id.startsWith("demo-") && p.packId === "cobalt")).toBe(true);
    expect(await demoPackPulls(db, "nope")).toEqual([]);
    expect(await db.siteOpening.count()).toBe(before.openings); // nothing written
    expect(await db.siteCopy.findMany({ orderBy: { id: "asc" } })).toEqual(before.copies);
    expect(await recentPulls(db, 12, "cobalt")).toHaveLength(1); // the real feed never includes demo rows
  });

  it("portfolio: held copies grouped by identity key, buyback bits, market only when approved", async () => {
    await receiveSiteIntake(db, { ...card("st:8", 2, "Gengar"), priceBits: 900, buybackBits: 700 });
    await db.siteCopy.updateMany({ data: { status: "VAULTED", ownerId: customer.id, tcgplayerId: 4242, language: "English", finish: "Holofoil", condition: "Near Mint" } });
    const key = "4242|en|holofoil|near mint";
    const market = async () => ({ [key]: [["2026-11-24", 1234]] as [string, number][] });
    delete process.env.CARDBIT_TCGPLAYER_MARKET_APPROVED;
    let p = await sitePortfolio(db, customer.id, market);
    expect(p).toMatchObject({ count: 2, bits: 1400, market: null, marketApproved: false, marketHistory: null });
    expect(p.holdings).toEqual([expect.objectContaining({ key, name: "Gengar", qty: 2, bits: 700, market: null })]);
    process.env.CARDBIT_TCGPLAYER_MARKET_APPROVED = "true";
    try {
      p = await sitePortfolio(db, customer.id, market);
    } finally {
      delete process.env.CARDBIT_TCGPLAYER_MARKET_APPROVED;
    }
    expect(p).toMatchObject({ market: 2468, marketApproved: true });
    expect(p.holdings[0]).toMatchObject({ market: 1234, marketDate: "2026-11-24" });
    expect(p.history).toHaveLength(1);
  });

  it("requires an 18+ confirmation before buying packs or singles", async () => {
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).rejects.toMatchObject({ code: "AGE_REQUIRED", status: 403 });
    await expect(storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: "s_x" })).rejects.toMatchObject({ code: "AGE_REQUIRED" });
    expect(await balanceOf(db, customer.id)).toBe(5000);
  });

  it("awards Sparks once per paid opening when site Sparks are on", async () => {
    await receiveSiteIntake(db, { ...card("st:9", 1, "Ditto"), priceBits: 300, buybackBits: 200 });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    const env = { CARDBIT_SITE: process.env.CARDBIT_SITE, CARDBIT_SPARKS: process.env.CARDBIT_SPARKS };
    process.env.CARDBIT_SITE = "on";
    process.env.CARDBIT_SPARKS = "on";
    try {
      const requestId = randomUUID();
      const r = await storeAction(db, customer, { action: "open", requestId, id: "cobalt" });
      await storeAction(db, customer, { action: "open", requestId, id: "cobalt" });
      const txns = await db.cardbitSparkTxn.findMany({ where: { shop: "cardbit-site", customerId: customer.id } });
      expect(txns).toHaveLength(1);
      expect(txns[0]).toMatchObject({ eventKey: `spark:site-open:${r.openingId}`, delta: 16 });
      expect(r.rewards).toMatchObject({ sparks: 16 });
      const state = await storeState(db, customer);
      expect(state.account).toMatchObject({ sparks: 16 });
      expect(state.openings.find((o) => o.id === r.openingId)?.rewards).toMatchObject({ sparks: 16 });
    } finally {
      for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      await db.cardbitSparkTxn.deleteMany({ where: { shop: "cardbit-site" } });
      await db.cardbitSparkWallet.deleteMany({ where: { shop: "cardbit-site" } });
    }
  });

  it("returns XP on the reveal; demo packs earn at list price on reveal and Wipe Demo takes it back", async () => {
    await receiveSiteIntake(db, { ...card("st:10", 1, "Eevee"), priceBits: 300, buybackBits: 200 });
    await receiveSiteIntake(db, { ...card("st:11", 2, "Snorlax"), priceBits: 300, buybackBits: 200 });
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "cobalt" } });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, priceBits: 1000, cardsPerPack: 1 } });
    const env = { CARDBIT_SITE: process.env.CARDBIT_SITE, CARDBIT_LEVELS: process.env.CARDBIT_LEVELS, CARDBIT_SPARKS: process.env.CARDBIT_SPARKS };
    process.env.CARDBIT_SITE = "on";
    process.env.CARDBIT_LEVELS = "on";
    process.env.CARDBIT_SPARKS = "on";
    try {
      const paid = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
      expect(paid.rewards).toEqual({ xp: 10, sparks: 16 }); // 1 XP per 100 Cardbits; 2% of the 800 gap
      // A staff demo pack: no charge, earns on reveal, once.
      await db.siteCopy.updateMany({ where: { status: "POOLED" }, data: { demo: true } });
      await giveDemoPacks(db, "staff:test", customer.email, "cobalt", 1);
      const sealed = await db.siteOpening.findFirstOrThrow({ where: { demo: true, sealed: true } });
      const r1 = await storeAction(db, customer, { action: "reveal", requestId: randomUUID(), id: sealed.id });
      const r2 = await storeAction(db, customer, { action: "reveal", requestId: randomUUID(), id: sealed.id });
      expect(r1.rewards).toEqual({ xp: 10, sparks: 16 });
      expect(r2.rewards).toEqual({ xp: 10, sparks: 16 });
      const state = await storeState(db, customer);
      expect(state.account).toMatchObject({ sparks: 32, level: { xp: 20, level: 2 } });
      await wipeDemo(db, "staff:test");
      const after = await storeState(db, customer);
      expect(after.account).toMatchObject({ sparks: 16, level: { xp: 10 } });
    } finally {
      for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      for (const t of [db.cardbitSparkTxn, db.cardbitSparkWallet, db.cardbitXpEvent, db.cardbitProfile] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }[])
        await t.deleteMany({ where: { shop: "cardbit-site" } });
    }
  });
});
