// Booster Mystery Box (Trevor, Dec 8 2026): five different sealed booster packs per box, 4,000 Cardbits.
// Only single booster packs (sealed type) can join its pool; a box never holds two of the same product.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { postLedger } from "../core/ledger.server";
import { receiveSiteIntake } from "../core/stock.server";
import { capPlanCopies, ceilingFor, evBand, loopMarginMin, targetEvMax, pickMythicRefill, MAX_COPIES_PER_POOL, allowedKinds, boosterOnly, copyCap, copiesFullReason, interleaveSameValue, isBoosterPackType, kindOk, planRebalance, rebalanceCard, removedTo, routeCard, ruleBreak, stageRestock, type PoolState } from "../core/restock.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { storeAction, storeState } from "./store.server";
import { listSealedProducts } from "../core/stock-desk.server";

describe("Mythic refill (Trevor, Dec 9 2026)", () => {
  const pack = { id: "x-box", cardsPerPack: 5, priceBits: 3750, targetEvPct: 98, evBandPct: 3, itemKinds: ["booster"], languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, conditions: null, kind: "pack", style: "box" } as never;
  const sealed = (id: string) => ({ id, kind: "sealed", sealedType: "Booster Pack", language: "English", era: "Vintage", setName: "Set", condition: "Sealed", printingKey: id }) as never;
  it("adds the cheapest Mythic that keeps EV under the ceiling", () => {
    // 2,940 packs worth 2,271,150: EV ≈ 103%. A 40,000 pack lifts it ~1.8 points; an 85,000 one ~3.9 (over the box's ≈105.6% ceiling).
    const st = { pack, cards: 2940, retail: 2_271_150 };
    const pick = pickMythicRefill(st, [{ c: sealed("tr1st"), v: 85_000 }, { c: sealed("gen"), v: 40_000 }]);
    expect((pick?.c as { id: string } | undefined)?.id).toBe("gen");
    expect(pickMythicRefill({ ...st, retail: 2_320_000 }, [{ c: sealed("tr1st"), v: 85_000 }])).toBeNull();
  });
  it("alternates vintage and modern, cheapest first within the era", () => {
    const st = { pack, cards: 2940, retail: 2_100_000 };
    const gen = { ...(sealed("gen") as object), era: "Modern", setName: "Generations" } as never;
    const gym = { ...(sealed("gym") as object), era: "Vintage", setName: "Gym Heroes" } as never;
    const fossil = { ...(sealed("fossil") as object), era: "Vintage", setName: "Fossil" } as never;
    const c = [{ c: gen, v: 40_343 }, { c: fossil, v: 37_364 }, { c: gym, v: 29_995 }];
    expect((pickMythicRefill(st, c, "Vintage")?.c as { id: string }).id).toBe("gym");
    expect((pickMythicRefill(st, c, "Modern")?.c as { id: string }).id).toBe("gen");
  });
});

