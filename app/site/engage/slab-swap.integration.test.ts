// Daily slab swap (Trevor, Dec 21 2026): permanent slabs traded for different ones once a night, around 2 AM CT.
import { execFileSync } from "node:child_process";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { exactEvPct, retailOf } from "../core/restock.server";
import { syncPermanentSlabs } from "./permanent-slabs.server";
import { reservedCopyIds } from "./spotlight.server";
import { maybeSwapSlabs, planSlabSwap, slabSwapConfig, SWAP_NOTE, swapSlabs, type SwapSlab } from "./slab-swap.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const TWO_AM = new Date("2026-12-22T08:04:00Z"); // 2:04 AM CT
let seed = 1;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe("planSlabSwap", () => {
  const S = (id: string, v: number, packId: string | null = null): SwapSlab => ({ id, v, packId });
  const packs = [{ id: "a", up: 500, down: 1000 }, { id: "b", up: 500, down: 1000 }];
  const any = () => true;
  it("replaces every slab when spares fit, one for one, inside the value window", () => {
    const slabs = [S("a1", 9000, "a"), S("a2", 5000, "a"), S("b1", 4000, "b"), S("s1", 9100), S("s2", 5100), S("s3", 3900), S("s4", 30000)];
    const plan = planSlabSwap(packs, slabs, any, {}, rng, 20_000);
    expect([...plan].every(([from, to]) => from !== to)).toBe(true);
    expect(new Set(plan.values()).size).toBe(3);
    expect([...plan.values()]).not.toContain("s4");
  });
  it("trades slabs between packs when there are no spares", () => {
    const plan = planSlabSwap(packs, [S("a1", 5000, "a"), S("b1", 5200, "b")], any, {}, rng, 5_000);
    expect(Object.fromEntries(plan)).toEqual({ a1: "b1", b1: "a1" });
  });
  it("keeps a slab nothing can replace, and sends out the longest-staying one first", () => {
    const slabs = [S("a1", 5000, "a"), S("a2", 5000, "a"), S("s1", 5000)];
    expect(Object.fromEntries(planSlabSwap(packs, slabs, () => false, {}, rng, 2_000))).toEqual({ a1: "a1", a2: "a2" });
    const held = new Set(planSlabSwap(packs, slabs, any, { a: [["a2"], ["a2"]] }, rng, 5_000).values());
    expect(held).toEqual(new Set(["a1", "s1"]));
  });
  it("brings last night's slab back last", () => {
    const slabs = [S("a1", 5000, "a"), S("old", 5000), S("new", 5400)];
    expect(planSlabSwap(packs, slabs, any, { a: [["old"]] }, rng, 5_000).get("a1")).toBe("new");
  });
  it("reads the config", () => {
    expect(slabSwapConfig({ SITE_SLAB_SWAP: "2" })).toEqual({ hour: 2, dry: false });
    expect(slabSwapConfig({ SITE_SLAB_SWAP: "dry:2" })).toEqual({ hour: 2, dry: true });
    for (const v of [undefined, "off", "25", "x"]) expect(slabSwapConfig({ SITE_SLAB_SWAP: v })).toBeNull();
  });
});

