import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { postLedger } from "./ledger.server";
import { priceKey, receiveSiteIntake } from "./stock.server";
import { DeskError, fixPooledCopy, movePool, setListing } from "./stock-desk.server";
import { confirmAge } from "../../lib/cardbit-age.server";
import { storeAction, storeState } from "../store/store.server";
import { EV_CEILING, copiesFullReason, buildModeOn, emptyPool, setBuildMode, evBand, loopMarginPct, planRebalance, keepsMythic, reshufflePack, autoStageDrafts, publishAllStaged, eligible, eraOf, evPct, poolHashOf, poolVersion, publishRestock, restockHistory, routeCard, runAutoRestock, trimToBand, savePackEv, topTierOf, stageRestock, stagedRestocks, unstageRestock, RestockError, ruleBreak, capBreak, typeCounts, conditionName, conditionOk, allowedConditions, routeRefusal, type PoolState, registerReservedCopies, unpooledFree } from "./restock.server";
import { reservedCopyIds } from "../engage/spotlight.server";
import { addPrizeCopies, PRIZE_POOL_NOTE, prizeCandidates, prizeDesk, removePrize } from "../promos/giveaway-prizes.server";
import { listingGuide } from "./listing-guide.server";
import { maybeRotate, rotatePools, saveRotationSettings, centralHour } from "./rotation.server";
import { prioritySets, savePrioritySets } from "./priority.server";
import { DEFAULT_MIX, autoTierRules, tierFor, tierMix } from "../store/tiers";

// These suites build tiny fixture pools with extreme EVs to test each feature on its own; the pool safety check
// (pool-guard) has its own suite, pool-guard.integration.test.ts.
process.env.SITE_POOL_GUARD ??= "off";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });
let seq = 0;
const card = (eventKey: string, quantity: number, name: string, extra: Record<string, unknown> = {}) => ({
  eventKey, quantity, title: `${name} - 1/100`, game: "pokemon", setName: "Restock Set", number: `${++seq}/100`,
  name, finish: "Holofoil", language: "English", condition: "Near Mint", ...extra,
});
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
  await db.appValue.deleteMany({ where: { key: { in: ["cardbit-site:auto-restock", "cardbit-site:build-mode", "cardbit-site:rotation", "cardbit-site:rotation-claim", "cardbit-site:rotation-last", "cardbit-site:rotation-tries", "cardbit-site:priority-sets"] } } });
  await db.cardbitAgeConfirmation.deleteMany({ where: { shop: "cardbit-site" } });
  await db.siteCustomer.deleteMany({ where: { email: { endsWith: "@restock.test" } } });
  await db.sitePack.updateMany({
    data: { active: false, targetEvPct: null, evBandPct: 5, minTopPer100: null, minValueBits: null, maxValueBits: null, typeCaps: Prisma.DbNull, tierMix: Prisma.DbNull, topTierMin: null, tiersAt: null, autoDrafts: false },
  });
  // Put back the seeded tier ladders (auto tiers rewrite them) so other suites see the same packs.
  for (const [id, rules, languages, eras, cardsPerPack] of ladders)
    await db.sitePack.update({ where: { id }, data: { tierRules: rules ?? Prisma.DbNull, languages: languages ?? Prisma.DbNull, eras: eras ?? Prisma.DbNull, cardsPerPack } });
};
let ladders: [string, Prisma.JsonValue, Prisma.JsonValue, Prisma.JsonValue, number][] = [];
/**
 * n Draft copies named `key` at a Poke-Collect retail (and 80% buyback), as printings of up to 5 copies each so a
 * pool can take them all (5 copies of one card per pool, Dec 3 2026).
 */
async function stock(key: string, n: number, retail: number, extra: Record<string, unknown> = {}) {
  for (let i = 0; i < n; i += 5)
    await receiveSiteIntake(db, { ...card(i ? `${key}:${i}` : key, Math.min(5, n - i), key, extra), priceBits: retail, buybackBits: Math.round(retail * 0.8) });
  return db.siteCopy.findMany({ where: { name: key }, orderBy: { id: "asc" } });
}

describe("restock helpers", () => {
  it("computes EV, eras, eligibility and the pool hash rule", () => {
    expect(evPct(11_000, 10, { cardsPerPack: 1, priceBits: 1000 })).toBe(110);
    expect(evPct(6_495, 25, { cardsPerPack: 5, priceBits: 1299 })).toBe(100);
    expect(evPct(0, 0, { cardsPerPack: 1, priceBits: 1000 })).toBeNull();
    expect(eraOf({ era: null, setName: "Base Set" })).toBe("Vintage");
    expect(eraOf({ era: null, setName: "Neo Genesis" })).toBe("Vintage");
    expect(eraOf({ era: null, setName: "Scarlet & Violet" })).toBe("Modern");
    expect(eraOf({ era: "Vintage", setName: "Scarlet & Violet" })).toBe("Vintage");
    const mystery = { languages: ["English"], eras: ["Modern"] };
    expect(eligible(mystery, { language: "English", era: null, setName: "Paldea Evolved" })).toBe(true);
    expect(eligible(mystery, { language: "Japanese", era: null, setName: "Paldea Evolved" })).toBe(false);
    expect(eligible(mystery, { language: "English", era: null, setName: "Jungle" })).toBe(false);
    expect(eligible({ languages: null, eras: null }, { language: "Japanese", era: null, setName: "Jungle" })).toBe(true);
    expect(poolHashOf(["b", "a"])).toBe(poolHashOf(["a", "b"]));
  });

  it("routes a card to the eligible pool it moves toward target EV, never out of band", () => {
    const pack = (id: string, target: number | null, extra = {}) => ({
      id, title: id, priceBits: 1000, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, createdAt: new Date(), updatedAt: new Date(),
      targetEvPct: target, evBandPct: 5, minTopPer100: null, languages: null, eras: null,
      minValueBits: null as number | null, maxValueBits: null as number | null, typeCaps: null as unknown, tierMix: null, topTierMin: null, tiersAt: null, ...extra,
    }) as unknown as PoolState["pack"];
    const st = (p: PoolState["pack"], cards: number, retail: number): PoolState => ({ pack: p, cards, retail, top: 0, topTier: "Legendary" });
    const english = { language: "English", era: null, setName: "Modern Set" };
    // low: 10 cards worth 9,000 → EV 90 (target 100). high: EV 104 (target 100).
    const low = st(pack("low", 100), 10, 9_000);
    const high = st(pack("high", 100), 10, 10_400);
    expect(routeCard(2_000, english, [low, high])?.pack.id).toBe("low"); // 100.0 → closes the gap
    expect(routeCard(5_000, english, [high])).toBeNull(); // would push it to 140
    expect(routeCard(2_000, english, [st(pack("off", null), 10, 9_000)])).toBeNull(); // no target set
    expect(routeCard(2_000, { ...english, language: "Japanese" }, [st(pack("en", 100, { languages: ["English"] }), 10, 9_000)])).toBeNull();
  });

  it("Build Mode fills the pack with the fewest packs left, ignores the band's bottom, keeps the loop EV ceiling", () => {
    const pack = (id: string, extra = {}) => ({
      id, title: id, priceBits: 1000, cardsPerPack: 1, active: true, sortOrder: 0, tierRules: null, createdAt: new Date(), updatedAt: new Date(),
      targetEvPct: 98, evBandPct: 3, minTopPer100: null, languages: null, eras: null,
      minValueBits: null as number | null, maxValueBits: null as number | null, typeCaps: null as unknown, tierMix: null, topTierMin: null, tiersAt: null, ...extra,
    }) as unknown as PoolState["pack"];
    const st = (p: PoolState["pack"], cards: number, retail: number): PoolState => ({ pack: p, cards, retail, top: 0, topTier: "Legendary" });
    const en = { language: "English", era: null, setName: "Modern Set" };
    // Big pool on target, small pool far below band. Normal routing: a cheap card fits the big one only.
    const big = st(pack("big"), 400, 400_000); // EV 100
    const small = st(pack("small"), 5, 3_000); // EV 60
    expect(routeCard(500, en, [big, small])?.pack.id).toBe("big");
    // Build Mode: the small pack gets it even though it lowers that pool's EV further.
    expect(routeCard(500, en, [big, small], { build: true })?.pack.id).toBe("small");
    // Empty pools count as smallest; but a first card above the ~98.9% ceiling can't seed it.
    const empty = st(pack("empty"), 0, 0);
    expect(routeCard(980, en, [big, empty], { build: true })?.pack.id).toBe("empty");
    expect(routeCard(1_100, en, [empty], { build: true })).toBeNull();
    // A card that would push a pool past the ceiling is refused (unless it brings an already-high pool down).
    const near = st(pack("near"), 10, 10_300);
    expect(routeCard(2_000, en, [near], { build: true })).toBeNull();
    const over = st(pack("over"), 10, 13_000);
    expect(routeCard(1_000, en, [over], { build: true })?.pack.id).toBe("over");
    // Pool Rules still apply.
    expect(routeCard(500, { ...en, language: "Japanese" }, [st(pack("jp", { languages: ["English"] }), 0, 0)], { build: true })).toBeNull();
    // Batch trim: no bottom in Build Mode, ceiling kept.
    const p = { targetEvPct: 98, evBandPct: 3, cardsPerPack: 1, priceBits: 1000 };
    const cheap = [{ v: 200 }, { v: 300 }];
    expect(trimToBand(p, { cards: 0, retail: 0 }, cheap)).toEqual([]);
    expect(trimToBand(p, { cards: 0, retail: 0 }, cheap, { build: true })).toHaveLength(2);
    expect(trimToBand(p, { cards: 0, retail: 0 }, [{ v: 5_000 }, ...cheap], { build: true }).map((x) => x.v)).toEqual([300, 200]);
  });
});

describe("pool rules and auto tiers", () => {
  it("ranks tiers by value on the fixed mix, always keeps a top tier, and honours a top-tier minimum", () => {
    const vals = Array.from({ length: 100 }, (_, i) => (i + 1) * 100); // 100 … 10,000
    const { rules, topShort } = autoTierRules(vals);
    expect(rules.map((r) => r.name)).toEqual(["Common", "Uncommon", "Rare", "Epic", "Legendary"]);
    // Top 2 → Legendary (≥ 9,900), next 8 → Epic (≥ 9,100), next 15 → Rare (≥ 7,600), next 25 → Uncommon (≥ 5,100).
    expect(rules.map((r) => r.min)).toEqual([0, 5_100, 7_600, 9_100, 9_900]);
    expect(topShort).toBe(false);
    // Tiny pool: still exactly one Legendary.
    expect(autoTierRules([100, 200, 300]).rules.at(-1)).toEqual({ name: "Legendary", min: 300 });
    // Top-tier minimum nobody reaches: flagged, cutoff held at the minimum.
    const short = autoTierRules([100, 200, 300], undefined, 5_000);
    expect(short.topShort).toBe(true);
    expect(short.rules.at(-1)).toEqual({ name: "Legendary", min: 5_000 });
    // Empty pool: only the base tier (callers keep the old cutoffs).
    expect(autoTierRules([]).cards).toBe(0);
  });

  it("per-tier minimum values raise cutoffs so cheap cards can't rank into high tiers", () => {
    // Booster-like pool: 90 cards at 100–190, nine at 200, one at 1,600.
    const vals = [...Array.from({ length: 90 }, (_, i) => 100 + i), ...Array(9).fill(200), 1_600];
    const plain = autoTierRules(vals).rules;
    // Pyramid by rank alone: a 200 card ranks in the top tier next to the 1,600 card.
    expect(plain.find((r) => r.name === "Legendary")!.min).toBe(200);
    const mix = DEFAULT_MIX.map((m) => ({ ...m, min: ({ Uncommon: 150, Rare: 300, Epic: 700 } as Record<string, number>)[m.name] }));
    const floored = autoTierRules(vals, mix, 1_500).rules;
    expect(floored).toEqual([
      { name: "Common", min: 0 },
      { name: "Uncommon", min: 150 },
      { name: "Rare", min: 300 },
      { name: "Epic", min: 700 },
      { name: "Legendary", min: 1_500 },
    ]);
    expect(tierFor(200, floored)).toBe("Uncommon");
    expect(tierFor(1_600, floored)).toBe("Legendary");
    // A higher tier never sits below a lower tier's floor, even with no minimum of its own.
    const noTop = autoTierRules(vals, mix).rules;
    expect(noTop.find((r) => r.name === "Legendary")!.min).toBeGreaterThan(700);
    // tierMix() keeps minimums from saved JSON.
    expect(tierMix([{ name: "Common", pct: 50 }, { name: "Uncommon", pct: 25, min: 150 }, { name: "Rare", pct: 15 }, { name: "Epic", pct: 8, min: 700 }, { name: "Legendary", pct: 2 }])[3]).toEqual({ name: "Epic", pct: 8, min: 700 });
  });

  it("checks value range, eligibility and max % per card type", () => {
    const pack = { languages: ["English", "Japanese"], eras: null, minValueBits: 200, maxValueBits: 5_000, typeCaps: { Japanese: 30 } };
    const en = { language: "English", era: null, setName: "Paldea" };
    const jp = { language: "Japanese", era: null, setName: "Paldea" };
    expect(ruleBreak(pack, en, 1_000)).toBeNull();
    expect(ruleBreak(pack, en, 100)).toMatch(/Below/);
    expect(ruleBreak(pack, en, 6_000)).toMatch(/Above/);
    expect(ruleBreak(pack, en, null)).toMatch(/No price/);
    const mix = typeCounts([en, en, jp]);
    expect(mix).toMatchObject({ English: 2, Japanese: 1, Modern: 3 });
    // Caps apply once a pool has 50 cards; smaller pools can grow with any mix.
    expect(capBreak(pack, { ...mix, Japanese: 2 }, 4)).toBeNull();
    expect(capBreak(pack, { ...mix, Japanese: 16 }, 50)).toMatch(/Japanese cards would be more than 30%/);
    expect(capBreak(pack, { ...mix, Japanese: 15 }, 50)).toBeNull();
    // a pool already over its Japanese cap still takes English (it lowers the share), never more Japanese
    expect(capBreak(pack, { ...mix, Japanese: 20 }, 50, en)).toBeNull();
    expect(capBreak(pack, { ...mix, Japanese: 20 }, 50, jp)).toMatch(/Japanese/);
  });
});

