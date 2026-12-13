/**
 * Listing guide (Trevor, Nov 29 2026): tells staff what kinds of cards to list, from what is in the pools now.
 * Per pack: which languages/eras and value range it takes, the value a single card needs to fit right now (EV band,
 * or the loop EV ceiling in Build Mode), roughly how many cards would bring EV to target, short tiers and full mix
 * caps. Overall: the same per card type (English/Japanese × Modern/Vintage), plus listed Drafts no pack can take.
 * Internal only: EV and values are staff data, never shown to customers.
 */
import type { PrismaClient, SiteCopy } from "@prisma/client";
import { autoTierRules, tierFor, tierMix } from "../store/tiers";
import {
  CAP_MIN_POOL,
  EV_CEILING,
  ceilingFor,
  CONDITIONS,
  NEAR_MINT,
  allowedConditions,
  conditionOk,
  isNearMint,
  eligible,
  eraOf,
  evBand,
  evPct,
  isPrizePool,
  retailOf,
  ruleBreak,
  typeCapsOf,
  typeCounts,
  buildModeOn,
  type RulePack,
} from "./restock.server";

type Card = Pick<SiteCopy, "language" | "era" | "setName"> & { condition?: string | null };
export type GuidePack = RulePack & {
  id: string;
  title: string;
  kind: string;
  priceBits: number;
  cardsPerPack: number;
  targetEvPct: number | null;
  evBandPct: number;
  minTopPer100: number | null;
  tierMix: unknown;
  topTierMin: number | null;
};
export type Window = { minBits: number; maxBits: number | null };
export type PackNeeds = {
  packId: string;
  title: string;
  status: "no-target" | "empty" | "low" | "high" | "ok";
  languages: string[];
  eras: string[];
  minValueBits: number | null;
  maxValueBits: number | null;
  cards: number;
  evPct: number | null;
  band: { lo: number; hi: number; aim: number } | null;
  avgTargetBits: number | null;
  avgNowBits: number | null;
  fitNow: Window | null;
  suggest: { count: number; aroundBits: number } | null;
  tiers: { name: string; minBits: number; maxBits: number | null; have: number; want: number }[];
  topShort: boolean;
  capsFull: string[];
  lines: string[];
};

export const TYPE_COMBOS = [
  { key: "English Modern", language: "English", era: "Modern" },
  { key: "English Vintage", language: "English", era: "Vintage" },
  { key: "Japanese Modern", language: "Japanese", era: "Modern" },
  { key: "Japanese Vintage", language: "Japanese", era: "Vintage" },
] as const;

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const typeOf = (c: Card) => `${c.language.toLowerCase() === "japanese" ? "Japanese" : "English"} ${eraOf(c)}`;
const comboCard = (t: (typeof TYPE_COMBOS)[number]): Card => ({ language: t.language, era: t.era, setName: "" });
const listOf = (raw: unknown, all: string[]) => {
  if (!Array.isArray(raw)) return all;
  const want = raw.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase());
  return all.filter((a) => want.includes(a.toLowerCase()));
};

/** Clip a value window to the pack's own min/max card value. null = nothing fits. */
function clip(lo: number, hi: number | null, p: GuidePack): Window | null {
  const min = Math.max(1, Math.ceil(Math.max(lo, p.minValueBits ?? 0)));
  const maxRaw = hi == null ? p.maxValueBits : p.maxValueBits == null ? hi : Math.min(hi, p.maxValueBits);
  const max = maxRaw == null ? null : Math.floor(maxRaw);
  if (max != null && max < min) return null;
  return { minBits: min, maxBits: max };
}

/**
 * What one pack needs, from its pooled cards and their values (Poke-Collect retail in Cardbits). Pure.
 * The single-card window matches routeCard: in band, or closer to the aim than now (Build Mode: under the loop EV
 * ceiling or closer). An empty pool must land inside the band with its first card.
 */