describe.skipIf(!url)("Daily slab swap", () => {
  const env = { ...process.env };
  const PACKS = ["sw-big", "sw-small"];
  const RULES = [{ name: "Common", min: 0 }, { name: "Uncommon", min: 700 }, { name: "Rare", min: 1200 }, { name: "Epic", min: 3000 }, { name: "Legendary", min: 8000 }];
  const MIX = [{ name: "Common", pct: 50, min: 0 }, { name: "Uncommon", pct: 25, min: 700 }, { name: "Rare", pct: 15, min: 1200 }, { name: "Epic", pct: 8, min: 3000 }, { name: "Legendary", pct: 2, min: 8000 }];
  let n = 0;
  const copy = (status: string, retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => {
    const k = `sw-${++n}`;
    return db.siteCopy.create({ data: { receiptKey: k, printingKey: k, title: `Card ${k}`, game: "pokemon", setName: "Test Set", number: `${n}/200`, name: `Card ${k}`, finish: "Holofoil", language: "English", condition: "Near Mint", lookKey: k, faceKey: k, status, retailBits: retail, image: "https://example.test/c.jpg", ...extra } });
  };
  const slab = (retail: number, extra: Partial<Prisma.SiteCopyUncheckedCreateInput> = {}) => copy("DRAFT", retail, { kind: "slab", condition: "PSA 10", videoReadyAt: new Date(), ...extra });
  const slabsIn = async (packId: string) => (await db.siteCopy.findMany({ where: { packId, status: "POOLED", kind: "slab" } })).map((c) => c.id).sort();
  const ev = async (id: string) => { const pool = await db.siteCopy.findMany({ where: { packId: id, status: "POOLED" } }); return exactEvPct(await db.sitePack.findUniqueOrThrow({ where: { id } }), pool, (await retailOf(db, pool)).map((v) => v ?? 0))!; };
  const wipe = async () => {
    await db.siteCopyEvent.deleteMany(); await db.siteRestock.deleteMany(); await db.siteCopy.deleteMany();
    await db.siteEvent.deleteMany({ where: { kind: "slab_invasion" } });
    await db.appValue.deleteMany({ where: { key: { startsWith: "site:" } } });
    await db.sitePack.deleteMany({ where: { id: { in: PACKS } } });
  };
  beforeAll(() => { execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" }); });
  beforeEach(async () => {
    await wipe();
    await db.sitePack.updateMany({ data: { active: false, autoDrafts: false } });
    for (const [id, price, low] of [["sw-big", 1000, 665], ["sw-small", 900, 558]] as const) {
      await db.sitePack.create({ data: { id, title: id, priceBits: price, cardsPerPack: 1, active: true, kind: "pack", targetEvPct: 97, evBandPct: 2, autoDrafts: true, tierMix: MIX as never, topTierMin: 8000, tierRules: RULES as never } });
      for (let i = 0; i < 186; i++) await copy("POOLED", low, { packId: id });
      for (let i = 0; i < 14; i++) await copy("POOLED", 4000 + i * 100, { packId: id });
    }
    process.env.SITE_PERMANENT_SLABS = "sw-big=3,sw-small=2";
    process.env.SITE_SLAB_SWAP = "2";
    delete process.env.SITE_BLEND_PACKS; delete process.env.SITE_BOX_HUNT;
    for (const v of [5000, 4900, 4800, 4700, 4600]) await slab(v);
    await syncPermanentSlabs(db, TWO_AM);
  });
  afterAll(async () => { await wipe(); process.env = env; await db.$disconnect(); });

  it("swaps every slab once a night: same counts, EV held, one published version, no Pack Restocked message", async () => {
    for (const v of [5050, 4850, 4750, 4650, 4550]) await slab(v);
    const was = { big: await slabsIn("sw-big"), small: await slabsIn("sw-small"), ev: await ev("sw-big") };
    expect([was.big.length, was.small.length]).toEqual([3, 2]);
    expect(await maybeSwapSlabs(db, new Date("2026-12-22T06:30:00Z"))).toBeNull(); // 12:30 AM
    expect(await maybeSwapSlabs(db, TWO_AM)).toMatchObject({ skipped: [] });
    const now = { big: await slabsIn("sw-big"), small: await slabsIn("sw-small") };
    expect([now.big.length, now.small.length]).toEqual([3, 2]);
    expect(now.big.filter((x) => was.big.includes(x))).toEqual([]);
    expect(now.small.filter((x) => was.small.includes(x))).toEqual([]);
    expect(Math.abs((await ev("sw-big")) - was.ev)).toBeLessThanOrEqual(1.05);
    const versions = await db.siteRestock.findMany({ where: { note: SWAP_NOTE, status: "LIVE" } });
    expect(versions.map((v) => [v.packId, v.auto]).sort()).toEqual([["sw-big", true], ["sw-small", true]]);
    expect(versions.find((v) => v.packId === "sw-big")!.poolIds).toEqual(expect.arrayContaining(now.big));
    expect(await db.siteCopy.count({ where: { kind: "slab", status: "DRAFT", packId: null } })).toBe(5);
    // Once a day, then again the next night.
    expect(await maybeSwapSlabs(db, new Date(TWO_AM.getTime() + 600_000))).toBeNull();
    expect(await maybeSwapSlabs(db, new Date(TWO_AM.getTime() + 24 * 3_600_000))).not.toBeNull();
    expect((await slabsIn("sw-big")).filter((x) => now.big.includes(x))).toEqual([]);
  });

  it("leaves pulled slabs and a scheduled chase's slab alone, and doesn't run during a Slab Invasion", async () => {
    const chase = await slab(4950);
    process.env.SITE_BOX_HUNT = JSON.stringify([{ id: "c", packId: "sw-big", copyIds: [chase.id], startsAt: "2026-12-23T00:00:00Z", endsAt: "2026-12-23T02:00:00Z" }]);
    expect(reservedCopyIds(TWO_AM).has(chase.id)).toBe(true);
    const pulled = (await slabsIn("sw-big"))[0];
    await db.siteCopy.update({ where: { id: pulled }, data: { status: "VAULTED", packId: null } });
    await swapSlabs(db, TWO_AM);
    await syncPermanentSlabs(db, TWO_AM);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: chase.id } })).status).toBe("DRAFT");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: pulled } })).status).toBe("VAULTED");
    await db.siteEvent.create({ data: { title: "Slab Invasion", kind: "slab_invasion", multiplier: 1, packId: "sw-big", createdBy: "test", startsAt: new Date(TWO_AM.getTime() - 60_000), endsAt: new Date(TWO_AM.getTime() + 60_000) } as never });
    expect(await maybeSwapSlabs(db, TWO_AM)).toBeNull();
  });

  it("dry run writes nothing", async () => {
    await slab(5050);
    const was = await slabsIn("sw-big");
    await swapSlabs(db, TWO_AM, true);
    expect(await slabsIn("sw-big")).toEqual(was);
    expect(await db.siteRestock.count({ where: { note: SWAP_NOTE } })).toBe(0);
  });

  it("frees slabs staged for the off-shelf Slab Pack", async () => {
    await db.sitePack.upsert({ where: { id: "slab" }, create: { id: "slab", title: "Slab Pack", priceBits: 3500, cardsPerPack: 1, active: false, kind: "pack", itemKinds: ["slab"] }, update: { active: false, itemKinds: ["slab"] } });
    const r = await db.siteRestock.create({ data: { packId: "slab", status: "STAGED" } as never });
    const s = await slab(1500, { restockId: r.id });
    await syncPermanentSlabs(db, TWO_AM);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ status: "DRAFT", restockId: null });
  });
});
