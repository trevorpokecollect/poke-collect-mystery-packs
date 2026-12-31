// Permanent slabs (Trevor, Dec 21 2026): a set number of Epic-or-better graded slabs always in the regular packs.
import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { allowedKinds, blendRebalanceEv, CHASE_LOCK, chaseEvPts, exactEvPct, refreshEvBoost, reshufflePack, retailOf, routeCard, runAutoRestock, poolStates, publishRestock, SLAB_ALWAYS, stageRestock, unstageRestock } from "../core/restock.server";
import { rotatePools } from "../core/rotation.server";
import { freeSpinKind } from "../promos/welcome-pack.server";
import { returnSlabs, syncSlabInvasion } from "./slab-invasion.server";
import { permanentSlabConfig, planPermanentSlabs, planTrim, syncPermanentSlabs, type PlanCard } from "./permanent-slabs.server";
import { swapSlabs } from "./slab-swap.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const NOW = new Date("2026-12-21T21:00:00Z");
const EVENT = { startsAt: new Date("2026-12-23T02:00:00Z"), endsAt: new Date("2026-12-23T04:00:00Z") };
let n = 0;
async function copy(status: string, retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) {
  const k = `ps-${++n}`;
  return db.siteCopy.create({ data: {
    receiptKey: k, printingKey: k, title: `Card ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Card ${k}`,
    finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status, retailBits: retail, image: "https://example.test/c.jpg", ...extra,
  } });
}
const slab = (retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => copy("DRAFT", retail, { kind: "slab", condition: "PSA 10", videoReadyAt: new Date(), ...extra });
const get = (id: string) => db.siteCopy.findUniqueOrThrow({ where: { id } });
const slabsIn = (packId: string) => db.siteCopy.findMany({ where: { packId, status: "POOLED", kind: "slab" }, orderBy: { retailBits: "desc" } });
const packRow = (id: string) => db.sitePack.findUniqueOrThrow({ where: { id } });
async function ev(id: string) {
  const pool = await db.siteCopy.findMany({ where: { packId: id, status: "POOLED" } });
  return exactEvPct(await packRow(id), pool, (await retailOf(db, pool)).map((v) => v ?? 0))!;
}
const MIX = [{ name: "Common", pct: 50, min: 0 }, { name: "Uncommon", pct: 25, min: 700 }, { name: "Rare", pct: 15, min: 1200 }, { name: "Epic", pct: 8, min: 3000 }, { name: "Legendary", pct: 2, min: 8000 }];
const RULES = [{ name: "Common", min: 0 }, { name: "Uncommon", min: 700 }, { name: "Rare", min: 1200 }, { name: "Epic", min: 3000 }, { name: "Legendary", min: 8000 }];
const PACKS = ["ps-big", "ps-small", "ps-blend"];
const base = (id: string, priceBits: number) => ({ id, title: id, priceBits, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: 97, evBandPct: 2, autoDrafts: true, tierMix: MIX as never, topTierMin: 8000, tierRules: RULES as never });

describe("planPermanentSlabs", () => {
  const c = (id: string, v: number, kind = "card", language = "English"): PlanCard => ({ id, v, printingKey: id, kind, language });
  const evOf = (cards: PlanCard[]) => (cards.reduce((a, x) => a + x.v, 0) / (cards.length * 1000)) * 100;
  it("adds while EV has room, then swaps for the closest single", () => {
    const pool = [...Array.from({ length: 98 }, (_, i) => c(`p${i}`, 800)), c("hitA", 5000), c("hitB", 5600)];
    const plan = planPermanentSlabs(pool, [c("s1", 5500, "slab"), c("s2", 5400, "slab")], 5, 94, evOf); // 89% before
    expect(plan.adds).toEqual(["s1"]);
    expect(plan.swaps).toEqual([{ add: "s2", remove: "hitB" }]);
    expect(plan.evAfter!).toBeLessThanOrEqual(94);
  });
  it("never goes over the cap and stops at the wanted number", () => {
    const pool = Array.from({ length: 100 }, (_, i) => c(`p${i}`, 980));
    expect(planPermanentSlabs(pool, [c("s1", 5000, "slab")], 1, 98.6, evOf)).toMatchObject({ adds: [], swaps: [] });
    expect(planPermanentSlabs(pool, [c("s1", 1500, "slab"), c("s2", 1500, "slab")], 1, 110, evOf).adds).toEqual(["s1"]);
  });
  it("left-over slabs leave biggest first and stop at the cap", () => {
    const pool = [...Array.from({ length: 90 }, (_, i) => c(`p${i}`, 1000)), ...Array.from({ length: 10 }, (_, i) => c(`s${i}`, 500 + i * 10, "slab"))];
    const extras = pool.filter((x) => x.kind === "slab");
    expect(planTrim(pool, extras, 10, 200, evOf)).toHaveLength(10);
    expect(planTrim(pool, extras, 4, 200, evOf)).toEqual(["s9", "s8", "s7", "s6"]);
    const some = planTrim(pool, extras, 10, 97.6, evOf);
    expect(some.length).toBeGreaterThanOrEqual(3);
    expect(some.length).toBeLessThan(10);
    expect(evOf(pool.filter((x) => !some.includes(x.id)))!).toBeLessThanOrEqual(97.6);
    expect(planTrim(pool, extras, 10, 95, evOf)).toEqual([]);
  });
  it("reads the config, dry run included", () => {
    expect(permanentSlabConfig({ SITE_PERMANENT_SLABS: "dry:grail=13, gold=10,x=0,bad" })).toEqual({ dry: true, counts: new Map([["grail", 13], ["gold", 10]]), hand: new Set() });
    expect(permanentSlabConfig({ SITE_PERMANENT_SLABS: "gold=17,pixel=11:hand" })).toEqual({ dry: false, counts: new Map([["gold", 17], ["pixel", 11]]), hand: new Set(["pixel"]) });
    expect(permanentSlabConfig({}).counts.size).toBe(0);
  });
});

describe.skipIf(!url)("Permanent slabs", () => {
  const env = { ...process.env };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  const wipe = async () => {
    await db.siteCopyEvent.deleteMany(); await db.siteRestock.deleteMany(); await db.siteCopy.deleteMany();
    await db.siteEvent.deleteMany({ where: { kind: "slab_invasion" } });
    await db.appValue.deleteMany({ where: { OR: [{ key: { startsWith: "cardbit-site:" } }, { key: { startsWith: "site:" } }] } });
    await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
  };
  beforeEach(async () => {
    await wipe();
    await db.sitePack.updateMany({ data: { active: false, autoDrafts: false } });
    await db.sitePack.createMany({ data: [base("ps-big", 1000), base("ps-small", 900)] });
    // About 97.6% EV each: no room to add a hit, so slabs must swap in.
    for (const id of ["ps-big", "ps-small"]) {
      for (let i = 0; i < 186; i++) await copy("POOLED", id === "ps-big" ? 665 : 558, { packId: id });
      for (let i = 0; i < 12; i++) await copy("POOLED", 4000 + i * 100, { packId: id });
      for (let i = 0; i < 2; i++) await copy("POOLED", 8500, { packId: id });
    }
    process.env.SITE_PERMANENT_SLABS = "ps-big=3,ps-small=2";
    delete process.env.SITE_BLEND_PACKS;
  });
  afterAll(async () => { await wipe(); process.env = env; await db.$disconnect(); });

  it("tops each pack up to its number with Epic+ slabs, EV in band, singles held in Drafts", async () => {
    const good = [await slab(9000), await slab(5000), await slab(4800), await slab(4500), await slab(4200)];
    const low = await slab(1500); // under Epic
    const noVideo = await slab(8800, { videoReadyAt: null });
    const before = await ev("ps-big");
    const run = await syncPermanentSlabs(db, NOW);
    expect(run.packs.map((p) => [p.packId, p.adds + p.swaps])).toEqual([["ps-big", 3], ["ps-small", 2]]);
    expect((await slabsIn("ps-big")).map((c) => c.id)).toEqual(good.slice(0, 3).map((c) => c.id));
    expect(await slabsIn("ps-small")).toHaveLength(2);
    expect((await get(low.id)).status).toBe("DRAFT");
    expect((await get(noVideo.id)).status).toBe("DRAFT");
    expect(await ev("ps-big")).toBeLessThanOrEqual(98.89);
    expect(Math.abs((await ev("ps-big")) - before)).toBeLessThan(3);
    const out = await db.siteCopy.findMany({ where: { kind: "card", status: { not: "POOLED" } } });
    expect(out.length).toBe(run.packs.reduce((a, p) => a + p.swaps, 0));
    expect(out.every((c) => c.status === "DRAFT")).toBe(true);
    expect((await packRow("ps-big")).itemKinds).toEqual(["card", SLAB_ALWAYS]);
    expect(allowedKinds(await packRow("ps-big"))).toEqual(["card", "slab"]);
    // A second run changes nothing.
    expect((await syncPermanentSlabs(db, NOW)).packs).toEqual([]);
    // A pulled slab is replaced.
    await db.siteCopy.update({ where: { id: good[0].id }, data: { status: "VAULTED", packId: null } });
    const more = await slab(4600);
    await syncPermanentSlabs(db, NOW);
    expect(await get(more.id)).toMatchObject({ status: "POOLED", packId: "ps-big" });
  });

  it("a :hand pack may hold slabs, but the clock puts none in and takes none out", async () => {
    process.env.SITE_PERMANENT_SLABS = "ps-big=3:hand,ps-small=2";
    const mine = await slab(4500);
    for (const v of [5000, 4800, 4600, 4400]) await slab(v);
    await syncPermanentSlabs(db, NOW);
    expect(await slabsIn("ps-big")).toHaveLength(0);
    expect(await slabsIn("ps-small")).toHaveLength(2);
    expect((await packRow("ps-big")).itemKinds).toEqual(["card", SLAB_ALWAYS]);
    await db.siteCopy.update({ where: { id: mine.id }, data: { status: "POOLED", packId: "ps-big" } });
    await syncPermanentSlabs(db, NOW);
    expect((await slabsIn("ps-big")).map((c) => c.id)).toEqual([mine.id]);
  });

  it("slabs a Slab Invasion left behind go back in batches that keep EV in band", async () => {
    for (const v of [5000, 4800, 4500]) await slab(v);
    await syncPermanentSlabs(db, NOW);
    const own = (await slabsIn("ps-big")).map((c) => c.id).sort();
    // 40 cheap slabs whose exit in one go would push EV over the band.
    const cheap = [];
    for (let i = 0; i < 40; i++) cheap.push(await slab(300 + i * 5, { status: "POOLED", packId: "ps-big" }));
    // EV back up to the top of the band with a few more hits.
    while ((await ev("ps-big")) < 97) await copy("POOLED", 2000, { packId: "ps-big" });
    const without = await db.siteCopy.findMany({ where: { packId: "ps-big", status: "POOLED", id: { notIn: cheap.map((c) => c.id) } } });
    expect(exactEvPct(await packRow("ps-big"), without, without.map((c) => c.retailBits ?? 0))!).toBeGreaterThan(98.89);
    // The event's own clean-up is refused and must not leave them staged.
    await expect(returnSlabs(db, "ps-big", new Set(own))).rejects.toThrow();
    expect(await db.siteCopy.count({ where: { packId: "ps-big", restockId: { not: null } } })).toBe(0);
    // Slabs staff staged to leave are not released; ones an older clean-up left staged are.
    await stageRestock(db, "staff", "ps-big", cheap.map((c) => c.id), "remove");
    await syncPermanentSlabs(db, NOW);
    expect(await slabsIn("ps-big")).toHaveLength(43);
    await unstageRestock(db, "staff", cheap.map((c) => c.id));
    await stageRestock(db, "auto:slab-invasion", "ps-big", cheap.map((c) => c.id), "remove");
    await syncPermanentSlabs(db, NOW);
    const mid = await slabsIn("ps-big");
    expect(mid.length).toBeLessThan(43);
    expect(mid.length).toBeGreaterThan(3);
    expect(await ev("ps-big")).toBeLessThanOrEqual(98.89);
    // Cheaper cards arrive: the rest leave, the pack's own slabs stay.
    for (let i = 0; i < 60; i++) await copy("POOLED", 400, { packId: "ps-big" });
    await syncPermanentSlabs(db, NOW);
    expect((await slabsIn("ps-big")).map((c) => c.id).sort()).toEqual(own);
    expect((await get(cheap[0].id)).status).toBe("DRAFT");
  });

  it("a live Limited Chase's EV room is not spent on slabs", async () => {
    // The chase lifts the band by about 2.5 points; the slabs must still swap in, not add on top (the pool guard refuses that).
    const chase = await copy("POOLED", 6000, { packId: "ps-big", restockId: CHASE_LOCK + "test" });
    for (const v of [5000, 4800, 4500]) await slab(v);
    await refreshEvBoost(db, true);
    expect(chaseEvPts({ id: "ps-big" })).toBeGreaterThan(2);
    const run = await syncPermanentSlabs(db, NOW);
    expect(run.packs.find((p) => p.packId === "ps-big")).toMatchObject({ adds: 0, swaps: 3 });
    expect(await slabsIn("ps-big")).toHaveLength(3);
    expect(await get(chase.id)).toMatchObject({ status: "POOLED", packId: "ps-big" });
    // Once the chase ends the pack is inside its normal band.
    await db.siteCopy.update({ where: { id: chase.id }, data: { status: "DRAFT", packId: null, restockId: null } });
    await refreshEvBoost(db, true);
    expect(await ev("ps-big")).toBeLessThanOrEqual(98.89);
  });

  it("a top card staff put in by hand is never traded for a Mythic slab; an automatic one still is", async () => {
    const M6 = [...MIX.slice(0, 4), { name: "Legendary", pct: 1.5, min: 8000 }, { name: "Mythic", pct: 0.5, min: 14000 }];
    await db.sitePack.update({ where: { id: "ps-big" }, data: { tierMix: M6 as never, topTierMin: 14000, tierRules: [...RULES, { name: "Mythic", min: 14000 }] as never } });
    process.env.SITE_PERMANENT_SLABS = "ps-big=1";
    // Room for one Mythic: a few hits leave first.
    const hits = await db.siteCopy.findMany({ where: { packId: "ps-big", retailBits: { in: [8500, 4000, 4100] } }, orderBy: { retailBits: "desc" } });
    await db.siteCopy.updateMany({ where: { id: { in: hits.slice(1).map((c) => c.id) } }, data: { status: "VAULTED", packId: null } });
    const top = await copy("DRAFT", 14500);
    await stageRestock(db, "cardbroker:staff@example.test", "ps-big", [top.id], "add");
    await publishRestock(db, "cardbroker:staff@example.test", "ps-big");
    const big = await slab(14600);
    expect((await syncPermanentSlabs(db, NOW)).packs.every((p) => !p.mythic)).toBe(true);
    expect(await get(top.id)).toMatchObject({ status: "POOLED", packId: "ps-big" });
    expect((await get(big.id)).status).toBe("DRAFT");
    // Back in after a chase held it out: still the staff pick.
    await db.siteCopyEvent.create({ data: { copyId: top.id, fromStatus: "DRAFT", toStatus: "POOLED", actor: "system:spotlight", reason: "restock v9: back in ps-big after Chase" } });
    await syncPermanentSlabs(db, NOW);
    expect((await get(top.id)).status).toBe("POOLED");
    // The same card put in by the automatic refill gives way to the slab, as before.
    await db.siteCopyEvent.updateMany({ where: { copyId: top.id, actor: { startsWith: "cardbroker" } }, data: { actor: "auto-restock" } });
    expect((await syncPermanentSlabs(db, NOW)).packs).toMatchObject([{ packId: "ps-big", mythic: big.id }]);
    expect((await get(top.id)).status).toBe("DRAFT");
    // A Mythic slab staff put in by hand stays through the nightly swap too.
    await db.siteCopyEvent.create({ data: { copyId: big.id, fromStatus: "DRAFT", toStatus: "POOLED", actor: "staff:staff@example.test", reason: "restock v10: added to ps-big pool" } });
    const spare = await slab(14550);
    await swapSlabs(db, NOW);
    expect((await get(big.id)).packId).toBe("ps-big");
    await db.siteCopyEvent.updateMany({ where: { copyId: big.id, actor: { startsWith: "staff:" } }, data: { actor: "auto:permanent-slabs" } });
    await swapSlabs(db, NOW);
    expect((await get(spare.id)).packId).toBe("ps-big");
  });

  it("dry run writes nothing", async () => {
    process.env.SITE_PERMANENT_SLABS = "dry:ps-big=3";
    const s = await slab(5000);
    const run = await syncPermanentSlabs(db, NOW);
    expect(run.packs[0]).toMatchObject({ packId: "ps-big", note: expect.stringContaining("5000") });
    expect((await get(s.id)).status).toBe("DRAFT");
    expect((await packRow("ps-big")).itemKinds).toBeNull();
    expect(await db.siteRestock.count({ where: { packId: "ps-big" } })).toBe(0);
  });

  it("automatic restock and Reshuffle neither add slabs nor take the permanent ones out", async () => {
    for (const v of [5000, 4800, 4500, 4400, 4300]) await slab(v);
    await syncPermanentSlabs(db, NOW);
    const mine = (await slabsIn("ps-big")).map((c) => c.id);
    const extra = [await slab(4000, { createdAt: new Date(0) }), await slab(3500, { createdAt: new Date(0) })];
    expect(routeCard(4000, extra[0], (await poolStates(db)).values())).toBeNull();
    await db.siteCopy.updateMany({ where: { id: { in: (await db.siteCopy.findMany({ where: { packId: "ps-big", kind: "card" }, take: 40, orderBy: { retailBits: "asc" } })).map((c) => c.id) } }, data: { status: "VAULTED", packId: null } }); // EV shoots up
    await reshufflePack(db, "auto-rebalance", "ps-big", true).catch(() => null);
    await runAutoRestock(db, { force: true, now: new Date() });
    expect((await slabsIn("ps-big")).map((c) => c.id).sort()).toEqual([...mine].sort());
    for (const x of extra) expect((await get(x.id)).packId).toBeNull();
  });

  it("a Fresh Shuffle deals the singles around the slabs and keeps each pack's EV", async () => {
    for (const v of [9000, 8800, 8600, 5000, 4800]) await slab(v);
    await syncPermanentSlabs(db, NOW);
    for (let i = 0; i < 60; i++) { await copy("FOR_SALE", 640 + i, { createdAt: new Date(0) }); }
    const mine = { big: (await slabsIn("ps-big")).map((c) => c.id), small: (await slabsIn("ps-small")).map((c) => c.id) };
    expect(mine.big.length).toBe(3);
    const before = await ev("ps-big");
    expect(await rotatePools(db, "auto-shuffle", true, new Date())).toMatchObject({ applied: true });
    expect((await slabsIn("ps-big")).map((c) => c.id)).toEqual(mine.big);
    expect((await slabsIn("ps-small")).map((c) => c.id)).toEqual(mine.small);
    expect(await ev("ps-big")).toBeLessThanOrEqual(99);
    expect(Math.abs((await ev("ps-big")) - before)).toBeLessThan(2.5);
  });

  it("a Slab Invasion adds more, then leaves the permanent ones (and tops up to the number) when it ends", async () => {
    const mine = [await slab(5000), await slab(4900), await slab(4800)];
    process.env.SITE_PERMANENT_SLABS = "ps-big=4";
    await syncPermanentSlabs(db, NOW);
    expect(await slabsIn("ps-big")).toHaveLength(3);
    for (const v of [4700, 4600, 4500, 4400, 1600]) await slab(v);
    await db.siteEvent.create({ data: { title: "Slab Invasion", kind: "slab_invasion", multiplier: 1, packId: "ps-big", createdBy: "test", ...EVENT } as never });
    const during = new Date(EVENT.startsAt.getTime() + 60_000);
    await syncSlabInvasion(db, during);
    expect((await packRow("ps-big")).itemKinds).toEqual(["card", SLAB_ALWAYS, "slab"]);
    expect((await slabsIn("ps-big")).length).toBeGreaterThan(4);
    expect(await syncPermanentSlabs(db, during)).toMatchObject({ skipped: "slab invasion" });
    const after = new Date(EVENT.endsAt.getTime() + 60_000);
    await syncSlabInvasion(db, after);
    const left = await slabsIn("ps-big");
    expect(left).toHaveLength(4);
    for (const m of mine) expect(left.map((c) => c.id)).toContain(m.id);
    expect((await packRow("ps-big")).itemKinds).toEqual(["card", SLAB_ALWAYS]);
  });

  it("frees the off-shelf Slab Pack, and a pack taken off the list gives its slabs back", async () => {
    await db.sitePack.upsert({ where: { id: "slab" }, create: { ...base("slab", 3500), active: false, itemKinds: ["slab"] }, update: { active: false, autoDrafts: true, itemKinds: ["slab"] } });
    const s = await copy("POOLED", 5000, { kind: "slab", condition: "PSA 9", videoReadyAt: new Date(), packId: "slab" });
    await syncPermanentSlabs(db, NOW);
    expect((await packRow("slab")).autoDrafts).toBe(false);
    expect((await get(s.id)).packId).toBe("ps-big");
    process.env.SITE_PERMANENT_SLABS = "ps-small=2";
    await syncPermanentSlabs(db, NOW);
    expect((await get(s.id)).packId).not.toBe("ps-big");
    expect((await packRow("ps-big")).itemKinds).toEqual(["card"]);
  });

  it("the free pack spin still includes the pack", async () => {
    expect(freeSpinKind({ id: "ps-big", active: true, priceBits: 1000, itemKinds: ["card", SLAB_ALWAYS] }, new Map())).toBe(true);
    expect(freeSpinKind({ id: "ps-big", active: true, priceBits: 1000, itemKinds: ["card", "slab"] }, new Map())).toBe(false);
  });

  it("a shared-pool pack swaps English slabs for its own chases and its union EV stays put", async () => {
    process.env.SITE_BLEND_PACKS = "ps-blend=ps-big|jp40|min500";
    process.env.SITE_PERMANENT_SLABS = "ps-blend=2";
    await db.sitePack.create({ data: { ...base("ps-blend", 1000), targetEvPct: null, autoDrafts: false } });
    for (let i = 0; i < 4; i++) await copy("POOLED", 5000, { packId: "ps-blend" });
    const jp = await slab(5200, { language: "Japanese" });
    const en = [await slab(5100), await slab(4900)];
    const before = (await blendRebalanceEv(db, await packRow("ps-blend")))!.evPct;
    await syncPermanentSlabs(db, NOW);
    const got = await slabsIn("ps-blend");
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((c) => en.some((e) => e.id === c.id))).toBe(true);
    expect((await get(jp.id)).status).toBe("DRAFT");
    expect((await blendRebalanceEv(db, await packRow("ps-blend")))!.evPct).toBeLessThanOrEqual(Math.max(before, 98.89));
  });
});
