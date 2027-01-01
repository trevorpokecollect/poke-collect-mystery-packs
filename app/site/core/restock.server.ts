// Verified restocks (Trevor, Nov 25 2026). A pack pool changes only when staff publish a restock:
// - Staff stage Draft cards to add (new stock or buybacks) and pooled cards to remove (damaged, mispriced).
//   A staged copy is locked to that restock (SiteCopy.restockId), so it can't be listed, staged twice or
//   added to another pool. Staged removals stay in the pool, and can still be pulled, until publish.
// - Publish (instant, Trevor chose "Instant, logged") applies every staged change in one transaction under
//   the pack lock that openings also take, then saves a numbered pool version: the full list of copy ids
//   left in the pool (ascending) and its SHA-256 hash. Each opening records the version it drew from.
// - Version 1 is the starting pool, recorded automatically the first time it's needed.
// Anyone can recheck an opening: its pool must be that version's list minus the cards pulled since.
import { isBigSealed, isBoosterPackType } from "./sealed";
import { LINEUP, leftLineup, returningPacks } from "./lineup";
import { chaseAppeal, type AppealCard } from "./chase-appeal";
import { evaluatePoolWrite, guardEventSlack, guardMessage, guardMode, guardSlack, MYTHIC_FLOOR_ROOM, mythicCapFor, mythicRuleFor, type GuardViolation } from "./pool-guard";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { PrismaClient, SiteCopy } from "@prisma/client";
const Prisma_DbNull = Prisma.DbNull;
import { priceKey } from "./stock.server";
import { BUYBACK_SHARE } from "./buyback";
import { autoTierRules, DEFAULT_MIX, DEMAND_WINDOW_HOURS, floorLadder, floorTier, LOW_HOURS, LOW_PACKS, MYTHIC, MYTHIC_MIX_LEN, tierFor, tierMix, tierNeed, tierRules, tierSlack, TIER_SLACK, type TierRule } from "../store/tiers";
import { PACK_TAGS, packTags, parsePackTags } from "./pack-tags";
import { distinctOdds, maxDistinctPacks, printingGroups } from "../play/fair.server";
import { applyBlendRules, blendBand, blendConfig, blendRules, blendSources, blendState, isBlend, isRetiredSource } from "../store/blend";
import { listedCopies, listedFrom, readList } from "../store/list-read.server";
import { isListPack, LIST_RULES, listMode, listRule, listTierRules } from "../store/pick-list";
import { isPriority, priorityRule, priorityWhere, ruleOn, runPrioritySwaps } from "./priority.server";
import { evBoost } from "../engage/events.server";
import { advisoryLock } from "./lock-wait.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export class RestockError extends Error {}
/** Who is writing a pool version, and (staff only) a typed override of the pool safety check. `event` = a spotlight / Box
 *  Hunt start or end, whose locked items the Mythic cap leaves out. */
export type PoolWriteMeta = { actor: string; note: string | null; auto: boolean; override?: string | null; event?: boolean };
/** A pool change the pool safety check (pool-guard.ts) refused; the transaction rolls back. */
export class PoolGuardRefused extends RestockError {
  constructor(
    public packId: string,
    public violations: GuardViolation[],
  ) {
    super(guardMessage(violations));
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** Pool hash: SHA-256 of the copy ids, ascending, one per line. The browser verifier uses the same rule. */
export const poolHashOf = (ids: readonly string[]) => sha256([...ids].sort(cmp).join("\n"));
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const cleanIds = (copyIds: unknown) =>
  [...new Set((Array.isArray(copyIds) ? copyIds : []).filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 60))].slice(0, 500);

export async function lockPack(tx: Tx, packId: string) {
  await advisoryLock(tx, `site-pack:${packId}`);
}

async function packOrThrow(db: Db, packId: string) {
  const pack = await db.sitePack.findUnique({ where: { id: packId } });
  if (!pack) throw new RestockError("Choose a pack.");
  return pack;
}

/** The pack's open restock, created on first use (one per pack, enforced by a partial unique index). */
async function stagedRestock(tx: Tx, packId: string) {
  const cur = await tx.siteRestock.findFirst({ where: { packId, status: "STAGED" } });
  if (cur) return cur;
  return tx.siteRestock.create({ data: { packId } });
}

export async function tierCounts(db: Db, copies: Pick<SiteCopy, "printingKey" | "condition" | "retailBits">[], rules: TierRule[]) {
  const keys = [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))];
  const prices = keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } } }) : [];
  const byKey = new Map(prices.map((p) => [p.printingKey, p]));
  const out: Record<string, number> = {};
  for (const c of copies) {
    const p = byKey.get(priceKey(c.printingKey, c.condition));
    const t = tierFor(c.retailBits ?? p?.retailBits ?? p?.buybackBits ?? null, rules) ?? "Unpriced";
    out[t] = (out[t] ?? 0) + 1;
  }
  return out;
}

/** Record version 1 (the starting pool) if this pack has no published version yet. Caller holds the pack lock. */
export async function ensureBaseline(tx: Tx, packId: string, actor = "system") {
  const live = await tx.siteRestock.findFirst({ where: { packId, status: "LIVE" }, orderBy: { version: "desc" } });
  if (live) return live;
  const pool = await tx.siteCopy.findMany({ where: { packId, status: "POOLED" }, select: { id: true, printingKey: true, condition: true, retailBits: true } });
  const tiered = await recomputeTiers(tx, packId);
  const rules = tiered ? tiered.rules : tierRules((await tx.sitePack.findUnique({ where: { id: packId }, select: { tierRules: true } }))?.tierRules);
  const ids = pool.map((c) => c.id).sort(cmp);
  return tx.siteRestock.create({
    data: {
      packId,
      status: "LIVE",
      version: 1,
      addIds: ids,
      poolIds: ids,
      poolHash: poolHashOf(ids),
      poolSize: ids.length,
      tiers: await tierCounts(tx, pool, rules),
      tierRules: rules,
      note: "Starting Pool",
      actor,
      liveAt: new Date(),
    },
  });
}

/** Version number in force for a pack (records the starting pool if needed). Caller holds the pack lock. */
export async function currentPoolVersion(tx: Tx, packId: string) {
  return (await ensureBaseline(tx, packId)).version!;
}

// ---------- Pool rules (Trevor, Nov 25 2026) ----------

export type RulePack = { languages: unknown; eras: unknown; conditions?: unknown; itemKinds?: unknown; minValueBits: number | null; maxValueBits: number | null; typeCaps: unknown; id?: string; kind?: string; style?: string | null };

// ---------- Item kinds (Mystery Box, Trevor Dec 6 2026) ----------
// A vault copy is a raw card, a graded slab or a sealed product. Every pack and prize pool takes raw cards only unless
// its SitePack.itemKinds lists more (the Holiday Mystery Box takes all three), so slabs and sealed never reach a card pack.
export const ITEM_KIND_NAMES: Record<string, string> = { card: "Singles", slab: "Slabs", sealed: "Sealed" };
// Booster Mystery Box (Trevor, Dec 8 2026): itemKinds "booster" = sealed product, but only single booster packs
// (sealedType "Booster Pack", "Sleeved Booster Pack", ...), never booster boxes, bundles, ETBs or blisters.
// Permanent slabs (Trevor, Dec 21 2026: a few Epic-or-better slabs always in the regular packs): the marker
// "slab-always" lets a card pack hold graded slabs, but only engage/permanent-slabs.server.ts (or staff) puts them in.
// The automatic restock, Reshuffle, borrow and Fresh Shuffle never add a slab to such a pack (autoBreak) or take one out.
export const SLAB_ALWAYS = "slab-always";
export const hasPermanentSlabs = (pack: { itemKinds?: unknown }) =>
  Array.isArray(pack.itemKinds) && pack.itemKinds.includes(SLAB_ALWAYS) && !pack.itemKinds.includes("slab");
/** itemKinds "product" (Monday Madness, Dec 29 2026) adds tins, blisters, bundles, collections and Elite Trainer Boxes, never a booster box. */
export const SMALL_SEALED = "product";
export function allowedKinds(pack: { itemKinds?: unknown }): string[] {
  const raw = Array.isArray(pack.itemKinds)
    ? pack.itemKinds.map((x) => (x === "booster" || x === SMALL_SEALED ? "sealed" : x === SLAB_ALWAYS ? "slab" : x)).filter((x): x is string => x === "card" || x === "slab" || x === "sealed")
    : [];
  return raw.length ? [...new Set(raw)] : ["card"];
}
const lists = (pack: { itemKinds?: unknown }, kind: string) => Array.isArray(pack.itemKinds) && pack.itemKinds.includes(kind);
/** True when the pack's sealed items must be single booster packs (itemKinds lists "booster" and nothing wider). */
export function boosterOnly(pack: { itemKinds?: unknown }): boolean {
  return lists(pack, "booster") && !lists(pack, "sealed") && !lists(pack, SMALL_SEALED);
}
export { isBoosterPackType };
export const copyKind = (c: { kind?: string | null }) => (c.kind === "slab" || c.kind === "sealed" ? c.kind : "card");
export const kindOk = (pack: { itemKinds?: unknown }, c: { kind?: string | null; sealedType?: string | null; name?: string | null; title?: string | null }) => {
  if (!allowedKinds(pack).includes(copyKind(c))) return false;
  if (copyKind(c) !== "sealed" || lists(pack, "sealed")) return true;
  if (isBoosterPackType(c.sealedType)) return !lists(pack, SMALL_SEALED) || lists(pack, "booster");
  return lists(pack, SMALL_SEALED) && !isBigSealed(c);
};
// Slab 360° videos (Trevor, Dec 8 2026: "have them wait until the render is done before it can be in a pack"): a slab
// joins a pack (style "pack", the 3D spin reveal) only once its turntable is rendered. Mystery Boxes (style "box") open
// with the gift box and don't wait. Rows loaded without the column (undefined) are not held back.
export const VIDEO_WAIT = "Waiting for its 360° video (it joins once the render is done).";
export const waitingForVideo = (pack: { style?: string | null }, c: { kind?: string | null; videoReadyAt?: Date | null }) =>
  copyKind(c) === "slab" && pack.style !== "box" && c.videoReadyAt === null;

// ---------- Prize pools (Trevor, Nov 26 2026) ----------
// Daily Spin pools (kind "spin", id "spin-<tier>") and the Spark Shop (kind "sparks") use every pack-pool tool,
// but they're never sold, so they have no price or EV. Instead, Fill Rules keep about N cards in each value range.

/** Official Rules C4: maximum value of one card prize per Daily Spin (Cardbits). Mirrors rewards/spin-pools.server.ts. */
export const SPIN_CAPS: Record<string, number> = { "spin-basic": 500, "spin-bronze": 750, "spin-silver": 1000, "spin-gold": 2500, "spin-cobalt": 5000, "spin-holo": 10000 };
export const isPrizePool = (p: { kind?: string | null }) => p.kind != null && p.kind !== "pack";
export type FillTarget = { minBits: number; maxBits: number | null; count: number };
/** Saved Fill Rules, lowest range first. Bad rows are dropped. */
export function fillTargets(raw: unknown): FillTarget[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => ({ minBits: Number(r?.minBits), maxBits: r?.maxBits == null || r?.maxBits === "" ? null : Number(r.maxBits), count: Number(r?.count) }))
    .filter((r) => Number.isInteger(r.minBits) && r.minBits >= 0 && (r.maxBits === null || (Number.isInteger(r.maxBits) && r.maxBits >= r.minBits)) && Number.isInteger(r.count) && r.count > 0)
    .sort((a, b) => a.minBits - b.minBits);
}
export const inRange = (v: number, t: FillTarget) => v >= t.minBits && (t.maxBits == null || v <= t.maxBits);
const TYPES = ["English", "Japanese", "Modern", "Vintage"] as const;
type Mix = Record<string, number>;

/** A card as Pool Rules see it. `condition` missing = Near Mint (listing-guide examples). */
export type RuleCard = Pick<SiteCopy, "language" | "era" | "setName"> & { condition?: string | null; kind?: string | null; sealedType?: string | null; name?: string | null; videoReadyAt?: Date | null };

// ---------- Allowed conditions (Trevor, Nov 29 2026) ----------
// "Packs that can accept non near mint cards should be Gold and Wildcard." SitePack.conditions lists the
// conditions a pool takes (null = any). Mystery, Booster and Japanese are seeded Near Mint only.
export const CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"] as const;
export const NEAR_MINT = "Near Mint";
/** Normalised condition name ("NM", "near mint" -> "Near Mint"); unknown text is kept as typed. */
export function conditionName(raw: string | null | undefined) {
  const t = String(raw ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  const short: Record<string, string> = { nm: "Near Mint", lp: "Lightly Played", mp: "Moderately Played", hp: "Heavily Played", dmg: "Damaged", d: "Damaged" };
  if (!t) return NEAR_MINT;
  return short[t] ?? CONDITIONS.find((c) => c.toLowerCase().replace(/[^a-z]/g, "") === t) ?? String(raw).trim();
}
export const isNearMint = (raw: string | null | undefined) => conditionName(raw) === NEAR_MINT;
/** The conditions a pack's pool takes, or null for any. */
export function allowedConditions(pack: { conditions?: unknown }): string[] | null {
  const raw = pack.conditions;
  if (!Array.isArray(raw)) return null;
  const out = raw.filter((x): x is string => typeof x === "string").map(conditionName);
  return out.length ? [...new Set(out)] : null;
}
export function conditionOk(pack: { conditions?: unknown }, c: { condition?: string | null; kind?: string | null }) {
  // Slabs ("PSA 10") and sealed ("Sealed") carry their own condition label; a pool's condition list is for raw cards.
  if (c.kind === "slab" || c.kind === "sealed") return true;
  const allowed = allowedConditions(pack);
  return !allowed || allowed.includes(conditionName(c.condition));
}
const conditionsText = (pack: { conditions?: unknown }) => {
  const a = allowedConditions(pack) ?? [];
  return a.length === 1 ? `${a[0]} only` : a.join(", ");
};

/** A limited pack set to end (Chase Pack, Dec 3 2026) whose end time has passed: no more sales and no more restocks. */
export function packEnded(p: { limitedEnds?: boolean | null; limitedUntil?: Date | null }, now = new Date()) {
  return p.limitedEnds === true && p.limitedUntil != null && p.limitedUntil <= now;
}
/**
 * Restocks stop for an ended limited pack, except a retired pool (Dec 15 2026: Bit and Collector leave the shop on
 * Dec 18 but keep restocking because shared-pool packs still draw from them; SITE_BLEND_PACKS marks them "bit*").
 */
function restockEnded(p: { id?: string; limitedEnds?: boolean | null; limitedUntil?: Date | null }, now = new Date()) {
  return packEnded(p, now) && !(p.id && isRetiredSource(p.id));
}
/**
 * Off the shelf and not being built: switched off with Auto-Fill From Drafts off, like the Slab Pack. No automatic
 * routing sends cards there (Dec 23 2026: Auto-Pick kept staging ~85 slabs for it and every sold-back slab was pooled
 * in it, until the permanent-slabs clock sent them back). A new pack still being filled before launch has Auto-Fill on.
 */
export const offShelf = (p: { active?: boolean | null; autoDrafts?: boolean | null }) => p.active === false && !p.autoDrafts;

/** Why a card can't join this pack's pool (null = it can). Value is Poke-Collect retail in Cardbits. */
export function ruleBreak(pack: RulePack, c: RuleCard, value: number | null) {
  if (!kindOk(pack, c))
    return copyKind(c) === "sealed" && boosterOnly(pack) && allowedKinds(pack).includes("sealed")
      ? "This pool takes single booster packs only (sealed type Booster Pack)."
      : copyKind(c) === "sealed" && lists(pack, SMALL_SEALED) ? "This pool doesn't take booster boxes, displays, cases or lots."
      : copyKind(c) === "card" ? "This pool takes slabs or sealed only." : `This pool doesn't take ${copyKind(c) === "slab" ? "graded slabs" : "sealed product"}.`;
  if (waitingForVideo(pack, c)) return VIDEO_WAIT;
  if (!eligible(pack, c)) return "Not an eligible language or era for this pack.";
  if (!conditionOk(pack, c)) return `Not an eligible condition for this pack (${conditionsText(pack)}).`;
  if ((pack.minValueBits != null || pack.maxValueBits != null) && (value == null || value <= 0)) return "No price yet, so it can't be checked against this pack's value range.";
  if (pack.minValueBits != null && value! < pack.minValueBits) return `Below this pack's minimum value (${pack.minValueBits.toLocaleString("en-US")} Cardbits).`;
  if (pack.maxValueBits != null && value! > pack.maxValueBits) return `Above this pack's maximum value (${pack.maxValueBits.toLocaleString("en-US")} Cardbits).`;
  const cap = pack.kind === "spin" && pack.id ? SPIN_CAPS[pack.id] : undefined;
  if (cap != null && (value == null || value <= 0)) return "No price yet, so it can't be checked against this spin's prize cap.";
  if (cap != null && value! > cap) return `Above this spin's maximum card prize in the Official Rules (${cap.toLocaleString("en-US")} Cardbits).`;
  return null;
}
/** ruleBreak for automatic placement: a pack with permanent slabs takes its slabs only from the permanent-slabs clock. */
export function autoBreak(pack: RulePack, c: RuleCard, value: number | null) {
  if (copyKind(c) === "slab" && hasPermanentSlabs(pack)) return "Permanent slabs are placed by their own clock.";
  return ruleBreak(pack, c, value);
}
export const typeCapsOf = (pack: RulePack): Mix => caps(pack);
const caps = (pack: RulePack): Mix => {
  const raw = pack.typeCaps && typeof pack.typeCaps === "object" ? (pack.typeCaps as Record<string, unknown>) : {};
  const out: Mix = {};
  for (const t of TYPES) if (Number.isFinite(Number(raw[t])) && raw[t] !== null && raw[t] !== "") out[t] = Number(raw[t]);
  return out;
};
export const hasCaps = (pack: RulePack) => Object.keys(caps(pack)).length > 0;
const typesOf = (c: Pick<SiteCopy, "language" | "era" | "setName">) => [c.language.toLowerCase() === "japanese" ? "Japanese" : "English", eraOf(c)];
export function typeCounts(cards: Pick<SiteCopy, "language" | "era" | "setName">[]): Mix {
  const out: Mix = { English: 0, Japanese: 0, Modern: 0, Vintage: 0 };
  for (const c of cards) for (const t of typesOf(c)) out[t]++;
  return out;
}
export const addType = (m: Mix, c: Pick<SiteCopy, "language" | "era" | "setName">) => {
  const out = { ...m };
  for (const t of typesOf(c)) out[t] = (out[t] ?? 0) + 1;
  return out;
};
/**
 * Mix caps apply once a pool has this many cards (Trevor, Nov 29 2026). Below it a cap could stall a small pool
 * forever: an empty Wildcard with "Max English 50%" refused its second English card until a non-English one came.
 */
export const CAP_MIN_POOL = 50;
/** Which mix cap (max % of the pool per type) a pool of `total` cards with counts `m` would break. */
/** With `added` (the card being added), only the caps on that card's own types are checked: a card of another type
 * lowers a capped type's share, so it is never blocked (Dec 10 2026: a pool already over its Japanese cap refused English). */
export function capBreak(pack: RulePack, m: Mix, total: number, added?: Pick<SiteCopy, "language" | "era" | "setName">) {
  if (!total || total < CAP_MIN_POOL) return null;
  const own = added ? new Set(typesOf(added)) : null;
  for (const [t, max] of Object.entries(caps(pack))) {
    if (own && !own.has(t)) continue;
    if ((m[t] ?? 0) > 1 && ((m[t] ?? 0) / total) * 100 > max) return `${t} cards would be more than ${max}% of this pool.`;
  }
  return null;
}

// ---------- Auto-scaling tiers ----------

/**
 * Recompute a pack's tier cutoffs from its current pool (rank by value, fixed mix). Pulls made under the old
 * cutoffs are stamped with the tier they had first, so a pull's tier never changes. Caller holds the pack lock.
 */
export async function recomputeTiers(tx: Tx, packId: string) {
  const pack = await tx.sitePack.findUnique({ where: { id: packId } });
  if (!pack) return null;
  // Shared-pool pack (Dec 14 2026): its tiers rank the union it really draws from, not just its own chases.
  const ids = isBlend(packId) ? [packId, ...blendSources(packId)] : [packId];
  const rows = await tx.siteCopy.findMany({ where: { packId: { in: ids }, status: "POOLED", ...notEscapeLocked() }, select: { id: true, packId: true, language: true, setName: true, era: true, printingKey: true, condition: true, retailBits: true } });
  // English-only / Japanese-capped blends (Dec 15 2026) rank only the cards they can draw.
  // Value rules (min floor, lend cap) need current prices: the copy column can be empty (Dec 18 2026, Crown's tiers
  // never re-ranked because every copy read as 0 and fell under its 1,000 floor).
  const rowVals = await retailOf(tx, rows);
  const valOf = new Map(rows.map((r, i) => [r.id, rowVals[i] ?? 0]));
  const pool = isBlend(packId) ? applyBlendRules([...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)), blendRules(packId), (c) => valOf.get(c.id) ?? 0).pool : rows;
  const ranked = autoTierRules(pool.map((c) => valOf.get(c.id) ?? null), tierMix(pack.tierMix), pack.topTierMin);
  // A list pack's tiers are fixed by its rules (Dec 23 2026), whatever sits in its home pool.
  const auto = listMode(packId) === "on" ? { ...ranked, rules: listTierRules(listRule(packId, pack.priceBits)) } : ranked;
  if (!auto.cards) return { ...auto, rules: tierRules(pack.tierRules), pack }; // empty or unpriced pool: keep the last cutoffs
  const oldRules = tierRules(pack.tierRules);
  const openings = await tx.siteOpening.findMany({ where: { packId }, select: { id: true } });
  const unstamped = openings.length
    ? await tx.siteCopy.findMany({ where: { pulledTier: null, openingId: { in: openings.map((o) => o.id) } }, select: { id: true, printingKey: true, condition: true, retailBits: true } })
    : [];
  if (unstamped.length) {
    const vals = await retailOf(tx, unstamped);
    for (const [i, c] of unstamped.entries()) await tx.siteCopy.update({ where: { id: c.id }, data: { pulledTier: tierFor(vals[i], oldRules) ?? "Unpriced" } });
  }
  await tx.sitePack.update({ where: { id: packId }, data: { tierRules: auto.rules, tiersAt: new Date() } });
  return { ...auto, pack: { ...pack, tierRules: auto.rules } };
}

/**
 * Market + pools (Trevor, Nov 30 2026): like Poke-Collect, every card that isn't in a pool is listed in the market
 * (FOR_SALE), and pools pull from Active market listings as well as Drafts. DRAFT now only means "held off the
 * market by staff" (Move To Drafts, a card taken out of a pool to fix). A copy staged for a restock keeps its status
 * but is hidden from the market and can't be bought (restockId set), so a copy is never sold twice.
 */
export const UNPOOLED_STATUSES = ["DRAFT", "FOR_SALE"];

/** Grail Escape (engage/grail-escape.server.ts, Dec 11 2026): its one card sits on top of a pool for an hour, locked with
 *  restockId "grail-escape:<day>". Planners (pool states, auto tiers, Fresh Shuffle) leave it out so the pool is balanced
 *  as if it weren't there; removal paths only move copies with no restockId, so nothing takes it out early. */
export const ESCAPE_LOCK = "grail-escape:";
export const isEscapeLock = (restockId: string | null | undefined) => typeof restockId === "string" && restockId.startsWith(ESCAPE_LOCK);
export const notEscapeLocked = (): Prisma.SiteCopyWhereInput => ({ OR: [{ restockId: null }, { NOT: { restockId: { startsWith: ESCAPE_LOCK } } }] });
/** Spotlight / Box Hunt items (restockId "grail-escape:spotlight:<id>"). Trevor, Dec 15 2026 7:50 PM CT: an event never
 *  pauses normal restocks, and the WHOLE pack, boxes included, stays in its EV band ("It should stay in that 100-104% EV").
 *  So EV planners (pool states, the hourly add-only fix, Reshuffle) COUNT these items in the pack's EV, but never take them
 *  out (removal paths only move copies with no restockId, and Reshuffle keeps them). */
export const SPOTLIGHT_LOCK = ESCAPE_LOCK + "spotlight:";
/** A timed chase in a list pack (Collector, Chase): its own pool isn't what an opening draws from, so nothing that keeps that
 *  pool's EV may react to the chase. The list makes room for it instead (pick-list.server.ts). */
export const LIST_CHASE_LOCK = ESCAPE_LOCK + "list-chase:";
/** The lock (restockId) a running spotlight's item carries in this pack. */
export const spotlightLock = (packId: string, id: string) => (isListPack(packId) ? LIST_CHASE_LOCK : SPOTLIGHT_LOCK) + id;
export const evCountedPool = (): Prisma.SiteCopyWhereInput => ({ OR: [{ restockId: null }, { NOT: { restockId: { startsWith: ESCAPE_LOCK } } }, { restockId: { startsWith: SPOTLIGHT_LOCK } }] });
/** Unowned, unstaged copies a pool may take: Drafts and Active market listings. */
/** Copies saved for a scheduled chase (Trevor, Dec 22 2026: "Save it for tomorrow", Latios PSA 8). spotlight.server
 *  registers the list; every automatic fill, refill, Reshuffle and staff stage leaves them where they are. */
let reservedCopies: () => ReadonlySet<string> = () => new Set();
export const registerReservedCopies = (fn: () => ReadonlySet<string>) => { reservedCopies = fn; };
/** The saved copies right now (ids): a Fresh Shuffle also leaves one that is already in a pool where it is. */
export const savedCopies = () => [...reservedCopies()];
/** SITE_SHOP_KEEP="<copy id>,<copy id>" (Trevor, Dec 31 2026: "We can move some cards to the shop since people want that
 *  anyway"): singles that stay for sale. No automatic fill, refill, swap or Reshuffle takes one back into a pack while it is
 *  listed. Staff still can, and once it has been sold and sold back (autoRestock) it is a normal card again. */
export const shopKeepIds = (env: Record<string, string | undefined> = process.env) => (env.SITE_SHOP_KEEP ?? "").split(",").map((x) => x.trim()).filter(Boolean);
/** `staff` = a pick by hand or by id: singles kept for sale and slabs on sale count as free too. A slab is only on sale when
 *  staff put it there (Trevor, Dec 31 2026), so no automatic fill, nightly swap or event takes it back into a pack. */
export const unpooledFree = (staff = false): Prisma.SiteCopyWhereInput => {
  const saved = [...reservedCopies()];
  const kept = staff ? [] : shopKeepIds();
  const and: Prisma.SiteCopyWhereInput[] = [
    ...(saved.length ? [{ id: { notIn: saved } }] : []),
    ...(kept.length ? [{ NOT: { id: { in: kept }, status: "FOR_SALE", autoRestock: false } }] : []),
    ...(staff ? [] : [{ NOT: { kind: "slab", status: "FOR_SALE" } }]),
  ];
  return { status: { in: UNPOOLED_STATUSES }, ownerId: null, restockId: null, ...(and.length ? { AND: and } : {}) };
};
const isUnpooled = (status: string) => UNPOOLED_STATUSES.includes(status);

/**
 * Stage copies for the pack's next restock: "add" takes unowned Draft or Active (market) copies, "remove" takes copies in this
 * pack's pool. Copies already staged (here or for another pack), listed, vaulted or locked are skipped.
 */
/** Most copies of one card (printing) a single pool may hold (Trevor, Dec 3 2026). */
export const MAX_COPIES_PER_POOL = 5;
export const copiesFullReason = `This pool already holds ${MAX_COPIES_PER_POOL} copies of this card.`;
/** Sealed-only Mystery Boxes have no copy cap (Trevor, Dec 8 2026: "No limit to those"); every other pool keeps 5. */
/**
 * Variety (Trevor, Dec 9 2026: "if two packs are 6.95, it needs to make sure to take an even amount of both"): keeps the
 * list's value order but, among items of the same value, alternates between products (printings) instead of taking
 * every copy of the first one. Pure.
 */
export function interleaveSameValue<T>(
  items: T[],
  valueOf: (x: T) => number | null | undefined,
  keyOf: (x: T) => string,
  // Close prices count as the same (Trevor, Dec 9 2026: Nihil Zero, Mega Brave and Mega Symphonia at 254-260 sat at
  // 1 copy while Aura Seeker and Abyss Eye had 91 and 175): `close` = share of the run's first value (0.1 = within 10%),
  // and `have` = copies already pooled per product, so the product the pools have fewest of goes first.
  opts: { close?: number; have?: Map<string, number> } = {},
): T[] {
  const out: T[] = [];
  const close = opts.close ?? 0;
  for (let i = 0; i < items.length; ) {
    const v = valueOf(items[i]) ?? 0;
    let j = i;
    while (j < items.length && Math.abs((valueOf(items[j]) ?? 0) - v) <= Math.abs(v) * close) j++;
    if (j === i) j = i + 1;
    const groups = new Map<string, T[]>();
    for (const x of items.slice(i, j)) {
      const k = keyOf(x);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(x);
    }
    const lists = opts.have
      ? [...groups].sort((a, b) => (opts.have!.get(a[0]) ?? 0) - (opts.have!.get(b[0]) ?? 0)).map((e) => e[1])
      : [...groups.values()];
    for (let r = 0; out.length < j; r++) for (const l of lists) if (r < l.length) out.push(l[r]);
    i = j;
  }
  return out;
}
/** Prices within this share of the higher one count as "similarly priced" for sealed variety (Trevor, Dec 9 2026: Journey
 * Together at 795 must swap in for Chaos Rising / Delta Reign at 695 and 30th Celebration at 995). */
export const VARIETY_CLOSE = 0.25;
/** Copies of each sealed product sitting in pools now (for variety ordering). */
async function pooledSealedCounts(db: Db) {
  const rows = await db.siteCopy.groupBy({ by: ["printingKey"], where: { status: "POOLED", kind: "sealed" }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.printingKey, r._count._all]));
}
export const sealedOnly = (pack: { itemKinds?: unknown }) => allowedKinds(pack).every((k) => k === "sealed");
/** Sealed products worth more than this (bits) sit in a sealed-only box at most PRICEY_SEALED_MAX copies at a time
 * (Trevor, Dec 10 2026: "2 at a time for any pack over $50", so one product can't swing luck, e.g. Roaring Skies). */
export const PRICEY_SEALED_BITS = 5000;
export const PRICEY_SEALED_MAX = 2;
/** Most copies of one printing a pool may hold. Sealed-only boxes have no limit except for pricey products (value > PRICEY_SEALED_BITS). */
export const copyCap = (pack: { itemKinds?: unknown }, value?: number | null) =>
  sealedOnly(pack) ? ((value ?? 0) > PRICEY_SEALED_BITS ? PRICEY_SEALED_MAX : Infinity) : MAX_COPIES_PER_POOL;
const copiesFullText = (cap: number) => `This pool already holds ${cap} copies of this ${cap === MAX_COPIES_PER_POOL ? "card" : "product"}.`;

/**
 * Drop planned cards that would put more than MAX_COPIES_PER_POOL copies of one printing in a pool (counting what's
 * pooled now, minus staged removals). Dropped cards just stay unpooled for a later restock.
 */
export async function capPlanCopies(db: Db, plan: Map<string, SiteCopy[]>) {
  if (!plan.size) return;
  const keys = [...new Set([...plan.values()].flat().map((c) => c.printingKey))];
  const rows = await db.siteCopy.groupBy({ by: ["packId", "printingKey"], where: { status: "POOLED", packId: { in: [...plan.keys()] }, printingKey: { in: keys } }, _count: { _all: true } });
  const have = new Map(rows.map((r) => [`${r.packId}|${r.printingKey}`, r._count._all]));
  const packs = await db.sitePack.findMany({ where: { id: { in: [...plan.keys()] } }, select: { id: true, itemKinds: true, tierMix: true, topTierMin: true } });
  const byId = new Map(packs.map((p) => [p.id, p]));
  const all = [...plan.values()].flat();
  const vals = new Map((await retailOf(db, all)).map((v, i) => [all[i].id, v]));
  // One Mythic at a time (Trevor, Dec 9 2026; Dec 10: an Auto Restock added Legendary Treasures beside Generations, which
  // pushed Generations down to Legendary): a Mythic-tier pack's pool never holds two Mythic-value copies.
  const mythics = new Map<string, number>();
  for (const p of packs) {
    if (!mythicOnlyByRefill(p, Number.MAX_SAFE_INTEGER)) continue;
    const pool = await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED" }, select: { printingKey: true, condition: true, retailBits: true } });
    mythics.set(p.id, (await retailOf(db, pool)).filter((v) => mythicOnlyByRefill(p, v ?? 0)).length);
  }
  for (const [packId, cards] of plan) {
    const pack = byId.get(packId);
    const kept = cards.filter((c) => {
      const k = `${packId}|${c.printingKey}`;
      const n = have.get(k) ?? 0;
      if (n >= (pack ? copyCap(pack, vals.get(c.id)) : MAX_COPIES_PER_POOL)) return false;
      if (pack && mythics.has(packId) && mythicOnlyByRefill(pack, vals.get(c.id) ?? 0)) {
        if (mythics.get(packId)! >= 1) return false;
        mythics.set(packId, 1);
      }
      have.set(k, n + 1);
      return true;
    });
    if (kept.length) plan.set(packId, kept);
    else plan.delete(packId);
  }
}

