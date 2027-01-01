// Spark Shop refresh (Trevor, Dec 31 2026): every 3 days its cards trade places with cards in packs.
import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sparkShopPage } from "../pages.server";
import { exactEvPct, routeFloors } from "../core/restock.server";
import { floorTier } from "../store/tiers";
import { maybeRefreshSparkShop, refreshSparkShop, SPARK_REFRESH_NOTE, sparkRefreshConfig } from "./spark-refresh.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const JAN1 = new Date("2027-01-01T09:04:00Z"); // 3:04 AM CT

describe("spark refresh config and page", () => {
  it("reads the setting", () => {
    expect(sparkRefreshConfig({ SITE_SPARK_REFRESH: "3@3" })).toEqual({ days: 3, hour: 3, dry: false });
    expect(sparkRefreshConfig({ SITE_SPARK_REFRESH: "dry:3@3" })).toEqual({ days: 3, hour: 3, dry: true });
    for (const v of [undefined, "off", "0@3", "3@24", "3"]) expect(sparkRefreshConfig({ SITE_SPARK_REFRESH: v })).toBeNull();
  });
  it("tells collectors only while the schedule is on", () => {
    const v = { open: true, signedIn: false, balance: null, cards: [] };
    expect(sparkShopPage({ ...v, refreshDays: 3 })).toContain("every 3 days");
    expect(sparkShopPage(v)).not.toContain("swapped for new ones");
  });
});