export function packNeeds(p: GuidePack, pool: Card[], values: (number | null)[], opts: { build?: boolean } = {}): PackNeeds {
  const languages = listOf(p.languages, ["English", "Japanese"]);
  const eras = listOf(p.eras, ["Modern", "Vintage"]);
  const n = pool.length;
  const retail = values.reduce<number>((a, v) => a + (v ?? 0), 0);
  const band = evBand(p);
  const ev = evPct(retail, n, p);
  const base: PackNeeds = {
    packId: p.id,
    title: p.title,
    status: "no-target",
    languages,
    eras,
    minValueBits: p.minValueBits,
    maxValueBits: p.maxValueBits,
    cards: n,
    evPct: ev,
    band: band ? { lo: band.lo, hi: band.hi, aim: band.aim } : null,
    avgTargetBits: null,
    avgNowBits: n ? Math.round(retail / n) : null,
    fitNow: null,
    suggest: null,
    tiers: [],
    topShort: false,
    capsFull: [],
    lines: [],
  };
  // Tiers as they would re-rank on this pool, with how many cards each tier should hold by the tier mix.
  const mix = tierMix(p.tierMix);
  const auto = autoTierRules(values, mix, p.topTierMin);
  const priced = values.filter((v): v is number => v != null && v > 0);
  base.topShort = auto.topShort;
  base.tiers = auto.rules.map((r, i) => {
    const next = auto.rules[i + 1]?.min ?? null;
    const have = priced.filter((v) => tierFor(v, auto.rules) === r.name).length;
    const share = mix.find((m) => m.name === r.name)?.pct ?? 0;
    let want = Math.round((priced.length * share) / 100);
    if (i === auto.rules.length - 1 && priced.length > 0) want = Math.max(1, want);
    return { name: r.name, minBits: r.min, maxBits: next == null ? null : next - 1, have, want };
  });
  // Mix caps (max % per type) only count once a pool has CAP_MIN_POOL cards.
  if (n >= CAP_MIN_POOL) {
    const m = typeCounts(pool);
    for (const [t, max] of Object.entries(typeCapsOf(p))) if (((m[t] ?? 0) / n) * 100 >= max) base.capsFull.push(t);
  }
  if (!band || isPrizePool(p)) {
    base.lines.push(isPrizePool(p) ? "Prize pool: filled by its Fill Rules, not EV." : "No Target EV set, so Auto-Pick and Auto-Fill skip this pack. Set a Target EV in Pool Rules.");
    return base;
  }
  const k = (p.cardsPerPack * 100) / p.priceBits; // EV % per Cardbit of average card value
  const A = band.aim / k; // average card value that puts EV on the aim
  base.avgTargetBits = Math.round(A);
  const lo = opts.build ? -Infinity : band.lo;
  const hi = opts.build ? ceilingFor(p) : band.hi;
  if (n === 0 || ev == null) {
    base.status = "empty";
    base.fitNow = clip(lo === -Infinity ? 0 : lo / k, hi / k, p);
  } else {
    const g = Math.abs(ev - band.aim);
    const vAt = (e: number) => (e * (n + 1)) / k - retail;
    // Union of "lands in band" and "moves EV closer to the aim" (both contain the aim, so it's one range).
    // "Closer" is strict, so its edge is nudged half a Cardbit inward before rounding.
    const winLo = opts.build ? 0 : Math.min(vAt(lo), vAt(band.aim - g) + 0.5);
    const winHi = Math.max(vAt(hi), vAt(band.aim + g) - 0.5);
    base.fitNow = clip(winLo, winHi, p);
    base.status = ev < band.lo ? "low" : ev > band.hi ? "high" : "ok";
    if (opts.build && ev < band.lo) base.status = "ok"; // Build Mode ignores the band bottom
  }
  // Roughly how many cards of one typical value would bring EV to the aim.
  if (base.status === "low" || base.status === "high") {
    const want = base.status === "low" ? 2 * A : A / 2;
    const t = Math.min(Math.max(want, p.minValueBits ?? 1), p.maxValueBits ?? Infinity);
    const gap = base.status === "low" ? A * n - retail : retail - A * n;
    const per = base.status === "low" ? t - A : A - t;
    if (per > 0 && gap > 0) base.suggest = { count: Math.max(1, Math.ceil(gap / per)), aroundBits: Math.round(t) };
  }
  // Plain-language lines for staff.
  const types = `${languages.join(" or ") || "no language"}, ${eras.join(" or ") || "no era"}`;
  const range = (w: Window) => (w.maxBits == null ? `${fmt(w.minBits)}+ Cardbits` : `${fmt(w.minBits)}–${fmt(w.maxBits)} Cardbits`);
  const conds = allowedConditions(p);
  const condText = !conds ? "any condition" : conds.length === 1 ? `${conds[0]} only` : `${conds.slice(0, -1).join(", ")} or ${conds[conds.length - 1]}`;
  base.lines.push(`Takes ${types} cards${p.minValueBits != null || p.maxValueBits != null ? ` worth ${range({ minBits: p.minValueBits ?? 1, maxBits: p.maxValueBits })}` : ""}, ${condText}.`);
  if (base.status === "empty") base.lines.push(`Empty: the first card needs to be worth ${base.fitNow ? range(base.fitNow) : "more than this pack's max value allows"}.`);
  else if (base.status === "low") base.lines.push(`Needs higher-value cards: the average card is ${fmt(base.avgNowBits!)} Cardbits and should be about ${fmt(A)}.`);
  else if (base.status === "high") base.lines.push(`Needs lower-value cards: the average card is ${fmt(base.avgNowBits!)} Cardbits and should be about ${fmt(A)}.`);
  else base.lines.push(`In range. Keep it balanced around ${fmt(A)} Cardbits a card: list cheaper and pricier cards together.`);
  if (base.suggest) base.lines.push(`About ${fmt(base.suggest.count)} card${base.suggest.count === 1 ? "" : "s"} worth around ${fmt(base.suggest.aroundBits)} would bring it to target.`);
  if (base.status !== "empty") base.lines.push(base.fitNow ? `One card fits right now if it's worth ${range(base.fitNow)}.` : "No single card fits right now within this pack's value range. Check Pool Rules.");
  const short = base.tiers.filter((t) => t.have < t.want);
  for (const t of short) base.lines.push(`${t.name} is short ${t.want - t.have} (${t.maxBits == null ? `${fmt(t.minBits)}+` : `${fmt(t.minBits)}–${fmt(t.maxBits)}`} Cardbits).`);
  if (base.topShort) base.lines.push(`No card meets the top-tier minimum (${fmt(p.topTierMin ?? 0)} Cardbits). List at least one.`);
  if (base.capsFull.length) base.lines.push(`Max % full for ${base.capsFull.join(", ")}: list other types for this pack.`);
  return base;
}