export async function stageRestock(db: PrismaClient, actor: string, packId: string, copyIds: unknown, mode: "add" | "remove") {
  await packOrThrow(db, packId);
  const ids = cleanIds(copyIds);
  if (!ids.length) throw new RestockError("Select cards first.");
  // Big batches (Auto-Pick For All Unpooled Cards can send hundreds to one pack) outran Prisma's 5 s default and
  // failed with "Transaction not found" (Dec 9 2026): longer timeout, and the event rows are written in one insert.
  return db.$transaction(async (tx) => {
    await lockPack(tx, packId);
    const pack = (await tx.sitePack.findUnique({ where: { id: packId } }))!;
    const events: Prisma.SiteCopyEventCreateManyInput[] = [];
    const restock = await stagedRestock(tx, packId);
    const where: Prisma.SiteCopyWhereInput =
      mode === "add" ? unpooledFree(true) : { status: "POOLED", packId, ownerId: null, restockId: null };
    let staged = 0;
    const blocked: { id: string; reason: string }[] = [];
    // Pool rules (Trevor, Nov 25): eligibility, value range and mix caps, checked against the pool as it will be
    // after this restock (current pool − staged removals + staged additions).
    let mix: Record<string, number> | null = null;
    let mixTotal = 0;
    const cands = mode === "add" ? await tx.siteCopy.findMany({ where: { id: { in: ids } } }) : [];
    const candValue = new Map((await retailOf(tx, cands)).map((v, i) => [cands[i].id, v]));
    const copies = new Map<string, number>();
    if (mode === "add") {
      const after = await tx.siteCopy.findMany({
        // (restockId is nullable: NOT alone would drop the unstaged NULL rows.)
        where: { OR: [{ packId, status: "POOLED", restockId: null }, { packId, status: "POOLED", restockId: { not: restock.id } }, { restockId: restock.id, status: { in: UNPOOLED_STATUSES } }] },
        select: { language: true, era: true, setName: true, printingKey: true },
      });
      for (const c of after) copies.set(c.printingKey, (copies.get(c.printingKey) ?? 0) + 1);
      if (hasCaps(pack)) {
        mix = typeCounts(after);
        mixTotal = after.length;
      }
    }
    for (const id of ids) {
      if (mode === "add") {
        const c = cands.find((x) => x.id === id);
        if (c) {
          const why = ruleBreak(pack, c, candValue.get(id) ?? null) ?? ((copies.get(c.printingKey) ?? 0) >= copyCap(pack, candValue.get(id)) ? copiesFullText(copyCap(pack, candValue.get(id))) : null);
          if (why) {
            blocked.push({ id, reason: why });
            continue;
          }
          if (mix) {
            const next = addType(mix, c);
            const cap = capBreak(pack, next, mixTotal + 1, c);
            if (cap) {
              blocked.push({ id, reason: cap });
              continue;
            }
          }
        }
      }
      // Conditional update: two staff staging the same copy at once can't both win.
      const n = await tx.siteCopy.updateMany({ where: { id, ...where }, data: { restockId: restock.id, autoRestock: false } });
      if (!n.count) continue;
      staged++;
      if (mode === "add") {
        const k = cands.find((x) => x.id === id)?.printingKey;
        if (k) copies.set(k, (copies.get(k) ?? 0) + 1);
      }
      if (mix) {
        const c = cands.find((x) => x.id === id)!;
        mix = addType(mix, c);
        mixTotal++;
      }
      events.push({ copyId: id, fromStatus: mode === "add" ? (cands.find((x) => x.id === id)?.status ?? "DRAFT") : "POOLED", toStatus: mode === "add" ? (cands.find((x) => x.id === id)?.status ?? "DRAFT") : "POOLED", actor, reason: `staged to ${mode === "add" ? "add to" : "remove from"} ${packId} pool` });
    }
    if (events.length) await tx.siteCopyEvent.createMany({ data: events });
    return { restockId: restock.id, staged, skipped: ids.length - staged, moved: staged, blocked: blocked.slice(0, 50) };
  }, { timeout: 60_000, maxWait: 15_000 });
}

/** Take copies out of whatever restock they're staged in. */
export async function unstageRestock(db: PrismaClient, actor: string, copyIds: unknown) {
  const ids = cleanIds(copyIds);
  if (!ids.length) throw new RestockError("Select cards first.");
  return db.$transaction(async (tx) => {
    const rows = await tx.siteCopy.findMany({ where: { id: { in: ids }, restockId: { not: null } }, select: { id: true, status: true, restockId: true } });
    const restocks = await tx.siteRestock.findMany({ where: { id: { in: rows.map((r) => r.restockId!) }, status: "STAGED" }, select: { id: true, packId: true } });
    const open = new Map(restocks.map((r) => [r.id, r.packId]));
    let unstaged = 0;
    for (const r of rows) {
      if (!open.has(r.restockId!)) continue;
      const n = await tx.siteCopy.updateMany({ where: { id: r.id, restockId: r.restockId }, data: { restockId: null } });
      if (!n.count) continue;
      unstaged++;
      await tx.siteCopyEvent.create({ data: { copyId: r.id, fromStatus: r.status, toStatus: r.status, actor, reason: `unstaged from ${open.get(r.restockId!)} restock` } });
    }
    return { unstaged, skipped: ids.length - unstaged };
  });
}

/**
 * Apply adds/removes to a pack pool and save the next version. Caller holds the pack lock and has
 * recorded the baseline. Copies that changed state since staging are released and skipped.
 */
/** Where a copy leaving a pool goes. Only singles (kind "card") can be listed in the Card Shop; slabs and sealed go to Draft. */
export const removedTo = (c: { kind?: string | null }, want: "FOR_SALE" | "DRAFT" = "FOR_SALE"): "FOR_SALE" | "DRAFT" =>
  want === "FOR_SALE" && (c.kind ?? "card") === "card" ? "FOR_SALE" : "DRAFT";

export async function applyRestock(
  tx: Tx,
  pack: { id: string; tierRules: unknown; cardsPerPack: number; priceBits: number },
  prev: { version: number | null },
  staged: SiteCopy[],
  restockId: string | null,
  meta: PoolWriteMeta,
  // Where removed cards go: back on the market by default; a pool fix holds them in Draft.
  removeTo: "FOR_SALE" | "DRAFT" = "FOR_SALE",
) {
  const packId = pack.id;
  const version = prev.version! + 1;
  const added: SiteCopy[] = [];
  const removed: string[] = [];
  for (const c of staged) {
    const lock = restockId ? { restockId } : { restockId: null };
    if (isUnpooled(c.status) && c.ownerId === null) {
      // Conditional on the status it had when staged: a market buy that won the race leaves it VAULTED and skips it.
      const n = await tx.siteCopy.updateMany({ where: { id: c.id, status: c.status, ownerId: null, ...lock }, data: { status: "POOLED", packId, restockId: null, autoRestock: false } });
      if (!n.count) continue;
      added.push(c);
      await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: c.status, toStatus: "POOLED", actor: meta.actor, reason: `restock v${version}: added to ${packId} pool` } });
    } else if (c.status === "POOLED" && c.packId === packId) {
      // Slabs and sealed never go to the Card Shop: a removed one waits in Draft.
      const to = removedTo(c, removeTo);
      const n = await tx.siteCopy.updateMany({ where: { id: c.id, status: "POOLED", packId, ...lock }, data: { status: to, packId: null, restockId: null } });
      if (!n.count) continue;
      removed.push(c.id);
      await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "POOLED", toStatus: to, actor: meta.actor, reason: `restock v${version}: removed from ${packId} pool` } });
    } else if (restockId) {
      await tx.siteCopy.updateMany({ where: { id: c.id, restockId }, data: { restockId: null } });
    }
  }
  if (!added.length && !removed.length) return null;
  return recordVersion(tx, pack, version, added, removed, restockId, meta);
}

/** Save pool version `version` for the pack as it stands now (after the moves): full id list, hash, re-ranked tiers, EV. */
export async function recordVersion(
  tx: Tx,
  pack: { id: string; tierRules: unknown; cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null },
  version: number,
  added: Pick<SiteCopy, "id" | "printingKey" | "condition" | "retailBits">[],
  removed: string[],
  restockId: string | null,
  meta: PoolWriteMeta,
) {
  const packId = pack.id;
  const pool = await tx.siteCopy.findMany({ where: { packId, status: "POOLED" }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true, restockId: true } });
  const ids = pool.map((c) => c.id).sort(cmp);
  const poolVals = await retailOf(tx, pool);
  // Pool safety check (Dec 16 2026): one check for every path that writes a pool version. Throws to roll back.
  await guardPoolWrite(tx, packId, pool, poolVals, added.map((c) => c.id), removed, meta);
  // Auto tiers (Trevor, Nov 25): new cutoffs from the pool as published, saved with this version.
  const tiered = await recomputeTiers(tx, packId);
  const rules = tiered ? tiered.rules : tierRules(pack.tierRules);
  const data = {
    status: "LIVE",
    version,
    addIds: added.map((c) => c.id).sort(cmp),
    removeIds: removed.sort(cmp),
    poolIds: ids,
    poolHash: poolHashOf(ids),
    poolSize: ids.length,
    tiers: await tierCounts(tx, added, rules),
    tierRules: rules,
    note: meta.note,
    actor: meta.actor,
    auto: meta.auto,
    // Multi-item packs record the EXACT EV of this pool (Dec 16 2026: the stored draw factor read 103% on a 1,282% pool).
    evPct: pack.cardsPerPack > 1 ? exactEvPct(pack, pool, poolVals.map((v) => v ?? 0)) : evPct(poolVals.reduce<number>((a, v) => a + (v ?? 0), 0), ids.length, pack),
    liveAt: new Date(),
  };
  return restockId ? tx.siteRestock.update({ where: { id: restockId }, data }) : tx.siteRestock.create({ data: { packId, ...data } });
}

type GuardCopy = { id: string; printingKey: string; language?: string | null; restockId: string | null };
/** Exact EV (evCounted copies) and Mythic count (copies at or over topTierMin, events' locked items left out when `event`). */
function guardState(
  pack: { cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null; tierMix?: unknown; topTierMin?: number | null },
  pool: readonly GuardCopy[],
  vals: readonly (number | null)[],
) {
  const idx = pool.map((_, i) => i).filter((i) => evCounted(pool[i]));
  const ev = idx.length >= Math.max(pack.cardsPerPack, 1) ? exactEvPct(pack, idx.map((i) => pool[i]), idx.map((i) => vals[i] ?? 0)) : null;
  const my = pool.map((_, i) => i).filter((i) => !(pool[i].restockId ?? "").startsWith(SPOTLIGHT_LOCK) && mythicOnlyByRefill(pack, vals[i] ?? 0));
  const packsLeft = Math.floor(idx.length / Math.max(pack.cardsPerPack, 1));
  const mythicPct = packsLeft && pack.priceBits ? (my.reduce((t, i) => t + (vals[i] ?? 0), 0) / (packsLeft * pack.priceBits)) * 100 : 0;
  const mythicFloorPct = packsLeft && pack.priceBits && pack.topTierMin ? ((MYTHIC_FLOOR_ROOM * pack.topTierMin) / (packsLeft * pack.priceBits)) * 100 : 0;
  return { ev, mythics: my.length, mythicPct, packsLeft, mythicFloorPct };
}
/** Most a Grail Escape card (added escape-locked, so it is a Mythic the EV planners don't count) may be worth before the
 *  pool safety check's Mythic rules refuse it: 0 when one more Mythic is over the count limit, Infinity when no rule
 *  applies (shared-pool packs, packs without a Mythic tier, guard not "on"). Mirrors guardPoolWrite (Dec 20 2026). */
export function escapeMythicRoom(
  pack: { id: string; cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null; tierMix?: unknown; topTierMin?: number | null },
  pool: readonly GuardCopy[],
  vals: readonly (number | null)[],
) {
  if (guardMode() !== "on" || isBlend(pack.id)) return Infinity;
  const rule = Array.isArray(pack.tierMix) && pack.tierMix.length === MYTHIC_MIX_LEN && pack.topTierMin != null ? mythicRuleFor(pack.id) : null;
  if (!rule) return Infinity;
  const st = guardState(pack, pool, vals);
  if (st.mythics + 1 > mythicCapFor(rule, st.packsLeft)) return 0;
  if (rule.sharePct == null || !st.packsLeft) return Infinity;
  const limit = st.mythics + 1 <= 1 ? Math.max(rule.sharePct, st.mythicFloorPct) : rule.sharePct;
  const base = st.packsLeft * pack.priceBits;
  return Math.max(0, Math.floor((limit / 100) * base - (st.mythicPct / 100) * base));
}
/** Sell Back share the loop rule uses: the normal offer plus Pack Pass Ultimate's +3% (the most anyone can get). */
export const GUARD_LOOP_SHARE = BUYBACK_SHARE + 0.03;
let guardSink: ((row: { packId: string; actor: string; note: string | null; refused: boolean; override: string | null; violations: GuardViolation[]; before: unknown; after: unknown }) => void) | null = null;
/** Where pool-guard alerts are written (outside the refused transaction, so the record survives the rollback). */
export function setPoolGuardSink(fn: typeof guardSink) {
  guardSink = fn;
}

/**
 * The pool safety check (pool-guard.ts) for one pool version: `pool`/`vals` = the pool after the change (moves done),
 * `addedIds`/`removedIds` = this version's moves. Refuses (throws PoolGuardRefused, rolling the transaction back) unless
 * SITE_POOL_GUARD is alert/off or staff typed an override; every refusal and override is reported to the sink.
 */
export async function guardPoolWrite(tx: Tx, packId: string, pool: readonly GuardCopy[], vals: readonly (number | null)[], addedIds: readonly string[], removedIds: readonly string[], meta: PoolWriteMeta) {
  const mode = guardMode();
  if (mode === "off") return;
  // Shared-pool packs: their own pool is only the chases (the union is what's drawn), so the money watch checks them.
  if (isBlend(packId)) return;
  // A list pack's own pool that only stocks its list (Chase): customers draw the list, which keeps its own EV range.
  if (listOnlyPool(packId)) return;
  const pack = await tx.sitePack.findUnique({ where: { id: packId } });
  if (!pack || isPrizePool(pack)) return;
  await refreshEvBoost(tx);
  const band = evBand(pack);
  const added = new Set(addedIds);
  const removed = removedIds.length ? await tx.siteCopy.findMany({ where: { id: { in: [...removedIds] } }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true, restockId: true } }) : [];
  const removedVals = removed.length ? await retailOf(tx, removed) : [];
  const keep = pool.map((_, i) => i).filter((i) => !added.has(pool[i].id));
  // Removed copies had restockId cleared by the move; a removed Box Hunt item came out at its event's end, so it's counted.
  const beforePool = [...keep.map((i) => pool[i]), ...removed.map((c) => ({ ...c, restockId: null }))];
  const beforeVals = [...keep.map((i) => vals[i]), ...removedVals];
  const mythicRule = Array.isArray(pack.tierMix) && pack.tierMix.length === MYTHIC_MIX_LEN && pack.topTierMin != null ? mythicRuleFor(packId) : null;
  const before = guardState(pack, beforePool, beforeVals);
  const after = guardState(pack, pool, vals);
  // A chase going in or out is checked against the pack's normal range, never the room the chase itself gives.
  const violations = evaluatePoolWrite({ packName: pack.title, band, loopShare: GUARD_LOOP_SHARE, before, after, mythicRule: meta.event ? null : mythicRule, slack: meta.event ? guardEventSlack() - chaseEvPts(pack) : guardSlack() });
  if (!violations.length) return;
  const override = !meta.auto && meta.override ? String(meta.override).trim().slice(0, 200) : null;
  const refused = mode === "on" && !override;
  console.warn(`[pool-guard] ${refused ? "REFUSED" : override ? "OVERRIDDEN" : "ALERT"} ${packId} by ${meta.actor} (${meta.note ?? ""}): ${violations.map((v) => v.message).join("; ")}`);
  try {
    guardSink?.({ packId, actor: meta.actor, note: meta.note, refused, override, violations, before, after });
  } catch {
    /* alerts never break a pool write */
  }
  if (refused) throw new PoolGuardRefused(packId, violations);
}

/**
 * Automatic restock batches checked against the pool safety check BEFORE they are written (Dec 17 2026: the Booster
 * Mystery Box's batch was routed and trimmed with the stored draw factor, then refused whole by the exact check every
 * 10 minutes, emailing Trevor each hour and keeping every waiting product out). Pure: returns the most of `batch` the
 * check allows, cheapest first (the priciest adds are the ones left waiting); [] when none fit. Same rules, slack and
 * Mythic rule as guardPoolWrite, so a batch that passes here is not refused there unless the pool changed meanwhile.
 */
export function fitBatchToGuard<T extends GuardCopy>(
  pack: { id: string; cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null; tierMix?: unknown; topTierMin?: number | null; targetEvPct: number | null; evBandPct: number; itemKinds?: unknown; kind?: string | null },
  pool: readonly GuardCopy[],
  poolVals: readonly (number | null)[],
  batch: readonly T[],
  batchVals: readonly (number | null)[],
  env: NodeJS.ProcessEnv = process.env,
): T[] {
  if (!batch.length || guardMode(env) !== "on" || isBlend(pack.id) || isPrizePool(pack)) return [...batch];
  const band = evBand(pack);
  const mythicRule = Array.isArray(pack.tierMix) && pack.tierMix.length === MYTHIC_MIX_LEN && pack.topTierMin != null ? mythicRuleFor(pack.id, env) : null;
  const before = guardState(pack, pool, poolVals);
  const order = batch.map((_, i) => i).sort((a, b) => (batchVals[a] ?? 0) - (batchVals[b] ?? 0));
  const passes = (m: number) => {
    const take = order.slice(0, m);
    const after = guardState(pack, [...pool, ...take.map((i) => batch[i])], [...poolVals, ...take.map((i) => batchVals[i])]);
    // Only whether it passes matters here: the name is never shown.
    return !evaluatePoolWrite({ packName: pack.id, band, loopShare: GUARD_LOOP_SHARE, before, after, mythicRule, slack: guardSlack(env) }).length;
  };
  if (passes(order.length)) return [...batch];
  // Largest passing prefix (EV rises with each pricier add, so this is close to monotone; the result is re-checked).
  let lo = 0,
    hi = order.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (passes(mid)) lo = mid;
    else hi = mid - 1;
  }
  while (lo > 0 && !passes(lo)) lo--;
  return order.slice(0, lo).map((i) => batch[i]);
}

/** Publish the pack's staged restock now: apply it and save the next pool version. */
export async function publishRestock(db: PrismaClient, actor: string, packId: string, note?: unknown, override?: unknown) {
  await refreshDrawFactors(db);
  const pack = await packOrThrow(db, packId);
  const text = typeof note === "string" ? note.trim().slice(0, 200) || null : null;
  return db.$transaction(
    async (tx) => {
      await lockPack(tx, packId);
      const prev = await ensureBaseline(tx, packId, actor);
      const restock = await tx.siteRestock.findFirst({ where: { packId, status: "STAGED" } });
      const staged = restock ? await tx.siteCopy.findMany({ where: { restockId: restock.id } }) : [];
      if (!restock || !staged.length) throw new RestockError("Stage cards for this restock first.");
      // Staff override of the pool safety check (Dec 16 2026): a typed reason, logged and alerted.
      const why = typeof override === "string" && override.trim().length >= 4 ? override.trim().slice(0, 200) : null;
      const out = await applyRestock(tx, pack, prev, staged, restock.id, { actor, note: text, auto: false, override: why });
      if (!out) throw new RestockError("None of the staged cards can be applied. Review the restock.");
      return out;
    },
    { timeout: 20_000 },
  );
}

// ---------- EV (internal only) and automatic buyback restocks ----------

/** Poke-Collect retail of each copy (the copy's own retail if set, else the printing+condition price). */
export async function retailOf(db: Db, copies: Pick<SiteCopy, "printingKey" | "condition" | "retailBits">[]) {
  const keys = [...new Set(copies.map((c) => priceKey(c.printingKey, c.condition)))];
  const prices = keys.length ? await db.sitePrice.findMany({ where: { printingKey: { in: keys } } }) : [];
  const byKey = new Map(prices.map((p) => [p.printingKey, p.retailBits]));
  return copies.map((c) => c.retailBits ?? byKey.get(priceKey(c.printingKey, c.condition)) ?? null);
}
export async function retailSum(db: Db, copies: Pick<SiteCopy, "printingKey" | "condition" | "retailBits">[]) {
  return (await retailOf(db, copies)).reduce<number>((a, v) => a + (v ?? 0), 0);
}

/**
 * EV % = pool's Poke-Collect retail ÷ (packs left × pack price) × 100, with packs left counted exactly
 * (cards ÷ cards per pack). 110 means the remaining pool is worth 110% of what its packs sell for.
 */
export function evPct(retailBits: number, cards: number, pack: { cardsPerPack: number; priceBits: number; id?: string }) {
  if (!cards || !pack.priceBits) return null;
  const f = pack.cardsPerPack > 1 && pack.id ? drawFactors.get(pack.id) ?? 1 : 1;
  return Math.round(((retailBits * pack.cardsPerPack * f) / (cards * pack.priceBits)) * 10_000) / 100;
}

/**
 * Draw factor for multi-item packs (Trevor, Dec 9 2026: Booster Mystery Box sold back for more than its price).
 * A pack never repeats a printing (rule 2) and may cap Japanese items (rule 3), so a printing with many copies is in
 * fewer packs than its share of the pool, and rare pricey ones in more. The pool average × items per pack missed that
 * (box showed 98.5%, really ~112%). factor = exact expected pack value from the draw's own odds ÷ (average × items);
 * evPct multiplies by it. Refreshed from the live pools whenever pool states are read (single site process).
 */
const drawFactors = new Map<string, number>();
export function drawFactorOf(packId: string) {
  return drawFactors.get(packId) ?? 1;
}
export function computeDrawFactor(
  pool: readonly { id: string; printingKey: string; language?: string | null }[],
  values: readonly number[],
  pack: { cardsPerPack: number; maxJapanese?: number | null; minBoxBits?: number | null },
) {
  const k = pack.cardsPerPack;
  if (k <= 1 || pool.length < k) return 1;
  const order = pool.map((c, i) => i).sort((a, b) => (pool[a].id < pool[b].id ? -1 : pool[a].id > pool[b].id ? 1 : 0));
  const ordered = order.map((i) => pool[i]);
  const vals = order.map((i) => values[i] ?? 0);
  const total = vals.reduce((a, v) => a + v, 0);
  if (total <= 0) return 1;
  const cap = pack.maxJapanese != null ? { flags: ordered.map((c) => c.language === "Japanese"), max: pack.maxJapanese } : null;
  const odds = distinctOdds(printingGroups(ordered), k, () => "x", new Set(), cap, pack.minBoxBits ? { values: vals, min: pack.minBoxBits } : null);
  const exact = odds.copy.reduce((a, x, i) => a + x * vals[i], 0);
  const naive = (total * k) / ordered.length;
  return exact > 0 && naive > 0 ? exact / naive : 1;
}
/**
 * Exact EV % of a pool (Dec 16 2026, Box Hunt incident): the pool's value at the odds the draw really uses (different
 * printings per pack, Japanese cap, box minimum), computed for THIS set of copies. evPct() reuses a draw factor measured on the live
 * pool, which goes stale as soon as a plan adds or removes whole printings: on Dec 16 the automatic Reshuffle kept
 * reporting "103%" while it stripped the Booster Mystery Box from ~40 products to 13 and the real EV went to 1,282%.
 */
export function exactEvPct(
  pack: { cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null },
  pool: readonly { id: string; printingKey: string; language?: string | null }[],
  values: readonly number[],
) {
  if (!pool.length || !pack.priceBits) return null;
  const total = values.reduce<number>((a, v) => a + (v ?? 0), 0);
  const k = Math.max(pack.cardsPerPack, 1);
  const f = k > 1 ? computeDrawFactor(pool, values, pack) : 1;
  return Math.round(((total * k * f) / (pool.length * pack.priceBits)) * 10_000) / 100;
}

/**
 * Hard stop (Trevor, Dec 16 2026: "it should have never gotten above the normal range"): a pack whose exact EV is more
 * than SITE_EV_HARD_STOP points (default 5) over the top of its band can't be opened until restocks bring it back.
 * "off" turns the stop off. Packs without a Target EV (prize pools, shared-pool packs) have no stop here.
 */
export function evHardStop(pack: { targetEvPct: number | null; evBandPct: number; itemKinds?: unknown }, env: NodeJS.ProcessEnv = process.env) {
  const raw = (env.SITE_EV_HARD_STOP ?? "").trim().toLowerCase();
  if (raw === "off") return null;
  const band = evBand(pack);
  if (!band) return null;
  const n = Number(raw);
  const over = raw && Number.isFinite(n) && n >= 0 && n <= 50 ? n : 5;
  return band.hi + over;
}
/** Copies counted in a pool's EV: everything but a Grail Escape card riding in for the hour (spotlight locks count). */
export const evCounted = (c: { restockId: string | null }) => !isEscapeLock(c.restockId) || c.restockId!.startsWith(SPOTLIGHT_LOCK);
/** Exact EV % of planner cards (RebalanceCard: key = printing). */
export const exactEvCards = (pack: { cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null }, cards: readonly { id: string; key: string; language?: string | null; v: number }[]) =>
  exactEvPct(pack, cards.map((c) => ({ id: c.id, printingKey: c.key, language: c.language })), cards.map((c) => c.v));
/**
 * Is this pool over its pack's hard stop? (pure; the open paths and the catalog call it). `priceBits` must be the LIST
 * price (a Pack Sale is a separate decision). Returns { ev, stop } when openings must pause, else null.
 */
export function overHardStop(
  pack: { id?: string; kind?: string | null; targetEvPct: number | null; evBandPct: number; itemKinds?: unknown; cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null },
  pool: readonly { id: string; printingKey: string; language?: string | null; restockId: string | null }[],
  values: readonly number[],
  env: NodeJS.ProcessEnv = process.env,
) {
  if (isPrizePool(pack)) return null;
  // The Madness Box has no Target EV: its list keeps the range, and this stops it when the cheap items have run out.
  const list = pack.id ? LIST_RULES[pack.id] : undefined;
  const stop = list?.mix ? list.hiPct + list.mix.stopOver + evBoostPts({ id: pack.id! }) : evHardStop(pack, env);
  if (stop == null) return null;
  const idx = pool.map((_, i) => i).filter((i) => evCounted(pool[i]));
  if (idx.length < Math.max(pack.cardsPerPack, 1)) return null;
  const ev = exactEvPct(pack, idx.map((i) => pool[i]), idx.map((i) => values[i] ?? 0));
  return ev != null && ev > stop ? { ev, stop } : null;
}

/** Most pooled copies one automatic Reshuffle may take out of a multi-item pack: 10% of the pool (Dec 16 2026). */
export const AUTO_REMOVE_SHARE = 0.1;
/** Most extra Legendary copies one Mythic refill may swap back out to make room for the Mythic (Trevor, Dec 17 2026). */
export const MYTHIC_SWAP_MAX = 20;

/**
 * Pick the biggest version of a plan whose EXACT result is safe (Dec 16 2026). `plan(m)` = the plan limited to m moves.
 * Safe = exact EV after lands inside the band, or moves closer to the aim without going above max(before, band top).
 * Tries the full plan, then halves the move limit until a safe one is found (0 moves = change nothing).
 */
export function safestPlan<P extends { adds: { id: string }[]; removes: { id: string }[] }>(
  band: { lo: number; hi: number; aim: number },
  before: number | null,
  plan: (maxMoves: number) => P,
  exactAfter: (p: P) => number | null,
  full = 500,
) {
  const dist = (ev: number) => Math.abs(ev - band.aim);
  const ok = (ev: number | null) => {
    if (ev == null) return false;
    if (ev >= band.lo && ev <= band.hi) return true;
    if (before == null) return false;
    return dist(ev) < dist(before) - 1e-9 && ev <= Math.max(before, band.hi);
  };
  for (let m = full; m >= 1; m = Math.floor(m / 2)) {
    const p = plan(m);
    if (!p.adds.length && !p.removes.length) return { plan: p, after: before, moves: 0 };
    const after = exactAfter(p);
    if (ok(after)) return { plan: p, after, moves: m };
  }
  return { plan: plan(0), after: before, moves: 0 };
}

export async function refreshDrawFactors(db: Db) {
  const packs = await db.sitePack.findMany({ where: { cardsPerPack: { gt: 1 } }, select: { id: true, cardsPerPack: true, maxJapanese: true, minBoxBits: true } });
  for (const p of packs) {
    // The Madness Box draws its list, not the few slabs in its own pool.
    const pool = LIST_RULES[p.id]?.mix
      ? await listedCopies(db, p.id)
      : await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED" }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true } });
    const values = (await retailOf(db, pool)).map((v) => v ?? 0);
    drawFactors.set(p.id, computeDrawFactor(pool, values, p));
  }
}

// Wizards of the Coast era (1999–2003) sets. Card Broker can send `era` to override.
const VINTAGE_SETS = /^(base set|base set 2|jungle|fossil|team rocket|gym heroes|gym challenge|neo |legendary collection|expedition|aquapolis|skyridge|southern islands|wizards black star|wotc)/i;
export function eraOf(c: Pick<SiteCopy, "era" | "setName">) {
  if (c.era === "Modern" || c.era === "Vintage") return c.era;
  return VINTAGE_SETS.test(c.setName.trim()) ? "Vintage" : "Modern";
}
const list = (raw: unknown) => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase()) : null);
export function eligible(pack: { languages: unknown; eras: unknown }, c: Pick<SiteCopy, "language" | "era" | "setName">) {
  const langs = list(pack.languages);
  const eras = list(pack.eras);
  if (langs && !langs.includes(c.language.toLowerCase())) return false;
  if (eras && !eras.includes(eraOf(c).toLowerCase())) return false;
  return true;
}

export type PoolState = {
  pack: Awaited<ReturnType<PrismaClient["sitePack"]["findMany"]>>[number];
  cards: number;
  retail: number;
  top: number;
  topTier: string;
  mix?: Mix;
  /** Cards per mix tier by the pack's tier floors (tier-aware routing); absent when the pack has no full set of floors. */
  tiers?: number[];
  /** Paid + free openings per hour over the last DEMAND_WINDOW_HOURS (busiest packs first); absent = unknown. */
  opensPerHour?: number;
  /** Legendary-or-better copies per chase card (chaseKey), for the Top Chases rule (MIN_CHASES). */
  chases?: Map<string, number>;
};

/** The pack's tier floors for routing (see floorLadder), or null when it lacks a floor for some tier. */
export function routeFloors(pack: Pick<PoolState["pack"], "tierMix" | "topTierMin">) {
  return floorLadder(tierMix(pack.tierMix), pack.topTierMin ?? null);
}
/** Count a card in (or, with sign -1, out of) the pool state's per-tier tally. */
function countTier(st: PoolState, value: number, sign: 1 | -1 = 1) {
  const floors = routeFloors(st.pack);
  if (!floors) return;
  st.tiers ??= floors.map(() => 0);
  const t = floorTier(value, floors);
  st.tiers[t] = Math.max(0, (st.tiers[t] ?? 0) + sign);
}
/** Packs left in a pool (cards / cards per pack). */
export const packsLeft = (st: { cards: number; pack: { cardsPerPack: number } }) => st.cards / Math.max(st.pack.cardsPerPack, 1);
type StockState = { cards: number; pack: { cardsPerPack: number }; opensPerHour?: number };
/** Hours until the pool runs out at its recent opening rate (Infinity when nobody has opened it lately). */
export const stockHours = (st: StockState) => (st.opensPerHour && st.opensPerHour > 0 ? packsLeft(st) / st.opensPerHour : Infinity);
/**
 * Low packs first (Dec 8 2026): under LOW_PACKS packs left, or under LOW_HOURS hours of stock at the recent opening
 * rate (busiest packs first, Dec 8 2026), a pool gets first claim on cards that fit it.
 */
export const isLowPack = (st: StockState) => packsLeft(st) < LOW_PACKS || stockHours(st) < LOW_HOURS;
/** How urgently a pool needs cards, 0 (fine) to 1 (empty): the worse of the packs-left and hours-left shortfalls. */
export const lowUrgency = (st: StockState) =>
  Math.max(0, (LOW_PACKS - packsLeft(st)) / LOW_PACKS, Number.isFinite(stockHours(st)) ? (LOW_HOURS - stockHours(st)) / LOW_HOURS : 0);
/** Lane order for tier fill: the pool that runs out soonest goes first (packs left breaks ties for idle pools). */
const runOutKey = (st: StockState) => (Number.isFinite(stockHours(st)) ? stockHours(st) : 1e6 + packsLeft(st));
/** Tier check for one card in one pack: null = the pack has no floors (no tier check). */
export function tierCheck(value: number, st: PoolState) {
  const floors = routeFloors(st.pack);
  if (!floors) return null;
  return tierNeed(value, tierMix(st.pack.tierMix), floors, st.tiers ?? floors.map(() => 0), st.cards, isLowPack(st));
}

/** The tier "Top-tier minimum per 100 packs" and the last-top-card guard count. Mythic (Dec 9 2026) sits above it and is
 *  only filled by its own tiny share, so a Mythic tier never makes a pool look short of hits. */
export const topTierOf = (rules: TierRule[]) => [...rules].reverse().find((r) => r.name !== MYTHIC)?.name ?? rules[rules.length - 1].name;

/**
 * Top Chases (Trevor, Dec 12 2026: "too few Legendaries in a few packs, so an Epic shows in the top three pulls").
 * A pack should hold at least MIN_CHASES different Legendary-or-better cards (same card + condition counts once, as the
 * pack page groups them). While a pack is short, a new chase card may join it even if the Legendary tier looks full
 * (its pct is the old share), routing and tier fill try such a card first, and the hourly EV fix won't take one out
 * that would leave the pack short. The EV ceiling and every Pool Rule still apply, so nothing goes in that breaks EV.
 */