describe("booster-only pools", () => {
  const pack = { itemKinds: ["booster"], languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null };
  const sealed = (sealedType: string) => ({ kind: "sealed", sealedType, language: "English", era: "Modern", setName: "Set" });
  it("takes single booster packs only", () => {
    expect(allowedKinds(pack)).toEqual(["sealed"]);
    expect(boosterOnly(pack)).toBe(true);
    for (const t of ["Booster Pack", "Sleeved Booster Pack", "booster pack", "Booster", "Pack"]) expect(isBoosterPackType(t)).toBe(true);
    for (const t of ["Booster Box", "Booster Bundle", "Elite Trainer Box", "Booster Display Box", "3 Pack Blister", "Booster Pack Case", "Tin", null, ""])
      expect(isBoosterPackType(t)).toBe(false);
    expect(kindOk(pack, sealed("Booster Pack"))).toBe(true);
    expect(kindOk(pack, sealed("Elite Trainer Box"))).toBe(false);
    expect(kindOk(pack, { kind: "card" })).toBe(false);
    expect(kindOk(pack, { kind: "slab" })).toBe(false);
    expect(ruleBreak(pack, sealed("Booster Box"), 500)).toMatch(/single booster packs only/);
    expect(ruleBreak(pack, sealed("Booster Pack"), 500)).toBeNull();
    // a pack that lists "sealed" keeps taking every sealed type (Holiday Mystery Box)
    expect(kindOk({ itemKinds: ["slab", "sealed", "card"] }, sealed("Elite Trainer Box"))).toBe(true);
  });
  it("has no copy cap for sealed-only boxes (Trevor, Dec 8 2026); every other pool keeps 5", () => {
    expect(copyCap(pack)).toBe(Infinity);
    expect(copyCap({ itemKinds: ["sealed"] })).toBe(Infinity);
    expect(copyCap({ itemKinds: ["slab", "sealed", "card"] })).toBe(MAX_COPIES_PER_POOL);
    expect(copyCap({ itemKinds: ["slab"] })).toBe(MAX_COPIES_PER_POOL);
    expect(copyCap({ itemKinds: null })).toBe(MAX_COPIES_PER_POOL);
  });
  it("lets sealed boxes run to 104% EV with a 5% loop margin; other packs keep 98% / 11% (Trevor, Dec 10 2026)", () => {
    const box = { itemKinds: ["booster"], targetEvPct: 104, evBandPct: 3 };
    expect(loopMarginMin(box)).toBe(5);
    expect(targetEvMax(box)).toBe(104);
    expect(ceilingFor(box)).toBeCloseTo(105.56, 1);
    expect(evBand(box)).toMatchObject({ aim: 104, lo: 101 });
    const card = { itemKinds: null, targetEvPct: 104, evBandPct: 3 };
    expect(loopMarginMin(card)).toBe(11);
    expect(targetEvMax(card)).toBe(98);
    expect(ceilingFor(card)).toBeCloseTo(98.89, 1);
    expect(evBand(card)!.aim).toBe(98);
  });
  it("never lets the EV fix or Reshuffle add a Mythic-value pack; only the Mythic refill does (Dec 10 2026)", () => {
    const box = { itemKinds: ["booster"], languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, targetEvPct: 104, evBandPct: 3, cardsPerPack: 5, priceBits: 3750, minTopPer100: null, tierRules: null, tierMix: [1, 2, 3, 4, 5, 6], topTierMin: 20000 };
    const row = (id: string, key: string, v: number) => rebalanceCard({ id, printingKey: key, language: "English", era: "Modern", setName: "S", condition: "Sealed", kind: "sealed", sealedType: "Booster Pack", videoReadyAt: null }, v);
    const pool = Array.from({ length: 60 }, (_, i) => row("c" + i, "cheap" + (i % 6), 700));
    const drafts = [row("tr", "tr1st", 84_618), row("gym", "gym", 29_995), ...Array.from({ length: 30 }, (_, i) => row("e" + i, "epic" + (i % 5), 1400))];
    const r = planRebalance(box, pool, drafts, { allowRemove: true });
    expect(r.adds.map((c) => c.key)).not.toContain("tr1st");
    expect(r.adds.map((c) => c.key)).not.toContain("gym");
    expect(r.adds.length).toBeGreaterThan(0);
  });
  it("Auto-Pick routing never adds a Mythic-value pack either (Dec 16 2026: Legendary Treasures went in beside the box's Mythic)", () => {
    const box = { id: "booster-box", kind: "pack", itemKinds: ["booster"], languages: null, eras: null, conditions: null, minValueBits: null, maxValueBits: null, typeCaps: null, targetEvPct: 102, evBandPct: 1, cardsPerPack: 5, priceBits: 3750, minTopPer100: null, tierRules: null, tierMix: [1, 2, 3, 4, 5, 6], topTierMin: 20000, limitedUntil: null, limitedEnds: false };
    const st = { pack: box, cards: 3000, retail: Math.round((3000 * 3750 * 1.0) / 5), top: 1, topTier: "Mythic" } as unknown as PoolState;
    const card = { printingKey: "lt", language: "English", era: "Vintage", setName: "Legendary Treasures", condition: "Sealed", kind: "sealed", sealedType: "Booster Pack" };
    expect(routeCard(55_495, card, [st])).toBeNull();
    expect(routeCard(55_495, card, [st], { build: true })).toBeNull();
  });
  it("holds at most 2 of any sealed product over $50 in a sealed-only box (Trevor, Dec 10 2026)", () => {
    expect(copyCap(pack, 5000)).toBe(Infinity);
    expect(copyCap(pack, 5001)).toBe(2);
    expect(copyCap(pack, 10_245)).toBe(2);
    expect(copyCap({ itemKinds: null }, 10_245)).toBe(MAX_COPIES_PER_POOL);
    const box = { itemKinds: ["booster"], languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, targetEvPct: 98, evBandPct: 3, cardsPerPack: 5, priceBits: 4155, minTopPer100: null, tierRules: null };
    const row = (id: string, key: string, v: number) => rebalanceCard({ id, printingKey: key, language: "English", era: "Modern", setName: "S", condition: "Sealed", kind: "sealed", sealedType: "Booster Pack", videoReadyAt: null }, v);
    // pool holds 4 Roaring Skies: a Reshuffle takes 2 out; drafts never add a 3rd
    const pool = [...Array.from({ length: 4 }, (_, i) => row("r" + i, "roaring", 10_245)), ...Array.from({ length: 60 }, (_, i) => row("c" + i, "cheap" + (i % 6), 500))];
    const drafts = [...Array.from({ length: 5 }, (_, i) => row("rd" + i, "roaring", 10_245)), ...Array.from({ length: 30 }, (_, i) => row("d" + i, "mid" + (i % 6), 900))];
    const r = planRebalance(box, pool, drafts, { allowRemove: true });
    const held = pool.filter((c) => c.key === "roaring" && !r.removes.some((x) => x.id === c.id)).length + r.adds.filter((c) => c.key === "roaring").length;
    expect(held).toBe(2);
    expect(r.removes.slice(0, r.ruleRemoves).filter((c) => c.key === "roaring")).toHaveLength(2);
    // even with room, an add pass with no removals never brings in a 3rd
    const r2 = planRebalance({ ...box, priceBits: 6000 }, pool.slice(2), drafts, { allowRemove: false });
    expect(r2.adds.length).toBeGreaterThan(0);
    expect(r2.adds.filter((c) => c.key === "roaring")).toHaveLength(0);
  });
  it("keeps sealed and slabs out of card packs in the hourly EV fix and Reshuffle (Dec 9 2026 leak)", () => {
    const cardPack = { itemKinds: null, languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, targetEvPct: 100, evBandPct: 2, cardsPerPack: 1, priceBits: 1000, minTopPer100: null, tierRules: null };
    const row = (id: string, kind: string, extra: Record<string, unknown> = {}) =>
      ({ id, printingKey: `k:${id}`, language: "English", era: "Modern", setName: "Set", condition: kind === "sealed" ? "Sealed" : "NM", kind, sealedType: kind === "sealed" ? "Booster Pack" : null, videoReadyAt: null, ...extra });
    const pool = [rebalanceCard(row("c1", "card"), 500), rebalanceCard(row("c2", "card"), 500), rebalanceCard(row("s1", "sealed"), 400)];
    const drafts = [rebalanceCard(row("s2", "sealed"), 1000), rebalanceCard(row("sl", "slab"), 1000), rebalanceCard(row("c3", "card"), 2600)];
    expect(drafts[0].kind).toBe("sealed");
    const r = planRebalance(cardPack, pool, drafts, { allowRemove: true });
    expect(r.adds.map((c) => c.id)).not.toContain("s2");
    expect(r.adds.map((c) => c.id)).not.toContain("sl");
    expect(r.removes.slice(0, r.ruleRemoves).map((c) => c.id)).toEqual(["s1"]);
  });
  it("takes equal-priced products evenly (Trevor, Dec 9 2026: variety)", () => {
    const list = ["a", "a", "a", "b", "b", "c"].map((k, i) => ({ k, v: 695, i })).concat([{ k: "z", v: 251, i: 9 }]);
    expect(interleaveSameValue(list, (x) => x.v, (x) => x.k).map((x) => x.k).join("")).toBe("abcabaz");
    const box = { itemKinds: ["booster"], languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, targetEvPct: 98, evBandPct: 3, cardsPerPack: 5, priceBits: 3000, minTopPer100: null, tierRules: null };
    const row = (id: string, key: string) => rebalanceCard({ id, printingKey: key, language: "English", era: "Modern", setName: "S", condition: "Sealed", kind: "sealed", sealedType: "Booster Pack", videoReadyAt: null }, 695);
    const drafts = [...Array.from({ length: 10 }, (_, i) => row("p" + i, "perfect")), ...Array.from({ length: 10 }, (_, i) => row("c" + i, "chaos"))];
    const pool = Array.from({ length: 10 }, (_, i) => rebalanceCard({ id: "x" + i, printingKey: "cheap" + (i % 5), language: "Japanese", era: "Modern", setName: "S", condition: "Sealed", kind: "sealed", sealedType: "Booster Pack", videoReadyAt: null }, 300));
    const r = planRebalance(box, pool, drafts, { allowRemove: false });
    const n = (k: string) => r.adds.filter((c) => c.key === k).length;
    expect(r.adds.length).toBeGreaterThan(1);
    expect(Math.abs(n("perfect") - n("chaos"))).toBeLessThanOrEqual(1);
  });
  it("evens out close-priced products: orders by fewest pooled and swaps in the box (Dec 9 2026)", () => {
    const have = new Map([["aura", 91], ["nihil", 1], ["brave", 1]]);
    const list = [{ k: "aura", v: 260 }, { k: "aura", v: 260 }, { k: "nihil", v: 260 }, { k: "brave", v: 254 }, { k: "abyss", v: 251 }];
    expect(interleaveSameValue(list, (x) => x.v, (x) => x.k, { close: 0.1, have }).map((x) => x.k).join(",")).toBe("abyss,nihil,brave,aura,aura");
    const box = { itemKinds: ["booster"], languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, targetEvPct: 98, evBandPct: 3, cardsPerPack: 5, priceBits: 1325, minTopPer100: null, tierRules: null };
    const row = (id: string, key: string, v: number) => rebalanceCard({ id, printingKey: key, language: "Japanese", era: "Modern", setName: "S", condition: "Sealed", kind: "sealed", sealedType: "Booster Pack", videoReadyAt: null }, v);
    const pool = [...Array.from({ length: 12 }, (_, i) => row("a" + i, "aura", 260)), row("n0", "nihil", 260), row("b0", "brave", 254)];
    const drafts = [...Array.from({ length: 12 }, (_, i) => row("n" + (i + 1), "nihil", 260)), ...Array.from({ length: 12 }, (_, i) => row("b" + (i + 1), "brave", 254))];
    const r = planRebalance(box, pool, drafts, { allowRemove: true });
    const count = (k: string) => pool.filter((c) => c.key === k && !r.removes.some((x) => x.id === c.id)).length + r.adds.filter((c) => c.key === k).length;
    expect(count("aura") + count("nihil") + count("brave")).toBe(14);
    for (const k of ["aura", "nihil", "brave"]) expect(Math.abs(count(k) - 14 / 3)).toBeLessThanOrEqual(1.34);
    expect(r.inBand).toBe(true);
    // a newly listed product with no copies pooled swaps in for similarly priced ones (Journey Together 795 vs 695 / 995)
    const pool2 = [...Array.from({ length: 6 }, (_, i) => row("c" + i, "chaos", 695)), ...Array.from({ length: 6 }, (_, i) => row("t" + i, "thirty", 995))];
    const box2 = { ...box, priceBits: Math.round((5 * (6 * 695 + 6 * 995)) / 12 / 0.98) };
    const r2 = planRebalance(box2, pool2, Array.from({ length: 10 }, (_, i) => row("j" + i, "journey", 795)), { allowRemove: true });
    expect(r2.adds.filter((c) => c.key === "journey").length).toBeGreaterThanOrEqual(3);
    expect(r2.inBand).toBe(true);
  });
  it("sends slabs and sealed leaving a pool to Drafts, never the Card Shop", () => {
    expect(removedTo({ kind: "card" })).toBe("FOR_SALE");
    expect(removedTo({ kind: null })).toBe("FOR_SALE");
    expect(removedTo({ kind: "card" }, "DRAFT")).toBe("DRAFT");
    expect(removedTo({ kind: "sealed" })).toBe("DRAFT");
    expect(removedTo({ kind: "slab" })).toBe("DRAFT");
  });
});

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
const booster = (i: number, name: string, qty = 1) => ({
  eventKey: `bb:${i}`, quantity: qty, title: `${name} Booster Pack`, game: "pokemon", setName: name, number: "Sealed",
  name: `${name} Booster Pack`, finish: "Sealed", language: "English", condition: "Sealed", tcgplayerId: 7000 + i,
  kind: "sealed", sealedType: "Booster Pack", weightOz: 1, priceBits: 600 + i * 50, buybackBits: 540,
});

