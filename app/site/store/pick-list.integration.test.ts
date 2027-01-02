import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { postLedger } from "../core/ledger.server";
import { receiveSiteIntake } from "../core/stock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { forget } from "../core/memo.server";
import { runLineup } from "../core/lineup.server";
import { refreshList } from "../core/pick-list.server";
import { drawnPool, poolHashOf, poolVersion, stagedRestocks } from "../core/restock.server";
import { listedCopies, readList } from "./list-read.server";
import { LIST_RULES, withListCopy } from "./pick-list";
import { CATALOG_KEY, storeAction, storeState } from "./store.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const PACKS = ["collector", "gold", "cobalt", "crown", "amethyst", "sapphire", "pixel"];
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
  await db.appValue.deleteMany({ where: { key: { startsWith: "cardbit-site:li" } } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { OR: [{ email: { endsWith: "@list.test" } }, { email: { endsWith: "@cardbit.com" } }] } });
  await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
};
let seq = 0;
async function pool(packId: string, values: number[], language = "English") {
  for (const v of values) {
    const n = ++seq;
    await receiveSiteIntake(db, { eventKey: `pl:${n}`, quantity: 1, title: `Card ${n} - ${n}/9999`, game: "pokemon", setName: "List Set", number: `${n}/9999`, name: `Card ${n}`, finish: "Holofoil", language, condition: "Near Mint" } as never);
    await db.siteCopy.updateMany({ where: { retailBits: null, ownerId: null }, data: { status: "POOLED", packId, retailBits: v, language } });
  }
}
const spread = (n: number, lo: number, hi: number) => Array.from({ length: n }, (_, i) => Math.round(lo + ((hi - lo) * i) / n));