export const MIN_CHASES = 3;
export const LEGENDARY = "Legendary";
/** Tiers a shared-pool pack may hold over their share (planBlendFill); its value band is the limit there. */
const LOW_TIERS = new Set(["Common", "Uncommon", "Rare"]);
export const chaseKey = (c: { printingKey?: string | null; key?: string; condition?: string | null }) =>
  `${c.printingKey ?? c.key ?? ""}|${conditionName(c.condition) ?? ""}`;
/** Legendary or Mythic in this pack: by its tier floors when it has a full set, else by its saved tier cutoffs. */
export function isChase(value: number | null, pack: { tierMix?: unknown; topTierMin?: number | null; tierRules?: unknown }) {
  if (value == null || !(value > 0)) return false;
  const mix = tierMix(pack.tierMix);
  const floors = floorLadder(mix, pack.topTierMin ?? null);
  if (floors) {
    const li = mix.findIndex((m) => m.name === LEGENDARY);
    return li >= 0 && floorTier(value, floors) >= li;
  }
  const name = tierFor(value, tierRules(pack.tierRules));
  return name === LEGENDARY || name === MYTHIC;
}
/** Count a card in (sign 1) or out of (sign -1) a pool state's chase tally (no-op below Legendary). */
export function noteChase(st: PoolState, c: object, value: number | null, sign: 1 | -1 = 1) {
  // A LEGEND half, BREAK or Energy card never counts as one of the pack's chases (chaseAppeal, Dec 14 2026).
  if (!isChase(value, st.pack) || chaseAppeal(c as AppealCard) === 0) return;
  st.chases ??= new Map();
  const k = chaseKey(c as { printingKey?: string | null; condition?: string | null });
  const n = (st.chases.get(k) ?? 0) + sign;
  if (n > 0) st.chases.set(k, n);
  else st.chases.delete(k);
}
export const chasesShort = (st: PoolState) => (st.chases?.size ?? 0) < MIN_CHASES;
/** True when this card would add a new chase card to a pack that is short of MIN_CHASES. */
export const fillsChase = (st: PoolState, c: object, value: number) =>
  chasesShort(st) && isChase(value, st.pack) && chaseAppeal(c as AppealCard) > 0 && !st.chases?.has(chaseKey(c as { printingKey?: string | null; condition?: string | null }));

/** Openings per hour per pack over the last DEMAND_WINDOW_HOURS (reversed ones left out; staff demo gifts too). */
export async function openingsPerHour(db: Db, now = new Date()) {
  const since = new Date(now.getTime() - DEMAND_WINDOW_HOURS * 3_600_000);
  const rows = await db.siteOpening.groupBy({ by: ["packId"], where: { createdAt: { gte: since }, demo: false, reversedAt: null }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.packId, r._count._all / DEMAND_WINDOW_HOURS]));
}

export async function poolStates(db: Db) {
  await refreshDrawFactors(db);
  const packs = await db.sitePack.findMany({ orderBy: { sortOrder: "asc" } });
  const pooled = await db.siteCopy.findMany({
    where: { status: "POOLED", packId: { not: null }, ...evCountedPool() },
    select: { packId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, setName: true, name: true, finish: true, kind: true },
  });
  const values = await retailOf(db, pooled);
  const opens = await openingsPerHour(db);
  const states = new Map<string, PoolState>();
  for (const p of packs)
    states.set(p.id, { pack: p, cards: 0, retail: 0, top: 0, topTier: topTierOf(tierRules(p.tierRules)), mix: typeCounts([]), opensPerHour: opens.get(p.id) ?? 0 });
  pooled.forEach((c, i) => {
    const st = states.get(c.packId!);
    if (!st) return;
    st.cards++;
    st.retail += values[i] ?? 0;
    st.mix = addType(st.mix!, c);
    countTier(st, values[i] ?? 0);
    noteChase(st, c, values[i] ?? 0);
    if (tierFor(values[i], tierRules(st.pack.tierRules)) === st.topTier) st.top++;
  });
  // Shared-pool demand (Dec 15 2026): a blended opening takes its cards from the source pools, so each source's
  // opening rate includes its share of the blend's draws (by cards in pool). A retired pool (Bit, Collector after
  // Dec 18) has no openings of its own, yet still counts as busy for "busiest packs first" routing.
  for (const [blendId, sources] of blendConfig()) {
    const b = states.get(blendId);
    if (!b?.opensPerHour) continue;
    const srcs = sources.map((id) => states.get(id)).filter((x): x is PoolState => !!x && x.cards > 0);
    const total = srcs.reduce((a, x) => a + x.cards, 0);
    if (!total) continue;
    const cardsPerHour = b.opensPerHour * Math.max(1, b.pack.cardsPerPack);
    for (const x of srcs) x.opensPerHour = (x.opensPerHour ?? 0) + (cardsPerHour * x.cards) / total / Math.max(1, x.pack.cardsPerPack);
  }
  return states;
}

/**
 * Where one card should go: the eligible pack with a target whose EV it moves closest to target (or keeps in
 * band), favouring packs short of their top-tier minimum, then the pack with fewer packs left. null = none.
 */
export function routeCard(value: number, card: RuleCard, states: Iterable<PoolState>, opts: { build?: boolean; lowTiersOpen?: boolean } = {}) {
  let best: { st: PoolState; score: number } | null = null;
  for (const st of states) {
    const p = st.pack;
    if (isPrizePool(p) || p.targetEvPct == null || restockEnded(p) || autoBreak(p, card, value)) continue;
    if (mythicOnlyByRefill(p, value)) continue; // Mythics only via the Mythic refill (Dec 16 2026)
    if (st.mix && capBreak(p, addType(st.mix, card), st.cards + 1, card)) continue;
    const before = evPct(st.retail, st.cards, p);
    const after = evPct(st.retail + value, st.cards + 1, p)!;
    const { lo, hi, aim } = evBand(p)!;
    const gapBefore = before == null ? Infinity : Math.abs(before - aim);
    const gapAfter = Math.abs(after - aim);
    const inBand = after >= lo && after <= hi;
    const isTop = tierFor(value, tierRules(p.tierRules)) === st.topTier;
    const shortTop = p.minTopPer100 != null && st.top < Math.ceil(((st.cards + 1) * p.minTopPer100) / 100);
    const improvement = Number.isFinite(gapBefore) ? gapBefore - gapAfter : 100;
    // Tier-aware (Dec 3 2026): never into a tier already over its share; prefer the pack whose tier is shortest.
    const tier = tierCheck(value, st);
    const chase = fillsChase(st, card, value);
    // Shared-pool packs (Dec 28 2026): their sources' cards swing the low tiers' shares, so only Epic and up are held to theirs.
    if (tier?.full && !chase && !(opts.lowTiersOpen && LOW_TIERS.has(tier.name))) continue;
    const need = tier ? Math.max(-5, Math.min(5, tier.need)) : 0;
    if (opts.build) {
      // Build Mode: the band's bottom is ignored; the only EV check is the loop ceiling (EV_CEILING) (a card may go past
      // it only if it moves an already-high pool back toward target). Packs fill evenly: fewest packs left first.
      if (after > ceilingFor(p) && !(before != null && gapAfter < gapBefore)) continue;
      const packsLeft = st.cards / Math.max(p.cardsPerPack, 1);
      const score = (isTop && shortTop ? 1e9 : 0) + (chase ? 1e9 : 0) - packsLeft * 1000 + need * 100 + Math.max(-100, Math.min(100, improvement));
      if (!best || score > best.score) best = { st, score };
      continue;
    }
    if (!inBand && !(gapAfter < gapBefore)) continue; // would push the pool (further) out of band
    // Low packs first (Dec 8 2026): a pool under LOW_PACKS packs left, or under LOW_HOURS hours of stock at its
    // opening rate, outranks fuller pools the card also fits; the sooner it runs out, the stronger the claim.
    const low = lowUrgency(st) * LOW_PACKS * 3;
    const score = (isTop && shortTop ? 1000 : 0) + (chase ? 1000 : 0) + improvement * 10 + need * 5 + low - st.cards / Math.max(p.cardsPerPack, 1) / 1000;
    if (!best || score > best.score) best = { st, score };
  }
  return best?.st ?? null;
}

/**
 * Why `routeCard` wouldn't put this card in this pack right now (staff diagnostics, Nov 29 2026). Short, grouped
 * reason; null = it would fit (it lost to another pack, or the batch trim dropped it).
 */
export function routeRefusal(value: number, card: RuleCard, st: PoolState, opts: { build?: boolean } = {}) {
  const p = st.pack;
  if (isPrizePool(p)) return "Prize pool";
  if (p.targetEvPct == null) return "No Target EV set";
  if (restockEnded(p)) return "This limited pack has ended";
  if (!kindOk(p, card)) return "Not an item type this pack takes";
  if (copyKind(card) === "slab" && hasPermanentSlabs(p)) return "Permanent slabs are placed by their own clock";
  if (waitingForVideo(p, card)) return VIDEO_WAIT;
  if (!eligible(p, card)) return "Not an eligible language or era";
  if (!conditionOk(p, card)) return "Not an eligible condition";
  if (p.minValueBits != null && value < p.minValueBits) return "Below the minimum card value";
  if (p.maxValueBits != null && value > p.maxValueBits) return "Above the maximum card value";
  if (st.mix && capBreak(p, addType(st.mix, card), st.cards + 1, card)) return "A Max % cap is full";
  const tier = tierCheck(value, st);
  if (tier?.full && !fillsChase(st, card, value)) return `The ${tier.name} tier is full`;
  const before = evPct(st.retail, st.cards, p);
  const after = evPct(st.retail + value, st.cards + 1, p)!;
  const { lo, hi, aim } = evBand(p)!;
  const closer = before != null && Math.abs(after - aim) < Math.abs(before - aim);
  if (opts.build) return after > ceilingFor(p) && !closer ? `Would push EV over ${evPctLabel(ceilingFor(p))}` : null;
  if (after >= lo && after <= hi) return null;
  if (before == null || closer) return null;
  return after > hi ? "Would push EV above the band" : "Would pull EV below the band";
}

/**
 * Tier-aware Build Mode fill (Trevor, Dec 3 2026). Routing card by card from the highest value down hands each pack
 * one narrow value slice, and then the tier floors squeeze out whole tiers. This planner works the other way round:
 * the pack with the fewest packs left takes its turn, picks the tier furthest under its mix share (one that isn't
 * full), and takes the free card in that tier whose value lands its EV closest to the target, never past the loop
 * ceiling. A pack stops when no tier can take a card. Only packs with a full set of tier floors (routeFloors) and a
 * Target EV take part; the states are updated in place. Returns the cards planned per pack.
 */
/** A pack holds room for hits when its cheapest top-tier card is at least this many times a card's share of the price. */
const HIT_ROOM_RATIO = 8;
export type TierFillOpts<C> = {
  /** Stop a pack once its pool holds this many cards (Fresh Shuffle: keep each pool its old size). */
  caps?: Map<string, number>;
  /** True when the card sat in this pack before (Fresh Shuffle): such cards are picked only when no fresh card fits about as well. */
  stale?: (c: C, packId: string) => boolean;
  /** Copies per printing already planned per pack (key = printing); with it no pack gets more than MAX_COPIES_PER_POOL of one card. */
  copies?: Map<string, Map<string, number>>;
  keyOf?: (c: C) => string;
};
export function planTierFill<C extends RuleCard>(states: PoolState[], cards: { c: C; v: number }[], opts: TierFillOpts<C> = {}) {
  type Lane = {
    st: PoolState;
    floors: number[];
    mix: ReturnType<typeof tierMix>;
    bands: { c: C; v: number; i: number }[][];
    done: boolean;
    /** Typical top-tier card: the median of the eligible top band. */
    topAvg: number;
    /** Set once due top-tier cards keep failing to fit (EV, caps): stop holding room for hits. */
    noTop: boolean;
    /** Picks in a row where a due top-tier card didn't fit. */
    miss: number;
  };
  const used = new Uint8Array(cards.length);
  const lanes: Lane[] = [];
  for (const st of states) {
    const p = st.pack;
    const floors = routeFloors(p);
    if (!floors || isPrizePool(p) || p.targetEvPct == null || restockEnded(p) || !evBand(p)) continue;
    const mix = tierMix(p.tierMix);
    const bands: Lane["bands"] = floors.map(() => []);
    cards.forEach((x, i) => {
      // Mythic-value copies join only through the Mythic refill, one at a time (Dec 16 2026: Auto-Pick put a 55,495
      // Legendary Treasures pack into the Booster Mystery Box beside its Mythic, EV 102.5 -> 105.1).
      if (x.v > 0 && !autoBreak(p, x.c, x.v) && !mythicOnlyByRefill(p, x.v)) bands[floorTier(x.v, floors)].push({ ...x, i });
    });
    st.tiers ??= floors.map(() => 0);
    // Typical hit: the median free top-tier card, but never more than the pack can afford once the other tiers sit at
    // their cheap end (10th percentile) (if even the cheapest hit can't be afforded, no room is held and hits only go in if they fit).
    const q = (xs: number[], f: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length * f)] : 0);
    const med = (xs: number[]) => q(xs, 0.5);
    const top = floors.length - 1;
    const per = p.priceBits / Math.max(p.cardsPerPack, 1);
    // While room is held the lower tiers take their cheapest cards, so price them near the bottom of each band.
    const lowSpend = mix.slice(0, top).reduce((a, m, t) => a + (m.pct / 100) * (q(bands[t].map((x) => x.v), 0.1) || floors[t]), 0);
    const afford = mix[top].pct > 0 ? ((evBand(p)!.aim / 100) * per - lowSpend) / (mix[top].pct / 100) : 0;
    const tops = bands[top].map((x) => x.v).sort((a, b) => a - b);
    const typical = Math.min(med(tops), afford);
    // Only for packs whose cheapest hit is far above a card's share of the price (Booster: $25 hits on $2.40 a card).
    // Elsewhere the plain closest-to-target pick already lands hits, and holding room would cost cards and EV.
    const farHits = tops.length > 0 && tops[0] >= HIT_ROOM_RATIO * per;
    const topAvg = farHits && typical >= tops[0] ? Math.max(typical, tops[0]) : 0;
    lanes.push({ st, floors, mix, bands, done: false, topAvg, noTop: !topAvg, miss: 0 });
  }
  const plan = new Map<string, C[]>();
  for (let guard = 0; guard < cards.length + lanes.length; guard++) {
    const open = lanes.filter((l) => !l.done);
    if (!open.length) break;
    const lane = open.reduce((a, b) => (runOutKey(b.st) < runOutKey(a.st) ? b : a));
    const { st, mix } = lane;
    const p = st.pack;
    const cap = opts.caps?.get(p.id);
    if (cap != null && st.cards >= cap) {
      lane.done = true;
      continue;
    }
    const keyCounts = opts.copies && opts.keyOf ? (opts.copies.get(p.id) ?? opts.copies.set(p.id, new Map()).get(p.id)!) : null;
    const { aim } = evBand(p)!;
    const per = p.priceBits / Math.max(p.cardsPerPack, 1);
    const topTier = mix.length - 1;
    const before = evPct(st.retail, st.cards, p);
    // Room for the hits (Dec 3 2026: Booster needs real top cards): lower-tier picks aim under the target by the
    // top-tier cards now due (its share so far minus what it has, while free top cards remain), at a typical top value.
    // The room is sized to the hit that would go in next (the free top card nearest the typical value).
    let nextTop = 0;
    let topLeft = 0;
    for (const x of lane.bands[topTier]) {
      if (used[x.i]) continue;
      topLeft++;
      if (!nextTop || Math.abs(x.v - lane.topAvg) < Math.abs(nextTop - lane.topAvg)) nextTop = x.v;
    }
    const due = lane.noTop ? 0 : Math.min(topLeft, Math.max(0, (mix[topTier].pct / 100) * (st.cards + 1) - st.tiers![topTier]));
    const lowWant = (aim / 100) * per * (st.cards + 1) - st.retail - due * nextTop;
    const order = mix.map((_, t) => t).sort((a, b) => (mix[b].pct / 100) * (st.cards + 1) - st.tiers![b] - ((mix[a].pct / 100) * (st.cards + 1) - st.tiers![a]));
    let pick: { c: C; v: number; i: number; t: number } | null = null;
    // Top Chases: while the pack holds fewer than MIN_CHASES different Legendary cards, take the most desirable
    // (chaseAppeal, Dec 14 2026), then cheapest, new one that fits (EV ceiling, caps, copy limit) before anything else.
    const ct = mix.findIndex((m) => m.name === LEGENDARY);
    if (ct >= 0 && chasesShort(st))
      for (const x of lane.bands[ct]) {
        if (used[x.i] || !fillsChase(st, x.c, x.v)) continue;
        if (pick && (chaseAppeal(pick.c as AppealCard) > chaseAppeal(x.c as AppealCard) || (chaseAppeal(pick.c as AppealCard) === chaseAppeal(x.c as AppealCard) && pick.v <= x.v))) continue;
        const after = evPct(st.retail + x.v, st.cards + 1, p)!;
        if (after > ceilingFor(p) && !(before != null && Math.abs(after - aim) < Math.abs(before - aim))) continue;
        if (st.mix && capBreak(p, addType(st.mix, x.c), st.cards + 1, x.c)) continue;
        if (keyCounts && (keyCounts.get(opts.keyOf!(x.c)) ?? 0) >= copyCap(p, x.v)) continue;
        pick = { ...x, t: ct };
      }
    for (const t of pick ? [] : order) {
      if ((mix[t].pct / 100) * (st.cards + 1) - st.tiers![t] < -tierSlack(t, st.cards, isLowPack(st))) continue;
      // A hit goes in only once a whole one is due, when the room held for it covers it.
      if (!lane.noTop && t === topTier && st.cards > 0 && due < 1) continue;
      const want = t === topTier && !lane.noTop ? nextTop : lowWant;
      // Fresh Shuffle: a card this pack already held counts as this much further from the wanted value.
      const stalePenalty = opts.stale ? Math.max(per, Math.abs(want) * 0.35) : 0;
      let pickScore = Infinity;
      for (const x of lane.bands[t]) {
        if (used[x.i]) continue;
        const after = evPct(st.retail + x.v, st.cards + 1, p)!;
        if (after > ceilingFor(p) && !(before != null && Math.abs(after - aim) < Math.abs(before - aim))) continue;
        if (st.mix && capBreak(p, addType(st.mix, x.c), st.cards + 1, x.c)) continue;
        if (keyCounts && (keyCounts.get(opts.keyOf!(x.c)) ?? 0) >= copyCap(p, x.v)) continue;
        const score = Math.abs(x.v - want) + (stalePenalty && opts.stale!(x.c, p.id) ? stalePenalty : 0);
        if (score < pickScore) {
          pick = { ...x, t };
          pickScore = score;
        }
      }
      if (pick) break;
      // A due hit that doesn't fit yet: the lower tiers keep aiming under target until it does, but give up after
      // about one top-tier share of picks (50 cards at 2%) so a pool never starves waiting for it.
      if (t === topTier && due >= 1 && ++lane.miss > 100 / Math.max(mix[topTier].pct, 1)) lane.noTop = true;
    }
    if (pick?.t === topTier) lane.miss = 0;
    if (!pick && !lane.noTop && due > 0) {
      lane.noTop = true; // nothing fits while room is held: drop the room and try again at the plain target
      continue;
    }
    if (!pick) {
      lane.done = true;
      continue;
    }
    used[pick.i] = 1;
    if (keyCounts) {
      const k = opts.keyOf!(pick.c);
      keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    }
    st.cards++;
    st.retail += pick.v;
    st.tiers![pick.t]++;
    if (st.mix) st.mix = addType(st.mix, pick.c);
    noteChase(st, pick.c, pick.v);
    if (tierFor(pick.v, tierRules(p.tierRules)) === st.topTier) st.top++;
    const mine = plan.get(p.id) ?? [];
    if (!mine.length) plan.set(p.id, mine);
    mine.push(pick.c);
  }
  return plan;
}
/**
 * Trim one pack's planned batch so the pool ends inside its EV band, or (if it already had cards) at least
 * closer to target than before. Too high: drop the most valuable planned card; too low: drop the cheapest.
 */
export function trimToBand<T extends { v: number }>(
  pack: { targetEvPct: number | null; evBandPct: number; cardsPerPack: number; priceBits: number },
  base: { cards: number; retail: number },
  planned: T[],
  opts: { build?: boolean } = {},
): T[] {
  const band = evBand(pack);
  if (!band) return [];
  const { hi, aim: target } = band;
  // Build Mode: no bottom; only keep the pool at or under the loop ceiling (or closer to target than before).
  const lo = opts.build ? -Infinity : band.lo;
  const before = evPct(base.retail, base.cards, pack);
  const gapBefore = before == null ? Infinity : Math.abs(before - target);
  const kept = [...planned].sort((a, b) => b.v - a.v);
  while (kept.length) {
    const ev = evPct(base.retail + kept.reduce((a, x) => a + x.v, 0), base.cards + kept.length, pack)!;
    if ((ev >= lo && ev <= hi) || (base.cards > 0 && Math.abs(ev - target) < gapBefore)) break;
    if (ev > hi) kept.shift();
    else kept.pop();
  }
  return kept;
}

// ---------- Buyback-loop margin (Trevor, Nov 27 2026; 85% + 12% Dec 2; 90% buyback + EV ~98% Dec 5 2026) ----------
// A pulled card can be sold back for BUYBACK_SHARE (90%) of its Cardbit price, in Cardbits that get spent on more packs.
// So for every 100 Cardbits a pack brings in, up to 0.9 × EV comes back as buyback Cardbits. Loop margin =
// 100 − 0.9 × EV. Rule: at least 11%, target 11–15%, which means EV from about 94.4% to about 98.9% (aim 98%).
// - No pack's EV band may reach past the ceiling (≈98.89%), whatever its Target EV ± band says.
// - The hourly auto-restock fixes a pack outside its band by ADDING Drafts only (lower-value Drafts if EV is
//   too high, higher-value if too low), aiming at the target. Removing cards is staff-only (Reshuffle).
export const LOOP_BUYBACK_SHARE = BUYBACK_SHARE;
export const LOOP_MARGIN_MIN = 11;
export const LOOP_MARGIN_TARGET_MAX = 15;
/** Highest EV that still keeps the minimum loop margin: ≈98.89. */
export const EV_CEILING = (100 - LOOP_MARGIN_MIN) / LOOP_BUYBACK_SHARE;
/**
 * Owner override (Trevor, Dec 3 2026: "remove that block", to run packs at 105%): Target EV may go up to TARGET_EV_MAX.
 * Dec 5 2026 (Trevor: 90% buyback, "we'll aim for 98% EV"): TARGET_EV_MAX lowered from 110 to 98, so Targets saved
 * higher (e.g. 105) now work as 98 and the hourly fix / Reshuffle head there.
 * A pack whose Target is above EV_CEILING gets its own ceiling just above its Target (ceilingFor), so routing and
 * bands follow it; the Loop Margin badge still turns red under LOOP_MARGIN_MIN as a warning, it no longer blocks.
 */
export const TARGET_EV_MAX = 98;
/**
 * Sealed Mystery Boxes (Trevor, Dec 10 2026: "we're making so much more on the front end of the mystery box", chose
 * 104% EV with a 5% loop margin): sealed-only boxes keep at least BOX_LOOP_MARGIN_MIN (ceiling ≈105.6%) and may set a
 * Target EV up to BOX_TARGET_EV_MAX. Selling a whole box back still returns under its price (≈94%, Ultimate ≈97%).
 * The Madness Box too (Trevor, Dec 27 2026: "Can we have the EV at 102%?"): its list's own range tops out under this ceiling.
 */
export const BOX_LOOP_MARGIN_MIN = 5;
export const BOX_TARGET_EV_MAX = 104;
type LoopPack = { id?: string; itemKinds?: unknown };
const isBox = (pack: LoopPack) => !!(pack.id && LIST_RULES[pack.id]?.mix) || ("itemKinds" in pack && sealedOnly(pack));
/** Minimum buyback-loop margin for this pack (%). */
export const loopMarginMin = (pack: LoopPack) => (isBox(pack) ? BOX_LOOP_MARGIN_MIN : LOOP_MARGIN_MIN);
/** Highest EV that keeps this pack's minimum loop margin. */
export const loopCeiling = (pack: LoopPack) => (100 - loopMarginMin(pack)) / LOOP_BUYBACK_SHARE;
/** Highest Target EV staff may save for this pack. */
export const targetEvMax = (pack: LoopPack) => (isBox(pack) ? BOX_TARGET_EV_MAX : TARGET_EV_MAX);
// ---------- EV Boost event (Trevor, Dec 17 2026: "2% EV boost on everything except the booster mystery box") ----------
// A live SiteEvent ev_boost adds its points to each listed pack's Target EV, band and loop ceiling (evBand, ceilingFor).
// The state is per process, refreshed from the events table at most every EV_BOOST_TTL_MS by every pool entry point
// (auto restock, Reshuffle, pool guard, staff Pools view, Slab Invasion, money watch). When it ends, the automatic
// Reshuffle brings each pool back into its normal band. Staff-saved Targets are never changed.
let evBoostState: { at: number; pts: number; packs: ReadonlySet<string>; chase: ReadonlyMap<string, number> } = { at: 0, pts: 0, packs: new Set(), chase: new Map() };
const EV_BOOST_TTL_MS = 30_000;
/** EV points the live EV Boost adds to this pack (0 when none). */
export function evBoostPts(pack: unknown) {
  const id = pack && typeof pack === "object" && "id" in pack ? (pack as { id?: unknown }).id : null;
  return typeof id === "string" && evBoostState.packs.has(id) ? evBoostState.pts : 0;
}
// ---------- Limited Chase room (Trevor, Dec 21 2026: "put something into a pack that raises the EV up to 3% and only
// lasts for 2 hours"; Dec 22 2026: "Yes, keep the boost" for the full 2 hours) ----------
// While a timed chase is in a pack, that pack's Target, band and loop ceiling rise by what the chase added (at most
// CHASE_EV_MAX points), the same way EV Boost works. Restocks and Reshuffles keep running and keep the pack's other cards
// at their normal EV; before this, the next automatic Reshuffle took cards out to pay for the chase within a minute.
// A chase is a pooled copy locked by a spotlight whose id starts with "chase-" (other spotlights get no room). Cards held
// out for a chase count as part of the normal pool, so the pool is back in its own band when they return at the end.
export const CHASE_EV_MAX = 3;
export const CHASE_LOCK = SPOTLIGHT_LOCK + "chase-";
const CHASE_HOLD_LOCK = ESCAPE_LOCK + "spotlight-hold:chase-";
/** Points a live chase adds: the pool's EV now, less its EV with the chase out and its held cards back in. 0 to 3. */
export function chaseLift(evNow: number | null, evWithout: number | null) {
  if (evNow == null || evWithout == null) return 0;
  return Math.max(0, Math.min(CHASE_EV_MAX, Math.round((evNow - evWithout) * 100) / 100));
}
/** EV points of room the live chase gives this pack (0 when none). */
export function chaseEvPts(pack: unknown) {
  const id = pack && typeof pack === "object" && "id" in pack ? (pack as { id?: unknown }).id : null;
  return typeof id === "string" ? evBoostState.chase.get(id) ?? 0 : 0;
}
async function liveChaseRoom(db: Db) {
  const room = new Map<string, number>();
  const select = { id: true, packId: true, printingKey: true, condition: true, retailBits: true, language: true, restockId: true } as const;
  const chases = await db.siteCopy.findMany({ where: { status: "POOLED", ownerId: null, packId: { not: null }, restockId: { startsWith: CHASE_LOCK } }, select });
  for (const packId of new Set(chases.map((c) => c.packId!))) {
    const pack = await db.sitePack.findUnique({ where: { id: packId } });
    if (!pack) continue;
    const mine = chases.filter((c) => c.packId === packId);
    const holdLocks = mine.map((c) => CHASE_HOLD_LOCK + c.restockId!.slice(CHASE_LOCK.length));
    const [pool, held] = await Promise.all([
      db.siteCopy.findMany({ where: { status: "POOLED", packId, ...evCountedPool() }, select }),
      db.siteCopy.findMany({ where: { status: "DRAFT", ownerId: null, restockId: { in: holdLocks } }, select }),
    ]);
    const all = [...pool, ...held];
    const vals = await retailOf(db, all);
    const out = new Set(mine.map((c) => c.id));
    const ev = (idx: number[]) => exactEvPct(pack, idx.map((i) => all[i]), idx.map((i) => vals[i] ?? 0));
    const idx = all.map((_, i) => i);
    const pts = chaseLift(ev(idx.filter((i) => i < pool.length)), ev(idx.filter((i) => !out.has(all[i].id))));
    if (pts > 0) room.set(packId, pts);
  }
  return room;
}

/** Reload the live EV Boost (cached EV_BOOST_TTL_MS unless `force`). Never throws: a failed read keeps the last state. */
export async function refreshEvBoost(db: Db, force = false) {
  if (!force && Date.now() - evBoostState.at < EV_BOOST_TTL_MS) return evBoostState;
  try {
    const b = await evBoost(db as PrismaClient);
    const chase = await liveChaseRoom(db);
    evBoostState = { at: Date.now(), pts: b ? b.pts : 0, packs: new Set(b ? b.packIds : []), chase };
  } catch (e) {
    console.error("[cardbit-site] ev boost read failed", e);
  }
  return evBoostState;
}
/** Test hook. */
export const setEvBoostForTest = (pts: number, packs: string[], chase: Map<string, number> = new Map()) => { evBoostState = { at: Date.now() + 3_600_000, pts, packs: new Set(packs), chase }; };

/** The highest EV routing may push this pack to: the loop ceiling, or just above an owner-set Target over it. */
export function ceilingFor(pack: { targetEvPct: number | null; itemKinds?: unknown }) {
  const boost = evBoostPts(pack) + chaseEvPts(pack);
  const t = pack.targetEvPct == null ? 0 : Math.min(pack.targetEvPct, targetEvMax(pack)) + boost;
  const base = loopCeiling(pack) + boost;
  return t > base ? t + 0.5 : base;
}
/** EV below this gives a loop margin above the 15% target (allowed; customers just get less value): ≈94.44. */
export const EV_LOOP_FLOOR = (100 - LOOP_MARGIN_TARGET_MAX) / LOOP_BUYBACK_SHARE;
/** EV % for messages, e.g. "98.9%". */
export const evPctLabel = (ev: number) => `${Math.round(ev * 10) / 10}%`;
/** Buyback-loop margin % for an EV % (null when there's no EV). */
export const loopMarginPct = (ev: number | null) => (ev == null ? null : Math.round((100 - LOOP_BUYBACK_SHARE * ev) * 100) / 100);

/** A pack's working EV band: Target EV ± band, with the top cut at the loop ceiling. aim = where fixes head. */
export function evBand(pack: { targetEvPct: number | null; evBandPct: number; itemKinds?: unknown }) {
  if (pack.targetEvPct == null) return null;
  // A Target EV saved under an older, higher ceiling (e.g. 105% from the 85% buyback days) works as the highest
  // Target allowed now, so its band stays a real range instead of collapsing onto the ceiling.
  const ceil = ceilingFor(pack);
  const target = Math.min(pack.targetEvPct, targetEvMax(pack)) + evBoostPts(pack) + chaseEvPts(pack);
  const hi = Math.min(target + pack.evBandPct, ceil);
  const lo = Math.min(target - pack.evBandPct, hi);
  return { lo, hi, aim: Math.min(target, hi), capped: pack.targetEvPct + pack.evBandPct > ceil };
}

export type RebalanceCard = {
  id: string;
  v: number;
  key: string;
  language: string;
  era: string | null;
  setName: string;
  condition?: string | null;
  // Item kind travels with the card so Pool Rules (kindOk) still see it (Dec 9 2026 leak: without it every sealed
  // pack read as a single card and the hourly EV fix / Reshuffle put booster packs into card packs).
  kind?: string | null;
  sealedType?: string | null;
  videoReadyAt?: Date | null;
};
type RebalancePack = RulePack & { targetEvPct: number | null; evBandPct: number; cardsPerPack: number; priceBits: number; minTopPer100: number | null; tierRules: unknown; tierMix?: unknown; topTierMin?: number | null };
/** Mythic-value copies (at or over topTierMin in a pack with a Mythic tier) enter only through the Mythic refill, one at a
 * time (Dec 10 2026: raising the box's Target sent the EV fix for a $846 Team Rocket 1st Edition pack instead of more hits). */
export const mythicOnlyByRefill = (pack: { tierMix?: unknown; topTierMin?: number | null }, v: number) =>
  Array.isArray(pack.tierMix) && pack.tierMix.length === MYTHIC_MIX_LEN && pack.topTierMin != null && v >= pack.topTierMin;
/**
 * Packs whose Mythic a Reshuffle (staff or the automatic one) never takes out (Trevor, Dec 11 2026: "for gold yes to
 * keep a mythic"; Dec 13 2026: the Booster Mystery Box too, after the automatic Reshuffle took its Team Rocket Mythic out when
 * its price rose, then pulled every Mythic refill straight back out each 10 minutes). SITE_KEEP_MYTHIC_PACKS = comma list
 * of pack ids (default "gold,booster-box"; "off" or empty = none). A Mythic
 * the pack's Pool Rules now block still comes out. Priority Swaps only swap within a tier, so a Mythic there is only
 * ever replaced by another Mythic.
 */
export function keepsMythic(packId: string | undefined, env: NodeJS.ProcessEnv = process.env) {
  if (!packId) return false;
  const raw = env.SITE_KEEP_MYTHIC_PACKS ?? "gold,booster-box";
  if (raw.trim().toLowerCase() === "off") return false;
  return raw.split(",").map((x) => x.trim()).filter(Boolean).includes(packId);
}