describe.skipIf(!url)("Spark Shop refresh", () => {
  const env = { ...process.env };
  const PACKS = ["sr-a", "sr-b"];
  const RULES = [{ name: "Common", min: 0 }, { name: "Uncommon", min: 700 }, { name: "Rare", min: 1200 }, { name: "Epic", min: 3000 }, { name: "Legendary", min: 8000 }];
  const MIX = [{ name: "Common", pct: 50, min: 0 }, { name: "Uncommon", pct: 25, min: 700 }, { name: "Rare", pct: 15, min: 1200 }, { name: "Epic", pct: 8, min: 3000 }, { name: "Legendary", pct: 2, min: 8000 }];
  let n = 0;
  const copy = (packId: string, retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => {
    const k = `sr-${++n}`;
    return db.siteCopy.create({ data: { receiptKey: k, printingKey: k, title: `Card ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Card ${k}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status: "POOLED", packId, retailBits: retail, image: "https://example.test/c.jpg", ...extra } });
  };
  const pool = (packId: string) => db.siteCopy.findMany({ where: { packId, status: "POOLED" }, orderBy: { id: "asc" } });
  const facts = async (id: string) => {
    const pack = await db.sitePack.findUniqueOrThrow({ where: { id } });
    const cards = await pool(id);
    return { n: cards.length, tiers: cards.map((c) => floorTier(c.retailBits!, routeFloors(pack)!)).sort().join(""), ev: exactEvPct(pack, cards, cards.map((c) => c.retailBits!))! };
  };
  const wipe = async () => {
    await db.siteCopyEvent.deleteMany(); await db.siteRestock.deleteMany(); await db.siteCopy.deleteMany();
    await db.appValue.deleteMany({ where: { key: { startsWith: "site:" } } });
    await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
  };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    await wipe();
    await db.sitePack.updateMany({ data: { active: false, autoDrafts: false } });
    await db.sitePack.update({ where: { id: "sparks-shop" }, data: { fillTargets: [{ minBits: 50, maxBits: 1000, count: 10 }, { minBits: 1001, maxBits: 5000, count: 5 }] } });
    for (const id of PACKS) {
      await db.sitePack.create({ data: { id, title: id, priceBits: 1000, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: 97, evBandPct: 2, tierMix: MIX as never, topTierMin: 8000, tierRules: RULES as never } });
      for (let i = 0; i < 120; i++) await copy(id, 500 + i);
      for (let i = 0; i < 40; i++) await copy(id, 1500 + i * 10);
      for (let i = 0; i < 6; i++) await copy(id, 5000 + i * 100);
    }
    for (let i = 0; i < 10; i++) await copy("sparks-shop", 505 + i * 10);
    for (let i = 0; i < 5; i++) await copy("sparks-shop", 1505 + i * 60);
    process.env.SITE_SPARK_REFRESH = "3@3";
    delete process.env.SITE_BLEND_PACKS; delete process.env.SITE_BOX_HUNT; delete process.env.SITE_LIST_PACKS;
  });
  afterAll(async () => { await wipe(); process.env = env; await db.$disconnect(); });

  it("swaps every card one for one: sizes, tiers, price ranges and EV hold, one published version per pool", async () => {
    const was = { shop: await pool("sparks-shop"), a: await facts("sr-a"), b: await facts("sr-b") };
    const out = await maybeRefreshSparkShop(db, JAN1);
    expect(out).toMatchObject({ swapped: 15, kept: 0, refused: [] });
    const shop = await pool("sparks-shop");
    expect(shop).toHaveLength(15);
    expect(shop.filter((c) => was.shop.some((o) => o.id === c.id))).toEqual([]);
    expect(shop.filter((c) => c.retailBits! <= 1000)).toHaveLength(10);
    expect(new Set(shop.map((c) => c.printingKey)).size).toBe(15);
    expect(await db.siteCopy.count({ where: { id: { in: was.shop.map((c) => c.id) }, status: "POOLED", packId: { in: PACKS } } })).toBe(15);
    for (const [id, old] of [["sr-a", was.a], ["sr-b", was.b]] as const) {
      const now = await facts(id);
      expect([now.n, now.tiers]).toEqual([old.n, old.tiers]);
      expect(Math.abs(now.ev - old.ev)).toBeLessThanOrEqual(0.51);
    }
    for (const id of ["sparks-shop", ...PACKS]) {
      const v = await db.siteRestock.findFirstOrThrow({ where: { packId: id }, orderBy: { version: "desc" } });
      expect(v).toMatchObject({ note: SPARK_REFRESH_NOTE, auto: true, version: 2, poolIds: (await pool(id)).map((c) => c.id).sort() });
    }
  });

  it("runs every third day in its hours only, and doesn't bring last time's cards back", async () => {
    const first = (await pool("sparks-shop")).map((c) => c.id);
    expect(await maybeRefreshSparkShop(db, new Date("2026-12-31T09:04:00Z"))).toBeNull();
    expect(await maybeRefreshSparkShop(db, new Date("2027-01-01T08:50:00Z"))).toBeNull();
    expect(await maybeRefreshSparkShop(db, JAN1)).toMatchObject({ swapped: 15 });
    const second = (await pool("sparks-shop")).map((c) => c.id);
    for (const t of ["2027-01-01T09:14:00Z", "2027-01-02T09:04:00Z", "2027-01-03T09:04:00Z"]) expect(await maybeRefreshSparkShop(db, new Date(t))).toBeNull();
    expect(await maybeRefreshSparkShop(db, new Date("2027-01-04T09:04:00Z"))).toMatchObject({ swapped: 15 });
    const third = (await pool("sparks-shop")).map((c) => c.id);
    expect(third.filter((id) => first.includes(id) || second.includes(id))).toEqual([]);
  });

  it("leaves top cards, locked cards and packs being restocked alone, and a dry run changes nothing", async () => {
    const top = (await pool("sr-a")).sort((x, y) => y.retailBits! - x.retailBits!).slice(0, 3);
    await copy("sparks-shop", 5450);
    await db.sitePack.update({ where: { id: "sparks-shop" }, data: { fillTargets: [{ minBits: 50, maxBits: 6000, count: 20 }] } });
    const r = await db.siteRestock.create({ data: { packId: "sr-b" } });
    await copy("sr-b", 600, { status: "DRAFT", packId: null, restockId: r.id });
    const locked = (await pool("sr-a"))[5];
    await db.siteCopy.update({ where: { id: locked.id }, data: { restockId: "grail-escape:test" } });
    const b = (await pool("sr-b")).map((c) => c.id);
    const before = (await pool("sparks-shop")).map((c) => c.id);
    await refreshSparkShop(db, JAN1, true);
    expect((await pool("sparks-shop")).map((c) => c.id)).toEqual(before);
    await maybeRefreshSparkShop(db, JAN1);
    expect((await pool("sr-b")).map((c) => c.id)).toEqual(b);
    const inA = new Set((await pool("sr-a")).map((c) => c.id));
    expect([...top, locked].every((c) => inA.has(c.id))).toBe(true);
  });

  it("trades with a shared-pool pack, which has no Target EV (Pixel, Jan 1 2027), but not with other packs without one", async () => {
    process.env.SITE_BLEND_PACKS = "sr-b=sr-a|jp60";
    await db.sitePack.updateMany({ where: { id: { in: PACKS } }, data: { targetEvPct: null } });
    const a = (await pool("sr-a")).map((c) => c.id);
    const was = await facts("sr-b");
    expect(await maybeRefreshSparkShop(db, JAN1)).toMatchObject({ swapped: 15, kept: 0, refused: [], packs: [{ packId: "sr-b", swapped: 15 }] });
    expect((await pool("sr-a")).map((c) => c.id)).toEqual(a);
    const now = await facts("sr-b");
    expect([now.n, now.tiers]).toEqual([was.n, was.tiers]);
    expect(Math.abs(now.ev - was.ev)).toBeLessThanOrEqual(0.51);
  });

  it("undoes everything when a card is redeemed mid-refresh, then plans again without it", async () => {
    const [mine] = await pool("sparks-shop");
    const real = db.$transaction.bind(db);
    let hit = false;
    const racing = new Proxy(db, { get: (t, k) => k === "$transaction"
      ? async (...a: unknown[]) => { if (!hit) { hit = true; await t.siteCopy.update({ where: { id: mine.id }, data: { status: "VAULTED", ownerId: "c1", packId: null } }); } return (real as (...x: unknown[]) => unknown)(...a); }
      : Reflect.get(t, k) }) as PrismaClient;
    expect(await refreshSparkShop(racing, JAN1)).toMatchObject({ swapped: 14 });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ status: "VAULTED", ownerId: "c1" });
    expect(await db.siteRestock.count({ where: { packId: "sparks-shop", note: SPARK_REFRESH_NOTE } })).toBe(1);
  });
});