describe.skipIf(!url)("Booster Mystery Box", () => {
  let customer: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    for (const t of ["siteRequest", "siteOpeningFair", "siteFairSeed", "sitePlayEvent", "siteOpening", "sitePrice", "siteCopyEvent", "siteRestock", "siteCopy", "siteIntakeReceipt", "siteLedger", "siteWallet"] as const)
      await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
    await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
    await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@bbox.test" } } });
    customer = await db.siteCustomer.create({ data: { email: "c@bbox.test" } });
    await postLedger(db, { customerId: customer.id, delta: 20000, kind: "ADJUST", idempotencyKey: `seed:${customer.id}` });
    await confirmAge(db, "cardbit-site", customer.id, "signup");
  });
  afterAll(async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { active: false } });
    await db.$disconnect();
  });

  it("is seeded inactive: 4,000 Cardbits, 5 per box, booster packs only, box style", async () => {
    const p = await db.sitePack.findUniqueOrThrow({ where: { id: "booster-box" } });
    expect(p).toMatchObject({ title: "Booster Mystery Box", priceBits: 4000, cardsPerPack: 5, style: "box", active: false, targetEvPct: null });
    expect(p.itemKinds).toEqual(["booster"]);
  });

  it("opens five different sealed booster packs per box and sells out when five different aren't left", async () => {
    // 6 products, one of them 4 deep: 9 packs, but only boxes of 5 different products can be filled.
    for (const [i, n] of ["Surging Sparks", "Prismatic Evolutions", "Stellar Crown", "Twilight Masquerade", "Paldean Fates", "Obsidian Flames"].entries())
      await receiveSiteIntake(db, booster(i, n, i === 0 ? 4 : 1));
    await db.siteCopy.updateMany({ data: { status: "POOLED", packId: "booster-box" } });
    await db.sitePack.update({ where: { id: "booster-box" }, data: { active: true } });
    let pack = (await storeState(db, customer)).packs.find((p) => p.id === "booster-box")!;
    expect(pack).toMatchObject({ style: "box", boosterOnly: true, cardsPerPack: 5, remaining: 1 });
    const o = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "booster-box" });
    const got = await db.siteCopy.findMany({ where: { openingId: String(o.openingId) } });
    expect(got).toHaveLength(5);
    expect(new Set(got.map((c) => c.printingKey)).size).toBe(5);
    expect(got.every((c) => c.kind === "sealed" && c.status === "VAULTED" && c.ownerId === customer.id)).toBe(true);
    pack = (await storeState(db, customer)).packs.find((p) => p.id === "booster-box")!;
    expect(pack.remaining).toBe(0);
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "booster-box" })).rejects.toMatchObject({ code: "sold_out" });
  });

  it("stages more than 5 of the same booster pack into the box pool", async () => {
    await receiveSiteIntake(db, booster(0, "Surging Sparks", 8));
    const ids = (await db.siteCopy.findMany({ select: { id: true } })).map((c) => c.id);
    expect(ids).toHaveLength(8);
    const r = await stageRestock(db, "staff:a", "booster-box", ids, "add");
    expect(r.blocked.map((b) => b.reason)).not.toContain(copiesFullReason);
    expect(r.staged).toBe(8);
  });

  it("stages at most 2 copies of a booster pack worth more than $50 (Dec 10 2026)", async () => {
    await receiveSiteIntake(db, { ...booster(0, "Roaring Skies", 4), priceBits: 10_245 });
    const ids = (await db.siteCopy.findMany({ select: { id: true } })).map((c) => c.id);
    const r = await stageRestock(db, "staff:a", "booster-box", ids, "add");
    expect(r.staged).toBe(2);
    expect(r.blocked.map((b) => b.reason)).toEqual(["This pool already holds 2 copies of this product.", "This pool already holds 2 copies of this product."]);
  });

  it("never plans a second Mythic-value pack while the box holds one (Dec 10 2026)", async () => {
    await db.sitePack.update({ where: { id: "booster-box" }, data: { tierMix: [{ name: "Common", pct: 50 }, { name: "Uncommon", pct: 25 }, { name: "Rare", pct: 15 }, { name: "Epic", pct: 8 }, { name: "Legendary", pct: 1.96 }, { name: "Mythic", pct: 0.04 }], topTierMin: 20000 } });
    await receiveSiteIntake(db, { ...booster(0, "Generations", 1), priceBits: 40_343 });
    await receiveSiteIntake(db, { ...booster(1, "Legendary Treasures", 1), priceBits: 54_361 });
    await receiveSiteIntake(db, { ...booster(2, "Surging Sparks", 1) });
    const gen = await db.siteCopy.findFirstOrThrow({ where: { setName: "Generations" } });
    await db.siteCopy.update({ where: { id: gen.id }, data: { status: "POOLED", packId: "booster-box" } });
    const lt = await db.siteCopy.findFirstOrThrow({ where: { setName: "Legendary Treasures" } });
    const ss = await db.siteCopy.findFirstOrThrow({ where: { setName: "Surging Sparks" } });
    const plan = new Map([["booster-box", [lt, ss]]]);
    await capPlanCopies(db, plan);
    expect(plan.get("booster-box")!.map((c) => c.id)).toEqual([ss.id]);
    // with no Mythic pooled, one may come in (the Mythic refill), but only one
    await db.siteCopy.update({ where: { id: gen.id }, data: { status: "DRAFT", packId: null } });
    const plan2 = new Map([["booster-box", [lt, gen as never, ss]]]);
    await capPlanCopies(db, plan2);
    expect(plan2.get("booster-box")!.map((c) => c.id)).toEqual([lt.id, ss.id]);
  });

  it("lists sealed inventory as one row per product with drafts, staged and pooled counts", async () => {
    await receiveSiteIntake(db, booster(0, "Surging Sparks", 8));
    await receiveSiteIntake(db, booster(1, "Stellar Crown", 2));
    let v = await listSealedProducts(db);
    expect(v.packs.map((p) => p.id)).toContain("booster-box");
    const ss = () => v.products.find((p) => p.title === "Surging Sparks Booster Pack")!;
    expect(ss().draftIds).toHaveLength(8);
    expect(ss().total).toBe(8);
    await stageRestock(db, "staff:a", "booster-box", ss().draftIds.slice(0, 3), "add");
    v = await listSealedProducts(db, { q: "surging" });
    expect(v.products).toHaveLength(1);
    expect(ss().draftIds).toHaveLength(5);
    expect(ss().stagedIn["booster-box"]).toHaveLength(3);
    expect(ss().retailBits).toBe(600);
  });

  it("never shows sealed or slabs as Card Shop singles, even if one is marked Active", async () => {
    await receiveSiteIntake(db, booster(1, "Surging Sparks"));
    await receiveSiteIntake(db, { ...booster(2, "Charizard ex"), kind: "card", sealedType: undefined, finish: "Holofoil", condition: "Near Mint", number: "125", title: "Charizard ex", name: "Charizard ex" });
    const sealedCopy = await db.siteCopy.findFirstOrThrow({ where: { kind: "sealed" } });
    expect(sealedCopy.status).toBe("DRAFT");
    await db.siteCopy.updateMany({ data: { status: "FOR_SALE" } }); // simulate a stray relist
    const { singles } = await storeState(db, customer, { fresh: true });
    expect(singles).toHaveLength(1);
    expect(JSON.stringify(singles)).toContain("Charizard");
    expect(JSON.stringify(singles)).not.toContain("Surging Sparks");
  });
});