/**
 * Plan the smallest set of moves that brings a pool's EV into its band and close to its aim (pure; no writes).
 * Each step takes the single move that lands EV closest to the aim: adding an eligible Draft (Pool Rules, mix
 * caps, at most one copy of a printing per pack's worth of cards) or, if `allowRemove`, taking a pooled card out.
 * Adding is always preferred; a removal is used only when no add helps and EV is still outside the band. Never drops the pool below one pack or
 * below its top-tier minimum. Stops once EV is within half a point of the aim, or nothing helps.
 */
export function planRebalance(
  pack: RebalancePack,
  pool: RebalanceCard[],
  drafts: RebalanceCard[],
  opts: {
    allowRemove: boolean;
    maxMoves?: number;
    keep?: Set<string>;
    /** Draw factor measured on THIS pool (Dec 16 2026); default = the live pack's stored factor. */
    factor?: number;
    /** Most EV removals + variety swap-outs (rule-break removals don't count). Automatic Reshuffle: 10% of the pool. */
    maxRemoves?: number;
    /** Multi-item packs (Dec 16 2026, Trevor: take out "packs with high quantity", not printings): removals only come
     *  from printings holding more than the pool's average copies per printing, and never take a printing's last copy. */
    spreadRemoves?: boolean;
  },
) {
  const band = evBand(pack);
  const evOf = (r: number, n: number) => {
    if (opts.factor == null) return evPct(r, n, pack);
    const e = evPct(r, n, { ...pack, id: undefined });
    return e == null ? null : Math.round(e * opts.factor * 100) / 100;
  };
  const before = evOf(pool.reduce((a, c) => a + c.v, 0), pool.length);
  const out = { band, before, after: before, adds: [] as RebalanceCard[], removes: [] as RebalanceCard[], ruleRemoves: 0, inBand: false };
  if (!band || isPrizePool(pack)) return out;
  const rules = tierRules(pack.tierRules);
  const topTier = topTierOf(rules);
  const isTop = (c: RebalanceCard) => tierFor(c.v, rules) === topTier;
  let cards = pool.length;
  let retail = pool.reduce((a, c) => a + c.v, 0);
  let top = pool.filter(isTop).length;
  // Top Chases: copies per Legendary-or-better card, so the EV fix never leaves the pack short of MIN_CHASES.
  const chases = new Map<string, number>();
  for (const c of pool) if (isChase(c.v, pack)) chases.set(chaseKey(c), (chases.get(chaseKey(c)) ?? 0) + 1);
  let mix = typeCounts(pool);
  const perKey = new Map<string, number>();
  for (const c of pool) perKey.set(c.key, (perKey.get(c.key) ?? 0) + 1);
  const inPool = new Map(pool.map((c) => [c.id, c]));
  // Gold keeps its Mythic through any Reshuffle (Dec 11 2026), unless the Pool Rules now block it.
  const keep = new Set(opts.keep ?? []);
  if (opts.allowRemove && keepsMythic(pack.id)) for (const c of pool) if (c.v > 0 && mythicOnlyByRefill(pack, c.v) && !ruleBreak(pack, c, c.v)) keep.add(c.id);
  const free = drafts.filter((c) => c.v > 0 && !autoBreak(pack, c, c.v) && !mythicOnlyByRefill(pack, c.v));
  const used = new Set<string>();
  /** True when one more copy of this product would break the pricey sealed limit (copyCap). */
  const full = (c: RebalanceCard) => (perKey.get(c.key) ?? 0) >= copyCap(pack, c.v);
  const gapOf = (r: number, n: number) => {
    const ev = evOf(r, n);
    return ev == null ? Infinity : Math.abs(ev - band.aim);
  };
  const takeOut = (rem: RebalanceCard) => {
    inPool.delete(rem.id);
    out.removes.push(rem);
    cards--;
    retail -= rem.v;
    const m = { ...mix };
    for (const t of typesOf(rem)) m[t] = Math.max(0, (m[t] ?? 0) - 1);
    mix = m;
    perKey.set(rem.key, Math.max(0, (perKey.get(rem.key) ?? 0) - 1));
    if (isChase(rem.v, pack)) {
      const n = (chases.get(chaseKey(rem)) ?? 0) - 1;
      if (n > 0) chases.set(chaseKey(rem), n);
      else chases.delete(chaseKey(rem));
    }
    if (isTop(rem)) top--;
  };
  // Pool Rules changed after cards were pooled (Trevor, Nov 27: raised Mystery's minimum, cheap cards stayed):
  // a Reshuffle first takes out every priced pooled card the pack's rules now block, then rebalances EV.
  if (opts.allowRemove)
    for (const c of pool) {
      if (keep.has(c.id) || !(c.v > 0) || !ruleBreak(pack, c, c.v)) continue;
      if (cards - 1 < Math.max(pack.cardsPerPack, 1)) break;
      takeOut(c);
      out.ruleRemoves++;
    }
  // Pricey sealed products over their copy limit (Dec 10 2026: at most 2 of any product over $50) come out the same way.
  if (opts.allowRemove && sealedOnly(pack))
    for (const c of [...inPool.values()]) {
      if (keep.has(c.id) || (perKey.get(c.key) ?? 0) <= copyCap(pack, c.v)) continue;
      if (cards - 1 < Math.max(pack.cardsPerPack, 1)) break;
      takeOut(c);
      out.ruleRemoves++;
    }
  const max = opts.maxMoves ?? 500;
  let evRemoves = 0;
  const canRemove = () => opts.maxRemoves == null || evRemoves < opts.maxRemoves;
  /** spreadRemoves: may this copy come out? (its printing keeps copies, and holds more than average when `strict`). */
  const spreadOk = (c: RebalanceCard, strict: boolean) => {
    if (!opts.spreadRemoves || pack.cardsPerPack <= 1) return true;
    const have = perKey.get(c.key) ?? 0;
    if (have <= 1) return false;
    if (!strict) return true;
    let keys = 0;
    for (const n of perKey.values()) if (n > 0) keys++;
    return have > cards / Math.max(keys, 1);
  };
  for (let step = 0; step < max; step++) {
    const ev = evOf(retail, cards);
    const gap = ev == null ? Infinity : Math.abs(ev - band.aim);
    if (gap <= 0.5) break;
    // Best add.
    let add: RebalanceCard | null = null;
    let addGap = gap;
    const keyCap = Math.max(1, Math.floor((cards + 1) / Math.max(pack.cardsPerPack, 1)));
    for (const c of free) {
      if (used.has(c.id)) continue;
      if (pack.cardsPerPack > 1 && (perKey.get(c.key) ?? 0) >= keyCap) continue;
      if (full(c)) continue;
      const g = gapOf(retail + c.v, cards + 1);
      // same gap (same value): take the product the pool has fewest of, so equal-priced products go in evenly
      const better = g < addGap - 1e-9 || (add !== null && Math.abs(g - addGap) <= 1e-9 && (perKey.get(c.key) ?? 0) < (perKey.get(add.key) ?? 0));
      if (better && !(mix && capBreak(pack, addType(mix, c), cards + 1, c))) {
        add = c;
        addGap = g;
      }
    }
    // Sealed boxes: among adds priced close to the best one (VARIETY_CLOSE) that still help, take the product the pool has fewest of.
    if (add && sealedOnly(pack)) {
      const best = add;
      for (const c of free) {
        if (used.has(c.id) || full(c) || Math.abs(c.v - best.v) > Math.max(c.v, best.v) * VARIETY_CLOSE) continue;
        if ((perKey.get(c.key) ?? 0) >= (perKey.get(add.key) ?? 0)) continue;
        if (gapOf(retail + c.v, cards + 1) >= gap - 1e-9 || (mix && capBreak(pack, addType(mix, c), cards + 1, c))) continue;
        add = c;
      }
    }
    if (add) {
      used.add(add.id);
      out.adds.push(add);
      cards++;
      retail += add.v;
      mix = addType(mix, add);
      perKey.set(add.key, (perKey.get(add.key) ?? 0) + 1);
      if (isChase(add.v, pack)) chases.set(chaseKey(add), (chases.get(chaseKey(add)) ?? 0) + 1);
      if (isTop(add)) top++;
      continue;
    }
    // Removing is a last resort, only to get back inside the band (never just to fine-tune).
    if (!opts.allowRemove || !canRemove() || (ev != null && ev >= band.lo && ev <= band.hi) || cards - 1 < Math.max(pack.cardsPerPack, 1)) break;
    // Top Chases: first look for a card that isn't one of the pack's last MIN_CHASES chase cards; only if no such card
    // helps does a chase card come out (the EV ceiling / loop margin always wins).
    const pickRem = (guardChases: boolean, strict = false) => {
      let rem: RebalanceCard | null = null;
      let remGap = gap;
      for (const c of inPool.values()) {
        if (keep.has(c.id) || !spreadOk(c, strict)) continue;
        const t = isTop(c);
        if (t && pack.minTopPer100 != null && top - 1 < Math.ceil(((cards - 1) * pack.minTopPer100) / 100)) continue;
        if (t && top - 1 < 1) continue; // keep at least one top-tier card
        if (guardChases && isChase(c.v, pack) && chases.get(chaseKey(c)) === 1 && chases.size <= MIN_CHASES) continue;
        const g = gapOf(retail - c.v, cards - 1);
        if (g < remGap - 1e-9) {
          rem = c;
          remGap = g;
        }
      }
      return rem;
    };
    const rem = pickRem(true, true) ?? pickRem(false, true) ?? pickRem(true) ?? pickRem(false);
    if (!rem) break;
    takeOut(rem);
    evRemoves++;
  }
  // Variety swaps (sealed boxes only, Trevor Dec 9 2026): while a product the pool holds 2+ more copies of has a Draft
  // product priced close to it (VARIETY_CLOSE), swap one copy out for one in, as long as EV stays inside the band. Evens the
  // products out without changing the box size.
  if (opts.allowRemove && sealedOnly(pack)) {
    for (let step = 0; step < max && canRemove(); step++) {
      const byKey = new Map<string, RebalanceCard[]>();
      for (const c of inPool.values()) if (!keep.has(c.id)) (byKey.get(c.key) ?? byKey.set(c.key, []).get(c.key)!).push(c);
      const draftBy = new Map<string, RebalanceCard>();
      for (const c of free) if (!used.has(c.id) && !draftBy.has(c.key)) draftBy.set(c.key, c);
      let pick: { rem: RebalanceCard; add: RebalanceCard; diff: number; dv: number } | null = null;
      for (const [k, list] of byKey) {
        const have = perKey.get(k) ?? 0;
        const rem = list[list.length - 1];
        for (const [dk, d] of draftBy) {
          if (dk === k || full(d) || Math.abs(d.v - rem.v) > Math.max(d.v, rem.v) * VARIETY_CLOSE) continue;
          const diff = have - (perKey.get(dk) ?? 0);
          if (diff < 2) continue;
          const ev = evOf(retail - rem.v + d.v, cards);
          if (ev == null || ev < band.lo || ev > band.hi) continue;
          if (isTop(rem) && !isTop(d) && top - 1 < 1) continue;
          const dv = Math.abs(d.v - rem.v);
          if (!pick || diff > pick.diff || (diff === pick.diff && dv < pick.dv)) pick = { rem, add: d, diff, dv };
        }
      }
      if (!pick) break;
      takeOut(pick.rem);
      evRemoves++;
      used.add(pick.add.id);
      out.adds.push(pick.add);
      cards++;
      retail += pick.add.v;
      mix = addType(mix, pick.add);
      perKey.set(pick.add.key, (perKey.get(pick.add.key) ?? 0) + 1);
      if (isTop(pick.add)) top++;
    }
  }
  out.after = evOf(retail, cards);
  out.inBand = out.after != null && out.after >= band.lo && out.after <= band.hi;
  return out;
}

/**
 * planRebalance checked against the EXACT EV of the pool it plans (Dec 16 2026, Box Hunt night: the automatic Reshuffle
 * took the Booster Mystery Box from ~40 products to 13 while reporting 103%; real EV 1,282%). Multi-item packs only:
 * the plan starts from this pool's own draw factor, removes from high-quantity printings first, the automatic run
 * removes at most AUTO_REMOVE_SHARE of the pool, and the biggest plan whose exact result is safe (safestPlan) wins.
 * before/after/inBand are exact. Single-item packs plan as before (their EV is exact already).
 */
export function verifiedRebalance(
  pack: RebalancePack,
  pool: RebalanceCard[],
  drafts: RebalanceCard[],
  opts: { allowRemove: boolean; keep?: Set<string>; auto?: boolean; maxMoves?: number },
) {
  if (pack.cardsPerPack <= 1 || !pool.length) return { ...planRebalance(pack, pool, drafts, opts), exact: false, moves: null as number | null };
  const band = evBand(pack);
  const before = exactEvCards(pack, pool);
  const factor = computeDrawFactor(pool.map((c) => ({ id: c.id, printingKey: c.key, language: c.language })), pool.map((c) => c.v), pack);
  const maxRemoves = opts.auto && opts.allowRemove ? Math.max(1, Math.floor(pool.length * AUTO_REMOVE_SHARE)) : undefined;
  const mk = (m: number) => planRebalance(pack, pool, drafts, { allowRemove: opts.allowRemove, keep: opts.keep, maxMoves: m, factor, maxRemoves, spreadRemoves: true });
  if (!band) return { ...mk(opts.maxMoves ?? 500), exact: true, moves: null };
  const exactAfter = (p: ReturnType<typeof mk>) => {
    const rem = new Set(p.removes.map((c) => c.id));
    return exactEvCards(pack, [...pool.filter((c) => !rem.has(c.id)), ...p.adds]);
  };
  const s = safestPlan(band, before, mk, exactAfter, opts.maxMoves ?? 500);
  let plan = s.plan;
  let after = s.after;
  // Variety refill (Dec 16 2026): a pool short on printings is over its band because too few products share the draw;
  // adding more of a cheap product raises the plain average, so the planner above sees no add that helps. Add Draft
  // products a printing at a time, picking whichever lowers the exact EV most, while it keeps moving toward the aim.
  if (after != null && after > band.hi && drafts.length) {
    const extra = varietyRefill(pack, [...pool.filter((c) => !plan.removes.some((r) => r.id === c.id)), ...plan.adds], drafts.filter((d) => !plan.adds.some((a) => a.id === d.id)), band, after);
    if (extra.adds.length) {
      plan = { ...plan, adds: [...plan.adds, ...extra.adds] };
      after = extra.after;
    }
  }
  return { ...plan, before, after, inBand: after != null && after >= band.lo && after <= band.hi, exact: true, moves: s.moves };
}

/** Most Draft printings varietyRefill weighs per step, and most steps per run (each step = one exact EV per printing). */
const REFILL_KEYS = 12;
const REFILL_STEPS = 10;
function varietyRefill(pack: RebalancePack, pool: RebalanceCard[], drafts: RebalanceCard[], band: { lo: number; hi: number; aim: number }, start: number) {
  const ok = (c: RebalanceCard) => c.v > 0 && !autoBreak(pack, c, c.v) && !mythicOnlyByRefill(pack, c.v);
  const have = new Map<string, number>();
  for (const c of pool) have.set(c.key, (have.get(c.key) ?? 0) + 1);
  const byKey = new Map<string, RebalanceCard[]>();
  for (const d of drafts) if (ok(d)) (byKey.get(d.key) ?? byKey.set(d.key, []).get(d.key)!).push(d);
  let cur = [...pool];
  let ev = start;
  const adds: RebalanceCard[] = [];
  for (let step = 0; step < REFILL_STEPS && ev > band.hi && byKey.size; step++) {
    const per = Math.max(1, Math.round(cur.length / Math.max(have.size, 1)));
    const keys = [...byKey.keys()].sort((a, b) => (have.get(a) ?? 0) - (have.get(b) ?? 0)).slice(0, REFILL_KEYS);
    let best: { key: string; take: RebalanceCard[]; ev: number } | null = null;
    for (const k of keys) {
      const room = Math.max(0, copyCap(pack, byKey.get(k)![0].v) - (have.get(k) ?? 0));
      const take = byKey.get(k)!.slice(0, Math.min(per, room));
      if (!take.length) continue;
      const e = exactEvCards(pack, [...cur, ...take]);
      if (e == null || Math.abs(e - band.aim) >= Math.abs(ev - band.aim) - 1e-9) continue;
      if (!best || Math.abs(e - band.aim) < Math.abs(best.ev - band.aim)) best = { key: k, take, ev: e };
    }
    if (!best) break;
    cur = [...cur, ...best.take];
    adds.push(...best.take);
    ev = best.ev;
    have.set(best.key, (have.get(best.key) ?? 0) + best.take.length);
    const left = byKey.get(best.key)!.slice(best.take.length);
    if (left.length) byKey.set(best.key, left);
    else byKey.delete(best.key);
  }
  return { adds, after: ev };
}

export const rebalanceCard = (
  c: Pick<SiteCopy, "id" | "printingKey" | "language" | "era" | "setName" | "condition" | "kind"> & Partial<Pick<SiteCopy, "sealedType" | "videoReadyAt">>,
  v: number | null,
): RebalanceCard => ({
  id: c.id,
  v: v ?? 0,
  key: c.printingKey,
  language: c.language,
  era: c.era,
  setName: c.setName,
  condition: c.condition,
  kind: c.kind,
  sealedType: c.sealedType,
  videoReadyAt: c.videoReadyAt,
});

export const AUTO_KEY = "cardbit-site:auto-restock";

// ---------- Build Mode (Trevor, Nov 28 2026) ----------
// Pre-launch pool building: thousands of cards still to list, and EV-band routing left small packs (Gold,
// Japanese, Wildcard) empty while Mystery/Booster took everything. With Build Mode on, Auto-Fill and Auto-Pick
// spread cards evenly (the pack with the fewest packs left that the card's Pool Rules allow gets it) and ignore
// the bottom of each EV band. The buyback-loop ceiling (EV_CEILING) still applies to every addition. Turn it off
// before launch and Reshuffle each pack back into its band.
const BUILD_KEY = "cardbit-site:build-mode";
export async function buildModeOn(db: Db) {
  const row = await db.appValue.findUnique({ where: { key: BUILD_KEY } });
  return row?.value === "on";
}
export async function setBuildMode(db: Db, on: boolean, actor: string) {
  const value = on ? "on" : "off";
  await db.appValue.upsert({ where: { key: BUILD_KEY }, create: { key: BUILD_KEY, value }, update: { value } });
  console.info(`[cardbit-site] build mode ${value} by ${actor}`);
  return { buildMode: on };
}
/**
 * How often the automatic restock runs, in minutes (Trevor, Dec 6 2026: hourly couldn't keep EVs in line; staff were
 * restocking and reshuffling by hand every few minutes). SITE_AUTO_RESTOCK_MIN, 5–60, default 10.
 */
export function autoRestockMinutes() {
  const n = Number(process.env.SITE_AUTO_RESTOCK_MIN);
  return Number.isFinite(n) && n >= 5 && n <= 60 ? Math.round(n) : 10;
}
/**
 * Tier-shaped filling outside Build Mode (Dec 6 2026). Card-by-card routing deadlocked Booster: its Common tier was
 * full, so cheap cards were refused, and a hit alone pushed EV over the ceiling, so hits went elsewhere; the pool
 * starved with ~190 fitting cards listed. planTierFill adds cards in the pack's tier mix. SITE_TIER_FILL=off reverts.
 */
const tierFillOn = (build: boolean) => build || process.env.SITE_TIER_FILL !== "off";
/** Automatic two-way rebalance after each run (Dec 6 2026). SITE_AUTO_REBALANCE=off turns it off. */
const autoRebalanceOn = () => process.env.SITE_AUTO_REBALANCE !== "off";

/** A newly listed card (Active or Draft) waits this long before the hourly auto-restock may pool it, so it has time on the market first. */
export const DRAFT_HOLD_MIN = 15; // Trevor Dec 26 2026: 120 -> 15 ("all pools as big as possible", "we are going to list a lot today")

/**
 * Hourly automatic restock (Trevor, Nov 25).
 * - Buybacks: every sold-back card still marked for auto restock may go to any pack with a Target EV.
 * - Listed cards: any other non-demo unpooled card (Active market listing or Draft, Trevor Nov 30 2026) listed at
 *   least DRAFT_HOLD_MIN minutes ago may go only to packs with Auto-Fill switched on (SitePack.autoDrafts).
 * Each card goes to the one pool it fits best (pool rules, mix caps, EV band, top-tier need); then one
 * logged restock is published per pack touched. Cards no pool takes stay where they are (market or Draft).
 */
/**
 * Mythic refill (Trevor, Dec 9 2026: "If someone pulls the mythic please replace it and adjust EVs accordingly").
 * A pack with a Mythic tier (6-entry mix, topTierMin) and Auto-Fill on whose pool holds no Mythic-value copy gets
 * one back: the most desirable (chaseAppeal), then cheapest, waiting copy at or above topTierMin that passes Pool Rules and keeps EV (with the rest of
 * this run's plan) at or under the pack's ceiling. Opening the Mythic lowered EV by about its share, so the next
 * one usually fits; when none fits, the pack page's Needs Restock flag stays for staff (Reshuffle makes room).
 */
export function pickMythicRefill(
  st: { pack: PoolState["pack"]; cards: number; retail: number; mix?: Mix },
  candidates: { c: SiteCopy; v: number }[],
  preferEra: "Vintage" | "Modern" = "Vintage",
) {
  const p = st.pack;
  // Alternate vintage and modern Mythics (Trevor, Dec 9 2026: "a gym heroes pack for the next vintage, then back to
  // generations"): the preferred era first, cheapest first within an era.
  const rank = (x: { c: SiteCopy }) => (eraOf(x.c) === preferEra ? 0 : 1);
  // Chase appeal (Trevor, Dec 14 2026: "make sure that the top chase cards are all more desirable"): a Low card (LEGEND
  // half, BREAK, Energy) is never a Mythic, and a fan favorite goes first, ahead of the era turn and the price.
  const pool = candidates.filter((x) => chaseAppeal(x.c) > 0);
  for (const x of pool.sort((a, b) => chaseAppeal(b.c) - chaseAppeal(a.c) || rank(a) - rank(b) || a.v - b.v)) {
    if (autoBreak(p, x.c, x.v)) continue;
    if (st.mix && capBreak(p, addType(st.mix, x.c), st.cards + 1, x.c)) continue;
    const after = evPct(st.retail + x.v, st.cards + 1, p);
    if (after != null && after <= ceilingFor(p)) return x;
  }
  return null;
}
/** Most Cardbits one refill Mythic may be worth in this pack: its Mythic value share of (packs left × price). */
function mythicRoom(p: { id: string; cardsPerPack: number; priceBits: number; topTierMin?: number | null }, cards: number) {
  const share = mythicRuleFor(p.id).sharePct;
  // One Mythic up to MYTHIC_FLOOR_ROOM x the Mythic floor always fits (pool-guard, Dec 17 2026).
  return share == null ? Infinity : Math.max((share / 100) * Math.floor(cards / Math.max(p.cardsPerPack, 1)) * p.priceBits, MYTHIC_FLOOR_ROOM * (p.topTierMin ?? 0));
}
/**
 * The Mythic to place with room made for it (Dec 17 2026: Bit, Wildcard, Pixel had a Mythic tier and EV room but no
 * Mythic): when no waiting card fits under the ceiling as is, the best one that passes Pool Rules regardless of EV (the
 * Reshuffle-style refill takes extra copies back out to fit). Same order as pickMythicRefill.
 */
export function pickMythicWithRoom<T extends { c: SiteCopy; v: number }>(
  st: { pack: PoolState["pack"]; cards: number; mix?: Mix },
  candidates: T[],
  preferEra: "Vintage" | "Modern" = "Vintage",
): T | null {
  const p = st.pack;
  const rank = (x: { c: SiteCopy }) => (eraOf(x.c) === preferEra ? 0 : 1);
  const pool = candidates.filter((x) => chaseAppeal(x.c) > 0);
  for (const x of pool.sort((a, b) => chaseAppeal(b.c) - chaseAppeal(a.c) || rank(a) - rank(b) || a.v - b.v)) {
    if (autoBreak(p, x.c, x.v)) continue;
    if (st.mix && capBreak(p, addType(st.mix, x.c), st.cards + 1, x.c)) continue;
    return x;
  }
  return null;
}
/**
 * Extra copies (the lender's pool keeps at least one of the printing + condition) in other card packs' pools that could
 * be a Mythic elsewhere: value from `min` to `max`, below the lender's own Mythic floor, not held by an event. Any card
 * pack may lend (Trevor, Dec 17 2026: "any pool can pull from other pools"; was Gold/Grail/Collector only), except the
 * Booster Mystery Box, prize pools and shared-pool packs. Cards staff staged to leave a pool are never lent.
 */
async function lendableMythics(db: PrismaClient, min: number, max: number, exclude: string) {
  const all = await db.sitePack.findMany({ select: { id: true, kind: true, limitedEnds: true, limitedUntil: true } });
  const lenders = all.filter((p) => p.id !== "booster-box" && p.id !== exclude && !isPrizePool(p) && !isBlend(p.id) && !restockEnded(p)).map((p) => p.id);
  if (!lenders.length || max < min) return [] as { c: SiteCopy; v: number; from: string }[];
  const packs = await db.sitePack.findMany({ where: { id: { in: lenders } }, select: { id: true, topTierMin: true } });
  const floor = new Map(packs.map((p) => [p.id, p.topTierMin ?? Infinity]));
  const copies = await db.siteCopy.findMany({ where: { packId: { in: lenders }, status: "POOLED", restockId: null, ownerId: null, demo: false } });
  const vals = await retailOf(db, copies);
  const count = new Map<string, number>();
  copies.forEach((c) => count.set(`${c.packId}|${c.printingKey}|${c.condition}`, (count.get(`${c.packId}|${c.printingKey}|${c.condition}`) ?? 0) + 1));
  return copies
    .map((c, i) => ({ c, v: vals[i] ?? 0, from: c.packId! }))
    .filter((x) => x.v >= min && x.v <= max && x.v < (floor.get(x.from) ?? Infinity) && (count.get(`${x.from}|${x.c.printingKey}|${x.c.condition}`) ?? 0) >= 2);
}
/** Whether a shared-pool pack's own rules let it draw this card as its Mythic (a Japanese-capped blend takes English only). */
export function blendMythicFits(packId: string, c: { id: string; packId?: string | null; language?: string | null; setName?: string | null; era?: string | null; retailBits?: number | null }) {
  const r = blendRules(packId);
  if (!r.englishOnly && !r.classicOnly && r.maxJapanesePct == null) return true;
  return applyBlendRules([c], { ...r, minBits: null, lendMaxBits: null, maxJapanesePct: r.maxJapanesePct == null ? null : 0 }).pool.length === 1;
}
async function mythicRefill(
  db: PrismaClient,
  states: Map<string, PoolState>,
  base: Map<string, { cards: number; retail: number }>,
  plan: Map<string, SiteCopy[]>,
  waiting: SiteCopy[],
  valueOf: Map<string, number>,
) {
  const picks = new Map<string, SiteCopy>();
  const roomPicks = new Map<string, { c: SiteCopy; from: string | null }>();
  const planned = new Set([...plan.values()].flat().map((c) => c.id));
  for (const st of states.values()) {
    const p = st.pack;
    // Shared-pool packs (Trevor, Dec 19 2026: "a lot of packs are missing mythics" = Pixel, Crown, Sapphire) have no
    // Target EV or Auto-Fill, so they were skipped here; an on-sale one with a Mythic tier now gets its Mythic back too,
    // checked against the whole union it draws from.
    const blend = isBlend(p.id);
    if (blend ? !p.active || restockEnded(p) || p.topTierMin == null : !p.autoDrafts || isPrizePool(p) || p.targetEvPct == null || restockEnded(p) || p.topTierMin == null) continue;
    if (!Array.isArray(p.tierMix) || p.tierMix.length !== MYTHIC_MIX_LEN) continue;
    const min = p.topTierMin!;
    const mine = plan.get(p.id) ?? [];
    if (mine.some((c) => (valueOf.get(c.id) ?? 0) >= min)) continue;
    const own = await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED" }, select: { id: true, printingKey: true, condition: true, retailBits: true } });
    const u = blend ? await blendUnion(db, p) : null;
    const pool = u ? [...own.filter((c) => u.ownIn.has(c.id)), ...u.lent] : own;
    const poolVals = await retailOf(db, pool);
    if (poolVals.some((v) => (v ?? 0) >= min)) continue;
    const b0 = blend ? { cards: pool.length, retail: poolVals.reduce<number>((a, v) => a + (v ?? 0), 0) } : (base.get(p.id) ?? { cards: 0, retail: 0 });
    const now = { pack: p, cards: b0.cards + mine.length, retail: b0.retail + mine.reduce((a, c) => a + (valueOf.get(c.id) ?? 0), 0), mix: blend ? undefined : st.mix };
    // The era added last time (none yet = the launch Mythic, Generations, so a vintage pack is next).
    const key = `cardbit-site:mythic-last-era:${p.id}`;
    const last = (await db.appValue.findUnique({ where: { key } }))?.value === "Vintage" ? "Vintage" : "Modern";
    // A shared-pool pack's Mythic must be one its own rules let it draw (English-only, Japanese cap: English only).
    const fits = (c: SiteCopy) => !blend || blendMythicFits(p.id, c);
    if (blend) {
      // Always through the Reshuffle-style refill, which plans on the union and takes the pack's own extra chases out.
      const room = Math.min(mythicRoom(p, now.cards + 1), p.maxValueBits ?? Infinity);
      const pref = last === "Vintage" ? "Modern" : "Vintage";
      const ownW = waiting.filter((c) => !planned.has(c.id) && fits(c) && (valueOf.get(c.id) ?? 0) >= min && (valueOf.get(c.id) ?? 0) <= room).map((c) => ({ c, v: valueOf.get(c.id)!, from: null as string | null }));
      const lent = (await lendableMythics(db, min, room, p.id)).filter((x) => fits(x.c) && !planned.has(x.c.id) && ![...roomPicks.values()].some((r) => r.c.id === x.c.id));
      const rp = pickMythicWithRoom(now, ownW, pref) ?? pickMythicWithRoom(now, lent, pref);
      if (rp) {
        roomPicks.set(p.id, { c: rp.c, from: rp.from });
        planned.add(rp.c.id);
      }
      continue;
    }
    const pick = pickMythicRefill(
      now,
      // Within the pack's Mythic value share (pool-guard mythicRuleFor), so the pool safety check doesn't refuse the
      // whole batch and stall this pack's restock (Dec 16 2026).
      waiting.filter((c) => !planned.has(c.id) && (valueOf.get(c.id) ?? 0) >= min && (valueOf.get(c.id) ?? 0) <= mythicRoom(p, now.cards + 1)).map((c) => ({ c, v: valueOf.get(c.id)! })),
      last === "Vintage" ? "Modern" : "Vintage",
    );
    if (!pick) {
      // Nothing fits under the ceiling as is (a cheap pack's Mythic alone lifts EV over it, Dec 17 2026): pick one to go
      // in with room made for it after the batch: a waiting card first, else an extra copy lent by Gold/Grail/Collector.
      const room = Math.min(mythicRoom(p, now.cards + 1), p.maxValueBits ?? Infinity);
      const pref = last === "Vintage" ? "Modern" : "Vintage";
      const own = waiting.filter((c) => !planned.has(c.id) && (valueOf.get(c.id) ?? 0) >= min && (valueOf.get(c.id) ?? 0) <= room).map((c) => ({ c, v: valueOf.get(c.id)!, from: null as string | null }));
      // An off-shelf pool (Bit, Collector: only feeds shared-pool packs) never borrows a Mythic. Grail lent Bit one and took
      // it back every 10 minutes because it never fit there (Dec 21 2026).
      const lent = packEnded(p) || (!p.active && isRetiredSource(p.id)) ? [] : (await lendableMythics(db, min, room, p.id)).filter((x) => !planned.has(x.c.id) && ![...roomPicks.values()].some((r) => r.c.id === x.c.id));
      const rp = pickMythicWithRoom(now, own, pref) ?? pickMythicWithRoom(now, lent, pref);
      if (rp) {
        roomPicks.set(p.id, { c: rp.c, from: rp.from });
        planned.add(rp.c.id);
      }
      continue;
    }
    const era = eraOf(pick.c);
    await db.appValue.upsert({ where: { key }, create: { key, value: era }, update: { value: era } });
    plan.set(p.id, [...mine, pick.c]);
    planned.add(pick.c.id);
    picks.set(p.id, pick.c);
  }
  return { picks, roomPicks };
}

