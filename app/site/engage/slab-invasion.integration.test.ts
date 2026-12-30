// Slab Invasion with the list packs (Trevor, Dec 26 2026: "Let's do a big slab invasion").
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient, type Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmAge } from "../../lib/cardbit-age.server";
import { postLedger } from "../core/ledger.server";
import { forget } from "../core/memo.server";
import { refreshList } from "../core/pick-list.server";
import { listedCopies, readList } from "../store/list-read.server";
import { LIST_RULES } from "../store/pick-list";
import { CATALOG_KEY, storeAction, storeState } from "../store/store.server";
import { clearEventCache } from "./events.server";
import { syncPermanentSlabs } from "./permanent-slabs.server";
import { capOf, previewSlabInvasion, slabShare, slabWaves, syncSlabInvasion, waitsForWave } from "./slab-invasion.server";

describe("slab waves and shares", () => {
  it("holds the bigger slabs until their time", () => {
    const waves = slabWaves({ SITE_SLAB_WAVES: "2026-12-27T22:00:00Z=5000, 2026-12-28T02:00:00Z=20000" });
    expect(waves).toHaveLength(2);
    const at = (iso: string) => [4999, 5000, 20_000].map((v) => waitsForWave(v, new Date(iso), waves));
    expect(at("2026-12-27T18:00:00Z")).toEqual([false, true, true]);
    expect(at("2026-12-27T22:00:00Z")).toEqual([false, false, true]);
    expect(at("2026-12-28T02:00:00Z")).toEqual([false, false, false]);
    for (const bad of [undefined, "", "x=1", "2026-12-27T22:00:00Z", "2026-12-27T22:00:00Z=", "2026-12-27T22:00:00Z=-5"]) expect(slabWaves({ SITE_SLAB_WAVES: bad })).toEqual([]);
  });
  it("shares slabs out evenly, at least 8 and at most 6% of a pool", () => {
    expect(slabShare(668, 132, 6)).toBe(22);
    expect(slabShare(668, 600, 6)).toBe(40);
    expect(slabShare(668, 10, 6)).toBe(8);
    expect(slabShare(100, 600, 6)).toBe(8);
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["collector", "gold", "cobalt"];
const T0 = Date.now();
const during = (min = 1) => new Date(T0 + min * 60_000);
const AFTER = new Date(T0 + 3 * 3600_000);

describe.skipIf(!url)("Slab Invasion in a list pack", () => {
  const size = LIST_RULES.collector.size;
  let seeded: Awaited<ReturnType<typeof db.sitePack.findMany>> = [];
  let n = 0;
  const copy = (status: string, retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => {
    const k = `inv-${++n}`;
    return db.siteCopy.create({ data: { receiptKey: k, printingKey: k, title: `Card ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/999`, name: `Card ${k}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, retailBits: retail, status, ...extra } as Prisma.SiteCopyUncheckedCreateInput });
  };
  const slab = (retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => copy("DRAFT", retail, { kind: "slab", condition: "PSA 10", grader: "PSA", grade: "10", videoReadyAt: new Date(), ...extra });
  const wipe = async () => {
    for (const t of ["siteRequest", "siteOpeningFair", "siteFairSeed", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteLedger", "siteWallet"] as const) await (db[t] as { deleteMany: () => Promise<unknown> }).deleteMany();
    await db.siteEvent.deleteMany({ where: { kind: "slab_invasion" } });
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "cardbit-site:li" } }, { key: { startsWith: "site:" } }] } });
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@inv.test" } } });
    await db.sitePack.deleteMany({ where: { id: { in: [...PACKS, "chase"] } } });
  };
  const spread = (k: number, lo: number, hi: number) => Array.from({ length: k }, (_, i) => Math.round(lo + ((hi - lo) * i) / k));
  const listSlabs = async () => (await listedCopies(db, "collector")).filter((c) => c.kind === "slab");
  const slabsIn = (packId: string) => db.siteCopy.count({ where: { packId, status: "POOLED", kind: "slab" } });

  beforeAll(async () => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    LIST_RULES.collector.size = 100;
    seeded = await db.sitePack.findMany({ where: { id: { in: [...PACKS, "chase"] } } });
  });
  beforeEach(async () => {
    await wipe();
    vi.stubEnv("SITE_LIST_PACKS", "collector:on");
    vi.stubEnv("SITE_BLEND_PACKS", "");
    vi.stubEnv("SITE_SLAB_WAVES", "");
    forget(CATALOG_KEY);
    clearEventCache();
    await db.sitePack.updateMany({ data: { active: false, autoDrafts: false } });
    for (const [id, title, priceBits] of [["collector", "Collector Pack", 1500], ["gold", "Gold Pack", 3500], ["cobalt", "Mystery Pack", 1000]] as const)
      await db.sitePack.create({ data: { id, title, priceBits, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: 97, evBandPct: 2 } });
    for (const v of [...spread(110, 620, 1070), ...spread(60, 1080, 1490), ...spread(45, 1500, 2300), ...spread(16, 2350, 3900), ...spread(5, 4100, 9000)]) await copy("POOLED", v, { packId: "collector" });
    for (const v of [...spread(120, 610, 800), ...spread(60, 1000, 1490), ...spread(10, 1500, 2400)]) await copy("POOLED", v, { packId: "cobalt" });
    for (const v of [...spread(110, 1500, 4000), ...spread(22, 4100, 7900), 21_000]) await copy("POOLED", v, { packId: "gold" });
  }, 60_000);
  afterAll(async () => {
    LIST_RULES.collector.size = size;
    vi.unstubAllEnvs();
    await wipe();
    for (const p of seeded) await db.sitePack.create({ data: p as never });
    await db.$disconnect();
  });
  const invade = async (packId = "collector,gold,cobalt") => {
    await db.siteEvent.create({ data: { title: "Slab Invasion", kind: "slab_invasion", multiplier: 1, packId, createdBy: "test", startsAt: new Date(T0 - 1000), endsAt: new Date(T0 + 2 * 3600_000) } as never });
    clearEventCache();
  };
  const stock = async () => { for (const v of [...spread(20, 1010, 2400), ...spread(20, 2500, 4900), 6000, 7000, 9900, 25_000]) await slab(v); };

  it("puts slabs on the list and keeps its size, tiers and EV, then takes them off when it ends", async () => {
    await stock();
    const before = (await refreshList(db, "collector", { now: during(0) }))!;
    expect(await listSlabs()).toHaveLength(0);
    await invade();
    await syncSlabInvasion(db, during());
    for (const id of PACKS) expect(await slabsIn(id), id).toBeGreaterThan(5);
    const run = (await refreshList(db, "collector", { now: during() }))!;
    expect(run).toMatchObject({ why: "slabs", size: 100 });
    expect(run.evPct!).toBeGreaterThan(95);
    expect(run.evPct!).toBeLessThan(98.9);
    // Rare and up keep their places. Common and Uncommon may trade a few to hold the value when a slab worth more than
    // the single Mythic (at most 15,000 in Collector) takes its place.
    const moved = (...names: string[]) => Math.abs(names.reduce((n, x) => n + (run.tiers[x] ?? 0) - (before.tiers[x] ?? 0), 0));
    for (const t of LIST_RULES.collector.tiers.slice(2)) expect(moved(t.name), t.name).toBeLessThanOrEqual(2);
    expect(moved("Common", "Uncommon")).toBeLessThanOrEqual(2);
    expect(moved("Common")).toBeLessThanOrEqual(5);
    const on = await listSlabs();
    expect(on.length).toBeGreaterThan(8);
    // Nothing moved since: the same list stays (no new version every check).
    expect(await refreshList(db, "collector", { now: during(4) })).toBeNull();
    expect(await refreshList(db, "collector", { now: during(8) })).toBeNull();

    await syncSlabInvasion(db, AFTER);
    clearEventCache();
    const end = (await refreshList(db, "collector", { now: AFTER }))!;
    expect(end).toMatchObject({ size: 100 });
    expect(end.evPct!).toBeGreaterThan(95);
    expect(await listSlabs()).toHaveLength(0);
    expect(await db.siteCopy.count({ where: { kind: "slab", status: "POOLED" } })).toBe(0);
  }, 60_000);

  it("shows the slabs and their chance on the pack page, and customers can pull them", async () => {
    await stock();
    await invade();
    await syncSlabInvasion(db, during());
    await refreshList(db, "collector", { now: new Date() });
    const c = await db.siteCustomer.create({ data: { email: "a@inv.test" } });
    await postLedger(db, { customerId: c.id, delta: 400_000, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    forget(CATALOG_KEY);
    const view = (await storeState(db, c)).packs.find((p) => p.id === "collector")!;
    const inside = (await listSlabs()).length;
    expect(view.slabInvasion).toMatchObject({ slabs: inside });
    expect(view.slabInvasion!.chance).toBeCloseTo(inside / 100, 6);
    const list = (await readList(db, "collector"))!;
    // 80 of 100 cards with no refill in between: by luck of the draw what's left can pass the EV hard stop, which pauses the pack.
    vi.stubEnv("SITE_EV_HARD_STOP", "off");
    for (let i = 0; i < 4; i++) await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: "collector", quantity: 20, amount: 30_000 });
    const pulled = await db.siteCopy.findMany({ where: { ownerId: c.id, status: "VAULTED" } });
    expect(pulled).toHaveLength(80);
    expect(pulled.every((x) => list.ids.includes(x.id))).toBe(true);
    expect(pulled.filter((x) => x.kind === "slab").length).toBeGreaterThan(0);
    const fair = await db.siteOpeningFair.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
    expect(fair.poolIds).toEqual(list.ids);
  }, 60_000);

  it("leaves the list alone when the invasion doesn't cover the pack, and holds the big slabs for their wave", async () => {
    await stock();
    vi.stubEnv("SITE_SLAB_WAVES", `${during(60).toISOString()}=5000`);
    await refreshList(db, "collector", { now: during(0) });
    await invade("gold,cobalt");
    await syncSlabInvasion(db, during());
    const inPools = async () => (await db.siteCopy.findMany({ where: { kind: "slab", status: "POOLED" } })).map((c) => c.retailBits!);
    expect((await inPools()).length).toBeGreaterThan(10);
    expect(Math.max(...(await inPools()))).toBeLessThan(5000);
    await refreshList(db, "collector", { now: during(6) });
    expect(await listSlabs()).toHaveLength(0);
    await syncSlabInvasion(db, during(61));
    expect(Math.max(...(await inPools()))).toBeGreaterThanOrEqual(5000);
  }, 60_000);

  it("still trades singles for slabs in a pack a little over its value range, without raising it", async () => {
    for (const v of spread(6, 7000, 7900)) await copy("POOLED", v, { packId: "gold" });
    const ev = async () => {
      const pool = await db.siteCopy.findMany({ where: { packId: "gold", status: "POOLED" } });
      return { n: pool.length, ev: (100 * pool.reduce((a, c) => a + c.retailBits!, 0)) / pool.length / 3500 };
    };
    const before = await ev();
    expect(before.ev).toBeGreaterThan(capOf((await db.sitePack.findUniqueOrThrow({ where: { id: "gold" } })) as never));
    await stock();
    await invade("gold");
    await syncSlabInvasion(db, during());
    expect(await slabsIn("gold")).toBeGreaterThanOrEqual(8);
    const after = await ev();
    expect(after.n).toBe(before.n);
    expect(after.ev).toBeLessThanOrEqual(before.ev + 0.01);
  }, 60_000);

  it("Chase's own pool, over 100% because customers draw its list, still takes slabs up to the biggest wave", async () => {
    const { size: chaseSize, autoSize } = LIST_RULES.chase;
    LIST_RULES.chase.size = 100;
    LIST_RULES.chase.autoSize = undefined; // a set size here; the size that follows the stock has its own tests
    vi.stubEnv("SITE_LIST_PACKS", "collector:on,chase:on");
    vi.stubEnv("SITE_SLAB_WAVES", `${new Date(T0 + 3600_000).toISOString().slice(0, 19)}Z=20000`);
    try {
      await db.sitePack.create({ data: { id: "chase", title: "Chase Pack", priceBits: 6000, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: null, evBandPct: 2 } });
      for (const v of [...spread(50, 2450, 3800), ...spread(45, 3900, 5900), ...spread(35, 6100, 10_000), ...spread(20, 10_400, 19_000), ...spread(12, 20_500, 45_000), 69_000]) await copy("POOLED", v, { packId: "chase" });
      for (const v of [...spread(20, 1010, 2300), ...spread(20, 2500, 4900), 6000, 7000, 9900]) await slab(v);
      const big = [await slab(22_550), await slab(31_798), await slab(36_400)].map((x) => x.id);
      for (const v of [23_700, 27_100, 27_800, 35_000, 40_500]) await slab(v); // more Legendary slabs than the list has places
      vi.stubEnv("SITE_SLAB_FIRST", big.join(","));
      const singles = () => db.siteCopy.count({ where: { packId: "chase", status: "POOLED", kind: "card" } });
      const had = await singles();
      await invade("chase,collector,gold,cobalt");
      await syncSlabInvasion(db, during());
      expect(await slabsIn("chase")).toBeGreaterThan(5);
      expect(await singles()).toBe(had); // no single leaves to make room
      expect(await db.siteCopy.count({ where: { id: { in: big }, status: "DRAFT" } })).toBe(3);
      expect((await previewSlabInvasion(db, during(61))).packs.flatMap((p) => p.slabs.map((x) => x.id)).filter((id) => big.includes(id))).toHaveLength(3);
      await syncSlabInvasion(db, during(61));
      expect(await db.siteCopy.count({ where: { id: { in: big }, status: "POOLED" } })).toBe(3);
      const run = (await refreshList(db, "chase", { now: during(61) }))!;
      expect(run.size).toBe(100);
      LIST_RULES.collector.size = 160; // big enough for its one Mythic spot (0.33%)
      await refreshList(db, "collector", { now: during(61) });
      const chase = (await readList(db, "chase"))!.ids, collector = (await readList(db, "collector"))!.ids;
      expect(big.filter((id) => chase.includes(id) || collector.includes(id))).toHaveLength(3); // the ones named in our posts can be pulled
      // Collector's Mythic slab is its own: it isn't on Chase's list as well (Trevor, Dec 27 2026).
      const mythics = (await listedCopies(db, "collector")).filter((c) => (c.retailBits ?? 0) >= 10_000);
      expect(mythics).toHaveLength(1);
      expect(mythics[0].kind).toBe("slab");
      expect(chase).not.toContain(mythics[0].id);
      expect(run.evPct!).toBeGreaterThan(94.9);
      expect(run.evPct!).toBeLessThan(98.9);
      await syncSlabInvasion(db, AFTER);
      expect(await db.siteCopy.count({ where: { kind: "slab", status: "POOLED" } })).toBe(0);
      expect(await singles()).toBe(had);
    } finally {
      LIST_RULES.collector.size = 100;
      LIST_RULES.chase.size = chaseSize;
      LIST_RULES.chase.autoSize = autoSize;
    }
  }, 60_000);

  it("a slab takes Chase's empty Mythic spot, right away or at its wave, and the next one steps in when it's pulled", async () => {
    const { size: chaseSize, autoSize } = LIST_RULES.chase;
    LIST_RULES.chase.size = 130; // big enough for the one Mythic spot (0.4%)
    LIST_RULES.chase.autoSize = undefined;
    vi.stubEnv("SITE_LIST_PACKS", "collector:on,chase:on");
    vi.stubEnv("SITE_SLAB_WAVES", `${new Date(T0 + 3600_000).toISOString().slice(0, 19)}Z=20000`);
    vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "");
    try {
      await db.sitePack.create({ data: { id: "chase", title: "Chase Pack", priceBits: 6000, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: null, evBandPct: 2 } });
      for (const v of [...spread(50, 2450, 3800), ...spread(45, 3900, 5900), ...spread(35, 6100, 10_000), ...spread(20, 10_400, 19_000), ...spread(12, 20_500, 39_000)]) await copy("POOLED", v, { packId: "chase" });
      const tooBig = await slab(96_100); // over Chase's top value
      const [first, second] = [await slab(60_100), await slab(50_000)];
      const later = await slab(31_798);
      const mythics = () => db.siteCopy.findMany({ where: { packId: "chase", status: "POOLED", retailBits: { gte: 50_000 } }, select: { id: true } }).then((r) => r.map((x) => x.id));
      const listed = async (min: number) => { await refreshList(db, "chase", { now: during(min), force: true }); return (await readList(db, "chase"))!.ids; };
      await invade("chase,collector,gold,cobalt");

      // Without the setting it waits for its wave, in the dry run and for real.
      expect((await previewSlabInvasion(db, during())).packs.find((p) => p.packId === "chase")!.mythicSlab).toBeNull();
      expect((await previewSlabInvasion(db, during(61))).packs.find((p) => p.packId === "chase")!.mythicSlab).toBe(first.id);
      await syncSlabInvasion(db, during());
      expect(await mythics()).toEqual([]);

      vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "chase");
      const ahead = (await previewSlabInvasion(db, during())).packs.find((p) => p.packId === "chase")!;
      expect(ahead.mythicSlab).toBe(first.id);
      expect(ahead.slabs.map((x) => x.id)).toContain(first.id);
      await syncSlabInvasion(db, during());
      expect(await mythics()).toEqual([first.id]);
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: later.id } })).status).toBe("DRAFT"); // the other big ones still wait
      expect(await listed(2)).toContain(first.id);
      const run = await db.siteRestock.findFirstOrThrow({ where: { packId: "list:chase" }, orderBy: { version: "desc" } });
      expect(run.evPct!).toBeGreaterThan(94.9);
      expect(run.evPct!).toBeLessThan(98.9);
      await syncSlabInvasion(db, during(4));
      expect(await mythics()).toEqual([first.id]); // one at a time

      await db.siteCopy.update({ where: { id: first.id }, data: { status: "VAULTED" } });
      await syncSlabInvasion(db, during(6));
      expect(await mythics()).toEqual([second.id]);
      expect(await listed(8)).toContain(second.id);

      vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "");
      await syncSlabInvasion(db, AFTER);
      expect(await db.siteCopy.count({ where: { kind: "slab", status: "POOLED" } })).toBe(0);
      for (const x of [tooBig, second, later]) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: x.id } })).status).toBe("DRAFT");
    } finally {
      LIST_RULES.chase.size = chaseSize;
      LIST_RULES.chase.autoSize = autoSize;
    }
  }, 60_000);

  it("fills Chase's empty Mythic spot with no Slab Invasion on, keeps it through one, and gives it back when switched off", async () => {
    const { size: chaseSize, autoSize } = LIST_RULES.chase;
    LIST_RULES.chase.size = 130;
    LIST_RULES.chase.autoSize = undefined;
    vi.stubEnv("SITE_LIST_PACKS", "collector:on,chase:on");
    vi.stubEnv("SITE_PERMANENT_SLABS", "");
    vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "");
    try {
      await db.sitePack.create({ data: { id: "chase", title: "Chase Pack", priceBits: 6000, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: null, evBandPct: 2 } });
      for (const v of [...spread(50, 2450, 3800), ...spread(45, 3900, 5900), ...spread(35, 6100, 10_000), ...spread(20, 10_400, 19_000), ...spread(12, 20_500, 39_000)]) await copy("POOLED", v, { packId: "chase" });
      const mythic = await slab(60_100), small = await slab(31_798);
      const inChase = () => db.siteCopy.findMany({ where: { packId: "chase", status: "POOLED", kind: "slab" }, select: { id: true } }).then((r) => r.map((x) => x.id));
      const chaseList = async () => (await readList(db, "chase"))!.ids;
      await refreshList(db, "chase", { now: during() });
      await syncSlabInvasion(db, during());
      expect(await inChase()).toEqual([]); // off: nothing moves

      vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "chase");
      expect((await syncSlabInvasion(db, during(2))).added).toBe(1);
      expect(await inChase()).toEqual([mythic.id]); // only the Mythic, not the smaller one
      const run = (await refreshList(db, "chase", { now: during(2) }))!;
      expect(run.tiers.Mythic).toBe(1);
      expect(run.evPct!).toBeGreaterThan(94.9);
      expect(run.evPct!).toBeLessThan(98.9);
      expect(await chaseList()).toContain(mythic.id);
      await refreshList(db, "collector", { now: during(2) });
      expect((await readList(db, "collector"))!.ids).not.toContain(mythic.id);
      forget(CATALOG_KEY);
      const view = (await storeState(db, null)).packs.find((p) => p.id === "chase")!;
      expect(view.cards!.some((c) => c.id === mythic.id)).toBe(true);
      expect(view.slabsInside).toMatchObject({ slabs: 1 });
      await syncPermanentSlabs(db, during(3));
      expect((await syncSlabInvasion(db, during(4))).added).toBe(0);
      expect(await inChase()).toEqual([mythic.id]);

      await invade("chase");
      await syncSlabInvasion(db, during(6));
      expect(await inChase()).toEqual(expect.arrayContaining([mythic.id, small.id]));
      await db.siteEvent.updateMany({ where: { kind: "slab_invasion" }, data: { endsAt: during(7) } });
      clearEventCache();
      await syncSlabInvasion(db, during(8));
      expect(await inChase()).toEqual([mythic.id]); // the invasion's slabs left, the Mythic is still there
      await refreshList(db, "chase", { now: during(8) });
      expect(await chaseList()).toContain(mythic.id);
      expect(await chaseList()).not.toContain(small.id);

      vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "");
      await syncPermanentSlabs(db, during(12));
      expect(await inChase()).toEqual([]);
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: mythic.id } })).status).toBe("DRAFT");
    } finally {
      LIST_RULES.chase.size = chaseSize;
      LIST_RULES.chase.autoSize = autoSize;
    }
  }, 60_000);

  // Dec 30 2026, 9:12 AM CT: Chase's new Mythic (a slab at 50,000) was in its pool for minutes when Crown's list, checked first, took it.
  it("a slab that fills a pack's empty Mythic spot is never taken by another pack's list, whichever runs first", async () => {
    const { size: chaseSize, autoSize } = LIST_RULES.chase;
    LIST_RULES.chase.size = 130;
    LIST_RULES.chase.autoSize = undefined;
    vi.stubEnv("SITE_LIST_PACKS", "collector:on,chase:on,crown:on");
    vi.stubEnv("SITE_PERMANENT_SLABS", "");
    vi.stubEnv("SITE_SLAB_EMPTY_MYTHIC", "chase");
    const crownPack = { title: "Crown Pack", priceBits: 2500, cardsPerPack: 1, active: true, kind: "pack", itemKinds: ["card", "slab"] };
    try {
      await db.sitePack.create({ data: { id: "chase", title: "Chase Pack", priceBits: 6000, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: null, evBandPct: 2, itemKinds: ["card", "slab"] } });
      await db.sitePack.upsert({ where: { id: "crown" }, create: { id: "crown", ...crownPack }, update: crownPack });
      for (const v of [...spread(50, 2450, 3800), ...spread(45, 3900, 5900), ...spread(35, 6100, 10_000), ...spread(20, 10_400, 19_000), ...spread(12, 20_500, 24_000)]) await copy("POOLED", v, { packId: "chase" });
      for (const v of [...spread(70, 950, 1600), ...spread(50, 1650, 2450), ...spread(30, 2550, 3700), ...spread(16, 3800, 6200), ...spread(8, 6300, 9000)]) await copy("POOLED", v, { packId: "crown" });
      const own = await slab(30_000, { status: "POOLED", packId: "crown" }), mythic = await slab(50_000, { status: "POOLED", packId: "chase" });
      const crown = (await refreshList(db, "crown", { now: during() }))!; // Crown's check comes first
      const ids = (await readList(db, "crown"))!.ids;
      expect(ids).not.toContain(mythic.id);
      expect(ids).toContain(own.id); // its own Mythic still goes on
      expect(crown.tiers.Mythic).toBe(1);
      expect((await refreshList(db, "chase", { now: during() }))!.tiers.Mythic).toBe(1);
      expect((await readList(db, "chase"))!.ids).toContain(mythic.id);
    } finally {
      LIST_RULES.chase.size = chaseSize;
      LIST_RULES.chase.autoSize = autoSize;
      await db.sitePack.updateMany({ where: { id: "crown" }, data: { active: false } });
    }
  }, 60_000);
});