export type LeftoverBucket = { type: string; reason: string; count: number; minBits: number; maxBits: number };
export type TypeNeed = { type: string; packs: { packId: string; title: string; status: PackNeeds["status"]; fitNow: Window | null }[]; range: Window | null };

/** Combine per-pack needs into the overall guide. Pure. */
export function combineNeeds(packs: GuidePack[], needs: PackNeeds[], drafts: { card: Card; value: number | null }[]) {
  const live = packs.filter((p) => !isPrizePool(p) && p.targetEvPct != null);
  const byId = new Map(needs.map((n) => [n.packId, n]));
  const types: TypeNeed[] = TYPE_COMBOS.map((t) => {
    const c = comboCard(t);
    const takers = live.filter((p) => eligible(p, c) && !byId.get(p.id)!.capsFull.some((x) => x === t.language || x === t.era));
    const fits = takers.map((p) => ({ packId: p.id, title: p.title, status: byId.get(p.id)!.status, fitNow: byId.get(p.id)!.fitNow }));
    const ws = fits.map((f) => f.fitNow).filter((w): w is Window => w != null);
    const range = ws.length ? { minBits: Math.min(...ws.map((w) => w.minBits)), maxBits: ws.some((w) => w.maxBits == null) ? null : Math.max(...ws.map((w) => w.maxBits!)) } : null;
    return { type: t.key, packs: fits, range };
  });
  // Listed Drafts that no pack's Pool Rules accept, grouped by type and reason.
  const buckets = new Map<string, LeftoverBucket>();
  let fitRules = 0;
  for (const d of drafts) {
    if (d.value == null || d.value <= 0) continue;
    const v = d.value;
    if (live.some((p) => !ruleBreak(p, d.card, v))) {
      fitRules++;
      continue;
    }
    const byType = live.filter((p) => eligible(p, d.card));
    const takers = byType.filter((p) => conditionOk(p, d.card));
    const reason = !byType.length
      ? "No pack takes this language or era"
      : !takers.length
        ? "No pack takes this condition"
      : takers.every((p) => p.minValueBits != null && v < p.minValueBits)
        ? "Worth less than every pack's minimum"
        : takers.every((p) => p.maxValueBits != null && v > p.maxValueBits)
          ? "Worth more than every pack's maximum"
          : "Between packs' value ranges";
    const type = typeOf(d.card) + (isNearMint(d.card.condition) ? "" : " (played)");
    const key = `${type}|${reason}`;
    const b = buckets.get(key) ?? { type, reason, count: 0, minBits: v, maxBits: v };
    b.count++;
    b.minBits = Math.min(b.minBits, v);
    b.maxBits = Math.max(b.maxBits, v);
    buckets.set(key, b);
  }
  const leftover = [...buckets.values()].sort((a, b) => b.count - a.count);
  const lines: string[] = [];
  for (const t of types) {
    if (!t.packs.length) lines.push(`${t.type}: no pack takes these right now. Don't list them for packs.`);
    else if (t.range) lines.push(`${t.type}: list cards worth ${t.range.maxBits == null ? `${fmt(t.range.minBits)}+` : `${fmt(t.range.minBits)}–${fmt(t.range.maxBits)}`} Cardbits (${t.packs.filter((p) => p.fitNow).map((p) => p.title).join(", ")}).`);
    else lines.push(`${t.type}: taken by ${t.packs.map((p) => p.title).join(", ")}, but no single card fits right now.`);
  }
  // Played cards (Trevor, Nov 29 2026; Nov 30: Lightly Played in every pack): which packs take each condition below Near Mint.
  const below = CONDITIONS.filter((c) => c !== NEAR_MINT);
  const playedPacks = live.filter((p) => below.some((c) => conditionOk(p, { condition: c })));
  const groups: { conds: string[]; packs: string[] }[] = [];
  for (const c of below) {
    const packs = live.filter((p) => conditionOk(p, { condition: c })).map((p) => p.title);
    const last = groups.at(-1);
    if (last && last.packs.join("|") === packs.join("|")) last.conds.push(c);
    else groups.push({ conds: [c], packs });
  }
  const playedLine = playedPacks.length
    ? `Played cards: ${groups.map((g) => `${g.conds.join(", ")} → ${g.packs.length ? g.packs.join(", ") : "no pack (list as singles)"}`).join("; ")}.`
    : "Played cards (below Near Mint): no pack takes them right now. List played cards as singles.";
  lines.push(playedLine);
  return { types, leftover, leftoverCount: leftover.reduce((a, b) => a + b.count, 0), draftsFitRules: fitRules, playedPacks: playedPacks.map((p) => p.title), playedLine, lines };
}