export async function runAutoRestock(db: PrismaClient, opts: { force?: boolean; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  await refreshEvBoost(db);
  // Atomic claim: only one instance per hour gets a row back.
  const since = new Date(now.getTime() - (opts.force ? 0 : autoRestockMinutes() * 60_000 - 30_000));
  const claimed = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "AppValue" ("key", "value", "updatedAt") VALUES (${AUTO_KEY}, ${now.toISOString()}, ${now})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = EXCLUDED."updatedAt"
    WHERE "AppValue"."updatedAt" <= ${since}
    RETURNING "key"`;
  const none = { routed: 0, held: 0, drafts: 0, listed: 0, borrowed: 0, versions: [] as { packId: string; version: number }[], rebalanced: [] as Awaited<ReturnType<typeof autoRebalance>> };
  if (!claimed.length) return { ran: false, ...none, retiered: 0 };
  const retiered = await dailyTiers(db, now);
  const draftPacks = await db.sitePack.count({ where: { autoDrafts: true, OR: [{ targetEvPct: { not: null } }, { kind: { not: "pack" } }] } });
  const listedBefore = new Date(now.getTime() - DRAFT_HOLD_MIN * 60_000);
  const free = unpooledFree();
  // Priority sets (Trevor, Dec 10 2026: Aura Seeker "into pools ASAP"): their singles skip the hold too, go first, and
  // swap in for same-tier cards when no pack has room (runPrioritySwaps below).
  // New listings (Dec 10 2026) are priority cards too once the hold has passed: first in line for open room, then swaps.
  const rule = draftPacks ? await priorityRule(db, now) : { sets: [] as string[], newSince: null };
  const sets = rule.sets;
  const priWhere = priorityWhere(sets);
  const waiting = await db.siteCopy.findMany({
    where: draftPacks
      ? {
          ...free,
          OR: [
            { autoRestock: true },
            { autoRestock: false, demo: false, createdAt: { lte: listedBefore } },
            { autoRestock: false, demo: false, kind: "sealed" },
            ...(priWhere ? [{ autoRestock: false, demo: false, kind: "card", ...priWhere }] : []),
          ],
        }
      : { ...free, autoRestock: true },
    orderBy: { updatedAt: "asc" },
    take: 3000,
  });
  // Sealed product skips the hold too (Trevor, Dec 9 2026: packs should be "ready to go into the box as soon as I list
  // them"); Pool Rules keep it out of card packs.
  // Prize pools skip the 2-hour hold (Trevor, Dec 3 2026: spins must stay full all the time). Fresh listings
  // may go to Daily Spins / Spark Shop only; packs still wait the full hold.
  const freshForPrizes = await db.siteCopy.findMany({
    where: { ...free, autoRestock: false, demo: false, createdAt: { gt: listedBefore }, NOT: priWhere ? [{ kind: "sealed" }, priWhere] : { kind: "sealed" } },
    orderBy: { createdAt: "asc" },
    take: 1000,
  });
  const values = await retailOf(db, waiting);
  const freshValues = await retailOf(db, freshForPrizes);
  const states = await poolStates(db);
  const build = await buildModeOn(db);
  const base = new Map([...states].map(([id, st]) => [id, { cards: st.cards, retail: st.retail }]));
  const valueOf = new Map(waiting.map((c, i) => [c.id, values[i] ?? 0]));
  freshForPrizes.forEach((c, i) => valueOf.set(c.id, freshValues[i] ?? 0));
  const draftStates = [...states.values()].filter((st) => st.pack.autoDrafts);
  const plan = new Map<string, SiteCopy[]>();
  // Prize pools first (Trevor, Dec 3 2026: Daily Spins must stay full all the time): each Fill Rule range with
  // Auto-Fill on is topped up before any pack routes, and packs never get those cards.
  const prizeTaken = new Set<string>();
  const prizeShort = new Map<string, PrizeShort[]>();
  for (const [packId, cards] of await planPrizeFill(db, states, [...waiting, ...freshForPrizes], valueOf, prizeShort)) {
    plan.set(packId, cards);
    for (const c of cards) prizeTaken.add(c.id);
  }
  // Highest value first, so scarce chase cards go where they're needed most.
  const have = await pooledSealedCounts(db);
  const sorted = interleaveSameValue(
    waiting.map((c, i) => ({ c, v: values[i] })).filter(({ c }) => !prizeTaken.has(c.id)).sort((a, b) => (b.v ?? 0) - (a.v ?? 0)),
    (x) => x.v,
    (x) => x.c.printingKey,
    { close: VARIETY_CLOSE, have },
  );
  // Priority-set cards first (keeps the value order within each group).
  const pri = (c: SiteCopy) => !c.autoRestock && copyKind(c) === "card" && isPriority(c, rule);
  const order = ruleOn(rule) ? [...sorted.filter((x) => pri(x.c)), ...sorted.filter((x) => !pri(x.c))] : sorted;
  let held = 0;
  let todo = order;
  // Tier fill (Dec 6 2026; Build Mode only before): Auto-Fill packs with a full set of tier floors take cards in their
  // tier mix, the pack with the fewest packs left first. Remaining cards and other packs use card-by-card routing.
  const tierPacks = new Set<string>();
  if (tierFillOn(build)) {
    const lanes = draftStates.filter((st) => !isPrizePool(st.pack) && routeFloors(st.pack));
    const taken = new Set<string>();
    const priced = todo.filter((x) => x.v && x.v > 0).map((x) => ({ c: x.c, v: x.v! }));
    // Two passes when priority sets are on: their cards fill first, then everything else gets the room left.
    const passes = ruleOn(rule) ? [priced.filter((x) => pri(x.c)), priced.filter((x) => !pri(x.c))] : [priced];
    for (const batch of passes)
      for (const [packId, cards] of planTierFill(lanes, batch)) {
        plan.set(packId, [...(plan.get(packId) ?? []), ...cards]);
        for (const c of cards) taken.add(c.id);
      }
    for (const st of lanes) tierPacks.add(st.pack.id);
    todo = todo.filter((x) => !taken.has(x.c.id));
  }
  const allStates = [...states.values()].filter((st) => !tierPacks.has(st.pack.id) && !offShelf(st.pack));
  const draftRoutable = draftStates.filter((st) => !tierPacks.has(st.pack.id));
  // Build Mode: cards no pack could take get more passes (cheaper cards placed meanwhile make room under the ceiling).
  for (let pass = 0; pass < (build ? 25 : 1) && todo.length; pass++) {
    const next: typeof order = [];
    for (const x of todo) {
      const { c, v } = x;
      const st = v && v > 0 ? routeCard(v, c, c.autoRestock ? allStates : draftRoutable, { build }) : null;
      if (!st) {
        if (v && v > 0) next.push(x);
        continue;
      }
      st.cards++;
      st.retail += v!;
      if (st.mix) st.mix = addType(st.mix, c);
      countTier(st, v!);
      noteChase(st, c, v!);
      if (tierFor(v!, tierRules(st.pack.tierRules)) === st.topTier) st.top++;
      plan.set(st.pack.id, [...(plan.get(st.pack.id) ?? []), c]);
    }
    if (next.length === todo.length) break;
    todo = next;
  }
  // listed Drafts no pool needs are not "held": they're ordinary Drafts
  held = order.filter(({ c }) => c.autoRestock && ![...plan.values()].some((cards) => cards.includes(c))).length;
  // Each pack's batch must leave its pool inside the EV band (or, for a pool that already had cards, closer
  // to target). Card-by-card routing alone can seed an empty pool with one big card and then pile in
  // everything that pulls EV back down without ever reaching the band; trim those batches instead.
  for (const [packId, cards] of plan) {
    const st = states.get(packId)!;
    if (isPrizePool(st.pack)) continue;
    // Buybacks keep the routing they had before; only the listed-Draft part of a batch is trimmed.
    const buybacks = cards.filter((c) => c.autoRestock);
    const b0 = base.get(packId)!;
    const withBuybacks = { cards: b0.cards + buybacks.length, retail: b0.retail + buybacks.reduce((a, c) => a + valueOf.get(c.id)!, 0) };
    const listed = cards.filter((c) => !c.autoRestock).map((c) => ({ c, v: valueOf.get(c.id)! }));
    const kept = [...buybacks, ...(listed.length ? trimToBand(st.pack, withBuybacks, listed, { build }).map((x) => x.c) : [])];
    if (kept.length) plan.set(packId, kept);
    else plan.delete(packId);
  }
  // Buyback-loop fix (Trevor, Nov 27 2026): a pack (Auto-Fill on) still outside its EV band after routing gets
  // more Drafts, ADD-ONLY: lower-value ones if EV is too high, higher-value ones if too low, aiming at its target
  // (never past the EV_CEILING). Removing cards stays a staff Reshuffle. Same 2-hour hold as above.
  // Shared-pool packs take what's left (Trevor, Dec 26 2026: "492 sold back cards waiting for auto restock but wont go
  // into anything"). See planBlendFill.
  // A card whose pack already holds its 5 copies is dropped here, not only at the end, so a shared-pool pack can take it
  // (Trevor, Dec 28 2026: "400 cards in the singles shop not going into packs"; the refill kept picking the full pack).
  if (!build && blendAutoFillOn()) await capPlanCopies(db, plan);
  if (!build && blendAutoFillOn()) await planBlendFill(db, states, base, plan, waiting, valueOf, prizeTaken);
  // Sold-back cards nothing took go back to a list-only pool (Chase) when they fit its list (Trevor, Dec 26 2026). See planListReturn.
  if (!build && listReturnOn()) planListReturn(states, plan, waiting, valueOf, prizeTaken);
  const fixed = await addOnlyFix(db, states, plan, waiting, valueOf, build);
  const { picks: mythicPicks, roomPicks: mythicRoomPicks } = await mythicRefill(db, states, base, plan, waiting, valueOf);
  await capPlanCopies(db, plan);
  const dropped = await fitPlanToGuard(db, states, plan, valueOf);
  const versions: { packId: string; version: number }[] = [];
  let routed = 0,
    drafts = 0;
  for (const [packId, cards] of plan) {
    const st = states.get(packId)!;
    const out = await db.$transaction(
      async (tx) => {
        await lockPack(tx, packId);
        const prev = await ensureBaseline(tx, packId, "auto-restock");
        // Only cards still free and unchanged (staff may have listed, staged, made Active or deleted one meanwhile).
        const fresh = await tx.siteCopy.findMany({
          where: {
            ...free,
            OR: [
              { id: { in: cards.filter((c) => c.autoRestock).map((c) => c.id) }, autoRestock: true },
              { id: { in: cards.filter((c) => !c.autoRestock).map((c) => c.id) }, autoRestock: false, demo: false },
            ],
          },
        });
        if (!fresh.length) return null;
        const fromDrafts = fresh.filter((c) => !c.autoRestock).length;
        const note = !fromDrafts ? "Buyback Restock" : fromDrafts === fresh.length ? "Auto Restock" : "Auto Restock (Drafts + Buybacks)";
        const v = await applyRestock(tx, st.pack, prev, fresh, null, { actor: "auto-restock", note, auto: true });
        if (!v) return null;
        const added = new Set(v.addIds as string[]);
        return { v, fromDrafts: fresh.filter((c) => !c.autoRestock && added.has(c.id)).length };
      },
      { timeout: 20_000 },
    ).catch((e) => {
      // Pool safety check refused this pack's batch (Dec 16 2026): skip it, keep restocking the others.
      if (e instanceof PoolGuardRefused) return null;
      throw e;
    });
    if (out) {
      versions.push({ packId, version: out.v.version! });
      routed += (out.v.addIds as string[]).length;
      drafts += out.fromDrafts;
    }
  }
  const listed = await listUnroutedBuybacks(db, waiting.filter((c) => c.autoRestock && c.status === "DRAFT").map((c) => c.id));
  const borrowed = await borrowForPrizes(db, prizeShort, versions);
  // A Mythic refill the safety check left out of the batch (it alone would lift EV over the range) goes in with room
  // made for it: one Reshuffle-style version that adds it and trims the pool back into range (Dec 17 2026).
  const mythicRoomed: { packId: string; version?: number; error?: string; from?: string }[] = [];
  for (const [packId, cards] of dropped) {
    const st = states.get(packId);
    const p = st?.pack;
    if (!p || p.topTierMin == null || !Array.isArray(p.tierMix) || p.tierMix.length !== MYTHIC_MIX_LEN) continue;
    // The Mythic refill's pick, else the cheapest Mythic-value card the trim left out (within the Mythic value share).
    const pick = mythicPicks.get(packId);
    const c =
      pick && cards.some((x) => x.id === pick.id)
        ? pick
        : cards
            .filter((x) => (valueOf.get(x.id) ?? 0) >= p.topTierMin! && (valueOf.get(x.id) ?? 0) <= mythicRoom(p, st!.cards + 1))
            .sort((a, b) => (valueOf.get(a.id) ?? 0) - (valueOf.get(b.id) ?? 0))[0];
    if (!c) continue;
    const poolNow = await db.siteCopy.findMany({ where: { packId, status: "POOLED" }, select: { printingKey: true, condition: true, retailBits: true } });
    if ((await retailOf(db, poolNow)).some((v) => (v ?? 0) >= p.topTierMin!)) continue;
    try {
      const r = await reshufflePack(db, "auto-restock", packId, true, { forceAdd: c.id });
      mythicRoomed.push({ packId, version: (r as { version?: number }).version });
    } catch (e) {
      if (!(e instanceof RestockError) && !(e instanceof PoolGuardRefused)) console.error(`[auto-restock] Mythic refill with room ${packId} failed`, e);
      mythicRoomed.push({ packId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  // A pack whose Mythic can't fit under the ceiling as is (Dec 17 2026): the picked card goes in with room made for it.
  // A card lent by another pool leaves that pool first (its own logged version) and goes back if the refill fails.
  for (const [packId, { c, from }] of mythicRoomPicks) {
    if (mythicRoomed.some((r) => r.packId === packId && r.version != null)) continue;
    const to = states.get(packId)?.pack.title ?? packId;
    const lend = async (back: boolean) => {
      await moveCopies(db, from!, [c.id], back ? "add" : "remove", back ? `Mythic loan to ${to} undone` : `Mythic lent to ${to}`);
    };
    try {
      if (from) await lend(false);
      const r = await reshufflePack(db, "auto-restock", packId, true, { forceAdd: c.id });
      mythicRoomed.push({ packId, version: (r as { version?: number }).version, ...(from ? { from } : {}) });
    } catch (e) {
      if (!(e instanceof RestockError) && !(e instanceof PoolGuardRefused)) console.error(`[auto-restock] Mythic refill with room ${packId} failed`, e);
      if (from && (await db.siteCopy.count({ where: { id: c.id, ...unpooledFree() } })))
        await lend(true).catch((e2) => console.error(`[auto-restock] Mythic loan ${c.id} back to ${from} failed`, e2));
      mythicRoomed.push({ packId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (mythicRoomed.length) console.info(`[auto-restock] Mythic refill with room: ${JSON.stringify(mythicRoomed)}`);
  // Pools borrow from pools to fill tier gaps and language caps (Trevor, Dec 17 2026).
  const poolBorrow = await borrowAcrossPools(db, now, opts.force);
  const prioritySwapped = ruleOn(rule) ? await runPrioritySwaps(db, rule, now) : [];
  const rebalanced = autoRebalanceOn() ? await autoRebalance(db) : [];
  const blendBorrowed = await blendBorrowChases(db).catch((e) => (console.error("[auto-restock] blend chase borrow failed", e), []));
  return { ran: true, routed, held, drafts, listed, versions, retiered, loopFixed: fixed, buildMode: build, borrowed, poolBorrow, prioritySwapped, rebalanced, blendBorrowed };
}

/**
 * Automatic adds or removes saved as their own pool version, without going through the pack's staged restock (Dec 21 2026):
 * publishing a staged restock would also publish whatever staff have staged there. Copies already staged or gone are skipped.
 */
async function moveCopies(db: PrismaClient, packId: string, ids: string[], mode: "add" | "remove", note: string) {
  const pack = await packOrThrow(db, packId);
  return db.$transaction(
    async (tx) => {
      await lockPack(tx, packId);
      const prev = await ensureBaseline(tx, packId, "auto-restock");
      const rows = await tx.siteCopy.findMany({ where: { id: { in: ids }, ...(mode === "add" ? unpooledFree() : { status: "POOLED", packId, ownerId: null, restockId: null }) } });
      const out = rows.length ? await applyRestock(tx, pack, prev, rows, null, { actor: "auto-restock", note, auto: false }) : null;
      if (!out) throw new RestockError("None of these cards can be moved. Refresh and try again.");
      return out;
    },
    { timeout: 20_000 },
  );
}

/** One loan between two pools in one transaction: both versions are saved or neither. `swapOut` = the borrower's own cards that leave to make room. */
async function lendCopies(db: PrismaClient, from: Parameters<typeof applyRestock>[1], to: Parameters<typeof applyRestock>[1], ids: string[], notes: { lent: string; borrowed: string }, swapOut: string[] = []) {
  return db.$transaction(
    async (tx) => {
      for (const id of [from.id, to.id].sort(cmp)) await lockPack(tx, id);
      const fPrev = await ensureBaseline(tx, from.id, "auto-restock");
      const tPrev = await ensureBaseline(tx, to.id, "auto-restock");
      const rows = await tx.siteCopy.findMany({ where: { id: { in: ids }, status: "POOLED", packId: from.id, ownerId: null, restockId: null } });
      const lv = rows.length ? await applyRestock(tx, from, fPrev, rows, null, { actor: "auto-restock", note: notes.lent, auto: false }, "DRAFT") : null;
      if (!lv) return null;
      const moves = await tx.siteCopy.findMany({
        where: { OR: [{ id: { in: lv.removeIds as string[] }, ...unpooledFree() }, { id: { in: swapOut }, status: "POOLED", packId: to.id, ownerId: null, restockId: null }] },
      });
      const bv = await applyRestock(tx, to, tPrev, moves, null, { actor: "auto-restock", note: notes.borrowed, auto: false });
      if (!bv || (bv.addIds as string[]).length !== (lv.removeIds as string[]).length) throw new Error("borrow: pool refused lent cards");
      return [lv.version!, bv.version!] as [number, number];
    },
    { timeout: 20_000 },
  );
}

/** Most own chases one shared-pool pack borrows in one run, and how often it may borrow. */
const BLEND_BORROW_MAX = 12;
const BLEND_BORROW_EVERY_MIN = 60;
/**
 * Shared-pool packs borrow chases (Trevor, Dec 19 2026: "Why is sapphire pack stuck at the low EV?"). A blend's union is
 * mostly its sources' cheap cards, so its own chases carry its EV; when they get pulled, its Reshuffle can only refill
 * from unpooled cards, and there are often none in its range (English 1,000-8,000 for Sapphire). Then, under the Dec 17
 * standing rule (any pool may pull from other pools to fill gaps), an on-sale blend below its band borrows extra copies
 * (the lender keeps one of the printing) from single-card packs that aren't its sources, from its minimum value up to
 * (not including) its Mythic floor, until its union EV reaches the band's middle. A lender only lends while its own EV
 * stays inside its band (a retired lender, off the shelf, has no band to keep). At most once an hour per blend.
 */
/**
 * Tier-aware borrowing plan for a shared-pool pack (pure; Trevor, Dec 20 2026: "too few legendaries in sapphire, pixel
 * and mystery"). The Dec 19 borrow always took the cheapest qualifying card, which is an Epic, so blends filled up with
 * Epics while their Legendaries got pulled and never came back. Now:
 * - the tier furthest below its share of the union (Tier Mix pct x union cards) is filled first, Legendary before Epic;
 *   a card whose tier is already at its share is only taken when the pack is below its band and nothing short fits;
 * - when the Legendary tier is short by BLEND_TIER_GAP or more the pack borrows even while its EV is in band, and an add
 *   that would push EV over the top is paired with taking out one or two of the pack's OWN cards from tiers over their
 *   share (Epics first), so EV stays about the same;
 * - a retired lender (off the shelf, its cards only ride in other packs) may lend its single copies; an active lender
 *   still keeps one copy of every printing it lends.
 */
export type BlendBorrowCand = { id: string; v: number; lender: string; key: string; printingKey: string; retired: boolean; appeal: number };
export type BlendBorrowOwn = { id: string; v: number; printingKey: string };
export const BLEND_TIER_GAP = 2;
const lexLess = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};
export function planBlendBorrow(input: {
  pack: { cardsPerPack: number; priceBits: number };
  band: { lo: number; hi: number; aim: number };
  /** Below the band, borrow up to this EV (default the band's middle). The keeper fills to the upper middle. */
  fillTo?: number;
  rules: TierRule[];
  mix: { name: string; pct: number }[];
  unionVals: number[];
  own: BlendBorrowOwn[];
  cands: BlendBorrowCand[];
  /** Copies of each lender key (lender|printing|condition) still in its pool. */
  count: Map<string, number>;
  /** May this lender give up a card worth v (its own band check)? Called before each pick; `take` commits it. */
  lenderOk: (lender: string, v: number) => boolean;
  take: (lender: string, v: number) => void;
  max: number;
  /** Values of the pack's fill cards (SITE_BLEND_PACKS |fillNavgM, counted in unionVals). They only pad the pack up to an
   *  average, and the draw drops them by itself when a bigger card comes in, so they are room for one (Dec 28 2026). */
  fillers?: number[];
}) {
  const { pack, band, rules, mix } = input;
  const fillers = [...(input.fillers ?? [])].sort((a, b) => a - b);
  const padded = fillers.length > 0;
  const tierOf = (v: number) => tierFor(v, rules) ?? rules[0]?.name ?? "";
  const pctOf = new Map(mix.map((m) => [m.name, m.pct]));
  const have = new Map<string, number>();
  for (const v of input.unionVals) have.set(tierOf(v), (have.get(tierOf(v)) ?? 0) + 1);
  let cards = input.unionVals.length;
  let retail = input.unionVals.reduce((a, v) => a + v, 0);
  const shortOf = (t: string) => Math.round((cards * (pctOf.get(t) ?? 0)) / 100) - (have.get(t) ?? 0);
  const rank = new Map(rules.map((r, i) => [r.name, i]));
  const ev0 = evPct(retail, cards, pack);
  const out = { adds: [] as BlendBorrowCand[], removes: [] as BlendBorrowOwn[], evBefore: ev0, evAfter: ev0, gap: false };
  if (ev0 == null || !cards) return out;
  // The tier under Legendary counts too in a pack with fill cards: they hold its EV in band, so it never borrows for EV.
  const under = rules[(rank.get(LEGENDARY) ?? 0) - 1]?.name;
  const gapMode = () => shortOf(LEGENDARY) >= BLEND_TIER_GAP || (padded && !!under && shortOf(under) >= BLEND_TIER_GAP);
  out.gap = gapMode();
  const startedLow = ev0 < band.lo;
  if (!startedLow && !out.gap) return out;
  const ownKeys = new Map<string, number>();
  for (const c of input.own) ownKeys.set(c.printingKey, (ownKeys.get(c.printingKey) ?? 0) + 1);
  const gone = new Set<string>();
  const used = new Set<string>();
  const shift = (v: number, sign: 1 | -1) => {
    const t = tierOf(v);
    have.set(t, (have.get(t) ?? 0) + sign);
    cards += sign;
    retail += sign * v;
  };
  // Own cards that may go back out to make room: tiers over their share, below Legendary (Epics first), most valuable first.
  const roomFor = (need: number) => {
    const picks: BlendBorrowOwn[] = [];
    const pool = input.own
      .filter((c) => !gone.has(c.id) && c.v > 0 && (rank.get(tierOf(c.v)) ?? 0) < (rank.get(LEGENDARY) ?? Infinity))
      .sort((a, b) => (rank.get(tierOf(b.v)) ?? 0) - (rank.get(tierOf(a.v)) ?? 0) || b.v - a.v);
    let got = 0;
    for (const c of pool) {
      if (picks.length >= 2 || got >= need) break;
      if (shortOf(tierOf(c.v)) + picks.filter((p) => tierOf(p.v) === tierOf(c.v)).length >= 0) continue; // tier not over its share
      picks.push(c);
      got += c.v;
    }
    return got >= need ? picks : null;
  };
  for (let guard = 0; guard < 500; guard++) {
    if (out.adds.length >= input.max) break;
    // Below the band: borrow up to the aim (as before). Legendary tier short: keep going while it is short.
    const low = startedLow && evPct(retail, cards, pack)! < Math.min(input.fillTo ?? band.aim, band.hi);
    if (!low && !gapMode()) break;
    // Best candidate: a short tier first (highest short tier), then retired lender, appeal, cheapest.
    let best: BlendBorrowCand | null = null;
    let bestKey: number[] | null = null;
    for (const x of input.cands) {
      if (used.has(x.id)) continue;
      if (padded && !low && (rank.get(tierOf(x.v)) ?? 0) < (rank.get(LEGENDARY) ?? 0) - 1) continue;
      if ((input.count.get(x.key) ?? 0) < (x.retired ? 1 : 2) || (ownKeys.get(x.printingKey) ?? 0) >= 1) continue;
      const t = tierOf(x.v);
      const short = shortOf(t) > 0;
      if (!short && !low) continue;
      const k = [short ? 0 : 1, short ? -(rank.get(t) ?? 0) : 0, x.retired ? 0 : 1, -x.appeal, x.v];
      if (bestKey && !lexLess(k, bestKey)) continue;
      // A card its lender can't spare is skipped.
      if (!input.lenderOk(x.lender, x.v)) continue;
      best = x;
      bestKey = k;
    }
    if (!best) break;
    used.add(best.id);
    let after = evPct(retail + best.v, cards + 1, pack)!;
    let room: BlendBorrowOwn[] = [];
    // Over the top (or, while filling an in-band tier gap, past the aim): make room from the pack's own over-share cards.
    const ceiling = low ? band.hi : band.aim;
    // Fill cards step aside first, exactly as the draw does it.
    const aside: number[] = [];
    while (after > ceiling && fillers.length) {
      aside.push(fillers.pop()!);
      after = evPct(retail + best.v - aside.reduce((a, v) => a + v, 0), cards + 1 - aside.length, pack)!;
    }
    if (after > ceiling && aside.length) { fillers.push(...aside.splice(0).reverse()); after = evPct(retail + best.v, cards + 1, pack)!; }
    if (after > ceiling) {
      const target = (ceiling * (cards + 1) * pack.priceBits) / 100 / pack.cardsPerPack;
      const r = roomFor(retail + best.v - target);
      if (!r) continue;
      room = r;
      after = evPct(retail + best.v - r.reduce((a, c) => a + c.v, 0), cards + 1 - r.length, pack)!;
      if (after > band.hi || after < band.lo) continue;
    }
    input.take(best.lender, best.v);
    input.count.set(best.key, (input.count.get(best.key) ?? 0) - 1);
    ownKeys.set(best.printingKey, 1);
    shift(best.v, 1);
    for (const v of aside) shift(v, -1);
    for (const c of room) {
      gone.add(c.id);
      shift(c.v, -1);
      out.removes.push(c);
    }
    out.adds.push(best);
  }
  out.evAfter = evPct(retail, cards, pack);
  return out;
}

/**
 * Where a blend below its band is filled back to (Dec 20 2026, Trevor: "Sapphire keeps getting stuck out of its EV
 * range"): halfway between the band's middle and its top. Sapphire's union is ~370 cards at 350 Cardbits, so one
 * Legendary pulled is 2-6 EV points; filling only to the middle put it back under the band with the next big pull.
 */
export const blendFillTo = (band: { aim: number; hi: number }) => Math.round(((band.aim + band.hi) / 2) * 100) / 100;

async function blendBorrowChases(db: PrismaClient, opts: { only?: string[] } = {}) {
  const out: { packId: string; from: string; copies: number; evBefore: number; evAfter: number; returned?: number }[] = [];
  const packs = await db.sitePack.findMany();
  for (const p of packs) {
    if (!isBlend(p.id) || !p.active || restockEnded(p)) continue;
    if (opts.only && !opts.only.includes(p.id)) continue;
    const band = evBand(blendPlanPack(p));
    if (!band) continue;
    const u = await blendUnion(db, p);
    // Only the pack's own copies its draw counts (a Japanese cap can leave some out), Dec 20 2026.
    const own = (await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", ...notEscapeLocked() } })).filter((c) => u.ownIn.has(c.id));
    const lent = u.lent.filter((c) => !isEscapeLock(c.restockId));
    const [ownVals, lentVals] = await Promise.all([retailOf(db, own), retailOf(db, lent)]);
    const unionVals = [...ownVals, ...lentVals].map((v) => v ?? 0);
    // The hourly limit is for in-band tier swaps only (Dec 20 2026): a blend under its band borrows every run, so it is
    // never left out of range waiting for the hour to pass.
    const key = `cardbit-site:blend-borrow-at:${p.id}`;
    const evNow = evPct(unionVals.reduce((a, v) => a + v, 0), unionVals.length, p);
    const under = evNow != null && evNow < band.lo;
    const last = under ? null : await db.appValue.findUnique({ where: { key } });
    if (last && Date.now() - new Date(last.value).getTime() < BLEND_BORROW_EVERY_MIN * 60_000) continue;
    const lo = Math.max(p.minValueBits ?? 0, 1);
    const hi = p.topTierMin ?? Infinity;
    const sources = new Set(blendSources(p.id));
    // A pack with fill cards never draws its sources' bigger cards, so for those a source lends like any other pack.
    const fill = blendRules(p.id);
    const fillFrom = fill.fillMaxBits && fill.lendMaxBits ? fill.lendMaxBits : null;
    const lenders = packs.filter(
      (l) => l.id !== p.id && l.id !== "booster-box" && (fillFrom != null || !sources.has(l.id)) && !isBlend(l.id) && !isPrizePool(l) && l.cardsPerPack === 1 && l.kind === "pack",
    );
    if (!lenders.length) continue;
    const copies = await db.siteCopy.findMany({ where: { packId: { in: lenders.map((l) => l.id) }, status: "POOLED", restockId: null, ownerId: null, demo: false, kind: "card" } });
    const vals = await retailOf(db, copies);
    const count = new Map<string, number>();
    const lstate = new Map<string, { cards: number; retail: number }>();
    copies.forEach((c, i) => {
      const k = `${c.packId}|${c.printingKey}|${c.condition}`;
      count.set(k, (count.get(k) ?? 0) + 1);
      const s = lstate.get(c.packId!) ?? { cards: 0, retail: 0 };
      s.cards++;
      s.retail += vals[i] ?? 0;
      lstate.set(c.packId!, s);
    });
    const byId = new Map(lenders.map((l) => [l.id, l]));
    const byCopy = new Map(copies.map((c) => [c.id, c]));
    // A lender never gives up one of its own Legendaries while its Legendary tier is at or under its share (Mystery
    // keeps its Legendaries for Mystery), Dec 20 2026.
    const lenderTiers = new Map<string, { rules: TierRule[]; have: Map<string, number>; pct: Map<string, number>; n: number }>();
    copies.forEach((c, i) => {
      const l = byId.get(c.packId!)!;
      let t = lenderTiers.get(l.id);
      if (!t) lenderTiers.set(l.id, (t = { rules: tierRules(l.tierRules), have: new Map(), pct: new Map(tierMix(l.tierMix).map((m) => [m.name, m.pct])), n: 0 }));
      const name = tierFor(vals[i] ?? 0, t.rules) ?? "";
      t.have.set(name, (t.have.get(name) ?? 0) + 1);
      t.n++;
    });
    const lenderSpare = (lenderId: string, v: number) => {
      const t = lenderTiers.get(lenderId);
      if (!t) return true;
      const name = tierFor(v, t.rules) ?? "";
      if (name !== LEGENDARY) return true;
      return (t.have.get(name) ?? 0) - 1 >= Math.round((t.n * (t.pct.get(name) ?? 0)) / 100);
    };
    const cands: BlendBorrowCand[] = copies
      .map((c, i) => ({ c, v: vals[i] ?? 0 }))
      .filter((x) => x.v >= lo && x.v < hi && (!sources.has(x.c.packId!) || x.v >= (fill.fillMaxBits ?? Infinity)) && blendMythicFits(p.id, x.c) && chaseAppeal(x.c) > 0 && !ruleBreak(p, x.c, x.v))
      .map((x) => ({
        id: x.c.id, v: x.v, lender: x.c.packId!, key: `${x.c.packId}|${x.c.printingKey}|${x.c.condition}`, printingKey: x.c.printingKey,
        // Off the shelf (Collector, Bit after Dec 18): its cards only ride in other packs.
        retired: packEnded(byId.get(x.c.packId!)!), appeal: chaseAppeal(x.c),
      }));
    const plan = planBlendBorrow({
      pack: p, band, fillTo: blendFillTo(band), rules: tierRules(p.tierRules), mix: tierMix(p.tierMix), unionVals,
      own: own.map((c, i) => ({ id: c.id, v: ownVals[i] ?? 0, printingKey: c.printingKey })).filter((c) => !mythicOnlyByRefill(p, c.v)),
      cands, count, max: BLEND_BORROW_MAX,
      fillers: fillFrom != null ? lentVals.map((v) => v ?? 0).filter((v) => v >= fillFrom) : [],
      lenderOk: (id, v) => {
        // Every lender stays inside its own band, an off-shelf one too (Collector's pool still feeds Crown).
        const lender = byId.get(id)!;
        if (!lenderSpare(id, v)) return false;
        const lBand = evBand(lender);
        const ls = lstate.get(id)!;
        const lAfter = evPct(ls.retail - v, ls.cards - 1, lender);
        if (!lBand) return true;
        if (lAfter == null || lAfter < lBand.lo) return false;
        // Taking a card worth less than the lender's average raises its value; the safety check refuses that over the top
        // (Dec 29 2026: Gold, so Sapphire got no Legendaries or Epics from the other packs either).
        const lNow = evPct(ls.retail, ls.cards, lender);
        return lAfter <= lBand.hi || (lNow != null && lAfter <= lNow);
      },
      take: (id, v) => {
        const ls = lstate.get(id)!;
        ls.retail -= v;
        ls.cards--;
        const t = lenderTiers.get(id);
        if (t) {
          const name = tierFor(v, t.rules) ?? "";
          t.have.set(name, (t.have.get(name) ?? 0) - 1);
          t.n--;
        }
      },
    });
    if (!plan.adds.length) continue;
    await db.appValue.upsert({ where: { key }, create: { key, value: new Date().toISOString() }, update: { value: new Date().toISOString() } });
    const picks = new Map<string, SiteCopy[]>();
    for (const a of plan.adds) picks.set(a.lender, [...(picks.get(a.lender) ?? []), byCopy.get(a.id)!]);
    let first = true;
    for (const [from, cs] of picks) {
      try {
        // The pack's own over-share cards made room for these (EV-neutral tier swap) go to the Card Shop with the first batch.
        const swap = first ? plan.removes.map((c) => c.id) : [];
        const note = `Borrowed From ${byId.get(from)!.title}${swap.length ? " (Tier Swap)" : ""}`;
        if (!(await lendCopies(db, byId.get(from)!, p, cs.map((c) => c.id), { lent: `Lent To ${p.title}`, borrowed: note }, swap))) continue;
        out.push({ packId: p.id, from, copies: cs.length, evBefore: plan.evBefore!, evAfter: plan.evAfter!, ...(first && plan.removes.length ? { returned: plan.removes.length } : {}) });
        first = false;
      } catch (e) {
        // One lender's refusal doesn't stop the others (Dec 29 2026).
        console.error(`[auto-restock] blend borrow ${from} -> ${p.id} failed`, e);
        continue;
      }
    }
  }
  if (out.length) console.info(`[auto-restock] blend chase borrow: ${JSON.stringify(out)}`);
  return out;
}

/**
 * Shared-pool keeper (Trevor, Dec 20 2026: "Sapphire keeps getting stuck out of its EV range ... same for other packs
 * that share pools"). A blend's union is a few hundred source cards plus a handful of its own chases, so one Mythic
 * pulled from Sapphire is ~6 EV points and one Legendary 2-6. The 10-minute Reshuffle could only refill from unpooled
 * cards (usually none in its range) and the chase borrow ran once an hour, so Sapphire sat under its band most of
 * Dec 20 (86-95%). Every SITE_BLEND_KEEPER_MIN minutes (default 2, once across app-site copies) each on-sale blend
 * outside its band gets, in order: its Reshuffle (sold-back chases are back as Drafts within seconds, so it often finds
 * them now), then a chase borrow from the single-card packs that aren't its sources, filled to blendFillTo. Restocks and
 * Reshuffles are never paused for this; source pools are never touched. SITE_BLEND_KEEPER=off turns it off.
 */
export const blendKeeperMinutes = (env: NodeJS.ProcessEnv = process.env) => {
  const n = Number(env.SITE_BLEND_KEEPER_MIN);
  return Number.isFinite(n) && n >= 1 && n <= 30 ? Math.round(n) : 2;
};
export const blendKeeperOn = (env: NodeJS.ProcessEnv = process.env) => (env.SITE_BLEND_KEEPER ?? "").trim().toLowerCase() !== "off";

export async function keepBlendsInBand(db: PrismaClient) {
  const out: { packId: string; evBefore: number; reshuffled?: number | null; borrowed?: number; evAfter: number | null; error?: string }[] = [];
  await refreshEvBoost(db);
  const packs = await db.sitePack.findMany();
  for (const p of packs) {
    if (!isBlend(p.id) || !p.active || restockEnded(p)) continue;
    const band = evBand(blendPlanPack(p));
    const before = await blendRebalanceEv(db, p);
    if (!band || !before) continue;
    if (before.evPct >= band.lo && before.evPct <= band.hi) continue;
    const row: (typeof out)[number] = { packId: p.id, evBefore: before.evPct, evAfter: before.evPct };
    try {
      const r = await reshufflePack(db, "auto-rebalance", p.id, true);
      row.reshuffled = (r as { version?: number }).version ?? null;
    } catch (e) {
      if (!(e instanceof RestockError) && !(e instanceof PoolGuardRefused)) {
        console.error(`[blend-keeper] ${p.id} reshuffle failed`, e);
        row.error = e instanceof Error ? e.message : String(e);
      }
    }
    const mid = await blendRebalanceEv(db, p);
    if (mid && mid.evPct < band.lo) {
      const b = await blendBorrowChases(db, { only: [p.id] }).catch((e) => (console.error(`[blend-keeper] ${p.id} borrow failed`, e), []));
      row.borrowed = b.reduce((a, x) => a + x.copies, 0);
    }
    row.evAfter = (await blendRebalanceEv(db, p))?.evPct ?? null;
    out.push(row);
  }
  if (out.length) console.info(`[blend-keeper] ${JSON.stringify(out)}`);
  return out;
}

/** Trims each pack's automatic batch to what the pool safety check allows (fitBatchToGuard), so it is never refused. */
async function fitPlanToGuard(db: PrismaClient, states: Map<string, { pack: Parameters<typeof fitBatchToGuard>[0] }>, plan: Map<string, SiteCopy[]>, valueOf: Map<string, number>) {
  const dropped = new Map<string, SiteCopy[]>();
  if (guardMode() !== "on") return dropped;
  for (const [packId, cards] of plan) {
    const st = states.get(packId);
    if (!st || isBlend(packId) || listOnlyPool(packId) || isPrizePool(st.pack)) continue;
    const pool = await db.siteCopy.findMany({ where: { packId, status: "POOLED" }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true, restockId: true } });
    const vals = await retailOf(db, pool);
    const kept = fitBatchToGuard(st.pack, pool, vals, cards, cards.map((c) => valueOf.get(c.id) ?? 0));
    if (kept.length < cards.length) {
      console.warn(`[auto-restock] ${packId}: kept ${kept.length} of ${cards.length} cards so the pool stays inside its EV range`);
      const k = new Set(kept.map((c) => c.id));
      dropped.set(packId, cards.filter((c) => !k.has(c.id)));
    }
    if (kept.length) plan.set(packId, kept);
    else plan.delete(packId);
  }
  return dropped;
}

/**
 * Automatic Reshuffle (Trevor, Dec 6 2026: staff were reshuffling every few minutes to keep EVs in line). After each
 * automatic run, every Auto-Fill pack whose live EV sits outside its band gets the staff Reshuffle (adds first,
 * removals only when adding can't fix it; loop margin kept). Cards staff have staged for a pack stay staged and are
 * never published by this; the fix works around them (Dec 21 2026). Removed cards go to the Card Shop like a staff Reshuffle.
 */
/** The copies one opening of this pack really draws from, Grail Escape riders left out: a shared-pool pack's own counted
 *  chases + every source still lending, else its own pool (Grail Escape cap + top chase, Dec 20 2026). */
export async function drawnPool(db: PrismaClient, p: { id: string; priceBits: number; cardsPerPack: number }) {
  if (listMode(p.id) === "on") return (await listedCopies(db, p.id)).filter((c) => !isEscapeLock(c.restockId));
  if (!isBlend(p.id)) return db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", ...notEscapeLocked() } });
  const u = await blendUnion(db, p);
  const own = (await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", ...notEscapeLocked() } })).filter((c) => u.ownIn.has(c.id));
  return [...own, ...u.lent.filter((c) => !isEscapeLock(c.restockId))];
}

/** Live union EV of a shared-pool pack (null when nothing is priced). */
export async function blendRebalanceEv(db: PrismaClient, p: { id: string; priceBits: number; cardsPerPack: number }) {
  // A Grail Escape card riding in the union for the hour is left out (like every other planner), so the
  // Reshuffle doesn't strip the pack's own chases to "pay" for it (Dec 15 2026, Rayquaza escape into Pixel).
  const u = await blendUnion(db, p);
  const lent = u.lent.filter((c) => !isEscapeLock(c.restockId));
  const own = (await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", ...notEscapeLocked() } })).filter((c) => u.ownIn.has(c.id));
  const all = [...own, ...lent];
  const vals = await retailOf(db, all);
  const ev = evPct(vals.reduce<number>((a, v) => a + (v ?? 0), 0), all.length, p);
  return ev == null ? null : { evPct: ev };
}

/** Exact EV of a multi-item pack's live counted pool (Box Hunt boxes in, Grail Escape riders out). */
export async function exactPoolEv(db: Db, p: { id: string; cardsPerPack: number; priceBits: number; maxJapanese?: number | null; minBoxBits?: number | null }) {
  const pool = await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", ...evCountedPool() }, select: { id: true, printingKey: true, condition: true, retailBits: true, language: true } });
  const vals = await retailOf(db, pool);
  return exactEvPct(p, pool, vals.map((v) => v ?? 0));
}

async function autoRebalance(db: PrismaClient) {
  const out: { packId: string; version?: number; evBefore: number; evAfter?: number | null; error?: string }[] = [];
  const states = await poolStates(db);
  for (const st of states.values()) {
    const p = st.pack;
    // Shared-pool packs (Dec 15 2026) have no Target EV or Auto-Fill: their union EV decides, see blendRebalanceEv.
    const blendEv = isBlend(p.id) && p.active && !restockEnded(p) ? await blendRebalanceEv(db, p) : null;
    if (!blendEv && (isPrizePool(p) || !p.autoDrafts || p.targetEvPct == null || restockEnded(p) || !st.cards)) continue;
    const band = blendEv ? evBand(blendPlanPack(p)) : evBand(p);
    const ev = blendEv ? blendEv.evPct : p.cardsPerPack > 1 ? await exactPoolEv(db, p) : evPct(st.retail, st.cards, p);
    if (!band || ev == null) continue;
    const inBand = ev >= band.lo && ev <= band.hi;
    if (inBand && !sealedOnly(p)) continue;
    try {
      // Sealed boxes in band still get the Reshuffle when its variety swaps would even out the products (Dec 9 2026).
      if (inBand) {
        const look = await reshufflePack(db, "auto-rebalance", p.id, false);
        if (!look.removes.length) continue;
      }
      const r = await reshufflePack(db, "auto-rebalance", p.id, true);
      out.push({ packId: p.id, version: (r as { version?: number }).version, evBefore: ev, evAfter: (r as { evAfter?: number | null }).evAfter ?? null });
    } catch (e) {
      if (!(e instanceof RestockError)) console.error(`[cardbit-site] auto rebalance ${p.id} failed`, e);
      out.push({ packId: p.id, evBefore: ev, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (out.length) console.info(`[auto-rebalance] ${JSON.stringify(out)}`);
  return out;
}

/**
 * Sell-backs (Trevor, Nov 30 2026): a sold-back card stays hidden in Draft until the hourly auto restock has had its
 * chance; whatever it didn't pool is then listed in the market. It stays marked for auto restock, so a later hourly
 * run may still move it from the market into a pool that needs it. Conditional per copy: a card staff staged,
 * moved or deleted meanwhile is left alone.
 */
async function listUnroutedBuybacks(db: PrismaClient, ids: string[]) {
  let listed = 0;
  for (const id of ids) {
    const n = await db.siteCopy.updateMany({ where: { id, status: "DRAFT", autoRestock: true, ownerId: null, restockId: null, kind: "card" }, data: { status: "FOR_SALE" } });
    if (!n.count) continue;
    listed++;
    await db.siteCopyEvent.create({ data: { copyId: id, fromStatus: "DRAFT", toStatus: "FOR_SALE", actor: "auto-restock", reason: "listed: sold back, no pool took it this hour" } });
  }
  return listed;
}

/**
 * Cards each prize pool (Daily Spins, Spark Shop) with Auto-Fill on needs to top up its Fill Rule ranges, oldest
 * listing first. Prize pools pick before packs (Dec 3 2026). Updates the pools' states in place.
 */
export async function planPrizeFill(db: Db, states: Map<string, PoolState>, waiting: SiteCopy[], valueOf: Map<string, number>, short?: Map<string, PrizeShort[]>) {
  const plan = new Map<string, SiteCopy[]>();
  const taken = new Set<string>();
  const prizePools = [...states.values()].filter((st) => isPrizePool(st.pack) && st.pack.autoDrafts && fillTargets(st.pack.fillTargets).length);
  if (!prizePools.length) return plan;
  const pooledNow = await db.siteCopy.findMany({ where: { status: "POOLED", packId: { in: prizePools.map((st) => st.pack.id) } }, select: { packId: true, printingKey: true, condition: true, retailBits: true } });
  const pooledVals = await retailOf(db, pooledNow);
  const byAge = [...waiting].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const st of prizePools) {
    const mine = pooledNow.map((c, i) => ({ c, v: pooledVals[i] })).filter((x) => x.c.packId === st.pack.id);
    for (const t of fillTargets(st.pack.fillTargets)) {
      let need = t.count - mine.filter((x) => x.v != null && inRange(x.v, t)).length;
      for (const c of byAge) {
        if (need <= 0) break;
        const v = valueOf.get(c.id) ?? 0;
        if (taken.has(c.id) || !v || !inRange(v, t) || ruleBreak(st.pack, c, v)) continue;
        if (!c.autoRestock && c.demo) continue;
        if (st.mix && capBreak(st.pack, addType(st.mix, c), st.cards + 1, c)) continue;
        taken.add(c.id);
        need--;
        st.cards++;
        if (st.mix) st.mix = addType(st.mix, c);
        mine.push({ c: { packId: st.pack.id, printingKey: c.printingKey, condition: c.condition, retailBits: c.retailBits }, v });
        plan.set(st.pack.id, [...(plan.get(st.pack.id) ?? []), c]);
      }
      if (need > 0 && short) short.set(st.pack.id, [...(short.get(st.pack.id) ?? []), { target: t, need }]);
    }
  }
  return plan;
}

type PrizeShort = { target: FillTarget; need: number };
/** Packs a Daily Spin / Spark Shop pool may borrow from when no free card fits (Trevor, Dec 3 2026). */
export const PRIZE_DONORS = ["sapphire", "ember", "cobalt"]; // Sapphire, Japanese, Mystery (Jan 2027: Booster and Wildcard are off sale and empty)
/** Sapphire lends only what its own list doesn't take (cards under 230). */
const DONOR_MAX_BITS: Record<string, number> = { sapphire: 229 };
/** A donor keeps at least this many packs' worth of cards; it never lends below that. */
export const DONOR_MIN_PACKS = 20;

/**
 * Prize pools still short after every free card was tried borrow pooled cards from Booster or Wildcard
 * (Trevor, Dec 3 2026: spins must stay full even when packs sell out). Each move is one transaction that holds
 * both pack locks (fixed order) and publishes a donor version ("Lent To Daily Spins") and a prize version
 * ("Borrowed From <pack>"). Picks the in-range card closest to the donor's average value so its EV barely moves,
 * never its last top-tier card, never a card staged elsewhere, and keeps the 5-copy cap.
 */
async function borrowForPrizes(db: PrismaClient, short: Map<string, PrizeShort[]>, versions: { packId: string; version: number }[]) {
  if (!short.size) return 0;
  let borrowed = 0;
  const states = await poolStates(db);
  const donors = PRIZE_DONORS.map((id) => states.get(id)).filter((st): st is PoolState => !!st && !restockEnded(st.pack));
  if (!donors.length) return 0;
  const pooled = await db.siteCopy.findMany({ where: { status: "POOLED", packId: { in: donors.map((d) => d.pack.id) }, ownerId: null, restockId: null, demo: false } });
  const vals = await retailOf(db, pooled);
  const cands = pooled.map((c, i) => ({ c, v: vals[i] ?? 0 })).filter((x) => x.v > 0);
  const used = new Set<string>();
  for (const [prizeId, gaps] of short) {
    const prize = states.get(prizeId);
    if (!prize) continue;
    const copies = await db.siteCopy.groupBy({ by: ["printingKey"], where: { status: "POOLED", packId: prizeId }, _count: { _all: true } });
    const have = new Map(copies.map((r) => [r.printingKey, r._count._all]));
    const moves = new Map<string, SiteCopy[]>();
    for (const g of gaps) {
      for (let n = 0; n < g.need; n++) {
        let best: { c: SiteCopy; v: number; d: PoolState; score: number } | null = null;
        for (const x of cands) {
          if (used.has(x.c.id) || !inRange(x.v, g.target) || x.v > (DONOR_MAX_BITS[x.c.packId!] ?? Infinity) || ruleBreak(prize.pack, x.c, x.v)) continue;
          if ((have.get(x.c.printingKey) ?? 0) >= MAX_COPIES_PER_POOL) continue;
          if (prize.mix && capBreak(prize.pack, addType(prize.mix, x.c), prize.cards + 1, x.c)) continue;
          const d = donors.find((st) => st.pack.id === x.c.packId)!;
          if (d.cards - 1 < DONOR_MIN_PACKS * Math.max(1, d.pack.cardsPerPack)) continue;
          if (d.top <= 1 && tierFor(x.v, tierRules(d.pack.tierRules)) === d.topTier) continue;
          const score = Math.abs(x.v - d.retail / Math.max(1, d.cards)) / Math.max(1, d.cards - 1);
          if (!best || score < best.score) best = { ...x, d, score };
        }
        if (!best) break;
        used.add(best.c.id);
        have.set(best.c.printingKey, (have.get(best.c.printingKey) ?? 0) + 1);
        best.d.cards--;
        best.d.retail -= best.v;
        if (tierFor(best.v, tierRules(best.d.pack.tierRules)) === best.d.topTier) best.d.top--;
        prize.cards++;
        if (prize.mix) prize.mix = addType(prize.mix, best.c);
        moves.set(best.d.pack.id, [...(moves.get(best.d.pack.id) ?? []), best.c]);
      }
    }
    for (const [donorId, cards] of moves) {
      const donor = states.get(donorId)!;
      const out = await db.$transaction(
        async (tx) => {
          for (const id of [donorId, prizeId].sort(cmp)) await lockPack(tx, id);
          const dPrev = await ensureBaseline(tx, donorId, "auto-restock");
          const pPrev = await ensureBaseline(tx, prizeId, "auto-restock");
          const fresh = await tx.siteCopy.findMany({ where: { id: { in: cards.map((c) => c.id) }, status: "POOLED", packId: donorId, ownerId: null, restockId: null } });
          if (!fresh.length) return null;
          const dv = await applyRestock(tx, donor.pack, dPrev, fresh, null, { actor: "auto-restock", note: `Lent To ${prize.pack.title}`, auto: true }, "DRAFT");
          if (!dv) return null;
          const lent = await tx.siteCopy.findMany({ where: { id: { in: dv.removeIds as string[] }, status: "DRAFT", packId: null } });
          const pv = await applyRestock(tx, prize.pack, pPrev, lent, null, { actor: "auto-restock", note: `Borrowed From ${donor.pack.title}`, auto: true });
          if (!pv || (pv.addIds as string[]).length !== lent.length) throw new Error("borrow: prize pool refused lent cards");
          return { dv, pv };
        },
        { timeout: 20_000 },
      ).catch((e) => {
        // Lending would have pushed the donor pack over its range (pool safety check): skip this donor.
        if (e instanceof PoolGuardRefused) return null;
        throw e;
      });
      if (!out) continue;
      versions.push({ packId: donorId, version: out.dv.version! }, { packId: prizeId, version: out.pv.version! });
      borrowed += (out.pv.addIds as string[]).length;
      console.info(`[cardbit-site] ${prizeId} borrowed ${(out.pv.addIds as string[]).length} card(s) from ${donorId}`);
    }
  }
  return borrowed;
}

/**
 * Pools borrow from pools (Trevor, Dec 17 2026: "any pool can pull from other pools to fill gaps any time necessary...
 * balance out tiers, add a mythic, balance out the english/jp ratio"). After the hourly run, an Auto-Fill pack still
 * short in a tier (POOL_BORROW_TIER_GAP+ cards under its share) or over its Japanese/English cap borrows pooled cards
 * from other packs. A lender only gives a spare: an extra copy of a card it holds twice or more, or a card from one of
 * its own tiers that is over share. Lenders keep DONOR_MIN_PACKS packs, their last top-tier card, their Mythic, their
 * own language caps, and both pools stay inside their EV bands. One logged version per pool per move set ("Lent To X" /
 * "Borrowed From Y"); the pool safety check still applies to each. Mythics are lent by the Mythic refill (lendableMythics).
 */
export const POOL_BORROW_TIER_GAP = 2;
export const POOL_BORROW_MAX_PER_NEED = 5;
export const POOL_BORROW_MAX_PER_RUN = 40;
type BorrowCard = { c: SiteCopy; v: number; from: string };
type BorrowNeed = { tier?: number; lo: number; hi: number; lang?: "English" | "Japanese"; count: number; why: string };
const langOf = (c: Pick<SiteCopy, "language">) => (c.language.toLowerCase() === "japanese" ? "Japanese" : "English");
/** Language share caps of a pack (maxJapanese and typeCaps English/Japanese), as max % per language. */
function langCaps(p: PoolState["pack"]) {
  const out: Partial<Record<"English" | "Japanese", number>> = {};
  const c = caps(p as RulePack);
  if (c.English != null) out.English = c.English;
  if (c.Japanese != null) out.Japanese = c.Japanese;
  if (p.maxJapanese != null) out.Japanese = Math.min(out.Japanese ?? 100, p.maxJapanese);
  return out;
}
/** What a pack is short of: tier gaps and a language over its cap. Pure. */
export function borrowNeeds(st: PoolState): BorrowNeed[] {
  const p = st.pack;
  const out: BorrowNeed[] = [];
  if (!st.cards) return out;
  const mix = tierMix(p.tierMix);
  const floors = routeFloors(p);
  if (floors && st.tiers) {
    for (let t = 0; t < mix.length; t++) {
      if (mix[t].name === MYTHIC) continue; // the Mythic refill handles Mythics
      const target = Math.round((mix[t].pct / 100) * st.cards);
      const short = target - (st.tiers[t] ?? 0);
      if (short < POOL_BORROW_TIER_GAP) continue;
      const hi = Math.min(t + 1 < floors.length ? floors[t + 1] - 1 : Infinity, p.maxValueBits ?? Infinity);
      out.push({ tier: t, lo: Math.max(floors[t], p.minValueBits ?? 0), hi, count: Math.min(short, POOL_BORROW_MAX_PER_NEED), why: `${mix[t].name} tier short ${short}` });
    }
  }
  const avg = st.retail / st.cards;
  for (const [lang, max] of Object.entries(langCaps(p)) as ["English" | "Japanese", number][]) {
    const have = st.mix?.[lang] ?? 0;
    if (max <= 0 || st.cards < CAP_MIN_POOL || (have / st.cards) * 100 <= max + 0.5) continue;
    const other = lang === "Japanese" ? "English" : "Japanese";
    const n = Math.ceil((have * 100) / max - st.cards);
    if (n > 0) out.push({ lo: Math.max(avg * 0.5, p.minValueBits ?? 0), hi: Math.min(avg * 1.5, p.maxValueBits ?? Infinity), lang: other, count: Math.min(n, POOL_BORROW_MAX_PER_NEED * 2), why: `${lang} over ${max}%` });
  }
  return out;
}
const tierTarget = (st: PoolState, t: number) => Math.round((tierMix(st.pack.tierMix)[t]?.pct ?? 0) / 100 * st.cards);
/** May lender `L` give card x (value v)? Spare copy or over-share tier, keeps its floor of packs, top card, Mythic, caps, EV band. */
function lenderCanSpare(L: PoolState, x: BorrowCard, dups: Map<string, number>) {
  const p = L.pack;
  if (L.cards - 1 < DONOR_MIN_PACKS * Math.max(1, p.cardsPerPack)) return false;
  const dup = (dups.get(`${x.from}|${x.c.printingKey}|${x.c.condition}`) ?? 0) >= 2;
  if (p.topTierMin != null && x.v >= p.topTierMin && !dup) return false; // never its only Mythic
  if (L.top <= 1 && tierFor(x.v, tierRules(p.tierRules)) === L.topTier) return false;
  const floors = routeFloors(p);
  if (!dup) {
    if (!floors || !L.tiers) return false;
    const t = floorTier(x.v, floors);
    if ((L.tiers[t] ?? 0) <= tierTarget(L, t) + TIER_SLACK) return false;
  }
  // Never leaves the lender itself short in that tier (Dec 17 2026: spare copies from a tier at its share made the lender
  // borrow the same kind of card back the next run, Gold <-> Grail every 10 minutes).
  if (floors && L.tiers) {
    const t = floorTier(x.v, floors);
    if (tierMix(p.tierMix)[t]?.name !== MYTHIC && (L.tiers[t] ?? 0) - 1 < Math.round(((tierMix(p.tierMix)[t]?.pct ?? 0) / 100) * (L.cards - 1))) return false;
  }
  // Its own language caps: giving away one language raises the other's share.
  const lang = langOf(x.c);
  for (const [l, max] of Object.entries(langCaps(p)) as ["English" | "Japanese", number][]) {
    if (l === lang || L.cards - 1 < CAP_MIN_POOL) continue;
    const before = ((L.mix?.[l] ?? 0) / L.cards) * 100;
    const after = ((L.mix?.[l] ?? 0) / (L.cards - 1)) * 100;
    if (after > max && after > before) return false;
  }
  const band = evBand(p);
  const ev0 = evPct(L.retail, L.cards, p);
  const ev1 = evPct(L.retail - x.v, L.cards - 1, p);
  if (band && ev1 != null && (ev1 < band.lo || ev1 > band.hi) && !(ev0 != null && Math.abs(ev1 - band.aim) < Math.abs(ev0 - band.aim))) return false;
  return true;
}
/** Plans the borrow moves (pure, mutates the states' tallies). Returns lender -> borrower -> cards. */
export function planPoolBorrow(
  states: PoolState[],
  cands: BorrowCard[],
  borrowerCopies: Map<string, Map<string, number>>,
  maxMoves = POOL_BORROW_MAX_PER_RUN,
  // Packs that lent / borrowed lately (POOL_BORROW_ROLE_HOURS): a recent lender doesn't borrow and a recent borrower doesn't lend.
  recent: { lent: Set<string>; borrowed: Set<string> } = { lent: new Set(), borrowed: new Set() },
) {
  const byId = new Map(states.map((st) => [st.pack.id, st]));
  const lenders = new Set(recent.lent);
  const borrowers = new Set(recent.borrowed);
  const dups = new Map<string, number>();
  for (const x of cands) dups.set(`${x.from}|${x.c.printingKey}|${x.c.condition}`, (dups.get(`${x.from}|${x.c.printingKey}|${x.c.condition}`) ?? 0) + 1);
  const used = new Set<string>();
  const moves: { from: string; to: string; c: SiteCopy; v: number; why: string }[] = [];
  for (const B of states) {
    if (lenders.has(B.pack.id)) continue;
    for (const need of borrowNeeds(B)) {
      for (let k = 0; k < need.count && moves.length < maxMoves; k++) {
        let best: { x: BorrowCard; score: number } | null = null;
        for (const x of cands) {
          if (used.has(x.c.id) || x.from === B.pack.id || borrowers.has(x.from) || x.v < need.lo || x.v > need.hi) continue;
          if (need.lang && langOf(x.c) !== need.lang) continue;
          const L = byId.get(x.from);
          if (!L || ruleBreak(B.pack, x.c, x.v)) continue;
          if (B.pack.topTierMin != null && x.v >= B.pack.topTierMin) continue; // Mythics come from the Mythic refill
          if (B.mix && capBreak(B.pack, addType(B.mix, x.c), B.cards + 1, x.c)) continue;
          if ((borrowerCopies.get(B.pack.id)?.get(x.c.printingKey) ?? 0) >= MAX_COPIES_PER_POOL) continue;
          const bBand = evBand(B.pack);
          const b0 = evPct(B.retail, B.cards, B.pack);
          const b1 = evPct(B.retail + x.v, B.cards + 1, B.pack);
          if (bBand && b1 != null && (b1 > bBand.hi || b1 < bBand.lo) && !(b0 != null && Math.abs(b1 - bBand.aim) < Math.abs(b0 - bBand.aim))) continue;
          if (!lenderCanSpare(L, x, dups)) continue;
          // Freshest borrower fit first: closest to the lender's average (its EV barely moves), spare copies before tier extras.
          const dup = (dups.get(`${x.from}|${x.c.printingKey}|${x.c.condition}`) ?? 0) >= 2 ? 0 : 1;
          const score = dup * 1e9 + Math.abs(x.v - L.retail / Math.max(1, L.cards));
          if (!best || score < best.score) best = { x, score };
        }
        if (!best) break;
        const { x } = best;
        const L = byId.get(x.from)!;
        used.add(x.c.id);
        const dk = `${x.from}|${x.c.printingKey}|${x.c.condition}`;
        dups.set(dk, (dups.get(dk) ?? 1) - 1);
        if (tierFor(x.v, tierRules(L.pack.tierRules)) === L.topTier) L.top--;
        L.cards--;
        L.retail -= x.v;
        if (L.mix) L.mix = { ...L.mix, [langOf(x.c)]: (L.mix[langOf(x.c)] ?? 1) - 1, [eraOf(x.c)]: (L.mix[eraOf(x.c)] ?? 1) - 1 };
        countTier(L, x.v, -1);
        B.cards++;
        B.retail += x.v;
        if (B.mix) B.mix = addType(B.mix, x.c);
        countTier(B, x.v);
        if (tierFor(x.v, tierRules(B.pack.tierRules)) === B.topTier) B.top++;
        const bc = borrowerCopies.get(B.pack.id) ?? new Map<string, number>();
        bc.set(x.c.printingKey, (bc.get(x.c.printingKey) ?? 0) + 1);
        borrowerCopies.set(B.pack.id, bc);
        lenders.add(x.from);
        borrowers.add(B.pack.id);
        moves.push({ from: x.from, to: B.pack.id, c: x.c, v: x.v, why: need.why });
      }
    }
  }
  return moves;
}
/** Packs that may borrow or lend: Auto-Fill card packs with a Target EV, not shared-pool, not ended, no staff restock staged. */
async function borrowPools(db: PrismaClient, states: Map<string, PoolState>) {
  const busy = new Set<string>();
  for (const r of await db.siteRestock.findMany({ where: { status: "STAGED" }, select: { id: true, packId: true } }))
    if (await db.siteCopy.count({ where: { restockId: r.id } })) busy.add(r.packId);
  return [...states.values()].filter(
    (st) => !isPrizePool(st.pack) && st.pack.autoDrafts && st.pack.targetEvPct != null && !restockEnded(st.pack) && !isBlend(st.pack.id) && !busy.has(st.pack.id) && st.pack.id !== "booster-box" && st.cards > 0,
  );
}
/**
 * Packs that may lend but not borrow (Trevor, Dec 26 2026: Grail sat off sale and kept taking 1-5 Gold hits an hour).
 * A pack switched off sale doesn't borrow, until RETURN_BORROW_HOURS before a lineup step puts it back on sale, so it
 * can still even out its tiers before it returns. It keeps lending (Wildcard to Pixel and Sapphire, Grail to the lists).
 */
export const RETURN_BORROW_HOURS = 24;
export function offSaleNoBorrow(pools: Pick<PoolState, "pack">[], now = new Date(), env: NodeJS.ProcessEnv = process.env) {
  const back = returningPacks(now, env, LINEUP, RETURN_BORROW_HOURS * 3_600_000);
  return new Set(pools.filter((st) => (st.pack.active === false || leftLineup(st.pack.id, now, env)) && !back.has(st.pack.id)).map((st) => st.pack.id));
}
/** Borrowing runs at most once per this many minutes (the restock clock runs every 10). */
export const POOL_BORROW_EVERY_MIN = 60;
/** A pack that lent in the last N hours doesn't borrow, and one that borrowed doesn't lend. */
export const POOL_BORROW_ROLE_HOURS = 6;
/** A borrowed card stays put this long before any pool may borrow it again. */
export const POOL_BORROW_CARD_LOCK_HOURS = 24;
const BORROW_KEY = "cardbit-site:pool-borrow-at";
async function borrowAcrossPools(db: PrismaClient, now = new Date(), force = false) {
  if ((process.env.SITE_POOL_BORROW ?? "on") === "off") return [];
  const since = new Date(now.getTime() - (POOL_BORROW_EVERY_MIN * 60_000 - 30_000));
  const claimed = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "AppValue" ("key", "value", "updatedAt") VALUES (${BORROW_KEY}, ${now.toISOString()}, ${now})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = EXCLUDED."updatedAt"
    WHERE "AppValue"."updatedAt" <= ${since} OR ${force}
    RETURNING "key"`;
  if (!claimed.length) return [];
  const states = await poolStates(db);
  const pools = await borrowPools(db, states);
  if (pools.length < 2) return [];
  const recentRows = await db.siteRestock.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - POOL_BORROW_CARD_LOCK_HOURS * 3_600_000) }, OR: [{ note: { startsWith: "Lent To" } }, { note: { startsWith: "Borrowed From" } }] },
    select: { packId: true, note: true, addIds: true, createdAt: true },
  });
  const roleSince = now.getTime() - POOL_BORROW_ROLE_HOURS * 3_600_000;
  const recent = { lent: new Set<string>(), borrowed: new Set<string>() };
  const locked = new Set<string>();
  for (const r of recentRows) {
    const borrowedRow = r.note?.startsWith("Borrowed From");
    if (borrowedRow) for (const id of (r.addIds as string[] | null) ?? []) locked.add(id);
    if (r.createdAt.getTime() >= roleSince) (borrowedRow ? recent.borrowed : recent.lent).add(r.packId);
  }
  const copies = await db.siteCopy.findMany({ where: { packId: { in: pools.map((st) => st.pack.id) }, status: "POOLED", restockId: null, ownerId: null, demo: false, kind: "card" } });
  const vals = await retailOf(db, copies);
  const cands = copies.map((c, i) => ({ c, v: vals[i] ?? 0, from: c.packId! })).filter((x) => x.v > 0 && !locked.has(x.c.id));
  const have = new Map<string, Map<string, number>>();
  for (const x of cands) {
    const m = have.get(x.from) ?? new Map<string, number>();
    m.set(x.c.printingKey, (m.get(x.c.printingKey) ?? 0) + 1);
    have.set(x.from, m);
  }
  // Copy counts include locked (recently borrowed) cards, so the 5-copy cap still sees them.
  for (const c of copies.filter((x) => locked.has(x.id))) {
    const m = have.get(c.packId!) ?? new Map<string, number>();
    m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
    have.set(c.packId!, m);
  }
  for (const id of offSaleNoBorrow(pools, now)) recent.lent.add(id); // a recent lender never borrows
  const moves = planPoolBorrow(pools, cands, have, POOL_BORROW_MAX_PER_RUN, recent);
  const groups = new Map<string, typeof moves>();
  for (const m of moves) groups.set(`${m.from}>${m.to}`, [...(groups.get(`${m.from}>${m.to}`) ?? []), m]);
  const out: { from: string; to: string; cards: number; why: string[]; versions?: [number, number]; error?: string }[] = [];
  for (const [k, ms] of groups) {
    const [from, to] = k.split(">");
    const L = states.get(from)!;
    const B = states.get(to)!;
    try {
      const r = await db.$transaction(
        async (tx) => {
          for (const id of [from, to].sort(cmp)) await lockPack(tx, id);
          const lPrev = await ensureBaseline(tx, from, "auto-restock");
          const bPrev = await ensureBaseline(tx, to, "auto-restock");
          const fresh = await tx.siteCopy.findMany({ where: { id: { in: ms.map((m) => m.c.id) }, status: "POOLED", packId: from, ownerId: null, restockId: null } });
          if (!fresh.length) return null;
          const lv = await applyRestock(tx, L.pack, lPrev, fresh, null, { actor: "auto-restock", note: `Lent To ${B.pack.title}`, auto: true }, "DRAFT");
          if (!lv) return null;
          const lent = await tx.siteCopy.findMany({ where: { id: { in: lv.removeIds as string[] }, status: "DRAFT", packId: null } });
          const bv = await applyRestock(tx, B.pack, bPrev, lent, null, { actor: "auto-restock", note: `Borrowed From ${L.pack.title}`, auto: true });
          if (!bv || (bv.addIds as string[]).length !== lent.length) throw new Error("borrow: pool refused lent cards");
          return [lv.version!, bv.version!] as [number, number];
        },
        { timeout: 20_000 },
      );
      if (r) out.push({ from, to, cards: ms.length, why: [...new Set(ms.map((m) => m.why))], versions: r });
    } catch (e) {
      if (!(e instanceof PoolGuardRefused)) console.error(`[auto-restock] pool borrow ${from} -> ${to} failed`, e);
      out.push({ from, to, cards: ms.length, why: [...new Set(ms.map((m) => m.why))], error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (out.length) console.info(`[auto-restock] pool borrow: ${JSON.stringify(out)}`);
  return out;
}
/** Hourly add-only EV fix; adds its picks to `plan` and returns how many cards it added per pack. */
async function addOnlyFix(db: Db, states: Map<string, PoolState>, plan: Map<string, SiteCopy[]>, waiting: SiteCopy[], valueOf: Map<string, number>, build = false) {
  const packs = [...states.values()].filter((st) => !isPrizePool(st.pack) && st.pack.autoDrafts && !restockEnded(st.pack) && evBand(st.pack));
  if (!packs.length) return [];
  const pooled = await db.siteCopy.findMany({
    // Box Hunt boxes / spotlight items count in the EV the hourly fix aims at (evCountedPool, Dec 15 2026); adds only.
    where: { status: "POOLED", packId: { in: packs.map((st) => st.pack.id) }, ...evCountedPool() },
    select: { id: true, packId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, setName: true, kind: true, sealedType: true, videoReadyAt: true },
  });
  const vals = await retailOf(db, pooled);
  const out: { packId: string; added: number; evBefore: number | null; evAfter: number | null; inBand: boolean }[] = [];
  for (const st of packs) {
    const planned = plan.get(st.pack.id) ?? [];
    const pool = [
      ...pooled.flatMap((c, i) => (c.packId === st.pack.id ? [rebalanceCard(c, vals[i])] : [])),
      ...planned.map((c) => rebalanceCard(c, valueOf.get(c.id) ?? 0)),
    ];
    const band = evBand(st.pack)!;
    // Multi-item packs: exact EV of this pool (Dec 16 2026: the stored draw factor hid a stripped box at 103%, so the
    // hourly fix added nothing for 3 hours while the real EV sat at 111-1,282%).
    const ev = st.pack.cardsPerPack > 1 ? exactEvCards(st.pack, pool) : evPct(pool.reduce((a, c) => a + c.v, 0), pool.length, st.pack);
    if (ev == null || (ev >= band.lo && ev <= band.hi)) continue;
    // Build Mode: low EV is fine while building; only pull packs above the band back down.
    if (build && ev < band.lo) continue;
    const taken = new Set([...plan.values()].flat().map((c) => c.id));
    const free = waiting.filter((c) => !taken.has(c.id) && (c.autoRestock || !c.demo));
    const r = verifiedRebalance(st.pack, pool, free.map((c) => rebalanceCard(c, valueOf.get(c.id) ?? 0)), { allowRemove: false });
    out.push({ packId: st.pack.id, added: r.adds.length, evBefore: ev, evAfter: r.after, inBand: r.inBand });
    if (!r.adds.length) continue;
    const byId = new Map(free.map((c) => [c.id, c]));
    plan.set(st.pack.id, [...planned, ...r.adds.map((a) => byId.get(a.id)!)]);
  }
  return out;
}

// ---------- Auto-pick packs for Drafts (Trevor, Nov 27 2026) ----------

/**
 * Pool state per pack as it will be after its open (staged) restock publishes: live pool minus staged removals
 * plus staged additions. Auto-pick routes on top of this so a second press never overfills a pack.
 */
async function poolStatesAfterStaged(db: Db) {
  const states = await poolStates(db);
  const open = await db.siteRestock.findMany({ where: { status: "STAGED" }, select: { id: true, packId: true } });
  if (!open.length) return states;
  const packOf = new Map(open.map((r) => [r.id, r.packId]));
  const staged = await db.siteCopy.findMany({
    where: { restockId: { in: open.map((r) => r.id) } },
    select: { status: true, packId: true, restockId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, setName: true },
  });
  const values = await retailOf(db, staged);
  staged.forEach((c, i) => {
    const st = states.get(packOf.get(c.restockId!)!);
    if (!st) return;
    const v = values[i] ?? 0;
    const isTop = tierFor(values[i], tierRules(st.pack.tierRules)) === st.topTier;
    if (isUnpooled(c.status)) {
      st.cards++;
      st.retail += v;
      st.mix = addType(st.mix!, c);
      countTier(st, v);
      noteChase(st, c, v);
      if (isTop) st.top++;
    } else if (c.status === "POOLED" && c.packId === st.pack.id) {
      st.cards--;
      st.retail -= v;
      countTier(st, v, -1);
      const m = { ...st.mix! };
      for (const t of typesOf(c)) m[t] = Math.max(0, (m[t] ?? 0) - 1);
      st.mix = m;
      noteChase(st, c, v, -1);
      if (isTop) st.top = Math.max(0, st.top - 1);
    }
  });
  return states;
}

/**
 * Staff "Auto-Pick Packs": choose the pack for Draft cards with the same routing the hourly Auto-Fill uses
 * (Pool Rules, mix caps, EV band, top-tier need, one pool per card, batch trimmed to the band), then STAGE
 * them into each pack's open restock. Nothing goes live until staff press Publish. Unlike the hourly run there
 * is no 2-hour wait and, for a pack on sale, the Auto-Fill switch doesn't matter: staff chose these cards. Packs need a
 * Target EV. Packs customers can't buy are left out (Trevor, Dec 23 2026): ended ones, also when their pool still lends
 * to shared-pool packs (Bit, Collector; the automatic restock keeps feeding those), and off-shelf ones (Slab Pack).
 * copyIds: the selected Draft cards, or "all" = every unowned, unstaged, non-demo Draft card.
 */
export async function autoStageDrafts(db: PrismaClient, actor: string, copyIds: unknown) {
  const all = copyIds === "all";
  const ids = all ? null : cleanIds(copyIds);
  if (ids && !ids.length) throw new RestockError("Select cards first.");
  const free = unpooledFree();
  const cands = await db.siteCopy.findMany({
    where: ids ? { ...free, id: { in: ids } } : { ...free, demo: false },
    orderBy: { createdAt: "asc" },
    take: 3000,
  });
  const states = await poolStatesAfterStaged(db);
  const build = await buildModeOn(db);
  const sold = [...states.values()].filter((st) => !isPrizePool(st.pack) && !packEnded(st.pack) && !offShelf(st.pack));
  const packs = sold.filter((st) => st.pack.targetEvPct != null);
  if (!packs.length) throw new RestockError("No pack on sale has a Target EV yet. Set one in Pools → EV & Pool Rules first.");
  const values = await retailOf(db, cands);
  const valueOf = new Map(cands.map((c, i) => [c.id, values[i] ?? 0]));
  const base = new Map(packs.map((st) => [st.pack.id, { cards: st.cards, retail: st.retail }]));
  const plan = new Map<string, SiteCopy[]>();
  const noPrice = cands.filter((c) => !(valueOf.get(c.id)! > 0)).length;
  // Highest value first, so scarce chase cards go where they're needed most (same as the hourly run). Then each
  // pack's batch is trimmed to its EV band. A card a pack's trim dropped gets another try at the other packs
  // (the hourly run just leaves it in Drafts), so one big card in an empty pool doesn't strand the rest.
  const banned = new Map<string, Set<string>>();
  // Cards a Daily Spin or Spark Shop pool still needs stay out of packs (the hourly Auto-Fill puts them there).
  const forPrizes = all ? new Set([...(await planPrizeFill(db, states, cands, valueOf)).values()].flat().map((c) => c.id)) : new Set<string>();
  const have = await pooledSealedCounts(db);
  let todo = interleaveSameValue(
    cands.filter((c) => valueOf.get(c.id)! > 0 && !forPrizes.has(c.id)).sort((a, b) => valueOf.get(b.id)! - valueOf.get(a.id)!),
    (c) => valueOf.get(c.id),
    (c) => c.printingKey,
    { close: VARIETY_CLOSE, have },
  );
  // Build Mode (Dec 3 2026): packs with tier floors are filled tier by tier (planTierFill) so each keeps its tier mix;
  // only packs without a full set of floors go through the card-by-card routing below.
  let routePacks = packs;
  if (tierFillOn(build)) {
    const tierPlan = planTierFill(packs, todo.map((c) => ({ c, v: valueOf.get(c.id)! })));
    for (const [packId, cards] of tierPlan) plan.set(packId, cards);
    const taken = new Set([...tierPlan.values()].flat().map((c) => c.id));
    todo = todo.filter((c) => !taken.has(c.id));
    routePacks = packs.filter((st) => !routeFloors(st.pack));
  }
  // Build Mode: a card no pack could take this pass (often a high card while pools are still empty or cheap)
  // is tried again next pass, once cheaper cards have made room under the EV_CEILING. Stops when a pass adds nothing.
  for (let pass = 0; pass < (build ? 25 : 6) && todo.length; pass++) {
    const snap = new Map(routePacks.map((st) => [st.pack.id, { cards: st.cards, retail: st.retail, mix: st.mix, top: st.top, tiers: st.tiers ? [...st.tiers] : undefined, chases: st.chases ? new Map(st.chases) : undefined }]));
    const round = new Map<string, SiteCopy[]>();
    const unrouted: SiteCopy[] = [];
    for (const c of todo) {
      const v = valueOf.get(c.id)!;
      const st = routeCard(v, c, routePacks.filter((x) => !banned.get(c.id)?.has(x.pack.id)), { build });
      if (!st) {
        if (build) unrouted.push(c);
        continue;
      }
      st.cards++;
      st.retail += v;
      if (st.mix) st.mix = addType(st.mix, c);
      countTier(st, v);
      noteChase(st, c, v);
      if (tierFor(v, tierRules(st.pack.tierRules)) === st.topTier) st.top++;
      round.set(st.pack.id, [...(round.get(st.pack.id) ?? []), c]);
    }
    const retry: SiteCopy[] = [];
    for (const st of routePacks) {
      const s0 = snap.get(st.pack.id)!;
      Object.assign(st, s0, { tiers: s0.tiers ? [...s0.tiers] : undefined, chases: s0.chases ? new Map(s0.chases) : undefined });
      const cards = round.get(st.pack.id);
      if (!cards) continue;
      const kept = trimToBand(st.pack, s0, cards.map((c) => ({ c, v: valueOf.get(c.id)! })), { build });
      const keptIds = new Set(kept.map((x) => x.c.id));
      for (const c of cards) {
        if (keptIds.has(c.id)) continue;
        banned.set(c.id, (banned.get(c.id) ?? new Set()).add(st.pack.id));
        retry.push(c);
      }
      for (const { c, v } of kept) {
        st.cards++;
        st.retail += v;
        if (st.mix) st.mix = addType(st.mix, c);
        countTier(st, v);
        noteChase(st, c, v);
        if (tierFor(v, tierRules(st.pack.tierRules)) === st.topTier) st.top++;
      }
      if (kept.length) plan.set(st.pack.id, [...(plan.get(st.pack.id) ?? []), ...kept.map((x) => x.c)]);
    }
    const placed = [...round.values()].reduce((a, cards) => a + cards.length, 0) - retry.length;
    if (build && placed <= 0 && !retry.length) break;
    todo = interleaveSameValue([...retry, ...(build && placed > 0 ? unrouted : [])].sort((a, b) => valueOf.get(b.id)! - valueOf.get(a.id)!), (c) => valueOf.get(c.id), (c) => c.printingKey, { close: VARIETY_CLOSE, have });
  }
  // Why each card left in Drafts was turned down, per pack, against the pools as they'll be after this plan.
  const planned = new Set([...plan.values()].flat().map((c) => c.id));
  const leftCards = cands.filter((c) => !planned.has(c.id) && valueOf.get(c.id)! > 0);
  const whyLeft = sold.map((st) => {
    const reasons: Record<string, number> = {};
    for (const c of leftCards) {
      const why = routeRefusal(valueOf.get(c.id)!, c, st, { build }) ?? "Fits, but went to no pack (lost to another pack or trimmed)";
      reasons[why] = (reasons[why] ?? 0) + 1;
    }
    return { packId: st.pack.id, title: st.pack.title, reasons };
  });
  // Dec 16 2026 (Auto-Pick put a second Mythic into the Booster Mystery Box and Collector): the same copy caps and
  // one-Mythic rule the automatic restock uses, then each pack's batch trimmed to its band top (tier fill only checked
  // the loop ceiling, 105.6% for the box). Build Mode keeps its ceiling-only rule.
  await capPlanCopies(db, plan);
  if (!build)
    for (const [packId, cards] of [...plan]) {
      const st = states.get(packId)!;
      const b0 = base.get(packId)!;
      const kept = trimToBand(st.pack, b0, cards.map((c) => ({ c, v: valueOf.get(c.id)! })));
      if (kept.length) plan.set(packId, kept.map((x) => x.c));
      else plan.delete(packId);
    }
  const results: { packId: string; title: string; staged: number; evAfterPct: number | null }[] = [];
  const blocked: { id: string; reason: string }[] = [];
  let staged = 0;
  for (const [packId, cards] of plan) {
    const st = states.get(packId)!;
    const b0 = base.get(packId)!;
    const kept = cards.map((c) => ({ c, v: valueOf.get(c.id)! }));
    // stageRestock re-checks Pool Rules and caps under the pack lock and skips anything taken meanwhile.
    // In chunks of 200 so one pack's batch stays a short transaction (each re-checks rules under the pack lock).
    const r = { staged: 0, blocked: [] as { id: string; reason: string }[] };
    for (let i = 0; i < kept.length; i += 200) {
      const part = await stageRestock(db, actor, packId, kept.slice(i, i + 200).map((x) => x.c.id), "add");
      r.staged += part.staged;
      r.blocked.push(...part.blocked);
    }
    blocked.push(...r.blocked);
    if (!r.staged) continue;
    staged += r.staged;
    const blockedIds = new Set(r.blocked.map((x) => x.id));
    const added = kept.filter((x) => !blockedIds.has(x.c.id));
    results.push({
      packId,
      title: st.pack.title,
      staged: r.staged,
      evAfterPct: evPct(b0.retail + added.reduce((a, x) => a + x.v, 0), b0.cards + added.length, st.pack),
    });
  }
  return { considered: cands.length, staged, left: cands.length - staged, noPrice, packs: results, blocked: blocked.slice(0, 20), buildMode: build, whyLeft };
}

// ---------- Reshuffle (Trevor, Nov 27 2026) ----------

/**
 * Staff "Reshuffle": bring one pack's EV into its band (and buyback-loop margin) by adding Draft cards and, only
 * when adding can't do it, taking pooled cards out (they go back to Draft). Tiers re-rank on the new pool. With
 * apply=false it only previews. With apply=true it does it in ONE transaction under the pack lock that openings
 * take, together with anything already staged for this pack, and publishes it as a new pool version (new list
 * and hash). Pulled, vaulted and shipped cards are never touched, and past openings keep the version they drew.
 */
/**
 * A list pack whose own pool only stocks its list: the list is on for customers and no shared-pool pack borrows the
 * pool (Chase, Dec 26 2026). Customers draw the list, which the list job keeps in its own EV range, never the pool.
 */
export const listOnlyPool = (packId: string, env: NodeJS.ProcessEnv = process.env) =>
  // The Madness Box's own pool only ever holds its slabs, on sale or not (Dec 27 2026).
  (!!LIST_RULES[packId]?.mix || listMode(packId, env) === "on") && ![...blendConfig(env).values()].some((s) => s.includes(packId));

/** SITE_LIST_RETURN=off stops sold-back cards going back to list-only pools (Dec 26 2026). */
export const listReturnOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_LIST_RETURN !== "off";

/**
 * Sold-back cards back into a list-only pool (Trevor, Dec 26 2026: "Yes, now + lasting fix"). Chase has no Target EV, so
 * routeCard never picked it and its sold-back cards sat in Drafts while its list shrank (246 of 250). After the normal
 * routing and the shared-pool fill, sold-back single cards nothing took go to an on-sale list-only pool when their value
 * fits the list's range (Mythics stay a staff choice). The list job then picks from them by its own EV and tier rules.
 */
export function planListReturn(
  states: Map<string, PoolState>,
  plan: Map<string, SiteCopy[]>,
  waiting: SiteCopy[],
  valueOf: Map<string, number>,
  skip: Set<string> = new Set(),
  env: NodeJS.ProcessEnv = process.env,
) {
  const packs = [...states.values()]
    .map((st) => st.pack)
    .filter((p) => p.targetEvPct == null && p.active && !restockEnded(p) && !isPrizePool(p) && LIST_RULES[p.id] && !LIST_RULES[p.id].mix && listOnlyPool(p.id, env));
  if (!packs.length) return plan;
  const planned = new Set([...plan.values()].flat().map((c) => c.id));
  for (const c of waiting) {
    // Cards for sale in the singles shop go back too, sold back or not (Trevor, Dec 28 2026: "Active singles should be the
    // worse case scenario if it absolutely cannot fit into anything"). Other listed Drafts stay for the packs that route them.
    if ((!c.autoRestock && (c.status !== "FOR_SALE" || c.demo)) || planned.has(c.id) || skip.has(c.id) || copyKind(c) !== "card") continue;
    const v = valueOf.get(c.id) ?? 0;
    const p = packs.find((p) => {
      const r = listRule(p.id, p.priceBits);
      const mythicMin = r.tiers.find((t) => t.name === MYTHIC)?.min ?? Infinity;
      return v >= r.minBits && v <= r.maxBits && v < mythicMin && kindOk(p, c);
    });
    if (!p) continue;
    plan.set(p.id, [...(plan.get(p.id) ?? []), c]);
    planned.add(c.id);
  }
  return plan;
}

/** SITE_BLEND_AUTOFILL=off stops the automatic restock from filling shared-pool packs (Dec 26 2026). */
export const blendAutoFillOn = (env: NodeJS.ProcessEnv = process.env) => env.SITE_BLEND_AUTOFILL !== "off";

/**
 * Shared-pool packs in the automatic restock (Trevor, Dec 26 2026: "492 sold back cards waiting for auto restock but wont
 * go into anything"; "We need as many cards in packs as possible"). Pixel, Sapphire and Crown have no Target EV, so
 * routeCard never picked them, and once Booster (before it Bit and Wildcard) went off sale, cheap English cards had no
 * pack left that would take them automatically. After the normal routing, single cards nothing else took go to the
 * on-sale shared-pool packs, judged on the whole union they draw from against the blend band (95-98.89 by default),
 * with the pack's own Pool Rules, its shared-pool language rules, tier shares and the one-Mythic rule (Mythics stay
 * with the Mythic refill). Only the pack's own pool grows; source pools are never touched. Slabs and sealed stay out.
 */
export async function planBlendFill(
  db: PrismaClient,
  states: Map<string, PoolState>,
  base: Map<string, { cards: number; retail: number }>,
  plan: Map<string, SiteCopy[]>,
  waiting: SiteCopy[],
  valueOf: Map<string, number>,
  skip: Set<string> = new Set(),
) {
  const blends: PoolState[] = [];
  // Copies of each printing in the pack's own pool: one at the limit must not use up the room of cards that can go in.
  const copies = new Map<string, number>();
  for (const st of states.values()) {
    const p = st.pack;
    if (!isBlend(p.id) || !p.active || restockEnded(p) || isPrizePool(p)) continue;
    const own = await db.siteCopy.findMany({ where: { packId: p.id, status: "POOLED" }, select: { id: true, printingKey: true, condition: true, retailBits: true } });
    for (const c of [...own, ...(plan.get(p.id) ?? [])]) copies.set(`${p.id}|${c.printingKey}`, (copies.get(`${p.id}|${c.printingKey}`) ?? 0) + 1);
    const u = await blendUnion(db, p);
    const pool = [...own.filter((c) => u.ownIn.has(c.id)), ...u.lent];
    const vals = await retailOf(db, pool);
    const planPack = blendPlanPack(p);
    const u0: PoolState = { pack: planPack, cards: 0, retail: 0, top: 0, topTier: st.topTier, opensPerHour: st.opensPerHour };
    vals.forEach((v) => {
      u0.cards++;
      u0.retail += v ?? 0;
      countTier(u0, v ?? 0);
      if (tierFor(v ?? 0, tierRules(p.tierRules)) === u0.topTier) u0.top++;
    });
    // Anything this run already planned for the pack (e.g. nothing today; kept for safety) counts too.
    for (const c of plan.get(p.id) ?? []) {
      const v = valueOf.get(c.id) ?? 0;
      u0.cards++;
      u0.retail += v;
      countTier(u0, v);
    }
    blends.push(u0);
  }
  if (!blends.length) return plan;
  const planned = new Set([...plan.values()].flat().map((c) => c.id));
  const left = waiting
    .filter((c) => !planned.has(c.id) && !skip.has(c.id) && copyKind(c) === "card" && (valueOf.get(c.id) ?? 0) > 0)
    .sort((a, b) => valueOf.get(b.id)! - valueOf.get(a.id)!);
  for (const c of left) {
    const v = valueOf.get(c.id)!;
    // Keep a cushion over the band's bottom (halfway between it and the aim), so the next chase pulled or a run of
    // sell-backs doesn't drop the pack under its band; a card that moves EV toward the aim is always fine.
    const room = blends.filter((b) => {
      if (!blendMythicFits(b.pack.id, c)) return false;
      if ((copies.get(`${b.pack.id}|${c.printingKey}`) ?? 0) >= copyCap(b.pack, v)) return false;
      const { lo, aim } = evBand(b.pack)!;
      const before = evPct(b.retail, b.cards, b.pack);
      const after = evPct(b.retail + v, b.cards + 1, b.pack);
      return after != null && (after >= (lo + aim) / 2 || (before != null && Math.abs(after - aim) < Math.abs(before - aim)));
    });
    const st = routeCard(v, c, room, { lowTiersOpen: true });
    if (!st) continue;
    copies.set(`${st.pack.id}|${c.printingKey}`, (copies.get(`${st.pack.id}|${c.printingKey}`) ?? 0) + 1);
    st.cards++;
    st.retail += v;
    countTier(st, v);
    if (tierFor(v, tierRules(st.pack.tierRules)) === st.topTier) st.top++;
    plan.set(st.pack.id, [...(plan.get(st.pack.id) ?? []), c]);
  }
  return plan;
}

/**
 * The pack a shared-pool pack's Reshuffle plans with: its band is the blend band (95–98.89 by default) with the aim in
 * the middle, so planRebalance's band checks work although the pack itself has no Target EV.
 */
function blendPlanPack<P extends { targetEvPct: number | null; evBandPct: number }>(pack: P): P {
  const b = blendBand();
  const aim = Math.round(((b.min + b.max) / 2) * 100) / 100;
  return { ...pack, targetEvPct: aim, evBandPct: Math.round((aim - b.min) * 100) / 100 };
}

/**
 * A shared-pool pack's Reshuffle plan (Dec 20 2026). When its EV runs high the plan takes the pack's own cards out,
 * closest to the aim first, which was usually a Legendary. While the union's Legendary tier is at or under its share
 * (Tier Mix pct x union cards) the pack's own Legendaries are kept; only if the plan can't get back under the band
 * without them may one come out.
 */
export function blendReshufflePlan(
  pack: { tierRules?: unknown; tierMix?: unknown },
  planPack: Parameters<typeof planRebalance>[0],
  pool: { id: string; status: string; restockId: string | null }[],
  poolVals: (number | null)[],
  cards: RebalanceCard[],
  draftCards: RebalanceCard[],
  keep: Set<string>,
) {
  const rules = tierRules(pack.tierRules);
  const pct = tierMix(pack.tierMix).find((m) => m.name === LEGENDARY)?.pct ?? 0;
  const legends = cards.filter((c) => tierFor(c.v, rules) === LEGENDARY).length;
  const want = Math.round((cards.length * pct) / 100);
  const plain = () => planRebalance(planPack, cards, draftCards, { allowRemove: true, keep });
  if (!pct || legends > want) return plain();
  const guarded = new Set(keep);
  pool.forEach((c, i) => c.status === "POOLED" && tierFor(poolVals[i] ?? 0, rules) === LEGENDARY && guarded.add(c.id));
  const plan = planRebalance(planPack, cards, draftCards, { allowRemove: true, keep: guarded });
  const band = evBand(planPack);
  return band && plan.after != null && plan.after > band.hi ? plain() : plan;
}

/** Live pooled cards of every source a shared-pool pack is borrowing from right now (same lending rule as the store). */
async function blendLent(tx: Db, pack: { id: string; priceBits: number; cardsPerPack: number }) {
  return (await blendUnion(tx, pack)).lent;
}
/**
 * A shared-pool pack's live union split into what it borrows and which of its OWN copies the draw really counts
 * (Dec 20 2026). A Japanese cap (Crown |jp40) or value floor also leaves some of the pack's own copies out of the draw;
 * the Reshuffle, chase borrow and keeper counted them anyway, so Crown read 96.4% to them while it sold at 94.1%
 * (five own Japanese chases, ~55,000 Cardbits, sat out) and nothing fixed it.
 */
export async function blendUnion(tx: Db, pack: { id: string; priceBits: number; cardsPerPack: number }) {
  const ids = blendSources(pack.id);
  if (!ids.length) return { lent: [] as SiteCopy[], ownIn: new Set<string>() };
  // Its own pool too: an English-only or Japanese-capped pack's rules apply to the whole union (Dec 15 2026).
  const [rows, sources] = await Promise.all([
    tx.siteCopy.findMany({ where: { packId: { in: [pack.id, ...ids] }, status: "POOLED" } }),
    tx.sitePack.findMany({ where: { id: { in: ids } } }),
  ]);
  const left = (pool: readonly { printingKey: string }[], p: { cardsPerPack: number }) => {
    const m = new Map<string, number>();
    for (const c of pool) m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
    return maxDistinctPacks([...m.values()], p.cardsPerPack);
  };
  const vals = await retailOf(tx, rows);
  const valOf = new Map(rows.map((r, i) => [r.id, vals[i] ?? 0]));
  const st = blendState(pack, sources, rows, (c) => valOf.get(c.id) ?? 0, left);
  return { lent: st.pool.filter((c) => c.packId !== pack.id), ownIn: new Set(st.pool.filter((c) => c.packId === pack.id).map((c) => c.id)) };
}

export async function reshufflePack(db: PrismaClient, actor: string, packId: string, apply: boolean, opts: { forceAdd?: string } = {}) {
  await refreshDrawFactors(db);
  await refreshEvBoost(db);
  const pack = await packOrThrow(db, packId);
  if (isPrizePool(pack)) throw new RestockError("Prize pools have no EV. Use Fill Rules instead.");
  // Shared-pool pack (Trevor, Dec 15 2026: "have the EV swing trigger a reshuffle"): the plan runs on the whole union
  // (its chases + every source still lending) against the blend band, but only moves the pack's OWN chase cards: Drafts
  // and Card Shop cards from its minimum value up to (not including) Mythic come in when EV is low, and its own
  // non-Mythic chases go back out when EV is high. Source cards are never touched (their own Reshuffle keeps them in band).
  const blend = isBlend(packId);
  if (pack.targetEvPct == null && !blend) throw new RestockError("Set a Target EV for this pack first.");
  const planPack = blend ? blendPlanPack(pack) : pack;
  // Automatic runs work around a staff restock that is staged but not published yet (Trevor, Dec 21 2026: an Auto-Pick left
  // staged for 37 minutes switched off every EV fix; Sapphire fell to 79% and Booster rose to 107%). The staged cards are
  // neither moved nor published: staged adds don't count yet, staged removals are still in the pool and stay there.
  const auto = actor === "auto-rebalance" || actor === "auto-restock";
  const run = async (tx: Db) => {
    const restock = await tx.siteRestock.findFirst({ where: { packId, status: "STAGED" } });
    const u = blend ? await blendUnion(tx, pack) : null;
    const lent = u ? u.lent : [];
    // The pool as it will be after anything already staged: live pool minus staged removals plus staged adds.
    const pool0 = await tx.siteCopy.findMany({
      where: {
        OR: [
          { packId, status: "POOLED", restockId: null },
          // Box Hunt boxes / spotlight items count in the EV but are kept (never removed), Dec 15 2026.
          { packId, status: "POOLED", restockId: { startsWith: SPOTLIGHT_LOCK } },
          ...(restock ? [auto ? { packId, status: "POOLED" as const, restockId: restock.id } : { restockId: restock.id, status: { in: UNPOOLED_STATUSES } }] : []),
          // Mythic refill with room (Dec 17 2026): this copy joins the pool and the plan makes room for it.
          ...(opts.forceAdd ? [{ id: opts.forceAdd, ...unpooledFree() }] : []),
        ],
      },
    });
    // A shared-pool pack plans only on its own copies the draw counts (Dec 20 2026): live copies its Japanese cap or value
    // floor leaves out are neither counted nor moved. Staged and incoming copies stay in the plan.
    const pool = u ? pool0.filter((c) => !(c.status === "POOLED" && c.packId === packId && (c.restockId == null || c.restockId === restock?.id)) || u.ownIn.has(c.id)) : pool0;
    if (opts.forceAdd && !pool.some((c) => c.id === opts.forceAdd)) throw new RestockError("That copy is no longer free.");
    const drafts = (await tx.siteCopy.findMany({ where: { ...unpooledFree(), demo: false }, orderBy: { createdAt: "asc" }, take: 3000 })).filter((c) => c.id !== opts.forceAdd);
    const [poolVals, draftVals, lentVals] = await Promise.all([retailOf(tx, pool), retailOf(tx, drafts), retailOf(tx, lent)]);
    // Cards already staged to add can't be "removed" by the plan; only live pooled cards can.
    const keep = new Set(pool.filter((c) => c.status !== "POOLED" || c.restockId != null).map((c) => c.id));
    // Permanent slabs stay in through any Reshuffle; singles move around them (Dec 21 2026).
    if (hasPermanentSlabs(pack)) for (const c of pool) if (copyKind(c) === "slab") keep.add(c.id);
    if (blend) {
      for (const c of lent) keep.add(c.id);
      // One Mythic at a time (Trevor, Dec 15 2026): the plan never takes the pack's Mythic out.
      pool.forEach((c, i) => mythicOnlyByRefill(pack, poolVals[i] ?? 0) && keep.add(c.id));
    }
    const cards = [...pool.map((c, i) => rebalanceCard(c, poolVals[i])), ...lent.map((c, i) => rebalanceCard(c, lentVals[i]))];
    const draftCards = drafts.map((c, i) => rebalanceCard(c, draftVals[i]));
    // Multi-item packs: exact-EV checked plan, removals spread over high-quantity printings, automatic run capped (Dec 16 2026).
    let plan = blend
      ? blendReshufflePlan(pack, planPack, pool, poolVals, cards, draftCards, keep)
      : verifiedRebalance(planPack, cards, draftCards, { allowRemove: true, keep, auto });
    // Mythic refill with room (Trevor, Dec 17 2026): a box draws by product, so moving extra copies barely changes its
    // exact EV (104.41% after the plan above). Take the priciest Legendary items (never a Mythic, never kept ones) back
    // out, one at a time, until the exact EV fits what the safety check allows; at most MYTHIC_SWAP_MAX of them.
    const realBand = evBand(pack);
    if (opts.forceAdd && !blend && realBand && plan.after != null && plan.after > realBand.hi + guardSlack()) {
      const limit = realBand.hi + guardSlack();
      const rem = new Set(plan.removes.map((c) => c.id));
      let cur = [...cards.filter((c) => !rem.has(c.id)), ...plan.adds];
      // Trevor (Dec 17 2026): "take out multiple copies and dont get rid of an entire set" = only extra copies of a
      // product come out; every product keeps at least one copy in the box.
      const left = new Map<string, number>();
      for (const c of cur) left.set(c.key, (left.get(c.key) ?? 0) + 1);
      const top = cards
        .filter((c) => !keep.has(c.id) && !rem.has(c.id) && (pack.topTierMin == null || c.v < pack.topTierMin))
        .sort((a, b) => b.v - a.v);
      const out: typeof top = [];
      let after: number | null = plan.after;
      for (const c of top) {
        if ((after != null && after <= limit) || out.length >= MYTHIC_SWAP_MAX) break;
        if ((left.get(c.key) ?? 0) <= 1) continue;
        left.set(c.key, left.get(c.key)! - 1);
        cur = cur.filter((x) => x.id !== c.id);
        out.push(c);
        after = exactEvCards(planPack, cur);
      }
      if (after != null && after <= limit) plan = { ...plan, removes: [...plan.removes, ...out], after, inBand: after >= realBand.lo && after <= realBand.hi };
    }
    return { restock, pool, drafts, plan };
  };
  const view = (p: Awaited<ReturnType<typeof run>>["plan"], extra: Record<string, unknown> = {}) => ({
    packId,
    title: pack.title,
    band: p.band,
    evBefore: p.before,
    evAfter: p.after,
    marginBefore: loopMarginPct(p.before),
    marginAfter: loopMarginPct(p.after),
    inBand: p.inBand,
    adds: p.adds.map((c) => ({ id: c.id, retailBits: c.v })),
    removes: p.removes.map((c, i) => ({ id: c.id, retailBits: c.v, breaksRules: i < p.ruleRemoves })),
    ruleRemoves: p.ruleRemoves,
    ...extra,
  });
  if (!apply) {
    const { plan, drafts, pool } = await run(db);
    const titles = new Map([...drafts, ...pool].map((c) => [c.id, { title: c.title, condition: c.condition, slot: c.slot, pocket: c.pocket }]));
    const v = view(plan);
    return { ...v, adds: v.adds.map((a) => ({ ...a, ...titles.get(a.id) })), removes: v.removes.map((a) => ({ ...a, ...titles.get(a.id) })), applied: false };
  }
  return db.$transaction(
    async (tx) => {
      await lockPack(tx, packId);
      const prev = await ensureBaseline(tx, packId, actor);
      const { plan } = await run(tx);
      if (opts.forceAdd) {
        // Only when the plan lands inside the range the safety check allows (no refusal, no alert email). A shared-pool
        // pack has no Target EV of its own: its union plans against the blend band.
        const band = evBand(planPack);
        if (!band || plan.after == null || plan.after > band.hi + guardSlack()) throw new RestockError(`No room for the Mythic yet (${plan.after}% EV after).`);
      } else if (!plan.adds.length && !plan.removes.length) throw new RestockError(plan.inBand ? "This pack is already on target." : "No Draft card or pooled card would move this pack's EV closer to target.");
      const meta = { actor, note: opts.forceAdd ? "Mythic Refill" : "Reshuffle", auto: !!opts.forceAdd };
      let out: Awaited<ReturnType<typeof applyRestock>>;
      if (auto) {
        // Straight into its own version, so a staff restock staged for this pack isn't published with it.
        const addIds = [...plan.adds.map((c) => c.id), ...(opts.forceAdd ? [opts.forceAdd] : [])];
        const moves = await tx.siteCopy.findMany({
          where: {
            OR: [
              { id: { in: addIds }, ...unpooledFree() },
              { id: { in: plan.removes.map((c) => c.id) }, status: "POOLED", packId, ownerId: null, restockId: null },
            ],
          },
        });
        out = await applyRestock(tx, pack, prev, moves, null, meta);
      } else {
        const restock = await stagedRestock(tx, packId);
        if (opts.forceAdd) await tx.siteCopy.updateMany({ where: { id: opts.forceAdd, ...unpooledFree() }, data: { restockId: restock.id, autoRestock: false } });
        // Conditional updates: a card another pack or staff member took meanwhile is just skipped.
        for (const c of plan.adds) await tx.siteCopy.updateMany({ where: { id: c.id, ...unpooledFree() }, data: { restockId: restock.id, autoRestock: false } });
        for (const c of plan.removes) await tx.siteCopy.updateMany({ where: { id: c.id, status: "POOLED", packId, ownerId: null, restockId: null }, data: { restockId: restock.id } });
        const staged = await tx.siteCopy.findMany({ where: { restockId: restock.id } });
        out = await applyRestock(tx, pack, prev, staged, restock.id, meta);
      }
      if (!out) throw new RestockError("None of the cards could be applied. Refresh and try again.");
      // A shared-pool pack's saved version EV covers only its own chase cards (read 900-1,900% in the logs, Dec 16 2026);
      // its real EV is the union's, which the plan computed.
      const evAfter = blend ? plan.after : out.evPct;
      return view(plan, { applied: true, version: out.version, poolHash: out.poolHash, poolSize: out.poolSize, evAfter, marginAfter: loopMarginPct(evAfter) });
    },
    { timeout: 30_000 },
  );
}

/**
 * Send Whole Pool Back To Drafts (Trevor, Nov 28 2026): every card still in this pack's pool goes back to Draft as
 * one published pool version (note "Pool Reset"); cards staged to join this pack are unstaged so it ends empty.
 * Pulled, vaulted and shipping cards aren't in the pool and never change; storage slots and pockets stay as they are.
 */
export async function emptyPool(db: PrismaClient, actor: string, packId: string) {
  const pack = await packOrThrow(db, packId);
  return db.$transaction(
    async (tx) => {
      await lockPack(tx, packId);
      const prev = await ensureBaseline(tx, packId, actor);
      const open = await tx.siteRestock.findFirst({ where: { packId, status: "STAGED" } });
      const unstaged = open ? (await tx.siteCopy.updateMany({ where: { restockId: open.id, status: { in: UNPOOLED_STATUSES } }, data: { restockId: null } })).count : 0;
      const restock = await stagedRestock(tx, packId);
      await tx.siteCopy.updateMany({ where: { packId, status: "POOLED", ownerId: null, ...notEscapeLocked() }, data: { restockId: restock.id } });
      const staged = await tx.siteCopy.findMany({ where: { restockId: restock.id } });
      if (!staged.some((c) => c.status === "POOLED")) throw new RestockError("This pool is already empty.");
      const out = await applyRestock(tx, pack, prev, staged, restock.id, { actor, note: "Pool Reset", auto: false });
      if (!out) throw new RestockError("No cards could be moved. Refresh and try again.");
      return { packId, title: pack.title, version: out.version, removed: (out.removeIds as string[]).length, unstaged, poolSize: out.poolSize };
    },
    { timeout: 60_000 },
  );
}

/** Publish every pack's staged restock now (one new pool version per pack). Prize pools included. */
export async function publishAllStaged(db: PrismaClient, actor: string, note?: unknown) {
  const open = await db.siteRestock.findMany({ where: { status: "STAGED" }, select: { packId: true, id: true } });
  const out: { packId: string; version: number; added: number; removed: number }[] = [];
  const skipped: { packId: string; reason: string }[] = [];
  for (const r of open) {
    if (!(await db.siteCopy.count({ where: { restockId: r.id } }))) continue;
    try {
      const v = await publishRestock(db, actor, r.packId, note);
      out.push({ packId: r.packId, version: v.version!, added: (v.addIds as string[]).length, removed: (v.removeIds as string[]).length });
    } catch (e) {
      if (!(e instanceof RestockError)) throw e;
      skipped.push({ packId: r.packId, reason: e.message });
    }
  }
  return { published: out, skipped };
}

/** Once a day (after price refreshes) re-rank each pool's tiers so cutoffs follow current prices. */
async function dailyTiers(db: PrismaClient, now: Date) {
  const day = new Date(now.getTime() - 24 * 60 * 60_000);
  const packs = await db.sitePack.findMany({ where: { OR: [{ tiersAt: null }, { tiersAt: { lte: day } }] }, select: { id: true } });
  let n = 0;
  for (const { id } of packs) {
    const has = await db.siteCopy.count({ where: { packId: id, status: "POOLED" } });
    if (!has) continue;
    await db.$transaction(
      async (tx) => {
        await lockPack(tx, id);
        await recomputeTiers(tx, id);
      },
      { timeout: 20_000 },
    );
    n++;
  }
  return n;
}

let timer: ReturnType<typeof setInterval> | undefined;
/** In-process clock (checks every minute; runAutoRestock itself enforces once per autoRestockMinutes()). */
export function startAutoRestockClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_AUTO_RESTOCK === "off") return;
  let keeping = false;
  const keep = async () => {
    if (keeping || !blendKeeperOn()) return;
    // Never alongside an automatic restock run (it ends with its own blend borrow): skip while one started in the last 3 minutes.
    const auto = await db.appValue.findUnique({ where: { key: AUTO_KEY }, select: { updatedAt: true } });
    if (auto && Date.now() - auto.updatedAt.getTime() < 3 * 60_000) return;
    const { claimRun } = await import("./lease.server");
    if (!(await claimRun(db, "blend-keeper", blendKeeperMinutes() * 60_000))) return;
    keeping = true;
    try {
      await keepBlendsInBand(db);
    } finally {
      keeping = false;
    }
  };
  const tick = () => {
    void keep().catch((e) => console.error("[blend-keeper] will retry", e));
    // Scheduled Fresh Shuffle (Dec 7 2026), off unless staff switch it on, runs after this tick's restock so it never
    // sees that restock's staged cards (which would make it skip every pack). Lazy import: rotation imports this module.
    void runAutoRestock(db)
      .catch(() => console.error("Cardbit auto restock will retry."))
      .then(() => import("./rotation.server"))
      .then((m) => m.maybeRotate(db))
      .catch(() => console.error("Cardbit Fresh Shuffle will retry."));
  };
  timer = setInterval(tick, 60_000);
  timer.unref();
}

/** Public restock history per pack (newest first), for pack pages. No staff names. */
export async function restockHistory(db: Db, packIds: string[], take = 20) {
  if (!packIds.length) return new Map<string, ReturnType<typeof publicVersion>[]>();
  // Only the newest `take` versions of each pack leave the database, with the card lists counted there. Reading every
  // version (thousands per pack since automatic restocks) added about a second to each shop rebuild, and every buy,
  // open and Sell Back waits for one (Dec 21 2026).
  const rows = await db.$queryRaw<PublicRow[]>`
    SELECT r.* FROM unnest(${[...new Set(packIds)]}::text[]) AS p(id)
    CROSS JOIN LATERAL (
      SELECT "packId", "version", "liveAt", jsonb_array_length("addIds") AS "added", jsonb_array_length("removeIds") AS "removed",
             "poolHash", "poolSize", "tiers", "note", "auto"
      FROM "SiteRestock" WHERE "packId" = p.id AND "status" = 'LIVE' ORDER BY "version" DESC LIMIT ${take}
    ) r
    ORDER BY r."packId", r."version" DESC`;
  const out = new Map<string, ReturnType<typeof publicVersion>[]>();
  for (const r of rows) {
    const list = out.get(r.packId) ?? [];
    list.push(publicVersion(r));
    out.set(r.packId, list);
  }
  return out;
}

type PublicRow = { packId: string; version: number | null; liveAt: Date | null; added: number; removed: number; poolHash: string | null; poolSize: number | null; tiers: unknown; note: string | null; auto?: boolean | null };

function publicVersion(r: Omit<PublicRow, "packId">) {
  return {
    version: r.version!,
    at: r.liveAt?.toISOString() ?? null,
    added: r.added,
    removed: r.removed,
    poolSize: r.poolSize ?? 0,
    poolHash: r.poolHash!,
    addedTiers: (r.tiers as Record<string, number> | null) ?? {},
    starting: r.version === 1,
    note: r.note,
    // Hourly buyback restocks and per-pack Auto-Fill From Drafts (not a staff Publish Restock).
    auto: !!r.auto,
  };
}

/** One published version with its full card list, for the public verifier. */
export async function poolVersion(db: Db, packId: string, version: number) {
  const r = await db.siteRestock.findFirst({ where: { packId, version, status: "LIVE" } });
  if (!r) return null;
  const ids = r.poolIds as string[];
  const copies = ids.length ? await db.siteCopy.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, condition: true } }) : [];
  const byId = new Map(copies.map((c) => [c.id, c]));
  return {
    ...publicVersion({ ...r, added: (r.addIds as string[]).length, removed: (r.removeIds as string[]).length }),
    packId,
    addIds: r.addIds as string[],
    removeIds: r.removeIds as string[],
    poolIds: ids,
    cards: ids.map((id) => ({ id, title: byId.get(id)?.title ?? "Card", condition: byId.get(id)?.condition ?? null })),
    hashRule: "sha256 of poolIds (ascending) joined with newline",
  };
}