describe("buyback-loop margin", () => {
  const rc = (id: string, v: number, key = id) => ({ id, v, key, language: "English", era: null, setName: "Modern Set" });
  const pk = (extra = {}) => ({
    id: "p", kind: "pack", targetEvPct: 98, evBandPct: 3, cardsPerPack: 1, priceBits: 1000, minTopPer100: null, tierRules: null,
    languages: null, eras: null, minValueBits: null, maxValueBits: null, typeCaps: null, ...extra,
  });
  it("margin = 100 − 0.9 × EV (90% buyback); no band reaches past ≈98.9% EV (11% margin)", () => {
    expect(EV_CEILING).toBeCloseTo(98.89, 2);
    expect(loopMarginPct(110)).toBe(1);
    expect(loopMarginPct(EV_CEILING)).toBe(11);
    expect(loopMarginPct(98)).toBe(11.8);
    expect(loopMarginPct(90)).toBe(19);
    expect(loopMarginPct(null)).toBeNull();
    // 98 ± 5 would allow 103; the top is cut at the ceiling.
    expect(evBand({ targetEvPct: 98, evBandPct: 5 })).toEqual({ lo: 93, hi: EV_CEILING, aim: 98, capped: true });
    expect(evBand({ targetEvPct: 95, evBandPct: 3 })).toEqual({ lo: 92, hi: 98, aim: 95, capped: false });
    // Dec 5 2026: Target EV is capped at 98; Targets saved higher (105% from the 85% buyback days) work as 98.
    expect(evBand({ targetEvPct: 105, evBandPct: 3 })).toEqual({ lo: 95, hi: EV_CEILING, aim: 98, capped: true });
    expect(evBand({ targetEvPct: 109, evBandPct: 5 })).toEqual({ lo: 93, hi: EV_CEILING, aim: 98, capped: true });
    expect(evBand({ targetEvPct: null, evBandPct: 5 })).toBeNull();
  });
  it("a Reshuffle never takes Gold's Mythic out (Dec 11 2026); other packs and rule-blocked Mythics still can", () => {
    // EV 105 with no Drafts: removing the Mythic (topTierMin 3,000) is the best fix. Gold keeps it; a cheaper card goes.
    const mythicMix = [{ name: "Common", pct: 40 }, { name: "Uncommon", pct: 30, min: 1100 }, { name: "Rare", pct: 20, min: 1300 }, { name: "Epic", pct: 7, min: 1500 }, { name: "Legendary", pct: 2.5, min: 2000 }, { name: "Mythic", pct: 0.5 }];
    const pool = [...Array.from({ length: 18 }, (_, i) => rc(`g${i}`, 1000 + (i % 3) * 100)), rc("leg", 2200), rc("myth", 3200)];
    const mk = (id: string, extra = {}) => pk({ id, tierMix: mythicMix, topTierMin: 3000, ...extra });
    const other = planRebalance(mk("p"), pool, [], { allowRemove: true });
    expect(other.removes.map((c) => c.id)).toContain("myth");
    const gold = planRebalance(mk("gold"), pool, [], { allowRemove: true });
    expect(gold.removes.map((c) => c.id)).not.toContain("myth");
    expect(gold.removes.length).toBeGreaterThan(0);
    // A Mythic the Pool Rules now block still comes out; SITE_KEEP_MYTHIC_PACKS=off turns the guard off.
    expect(planRebalance(mk("gold", { maxValueBits: 3000 }), pool, [], { allowRemove: true }).removes.map((c) => c.id)).toContain("myth");
    expect(keepsMythic("gold", {})).toBe(true);
    expect(keepsMythic("gold", { SITE_KEEP_MYTHIC_PACKS: "off" })).toBe(false);
    expect(keepsMythic("bit", { SITE_KEEP_MYTHIC_PACKS: "gold, bit" })).toBe(true);
    expect(keepsMythic("booster-box", {})).toBe(true);
    expect(keepsMythic("collector", {})).toBe(false);
  });
  it("plans adds first, removes only when adding can't help, and keeps the top tier", () => {
    // 10 cards worth 10,500 → EV 105 (margin 5.5% at 90% buyback). Cheap Drafts bring it down without removing anything.
    const pool = [...Array.from({ length: 9 }, (_, i) => rc(`c${i}`, 1000)), rc("big", 1500)];
    const drafts = [rc("d1", 300), rc("d2", 200), rc("d3", 5000)];
    const a = planRebalance(pk(), pool, drafts, { allowRemove: true });
    expect(a.before).toBe(105);
    expect(a.removes).toEqual([]);
    expect(a.adds.map((c) => c.id)).toEqual(["d1"]);
    expect(a.after).toBeCloseTo(98.18, 1);
    expect(a.inBand).toBe(true);
    // No Drafts: add-only can't fix it; with removal allowed it takes out a card, never the only top-tier one.
    expect(planRebalance(pk(), pool, [], { allowRemove: false })).toMatchObject({ adds: [], removes: [], inBand: false });
    // Only taking out "big" (the only top-tier card) would lower EV, so it stays and the plan says it can't fix it.
    const ladder = { tierRules: [{ name: "Common", min: 0 }, { name: "Legendary", min: 1500 }] };
    expect(planRebalance(pk(ladder), pool, [], { allowRemove: true })).toMatchObject({ removes: [], inBand: false });
    // With a second high card, that one goes instead.
    // 18 × 950 + 1,500 + top-tier 1,550 = EV 100.75; taking out the 1,500 lands at 98.2.
    const pool2 = [...Array.from({ length: 18 }, (_, i) => rc(`m${i}`, 950)), rc("hi2", 1500), rc("big", 1550)];
    const b = planRebalance(pk({ tierRules: [{ name: "Common", min: 0 }, { name: "Legendary", min: 1550 }] }), pool2, [], { allowRemove: true });
    expect(b.removes.map((c) => c.id)).toEqual(["hi2"]);
    expect(b.inBand).toBe(true);
    // Too low: a high-value Draft lifts it; Pool Rules still apply (max value blocks the 5,000).
    const low = Array.from({ length: 30 }, (_, i) => rc(`l${i}`, 850));
    const up = planRebalance(pk(), low, drafts, { allowRemove: false });
    expect(up.adds.map((c) => c.id)).toContain("d3");
    expect(up.removes).toEqual([]);
    expect(up.inBand).toBe(true);
    expect(planRebalance(pk({ maxValueBits: 4000 }), low, drafts, { allowRemove: false }).adds).toEqual([]);
    // Multi-card packs: at most one copy of a printing per pack's worth of cards.
    const booster = pk({ cardsPerPack: 5, priceBits: 5000 });
    const bpool = Array.from({ length: 10 }, (_, i) => rc(`b${i}`, 1200));
    const r = planRebalance(booster, bpool, Array.from({ length: 6 }, (_, i) => rc(`s${i}`, 100, "same")), { allowRemove: false });
    expect(r.adds.length).toBeLessThanOrEqual(2);
  });
  it("Reshuffle first takes out pooled cards the Pool Rules now block (e.g. a raised minimum value)", () => {
    // Minimum raised to 300 after two 240 cards were pooled; one card has no price yet and is left alone.
    const pool = [...Array.from({ length: 8 }, (_, i) => rc(`k${i}`, 1200)), rc("x1", 240), rc("x2", 240), rc("np", 0)];
    const drafts = [rc("d1", 300), rc("d2", 200)];
    const rules = pk({ minValueBits: 300 });
    const r = planRebalance(rules, pool, drafts, { allowRemove: true });
    expect(r.ruleRemoves).toBe(2);
    expect(r.removes.slice(0, 2).map((c) => c.id)).toEqual(["x1", "x2"]);
    expect(r.removes.map((c) => c.id)).not.toContain("np");
    // The 200 Draft is below the minimum too, so only the 300 can come in.
    expect(r.adds.map((c) => c.id)).not.toContain("d2");
    // The hourly add-only fix never takes cards out, rule breakers included.
    expect(planRebalance(rules, pool, drafts, { allowRemove: false })).toMatchObject({ removes: [], ruleRemoves: 0 });
    // Staged adds (kept) are never taken out.
    expect(planRebalance(rules, pool, drafts, { allowRemove: true, keep: new Set(["x1"]) }).removes.map((c) => c.id)).not.toContain("x1");
  });
});

describe("allowed conditions (Gold + Wildcard take played cards)", () => {
  it("normalises condition names and checks a pack's Allowed Conditions", () => {
    expect(conditionName("NM")).toBe("Near Mint");
    expect(conditionName("lightly played")).toBe("Lightly Played");
    expect(conditionName("DMG")).toBe("Damaged");
    expect(conditionName(null)).toBe("Near Mint");
    const nmOnly = { languages: null, eras: null, conditions: ["Near Mint"], minValueBits: null, maxValueBits: null, typeCaps: null };
    const any = { ...nmOnly, conditions: null };
    expect(allowedConditions(nmOnly)).toEqual(["Near Mint"]);
    expect(allowedConditions(any)).toBeNull();
    expect(allowedConditions({ conditions: [] })).toBeNull();
    expect(conditionOk(nmOnly, { condition: "Near Mint" })).toBe(true);
    expect(conditionOk(nmOnly, { condition: "Lightly Played" })).toBe(false);
    expect(conditionOk(any, { condition: "Damaged" })).toBe(true);
    const lp = { language: "English", era: null, setName: "Paldea Evolved", condition: "Lightly Played" };
    expect(ruleBreak(nmOnly, lp, 500)).toMatch(/Not an eligible condition for this pack \(Near Mint only\)/);
    expect(ruleBreak(any, lp, 500)).toBeNull();
    expect(ruleBreak(nmOnly, { ...lp, condition: "Near Mint" }, 500)).toBeNull();
  });
  it("routes a played card only to a pack that takes it", () => {
    const pack = (id: string, conditions: string[] | null) =>
      ({ pack: { id, kind: "pack", targetEvPct: 98, evBandPct: 10, cardsPerPack: 1, priceBits: 1000, languages: null, eras: null, conditions, minValueBits: null, maxValueBits: null, typeCaps: null, tierRules: null, minTopPer100: null }, cards: 10, retail: 9_000, top: 0, topTier: "Legendary" }) as unknown as PoolState;
    const mystery = pack("cobalt", ["Near Mint"]);
    const gold = pack("gold", null);
    const lp = { language: "English", era: null, setName: "Paldea Evolved", condition: "Lightly Played" };
    expect(routeCard(1100, lp, [mystery, gold])?.pack.id).toBe("gold");
    expect(routeCard(1100, lp, [mystery])).toBeNull();
    expect(routeRefusal(1100, lp, mystery)).toBe("Not an eligible condition");
    expect(routeRefusal(1100, { ...lp, condition: "Near Mint" }, mystery)).toBeNull();
  });
});

