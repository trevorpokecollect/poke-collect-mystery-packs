// The Friday Five pack from the other packs' pools to a customer's Vault and back (Trevor, Dec 30 2026).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { listedCopies, readList } from "../store/list-read.server";
import { CATALOG_KEY, storeAction, storeState } from "../store/store.server";
import { FRIDAY_ID } from "./friday";
import { runFriday } from "./friday.server";
import { postLedger } from "./ledger.server";
import { forget } from "./memo.server";
import { refreshList } from "./pick-list.server";
import { retailOf } from "./restock.server";
import { priceKey } from "./stock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PREP = new Date("2027-01-01T06:40:00Z"); // 12:40 AM CT Friday
const NOON = new Date("2027-01-01T18:00:30Z");
const SATURDAY = new Date("2027-01-02T06:00:30Z");
let n = 0;
const row = (retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}): Prisma.SiteCopyUncheckedCreateInput => {
  const k = extra.printingKey ?? `fri-${++n}`, id = `fri-copy-${String(++n).padStart(6, "0")}`;
  return { id, receiptKey: id, printingKey: k, title: `Item ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Item ${k}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status: "POOLED", retailBits: retail, image: "https://example.test/c.jpg", ...extra };
};
const many = (count: number, products: number, lo: number, hi: number, key: string, extra: Partial<Prisma.SiteCopyUncheckedCreateInput>) =>
  Array.from({ length: count }, (_, i) => { const p = i % products; return row(Math.round(lo + ((hi - lo) * p) / products), { ...extra, printingKey: `${key}-${p}` }); });
const wipe = async () => {
  await db.siteRequest.deleteMany(); await db.siteOpeningFair.deleteMany(); await db.siteFairSeed.deleteMany(); await db.siteOpening.deleteMany(); await db.sitePrice.deleteMany();
  await db.siteCopyEvent.deleteMany(); await db.siteRestock.deleteMany(); await db.siteCopy.deleteMany(); await db.siteLedger.deleteMany(); await db.siteWallet.deleteMany();
  await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:" } } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { OR: [{ email: { endsWith: "@friday.test" } }, { email: { endsWith: "@cardbit.com" } }] } });
  await db.sitePack.updateMany({ data: { active: false, limitedUntil: null, limitedEnds: false } });
};
const buyer = async (email: string, bits = 1_000_000) => {
  const c = await db.siteCustomer.create({ data: { email } });
  await postLedger(db, { customerId: c.id, delta: bits, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
  await confirmAge(db, "cardbit-site", c.id, "signup");
  return c;
};
const pack = () => db.sitePack.findUniqueOrThrow({ where: { id: FRIDAY_ID } });
const open = (c: { id: string }, quantity: number) =>
  storeAction(db, c as never, { action: "open-many", requestId: randomUUID(), id: FRIDAY_ID, quantity, amount: quantity * 2500 }) as Promise<{ openingIds: string[] }>;

describe.skipIf(!url)("Friday Five", () => {
  let packs: Awaited<ReturnType<typeof db.sitePack.findMany>> = [];
  beforeAll(async () => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); packs = await db.sitePack.findMany(); }, 120_000);
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: PREP });
    vi.stubEnv("SITE_FRIDAY", "on"); vi.stubEnv("SITE_FRIDAY_FROM", "2027-01-01T12:00:00-06:00"); vi.stubEnv("SITE_MADNESS", "off");
    vi.stubEnv("SITE_LIST_PACKS", ""); vi.stubEnv("SITE_BLEND_PACKS", "");
    await wipe();
    forget(CATALOG_KEY);
    const home = { title: "Mystery Pack", cardsPerPack: 1, priceBits: 1000, targetEvPct: 97, autoDrafts: true, topTierMin: 16_000, active: true, staffTest: false };
    await db.sitePack.upsert({ where: { id: "cobalt" }, create: { id: "cobalt", ...home }, update: home });
    const jp = { packId: "cobalt", language: "Japanese" };
    await db.siteCopy.createMany({ data: [
      ...many(260, 200, 100, 324, "low", { packId: "cobalt" }), ...many(120, 90, 100, 324, "jlow", jp), ...many(200, 160, 325, 499, "cheap", { packId: "cobalt" }), ...many(80, 60, 325, 499, "jcheap", jp),
      ...many(160, 140, 500, 1249, "mid", { packId: "cobalt" }), ...many(40, 30, 500, 1249, "jmid", jp), ...many(60, 60, 1250, 4900, "hit", { packId: "cobalt" }), ...many(12, 12, 5000, 14_000, "top", { packId: "cobalt" }),
      // Never on it: Drafts, slabs, booster packs, and a pack's own Mythic.
      ...many(5, 5, 2000, 5000, "draft", { status: "DRAFT" }), ...many(10, 10, 1260, 4000, "slab", { kind: "slab", packId: "cobalt", condition: "PSA 9" }),
      ...many(20, 4, 350, 900, "sealed", { kind: "sealed", sealedType: "Booster Pack", condition: "Unopened", packId: "cobalt" }), row(16_500, { packId: "cobalt", name: "Mythic" }),
    ] });
  }, 60_000);
  afterAll(async () => {
    vi.useRealTimers(); vi.unstubAllEnvs();
    if (url) {
      await wipe();
      await db.sitePack.deleteMany({ where: { id: { notIn: packs.map((p) => p.id) } } });
      for (const { id, ...p } of packs) await db.sitePack.update({ where: { id }, data: p as Prisma.SitePackUncheckedUpdateInput });
    }
    await db.$disconnect();
  });

  it("staff see it from midnight; it opens at noon by itself, sells, takes cards back and closes at midnight", async () => {
    expect(await runFriday(db, PREP)).toEqual({ mode: "staff" });
    const run = await refreshList(db, FRIDAY_ID, { now: PREP });
    expect(run!.evPct!).toBeGreaterThan(100); expect(run!.evPct!).toBeLessThan(104);
    const list = await listedCopies(db, FRIDAY_ID);
    expect(list.length).toBeGreaterThan(300);
    expect(list.every((c) => c.kind === "card" && c.status === "POOLED" && c.packId === "cobalt" && c.retailBits! >= 100 && c.retailBits! <= 15_000)).toBe(true);

    const staff = await buyer("trevor@cardbit.com"), customer = await buyer("a@friday.test");
    expect((await storeState(db, customer)).packs.some((x) => x.id === FRIDAY_ID)).toBe(false);
    expect((await storeState(db, staff)).packs.find((x) => x.id === FRIDAY_ID)).toMatchObject({ title: "Friday Five", staffTest: true, cardsPerPack: 5, priceBits: 2500, minBoxBits: 1100, limited: { label: "Fridays Only" } });
    await expect(open(customer, 2)).rejects.toMatchObject({ code: "not_found" });
    // A staff account can try it before it opens.
    expect((await open(staff, 2)).openingIds).toHaveLength(2);

    vi.setSystemTime(NOON); forget(CATALOG_KEY);
    expect(await runFriday(db, NOON)).toEqual({ mode: "on", opened: "2027-01-01" });
    expect(await runFriday(db, NOON)).toEqual({ mode: "on" });
    const view = (await storeState(db, customer)).packs.find((x) => x.id === FRIDAY_ID)!;
    expect(view).toMatchObject({ staffTest: false, priceBits: 2500, maxJapanese: 3, limited: { label: "Fridays Only", until: "2027-01-02T06:00:00.000Z" } });
    expect(view.cards.reduce((s, c) => s + c.chanceInPack, 0)).toBeCloseTo(5, 5);

    const version = (await readList(db, FRIDAY_ID))!.version;
    const { openingIds } = await open(customer, 10);
    expect(openingIds).toHaveLength(10);
    for (const id of openingIds) {
      const got = await db.siteCopy.findMany({ where: { openingId: id } });
      expect(got).toHaveLength(5);
      expect(new Set(got.map((c) => c.printingKey)).size).toBe(5);
      expect(got.filter((c) => c.language === "Japanese").length).toBeLessThanOrEqual(3);
      expect(got.every((c) => c.ownerId === customer.id && c.status === "VAULTED" && c.packId === null && c.pulledTier)).toBe(true);
      expect(got.reduce((t, c) => t + c.retailBits!, 0)).toBeGreaterThanOrEqual(1100);
      const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: id } });
      expect(fair.drawRule).toBe(4);
      expect(fair.poolVersions).toContainEqual({ packId: `list:${FRIDAY_ID}`, version });
    }
    expect((await db.siteWallet.findUniqueOrThrow({ where: { customerId: customer.id } })).balance).toBe(1_000_000 - 25_000);
    expect(await refreshList(db, FRIDAY_ID, { now: new Date(NOON.getTime() + 60_000) })).toMatchObject({ version: version + 1, why: "pulled" });

    vi.setSystemTime(SATURDAY); forget(CATALOG_KEY);
    await expect(open(customer, 2)).rejects.toBeTruthy();
    expect(await runFriday(db, SATURDAY)).toEqual({ mode: "off", closed: true });
    expect(await runFriday(db, SATURDAY)).toEqual({ mode: "off" });
    expect((await storeState(db, customer)).packs.some((x) => x.id === FRIDAY_ID)).toBe(false);
    // Nothing moved out of its own pack but what was pulled.
    expect(await db.siteCopy.count({ where: { packId: FRIDAY_ID } })).toBe(0);
  }, 90_000);

  it("sells several at once when cards take their price from the price list, and one card is never sold twice", async () => {
    await runFriday(db, PREP); await refreshList(db, FRIDAY_ID, { now: PREP });
    vi.setSystemTime(NOON); await runFriday(db, NOON);
    const pooled = await db.siteCopy.findMany({ where: { status: "POOLED" } });
    await db.sitePrice.createMany({ skipDuplicates: true, data: pooled.map((c) => ({ printingKey: priceKey(c.printingKey, c.condition), retailBits: c.retailBits })) });
    await db.siteCopy.updateMany({ where: { status: "POOLED" }, data: { retailBits: null } });
    forget(CATALOG_KEY);
    const people = await Promise.all(["b", "c", "d"].map((x) => buyer(`${x}@friday.test`)));
    const got = (await Promise.all(people.map((c) => open(c, 5)))).flatMap((r) => r.openingIds);
    expect(got).toHaveLength(15);
    expect(await db.siteCopy.count({ where: { status: "VAULTED", openingId: { in: got } } })).toBe(75);
    for (const id of got) expect((await retailOf(db, await db.siteCopy.findMany({ where: { openingId: id } }))).reduce<number>((t, v) => t + (v ?? 0), 0)).toBeGreaterThanOrEqual(1100);
  }, 90_000);

  it("staff-only stays staff-only all day, staff switching it off wins, and it waits when there are too few cards", async () => {
    await runFriday(db, PREP); await refreshList(db, FRIDAY_ID, { now: PREP });
    vi.setSystemTime(NOON);
    vi.stubEnv("SITE_FRIDAY", "staff");
    expect(await runFriday(db, NOON)).toEqual({ mode: "staff" });
    expect((await pack()).active).toBe(false);
    vi.stubEnv("SITE_FRIDAY", "on");
    const key = `cardbit-site:list:${FRIDAY_ID}`, full = (await db.appValue.findUniqueOrThrow({ where: { key } })).value;
    await db.appValue.update({ where: { key }, data: { value: JSON.stringify({ ...JSON.parse(full), ids: JSON.parse(full).ids.slice(0, 100) }) } });
    expect(await runFriday(db, NOON)).toEqual({ mode: "on", short: 20 });
    await db.appValue.update({ where: { key }, data: { value: full } });
    expect(await runFriday(db, NOON)).toEqual({ mode: "on", opened: "2027-01-01" });
    // An older copy of the site, still on "staff" while it shuts down, closes it: the new copy opens it again.
    vi.stubEnv("SITE_FRIDAY", "staff");
    expect(await runFriday(db, NOON)).toEqual({ mode: "staff", closed: true });
    vi.stubEnv("SITE_FRIDAY", "on");
    expect(await runFriday(db, NOON)).toEqual({ mode: "on", opened: "2027-01-01" });
    await db.sitePack.update({ where: { id: FRIDAY_ID }, data: { active: false } });
    expect(await runFriday(db, NOON)).toEqual({ mode: "on" });
    expect((await pack()).active).toBe(false);
  }, 60_000);
});