/** The full guide for Card Broker's Pools tab. */
export async function listingGuide(db: PrismaClient) {
  const [packs, pooled, drafts, build] = await Promise.all([
    db.sitePack.findMany({ where: { poolOf: null }, orderBy: { sortOrder: "asc" } }),
    db.siteCopy.findMany({
      where: { status: "POOLED", packId: { not: null } },
      select: { packId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, setName: true },
    }),
    db.siteCopy.findMany({
      // Every unpooled card pools can take: Drafts and Active market listings (Trevor, Nov 30 2026).
      where: { status: { in: ["DRAFT", "FOR_SALE"] }, ownerId: null, restockId: null, demo: false },
      select: { printingKey: true, condition: true, retailBits: true, language: true, era: true, setName: true, kind: true, sealedType: true },
      take: 5000,
    }),
    buildModeOn(db),
  ]);
  const [poolVals, draftVals] = await Promise.all([retailOf(db, pooled), retailOf(db, drafts)]);
  const sellable = packs.filter((p) => !isPrizePool(p));
  const needs = sellable.map((p) => {
    const idx = pooled.map((c, i) => (c.packId === p.id ? i : -1)).filter((i) => i >= 0);
    return packNeeds(p, idx.map((i) => pooled[i]), idx.map((i) => poolVals[i]), { build: build });
  });
  const overall = combineNeeds(sellable, needs, drafts.map((c, i) => ({ card: c, value: draftVals[i] })));
  return { buildMode: build, packs: needs, ...overall };
}