describe.skipIf(!url)("verified restocks", () => {
  let customer: Awaited<ReturnType<typeof db.siteCustomer.create>>;
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeAll(async () => {
    if (!ladders.length) ladders = (await db.sitePack.findMany({ select: { id: true, tierRules: true, languages: true, eras: true, cardsPerPack: true } })).map((p) => [p.id, p.tierRules, p.languages, p.eras, p.cardsPerPack]);
  });
  beforeEach(async () => {
    await wipe();
    customer = await db.siteCustomer.create({ data: { email: "c@restock.test" } });
    await postLedger(db, { customerId: customer.id, delta: 100_000, kind: "ADJUST", idempotencyKey: `seed:${customer.id}` });
    await confirmAge(db, "cardbit-site", customer.id, "signup");
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true } });
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  it("a pool holds at most 5 copies of one card; a slot may hold several copies of it (Dec 3 2026)", async () => {
    await receiveSiteIntake(db, { ...card("Dupe", 7, "Dupe"), priceBits: 500, buybackBits: 400 });
    const d = await db.siteCopy.findMany({ where: { name: "Dupe" }, orderBy: { id: "asc" } });
    expect(new Set(d.map((c) => c.slot)).size).toBe(1); // same printing shares a slot now
    const r = await stageRestock(db, "staff:a", "cobalt", d.map((c) => c.id), "add");
    expect(r.staged).toBe(5);
    expect(r.blocked.map((b) => b.reason)).toEqual([copiesFullReason, copiesFullReason]);
    await publishRestock(db, "staff:a", "cobalt", "dupes");
    expect((await stageRestock(db, "staff:a", "cobalt", [d[5].id], "add")).staged).toBe(0);
    expect((await stageRestock(db, "staff:a", "gold", [d[5].id, d[6].id], "add")).blocked.map((b) => b.reason)).not.toContain(copiesFullReason);
  });

  it("picks giveaway prizes from pack pools: out of each pool as its own version, never both pulled and a prize (Dec 28 2026)", async () => {
    await db.siteGiveawayPrize.deleteMany();
    const inCobalt = await stock("PoolPrize", 5, 500), inGold = await stock("GoldPrize", 5, 700), [draft] = await stock("DraftPrize", 1, 600);
    await stageRestock(db, "t", "cobalt", inCobalt.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    await stageRestock(db, "t", "gold", inGold.map((c) => c.id), "add");
    await publishRestock(db, "t", "gold");
    await db.siteCopy.update({ where: { id: inGold[1].id }, data: { kind: "sealed", sealedType: "Booster Pack" } });
    try {
      // Search: pooled items name their pool; an older Card Broker (no \`where\`) still gets loose items only.
      expect((await prizeCandidates(db, { q: "Prize" })).map((c) => c.id)).toEqual([draft.id]);
      expect((await prizeCandidates(db, { q: "Prize", where: "loose" })).map((c) => c.id)).toEqual([draft.id]);
      expect(await prizeCandidates(db, { q: "Prize", where: "any", minBits: 1 })).toHaveLength(11);
      const cobaltTitle = (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).title;
      const pooled = await prizeCandidates(db, { q: "PoolPrize", where: "pool" });
      expect(pooled).toHaveLength(5);
      expect(pooled[0]).toMatchObject({ pool: { id: "cobalt", title: cobaltTitle }, status: "POOLED", eligible: true, blocked: null });
      expect(await prizeCandidates(db, { where: "pool", kind: "sealed" })).toMatchObject([{ id: inGold[1].id, item: "sealed", pool: { id: "gold" } }]);

      // A card from one pool, a sealed pack from another and a draft, in one go. One is staged to leave already.
      await movePool(db, "t", [inCobalt[1].id], null);
      const picked = [inGold[1].id, inCobalt[0].id, draft.id, inCobalt[1].id];
      await addPrizeCopies(db, "card-broker:emily", { copyIds: picked });
      expect(await db.siteCopy.count({ where: { id: { in: picked }, status: "PRIZE", packId: null, restockId: null } })).toBe(4);
      expect((await prizeDesk(db)).upNext.map((p) => p.copyId)).toEqual(picked);
      const v = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", status: "LIVE" }, orderBy: { version: "desc" } });
      expect(v).toMatchObject({ version: 3, note: PRIZE_POOL_NOTE, poolSize: 3, addIds: [] });
      expect(v.removeIds).toEqual([inCobalt[0].id, inCobalt[1].id].sort());
      expect(v.poolHash).toBe(poolHashOf(v.poolIds as string[]));
      expect((await db.siteRestock.findFirstOrThrow({ where: { packId: "gold", status: "LIVE" }, orderBy: { version: "desc" } })).removeIds).toEqual([inGold[1].id]);
      const hist = (await restockHistory(db, ["cobalt"])).get("cobalt")!;
      expect(hist[0]).toMatchObject({ version: 3, removed: 2, note: PRIZE_POOL_NOTE });
      expect(JSON.stringify(hist)).not.toContain("emily");

      // All or nothing: one item held for a timed event leaves the other in its pool, with no new version.
      await db.siteCopy.update({ where: { id: inCobalt[2].id }, data: { restockId: "grail-escape:spotlight:test" } });
      expect((await prizeCandidates(db, { q: "PoolPrize", where: "pool" })).find((c) => c.id === inCobalt[2].id)).toMatchObject({ eligible: false, blocked: "Held for a timed event" });
      await expect(addPrizeCopies(db, "t", { copyIds: [inCobalt[3].id, inCobalt[2].id] })).rejects.toThrow(/timed event/);
      expect(await db.siteCopy.findUniqueOrThrow({ where: { id: inCobalt[3].id } })).toMatchObject({ status: "POOLED", packId: "cobalt" });
      expect(await db.siteRestock.count({ where: { packId: "cobalt", status: "LIVE", version: 4 } })).toBe(0);
      await db.siteCopy.update({ where: { id: inCobalt[2].id }, data: { restockId: null } });

      // Removing a prize: a single goes to the Card Shop, a sealed pack to Drafts, as before.
      const up = (await prizeDesk(db)).upNext;
      await removePrize(db, "t", { id: up[0].id });
      await removePrize(db, "t", { id: up[1].id });
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: inGold[1].id } })).status).toBe("DRAFT");
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: inCobalt[0].id } })).status).toBe("FOR_SALE");

      // Race: 3 cards left; staff picks each one while three packs are opened. Every card ends in exactly one place.
      const rest = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" } });
      expect(rest).toHaveLength(3);
      const done = await Promise.allSettled([
        ...rest.map((c) => addPrizeCopies(db, "t", { copyIds: [c.id] })),
        ...rest.map(() => storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })),
      ]);
      const now = await db.siteCopy.findMany({ where: { id: { in: rest.map((c) => c.id) } } });
      const prizes = now.filter((c) => c.status === "PRIZE"), vaulted = now.filter((c) => c.status === "VAULTED");
      expect(prizes.length + vaulted.length).toBe(3);
      expect(prizes.every((c) => c.ownerId === null)).toBe(true);
      expect(vaulted.every((c) => c.ownerId === customer.id)).toBe(true);
      expect(done.slice(0, 3).filter((r) => r.status === "fulfilled")).toHaveLength(prizes.length);
      expect(done.slice(3).filter((r) => r.status === "fulfilled")).toHaveLength(vaulted.length);
      expect(await db.siteGiveawayPrize.count({ where: { copyId: { in: vaulted.map((c) => c.id) }, removedAt: null } })).toBe(0);
    } finally {
      await db.siteGiveawayPrize.deleteMany();
    }
  });

  it("EV hard stop (Dec 16 2026): a pool far above its band can't be opened and shows Restocking; nothing is charged", async () => {
    const a = await stock("Pricey", 4, 5000);
    await stageRestock(db, "staff:a", "cobalt", a.map((c) => c.id), "add");
    await publishRestock(db, "staff:a", "cobalt", "pricey");
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 3 });
    const before = await db.siteLedger.aggregate({ where: { customerId: customer.id }, _sum: { delta: true } });
    await expect(storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).rejects.toMatchObject({ code: "restocking" });
    await expect(storeAction(db, customer, { action: "open-many", requestId: randomUUID(), id: "cobalt", quantity: 2, amount: 2 * (await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).priceBits })).rejects.toMatchObject({ code: "restocking" });
    const after = await db.siteLedger.aggregate({ where: { customerId: customer.id }, _sum: { delta: true } });
    expect(after._sum.delta).toBe(before._sum.delta);
    expect(await db.siteOpening.count({ where: { customerId: customer.id } })).toBe(0);
    const view = (await storeState(db, null, { fresh: true })).packs.find((p) => p.id === "cobalt");
    expect(view).toMatchObject({ remaining: 0, restocking: true });
    // "off" turns the stop off.
    process.env.SITE_EV_HARD_STOP = "off";
    try {
      expect((await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" })).openingId).toBeTruthy();
    } finally {
      delete process.env.SITE_EV_HARD_STOP;
    }
  });

  it("stages, locks and publishes versioned pools; openings record the version they drew from", async () => {
    const a = await stock("Alpha", 4, 500);
    const b = await stock("Beta", 2, 2000);
    // Starting pool: version 1 recorded on first publish.
    expect((await stageRestock(db, "staff:a", "cobalt", a.map((c) => c.id), "add")).staged).toBe(4);
    // A staged copy can't be staged again (same or other pack) or made active.
    expect((await stageRestock(db, "staff:b", "gold", [a[0].id], "add")).staged).toBe(0);
    expect(await setListing(db, "t", [a[0].id], true)).toEqual({ moved: 0, skipped: 1 });
    expect(await db.siteCopy.count({ where: { status: "POOLED" } })).toBe(0); // nothing live until publish

    const v2 = await publishRestock(db, "staff:a", "cobalt", "First cards");
    expect(v2).toMatchObject({ status: "LIVE", version: 2, poolSize: 4, note: "First cards", evPct: 50 });
    const v1 = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: 1 } });
    expect(v1).toMatchObject({ poolSize: 0, note: "Starting Pool" });
    expect(v2.poolHash).toBe(poolHashOf(a.map((c) => c.id)));
    await expect(publishRestock(db, "t", "cobalt")).rejects.toThrow(RestockError); // nothing staged

    // Open one pack: its fair record names version 2 and draws from that version's list.
    const r = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    const fair = await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: String(r.openingId) } });
    expect(fair.poolVersion).toBe(2);
    expect(fair.poolIds).toEqual(v2.poolIds);

    // Add Beta, stage one Alpha to come out; the staged removal stays drawable until publish.
    await stageRestock(db, "t", "cobalt", b.map((c) => c.id), "add");
    const left = await db.siteCopy.findMany({ where: { status: "POOLED", packId: "cobalt" }, orderBy: { id: "asc" } });
    await movePool(db, "t", [left[0].id], null);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: left[0].id } })).status).toBe("POOLED");
    const view = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(view).toMatchObject({ now: { cards: 3, evPct: 50 }, after: { cards: 4 } });
    expect(view.adds).toHaveLength(2);
    expect(view.removes).toHaveLength(1);
    await unstageRestock(db, "t", [b[1].id]);
    const v3 = await publishRestock(db, "t", "cobalt");
    expect(v3).toMatchObject({ version: 3, poolSize: 3 });
    expect(v3.addIds).toEqual([b[0].id]);
    expect(v3.removeIds).toEqual([left[0].id]);
    // Unstaged: it never left the market (new stock is listed Active), and it's for sale again.
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: b[1].id } })).status).toBe("FOR_SALE");

    // Public history (newest first) and the full list for the verifier.
    const hist = (await restockHistory(db, ["cobalt"])).get("cobalt")!;
    expect(hist.map((h) => [h.version, h.added, h.removed, h.poolSize])).toEqual([[3, 1, 1, 3], [2, 4, 0, 4], [1, 0, 0, 0]]);
    expect(hist[0]).not.toHaveProperty("evPct"); // EV is internal only
    const pv = await poolVersion(db, "cobalt", 3);
    expect(pv?.cards.map((c) => c.id)).toEqual(v3.poolIds);
    const state = await storeState(db, null);
    expect(state.packs.find((p) => p.id === "cobalt")?.restocks[0]).toMatchObject({ version: 3, poolSize: 3 });
    expect(JSON.stringify(state.packs)).not.toContain("evPct");
  });

  it("fixes or deletes a pooled card as its own correction version, never touching pulls or other staged cards", async () => {
    const a = await stock("Fixme", 5, 500);
    await stageRestock(db, "t", "cobalt", a.map((c) => c.id), "add");
    const v2 = await publishRestock(db, "t", "cobalt");
    // Someone else's staged removal and a staged add for later must survive the correction.
    const [extra] = await stock("Later", 1, 700);
    await stageRestock(db, "t", "cobalt", [extra.id], "add");
    await movePool(db, "t", [a[4].id], null);
    // One pack opened first: the pulled card is in a vault and can't be changed.
    const r = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    const pulled = await db.siteCopy.findFirstOrThrow({ where: { openingId: String(r.openingId) } });
    await expect(fixPooledCopy(db, "t", { copyId: pulled.id, action: "delete", reason: "x" })).rejects.toThrow(/vault|isn't in a pack pool/);
    const pool = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED", restockId: null }, orderBy: { id: "asc" } });
    await expect(fixPooledCopy(db, "t", { copyId: pool[0].id, action: "delete", reason: "" })).rejects.toThrow(DeskError);

    // Delete: v3 drops exactly that card (new hash), the card is REMOVED and out of its pocket.
    const del = await fixPooledCopy(db, "card-broker:emily", { copyId: pool[0].id, action: "delete", reason: "Listed twice" });
    expect(del).toMatchObject({ packId: "cobalt", version: 3, deleted: true });
    const v3 = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: 3 } });
    expect(v3.removeIds).toEqual([pool[0].id]);
    expect(v3.addIds).toEqual([]);
    expect(v3.note).toBe("Correction: Card Removed");
    expect(v3.poolHash).not.toBe(v2.poolHash);
    expect(v3.poolHash).toBe(poolHashOf(v3.poolIds as string[]));
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: pool[0].id } })).toMatchObject({ status: "REMOVED", packId: null, slot: null });
    // Other staged cards are untouched and the pulled card's stored opening is unchanged.
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: extra.id } })).restockId).not.toBeNull();
    if (a[4].id !== pulled.id) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: a[4].id } })).restockId).not.toBeNull();
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: pulled.id } })).toMatchObject({ status: "VAULTED", openingId: pulled.openingId });

    // Change: switch condition on a copy already staged to leave (its staged removal is folded in).
    const staged = a[4].id === pulled.id ? pool[1].id : a[4].id;
    const sw = await fixPooledCopy(db, "t", { copyId: staged, action: "switch", reason: "Wrong condition", condition: "Lightly Played" });
    expect(sw).toMatchObject({ version: 4, switched: true, condition: "Lightly Played" });
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: staged } })).toMatchObject({ status: "DRAFT", packId: null, restockId: null, condition: "Lightly Played" });
    // Change with nothing to change is refused; a card no longer pooled is refused.
    const keep = (await db.siteCopy.findFirstOrThrow({ where: { packId: "cobalt", status: "POOLED", restockId: null } })).id;
    await expect(fixPooledCopy(db, "t", { copyId: keep, action: "switch", reason: "x" })).rejects.toThrow(/right card or condition/);
    await expect(fixPooledCopy(db, "t", { copyId: staged, action: "pull", reason: "x" })).rejects.toThrow(/isn't in a pack pool/);

    // Public history shows the corrections with no staff names or reasons.
    const hist = (await restockHistory(db, ["cobalt"])).get("cobalt")!;
    expect(hist.slice(0, 2).map((h) => [h.version, h.removed, h.note])).toEqual([[4, 1, "Correction: Card Taken Out To Fix"], [3, 1, "Correction: Card Removed"]]);
    expect(JSON.stringify(hist)).not.toContain("emily");
    // The next staged restock still publishes normally on top.
    expect(await publishRestock(db, "t", "cobalt")).toMatchObject({ version: 5, addIds: [extra.id] });
  });

  it("a pooled-card fix and a pack opening racing for the same pool never double-use a card", async () => {
    const a = await stock("Race", 1, 500);
    await stageRestock(db, "t", "cobalt", a.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const [fix, open] = await Promise.allSettled([
      fixPooledCopy(db, "t", { copyId: a[0].id, action: "delete", reason: "Damaged" }),
      storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" }),
    ]);
    const c = await db.siteCopy.findUniqueOrThrow({ where: { id: a[0].id } });
    if (fix.status === "fulfilled") {
      expect(c.status).toBe("REMOVED");
      expect(open.status).toBe("rejected");
    } else {
      expect(c.status).toBe("VAULTED");
      expect(open.status).toBe("fulfilled");
    }
  });

  it("records the starting pool as version 1 when an opening comes first", async () => {
    const a = await stock("Solo", 2, 500);
    await db.siteCopy.updateMany({ where: { id: { in: a.map((c) => c.id) } }, data: { status: "POOLED", packId: "cobalt" } });
    const r = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
    expect((await db.siteOpeningFair.findUniqueOrThrow({ where: { openingId: String(r.openingId) } })).poolVersion).toBe(1);
    expect(await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: 1 } })).toMatchObject({ poolSize: 2, poolHash: poolHashOf(a.map((c) => c.id)) });
  });

  it("concurrent staging of the last copy and concurrent publishes apply once", async () => {
    const [x] = await stock("Last", 1, 800);
    const res = await Promise.all([stageRestock(db, "s1", "cobalt", [x.id], "add"), stageRestock(db, "s2", "gold", [x.id], "add")]);
    expect(res.map((r) => r.staged).sort()).toEqual([0, 1]);
    const pack = res[0].staged ? "cobalt" : "gold";
    const pubs = await Promise.allSettled([publishRestock(db, "s1", pack), publishRestock(db, "s2", pack)]);
    expect(pubs.filter((p) => p.status === "fulfilled")).toHaveLength(1);
    expect(await db.siteRestock.count({ where: { packId: pack, status: "LIVE" } })).toBe(2); // starting pool + one
    expect(await db.siteCopy.count({ where: { status: "POOLED", packId: pack } })).toBe(1);
  });

  it("market + pools: pools pull Active listings; a staged copy is hidden and unbuyable; a buy and a pool claim never share a copy", async () => {
    const { balanceOf } = await import("./ledger.server");
    const { singleKey } = await import("../store/store.server");
    const mk = await stock("Market", 2, 800);
    expect(mk.map((c) => c.status)).toEqual(["FOR_SALE", "FOR_SALE"]); // new stock is listed right away
    const key = singleKey(mk[0]);
    expect((await storeState(db, null)).singles.find((x) => x.id === key)).toMatchObject({ available: 2 });
    // Staging an Active copy takes it off the market at once (status unchanged, hidden while staged).
    expect(await stageRestock(db, "t", "cobalt", [mk[0].id], "add")).toMatchObject({ staged: 1 });
    expect((await storeState(db, null)).singles.find((x) => x.id === key)).toMatchObject({ available: 1 });
    // A buyer gets the other copy, never the staged one.
    const bought = await storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: key });
    expect(bought.copyId).toBe(mk[1].id);
    expect((await storeState(db, null)).singles.find((x) => x.id === key)).toBeUndefined();
    await expect(storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: key })).rejects.toThrow(/no longer available/);
    // Publish pools it; unstaging instead would have left it on the market.
    await publishRestock(db, "t", "cobalt");
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: mk[0].id } })).toMatchObject({ status: "POOLED", packId: "cobalt", restockId: null });

    // Race for the last copy: a market buy and a pool staging at the same moment. Exactly one wins, and a losing
    // buyer is never charged.
    for (let round = 0; round < 6; round++) {
      const [last] = await stock(`Last${round}`, 1, 700);
      const before = await balanceOf(db, customer.id);
      const [buy, stage] = await Promise.allSettled([
        storeAction(db, customer, { action: "buy", requestId: randomUUID(), id: singleKey(last) }),
        stageRestock(db, "t", "cobalt", [last.id], "add"),
      ]);
      const now = await db.siteCopy.findUniqueOrThrow({ where: { id: last.id } });
      const staged = stage.status === "fulfilled" && stage.value.staged === 1;
      expect(buy.status === "fulfilled" ? 1 : 0).toBe(staged ? 0 : 1);
      if (staged) {
        expect(now).toMatchObject({ status: "FOR_SALE", ownerId: null });
        expect(now.restockId).not.toBeNull();
        expect(await balanceOf(db, customer.id)).toBe(before);
      } else {
        expect(now).toMatchObject({ status: "VAULTED", ownerId: customer.id, restockId: null });
        expect(await balanceOf(db, customer.id)).toBe(before - 700);
      }
    }
    // Staged market copies publish into the pool.
    if (await db.siteCopy.count({ where: { restockId: { not: null } } })) await publishRestock(db, "t", "cobalt");
    expect(await db.siteCopy.count({ where: { restockId: { not: null } } })).toBe(0);
  });

  it("routes buybacks hourly to the pool that needs them, holds the rest, and publishes one logged restock", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 5 }); // Mystery: Modern + English
    await expect(savePackEv(db, "cobalt", { targetEvPct: 5 })).rejects.toThrow(RestockError);
    // Pool: 10 cards worth 900 each → EV 90 against a 1,000 pack.
    const base = await stock("Base", 10, 900);
    await stageRestock(db, "t", "cobalt", base.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    // Customer owns a 2,000 Modern English card, a Japanese card and a Vintage card, and sells all back.
    const hit = await stock("Hit", 1, 2000);
    const jp = await stock("Jp", 1, 2000, { language: "Japanese" });
    const old = await stock("Old", 1, 2000, { setName: "Jungle" });
    const mine = [...hit, ...jp, ...old];
    await db.siteCopy.updateMany({ where: { id: { in: mine.map((c) => c.id) } }, data: { status: "VAULTED", ownerId: customer.id } });
    for (const c of mine) await storeAction(db, customer, { action: "buyback", requestId: randomUUID(), id: c.id, amount: 1600 });
    expect(await db.siteCopy.count({ where: { autoRestock: true, status: "DRAFT" } })).toBe(3); // hidden until the hourly run

    const run = await runAutoRestock(db);
    expect(run).toMatchObject({ ran: true, routed: 1, held: 2, listed: 2, versions: [{ packId: "cobalt", version: 3 }] });
    const v3 = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: 3 } });
    expect(v3).toMatchObject({ auto: true, actor: "auto-restock", note: "Buyback Restock", addIds: [hit[0].id] });
    expect(v3.evPct).toBe(100); // (9,000 + 2,000) / 11 cards / 1,000
    // Japanese + Vintage don't fit Mystery and no other pack has a target: the run lists them in the market, still
    // marked for auto restock so a later run can pool them.
    expect(await db.siteCopy.count({ where: { autoRestock: true, status: "FOR_SALE" } })).toBe(2);
    expect((await storeState(db, null)).singles.length).toBe(2);
    // Once an hour: a second run right away does nothing.
    expect((await runAutoRestock(db)).ran).toBe(false);
    // Japanese + Vintage stay on the market meanwhile. Staff Move To Drafts (a hold) takes one out of the automatic queue.
    await setListing(db, "t", [jp[0].id], false);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: jp[0].id } })).toMatchObject({ status: "DRAFT", autoRestock: false });
    // Gold (any language/era) gets a target → the Vintage card routes there next hour.
    await db.sitePack.update({ where: { id: "gold" }, data: { active: true, targetEvPct: 98, evBandPct: 10 } });
    const later = await runAutoRestock(db, { now: new Date(Date.now() + 61 * 60_000) });
    expect(later.versions.map((v) => v.packId)).toEqual(["gold"]);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: old[0].id } })).packId).toBe("gold");
  });

  it("trims an auto batch so a pool ends inside its EV band", () => {
    const pack = { targetEvPct: 98, evBandPct: 5, cardsPerPack: 1, priceBits: 1000 };
    const vs = (xs: number[]) => xs.map((v) => ({ v }));
    // Empty pool, one big card: 405% EV, so nothing is added.
    expect(trimToBand(pack, { cards: 0, retail: 0 }, vs([4050]))).toEqual([]);
    // Empty pool: too high → drop the 5,000; then too low → drop the cheapest until EV is in band.
    expect(trimToBand(pack, { cards: 0, retail: 0 }, vs([5000, 1000, 1000, 900, 800, 300])).map((x) => x.v)).toEqual([1000, 1000, 900]);
    // Too low: drop the cheapest.
    expect(trimToBand(pack, { cards: 0, retail: 0 }, vs([950, 950, 100])).map((x) => x.v)).toEqual([950, 950]);
    // A pool that already has cards keeps a batch that moves it closer to target, even if still outside the band.
    expect(trimToBand(pack, { cards: 10, retail: 20_000 }, vs([500])).map((x) => x.v)).toEqual([500]);
    expect(trimToBand({ ...pack, targetEvPct: null }, { cards: 0, retail: 0 }, vs([1000]))).toEqual([]);
  });

  it("Auto-Fill From Drafts pools listed Drafts only for switched-on packs, after the hold, one pool per card", async () => {
    // Needs a Target EV; off by default; clearing the target turns it off.
    await expect(savePackEv(db, "cobalt", { autoDrafts: true })).rejects.toThrow(RestockError);
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 10 });
    await savePackEv(db, "gold", { targetEvPct: 98, evBandPct: 10 });
    const base = await stock("FillBase", 10, 950);
    await stageRestock(db, "t", "cobalt", base.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const old = new Date(Date.now() - 3 * 60 * 60_000);
    const fit = await stock("FillFit", 2, 950);
    const fresh = await stock("FillFresh", 1, 950); // listed just now: inside the hold
    const demo = await stock("FillDemo", 1, 950);
    const jp = await stock("FillJp", 1, 3800, { language: "Japanese" }); // Mystery is English only
    const active = await stock("FillActive", 1, 950);
    await db.siteCopy.updateMany({ where: { id: { in: [...fit, ...demo, ...jp, ...active].map((c) => c.id) } }, data: { createdAt: old } });
    await db.siteCopy.update({ where: { id: demo[0].id }, data: { demo: true } });
    await setListing(db, "t", [active[0].id], true);
    // Switch off everywhere: nothing listed moves.
    expect(await runAutoRestock(db)).toMatchObject({ ran: true, routed: 0, versions: [] });
    expect(await db.siteCopy.count({ where: { status: "POOLED", packId: "cobalt" } })).toBe(10);

    await savePackEv(db, "cobalt", { autoDrafts: true });
    expect((await stagedRestocks(db)).find((r) => r.packId === "cobalt")!.ev.autoDrafts).toBe(true);
    const run = await runAutoRestock(db, { now: new Date(Date.now() + 11 * 60_000) });
    // Pools pull from Active market listings as well as Drafts (Trevor, Nov 30 2026): the Draft and the Active card both go.
    expect(run).toMatchObject({ ran: true, routed: 3, drafts: 3, held: 0, versions: [{ packId: "cobalt", version: 3 }] });
    const v3 = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: 3 } });
    expect(v3).toMatchObject({ auto: true, actor: "auto-restock", note: "Auto Restock" });
    expect([...(v3.addIds as string[])].sort()).toEqual([...fit, ...active].map((c) => c.id).sort());
    // Gold has a target but its switch is off, so the Japanese card stays on the market; so do the fresh and demo cards.
    for (const c of [...fresh, ...demo, ...jp]) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("FOR_SALE");
    // Both switched on: the Japanese card can only go to Gold (Mystery is English only).
    await savePackEv(db, "gold", { autoDrafts: true });
    // Twenty-two minutes on, the fresh card is past its hold too. Each card lands in the one pool whose EV it fits.
    const run2 = await runAutoRestock(db, { now: new Date(Date.now() + 22 * 60_000) });
    expect(run2).toMatchObject({ routed: 2, drafts: 2 });
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: jp[0].id } })).packId).toBe("gold");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: fresh[0].id } })).packId).toBe("cobalt");
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: demo[0].id } })).status).toBe("FOR_SALE");
    // Clearing the target turns the switch off.
    await savePackEv(db, "gold", { targetEvPct: null });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "gold" } })).autoDrafts).toBe(false);
  });

  it("Auto-Pick Packs stages Drafts into the pack that fits (no hold, switch not needed), then Publish All", async () => {
    await expect(autoStageDrafts(db, "t", "all")).rejects.toThrow(/Target EV/);
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 10 });
    await savePackEv(db, "gold", { targetEvPct: 98, evBandPct: 10 });
    await db.sitePack.update({ where: { id: "gold" }, data: { active: true } });
    const base = await stock("PickBase", 10, 950);
    await stageRestock(db, "t", "cobalt", base.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const fit = await stock("PickFit", 2, 950); // listed just now: no 2-hour wait for staff
    const jp = await stock("PickJp", 1, 3800, { language: "Japanese" }); // Mystery is English only → Gold
    const demo = await stock("PickDemo", 1, 950);
    await db.siteCopy.update({ where: { id: demo[0].id }, data: { demo: true } });
    const unpriced = await stock("PickNoPrice", 1, 950);
    await db.siteCopy.update({ where: { id: unpriced[0].id }, data: { retailBits: 0 } });
    await db.sitePrice.deleteMany({ where: { printingKey: { contains: "PickNoPrice" } } });
    const big = await stock("PickBig", 1, 50_000); // would push either pool far out of band
    const r = await autoStageDrafts(db, "t", "all");
    expect(r).toMatchObject({ staged: 3 });
    expect(r.packs.map((p) => [p.packId, p.staged]).sort()).toEqual([["cobalt", 2], ["gold", 1]]);
    // Why the big card stayed in Drafts, per pack (staff diagnostics).
    expect(r.whyLeft.find((w) => w.packId === "cobalt")!.reasons).toEqual({ "Would push EV above the band": 1 });
    // Staged only: pools are unchanged until publish, and the cards are locked to their restock.
    expect(await db.siteCopy.count({ where: { status: "POOLED", packId: "cobalt" } })).toBe(10);
    for (const c of fit) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).restockId).not.toBeNull();
    for (const c of [...demo, ...unpriced, ...big]) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).restockId).toBeNull();
    // A second press doesn't stage anything twice, and counts already staged cards toward each pool's EV.
    expect((await autoStageDrafts(db, "t", "all")).staged).toBe(0);
    // Selected cards only: a demo card can be picked explicitly.
    const more = await stock("PickMore", 1, 1000);
    expect((await autoStageDrafts(db, "t", [more[0].id])).packs).toEqual([expect.objectContaining({ packId: "cobalt", staged: 1 })]);
    const pub = await publishAllStaged(db, "t");
    expect(pub.published.map((p) => [p.packId, p.added]).sort()).toEqual([["cobalt", 3], ["gold", 1]]);
    expect(await db.siteCopy.count({ where: { status: "POOLED", packId: "cobalt" } })).toBe(13);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: jp[0].id } })).packId).toBe("gold");
    expect((await publishAllStaged(db, "t")).published).toEqual([]);
  });

  it("Auto-Pick and sold-back slabs skip packs customers can't buy; the automatic restock still feeds a retired lender (Dec 23 2026)", async () => {
    const blends = process.env.SITE_BLEND_PACKS;
    const before = await db.sitePack.findMany({ where: { id: { in: ["bit", "slab"] } }, select: { id: true, priceBits: true, itemKinds: true, limitedEnds: true, limitedUntil: true } });
    process.env.SITE_BLEND_PACKS = "shared=bit*,cobalt";
    try {
      const past = new Date(Date.now() - 86_400_000);
      await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 10 });
      // Bit: its Limited time is over but its pool still lends. Slab Pack: off the shelf, Auto-Fill off, Target EV left on.
      await db.sitePack.update({ where: { id: "bit" }, data: { active: true, priceBits: 1000, limitedEnds: true, limitedUntil: past, targetEvPct: 98, evBandPct: 10, autoDrafts: true } });
      await db.sitePack.update({ where: { id: "slab" }, data: { active: false, priceBits: 3500, itemKinds: ["slab"], targetEvPct: 98, evBandPct: 10, autoDrafts: false } });
      const base = await stock("ShelfBase", 10, 950);
      await stageRestock(db, "t", "cobalt", base.map((c) => c.id), "add");
      await publishRestock(db, "t", "cobalt");
      await stock("ShelfFit", 1, 950);
      const [jp] = await stock("ShelfJp", 1, 980, { language: "Japanese" }); // only Bit's rules take it
      const [slab] = await stock("ShelfSlab", 1, 3430);
      await db.siteCopy.update({ where: { id: slab.id }, data: { kind: "slab", status: "DRAFT", videoReadyAt: new Date() } });
      const at = async (id: string) => db.siteCopy.findUniqueOrThrow({ where: { id }, select: { status: true, packId: true, restockId: true } });

      const r = await autoStageDrafts(db, "t", "all");
      expect(r.packs.map((p) => [p.packId, p.staged])).toEqual([["cobalt", 1]]);
      expect(r.whyLeft.map((w) => w.packId)).toEqual(["cobalt"]);
      expect(await at(jp.id)).toMatchObject({ packId: null, restockId: null });
      expect(await at(slab.id)).toMatchObject({ packId: null, restockId: null });

      // The slab was sold back; the Japanese card has waited out its 2-hour hold.
      await db.siteCopy.update({ where: { id: slab.id }, data: { autoRestock: true } });
      await db.siteCopy.update({ where: { id: jp.id }, data: { createdAt: new Date(Date.now() - 3 * 3_600_000) } });
      const run = await runAutoRestock(db, { force: true });
      expect(run.versions.map((v) => v.packId)).toEqual(["bit"]);
      expect(await at(jp.id)).toMatchObject({ status: "POOLED", packId: "bit" });
      expect(await at(slab.id)).toMatchObject({ status: "DRAFT", packId: null });

      // A pack being filled before launch (Auto-Fill on) still takes cards while it's off.
      await db.sitePack.update({ where: { id: "slab" }, data: { autoDrafts: true } });
      expect((await autoStageDrafts(db, "t", [slab.id])).packs).toEqual([expect.objectContaining({ packId: "slab", staged: 1 })]);
    } finally {
      if (blends === undefined) delete process.env.SITE_BLEND_PACKS;
      else process.env.SITE_BLEND_PACKS = blends;
      for (const { id, itemKinds, ...p } of before) await db.sitePack.update({ where: { id }, data: { ...p, itemKinds: itemKinds ?? Prisma.DbNull } });
    }
  });

  it("Build Mode: Auto-Pick seeds an empty pool with cheap cards first, then fits high cards under the ceiling", async () => {
    const pack = await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } });
    const price = pack.priceBits / pack.cardsPerPack;
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 3 });
    // Empty pool. One card at 2× price, six at 0.8× price: average ≈ 0.97× price, under the ≈103.5% ceiling.
    const high = await stock("BuildHigh", 1, Math.round(price * 2));
    const cheap = await stock("BuildCheap", 6, Math.round(price * 0.8));
    expect(await buildModeOn(db)).toBe(false);
    await setBuildMode(db, true, "t");
    expect(await buildModeOn(db)).toBe(true);
    const r = await autoStageDrafts(db, "t", "all");
    expect(r.buildMode).toBe(true);
    expect(r.staged).toBe(7);
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: high[0].id } })).restockId).not.toBeNull();
    for (const c of cheap) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).restockId).not.toBeNull();
    expect(r.packs[0].evAfterPct!).toBeLessThanOrEqual(EV_CEILING);
    await setBuildMode(db, false, "t");
    expect(await buildModeOn(db)).toBe(false);
  });

  it("Send Whole Pool Back To Drafts publishes one Pool Reset version and keeps storage spots", async () => {
    const pooled = await stock("ResetPool", 4, 1000);
    await stageRestock(db, "t", "cobalt", pooled.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const waiting = await stock("ResetStaged", 1, 1000);
    await stageRestock(db, "t", "cobalt", [waiting[0].id], "add");
    const before = await db.siteCopy.findMany({ where: { id: { in: pooled.map((c) => c.id) } }, orderBy: { id: "asc" } });
    const r = await emptyPool(db, "t", "cobalt");
    expect(r).toMatchObject({ removed: 4, unstaged: 1, poolSize: 0 });
    expect(await db.siteCopy.count({ where: { packId: "cobalt", status: "POOLED" } })).toBe(0);
    const after = await db.siteCopy.findMany({ where: { id: { in: pooled.map((c) => c.id) } }, orderBy: { id: "asc" } });
    expect(after.map((c) => [c.status, c.packId, c.slot, c.pocket])).toEqual(before.map((c) => ["FOR_SALE", null, c.slot, c.pocket]));
    expect((await db.siteCopy.findUniqueOrThrow({ where: { id: waiting[0].id } }))).toMatchObject({ status: "FOR_SALE", restockId: null });
    expect(await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: r.version } })).toMatchObject({ note: "Pool Reset", status: "LIVE" });
    await expect(emptyPool(db, "t", "cobalt")).rejects.toThrow(/already empty/);
  });

  it("adds an optional Mythic tier on top with a 6-entry mix (Trevor, Dec 9 2026)", async () => {
    const cards = [...(await stock("MyLow", 40, 300)), ...(await stock("MyMid", 6, 1_200)), ...(await stock("MyLeg", 2, 2_000)), ...(await stock("MyTop", 1, 25_000))];
    await stageRestock(db, "t", "cobalt", cards.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    await savePackEv(db, "cobalt", { tierMix: [{ pct: 57.96 }, { pct: 22, min: 500 }, { pct: 9, min: 900 }, { pct: 9, min: 1_100 }, { pct: 2, min: 1_600 }, { pct: 0.04 }], topTierMin: 20_000 });
    const p = await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } });
    expect((p.tierMix as { name: string }[]).map((m) => m.name)).toEqual(["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"]);
    const rules = autoTierRules(cards.map((c) => c.retailBits ?? null).map((_, i) => (i < 40 ? 300 : i < 46 ? 1_200 : i < 48 ? 2_000 : 25_000)), tierMix(p.tierMix), p.topTierMin).rules;
    expect(tierFor(25_000, rules)).toBe("Mythic");
    expect(tierFor(2_000, rules)).toBe("Legendary");
    expect(topTierOf(rules)).toBe("Legendary"); // "top tier per 100 packs" still counts Legendary
    await expect(savePackEv(db, "cobalt", { tierMix: [{ pct: 58 }, { pct: 22, min: 500 }, { pct: 9, min: 900 }, { pct: 9, min: 1_100 }, { pct: 2, min: 1_600 }, { pct: 0.04 }], topTierMin: 1_500 })).rejects.toThrow(/go up|100%/);
    await savePackEv(db, "cobalt", { tierMix: [50, 25, 15, 8, 2] });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).tierMix).toEqual(DEFAULT_MIX);
  });

  it("saves per-tier minimum values and re-ranks with them", async () => {
    const cards = [...(await stock("TierLow", 18, 150)), ...(await stock("TierMid", 1, 400)), ...(await stock("TierHigh", 1, 2_000))];
    await stageRestock(db, "t", "cobalt", cards.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    await expect(savePackEv(db, "cobalt", { tierMix: [{ pct: 50 }, { pct: 25, min: 300 }, { pct: 15, min: 200 }, { pct: 8 }, { pct: 2 }] })).rejects.toThrow(/go up/);
    await expect(savePackEv(db, "cobalt", { tierMix: [{ pct: 50 }, { pct: 25 }, { pct: 15 }, { pct: 8, min: 3_000 }, { pct: 2 }], topTierMin: 2_500 })).rejects.toThrow(/go up/);
    await savePackEv(db, "cobalt", { tierMix: [{ pct: 50 }, { pct: 25, min: 200 }, { pct: 15, min: 300 }, { pct: 8, min: 1_000 }, { pct: 2 }], topTierMin: 1_500 });
    const p = await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } });
    expect((p.tierMix as { min?: number }[]).map((m) => m.min ?? null)).toEqual([null, 200, 300, 1_000, null]);
    // 150s stay Common, the 400 is Rare, the 2,000 Legendary; no 150 card ranks up.
    const rules = p.tierRules as { name: string; min: number }[];
    // Dec 12 2026: a floored tier starts at its floor (topTierMin 1,500), so the 2,000 card is Legendary.
    expect(rules.find((r) => r.name === "Legendary")!.min).toBe(1_500);
    expect(rules.find((r) => r.name === "Uncommon")?.min ?? Infinity).toBeGreaterThanOrEqual(200);
    // Plain numbers (older Card Broker) still save and drop the minimums.
    await savePackEv(db, "cobalt", { tierMix: [50, 25, 15, 8, 2] });
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).tierMix).toEqual(DEFAULT_MIX);
  });

  it("enforces pool rules at staging and re-ranks tiers at each restock; a pull keeps its tier", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 10 });
    await savePackEv(db, "cobalt", { languages: ["English", "Japanese"], minValueBits: 100, maxValueBits: 50_000, typeCaps: { Japanese: 40 }, tierMix: [50, 25, 15, 8, 2], topTierMin: null });
    expect(await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).toMatchObject({ targetEvPct: 98, evBandPct: 10, minValueBits: 100 }); // rules save keeps EV
    await expect(savePackEv(db, "cobalt", { tierMix: [50, 25, 15, 8, 0] })).rejects.toThrow(RestockError);
    await expect(savePackEv(db, "cobalt", { minValueBits: 900, maxValueBits: 100 })).rejects.toThrow(RestockError);
    const low = await stock("Lowball", 1, 50);
    const ok = await stock("Okay", 10, 500);
    const top = await stock("Topper", 1, 20_000);
    const r1 = await stageRestock(db, "t", "cobalt", [...low, ...ok, ...top].map((c) => c.id), "add");
    expect(r1.staged).toBe(11);
    expect(r1.blocked).toEqual([{ id: low[0].id, reason: expect.stringMatching(/Below/) }]);
    const v2 = await publishRestock(db, "t", "cobalt");
    expect(v2.tierRules).toEqual(expect.arrayContaining([{ name: "Legendary", min: 20_000 }]));
    expect((await db.sitePack.findUniqueOrThrow({ where: { id: "cobalt" } })).tiersAt).not.toBeNull();
    // Japanese cap 40%: it only applies once the pool has 50 cards, so a 19-card pool takes all 8 (42%).
    const jp = await stock("Nihon", 8, 600, { language: "Japanese" });
    const r2 = await stageRestock(db, "t", "cobalt", jp.map((c) => c.id), "add");
    expect(r2.staged).toBe(8);
    expect(r2.blocked).toEqual([]);
    // Pull every card (11 + nothing published yet for the Japanese) and check stamped tiers.
    await db.sitePack.update({ where: { id: "cobalt" }, data: { cardsPerPack: 1 } });
    const pulls: string[] = [];
    // Pulling the pool dry walks its EV far above the band; the EV hard stop (Dec 16 2026) has its own tests.
    process.env.SITE_EV_HARD_STOP = "off";
    try {
      for (let i = 0; i < 11; i++) {
        const r = await storeAction(db, customer, { action: "open", requestId: randomUUID(), id: "cobalt" });
        pulls.push(String(r.openingId));
      }
    } finally {
      delete process.env.SITE_EV_HARD_STOP;
    }
    const pulled = await db.siteCopy.findMany({ where: { openingId: { in: pulls } } });
    expect(pulled.every((c) => c.pulledTier)).toBe(true);
    expect(pulled.find((c) => c.name === "Topper")?.pulledTier).toBe("Legendary");
    // Publishing the Japanese cards re-ranks the pool; the earlier Legendary pull stays Legendary.
    const v3 = await publishRestock(db, "t", "cobalt");
    expect(v3.poolSize).toBe(8);
    expect((await db.siteCopy.findFirstOrThrow({ where: { name: "Topper" } })).pulledTier).toBe("Legendary");
    const view = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(view.rules.cutoffs.at(-1)?.name).toBe("Legendary");
    expect(view.rules.mix).toMatchObject({ Japanese: 8 });
  });

  it("Allowed Conditions: Mystery, Booster and Japanese take Near Mint + Lightly Played; Gold and Wildcard take any condition", async () => {
    const seeded = await db.sitePack.findMany({ where: { kind: "pack" }, select: { id: true, conditions: true } });
    expect(Object.fromEntries(seeded.map((p) => [p.id, p.conditions]))).toEqual({
      cobalt: ["Near Mint", "Lightly Played"], prism: ["Near Mint", "Lightly Played"], ember: ["Near Mint", "Lightly Played"], gold: null, amethyst: null, chase: null, grail: null, collector: null, bit: null, "holiday-box": null, slab: null, "booster-box": null, pixel: null, crown: null, emerald: null, sapphire: null, "madness-box": null, "friday-five": null, vintage: null,
    });
    try {
      const lp = await stock("Played", 2, 900, { condition: "Moderately Played" });
      const light = await stock("Lightly", 1, 900, { condition: "Lightly Played" });
      const nm = await stock("Minty", 1, 900);
      const r1 = await stageRestock(db, "t", "cobalt", [...lp, ...light, ...nm].map((c) => c.id), "add");
      expect(r1.staged).toBe(2);
      expect(r1.blocked).toEqual(lp.map((c) => ({ id: c.id, reason: expect.stringMatching(/eligible condition.*Near Mint, Lightly Played/) })));
      const r2 = await stageRestock(db, "t", "gold", lp.map((c) => c.id), "add");
      expect(r2.staged).toBe(2);
      // Saving: ticking all five (or none) means any condition; a subset is stored in ladder order.
      await savePackEv(db, "amethyst", { conditions: ["Moderately Played", "Near Mint"] });
      expect((await db.sitePack.findUniqueOrThrow({ where: { id: "amethyst" } })).conditions).toEqual(["Near Mint", "Moderately Played"]);
      await savePackEv(db, "amethyst", { conditions: ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"] });
      expect((await db.sitePack.findUniqueOrThrow({ where: { id: "amethyst" } })).conditions).toBeNull();
      await expect(savePackEv(db, "amethyst", { conditions: ["Mint"] })).rejects.toThrow(RestockError);
      const view = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
      expect(view.ev.conditions).toEqual(["Near Mint", "Lightly Played"]);
      await savePackEv(db, "gold", { targetEvPct: 98, evBandPct: 5 });
      await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 5 });
      const guide = await listingGuide(db);
      expect(guide.playedLine).toBe("Played cards: Lightly Played → Mystery Pack, Gold Pack; Moderately Played, Heavily Played, Damaged → Gold Pack.");
      expect(guide.playedPacks).toEqual(["Mystery Pack", "Gold Pack"]);
    } finally {
      await db.sitePack.update({ where: { id: "amethyst" }, data: { conditions: Prisma.DbNull } });
      await db.sitePack.updateMany({ where: { id: { in: ["gold", "cobalt"] } }, data: { targetEvPct: null } });
    }
  });

  it("Target EV up to 98% (Dec 5 2026); Reshuffle previews, then publishes one version; hourly fix only adds", async () => {
    await expect(savePackEv(db, "cobalt", { targetEvPct: 99, evBandPct: 5 })).rejects.toThrow(/at most 98%/);
    await expect(savePackEv(db, "cobalt", { targetEvPct: 105, evBandPct: 5 })).rejects.toThrow(/at most 98%/);
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 5 });
    // Pool: 10 cards, EV 102 → margin 8.2% (under the 11% minimum at 90% buyback).
    const base = await stock("LoopBase", 7, 950);
    const mid = await stock("LoopMid", 2, 1150);
    const chase = await stock("LoopChase", 1, 1250);
    await stageRestock(db, "t", "cobalt", [...base, ...mid, ...chase].map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    let v = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(v.now.evPct).toBeCloseTo(102, 5);
    expect(v.loop).toMatchObject({ buybackPct: 90, minPct: 11, evCeilingPct: EV_CEILING, band: { lo: 93, hi: EV_CEILING, aim: 98, capped: true }, draftsCanFix: false });
    expect(v.loop!.marginNowPct!).toBeCloseTo(8.2, 2);
    // Reshuffle with no Drafts: preview takes a card out (not the chase); nothing changes until applied.
    const prev = await reshufflePack(db, "t", "cobalt", false);
    expect(prev).toMatchObject({ applied: false, adds: [], inBand: true });
    expect(prev.evBefore!).toBeCloseTo(102, 5);
    expect(prev.evAfter!).toBeCloseTo(98.75, 5);
    expect(prev.marginAfter!).toBeGreaterThanOrEqual(11);
    expect(prev.removes.map((r) => r.id).sort()).toEqual(mid.map((c) => c.id).sort());
    expect(prev.removes.map((r) => r.id)).not.toContain(chase[0].id);
    expect(await db.siteCopy.count({ where: { packId: "cobalt", status: "POOLED" } })).toBe(10);
    const done = await reshufflePack(db, "t", "cobalt", true);
    expect(done).toMatchObject({ applied: true, version: 3 });
    expect(done.evAfter!).toBeLessThanOrEqual(EV_CEILING);
    expect(done.marginAfter!).toBeGreaterThanOrEqual(11);
    const v3 = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", version: 3 } });
    expect(v3).toMatchObject({ note: "Reshuffle", auto: false });
    expect((v3.removeIds as string[]).length).toBe(prev.removes.length);
    for (const id of v3.removeIds as string[]) expect((await db.siteCopy.findUniqueOrThrow({ where: { id } })).status).toBe("FOR_SALE");
    await expect(reshufflePack(db, "t", "cobalt", true)).rejects.toThrow(RestockError);

    // Hourly add-only fix: push EV up with a new chase card, list cheap Drafts past the hold → it adds, never removes.
    const old = new Date(Date.now() - 3 * 60 * 60_000);
    const hot = await stock("LoopHot", 1, 4000);
    await stageRestock(db, "t", "cobalt", hot.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const evHot = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!.now.evPct!;
    expect(evHot).toBeGreaterThan(EV_CEILING);
    await db.siteCopy.updateMany({ where: { status: { in: ["DRAFT", "FOR_SALE"] } }, data: { createdAt: old } });
    const cheap = await stock("LoopCheap", 6, 400);
    await db.siteCopy.updateMany({ where: { id: { in: cheap.map((c) => c.id) } }, data: { createdAt: old } });
    await savePackEv(db, "cobalt", { autoDrafts: true });
    const poolBefore = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" }, select: { id: true } });
    const run = await runAutoRestock(db, { now: new Date(Date.now() + 61 * 60_000) });
    expect(run.ran).toBe(true);
    for (const c of poolBefore) expect((await db.siteCopy.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("POOLED");
    v = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(v.now.evPct!).toBeLessThanOrEqual(EV_CEILING);
    expect(v.now.evPct!).toBeGreaterThanOrEqual(93);
  });

  it("Auto-Fill fills tier-floored packs in their tier mix without Build Mode (Dec 6 2026)", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 3 });
    await savePackEv(db, "cobalt", { tierMix: [{ pct: 50 }, { pct: 25, min: 1_000 }, { pct: 15, min: 1_200 }, { pct: 8, min: 1_600 }, { pct: 2 }], topTierMin: 3_000, autoDrafts: true });
    // Pool at aim with its Common tier already full: card-by-card routing refuses commons and a hit alone breaks the ceiling.
    const pool = [...(await stock("TfC", 2, 800)), ...(await stock("TfU", 1, 1_100)), ...(await stock("TfR", 1, 1_220))];
    await stageRestock(db, "t", "cobalt", pool.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const listed = [...(await stock("TfC2", 12, 800)), ...(await stock("TfU2", 6, 1_050)), ...(await stock("TfR2", 4, 1_250)), ...(await stock("TfE2", 2, 1_700)), ...(await stock("TfL2", 1, 3_200))];
    await db.siteCopy.updateMany({ where: { id: { in: listed.map((c) => c.id) } }, data: { createdAt: new Date(Date.now() - 3 * 60 * 60_000) } });
    expect(await buildModeOn(db)).toBe(false);
    const run = await runAutoRestock(db);
    const v = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(run.routed).toBeGreaterThanOrEqual(15);
    expect(v.now.evPct!).toBeLessThanOrEqual(EV_CEILING);
    expect(v.now.evPct!).toBeGreaterThanOrEqual(95);
    expect(run.rebalanced).toEqual([]);
  });

  it("priority sets skip the hold, pool first, and swap in for same-tier cards when the pack is full (Dec 10 2026)", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 3 });
    await savePackEv(db, "cobalt", { tierMix: [{ pct: 50 }, { pct: 25, min: 1_000 }, { pct: 15, min: 1_200 }, { pct: 8, min: 1_600 }, { pct: 2 }], topTierMin: 3_000, autoDrafts: true });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true } });
    // Full pool at aim: 12 / 4 / 2 / 1 / 1.
    const pool = [...(await stock("PsC", 12, 680)), ...(await stock("PsU", 4, 1_050)), ...(await stock("PsR", 2, 1_300)), ...(await stock("PsE", 1, 1_700)), ...(await stock("PsL", 1, 3_000))];
    await stageRestock(db, "t", "cobalt", pool.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const evBefore = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!.now.evPct!;
    // Just listed (inside the 2-hour hold): Aura Seeker cards a full pack has no room for, plus an ordinary new card.
    const aura = [...(await stock("AsC", 3, 690, { setName: "M7: Aura Seeker" })), ...(await stock("AsU", 1, 1_040, { setName: "M7: Aura Seeker" }))];
    const other = await stock("NotPri", 1, 690);
    // Off: nothing moves (all inside the hold, pool already full).
    let run = await runAutoRestock(db, { force: true });
    expect(run.prioritySwapped).toEqual([]);
    expect(await db.siteCopy.count({ where: { id: { in: aura.map((c) => c.id) }, status: "POOLED" } })).toBe(0);
    await savePrioritySets(db, { sets: ["aura seeker"], newHours: 0 }, "t");
    expect(await prioritySets(db)).toEqual(["aura seeker"]);
    run = await runAutoRestock(db, { force: true });
    const rows = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" } });
    const pooledAura = rows.filter((c) => c.setName === "M7: Aura Seeker");
    expect(pooledAura.length).toBe(4);
    expect(rows.some((c) => c.id === other[0].id)).toBe(false); // ordinary new listing still waits
    const swap = await db.siteRestock.findFirst({ where: { packId: "cobalt", note: "Priority Swap" }, orderBy: { version: "desc" } });
    expect(swap).toBeTruthy();
    {
      if (!swap) return;
      expect((swap.addIds as string[]).length).toBe((swap.removeIds as string[]).length);
      expect(swap.poolHash).toBe(poolHashOf(swap.poolIds as string[]));
      // Replaced cards went back to the Card Shop.
      expect(await db.siteCopy.count({ where: { id: { in: swap.removeIds as string[] }, status: "FOR_SALE", packId: null } })).toBe((swap.removeIds as string[]).length);
    }
    const ev = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!.now.evPct!;
    expect(ev).toBeGreaterThanOrEqual(95);
    expect(ev).toBeLessThanOrEqual(Math.max(EV_CEILING, evBefore));
    // Already pooled priority cards are never swapped out again.
    run = await runAutoRestock(db, { force: true });
    expect(await db.siteCopy.count({ where: { id: { in: aura.map((c) => c.id) }, status: "POOLED" } })).toBe(4);
  });

  it("new listings get priority after the hold: open room first, then they swap out the stalest same-tier card (Dec 10 2026)", async () => {
    await savePrioritySets(db, { sets: [], newHours: 48 }, "t");
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 3 });
    await savePackEv(db, "cobalt", { tierMix: [{ pct: 50 }, { pct: 25, min: 1_000 }, { pct: 15, min: 1_200 }, { pct: 8, min: 1_600 }, { pct: 2 }], topTierMin: 3_000, autoDrafts: true });
    await db.sitePack.update({ where: { id: "cobalt" }, data: { active: true } });
    const pool = [...(await stock("NlC", 12, 680)), ...(await stock("NlU", 4, 1_050)), ...(await stock("NlR", 2, 1_300)), ...(await stock("NlE", 1, 1_700)), ...(await stock("NlL", 1, 3_000))];
    await stageRestock(db, "t", "cobalt", pool.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    const day = 86_400_000;
    // Pool cards listed 3-5 days ago; one Common is the stalest (9 days).
    for (const [i, c] of pool.entries()) await db.siteCopy.update({ where: { id: c.id }, data: { createdAt: new Date(Date.now() - (3 + (i % 3)) * day) } });
    const stalest = pool[5];
    await db.siteCopy.update({ where: { id: stalest.id }, data: { createdAt: new Date(Date.now() - 9 * day) } });
    // A new listing past the hold (3 h old) and one still inside it (1 h old), both Common value.
    const [ready] = await stock("NlNew", 1, 682);
    const [held] = await stock("NlHeld", 1, 681);
    await db.siteCopy.update({ where: { id: ready.id }, data: { createdAt: new Date(Date.now() - 3 * 3_600_000) } });
    await db.siteCopy.update({ where: { id: held.id }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    const run = await runAutoRestock(db, { force: true });
    const rows = await db.siteCopy.findMany({ where: { packId: "cobalt", status: "POOLED" }, select: { id: true } });
    const ids = new Set(rows.map((r) => r.id));
    expect(ids.has(ready.id)).toBe(true);
    expect(ids.has(held.id)).toBe(false);
    expect(rows.length).toBe(pool.length);
    expect(run.prioritySwapped.some((x) => x.packId === "cobalt")).toBe(true);
    expect(ids.has(stalest.id)).toBe(false);
    expect((await db.siteCopy.findUnique({ where: { id: stalest.id } }))!.status).toBe("FOR_SALE");
    // The fresh card is never swapped back out by a later run.
    await runAutoRestock(db, { force: true });
    expect((await db.siteCopy.findUnique({ where: { id: ready.id } }))!.status).toBe("POOLED");
    await savePrioritySets(db, { sets: [], newHours: 0 }, "t");
  });

  it("Fresh Shuffle swaps cards between packs as one published version each, same sizes, nothing lost (Dec 7 2026)", async () => {
    const prices = await db.sitePack.findMany({ where: { id: { in: ["cobalt", "gold"] } }, select: { id: true, priceBits: true } });
    try {
      const mix = [{ pct: 50 }, { pct: 25, min: 1_000 }, { pct: 15, min: 1_200 }, { pct: 8, min: 1_600 }, { pct: 2 }];
      for (const id of ["cobalt", "gold"]) {
        await db.sitePack.update({ where: { id }, data: { active: true, priceBits: 1_000, cardsPerPack: 1, languages: Prisma.DbNull, eras: Prisma.DbNull } });
        await savePackEv(db, id, { targetEvPct: 98, evBandPct: 3 });
        await savePackEv(db, id, { tierMix: mix, topTierMin: 3_000 });
      }
      // Two pools at ~98% EV with the same shape (12 / 4 / 2 / 1 / 1), different cards.
      for (const [id, k] of [["cobalt", "Fa"], ["gold", "Fb"]] as const) {
        const pool = [...(await stock(`${k}C`, 12, 680)), ...(await stock(`${k}U`, 4, 1_050)), ...(await stock(`${k}R`, 2, 1_300)), ...(await stock(`${k}E`, 1, 1_700)), ...(await stock(`${k}L`, 1, 3_000))];
        await stageRestock(db, "t", id, pool.map((c) => c.id), "add");
        await publishRestock(db, "t", id);
      }
      const before = new Map((await db.siteCopy.findMany({ where: { status: "POOLED" } })).map((c) => [c.id, c.packId]));
      expect(before.size).toBe(40);
      const preview = await rotatePools(db, "t", false);
      expect(preview.applied).toBe(false);
      expect(await db.siteRestock.count({ where: { note: "Fresh Shuffle" } })).toBe(0);
      const done = await rotatePools(db, "t", true);
      expect(done.applied).toBe(true);
      expect(("versions" in done ? done.versions : []).map((v) => v.packId).sort()).toEqual(["cobalt", "gold"]);
      const after = await db.siteCopy.findMany({ where: { status: "POOLED" } });
      expect(after).toHaveLength(40);
      for (const id of ["cobalt", "gold"]) {
        const rows = after.filter((c) => c.packId === id);
        expect(rows).toHaveLength(20);
        expect(rows.some((c) => before.get(c.id) !== id)).toBe(true); // got cards from the other pack
        const v = await db.siteRestock.findFirstOrThrow({ where: { packId: id, status: "LIVE" }, orderBy: { version: "desc" } });
        expect(v).toMatchObject({ note: "Fresh Shuffle", auto: false, poolSize: 20 });
        expect(v.poolHash).toBe(poolHashOf(rows.map((c) => c.id)));
        const ev = (await stagedRestocks(db)).find((p) => p.packId === id)!.now.evPct!;
        expect(ev).toBeGreaterThanOrEqual(95);
        expect(ev).toBeLessThanOrEqual(EV_CEILING);
      }
      expect(await db.siteCopyEvent.count({ where: { reason: { startsWith: "Fresh Shuffle" } } })).toBeGreaterThan(0);

      // Schedule: off by default; when on, runs once in its Central Time hour and not again until N days later.
      const now = new Date();
      expect(await maybeRotate(db, now)).toBeNull();
      await saveRotationSettings(db, { on: true, days: 3, hour: centralHour(now) }, "t");
      expect(await maybeRotate(db, now)).toBeNull(); // the staff shuffle just now counts as this cycle
      const later = new Date(now.getTime() + 3 * 24 * 60 * 60_000);
      const auto = await maybeRotate(db, later);
      expect(auto?.applied).toBe(true);
      expect(await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", status: "LIVE" }, orderBy: { version: "desc" } })).toMatchObject({ note: "Fresh Shuffle", auto: true, actor: "auto-shuffle" });
      expect(await maybeRotate(db, new Date(later.getTime() + 60_000))).toBeNull();
      // A failed scheduled run waits for the next cycle instead of retrying every minute (Dec 10 2026: each retry held the
      // pack locks and blocked openings for an hour). Staged cards on both packs = nothing can change = no retry.
      for (const [id, k] of [["cobalt", "Fs"], ["gold", "Ft"]] as const) await stageRestock(db, "t", id, (await stock(k, 1, 700)).map((c) => c.id), "add");
      const next = new Date(later.getTime() + 3 * 24 * 60 * 60_000);
      expect(await maybeRotate(db, next)).toBeNull();
      expect(await maybeRotate(db, new Date(next.getTime() + 60_000))).toBeNull();
      expect(await maybeRotate(db, new Date(next.getTime() + 11 * 60_000))).toBeNull();
      expect(JSON.parse((await db.appValue.findUniqueOrThrow({ where: { key: "cardbit-site:rotation-tries" } })).value).n).toBe(1);
      await expect(saveRotationSettings(db, { days: 0 }, "t")).rejects.toThrow(RestockError);
    } finally {
      for (const p of prices) await db.sitePack.update({ where: { id: p.id }, data: { priceBits: p.priceBits } });
    }
  });

  it("singles kept for sale (SITE_SHOP_KEEP) stay out of every automatic fill until they sell; staff can still stage them", async () => {
    const [kept, sold, draft] = await stock("KEEP", 3, 900);
    await db.siteCopy.updateMany({ where: { id: { in: [kept.id, sold.id] } }, data: { status: "FOR_SALE", autoRestock: false } });
    await db.siteCopy.update({ where: { id: draft.id }, data: { status: "DRAFT", autoRestock: false } });
    const free = async (staff = false) => (await db.siteCopy.findMany({ where: { id: { in: [kept.id, sold.id, draft.id] }, ...unpooledFree(staff) } })).map((c) => c.id).sort();
    const all = [kept.id, sold.id, draft.id].sort();
    try {
      expect(await free()).toEqual(all);
      process.env.SITE_SHOP_KEEP = `${kept.id}, ${sold.id},${draft.id}`;
      expect(await free()).toEqual([draft.id]); // not listed yet: free like any Draft
      expect(await free(true)).toEqual(all);
      // Sold and sold back: a normal card again, listed or not.
      await db.siteCopy.update({ where: { id: sold.id }, data: { autoRestock: true } });
      expect(await free()).toEqual([sold.id, draft.id].sort());
      registerReservedCopies(() => new Set([sold.id]));
      expect(await free()).toEqual([draft.id]);
    } finally {
      delete process.env.SITE_SHOP_KEEP;
      registerReservedCopies(() => reservedCopyIds());
    }
  });

  it("Fresh Shuffle swaps cards with an off-shelf pool that lends to a shared-pool pack, and only then (Dec 23 2026)", async () => {
    const rows = await db.sitePack.findMany({ where: { id: { in: ["cobalt", "gold"] } } });
    const blends = process.env.SITE_BLEND_PACKS;
    try {
      const mix = [{ pct: 50 }, { pct: 25, min: 1_000 }, { pct: 15, min: 1_200 }, { pct: 8, min: 1_600 }, { pct: 2 }];
      for (const [id, k] of [["cobalt", "La"], ["gold", "Lb"]] as const) {
        await db.sitePack.update({ where: { id }, data: { active: true, priceBits: 1_000, cardsPerPack: 1, languages: Prisma.DbNull, eras: Prisma.DbNull } });
        await savePackEv(db, id, { targetEvPct: 98, evBandPct: 3 });
        await savePackEv(db, id, { tierMix: mix, topTierMin: 3_000 });
        const pool = [...(await stock(`${k}C`, 12, 680)), ...(await stock(`${k}U`, 4, 1_050)), ...(await stock(`${k}R`, 2, 1_300)), ...(await stock(`${k}E`, 1, 1_700)), ...(await stock(`${k}L`, 1, 3_000))];
        await stageRestock(db, "t", id, pool.map((c) => c.id), "add");
        await publishRestock(db, "t", id);
      }
      await db.sitePack.update({ where: { id: "gold" }, data: { active: false, limitedEnds: true, limitedUntil: new Date(Date.now() - 60_000) } });
      const inGold = async () => (await db.siteCopy.findMany({ where: { packId: "gold", status: "POOLED" }, select: { id: true } })).map((c) => c.id).sort();
      const before = await inGold();
      // A copy saved for tonight's chase that already sits in a pool stays there.
      const saved = (await db.siteCopy.findFirstOrThrow({ where: { packId: "cobalt", status: "POOLED", retailBits: null }, orderBy: { id: "asc" } })).id;
      registerReservedCopies(() => new Set([saved]));
      delete process.env.SITE_BLEND_PACKS;
      await rotatePools(db, "t", true).catch(() => null); // gold is off sale and lends to nobody: it stays put
      expect(await inGold()).toEqual(before);
      process.env.SITE_BLEND_PACKS = "crown=cobalt,gold*";
      expect((await rotatePools(db, "t", true)).applied).toBe(true);
      const after = await inGold();
      expect(after).toHaveLength(20);
      expect(after).not.toEqual(before);
      const v = await db.siteRestock.findFirstOrThrow({ where: { packId: "gold", status: "LIVE" }, orderBy: { version: "desc" } });
      expect(v).toMatchObject({ note: "Fresh Shuffle", poolSize: 20, poolHash: poolHashOf(after) });
      expect(await db.siteCopy.findUniqueOrThrow({ where: { id: saved } })).toMatchObject({ status: "POOLED", packId: "cobalt" });
    } finally {
      registerReservedCopies(() => reservedCopyIds());
      if (blends === undefined) delete process.env.SITE_BLEND_PACKS;
      else process.env.SITE_BLEND_PACKS = blends;
      for (const { id, priceBits, limitedEnds, limitedUntil, active } of rows) await db.sitePack.update({ where: { id }, data: { priceBits, limitedEnds, limitedUntil, active } });
    }
  });

  it("each automatic run reshuffles Auto-Fill packs outside their EV band and leaves staff-staged cards staged (Dec 6 / Dec 21 2026)", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 3 });
    await savePackEv(db, "cobalt", { autoDrafts: true });
    const pool = [...(await stock("RbBase", 7, 950)), ...(await stock("RbMid", 2, 1_150)), ...(await stock("RbTop", 1, 1_250))]; // EV 102
    await stageRestock(db, "t", "cobalt", pool.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    expect((await stagedRestocks(db)).find((p) => p.packId === "cobalt")!.now.evPct!).toBeGreaterThan(EV_CEILING);
    // Staff have a card staged for this pack: the run fixes the EV anyway (Dec 21 2026) and never publishes or uses that card.
    const held = await stock("RbStaged", 1, 950);
    await db.siteCopy.updateMany({ where: { id: held[0].id }, data: { createdAt: new Date() } });
    await stageRestock(db, "t", "cobalt", [held[0].id], "add");
    const open = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", status: "STAGED" } });
    const run = await runAutoRestock(db);
    expect(run.rebalanced).toHaveLength(1);
    expect(run.rebalanced[0]).toMatchObject({ packId: "cobalt" });
    const latest = await db.siteRestock.findFirstOrThrow({ where: { packId: "cobalt", status: "LIVE" }, orderBy: { version: "desc" } });
    expect(latest).toMatchObject({ actor: "auto-rebalance", note: "Reshuffle" });
    const v = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(v.now.evPct!).toBeLessThanOrEqual(EV_CEILING);
    expect(await db.siteCopy.findUniqueOrThrow({ where: { id: held[0].id } })).toMatchObject({ packId: null, restockId: open.id });
    expect(await db.siteRestock.findUniqueOrThrow({ where: { id: open.id } })).toMatchObject({ status: "STAGED" });
    // Staff publish their card afterwards as usual, on top of the fix (or the safety check refuses it: nothing is lost).
    await unstageRestock(db, "t", [held[0].id]);
    // Inside the window nothing runs again.
    expect((await runAutoRestock(db, { now: new Date(Date.now() + 5 * 60_000) })).ran).toBe(false);
  });

  it("flags pools outside their EV band and suggests Draft cards that bring them back", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 5 });
    const cheap = await stock("Cheap", 10, 500);
    await stageRestock(db, "t", "cobalt", cheap.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    await stock("Chase", 1, 6000);
    await stock("Filler", 1, 400);
    const v = (await stagedRestocks(db)).find((p) => p.packId === "cobalt")!;
    expect(v.ev).toMatchObject({ targetPct: 98, needsRestock: true });
    expect(v.now.evPct).toBe(50);
    expect(v.suggestions.map((s) => s.title)).toEqual(["Chase - 1/100"]);
    expect(v.history[0].evPct).toBe(50);
    expect(priceKey).toBeTypeOf("function");
  });

  it("listing guide: per-pack needs and Drafts no pack can take", async () => {
    await savePackEv(db, "cobalt", { targetEvPct: 98, evBandPct: 5 });
    const base = await stock("GuideBase", 10, 500);
    await stageRestock(db, "t", "cobalt", base.map((c) => c.id), "add");
    await publishRestock(db, "t", "cobalt");
    await stock("GuideVintage", 2, 900, { setName: "Base Set" });
    const g = await listingGuide(db);
    const cobalt = g.packs.find((p) => p.packId === "cobalt")!;
    expect(cobalt).toMatchObject({ status: "low", cards: 10, avgNowBits: 500 });
    expect(cobalt.suggest!.count).toBeGreaterThan(0);
    expect(g.packs.find((p) => p.packId === "gold")!.status).toBe("no-target");
    // Mystery takes English Modern only, so the Base Set Drafts fit no pack.
    expect(g.leftover).toEqual([{ type: "English Vintage", reason: "No pack takes this language or era", count: 2, minBits: 900, maxBits: 900 }]);
    expect(g.types.find((t) => t.type === "English Modern")!.packs.map((p) => p.packId)).toEqual(["cobalt"]);
  });
});
