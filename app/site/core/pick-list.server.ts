// Keeps every list pack's list (store/pick-list.ts; Trevor, Dec 23 2026, "Yes, Collector first").
//
// Every 20 seconds: when cards were pulled, the EV moved, a listed card stopped fitting the rules, or a new morning
// started (5 AM CT, with the Fresh Shuffle), the rules pick again and the result is published as the next numbered list
// version (SiteRestock, packId "list:<pack>", with its SHA-256 hash), the same record every pool version has. Copies are
// only read here: they stay in their home pools.
import type { PrismaClient } from "@prisma/client";
import { blendState, isBlend } from "../store/blend";
import { listedCopies, listKey, readList, type PublishedList } from "../store/list-read.server";
import { autoListSize, ladderTiers, LIST_RULES, listEvPct, listMode, listPackIds, listRule, listTierRules, listVersionId, mythicMin, pickList, slabFillsMythic, TIER_GAP_MAX, tierGapPct, type ListCard, type ListRule } from "../store/pick-list";
import { pickMix, type MixCard, type MixRule } from "../store/pick-mix";
import { MYTHIC_MIX_LEN, tierFor } from "../store/tiers";
import { maxDistinctPacks } from "../play/fair.server";
import { slabInvasion } from "../engage/events.server";
import { chaseAppeal } from "./chase-appeal";
import { returningPacks } from "./lineup";
import { claimRun } from "./lease.server";
import { allowedKinds, CHASE_EV_MAX, evBoostPts, exactEvPct, isEscapeLock, isPrizePool, LIST_CHASE_LOCK, lockPack, packEnded, poolHashOf, refreshEvBoost, retailOf, ruleBreak, savedCopies } from "./restock.server";
import { isBoosterPackType } from "./sealed";

/** What the picker remembers between runs (kept apart from the list so an opening never reads it). */
type Memory = { day: string; cards: string[]; seen: Record<string, number>; checkedAt: number; rules?: string; slabs?: boolean; size?: number; dial?: number };
const memoryKey = (packId: string) => `cardbit-site:list-memory:${packId}`;
const parse = <T,>(v: string | undefined | null): T | null => { try { return v ? (JSON.parse(v) as T) : null; } catch { return null; } };