/** Staff view of a shared-pool pack: sources lending/resting, union size and live union EV (internal). */
async function blendStaffView(
  db: Db,
  p: { id: string; priceBits: number; cardsPerPack: number },
  packs: readonly { id: string; cardsPerPack: number; maxJapanese?: number | null; active?: boolean; limitedEnds?: boolean; limitedUntil?: Date | null }[],
  pooled: readonly { id: string; packId: string | null; printingKey: string; condition: string; retailBits: number | null; language?: string | null }[],
) {
  const ids = new Set([p.id, ...blendSources(p.id)]);
  const rows = pooled.filter((c) => c.packId != null && ids.has(c.packId));
  const vals = await retailOf(db, rows);
  const valueOf = new Map(rows.map((c, i) => [c.id, vals[i] ?? 0]));
  const left = (pool: readonly { printingKey: string }[], pack: { cardsPerPack: number }) => {
    const m = new Map<string, number>();
    for (const c of pool) m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
    return maxDistinctPacks([...m.values()], pack.cardsPerPack);
  };
  const st = blendState(p, packs, rows, (c) => valueOf.get(c.id) ?? 0, left);
  return { sources: [...ids].filter((id) => id !== p.id), lending: st.lending, resting: st.resting, poolIds: new Set(st.pool.map((c) => c.id)), leftOut: st.leftOut, cards: st.pool.length, evPct: st.evPct == null ? null : Math.round(st.evPct * 100) / 100, outOfBand: st.outOfBand, paused: st.paused };
}