describe.skipIf(!url)("list pack", () => {
  const size = LIST_RULES.collector.size;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
    LIST_RULES.collector.size = 50;
  });
  beforeEach(async () => {
    await wipe();
    vi.stubEnv("SITE_LIST_PACKS", "collector:on");
    vi.stubEnv("SITE_BLEND_PACKS", "crown=gold|min1000|lendmax8000");
    forget(CATALOG_KEY);
    await db.sitePack.createMany({
      data: [
        { id: "collector", title: "Collector Pack", priceBits: 1500, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 1 },
        { id: "gold", title: "Gold Pack", priceBits: 3500, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 2 },
        { id: "cobalt", title: "Mystery Pack", priceBits: 1000, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 3 },
        { id: "crown", title: "Crown Pack", priceBits: 2500, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 4 },
      ],
    });
    await pool("collector", [...spread(20, 620, 1100), ...spread(15, 1150, 1690)]);
    await pool("cobalt", [...spread(25, 610, 1140), ...spread(8, 1700, 2290), ...spread(10, 2300, 3900)]);
    await pool("gold", [...spread(30, 1500, 7900), 9000, 12000, 15000, 21000]);
    await pool("crown", [9500, 14000]);
  }, 60_000);
  afterAll(async () => {
    LIST_RULES.collector.size = size;
    vi.unstubAllEnvs();
    await wipe();
    await db.$disconnect();
  });
  const buyer = async (email: string, bits = 100_000) => {
    const c = await db.siteCustomer.create({ data: { email } });
    await postLedger(db, { customerId: c.id, delta: bits, kind: "ADJUST", idempotencyKey: `seed:${c.id}` });
    await confirmAge(db, "cardbit-site", c.id, "signup");
    return c;
  };
  const open = (c: Awaited<ReturnType<typeof buyer>>, id = "collector") => storeAction(db, c, { action: "open", requestId: randomUUID(), id });

  it("publishes a list from every pool, and the shop, the odds and the staff view all show exactly that list", async () => {
    const run = await refreshList(db, "collector");
    expect(run).toMatchObject({ version: 1, why: "first", size: 50 });
    expect(run!.evPct!).toBeGreaterThan(95);
    expect(run!.evPct!).toBeLessThan(98.9);
    const list = (await readList(db, "collector"))!;
    const cards = await listedCopies(db, "collector");
    expect(cards.map((c) => c.id)).toEqual(list.ids);
    expect(new Set(cards.map((c) => c.packId)).size).toBe(3); // cards stay in their home pools
    expect(cards.some((c) => c.packId === "crown")).toBe(false); // a shared-pool pack keeps its own chases
    // Gold cards the Crown Pack also draws (1,000 to 8,000) can be on it too: a card may sit in three packs (Dec 29 2026).
    expect(cards.some((c) => c.packId === "gold" && c.retailBits! < 8000)).toBe(true);
    // The published version anyone can recheck.
    const v = (await poolVersion(db, "list:collector", 1))!;
    expect(v.poolIds).toEqual(list.ids);
    expect(v.poolHash).toBe(poolHashOf(list.ids));

    const state = await storeState(db, await buyer("a@list.test"));
    const view = state.packs.find((p) => p.id === "collector")!;
    expect([...view.cardIds].sort()).toEqual([...list.ids].sort());
    expect(view.remaining).toBe(50);
    expect(view.blend).toMatchObject({ sources: ["cobalt", "gold"], maxJapanesePct: 40 });
    expect(view.cards.reduce((s, x) => s + x.chanceInPack, 0)).toBeCloseTo(1, 6);
    expect(Object.values(view.tierChance).reduce((a, b) => a + (b as number), 0)).toBeCloseTo(1, 6);
    expect(view.restocks[0]).toMatchObject({ version: 1, poolSize: 50 });
    // The home pools still show and sell their own cards.
    expect(state.packs.find((p) => p.id === "cobalt")!.remaining).toBe(43);
    const staff = (await stagedRestocks(db)).find((p) => p.packId === "collector")!;
    expect(staff.now.cards).toBe(50);
    expect(staff.now.evPct!).toBeCloseTo(run!.evPct!, 1);
    expect(staff.ev.needsRestock).toBe(false);
    expect((await drawnPool(db, { id: "collector", priceBits: 1500, cardsPerPack: 1 })).length).toBe(50);
  }, 30_000);

  it("draws only from the list, records the list version, and refills after pulls", async () => {
    await refreshList(db, "collector");
    const c = await buyer("b@list.test");
    const list = (await readList(db, "collector"))!;
    const res = (await open(c)) as { openingId: string };
    const pulled = await db.siteCopy.findFirstOrThrow({ where: { openingId: res.openingId } });
    expect(list.ids).toContain(pulled.id);
    expect(pulled).toMatchObject({ status: "VAULTED", ownerId: c.id, packId: null });
    const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: res.openingId } });
    expect(fair.poolIds).toEqual(list.ids);
    expect((fair.poolVersions as { packId: string; version: number }[])[0]).toEqual({ packId: "list:collector", version: 1 });
    await storeAction(db, c, { action: "open-many", requestId: randomUUID(), id: "collector", quantity: 5, amount: 7500 });
    expect((await listedCopies(db, "collector")).length).toBe(44);
    const run = await refreshList(db, "collector");
    expect(run).toMatchObject({ version: 2, size: 50 });
    expect(run!.evPct!).toBeGreaterThan(95);
    expect((await readList(db, "collector"))!.ids).not.toContain(pulled.id);
    expect(await refreshList(db, "collector")).toBeNull(); // nothing changed since
  }, 30_000);

  it("picks again when the tier rules change, and a LEGEND half is never the Mythic", async () => {
    await db.siteCopy.updateMany({ where: { packId: "gold", retailBits: { gte: 10_000 } }, data: { name: "Raikou & Suicune LEGEND" } });
    await refreshList(db, "collector");
    const mythics = async () => (await listedCopies(db, "collector")).filter((c) => (c.retailBits ?? 0) >= 10_000).length;
    expect(await mythics()).toBe(0);
    expect(await refreshList(db, "collector")).toBeNull();
    const rare = LIST_RULES.collector.tiers[2];
    const was = rare.min;
    rare.min = 1600;
    try {
      expect(await refreshList(db, "collector")).toMatchObject({ version: 2, why: "rules", size: 50 });
      expect((await db.siteRestock.findFirstOrThrow({ where: { packId: "list:collector", version: 2 } })).tierRules).toMatchObject([{ min: 0 }, { min: 1075 }, { min: 1600 }, { min: 2325 }, { min: 4000 }, { min: 10_000 }]);
      expect(await refreshList(db, "collector")).toBeNull();
    } finally { rare.min = was; }
  }, 30_000);

  // Jan 2 2027: cards staged to leave Gold were dropped from Crown's list at once, and it lost half its cards with them.
  it("keeps listed cards that are staged to leave their pool until they really leave, and never adds one", async () => {
    LIST_RULES.collector.autoSize = { min: 10, max: 400, reservePct: 10 };
    try {
      const first = (await refreshList(db, "collector"))!;
      const on = (await readList(db, "collector"))!.ids;
      const gold = await db.siteCopy.findMany({ where: { packId: "gold", status: "POOLED" } });
      await db.siteCopy.updateMany({ where: { packId: "gold" }, data: { restockId: "staged-gold" } });
      await refreshList(db, "collector", { force: true });
      const during = (await readList(db, "collector"))!.ids;
      expect(during.length).toBeGreaterThanOrEqual(first.size - 2);
      const top = gold.filter((c) => c.retailBits! >= 4000);
      expect(top.filter((c) => on.includes(c.id)).length).toBeGreaterThan(0);
      for (const c of top) expect(during.includes(c.id)).toBe(on.includes(c.id));
      for (const c of gold) if (!on.includes(c.id)) expect(during).not.toContain(c.id);
      // They leave the pool: off the list, and the rest of it stays.
      await db.siteCopy.updateMany({ where: { packId: "gold" }, data: { status: "DRAFT", packId: null } });
      await refreshList(db, "collector", { force: true });
      const after = (await readList(db, "collector"))!.ids, moved = new Set(gold.map((c) => c.id));
      expect(after.some((id) => moved.has(id))).toBe(false);
    } finally { delete LIST_RULES.collector.autoSize; }
  }, 30_000);

  it("a list that follows the stock grows when cards come in, and keeps 10% out for the morning", async () => {
    LIST_RULES.collector.autoSize = { min: 20, max: 400, reservePct: 10 };
    try {
      const first = (await refreshList(db, "collector"))!;
      expect(first.size).toBeGreaterThan(20); // as many as every tier can hold its share of
      expect(first.evPct!).toBeGreaterThan(95);
      expect(first.evPct!).toBeLessThan(98.89);
      await pool("collector", [...spread(30, 700, 1050), ...spread(20, 1100, 1450), ...spread(12, 1500, 2300), ...spread(6, 2400, 3900), 4100, 4600, 5200]);
      const grown = (await refreshList(db, "collector", { force: true }))!;
      expect(grown.size - first.size).toBeGreaterThanOrEqual(35); // 71 new cards across the tiers: most of them join
      expect((await readList(db, "collector"))!.ids).toHaveLength(grown.size);
      expect(grown.evPct!).toBeGreaterThan(95);
      expect(grown.evPct!).toBeLessThan(98.89);
      // Many more big cards don't make the list longer: it stays as long as every tier can hold its share (null = no change).
      await pool("collector", spread(80, 2400, 3900));
      const capped = (await refreshList(db, "collector", { force: true })) ?? grown;
      expect(capped.evPct!).toBeLessThan(98.89);
      expect(capped.evPct!).toBeGreaterThan(95);
      expect(capped.tiers.Epic / capped.size).toBeLessThan(0.12);
    } finally { delete LIST_RULES.collector.autoSize; }
  }, 30_000);

  // Dec 30 2026: Chase sat on 1 Legendary all morning with nine more in its pool, because its list was full.
  it("a full list whose tiers ran off their shares goes back to them once the cards are in stock", async () => {
    await db.siteCopy.deleteMany({ where: { retailBits: { gte: 4000 } } }); // no Legendary or Mythic anywhere
    await pool("cobalt", spread(20, 2340, 3900));
    const first = (await refreshList(db, "collector"))!;
    expect(first.tiers.Legendary ?? 0).toBe(0);
    await pool("gold", [4100, 4600, 5200, 6000]);
    const run = (await refreshList(db, "collector", { force: true }))!;
    expect(run).toMatchObject({ why: "asked", version: 2, size: 50 });
    expect(run.tiers.Legendary).toBe(2);
    expect(run.evPct!).toBeGreaterThan(95);
    expect(run.evPct!).toBeLessThan(98.89);
    expect(run.added).toBeLessThan(15);
    expect(await refreshList(db, "collector", { force: true })).toBeNull(); // and it stays there
  }, 30_000);

  it("uses the list's own value range, not the pack's old pool minimum", async () => {
    await db.sitePack.update({ where: { id: "collector" }, data: { minValueBits: 3800, maxValueBits: 5000 } });
    const run = (await refreshList(db, "collector"))!;
    expect(run.tiers.Common).toBeGreaterThan(0);
    const vals = (await listedCopies(db, "collector")).map((c) => c.retailBits!);
    expect(Math.min(...vals)).toBeLessThan(1500);
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(LIST_RULES.collector.minBits);
  });

  it("never sells a card twice when the list and the home packs race for it", async () => {
    await refreshList(db, "collector");
    const buyers = await Promise.all(Array.from({ length: 6 }, (_, i) => buyer(`r${i}@list.test`)));
    const out = await Promise.all(buyers.flatMap((b, i) => Array.from({ length: 4 }, () => open(b, ["collector", "cobalt", "gold"][i % 3]).then(() => "ok", (e) => String(e.code ?? e)))));
    expect(out.filter((x) => x !== "ok")).toEqual([]);
    const vaulted = await db.siteCopy.findMany({ where: { status: "VAULTED" } });
    expect(new Set(vaulted.map((v) => v.openingId)).size).toBe(24);
    expect(vaulted).toHaveLength(24);
  }, 30_000);

  it("staff preview: staff see and open the list, customers see no change", async () => {
    vi.stubEnv("SITE_LIST_PACKS", "collector:staff");
    await db.sitePack.update({ where: { id: "collector" }, data: { active: false, limitedEnds: true, limitedUntil: new Date(Date.now() - 1000) } });
    await refreshList(db, "collector");
    forget(CATALOG_KEY);
    const customer = await buyer("c@list.test"), staff = await buyer("preview@cardbit.com");
    expect((await storeState(db, customer)).packs.some((p) => p.id === "collector")).toBe(false);
    await expect(open(customer)).rejects.toMatchObject({ code: "not_found" });
    const seen = (await storeState(db, staff)).packs.filter((p) => p.id === "collector");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ remaining: 50, staffTest: true, listPreview: true });
    const res = (await open(staff)) as { openingId: string };
    expect((await db.siteCopy.findFirstOrThrow({ where: { openingId: res.openingId } })).ownerId).toBe(staff.id);

    // Collector on sale with its own pool: customers draw from that pool, staff from the list.
    await db.sitePack.update({ where: { id: "collector" }, data: { active: true, limitedEnds: false } });
    forget(CATALOG_KEY);
    expect((await storeState(db, customer)).packs.find((p) => p.id === "collector")!.remaining).toBe(await db.siteCopy.count({ where: { packId: "collector", status: "POOLED" } }));
    const own = (await open(customer)) as { openingId: string };
    const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: own.openingId } });
    expect(fair.poolVersions).toBeNull();
  }, 30_000);

  it("switched on early, it opens to customers with the list and its wording the moment the pack returns", async () => {
    vi.stubEnv("SITE_LINEUP", "on");
    await db.sitePack.create({ data: { id: "amethyst", title: "Wildcard Pack", priceBits: 500, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 5 } });
    await pool("collector", spread(20, 640, 1480)); // a pack returns with at least 50 packs of its own
    await db.sitePack.update({ where: { id: "collector" }, data: { active: false, limitedEnds: true, limitedUntil: new Date("2026-12-18T06:00:00Z") } });
    const customer = await buyer("d@list.test");
    const shown = async () => { forget(CATALOG_KEY); return (await storeState(db, customer)).packs.find((p) => p.id === "collector"); };
    const at = async (iso: string) => { vi.useRealTimers(); vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) }); await runLineup(db, new Date(), process.env); await refreshList(db, "collector"); };
    const html = "a<!--list:start-->published list<!--list:end-->";
    try {
      await at("2026-12-26T05:59:30Z");
      expect(await shown()).toBeUndefined();
      await expect(open(customer)).rejects.toMatchObject({ code: "not_found" });
      expect(withListCopy(html)).toBe("a");

      await at("2026-12-26T06:00:30Z");
      const view = (await shown())!;
      expect([...view.cardIds].sort()).toEqual([...(await readList(db, "collector"))!.ids].sort());
      expect(view).toMatchObject({ priceBits: 1500, remaining: 50 });
      expect(view.staffTest).toBeFalsy();
      expect(withListCopy(html)).toBe("apublished list");
      const res = (await open(customer)) as { openingId: string };
      const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: res.openingId } });
      expect((fair.poolVersions as { packId: string }[])[0].packId).toBe("list:collector");
    } finally { vi.useRealTimers(); }
  }, 30_000);

  it("Sapphire lists the graded slabs in its own pool, never the ones in another pack's", async () => {
    vi.stubEnv("SITE_LIST_PACKS", "sapphire:on");
    vi.stubEnv("SITE_BLEND_PACKS", "");
    await db.sitePack.upsert({ where: { id: "sapphire" }, create: { id: "sapphire", title: "Sapphire Pack", priceBits: 350, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 9, itemKinds: ["card", "slab-always"] }, update: { priceBits: 350, active: true, itemKinds: ["card", "slab-always"] } });
    try {
      await pool("gold", [...spread(80, 110, 225), ...spread(60, 230, 345), ...spread(40, 350, 520), ...spread(20, 525, 870), ...spread(8, 900, 2000), 1555, 1666]);
      await db.siteCopy.updateMany({ where: { packId: "gold", retailBits: { in: [1555, 1666] } }, data: { kind: "slab", grader: "PSA", videoReadyAt: new Date() } });
      const [own] = await db.siteCopy.findMany({ where: { retailBits: 1555 } }), [other] = await db.siteCopy.findMany({ where: { retailBits: 1666 } });
      await db.siteCopy.update({ where: { id: own.id }, data: { packId: "sapphire" } });
      const run = (await refreshList(db, "sapphire"))!;
      expect(run.evPct!).toBeLessThan(98.89);
      const listed = (await readList(db, "sapphire"))!.ids;
      expect(listed).toContain(own.id);
      expect(listed).not.toContain(other.id);
    } finally { await db.siteCopy.deleteMany({ where: { packId: "sapphire" } }); await db.sitePack.deleteMany({ where: { id: "sapphire" } }); }
  }, 30_000);

  // The tier ladder (Trevor, Dec 26 2026): every pack on the same multiples of its price, one pack at a time, staff first.
  it("a shared-pool pack on the ladder: staff see the list first, then it is what everyone draws, on cutoffs that follow the list price", async () => {
    vi.stubEnv("SITE_LIST_PACKS", "crown:staff");
    await pool("gold", [...spread(60, 900, 1620), ...spread(40, 1630, 2490), ...spread(30, 2500, 3700), ...spread(20, 3750, 6200), ...spread(10, 6300, 9000), 26_000]);
    await pool("crown", spread(40, 950, 1600));
    await db.siteCopy.updateMany({ where: { packId: "gold", retailBits: 26_000 }, data: { kind: "slab", grader: "PSA", videoReadyAt: new Date() } });
    await db.sitePack.update({ where: { id: "gold" }, data: { tierMix: [40, 29, 18, 9, 3.7, 0.3], topTierMin: 35_000 } });
    await db.sitePack.update({ where: { id: "crown" }, data: { itemKinds: ["card", "slab"] } }); // only packs that take slabs list them
    const run = (await refreshList(db, "crown"))!;
    expect(run).toMatchObject({ version: 1, why: "first" });
    expect(run.evPct!).toBeGreaterThan(95);
    expect(run.evPct!).toBeLessThan(98.89);
    for (const [name, pct] of [["Common", 40], ["Uncommon", 29], ["Rare", 18], ["Epic", 9], ["Legendary", 3.7]] as const) expect(Math.abs((100 * (run.tiers[name] ?? 0)) / run.size - pct), name).toBeLessThan(2.5);
    expect(run.tiers.Mythic).toBe(1); // the graded slab that always sits in Gold's pool
    const listed = (await readList(db, "crown"))!.ids;
    const own = await db.siteCopy.findMany({ where: { packId: "crown" }, select: { id: true } });
    expect(own.some((c) => listed.includes(c.id))).toBe(true); // its own cards count too

    const customer = await buyer("crown@list.test"), staff = await buyer("crown-staff@cardbit.com");
    const crown = async (c: typeof customer) => { forget(CATALOG_KEY); return (await storeState(db, c)).packs.find((p) => p.id === "crown")!; };
    const before = await crown(customer);
    expect([...before.cardIds].sort()).not.toEqual([...listed].sort());
    expect(before).not.toHaveProperty("listPreview");
    const preview = await crown(staff);
    expect([...preview.cardIds].sort()).toEqual([...listed].sort());
    expect(preview.blend).toMatchObject({ englishOnly: false, maxJapanesePct: 40 });

    // On for everyone: the shop, the odds and the draw all use the list, and it leaves the shared-pool setting.
    vi.stubEnv("SITE_LIST_PACKS", "crown:on");
    vi.stubEnv("SITE_BLEND_PACKS", "");
    await refreshList(db, "crown", { force: true });
    const live = await crown(customer);
    expect([...live.cardIds].sort()).toEqual([...(await readList(db, "crown"))!.ids].sort());
    const res = (await open(customer, "crown")) as { openingId: string };
    const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: res.openingId } });
    expect((fair.poolVersions as { packId: string }[])[0].packId).toBe("list:crown");
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "crown" } })).tierRules).toMatchObject([{ min: 0 }, { min: 1625 }, { min: 2500 }, { min: 3750 }, { min: 6250 }, { min: 25_000 }]);

    // A new list price moves every cutoff with it.
    await db.sitePack.update({ where: { id: "crown" }, data: { priceBits: 2400 } });
    expect(await refreshList(db, "crown")).toMatchObject({ why: "rules" });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "crown" } })).tierRules).toMatchObject([{ min: 0 }, { min: 1560 }, { min: 2400 }, { min: 3600 }, { min: 6000 }, { min: 24_000 }]);
  }, 30_000);

  // Free packs land on Sapphire more than on most packs (Trevor, Dec 30 2026: "that one relies on the free packs").
  it("free packs draw from a ladder pack's list, one after the other, while it refills", async () => {
    vi.stubEnv("SITE_LIST_PACKS", "sapphire:on");
    vi.stubEnv("SITE_BLEND_PACKS", "");
    vi.stubEnv("SITE_WELCOME_PACK", "on");
    vi.stubEnv("SITE_WELCOME_SIGNUP", "off");
    const row = { title: "Sapphire Pack", priceBits: 350, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 5, itemKinds: ["card"] };
    await db.sitePack.upsert({ where: { id: "sapphire" }, create: { id: "sapphire", ...row }, update: row });
    await db.sitePack.updateMany({ where: { id: { not: "sapphire" } }, data: { active: false } });
    await pool("sapphire", [...spread(60, 110, 228), ...spread(20, 230, 349)]);
    await pool("cobalt", [...spread(30, 230, 349), ...spread(25, 350, 520), ...spread(12, 525, 870), ...spread(14, 880, 1900), 3600]);
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true, topTierMin: 10_000 } });
    vi.stubEnv("SITE_FREE_PACK_SKIP", "cobalt");
    const first = (await refreshList(db, "sapphire"))!;
    expect(first.evPct!).toBeLessThan(98.89);
    const won = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const listed = new Set((await readList(db, "sapphire"))!.ids);
      const c = await buyer(`free${i}@list.test`, 1);
      const res = (await storeAction(db, c, { action: "welcome-open", requestId: randomUUID() } as never)) as { openingId: string; packId: string };
      expect(res.packId).toBe("sapphire");
      const got = await db.siteCopy.findMany({ where: { ownerId: c.id }, select: { id: true, language: true } });
      expect(got).toHaveLength(1);
      expect(listed.has(got[0].id)).toBe(true);
      expect(won.has(got[0].id)).toBe(false);
      won.add(got[0].id);
      const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: res.openingId } });
      expect((fair.poolVersions as { packId: string }[])[0].packId).toBe("list:sapphire");
      if (i % 4 === 3) await refreshList(db, "sapphire", { force: true });
    }
    const again = await listedCopies(db, "sapphire"), homes = new Set(again.map((c) => c.packId));
    expect([homes.has("sapphire"), homes.has("cobalt")]).toEqual([true, true]); // it still borrows Mystery's cards, now through its list
    expect(again.length).toBeGreaterThan(first.size * 0.6); // nothing was sold back here, so the list follows the stock down a little
    expect(again.some((c) => won.has(c.id))).toBe(false);
    expect(again.every((c) => c.language === "English")).toBe(true);
  }, 60_000);

  // Dec 31 2026: sold-back cheap cards go to Pixel's own pool first, so Sapphire's list shrank from 217 to 170 in half an hour.
  it("a ladder list shares a shared-pool pack's own cards under its Epic cutoff, and never its chases", async () => {
    vi.stubEnv("SITE_LIST_PACKS", "sapphire:on");
    vi.stubEnv("SITE_BLEND_PACKS", "pixel=cobalt|lendmax450");
    const row = (id: string, title: string, priceBits: number) => ({ id, title, priceBits, cardsPerPack: 1, active: true, kind: "pack", sortOrder: 6, itemKinds: ["card"] });
    for (const r of [row("sapphire", "Sapphire Pack", 350), row("pixel", "Pixel Pack", 400)]) await db.sitePack.upsert({ where: { id: r.id }, create: r, update: r });
    await db.siteCopy.deleteMany({ where: { packId: { in: ["sapphire", "pixel", "cobalt"] } } });
    await pool("sapphire", [...spread(110, 110, 228), ...spread(40, 230, 349)]);
    await pool("cobalt", [...spread(50, 350, 520), ...spread(30, 525, 870), ...spread(20, 880, 1900), 3600]);
    const small = (await refreshList(db, "sapphire", { force: true }))!;
    await pool("pixel", [...spread(20, 230, 349), 640, 700, 900, 1200]);
    const more = (await refreshList(db, "sapphire", { force: true }))!;
    expect(more.size).toBeGreaterThan(small.size);
    const shared = (await listedCopies(db, "sapphire")).filter((c) => c.packId === "pixel");
    expect(shared.length).toBeGreaterThan(0);
    expect(Math.max(...shared.map((c) => c.retailBits!))).toBeLessThan(600);
    // A pack that isn't on the ladder keeps its hands off them.
    await refreshList(db, "collector", { force: true });
    expect((await listedCopies(db, "collector")).some((c) => c.packId === "pixel")).toBe(false);
  }, 30_000);
});