/** The list's day turns at 5 AM Central, like the Fresh Shuffle. */
export const listDay = (now: Date) => new Date(now.getTime() - 5 * 3600_000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
/** Pulled cards are replaced once this many are gone; every listed card is checked against the rules this often. */
const REFILL_AT = 5;
const FULL_CHECK_MS = 5 * 60_000;
/** During a Slab Invasion new slabs join the pools every 2 minutes, so the lists look for them as often. */
const SLAB_CHECK_MS = 2 * 60_000;
/** Re-steer when the EV is this far from the aim (points). */
const EV_DRIFT = 1;
const REMEMBER_MS = 14 * 24 * 3600_000;
const SOON_MS = 48 * 3600_000;

/** SITE_SLAB_FIRST="<copy id>,<copy id>": slabs we named in a post or text (Dec 27 2026: the 8 PM ones). A tier has room for
 *  only so many slabs, biggest first, so without this a named one could sit in the pool with no place on any list. */
export const slabsFirst = (env: Record<string, string | undefined> = process.env) => new Set((env.SITE_SLAB_FIRST ?? "").split(",").map((x) => x.trim()).filter(Boolean));

/** A LEGEND half, BREAK or Energy card is never a Mythic (chaseAppeal, Dec 14 2026). Slabs too: a slabbed Lugia LEGEND (Top)
 *  became Collector's Mythic when the Dec 27 2026 Slab Invasion started. */
export const canBeMythic = (c: { name: string; finish: string | null; kind: string | null }) => chaseAppeal({ name: c.name, finish: c.finish, kind: c.kind === "slab" ? "card" : c.kind }) > 0;

/** Every pooled single a list could take, with how many other packs on sale can draw it now. `slabPacks` = the packs of
 *  a live Slab Invasion that covers this one: graded slabs pooled in them can go on the list too (none otherwise). */
async function candidates(db: PrismaClient, packId: string, now: Date, slabPacks: readonly string[] = [], listed: ReadonlySet<string> = new Set()) {
  const packs = await db.sitePack.findMany();
  const pack = packs.find((p) => p.id === packId);
  if (!pack) return null;
  // Packs about to return count as on sale, so a list is right from the first minute they are back.
  const back = returningPacks(now, process.env, undefined, SOON_MS);
  const sold = packs.filter((p) => p.kind === "pack" && p.priceBits > 0 && (p.active || back.has(p.id)) && (!packEnded(p, now) || back.has(p.id)));
  const rule = listRule(packId, pack.priceBits);
  // A shared-pool pack's own chases hold its EV in range, so they stay its own (until its own list is what it sells). A list on
  // the ladder can share the rest of its cards, under its Epic cutoff: sold-back cheap cards go to Pixel's pool first, and on
  // Dec 31 2026 Sapphire's new list, which couldn't draw them, went from 217 to 170 cards in half an hour.
  const pools = packs.filter((p) => p.kind === "pack" && p.style !== "box");
  const lends = new Map(pools.filter((p) => isBlend(p.id) && p.id !== packId && listMode(p.id, process.env, now) !== "on").map((p) => [p.id, rule.ladder ? ladderTiers(p.priceBits).find((t) => t.name === "Epic")!.min : 0]));
  const homes = pools.filter((p) => lends.get(p.id) !== 0).map((p) => p.id);
  // A pack that always has graded slabs (Trevor, Dec 21 2026) lists the ones in the pools at any time, not just a Slab Invasion's.
  const slabHomes = homes.filter((id) => !lends.has(id) && (rule.slabsAlways || (rule.slabsOwn && id === packId) || slabPacks.includes(id)));
  const rows = await db.siteCopy.findMany({
    where: { status: "POOLED", ownerId: null, demo: false, OR: [{ kind: "card", packId: { in: homes } }, ...(slabHomes.length ? [{ kind: "slab", packId: { in: slabHomes } }] : [])] },
    select: { id: true, packId: true, restockId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, name: true, finish: true, setName: true, kind: true, sealedType: true, videoReadyAt: true },
    orderBy: { id: "asc" },
  });
  const vals = await retailOf(db, rows);
  const value = new Map(rows.map((c, i) => [c.id, vals[i] ?? 0]));
  const others = new Map<string, number>();
  const chaseOf = new Set<string>(); // copies that are another pack's Mythic
  const add = (p: { id: string; priceBits: number; topTierMin: number | null; tierMix: unknown }, ids: Iterable<string>, listed = false) => {
    const from = listed ? mythicMin(listRule(p.id, p.priceBits)) : Array.isArray(p.tierMix) && p.tierMix.length === MYTHIC_MIX_LEN ? p.topTierMin : null;
    for (const id of ids) {
      others.set(id, (others.get(id) ?? 0) + 1);
      if (from != null && (value.get(id) ?? 0) >= from) chaseOf.add(id);
    }
  };
  const packsLeft = (pool: readonly { printingKey: string }[], p: { cardsPerPack: number }) => {
    const m = new Map<string, number>();
    for (const c of pool) m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
    return maxDistinctPacks([...m.values()], p.cardsPerPack);
  };
  for (const p of sold) {
    if (p.id === packId) continue;
    // The Madness Box borrows from every pack for one day: it never uses up another list's places.
    if (LIST_RULES[p.id]?.mix) continue;
    const mode = listMode(p.id, process.env, now);
    if (mode === "on" || (back.has(p.id) && mode === "staff")) add(p, (await readList(db, p.id))?.ids ?? [], true);
    else if (isBlend(p.id)) add(p, blendState(p, packs, rows, (c) => value.get(c.id) ?? 0, packsLeft, process.env, now).pool.map((c) => c.id));
    else add(p, rows.filter((c) => c.packId === p.id).map((c) => c.id));
  }
  const mythic = mythicMin(rule);
  // The list's own rules set the value range (Chase's old pool minimum was 40% of its first, higher price).
  const takes = { ...pack, minValueBits: null, maxValueBits: null };
  const named = slabsFirst();
  // A staged copy (restockId) is on its way out of its pool, or belongs to a timed event: no list takes it. One that is already
  // on this list stays until it really leaves its pool, as its home pack can also still draw it.
  // A card that is its own pack's Mythic stays that pack's alone (Trevor, Dec 27 2026: "Collector apparently is sharing its
  // mythic, so we need to change that"; Gold's Mythic the same way).
  const ownMythic = new Map(sold.filter((p) => p.id !== packId && p.topTierMin != null && !listMode(p.id, process.env, now).startsWith("on")).map((p) => [p.id, p.topTierMin!]));
  // A slab in the pool of a list pack that never shares its Mythic (Collector) is that pack's alone as well. So is one a pack
  // takes for its empty Mythic spot (Chase): on Dec 30 2026 Crown's list took Chase's new Mythic before Chase's own list ran.
  const ownSlab = new Map(sold.filter((p) => p.id !== packId && (LIST_RULES[p.id]?.ownMythic || slabFillsMythic(p.id)) && listMode(p.id, process.env, now) === "on").map((p) => [p.id, mythicMin(listRule(p.id, p.priceBits))]));
  const isOthersMythic = (c: { id: string; packId: string | null; kind: string | null }) =>
    c.packId != null && (value.get(c.id) ?? 0) >= ((c.kind === "slab" ? ownSlab : ownMythic).get(c.packId) ?? Infinity);
  const cards = rows
    .filter((c) => (c.restockId == null || (listed.has(c.id) && !isEscapeLock(c.restockId))) && (value.get(c.id) ?? 0) < (lends.get(c.packId!) ?? Infinity) && !isOthersMythic(c) && !ruleBreak(takes, c, value.get(c.id) || null) && ((value.get(c.id) ?? 0) < mythic || canBeMythic(c)))
    .map((c): ListCard => ({ id: c.id, key: c.printingKey, v: value.get(c.id) ?? 0, jp: c.language === "Japanese", others: others.get(c.id) ?? 0, ...(c.kind === "slab" ? { slab: true, ...(named.has(c.id) ? { first: true } : {}) } : {}), ...(chaseOf.has(c.id) ? { chaseOf: true } : {}) }));
  return { pack, cards };
}

export type ListRun = { packId: string; version: number; why: string; size: number; added: number; removed: number; evPct: number | null; newPct: number | null; jpPct: number; tiers: Record<string, number> };

/** EV points the listed cards give up so list + chases stay within CHASE_EV_MAX points over the aim. 0 without a chase. */
export function chaseRoomPts(rule: { size: number; aimPct: number }, priceBits: number, chases: readonly number[]) {
  if (!chases.length) return 0;
  const cards = rule.size + chases.length;
  const aim = ((rule.aimPct + CHASE_EV_MAX) * cards - (100 * chases.reduce((a, v) => a + v, 0)) / priceBits) / rule.size;
  return Math.max(0, rule.aimPct - aim);
}

/** Publish a pick as the pack's next numbered list. False = another copy of the site was first. */
async function publishList(
  db: PrismaClient,
  packId: string,
  list: PublishedList | null,
  r: { ids: string[]; added: string[]; removed: string[]; evPct: number | null },
  o: { rules: { name: string; min: number }[]; valueOf: ReadonlyMap<string, number>; note: string | null; now: Date; remember: (tx: Pick<PrismaClient, "appValue">) => Promise<unknown> },
) {
  const addedTiers: Record<string, number> = {};
  for (const id of r.added) { const t = tierFor(o.valueOf.get(id) ?? null, o.rules) ?? "Unpriced"; addedTiers[t] = (addedTiers[t] ?? 0) + 1; }
  const version = (list?.version ?? 0) + 1;
  const done = await db.$transaction(async (tx) => {
    // Openings hold this lock: a draw always sees one whole list and records that list's version.
    await lockPack(tx, packId);
    if (((await readList(tx, packId))?.version ?? 0) !== (list?.version ?? 0)) return false; // another copy of the site was first
    await tx.siteRestock.create({
      data: {
        packId: listVersionId(packId), status: "LIVE", version, addIds: r.added, removeIds: r.removed, poolIds: r.ids, poolHash: poolHashOf(r.ids), poolSize: r.ids.length,
        tiers: addedTiers, tierRules: o.rules, evPct: r.evPct, note: o.note, actor: "system", auto: true, liveAt: o.now,
      },
    });
    const value = JSON.stringify({ ids: r.ids, version, at: o.now.toISOString() } satisfies PublishedList);
    await tx.appValue.upsert({ where: { key: listKey(packId) }, create: { key: listKey(packId), value }, update: { value } });
    await o.remember(tx as never);
    // Live for everyone: the pack's tier cutoffs everywhere else on the site are the list's.
    if (listMode(packId, process.env, o.now) === "on") await tx.sitePack.update({ where: { id: packId }, data: { tierRules: o.rules, tiersAt: o.now } });
    return true;
  });
  return done ? version : false;
}

type MixListRule = ListRule & { mix: MixRule };
/** Items pulled since the last list before the Madness Box picks again (five go with every box). */
const MIX_REFILL_AT = 25;

/**
 * Everything the Madness Box may list right now: singles and graded slabs in the packs on sale, booster packs in the sealed
 * boxes on sale, and whatever is in its own pool (slabs, tins, bundles and Elite Trainer Boxes from Drafts, core/madness.server.ts). Copies stay in their home
 * pools; a pulled slab's pack gets another from its own clock (engage/permanent-slabs.server.ts). The packs that share a
 * pool (Pixel, Sapphire, Crown) lend a small part of their own singles (Trevor, Dec 27 2026, with the Booster Pack going
 * off sale: "make madness box draw from the other packs"). Left out: staged and event copies, and every pack's own
 * Mythics, also the ones on another pack's list.
 */
async function mixCandidates(db: PrismaClient, packId: string, now: Date) {
  const packs = await db.sitePack.findMany();
  const pack = packs.find((p) => p.id === packId);
  if (!pack) return null;
  const homes = packs.filter((p) => p.id !== packId && p.active && p.priceBits > 0 && !isPrizePool(p) && !packEnded(p, now));
  const cardHomes = homes.filter((p) => p.style !== "box").map((p) => p.id);
  // A Mystery Box that only holds booster packs lends them.
  const sealedHomes = homes.filter((p) => p.style === "box" && allowedKinds(p).join() === "sealed").map((p) => p.id);
  const rows = await db.siteCopy.findMany({
    where: { status: "POOLED", ownerId: null, demo: false, restockId: null, OR: [{ kind: { in: ["card", "slab"] }, packId: { in: cardHomes } }, { kind: "sealed", packId: { in: sealedHomes } }, { packId }] },
    select: { id: true, packId: true, printingKey: true, condition: true, retailBits: true, language: true, era: true, name: true, finish: true, setName: true, kind: true, sealedType: true, videoReadyAt: true },
    orderBy: { id: "asc" },
  });
  const vals = await retailOf(db, rows), mythic = mythicMin(LIST_RULES[packId]);
  const topOf = new Map(homes.map((p) => [p.id, listMode(p.id, process.env, now) === "on" ? mythicMin(listRule(p.id, p.priceBits)) : (p.topTierMin ?? Infinity)]));
  const listed = new Map<string, number>();
  for (const p of homes) if (listMode(p.id, process.env, now) === "on") for (const id of (await readList(db, p.id))?.ids ?? []) listed.set(id, Math.min(listed.get(id) ?? Infinity, topOf.get(p.id)!));
  // Saved for a scheduled event (a Box Hunt prize, a timed chase): never in a box before it.
  const saved = new Set(savedCopies());
  const cards = rows.flatMap((c, i): MixCard[] => {
    const v = saved.has(c.id) ? 0 : vals[i] ?? 0;
    if (!(v > 0) || ruleBreak({ ...pack, minValueBits: null, maxValueBits: null }, c, v)) return [];
    if (v >= mythic && c.kind !== "sealed" && !canBeMythic(c)) return [];
    if (c.packId !== packId && v >= Math.min(topOf.get(c.packId!) ?? Infinity, listed.get(c.id) ?? Infinity)) return [];
    return [{ id: c.id, key: c.printingKey, v, jp: c.language === "Japanese", kind: c.kind === "slab" || c.kind === "sealed" ? c.kind : "card", home: c.packId!, ...(isBlend(c.packId) ? { small: true } : {}), ...(c.kind === "sealed" && !isBoosterPackType(c.sealedType) ? { product: true } : {}) }];
  });
  return { pack, cards };
}

/**
 * SITE_MADNESS_PACKS_EACH = how many of one cheap booster pack the box may borrow (its rule's own number when unset). Trevor,
 * Dec 28 2026: "I'd like to get it back to 250 if possible", once the different singles had sold down. Not part of the
 * rules' key, so a change tops the list up at its next check and keeps what is on it.
 */
export const packsEach = (own: number, env: Record<string, string | undefined> = process.env) => {
  const n = Number(env.SITE_MADNESS_PACKS_EACH);
  return Number.isInteger(n) && n >= 10 && n <= 80 ? n : own;
};

/** refreshList for a mixed pack (the Madness Box). */
async function refreshMix(db: PrismaClient, packId: string, base: MixListRule, opts: { now?: Date; force?: boolean; rand?: () => number }): Promise<ListRun | null> {
  await refreshEvBoost(db);
  const now = opts.now ?? new Date(), boost = evBoostPts({ id: packId });
  const rule: MixListRule = { ...base, aimPct: base.aimPct + boost, loPct: base.loPct + boost, hiPct: base.hiPct + boost, mix: { ...base.mix, bulk: { ...base.mix.bulk, sealedEach: packsEach(base.mix.bulk.sealedEach) } } };
  const [list, saved, pack] = await Promise.all([readList(db, packId), db.appValue.findUnique({ where: { key: memoryKey(packId) } }), db.sitePack.findUnique({ where: { id: packId } })]);
  if (!pack?.priceBits) return null;
  const memory = parse<Memory>(saved?.value), ruleKey = JSON.stringify(base);
  const live = list ? (await listedCopies(db, packId, list)).filter((c) => c.restockId == null) : [];
  const ev = live.length >= base.mix.items ? exactEvPct(pack, live, (await retailOf(db, live)).map((v) => v ?? 0)) : null;
  const why = !list || !memory ? "first" : memory.rules !== ruleKey ? "rules" : opts.force ? "asked" : list.ids.length - live.length >= MIX_REFILL_AT ? "pulled"
    : ev == null || Math.abs(ev - rule.aimPct) > EV_DRIFT ? "ev" : now.getTime() - memory.checkedAt >= SLAB_CHECK_MS ? "check" : null;
  if (!why) return null;
  const found = await mixCandidates(db, packId, now);
  if (!found) return null;
  const r = pickMix({ rule, priceBits: pack.priceBits, cards: found.cards, current: why === "rules" ? [] : live.map((c) => c.id), dial: why === "rules" ? null : memory?.dial, rand: opts.rand });
  const next: Memory = { day: listDay(now), cards: [], seen: {}, checkedAt: now.getTime(), rules: ruleKey, dial: r.dial };
  const remember = (tx: Pick<PrismaClient, "appValue">) => tx.appValue.upsert({ where: { key: memoryKey(packId) }, create: { key: memoryKey(packId), value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  const gone = (list?.ids.length ?? 0) - live.length;
  if (list && !r.added.length && !r.removed.length && gone < MIX_REFILL_AT) {
    await remember(db);
    return null;
  }
  const chosen = new Set(r.ids), before = new Set(list?.ids ?? []);
  const change = { ...r, added: r.ids.filter((id) => !before.has(id)), removed: [...before].filter((id) => !chosen.has(id)) };
  const version = await publishList(db, packId, list, change, { rules: listTierRules(rule), valueOf: new Map(found.cards.map((c) => [c.id, c.v])), note: !list ? "Starting Pool" : null, now, remember });
  if (!version) return null;
  const out: ListRun = { packId, version, why, size: r.ids.length, added: change.added.length, removed: change.removed.length, evPct: r.evPct, newPct: null, jpPct: r.jpPct, tiers: r.tiers };
  if (r.evPct == null || r.evPct < rule.loPct || r.evPct > rule.hiPct) console.error(`[pick-list] ${packId} is outside its rules ${JSON.stringify({ ...out, kinds: r.kinds, dial: r.dial })}`);
  return out;
}

/** Bring one list up to date. Null = nothing to change. `rand` is for tests. */
export async function refreshList(db: PrismaClient, packId: string, opts: { now?: Date; force?: boolean; rand?: () => number } = {}): Promise<ListRun | null> {
  if (!LIST_RULES[packId]) return null;
  if (LIST_RULES[packId].mix) return refreshMix(db, packId, LIST_RULES[packId] as MixListRule, opts);
  // A timed EV event lifts the aim and the range together, the same as every other pack's band.
  await refreshEvBoost(db);
  const boost = evBoostPts({ id: packId });
  const now = opts.now ?? new Date();
  const list = await readList(db, packId);
  const memory = parse<Memory>((await db.appValue.findUnique({ where: { key: memoryKey(packId) } }))?.value);
  const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { priceBits: true } });
  if (!pack?.priceBits) return null;
  const base = listRule(packId, pack.priceBits);
  const day = listDay(now);
  const pooled = list ? await listedCopies(db, packId, list) : [];
  const live = pooled.filter((c) => !isEscapeLock(c.restockId));
  // Limited Chase (Trevor, Dec 25 2026: "a chase every 2 hours all day, focusing mostly on collector pack"): the chase is
  // drawn with the list but isn't on it. The pack may go CHASE_EV_MAX points over its aim while one is in; what a bigger
  // chase adds past that comes out of the listed cards' values, and is back as soon as it's pulled or its time is up.
  const chases = (await retailOf(db, pooled.filter((c) => c.restockId?.startsWith(LIST_CHASE_LOCK)))).map((v) => v ?? 0);
  const sized = { ...base, size: memory?.size ?? base.size };
  const shift = boost - chaseRoomPts(sized, pack.priceBits, chases);
  let rule = { ...sized, aimPct: base.aimPct + shift, loPct: base.loPct + shift, hiPct: base.hiPct + shift };
  const ev = listEvPct((await retailOf(db, live)).map((v) => ({ v: v ?? 0 })), pack.priceBits);
  const morning = !memory || memory.day !== day;
  // Slab Invasion (Trevor, Dec 26 2026: "Let's do a big slab invasion"): while one covers this pack, slabs join its list;
  // the first run after it ends takes them off again.
  const invasion = await slabInvasion(db, now);
  // Outside one, only a slab in the pack's own Mythic spot does (slabFillsMythic).
  const slabPacks = invasion?.packIds.includes(packId) ? invasion.packIds : slabFillsMythic(packId) ? [packId] : [];
  const slabs = slabPacks.length > 0;
  const ruleKey = JSON.stringify(base);
  const why = !list ? "first" : memory && memory.rules !== ruleKey ? "rules" : morning ? "morning" : opts.force ? "asked" : slabs !== !!memory.slabs ? "slabs"
    : list.ids.length - live.length >= REFILL_AT ? "pulled"
    : ev == null || Math.abs(ev - rule.aimPct) > EV_DRIFT ? "ev"
    : now.getTime() - memory.checkedAt >= (slabs ? SLAB_CHECK_MS : FULL_CHECK_MS) ? "check" : null;
  if (!why) return null;

  const found = await candidates(db, packId, now, slabPacks, new Set(list?.ids));
  if (!found) return null;
  // A list that follows the stock (autoSize) takes its size from the cards that fit right now.
  if (base.autoSize) rule = { ...rule, size: autoListSize(base, found.cards, memory?.size, morning || why === "rules" ? [] : list?.ids) };
  const seen = new Map(Object.entries(memory?.seen ?? {}));
  const pick = (rebalance = false) => pickList({ rule, rebalance, priceBits: pack.priceBits, cards: found.cards, current: list?.ids ?? [], seen, yesterday: morning ? new Set(memory?.cards ?? []) : null, now: now.getTime(), repick: why === "rules", slabWave: !!invasion?.packIds.includes(packId), driftPct: why === "check" ? EV_DRIFT : undefined, rand: opts.rand });
  let r = pick();
  // With nearly every eligible card on it, the list may have too few spare cards to steer its EV into range: it then
  // gets smaller, 10% at a time, down to its minimum, so the EV range always wins over the size.
  const outside = (x: typeof r) => x.evPct == null || x.evPct < rule.loPct || x.evPct > rule.hiPct;
  const off = (x: typeof r) => (x.evPct == null ? Infinity : Math.max(rule.loPct - x.evPct, x.evPct - rule.hiPct, 0));
  const whole = { rule, r };
  for (let i = 0; base.autoSize && outside(r) && rule.size > base.autoSize.min && i < 8; i++) {
    rule = { ...rule, size: Math.max(base.autoSize.min, Math.floor(rule.size * 0.9)) };
    r = pick();
  }
  // Getting smaller didn't help: keep the longer list and its cards.
  if (outside(r) && off(whole.r) <= off(r)) ({ rule, r } = whole);
  // Holding the value all day can wear a tier out (Dec 30 2026: Chase at 12% Epics and 1 Legendary, with nine more in stock).
  // The list goes back to its shares when that gets it clearly closer; when the stock can't, it stays as it is.
  if (tierGapPct(rule, r) > TIER_GAP_MAX) {
    const even = pick(true);
    if (!outside(even) && even.ids.length >= r.ids.length && tierGapPct(rule, even) < tierGapPct(rule, r) - TIER_GAP_MAX / 2) r = even;
  }
  const keyOf = new Map(found.cards.map((c) => [c.id, c.key]));
  for (const id of r.ids) seen.set(keyOf.get(id)!, now.getTime());
  const next: Memory = {
    day,
    cards: morning || why === "rules" ? r.ids.map((id) => keyOf.get(id)!) : memory!.cards,
    seen: Object.fromEntries([...seen].filter(([, at]) => now.getTime() - at < REMEMBER_MS)),
    checkedAt: now.getTime(),
    rules: ruleKey,
    ...(slabs ? { slabs } : {}),
    ...(base.autoSize ? { size: rule.size } : {}),
  };
  const remember = (tx: Pick<PrismaClient, "appValue">) => tx.appValue.upsert({ where: { key: memoryKey(packId) }, create: { key: memoryKey(packId), value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
  const valueOf = new Map(found.cards.map((c) => [c.id, c.v]));
  // Nothing to publish: every card pulled since then is simply gone, and nothing fits in its place.
  if (list && !r.added.length && r.ids.length === live.length) {
    await remember(db);
    return null;
  }
  const version = await publishList(db, packId, list, r, { rules: listTierRules(rule), valueOf, note: !list ? "Starting Pool" : morning ? "New Cards" : null, now, remember });
  if (!version) return null;
  const out: ListRun = { packId, version, why, size: r.ids.length, added: r.added.length, removed: r.removed.length, evPct: r.evPct, newPct: r.newPct, jpPct: r.jpPct, tiers: r.tiers };
  if (r.evPct == null || r.evPct < rule.loPct || r.evPct > rule.hiPct || r.ids.length < rule.size * 0.8) console.error(`[pick-list] ${packId} is outside its rules ${JSON.stringify(out)}`);
  else if (morning) console.info(`[pick-list] ${JSON.stringify(out)}`);
  return out;
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startPickListClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  let running = false;
  timer = setInterval(() => {
    if (running || !listPackIds().length) return;
    running = true;
    void (async () => {
      if (!(await claimRun(db, "pick-list", 15_000))) return;
      for (const id of listPackIds()) await refreshList(db, id);
    })()
      .catch((e) => console.error("[pick-list] will retry", e))
      .finally(() => (running = false));
  }, 20_000);
  timer.unref();
}