// ---------- List Score (Trevor, Dec 11 2026) ----------
// "A score on how useful the card is to list as a percentage, and where it's likely to go." Built from the same pool
// needs as the guide above. Internal only.

export type PackScoreInput = {
  needs: PackNeeds;
  cardsPerPack: number;
  /** Copies of this printing the pack could still take (packRoom). */
  free: number;
};
/**
 * How useful one more copy is to one pack, 0–100. Pure.
 * - Fits now (45%): the value lands in the pack's single-card window (EV band or closer to aim), so restocks take it now.
 *   Out of the window it can still go later, so it keeps a third of this part.
 * - Stock left (25%): fewer packs left = the pack needs cards sooner (under 40 packs counts fully, 400+ barely).
 * - Tier gap (20%): the card's tier is short of the tier mix (full), even (half) or over (a little).
 * - Copy room (10%): room under the 5-copy cap.
 */
export function packScore(value: number, x: PackScoreInput) {
  const { needs, cardsPerPack, free } = x;
  if (free <= 0) return 0;
  const w = needs.fitNow;
  const fits = needs.status === "no-target" ? 0 : w && value >= w.minBits && (w.maxBits == null || value <= w.maxBits) ? 1 : 1 / 3;
  const packsLeft = cardsPerPack > 0 ? needs.cards / cardsPerPack : 0;
  const stock = Math.min(1, Math.max(0.05, 1 - (packsLeft - 40) / 360));
  const tier = needs.tiers.find((t) => value >= t.minBits && (t.maxBits == null || value <= t.maxBits));
  const gap = !tier ? 0.5 : tier.have < tier.want ? 1 : tier.have <= tier.want * 1.1 ? 0.5 : 0.15;
  const roomPart = Math.min(1, free / 5);
  return Math.round(100 * (0.45 * fits + 0.25 * stock + 0.2 * gap + 0.1 * roomPart));
}

let needsCache: { at: number; build: boolean; needs: Map<string, PackNeeds> } | null = null;
/** packNeeds for every sale pack, cached for a minute (List Cards searches call this on every search). */
export async function packNeedsNow(db: PrismaClient, packs: GuidePack[], now = Date.now()) {
  const sale = packs.filter((p) => !isPrizePool(p));
  if (needsCache && now - needsCache.at < 60_000 && sale.every((p) => needsCache!.needs.has(p.id))) return needsCache.needs;
  const [pooled, build] = await Promise.all([
    db.siteCopy.findMany({
      where: { status: "POOLED", packId: { in: sale.map((p) => p.id) } },
      select: { packId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, setName: true },
    }),
    buildModeOn(db),
  ]);
  const vals = await retailOf(db, pooled);
  const needs = new Map<string, PackNeeds>();
  for (const p of sale) {
    const idx = pooled.map((c, i) => (c.packId === p.id ? i : -1)).filter((i) => i >= 0);
    needs.set(p.id, packNeeds(p, idx.map((i) => pooled[i]), idx.map((i) => vals[i]), { build }));
  }
  needsCache = { at: now, build, needs };
  return needs;
}
export const clearPackNeedsCache = () => {
  needsCache = null;
};