/** The same view for a list pack: the pools its listed cards sit in, how many there are and their EV (internal). */
async function listStaffView(db: Db, p: { id: string; priceBits: number; cardsPerPack: number; maxJapanese?: number | null; minBoxBits?: number | null }, pooled: readonly { id: string; packId: string | null; kind: string; restockId: string | null; printingKey: string; condition: string; retailBits: number | null; language: string }[]) {
  const pool = listedFrom(await readList(db, p.id), p.id, pooled);
  const rule = LIST_RULES[p.id];
  const ev = rule.mix ? exactEvPct(p, pool, (await retailOf(db, pool)).map((v) => v ?? 0)) : evPct(await retailSum(db, pool), pool.length, p);
  const sources = [...new Set(pool.map((c) => c.packId!))].filter((id) => id !== p.id).sort();
  return { sources, lending: sources, resting: [] as string[], poolIds: new Set(pool.map((c) => c.id)), leftOut: 0, cards: pool.length, evPct: ev == null ? null : Math.round(ev * 100) / 100, outOfBand: ev == null || ev < rule.loPct || ev > rule.hiPct, paused: false };
}

/** Staff view of every pack's staged restock with tier odds and internal EV now vs. after publish. */
export async function stagedRestocks(db: PrismaClient) {
  await refreshDrawFactors(db);
  await refreshEvBoost(db);
  const packs = await db.sitePack.findMany({ orderBy: { sortOrder: "asc" } });
  const [staged, pooled, history, waiting, drafts] = await Promise.all([
    db.siteRestock.findMany({ where: { status: "STAGED" } }),
    db.siteCopy.findMany({
      where: { status: "POOLED", packId: { not: null } },
      select: { id: true, packId: true, printingKey: true, condition: true, retailBits: true, restockId: true, language: true, era: true, setName: true, kind: true, sealedType: true, videoReadyAt: true },
    }),
    restockHistory(db, packs.map((p) => p.id), 10),
    db.siteCopy.count({ where: { autoRestock: true, status: { in: UNPOOLED_STATUSES }, restockId: null } }),
    db.siteCopy.findMany({ where: unpooledFree(), take: 3000 }),
  ]);
  const evRows = await db.siteRestock.findMany({ where: { status: "LIVE", packId: { in: packs.map((p) => p.id) } }, select: { packId: true, version: true, evPct: true }, orderBy: { version: "desc" } });
  const stagedCopies = staged.length ? await db.siteCopy.findMany({ where: { restockId: { in: staged.map((s) => s.id) } } }) : [];
  const draftValues = await retailOf(db, drafts);
  const nowTyped = pooled;
  return Promise.all(
    packs.map(async (p) => {
      const rules = tierRules(p.tierRules);
      const r = staged.find((s) => s.packId === p.id);
      const mine = r ? stagedCopies.filter((c) => c.restockId === r.id) : [];
      const adds = mine.filter((c) => isUnpooled(c.status));
      const removes = mine.filter((c) => c.status === "POOLED");
      const now = pooled.filter((c) => c.packId === p.id);
      const removeIds = new Set(removes.map((c) => c.id));
      const after = [...now.filter((c) => !removeIds.has(c.id)), ...adds];
      const odds = async (cards: typeof now, ladder = rules) => {
        const counts = await tierCounts(db, cards, ladder);
        const retail = await retailSum(db, cards);
        return { cards: cards.length, packs: Math.floor(cards.length / p.cardsPerPack), tiers: counts, retailBits: retail, evPct: evPct(retail, cards.length, p) };
      };
      // Shared-pool pack (Dec 14 2026): its own pool is only chases, so staff see the live union it really draws from.
      // List pack (Dec 23 2026): its published list, shown the same way (every home pool it lists cards from is a source).
      // Monday Madness (Dec 29 2026): the staff preview before it opens too; its own pool alone says nothing.
      const mode = listMode(p.id), onList = mode === "on" || (mode === "staff" && !!LIST_RULES[p.id]?.mix), listRange = onList ? listRule(p.id, p.priceBits) : null;
      const blend = onList ? await listStaffView(db, p, pooled) : isBlend(p.id) ? await blendStaffView(db, p, packs, pooled) : null;
      // Card Broker's Pools row for a shared-pool pack (Trevor, Dec 15 2026: "make sure it stays in the EV range"): Cards,
      // Packs, tier counts and EV now/after cover the whole union (its chases + every source still lending), not just
      // its own chase cards, and the row is flagged when that EV leaves the band (the pack then shows Sold Out).
      const lent = blend ? pooled.filter((c) => c.packId != null && c.packId !== p.id && blend.poolIds.has(c.id)) : [];
      const drawnNow = blend && onList ? now.filter((c) => blend.poolIds.has(c.id)) : now;
      const nowOdds = await odds(blend ? [...drawnNow, ...lent] : now);
      const nowVals = await retailOf(db, now);
      // Pooled cards the pack's Pool Rules now block (rules changed after they were pooled). Reshuffle takes them out.
      const breakers = isPrizePool(p) ? [] : now.filter((c, i) => (nowVals[i] ?? 0) > 0 && ruleBreak(p, c, nowVals[i]));
      const projected = autoTierRules(await retailOf(db, after), tierMix(p.tierMix), p.topTierMin);
      const prize = isPrizePool(p);
      const nowValues = prize ? await retailOf(db, now) : [];
      const targets = fillTargets(p.fillTargets);
      const fill = prize
        ? targets.map((t) => ({ ...t, have: nowValues.filter((v) => v != null && inRange(v, t)).length }))
        : null;
      const band = evBand(p);
      const afterOdds = blend ? await odds([...(onList ? drawnNow : after), ...lent]) : await odds(after, projected.cards ? projected.rules : rules);
      const needsRestock = blend ? blend.outOfBand : Boolean(band && nowOdds.evPct != null && (nowOdds.evPct < band.lo || nowOdds.evPct > band.hi));
      const addOnly =
        needsRestock && !prize && !blend
          ? planRebalance(
              p,
              nowVals.map((v, i) => rebalanceCard(now[i], v)),
              drafts.map((c, i) => rebalanceCard(c, draftValues[i])).filter((c, i) => !drafts[i].demo),
              { allowRemove: false },
            )
          : { inBand: false };
      // Suggestions: eligible Draft cards that move EV toward target the most (internal, staff only).
      const suggestions = prize
        ? drafts
            .map((c, i) => ({ c, v: draftValues[i] }))
            .filter(({ c, v }) => v && v > 0 && !ruleBreak(p, c, v) && (fill ?? []).some((t) => t.have < t.count && inRange(v, t)))
            .slice(0, 10)
            .map(({ c, v }) => ({ id: c.id, title: c.title, condition: c.condition, retailBits: v!, evAfterPct: null as number | null, slot: c.slot, pocket: c.pocket }))
        : p.targetEvPct == null || nowOdds.evPct == null
          ? []
          : drafts
              .map((c, i) => ({ c, v: draftValues[i] }))
              .filter(({ c, v }) => v && v > 0 && !autoBreak(p, c, v))
              .map(({ c, v }) => ({ c, v: v!, after: evPct(nowOdds.retailBits + v!, now.length + 1, p)! }))
              .filter((x) => Math.abs(x.after - band!.aim) < Math.abs(nowOdds.evPct! - band!.aim))
              .sort((a, b) => Math.abs(a.after - band!.aim) - Math.abs(b.after - band!.aim))
              .slice(0, 10)
              .map(({ c, v, after: ev }) => ({ id: c.id, title: c.title, condition: c.condition, retailBits: v, evAfterPct: ev, slot: c.slot, pocket: c.pocket }));
      return {
        packId: p.id,
        title: p.title,
        kind: p.kind,
        fill,
        cardsPerPack: p.cardsPerPack,
        priceBits: p.priceBits,
        ev: { targetPct: p.targetEvPct, bandPct: p.evBandPct, minTopPer100: p.minTopPer100, languages: p.languages, eras: p.eras, conditions: allowedConditions(p), needsRestock, autoDrafts: p.autoDrafts },
        // Pack tags (Dec 9 2026): saved chips (null = default) and every choice, grouped, for the Pool Rules picker.
        packTags: packTags(p.packTags),
        packTagOptions: PACK_TAGS,
        // Buyback-loop margin: 100 − buyback share × EV; at least LOOP_MARGIN_MIN, target up to LOOP_MARGIN_TARGET_MAX.
        loop: prize
          ? null
          : {
              buybackPct: Math.round(LOOP_BUYBACK_SHARE * 100),
              minPct: loopMarginMin(p),
              targetMaxPct: LOOP_MARGIN_TARGET_MAX,
              evCeilingPct: ceilingFor(p),
              evLoopFloorPct: EV_LOOP_FLOOR,
              // A list pack's range is its own (Monday Madness 100 to 104), not the shared-pool packs' one.
              band: listRange
                ? { lo: listRange.loPct + evBoostPts(p), hi: listRange.hiPct + evBoostPts(p), aim: listRange.aimPct + evBoostPts(p), capped: false }
                : blend
                ? { lo: blendBand().min + evBoostPts(p), hi: blendBand().max + evBoostPts(p), aim: Math.round(((blendBand().min + blendBand().max) / 2 + evBoostPts(p)) * 100) / 100, capped: false }
                : band ? { lo: band.lo, hi: band.hi, aim: band.aim, capped: band.capped } : null,
              marginNowPct: loopMarginPct(nowOdds.evPct),
              marginAfterPct: loopMarginPct(afterOdds.evPct),
              // What the hourly add-only fix could do with today's Drafts; false = staff need to press Reshuffle.
              draftsCanFix: needsRestock ? addOnly.inBand : null,
            },
        blend: blend ? (({ poolIds: _ids, ...rest }) => rest)(blend) : null,
        restockId: r?.id ?? null,
        adds: adds.map((c) => ({ id: c.id, title: c.title, condition: c.condition, slot: c.slot, pocket: c.pocket })),
        removes: removes.map((c) => ({ id: c.id, title: c.title, condition: c.condition, slot: c.slot, pocket: c.pocket })),
        now: nowOdds,
        // After publish, tiers re-rank on the new pool (auto tiers), so "after" odds use the projected cutoffs.
        after: afterOdds,
        rules: {
          minValueBits: p.minValueBits,
          maxValueBits: p.maxValueBits,
          typeCaps: p.typeCaps ?? null,
          tierMix: tierMix(p.tierMix),
          topTierMin: p.topTierMin,
          cutoffs: rules,
          cutoffsAfter: projected.cards ? projected.rules : rules,
          topShort: projected.topShort,
          tiersAt: p.tiersAt?.toISOString() ?? null,
          mix: typeCounts(nowTyped.filter((c) => c.packId === p.id)),
          // Pooled cards outside the current Pool Rules (e.g. below a raised minimum value).
          breakingCards: breakers.length,
        },
        suggestions,
        history: (history.get(p.id) ?? []).map((h) => ({ ...h, evPct: evRows.find((e) => e.packId === p.id && e.version === h.version)?.evPct ?? null })),
        autoWaiting: waiting,
        // Listed Drafts this pack's rules accept (what Auto-Fill From Drafts may pick from, before the EV band check).
        draftsFit: drafts.filter((c, i) => !c.autoRestock && !c.demo && (draftValues[i] ?? 0) > 0 && !autoBreak(p, c, draftValues[i]) && (!prize || targets.some((t) => inRange(draftValues[i]!, t)))).length,
        draftHoldMin: DRAFT_HOLD_MIN,
        autoRestockMin: autoRestockMinutes(),
      };
    }),
  );
}

/** Staff: set a pack's EV target, band, top-tier minimum and eligible languages/eras/conditions. */
export async function savePackEv(db: PrismaClient, packId: string, b: Record<string, unknown>) {
  const current = await packOrThrow(db, packId);
  const int = (v: unknown, lo: number, hi: number, label: string) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new RestockError(`${label} must be a whole number from ${lo} to ${hi}.`);
    return n;
  };
  const names = (v: unknown, allowed: string[], label: string) => {
    if (v === null || v === undefined || (Array.isArray(v) && !v.length)) return null;
    if (!Array.isArray(v) || v.some((x) => !allowed.includes(x))) throw new RestockError(`${label}: choose from ${allowed.join(", ")}.`);
    return [...new Set(v as string[])];
  };
  const pack = await packOrThrow(db, packId);
  const prize = isPrizePool(pack);
  const data: Prisma.SitePackUpdateInput = {};
  if (prize && "targetEvPct" in b && b.targetEvPct !== null && b.targetEvPct !== undefined && b.targetEvPct !== "")
    throw new RestockError("Prize pools aren't sold, so they have no EV. Use Fill Rules instead.");
  if ("fillTargets" in b) {
    if (!prize) throw new RestockError("Fill Rules are for prize pools (Daily Spins and the Spark Shop).");
    const raw = Array.isArray(b.fillTargets) ? b.fillTargets : [];
    if (raw.length > 12) throw new RestockError("Use 12 Fill Rule ranges or fewer.");
    const rows = raw.map((r: { minBits?: unknown; maxBits?: unknown; count?: unknown }) => ({
      minBits: int(r?.minBits, 0, 100_000_000, "Range minimum") ?? 0,
      maxBits: int(r?.maxBits, 1, 100_000_000, "Range maximum"),
      count: int(r?.count, 1, 5000, "Cards to keep") ?? 0,
    }));
    for (const r of rows) {
      if (!r.count) throw new RestockError("Each Fill Rule needs how many cards to keep.");
      if (r.maxBits != null && r.maxBits < r.minBits) throw new RestockError("Each range's minimum must be at or below its maximum.");
    }
    const sorted = rows.sort((a, b2) => a.minBits - b2.minBits);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      if (prev.maxBits == null || prev.maxBits >= sorted[i].minBits) throw new RestockError("Fill Rule ranges can't overlap.");
    }
    data.fillTargets = sorted.length ? sorted : Prisma_DbNull;
    if (!sorted.length && !("autoDrafts" in b)) data.autoDrafts = false;
  }
  // Only the fields a form sends change (the EV form and the Pool Rules form save separately).
  if ("targetEvPct" in b) {
    data.targetEvPct = int(b.targetEvPct, 10, 500, "Target EV");
    // Owner override (Dec 3 2026): Target EV up to TARGET_EV_MAX (98 since Dec 5). Above about 98.9% the loop margin drops under
    // LOOP_MARGIN_MIN; the Loop Margin badge warns about it but saving is allowed.
    if (!prize && data.targetEvPct != null && data.targetEvPct > targetEvMax(current))
      throw new RestockError(`Target EV can be at most ${targetEvMax(current)}%.`);
    data.evBandPct = int(b.evBandPct, 1, 50, "EV band") ?? 5;
    data.minTopPer100 = int(b.minTopPer100, 0, 100, "Top-tier minimum");
  }
  // Auto-Fill From Drafts (Trevor, Nov 25): the hourly auto-restock may also pool listed Draft cards. Off by default.
  if ("autoDrafts" in b) data.autoDrafts = b.autoDrafts === true;
  if ("languages" in b) data.languages = names(b.languages, ["English", "Japanese"], "Languages") ?? Prisma_DbNull;
  if ("eras" in b) data.eras = names(b.eras, ["Modern", "Vintage"], "Eras") ?? Prisma_DbNull;
  // Pack tags (Trevor, Dec 9 2026): display chips only; they never change which cards a pool takes.
  if ("packTags" in b) {
    try {
      data.packTags = parsePackTags(b.packTags) ?? Prisma_DbNull;
    } catch (e) {
      throw new RestockError((e as Error).message);
    }
  }
  // Allowed conditions (Trevor, Nov 29 2026): none or all five ticked = any condition.
  if ("conditions" in b) {
    const picked = names(b.conditions, [...CONDITIONS], "Conditions");
    data.conditions = picked && picked.length < CONDITIONS.length ? CONDITIONS.filter((c) => picked.includes(c)) : Prisma_DbNull;
  }
  // Pool rules (Trevor, Nov 25): value range, max % per card type, tier mix and top-tier minimum value.
  if ("minValueBits" in b) data.minValueBits = int(b.minValueBits, 0, 100_000_000, "Minimum card value");
  if ("maxValueBits" in b) data.maxValueBits = int(b.maxValueBits, 1, 100_000_000, "Maximum card value");
  const lo = "minValueBits" in b ? data.minValueBits : undefined;
  const hi = "maxValueBits" in b ? data.maxValueBits : undefined;
  if (typeof lo === "number" && typeof hi === "number" && lo > hi) throw new RestockError("Minimum card value must be below the maximum.");
  if ("typeCaps" in b) {
    const raw = b.typeCaps && typeof b.typeCaps === "object" ? (b.typeCaps as Record<string, unknown>) : {};
    const out: Record<string, number> = {};
    for (const t of TYPES) {
      const n = int(raw[t], 1, 100, `${t} max %`);
      if (n != null && n < 100) out[t] = n;
    }
    data.typeCaps = Object.keys(out).length ? out : Prisma_DbNull;
  }
  if ("tierMix" in b) {
    if (b.tierMix == null || b.tierMix === "") data.tierMix = Prisma_DbNull;
    else {
      const raw = Array.isArray(b.tierMix) ? b.tierMix : [];
      // Per-tier minimum values (Trevor, Nov 28 2026): optional `min` in Cardbits for the middle tiers (Common is
      // always 0; the top tier uses topTierMin). Blank = no minimum. They must go up from tier to tier.
      // Mythic (Trevor, Dec 9 2026): a 6th entry adds the Mythic tier on top; Legendary then takes its own minimum
      // and Mythic uses topTierMin.
      const ladder = raw.length === MYTHIC_MIX_LEN ? [...DEFAULT_MIX, { name: MYTHIC, pct: 0 }] : DEFAULT_MIX;
      const mix = ladder.map((d, i) => {
        const r = raw[i] as { pct?: unknown; min?: unknown } | number | undefined;
        const pct = Number(typeof r === "object" && r ? r.pct : r);
        const rawMin = typeof r === "object" && r ? r.min : undefined;
        const min = i === 0 || i === ladder.length - 1 ? null : int(rawMin, 1, 100_000_000, `${d.name} minimum value`);
        return { name: d.name, pct, ...(min != null ? { min } : {}) };
      });
      if (mix.some((m) => !Number.isFinite(m.pct) || m.pct < 0) || Math.abs(mix.reduce((a, m) => a + m.pct, 0) - 100) > 0.01 || mix[mix.length - 1].pct <= 0)
        throw new RestockError("Tier mix must add up to 100%, with some share for the top tier.");
      const mins = mix.flatMap((m) => ("min" in m && m.min != null ? [m.min] : []));
      const topMin = "topTierMin" in b ? b.topTierMin : pack.topTierMin;
      const topBits = topMin === null || topMin === undefined || topMin === "" ? null : Number(topMin);
      if (mins.some((m, i) => i > 0 && m <= mins[i - 1]) || (topBits != null && mins.length && topBits <= mins[mins.length - 1]))
        throw new RestockError("Tier minimum values must go up from tier to tier.");
      data.tierMix = mix;
    }
  }
  if ("topTierMin" in b) data.topTierMin = int(b.topTierMin, 1, 100_000_000, "Top-tier minimum value");
  if (data.autoDrafts === true) {
    if (prize) {
      const rules = "fillTargets" in b ? data.fillTargets : pack.fillTargets;
      if (!fillTargets(rules === Prisma_DbNull ? null : rules).length) throw new RestockError("Add Fill Rules before turning on Auto-Fill From Drafts.");
    } else {
      const target = "targetEvPct" in b ? data.targetEvPct : pack.targetEvPct;
      if (target == null) throw new RestockError("Set a Target EV before turning on Auto-Fill From Drafts.");
    }
  }
  // Clearing the Target EV also turns Auto-Fill From Drafts off for a pack (it can't run without one).
  if (!prize && "targetEvPct" in b && data.targetEvPct == null) data.autoDrafts = false;
  if (prize && "targetEvPct" in b) {
    delete data.targetEvPct;
    delete data.evBandPct;
  }
  const saved = await db.sitePack.update({ where: { id: packId }, data });
  // New mix or top-tier minimum: re-rank the pool now so staff see the effect.
  if ("tierMix" in b || "topTierMin" in b)
    await db.$transaction(async (tx) => {
      await lockPack(tx, packId);
      if (await tx.siteCopy.count({ where: { packId, status: "POOLED" } })) await recomputeTiers(tx, packId);
    });
  return saved;
}
