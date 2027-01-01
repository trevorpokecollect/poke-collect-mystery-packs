// Store API for the standalone site: the server-side twin of the theme adapter's view()/actions.
// Balances live in SiteLedger, physical cards in SiteCopy. Every paid action is idempotent per
// (customer, requestId) and runs in one transaction with the ledger debit.
import { chaseAppeal } from "../core/chase-appeal";
import { registerCopies } from "../engage/dex.server";
import { isTestEmail, testCustomerIds } from "../core/test-accounts.server";
import { holdView } from "../shipping/service.server";
import { payShipReady } from "../shipping/wire.server";
import { pullCollectors, type PullCollector } from "../engage/profiles.server";
import { emoteStillUrl, emoteUrl, groupReactions } from "../play/emotes";
import { pullReactFor } from "../play/pull-react.server";
import { levelShipCount } from "../rewards/level-rewards.server";
import { buybackBonusFor, memberBuyback, passFreeShip } from "../play/pass-perks.server";
import { freshSinceStart, promoExtra, sellBackPromo, type SellBackPromo } from "./sellback-bonus";
import { saleCopyIds } from "./sale-copies.server";
import { eventMultiplier, holidayDealView, liveEvent, longEvent, slabInvasion, withSalePrice } from "../engage/events.server";
import { boxHuntEvents, spotlightViews } from "../engage/spotlight.server";
import { frenzyView } from "../engage/frenzy.server";
import { firstShipFree } from "../promos/first-ship.server";

import { createHash, randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteCopy, SiteCustomer } from "@prisma/client";
import { applyLedger, balanceOf, InsufficientCardbits } from "../core/ledger.server";
import { noteShortfall } from "../marketing/klaviyo.server";
import { priceKey } from "../core/stock.server";
import { memo } from "../core/memo.server";
import { pooledIn, shelfCopies, onSaleWhere } from "./shelf-copies.server";
import { AGE_REQUIRED, ageConfirmed } from "../../lib/cardbit-age.server";
import { LimitReached, PlayPaused, assertNotPaused, assertWithinLimits, playStateFor } from "../play/limits.server";
import { bestPack, floorPacks } from "../play/draw-floor";
import { NoDistinctPack, distinctOdds, distinctPacks, drawForOpening, maxDistinctPacks, printingGroups } from "../play/fair.server";
import { recentEscapeCopyIds } from "../engage/grail-escape.server";
import { ESCAPE_LOCK, allowedConditions, allowedKinds, boosterOnly, currentPoolVersion, hasPermanentSlabs, notEscapeLocked, overHardStop, packEnded, restockHistory, spotlightLock } from "../core/restock.server";
import { packTags } from "../core/pack-tags";
import { MADNESS_ID, madnessTeaser } from "../core/madness";
import { blendLockIds, blendRules, blendState, isBlend, retiredSources } from "./blend";
import { listedCopies, listedFrom, readList } from "./list-read.server";
import { drawsFromList, LIST_RULES, listMode, listLanguage, listRule, listPackIds, listTierRules, listVersionId } from "./pick-list";
import { activeTier, discountedCents, firstMonthEligible, subscriberBonusForOpening, TIERS } from "../play/subscriptions.server";
import { SITE_SHOP as SITE_REWARDS_SHOP_KEY } from "../rewards/rewards.server";
import { awardXp } from "../../lib/cardbit-levels.server";
import { openingRewards, siteProgress, siteRewardsForOpening } from "../rewards/rewards.server";
import { holidayShipFor } from "../promos/holiday-ship.server";
import { holidayForOpening } from "../promos/holiday.server";
import { surgeForOpening, surgeView } from "../promos/power-surge.server";
import { stockingForOpening, stockingView } from "../promos/stocking.server";
import { freePackChanceView, freePackForOpening } from "../promos/free-pack-chance.server";
import { grailTicketForOpening, grailTicketView } from "../promos/grail-tickets.server";
import { PresentError, pickPresent, pickPresents, presentView, presentsForOpening } from "../promos/presents.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { partyView, popperForOpening } from "../promos/party-poppers.server";
import { TicketError, useTicket, xmasForOpening, xmasView } from "../promos/christmas-eve.server";
import { checkFreePack, freePackCheckState } from "../promos/signup-watch.server";
import { cleanBrowserId, freeSpinKind, pickWelcomePack, slabInvasionKinds, welcomeBlock, welcomeNeeds, welcomeOpeningIds, welcomePackOn } from "../promos/welcome-pack.server";
import { firstPackByOpening, firstPackCap, firstPackForOpening, firstPackStatus } from "../promos/first-pack.server";
import { hasOffer, LOOP, twoPackBits } from "../promos/buyer-offers";
import { firstTopupOffer } from "../promos/first-topup.server";
import { doubleOffer } from "../promos/first-double.server";
import { startFirstHour } from "../promos/hour-offer.server";
import { firstCodes } from "../promos/first-code.server";
import { roundTwoOffer } from "../promos/round-two.server";
import { bigRestockView } from "../promos/big-restock.server";
import { mysteryBonusView } from "../promos/mystery-bonus.server";
import { doubleDayView, nightDealsView, topupEventView } from "../promos/topup-event.server";
import { roundPrize } from "../promos/giveaway-prizes.server";
import { drawWindow } from "../../giveaway/rules";

// Today's Daily Giveaway prize for the Double Giveaway Entries bar, shared for 60 s (one read per minute, not per page).
let boostPrizeMemo: { at: number; day: string; v: Awaited<ReturnType<typeof roundPrize>> | null } | null = null;
async function boostPrize(db: PrismaClient, now: Date) {
  const day = drawWindow(now).day;
  if (boostPrizeMemo && boostPrizeMemo.day === day && Date.now() - boostPrizeMemo.at < 60_000) return boostPrizeMemo.v;
  const v = await roundPrize(db, day).catch(() => null);
  boostPrizeMemo = { at: Date.now(), day, v };
  return v;
}
import { milestoneBoostOffer, milestoneShipCount } from "../promos/milestones.server";
import { spinPromo, topupSpinFor, topupSpinToUse } from "../promos/topup-spin.server";
import { goldRushProgress, goldRushView } from "../engage/gold-rush-view.server";
import { boostView } from "../promos/giveaway-boost.server";
import { loadStaffPreviewStarts, LONG_PREVIEW_MS, previewFrom, staffPreviewAt } from "../engage/staff-preview.server";
import { passInvite } from "../promos/pass-invite.server";
import { signupLockedBits } from "../promos/signup-lock.server";
import { centralMidnight } from "../engage/live-counter.server";
import { lockedBits, spinLockOn, splitOffer, unlocked } from "../promos/unlock.server";
import { welcomeBuybackFor, welcomeShipFeeCopyIds } from "../promos/welcome-buyback.server";

/** Shop key for site rows in shared Cardbit* tables (age, rewards, vault marks). */
export const SITE_SHOP_KEY = "cardbit-site";
const pk = (c: Pick<SiteCopy, "printingKey" | "condition">) => priceKey(c.printingKey, c.condition);

type Tx = Prisma.TransactionClient;

export class StoreError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409, readonly extra?: Record<string, unknown>) {
    super(message);
    this.name = "StoreError";
  }
}

/** Pack Pass XP/Sparks bonus for the pack page's player card (Trevor, Nov 30 2026, U3); null without a plan. */
async function passBonusView(db: PrismaClient, customerId: string) {
  const t = await activeTier(db, customerId);
  return t ? { tier: t.id, name: t.name, xpPct: t.xpBonusPct, sparksPct: t.sparksBonusPct } : null;
}

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export const singleKey = (c: Pick<SiteCopy, "printingKey" | "condition">) =>
  "s_" + createHash("sha256").update(`${c.printingKey}|${c.condition}`).digest("hex").slice(0, 20);

/** What the shop sells under one id: every copy of a card in one condition, or one graded slab (each has its own cert). */
export const saleKey = (c: Pick<SiteCopy, "id" | "kind" | "printingKey" | "condition">) =>
  c.kind === "slab" ? "s_" + createHash("sha256").update(`slab|${c.id}`).digest("hex").slice(0, 20) : singleKey(c);

type Price = { retailBits: number | null; buybackBits: number | null };
type Prices = Map<string, Price>;

async function pricesFor(db: PrismaClient | Tx, keys: string[]): Promise<Prices> {
  if (!keys.length) return new Map();
  const rows = await db.sitePrice.findMany({ where: { printingKey: { in: [...new Set(keys)] } } });
  return new Map(rows.map((r) => [r.printingKey, { retailBits: r.retailBits, buybackBits: r.buybackBits }]));
}

export { DEFAULT_TIERS, tierFor, tierRules, type TierRule } from "./tiers";
import { DEFAULT_TIERS, tierFor, tierRules, type TierRule } from "./tiers";
import { cardImage } from "../core/card-image";
import { boxPicture, isHuntBox, sealedCutPicture } from "../core/box-cutout.server";
// Slab render stills as WebP (Dec 14 2026: the PNGs were ~530 KB each); old PNG links still work.
const webpStill = (u: string | null | undefined) => (u ? u.replace(/\/(still(?:-back)?)\.png$/, "/$1.webp") : u ?? null);
import { slabKey, slabSpins, type SlabSpin } from "../slabs/renders.server";
import { recordPulls } from "../engage/pulls.server";
import { LockBusy, advisoryLock } from "../core/lock-wait.server";

/** Card fields the storefront reads (same names as the theme catalog). */
export function cardView(c: SiteCopy, p: Price | undefined, id: string, rules: TierRule[] = DEFAULT_TIERS) {
  const retail = c.retailBits ?? p?.retailBits ?? null;
  const buyback = p?.buybackBits ?? null;
  // A pulled card keeps the tier it was pulled at; pool cards use the pack's current (auto) cutoffs.
  const tier = c.status !== "POOLED" && c.pulledTier ? c.pulledTier : tierFor(retail ?? buyback, rules);
  return {
    id,
    name: c.name,
    title: c.title,
    set: c.setName,
    number: c.number,
    printing: c.finish,
    condition: c.condition,
    language: c.language,
    game: c.game,
    // Slabs and sealed show staff's own front photo first (the catalog picture is the bare card / product art).
    // A rendered slab shows its render's front still instead (Trevor, Dec 8 2026), everywhere.
    // Booster boxes (Box Hunt, Dec 15 2026): the TCGplayer box shot cut out of its white square.
    image: webpStill(c.renderFront) ?? boxPicture((c.kind !== "card" && Array.isArray(c.photos) && typeof c.photos[0] === "string" ? (c.photos[0] as string) : null) ?? cardImage(c), c.kind, c.sealedType, c.name),
    rarity: c.rarity ?? null,
    // Chase appeal 0-2 (Dec 14 2026): which Legendary+ cards headline a pack's top 3 (see core/chase-appeal.ts).
    // A slab ranks like the single inside it (Trevor, Dec 21 2026).
    appeal: chaseAppeal({ name: c.name, finish: c.finish, kind: c.kind === "slab" ? "card" : c.kind }),
    kind: c.kind, // card | slab | sealed
    ...(c.kind === "slab" ? { grader: c.grader, grade: c.grade, certNumber: c.certNumber } : {}),
    // Show Back: the render's back still, else the slab's back photo (never the generic card back).
    ...(c.kind === "slab" && (c.renderBack || (Array.isArray(c.photos) && typeof c.photos[1] === "string"))
      ? { backImageUrl: webpStill(c.renderBack) ?? (c.photos as string[])[1] } : {}),
    // The turntable plays only on the opening and the Vault copy page; other pages show the stills.
    ...(c.kind === "slab" && c.renderVideo ? { spin: { video: c.renderVideo, webm: c.renderWebm, alpha: c.renderAlpha, poster: c.renderVideo.replace(/turntable\.mp4$/, "poster.webp") } } : {}),
    ...(c.kind === "sealed" ? { sealedType: c.sealedType } : {}),
    photos: Array.isArray(c.photos) ? (c.photos as string[]) : [],
    tier,
    priceBits: retail,
    retailBits: retail,
    buybackBits: buyback,
    canBuyback: buyback != null,
    cardbitValue: buyback ?? retail ?? 0,
    catalogId: c.tcgplayerId ? String(c.tcgplayerId) : null,
    editionId: c.packId,
  };
}

/** Chance per item kind (card | slab | sealed) from each copy's chance to be in the pack. */
export function kindChance(kinds: readonly string[], copyChance: readonly number[]) {
  const out: Record<string, number> = {};
  kinds.forEach((k, i) => { out[k || "card"] = (out[k || "card"] ?? 0) + (copyChance[i] ?? 0); });
  return out;
}

/** Copies per printing (same card = same printingKey, any condition). */
export function copiesPerPrinting(pool: readonly { printingKey: string }[]) {
  const m = new Map<string, number>();
  for (const c of pool) m.set(c.printingKey, (m.get(c.printingKey) ?? 0) + 1);
  return [...m.values()];
}

/** Language cap (Trevor, Dec 9 2026): a copy counts toward a pack's maxJapanese when it is Japanese. */
const countsJapanese = (c: { language?: string | null }) => c.language === "Japanese";

/** Printing flags in copiesPerPrinting order (true = Japanese) and the pack's cap, for draw rule 3 counts. */
export function packCap(pool: readonly { printingKey: string; language?: string | null }[], pack: { maxJapanese?: number | null }) {
  if (pack.maxJapanese == null) return { capped: null, max: null };
  const m = new Map<string, boolean>();
  for (const c of pool) if (!m.has(c.printingKey)) m.set(c.printingKey, countsJapanese(c));
  return { capped: [...m.values()], max: pack.maxJapanese };
}
/** Box minimum (Trevor, Dec 27 2026, draw rule 4): the pack's least total, with each copy's value now. */
const packFloor = <C,>(pool: readonly C[], pack: { minBoxBits?: number | null }, value: (c: C) => number) => (pack.minBoxBits ? { values: pool.map(value), min: pack.minBoxBits } : null);
const packsLeft = <C extends { printingKey: string; language?: string | null }>(pool: readonly C[], pack: { cardsPerPack: number; maxJapanese?: number | null; minBoxBits?: number | null }, value?: (c: C) => number) => {
  const c = packCap(pool, pack);
  const left = maxDistinctPacks(copiesPerPrinting(pool), pack.cardsPerPack, c.capped, c.max);
  const floor = left && value ? packFloor(pool, pack, value) : null;
  if (!floor) return left;
  // With a minimum, only as many packs as the pool's value can fill to it, and none when no pack reaches it.
  return (bestPoolPack(pool, pack, floor.values) ?? -1) < floor.min ? 0 : Math.min(left, floorPacks(floor.values, floor.min));
};
/** The most one pack from this pool can be worth (different printings, Japanese cap). */
function bestPoolPack(pool: readonly { printingKey: string; language?: string | null }[], pack: { cardsPerPack: number; maxJapanese?: number | null }, values: readonly number[]) {
  const m = new Map<string, { capped: boolean; copies: number[] }>();
  pool.forEach((c, i) => { const g = m.get(c.printingKey); if (g) g.copies.push(values[i]); else m.set(c.printingKey, { capped: pack.maxJapanese != null && countsJapanese(c), copies: [values[i]] }); });
  return bestPack([...m.values()], pack.cardsPerPack, pack.maxJapanese ?? pack.cardsPerPack);
}
export const anyPack = (pool: readonly { printingKey: string; language?: string | null }[], pack: { cardsPerPack: number; maxJapanese?: number | null }) => {
  const c = packCap(pool, pack);
  return distinctPacks(copiesPerPrinting(pool), pack.cardsPerPack, c.capped, c.max) > 0n;
};

/** Shop catalog cache key prefix (forget(CATALOG_KEY) after a write that changes pools or the Card Shop). */
export const CATALOG_KEY = "store/catalog";
/** How long every visitor shares one catalog read (display only; paid actions re-read inside their transaction). */
const CATALOG_TTL_MS = 5_000;
/** Longest a copy of the site shows an older catalog while it reads the new one (display only, as above). */
const CATALOG_MAX_STALE_MS = 60_000;
/** "Hits" (Dec 5 2026): Rare and up. Recent Hits feeds and the pack page's "Rare or Better" line. */
const HIT_TIERS: ReadonlySet<string> = new Set(["Rare", "Epic", "Legendary", "Mythic"]);

/**
 * Packs (pools, odds, restock history) and Card Shop singles: the same for every visitor, so one read serves
 * everyone for a few seconds (Dec 4 2026 launch load). The returned object is shared: never mutate it.
 */
export function shopCatalog(db: PrismaClient, opts: { fresh?: boolean } = {}) {
  // Page switches (Dec 13 2026): the catalog read takes ~0.8 s. With 15 copies of the site, a copy that had no visitor
  // for 15 s (or whose own buyer just forced a re-read) made the next visitor wait for it: home, Packs and Card Shop
  // pages and /api/store/state randomly took ~1 s instead of ~0.1 s. Now the previous catalog (up to 60 s old, on an
  // idle copy only) is shown while the new read runs; a buyer's own reply (fresh) still waits for a read after the buy.
  return memo(CATALOG_KEY, { ttlMs: CATALOG_TTL_MS, maxStaleMs: CATALOG_MAX_STALE_MS, fresh: opts.fresh }, () => loadShopCatalog(db));
}

async function loadShopCatalog(db: PrismaClient) {
  // List packs (Dec 23 2026): a list on staff preview loads beside the pack's own pool, even while the pack is off.
  const listIds = listPackIds();
  // A retired pool whose pack is switched off (Wildcard, Dec 26 2026) still lends to shared-pool packs: it loads too, so the
  // cards, chances and packs left shown are the ones an opening draws from.
  const alsoIds = [...new Set([...listIds, ...retiredSources()])];
  const [loaded, { pooled, forSale }, lists] = await Promise.all([
    // Staff Test packs (inactive, staffTest) load too; storeState shows them to test accounts only.
    db.sitePack.findMany({ where: { OR: [{ active: true }, { staffTest: true }, ...(alsoIds.length ? [{ id: { in: alsoIds } }] : [])] }, orderBy: { sortOrder: "asc" } }),
    shelfCopies(db),
    Promise.all(listIds.map(async (id) => [id, await readList(db, id)] as const)).then((x) => new Map(x)),
  ]);
  const packs = loaded.filter((p) => p.active || p.staffTest);
  // Each pack once; a pack whose list is on staff preview a second time, for staff only.
  const shelf = [
    ...packs.filter((p) => !packEnded(p)).map((p) => ({ p, list: listMode(p.id) === "on", preview: false })),
    ...loaded.filter((p) => listMode(p.id) === "staff" && lists.get(p.id)).map((p) => ({ p, list: true, preview: true })),
  ].sort((a, b) => a.p.sortOrder - b.p.sortOrder);
  const [prices, restocks] = await Promise.all([pricesFor(db, [...pooled, ...forSale].map(pk)), restockHistory(db, [...packs.map((p) => p.id), ...listIds.map(listVersionId)])]);
  // Slab 360° videos for pooled slabs, so the Demo Opening spins the same video a real opening does (Dec 8 2026).
  const poolSpins = await slabSpins(db, pooled.filter((c) => c.kind === "slab")).catch(() => new Map<string, SlabSpin>());
  // Slab Invasion (Dec 14 2026): the live event, if any (cached 30 s like the other events).
  const invasion = await slabInvasion(db).catch(() => null);
  // Kinds each pack had before a live Slab Invasion, so the free spin reel matches the server's candidates (Dec 18 2026).
  const preInvasion = await slabInvasionKinds(db).catch(() => new Map<string, string[]>());
  // Box Hunt (Dec 15 2026): whole sealed booster boxes live as timed hits (one spotlight per box).
  const huntEvents = boxHuntEvents();
  const huntIds = new Set(huntEvents.map((e) => e.id));
  const noBarIds = new Set(huntEvents.filter((e) => e.bar === false).map((e) => e.id));
  const hunts = huntIds.size ? (await spotlightViews(db).catch(() => [])).filter((v) => huntIds.has(v.id) && v.state === "live") : [];

  // A limited pack set to end (Chase Pack, Dec 3 2026) leaves the shelf once its time is up.
  const packViews = shelf.map(({ p, list, preview }) => {
    // Shared-pool pack (Dec 14 2026): its own chases + every source pool still lending, as one pool.
    const blend = isBlend(p.id) ? blendState(p, loaded, pooled, (c) => c.retailBits ?? prices.get(pk(c))?.retailBits ?? 0, packsLeft) : null;
    // Same order as the draw (copy id ascending), so odds and draw count the same packs.
    const pool = list ? listedFrom(lists.get(p.id) ?? null, p.id, pooled) : blend ? blend.pool : pooled.filter((c) => c.packId === p.id).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const n = pool.length;
    const rules = list ? listTierRules(listRule(p.id, p.priceBits)) : tierRules(p.tierRules);
    const views = pool.map((c) => cardView(c, prices.get(pk(c)), c.id, rules));
    // A paused blend (EV outside the band with SITE_BLEND_PAUSE=on) shows sold out until restocks bring it back.
    // EV hard stop (Dec 16 2026): a pack over its stop shows "Restocking" (0 left) until restocks bring it back. Same check
    // the opening runs; values at the list price (p.priceBits here is before any Pack Sale).
    const worth = (c: (typeof pool)[number]) => c.retailBits ?? prices.get(pk(c))?.retailBits ?? 0;
    const stopped = !blend && n ? overHardStop(p, pool, pool.map(worth)) : null;
    const remaining = blend?.paused || stopped ? 0 : packsLeft(pool, p, worth);
    const floor = packFloor(pool, p, worth);
    const odds = remaining
      ? distinctOdds(printingGroups(pool), p.cardsPerPack, (i) => views[i].tier ?? "Unassigned", HIT_TIERS, p.maxJapanese != null ? { flags: pool.map(countsJapanese), max: p.maxJapanese } : null, floor)
      : null;
    return {
      id: p.id,
      title: p.title,
      priceBits: p.priceBits,
      cardsPerPack: p.cardsPerPack,
      // Staff Test (Dec 8 2026): switched off for customers; only test accounts see and open it.
      staffTest: preview || !p.active,
      // List pack on staff preview (Dec 23 2026): staff see this view in place of the pack's own.
      ...(preview ? { listPreview: true } : {}),
      // Welcome Pack / Free Pack Spin (Dec 18 2026): false = never lands here (Mystery Boxes, slab packs), so the reel leaves it out.
      freeSpin: freeSpinKind(p, preInvasion),
      // Mystery Box (Dec 6 2026): style "box" = gift-box art and opening; itemKinds = what one can hold; kindChance =
      // chance the item is a slab, sealed product or single (sums the same copy odds the draw uses).
      style: p.style,
      // Pack tags (Dec 9 2026): staff-picked chips; null = the storefront's default chips for this pack.
      tags: packTags(p.packTags),
      itemKinds: allowedKinds(p),
      // Booster Mystery Box (Dec 8 2026): every item is one sealed booster pack (the Madness Box also holds singles and slabs).
      boosterOnly: boosterOnly(p) && allowedKinds(p).length === 1,
      // Language cap (Dec 9 2026): at most this many Japanese items per pack (draw rule 3); demos follow it too.
      maxJapanese: p.maxJapanese ?? null,
      // Box minimum (Dec 27 2026): a pack's items add up to at least this many Cardbits (draw rule 4); demos follow it too.
      minBoxBits: p.minBoxBits ?? null,
      // A box with several items of mixed kinds (Madness Box, Dec 27 2026) shows the chance of at least one of each kind.
      kindChance: !odds ? {} : p.cardsPerPack > 1 && new Set(pool.map((c) => c.kind)).size > 1
        ? Object.fromEntries(distinctOdds(printingGroups(pool), p.cardsPerPack, (i) => pool[i].kind || "card", new Set(), p.maxJapanese != null ? { flags: pool.map(countsJapanese), max: p.maxJapanese } : null, floor).tiers)
        : kindChance(pool.map((c) => c.kind), odds.copy),
      // Slab Invasion (Dec 14 2026): graded slabs inside this card pack for the event (count + chance a pack holds one).
      slabInvasion: invasion && invasion.packIds.includes(p.id) && pool.some((c) => c.kind === "slab")
        ? { endsAt: invasion.endsAt, title: invasion.title, slabs: pool.filter((c) => c.kind === "slab").length, chance: odds ? kindChance(pool.map((c) => c.kind), odds.copy).slab ?? 0 : 0 }
        : null,
      // Permanent slabs (Dec 21 2026): graded slabs in this regular pack's pool (count + chance a pack holds one).
      slabsInside: hasPermanentSlabs(p) && pool.some((c) => c.kind === "slab")
        ? { slabs: pool.filter((c) => c.kind === "slab").length, chance: odds ? kindChance(pool.map((c) => c.kind), odds.copy).slab ?? 0 : 0 }
        : null,
      // Box Hunt (Dec 15 2026): live boxes in this pack (for the bar above the packs), latest end time, chance one is inside.
      boxHunt: (() => {
        const live = hunts.filter((h) => h.packSlug === p.id);
        if (!live.length) return null;
        const ids = new Set(live.map((h) => spotlightLock(p.id, h.id)));
        const chance = odds ? pool.reduce((t, c, i) => t + (c.restockId && ids.has(c.restockId) ? odds.copy[i] ?? 0 : 0), 0) : 0;
        return {
          endsAt: live.map((h) => h.endsAt).sort().pop()!,
          boxes: live.map((h) => ({ name: h.card.name, set: h.card.set, image: sealedCutPicture(h.card.image ?? null, h.card.kind), valueBits: h.card.valueBits })).sort((a, b) => b.valueBits - a.valueBits),
          chance,
          // Pack Chase (Dec 18 2026): the same timed event with a sealed booster PACK (Base Set) instead of whole boxes;
          // the bar and pack page then say the event's own name ("Base Set Chase") instead of "Box Hunt".
          label: live[0].label,
          // Chase shown on the product only, no bar above the packs (Dec 21 2026).
          ...(live.every((h) => noBarIds.has(h.id)) ? { bar: false } : {}),
          allBoxes: live.every((h) => isHuntBox(h.card.kind ?? null, h.card.sealedType ?? null, h.card.name)),
        };
      })(),
      // Allowed conditions (Nov 29 2026): null = this pool may include played cards (Gold, Wildcard).
      conditions: allowedConditions(p),
      cardIds: pool.map((c) => c.id),
      // Shared-pool pack: which packs' pools it draws from right now (no EV or values here; display only).
      // A retired pool (Bit and Collector after Dec 18 2026) lends but is no longer sold, so the page doesn't name it.
      // A list pack (Dec 23 2026) names the packs on sale its listed cards also sit in, and its Japanese cap.
      blend: list ? { sources: [...new Set(pool.map((c) => c.packId!))].filter((id) => id !== p.id && packs.some((x) => x.id === id && x.active && !packEnded(x))).sort(), paused: false, lending: n ? 1 : 0, ...listLanguage(p.id) } : blend ? { sources: blend.lending.filter((id) => packs.some((x) => x.id === id && x.active && !packEnded(x))), paused: blend.paused, lending: blend.lending.length, ...blendRules(p.id) } : null,
      // Packs that can still be filled with different cards; extra copies of one card wait for a restock.
      remaining,
      // Hard stop (Dec 16 2026): sold out for now because the pool is being restocked, not empty.
      restocking: !!stopped,
      remainingCards: n,
      drawModel: "distinct-printings",
      // Chance of at least one card from each tier in one pack (exact, from the same count the draw uses).
      tierChance: odds ? Object.fromEntries(odds.tiers) : {},
      // Multi-card packs (Dec 5 2026): each tier's odds for every card in the pack (sums to 1), and the chance of at
      // least one Rare or better card in one pack. The pack page shows these for Booster instead of tierChance.
      tierPerCard: odds ? Object.fromEntries(odds.perCard) : {},
      hitChance: odds ? odds.hit : 0,
      // Verified restocks: published pool versions, newest first (version 1 = starting pool).
      restocks: restocks.get(list ? listVersionId(p.id) : p.id) ?? [],
      // F11 Limited edition: badge + countdown until this date (null once it passes).
      limited: p.limitedUntil && p.limitedUntil > new Date() ? { label: p.limitedLabel || "Limited", until: p.limitedUntil.toISOString() } : null,
      // sameCard: short id shared by copies of one printing (the demo opening uses it to avoid repeats too).
      cards: views.map((v, i) => ({ ...v, ...(pool[i].kind === "slab" && poolSpins.has(slabKey(pool[i].grader, pool[i].certNumber)) ? { spin: poolSpins.get(slabKey(pool[i].grader, pool[i].certNumber)) } : {}), remaining: 1, chanceInPack: odds ? odds.copy[i] : 0, sameCard: createHash("sha256").update(pool[i].printingKey).digest("hex").slice(0, 12) })),
    };
  });

  const groups = new Map<string, { copy: SiteCopy; available: number }>();
  for (const c of forSale) {
    const k = saleKey(c);
    const g = groups.get(k);
    if (g) g.available++;
    else groups.set(k, { copy: c, available: 1 });
  }
  const singles = [...groups.entries()]
    // Tiers belong to pools only (pack pages, odds, pool contents, pack reveals), never to Shop Singles.
    .map(([k, g]) => ({ ...cardView(g.copy, prices.get(pk(g.copy)), k), tier: null, editionId: null, available: g.available }))
    .filter((c) => c.priceBits != null && c.priceBits > 0);
  return { packViews, singles };
}

/** Staff see a list pack's preview instead of the pack's own pool. */
function staffShelf<T extends { id: string }>(views: readonly T[]): T[] {
  const previewed = new Set(views.filter((v) => (v as { listPreview?: boolean }).listPreview).map((v) => v.id));
  return views.filter((v) => !previewed.has(v.id) || (v as { listPreview?: boolean }).listPreview);
}

/** A pack this customer may buy: switched on, or a Staff Test pack and they are a test account (Dec 8 2026). `list` =
 *  this buyer draws from the pack's published list (list packs, Dec 23 2026). */
export async function openablePack(tx: Pick<PrismaClient, "sitePack" | "siteEvent">, id: string | undefined, email: string | null | undefined) {
  const staff = isTestEmail(email);
  const list = drawsFromList(id, staff);
  const row = await tx.sitePack.findFirst({ where: { id: id || "", ...(list && staff ? {} : { OR: [{ active: true }, { staffTest: true }] }) } });
  if (!row || (!row.active && !staff)) return null;
  // A list on staff preview has no end date: the pack's old Limited timer belongs to its own pool.
  const pack = { ...row, list, ...(list && !row.active ? { limitedEnds: false } : {}) };
  // Pack Sale (Dec 13 2026): priceBits is what this buyer pays right now (read fresh, so the sale starts and ends on time).
  // Staff preview (Dec 16 2026): staff pay what the preview shows them.
  return withSalePrice(tx, pack, staffPreviewAt(email) ?? new Date());
}

export async function storeState(db: PrismaClient, customer: SiteCustomer | null, opts: { fresh?: boolean } = {}) {
  // fresh: right after this customer's own purchase or Sell Back, so the reply shows the pool they just changed.
  const catalog = await shopCatalog(db, { fresh: opts.fresh });
  const singles = catalog.singles;
  // Staff Test packs: test accounts (staff + company emails) only. Everyone else never sees them.
  const shown = customer && isTestEmail(customer.email) ? staffShelf(catalog.packViews) : catalog.packViews.filter((p) => !p.staffTest);
  // Pack Sale (Dec 13 2026): show the sale price (priceBits) with the normal price (listPriceBits) and the end time.
  const now = new Date();
  if (customer) await loadStaffPreviewStarts(db, now);
  const preview = staffPreviewAt(customer?.email, now); // staff preview of tonight's events (Dec 16 2026)
  const packViews = await Promise.all(
    shown.map(async (p) => {
      // Staff preview: read fresh at the preview time (the events cache stays keyed to the real time).
      const v = await withSalePrice(db, p, preview ?? now, !!preview);
      // A pack-only Double XP shows on that pack's sale tag ("5% Off + 2× XP"); site-wide events keep the site bar.
      return v.salePct ? { ...v, saleXp: preview ? Math.max(1, ...(await db.siteEvent.findMany({ where: { kind: "double_xp", startsAt: { lte: preview }, endsAt: { gt: preview }, OR: [{ packId: null }, { packId: p.id }] }, select: { multiplier: true } })).map((r) => r.multiplier)) : await eventMultiplier(db, "double_xp", now, p.id) } : v;
    }),
  );
  // Slab Invasion staff preview (Trevor, Dec 17 2026: "make the staff accounts see what tonight will look like with the
  // slab invasion"). The invasion clock only pools slabs once the event is live, so before then staff see its packs
  // flagged with the ready draft slabs split evenly across them (an estimate, marked preview) and the biggest three as art.
  if (preview) {
    const ev = await db.siteEvent.findFirst({ where: { kind: "slab_invasion", startsAt: { lte: preview }, endsAt: { gt: preview } }, orderBy: { endsAt: "desc" } }).catch(() => null);
    const ids = (ev?.packId || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (ev && ids.length) {
      const ready = await db.siteCopy.findMany({ where: { kind: "slab", status: "DRAFT", ownerId: null, orderId: null, restockId: null, demo: false, videoReadyAt: { not: null } }, orderBy: { retailBits: { sort: "desc", nulls: "last" } }, take: 500 }).catch(() => []);
      const per = Math.ceil(ready.length / ids.length);
      const pics = ready.slice(0, 3).map((c) => cardView(c, undefined, c.id).image).filter(Boolean);
      for (let i = 0; i < packViews.length; i++) {
        const p = packViews[i];
        if (ids.includes(p.id) && !p.slabInvasion && per > 0) packViews[i] = { ...p, slabInvasion: { endsAt: ev.endsAt.toISOString(), title: ev.title, slabs: per, chance: 0, preview: true, pics } } as unknown as typeof p;
      }
    }
  }
  // Pack Chase / Box Hunt staff preview (Trevor, Dec 18 2026: Base Set chase 6-8 PM CT; previews are staff-only on live):
  // up to 15 h (8 h before Dec 26 2026) before a SITE_BOX_HUNT window opens, staff see its bar above the packs with the item still in Drafts. Nothing
  // joins any pool before the start; customers see nothing until then.
  // Staff previews follow SITE_STAFF_PREVIEW (Trevor, Dec 18 2026 5:02 PM CT: "bring the staff account back to the live
  // website"): with it off, staff see exactly what customers see, including the Pack Chase and Rush bars.
  const staffEarly = !!customer && isTestEmail(customer.email) && process.env.SITE_STAFF_PREVIEW !== "off";
  if (staffEarly) {
    const soon = boxHuntEvents().filter((e) => !e.after && Date.parse(e.startsAt) > now.getTime() && Date.parse(e.startsAt) - now.getTime() <= LONG_PREVIEW_MS);
    for (const e of soon) {
      const i = packViews.findIndex((p) => p.id === e.packId);
      if (i < 0 || packViews[i].boxHunt) continue;
      const c = await db.siteCopy.findUnique({ where: { id: e.copyId } }).catch(() => null);
      if (!c) continue;
      packViews[i] = { ...packViews[i], boxHunt: {
        endsAt: e.endsAt, chance: 0, label: e.label, preview: true, startsAt: e.startsAt, ...(e.bar === false ? { bar: false } : {}),
        allBoxes: isHuntBox(c.kind, c.sealedType, c.name),
        boxes: [{ name: c.name, set: c.setName, image: c.kind === "sealed" ? (isHuntBox(c.kind, c.sealedType, c.name) ? boxPicture(c.image, c.kind, c.sealedType, c.name) : sealedCutPicture(c.image, c.kind)) : c.image, valueBits: c.retailBits ?? 0 }],
      } } as unknown as (typeof packViews)[number];
    }
  }
  // Rush bar (Gold Rush Dec 16, Crown Rush Dec 18 2026): null outside a rush window (staff see it 6 h early).
  // Staff preview before the Crown launch: the Crown pack isn't on the shelf yet, so the bar gets a bare pack stub.
  const rushPacks = [...packViews, ...(staffEarly ? [{ id: "crown" }] : [])] as { id: string; salePct?: number; saleXp?: number }[];
  const goldRush = await goldRushView(db, rushPacks, now, staffEarly).catch(() => null);
  // Top-Up Bonus banner above the packs for every visitor (Trevor, Dec 17 2026: "make a big banner for it like the other events ... with a countdown").
  // Staff preview: the event as it will be at the preview time, else the live one.
  const topupBonus = (preview ? await topupEventView(db, preview).catch(() => null) : null) ?? (await topupEventView(db, now).catch(() => null));
  // Mystery Bonus bar and the Buy window's line (Jan 3 2027); staff preview sees it early.
  const mysteryBonus = (preview ? await mysteryBonusView(db, preview).catch(() => null) : null) ?? (await mysteryBonusView(db, now).catch(() => null));
  // Double Giveaway Entries bar above the packs (Dec 17 2026); staff see an upcoming one 36 h early.
  const boost = await boostView(db, customer?.email ?? null, now).catch(() => null);
  // Today's prize picture on the Double Giveaway Entries bar (Trevor, Dec 19 2026: "should have the current giveaway").
  const prize = boost ? await boostPrize(db, now) : null;
  const giveawayBoost = boost ? { ...boost, prize: prize?.kind === "card" && prize.image ? { image: prize.image, item: prize.item ?? "card" } : null } : null;
  // Free Pack + 5% Back banner above the packs (Dec 19 2026).
  const nightDeals = await nightDealsView(db, now).catch(() => null);
  // Massive Restock banner above the packs (Dec 29 2026): new cards that are in a pack right now.
  const bigRestock = await bigRestockView(db, packViews, now).catch((e) => { console.error("[big-restock] view", (e as Error).message); return null; });
  // Stocking Stuffers bar above the packs (Dec 21 2026); staff preview sees tonight's event early.
  const stocking = (preview ? await stockingView(db, preview).catch(() => null) : null) ?? (await stockingView(db, now).catch(() => null));
  // Power Surge bar above the packs (Dec 30 2026); staff preview sees it early.
  const surge = (preview ? await surgeView(db, preview).catch(() => null) : null) ?? (await surgeView(db, now).catch(() => null));
  // Double XP / Double Sparks bar on a day without a Top-Up Bonus (Dec 30 2026).
  const doubleDay = (preview ? await doubleDayView(db, preview).catch(() => null) : null) ?? (await doubleDayView(db, now).catch(() => null));
  // Pick a Present bar above the packs (Dec 22 2026); staff preview sees tonight's event early.
  const present = (preview ? await presentView(db, preview).catch(() => null) : null) ?? (await presentView(db, now).catch(() => null));
  // Christmas Eve Golden Ticket + Sealed Pack Drop bar (Dec 24 2026); staff see it 12 h early, ticket holders until the deadline.
  // Free Pack Chance bar and each pack's odds (Dec 26 2026); staff preview sees tonight's event early.
  const freePackChance = (preview ? await freePackChanceView(db, packViews, preview).catch(() => null) : null) ?? (await freePackChanceView(db, packViews, now).catch(() => null));
  // Grail Tickets bar and each pack's odds (Jan 2 2027); staff preview sees the day early.
  const grailTickets = (preview ? await grailTicketView(db, packViews, preview).catch(() => null) : null) ?? (await grailTicketView(db, packViews, now).catch(() => null));
  const xmasEve = await xmasView(db, packViews.map((p) => ({ id: p.id, priceBits: p.priceBits })), customer?.id ?? null, preview ?? now, process.env, !!preview || (!!customer && isTestEmail(customer.email) && process.env.SITE_STAFF_PREVIEW !== "off")).catch((e) => { console.error("[xmas-eve] view", (e as Error).message); return null; });
  // New Year's Eve Party Poppers bar (Dec 31 2026); staff see it 12 h early.
  const party = await partyView(db, preview ?? now, staffEarly).catch((e) => { console.error("[nye] view", (e as Error).message); return null; });
  // Chase Frenzy bar above the packs (Trevor, Dec 23 2026): the night's timed chases by round, read from SITE_BOX_HUNT.
  // Staff preview sees the next day's bar early, with nothing live yet.
  const frenzyAt = (at: Date) => frenzyView(db, at).catch((e) => { console.error("[frenzy] view", (e as Error).message); return null; });
  const frenzy = (await frenzyAt(now)) ?? (preview ? await frenzyAt(preview) : null);
  // Today's 12 Days deal as a slim bar above the packs (Dec 21 2026), instead of in the top holiday ribbon.
  const holidayDeal = await holidayDealView(db, now).catch(() => null);
  // Pack Pass first month off bar above the packs (Trevor, Dec 21 2026: "one more banner for the pack pass discount").
  // Only for visitors who can still use it (signed out, or an account that never had a paid month and no live plan).
  const passOffEv = await liveEvent(db, "pass_discount", preview ?? now).catch(() => null);
  const passOffOk = passOffEv && (!customer || ((await firstMonthEligible(db, customer.id).catch(() => false)) && !(await activeTier(db, customer.id).catch(() => null))));
  const passDiscount = passOffEv && passOffOk ? { pct: Math.round(passOffEv.multiplier), prices: TIERS.map((t) => ({ id: t.id, name: t.name, cents: t.cents, off: discountedCents(t.cents, Math.round(passOffEv.multiplier)) })), allDay: longEvent(passOffEv), endsAt: passOffEv.endsAt.toISOString() } : null;
  // Slab tier glow (Trevor, Dec 20 2026: a soft glow of the tier color just inside each slab's white border in Top Chases,
  // so a slab's tier reads from the home page). SITE_SLAB_TIER_GLOW: "on" = everyone; "off" = nobody; unset/"staff" = test
  // accounts only (staff preview on live). CSS only; the storefront adds cb-slab-tierglow to the page when this is true.
  const glowEnv = (process.env.SITE_SLAB_TIER_GLOW || "staff").trim().toLowerCase();
  // Light slab 360° video on phones (Dec 21 2026). SITE_SLAB_LITE: "on" = everyone; "off" = nobody; unset/"staff" = test accounts.
  const liteEnv = (process.env.SITE_SLAB_LITE || "staff").trim().toLowerCase();
  const slabLite = liteEnv === "on" || (liteEnv !== "off" && !!customer && isTestEmail(customer.email));
  const slabTierGlow = glowEnv === "on" || (glowEnv !== "off" && !!customer && isTestEmail(customer.email));
  // React button on Live Pulls and Biggest Hits Today (Dec 21 2026): everyone, or staff only (pull-react.server.ts).
  const pullReact = pullReactFor(customer?.email);
  // The dark countdown in Monday Madness's place before it opens for the first time (Dec 28 2026). It says when, never what.
  const lurk = madnessTeaser(packViews.some((p) => p.id === MADNESS_ID), now);
  if (!customer) {
    return { site: true, account: null, packs: packViews, singles, lurk, goldRush, topupBonus, mysteryBonus, giveawayBoost, nightDeals, bigRestock, stocking, surge, doubleDay, freePackChance, grailTickets, present, xmasEve, party, frenzy, holidayDeal, passDiscount, slabTierGlow, slabLite, pullReact, binder: [], openings: [], wants: [], shipments: [], history: [], orders: [] };
  }
  // Three database rounds instead of a dozen one after another (launch load, Dec 4 2026): everything that only needs
  // the customer id, then what needs their openings, then one price lookup for every card shown.
  const [owned, openings, wants, ledger, shipments, balance, progress, allPacks, buybackBonus, play, freeShip, passBonus, firstShip] = await Promise.all([
    db.siteCopy.findMany({ where: { ownerId: customer.id, status: { in: ["VAULTED", "SHIP_LOCKED", "SHIPPED"] } }, orderBy: { updatedAt: "desc" } }),
    db.siteOpening.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, take: 200 }),
    db.siteWant.findMany({ where: { customerId: customer.id } }),
    db.siteLedger.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.siteShipment.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, take: 100, include: { items: true } }),
    balanceOf(db, customer.id),
    siteProgress(db, customer.id),
    // Tier ladder per opening = its pack's rules (inactive packs too, so old pulls keep their tier). Same for everyone.
    memo("store/pack-rules", { ttlMs: 30_000, maxStaleMs: 120_000 }, () => db.sitePack.findMany({ select: { id: true, tierRules: true } })),
    buybackBonusFor(db, customer.id), // Pack Pass Ultimate: +3% Cardbits on buyback offers
    playStateFor(db, customer.id),
    passFreeShip(db, customer.id),
    passBonusView(db, customer.id),
    // Free First Shipment after $25 spent (Dec 6 2026), else a Free Shipment won from Collector Milestones (claimed or
    // still waiting on Claim; Dec 18 2026: the ship page asked for the 600 fee while Rewards showed 2 waiting).
    firstShipFree(db, customer.id).catch(() => null).then(async (first) => {
      if (first?.status === "ready") return { ...first, source: "first" as const };
      const lv = await levelShipCount(db, customer.id).catch(() => 0); // Level 60+: free shipments each month (Dec 30 2026)
      if (lv > 0) return { status: "ready" as const, spentCents: first?.spentCents ?? 0, needCents: 0, source: "level" as const, count: lv };
      const n = await milestoneShipCount(db, customer.id).catch(() => 0);
      return n > 0 ? { status: "ready" as const, spentCents: first?.spentCents ?? 0, needCents: 0, source: "milestone" as const, count: n } : first;
    }),
  ]);
  // Speed pass (Dec 8 2026): the second round (offers, locks, the openings' cards) used to be eight more queries one
  // after another; they only need round one, so they run together now.
  const openingIds = openings.map((o) => o.id);
  const [firstPack, guaranteeOf, welcomeIds, firstTopup, isUnlocked, sellLocked, welcomeNeed, openingCopies, earned, sellPromo, holidayShip, welcomeBuyback, welcomeShipFee, topupEv, topupSpin] = await Promise.all([
    firstPackStatus(db, customer.id),
    firstPackByOpening(db, customer.id),
    welcomePackOn() ? welcomeOpeningIds(db, customer.id) : Promise.resolve([] as string[]),
    firstTopupOffer(db, customer.id),
    // Top-Up Lock (Dec 6 2026): features that wait for the first top-up, and Sell Back Cardbits waiting for it.
    unlocked(db, customer),
    lockedBits(db, customer.id),
    welcomePackOn() ? welcomeNeeds(db, customer.id) : Promise.resolve({ email: false, sms: false }),
    // Copies from pack openings may have been sold back since; keep the opening record intact.
    openingIds.length ? db.siteCopy.findMany({ where: { openingId: { in: openingIds } }, orderBy: { position: "asc" } }) : Promise.resolve([] as SiteCopy[]),
    openingRewards(db, customer.id, openingIds),
    sellBackPromo(db).catch(() => null),
    // Free Shipping Day (Dec 10 2026): buyers only, one free ship request per customer.
    holidayShipFor(db, customer).catch(() => null),
    // Welcome Pack auto Sell Back (Dec 9 2026): when free Welcome Pack cards sell back if the account never tops up.
    welcomeBuybackFor(db, customer).catch(() => null),
    welcomeShipFeeCopyIds(db, customer).catch(() => [] as string[]),
    (preview ? topupEventView(db, preview).then((v) => v ?? topupEventView(db, now)) : topupEventView(db, now)).catch(() => null), // Top-Up Bonus event (Dec 15 2026): +N% on every top-up while it runs
    topupSpinFor(db, customer.id, preview ?? now, preview ? previewFrom() : undefined).catch(() => ({ ready: null, offer: null })), // Free Pack Spin on a $20+ top-up (Dec 16 2026)
  ]);
  const freePackCheck = welcomePackOn() ? await freePackCheckState(db, customer.id).catch(() => null) : null;
  const [signupLocked, passInv, prices, spins, promoFresh, salePulls, milestoneBoost, roundTwo] = await Promise.all([
    // Signup Lock (Dec 6 2026): sign-up Cardbits the first top-up unlocks, shown with the +20% (only before any purchase).
    firstTopup ? signupLockedBits(db, customer).catch(() => 0) : Promise.resolve(0),
    // Pack Pass invite (Dec 7 2026): repeat buyers (2+ paid top-ups) with no Pass see the +20% first-month offer.
    firstTopup ? Promise.resolve(null) : passInvite(db, customer.id).catch(() => null),
    pricesFor(db, [...owned, ...openingCopies].map(pk)),
    // Slab Pack reveal (Dec 8 2026): slabs with a finished 360° turntable video play it; the rest spin live from photos.
    slabSpins(db, [...owned, ...openingCopies].filter((c) => c.kind === "slab")).catch(() => new Map<string, SlabSpin>()),
    // Sell Back Bonus above 100% (Dec 10 2026): cards that reached the vault after the offer started don't get it.
    freshSinceStart(db, sellPromo, owned.filter((c) => c.ownerId === customer.id && c.status === "VAULTED").map((c) => c.id)).catch(() => new Set<string>()),
    // Sale pulls (Dec 13 2026): cards from packs bought at a Pack Sale price get no Ultimate +3% or Sell Back Bonus.
    saleCopyIds(db, owned).catch(() => new Set<string>()),
    // Collector Milestones Top-Up Boost waiting for the next top-up, shown in the Buy window (Dec 18 2026).
    firstTopup ? Promise.resolve(null) : milestoneBoostOffer(db, customer.id).catch(() => null),
    // Round Two Bonus (Dec 23 2026): +1,000 on a $25+ top-up within 72 h of the first (round-two.server.ts).
    firstTopup ? Promise.resolve(null) : roundTwoOffer(db, customer, { now }).catch(() => null),
  ]);
  const dbl = await doubleOffer(db).catch(() => null); // Double Cardbits (Dec 23 2026): once it has started, every account has the $25 button
  await firstCodes(db).catch(() => []); // keeps the email code's copy in Policies, How It Works and Ask Latch current (30 s cache)
  const welcomeSet = new Set(welcomeIds);
  const welcomeReady = welcomePackOn() && (!welcomeIds.length || (process.env.CARDBIT_DRAFT_SITE === "on" && process.env.SITE_WELCOME_PACK_RETEST === "on"));
  const shipmentOf = new Map<string, string>();
  for (const s of shipments) if (s.status !== "CANCELED") for (const i of s.items) shipmentOf.set(i.copyId, s.id);
  const sealed = new Set(openings.filter((o) => o.sealed).map((o) => o.id));
  const openingPrices = prices;
  const packRules = new Map(allPacks.map((p) => [p.id, tierRules(p.tierRules)]));
  const openingPack = new Map(openings.map((o) => [o.id, o.packId]));
  const rulesFor = (c: SiteCopy) => packRules.get((c.openingId && openingPack.get(c.openingId)) || c.packId || "") ?? DEFAULT_TIERS;
  // Bonus cap = the higher of the copy's stored price and the current price, so an outdated stored price can't eat the bonus (Dec 1 2026).
  const withBonus = (v: ReturnType<typeof cardView>, current: number | null | undefined, c: SiteCopy) => {
    const salePull = salePulls.has(c.id);
    const offer = memberBuyback(v.buybackBits, salePull ? 0 : buybackBonus, Math.max(v.retailBits ?? 0, current ?? 0) || null);
    // Sell Back Bonus (Dec 6 2026): extra on cheap cards while the event runs; shown as its own line like the Pass bonus.
    const promo = salePull ? 0 : promoExtra(offer, v.retailBits, sellPromo, v.kind, { card: c, fresh: promoFresh.has(c.id) });
    const total = offer == null ? offer : offer + promo;
    // passBonusBits: how much of the offer is the Ultimate bonus, so Sell Back can show it as its own line (Trevor, Dec 1 2026).
    return total === v.buybackBits ? v : { ...v, buybackBits: total, cardbitValue: total ?? v.cardbitValue, passBonusBits: (offer ?? 0) - (v.buybackBits ?? 0), ...(promo ? { promoBonusBits: promo } : {}) };
  };
  const copyView = (c: SiteCopy, p: Prices) => ({
    ...withBonus(cardView(c, p.get(pk(c)), c.id, rulesFor(c)), p.get(pk(c))?.retailBits, c),
    ...(c.kind === "slab" && spins.has(slabKey(c.grader, c.certNumber)) ? { spin: spins.get(slabKey(c.grader, c.certNumber)) } : {}),
    physicalCopyId: singleKey(c),
    cardId: singleKey(c),
    status: c.ownerId === customer.id ? (c.status === "VAULTED" ? "held" : c.status === "SHIP_LOCKED" ? "shipping" : c.status === "SHIPPED" ? "shipped" : "returned") : "returned",
    openingId: c.openingId,
    position: c.position,
    bought: !c.openingId && !c.acquiredVia && !openingPack.has(c.orderId ?? ""), // from Buy From Cardbit (a slab can be too since Dec 31 2026)
    giveawayPrize: c.acquiredVia === "giveaway", // Daily Giveaway prize: ships free (Dec 8 2026)
    shipRequestId: shipmentOf.get(c.id) ?? null,
    at: c.updatedAt.toISOString(),
    acquiredAt: c.updatedAt.toISOString(),
  });

  return {
    site: true,
    account: { id: customer.id, name: customer.name || customer.email.split("@")[0], email: customer.email, bits: balance, frozen: Boolean(customer.frozenAt), level: progress.level, sparks: progress.sparks, play, passFreeShip: holidayShip?.state === "ready" ? { tier: "holiday", left: 1 } : freeShip, holidayShip: holidayShip ? { state: holidayShip.state } : null, firstShipFree: firstShip, passBonus, buybackBonusPct: Math.round(buybackBonus * 100), sellBackBonus: sellPromo ? { title: sellPromo.title, pct: sellPromo.pct, capBits: sellPromo.capBits, endsAt: sellPromo.endsAt, startsAt: sellPromo.startsAt ?? null, packs: sellPromo.packs ? sellPromo.packs.map((x) => x.title) : null } : null, firstPack: firstPack === "used" ? null : { status: firstPack, capBits: firstPackCap() }, firstOpens: LOOP, firstTopup: firstTopup ? { ...firstTopup, lockedBits: signupLocked + sellLocked, signupBits: signupLocked, sellBackBits: sellLocked, ...(!firstTopup.boost && hasOffer("two-pack", customer) ? { twoPackBits: twoPackBits() } : {}), ...(LOOP && hasOffer("buy-loop", customer) ? { loop: LOOP } : {}), ...(hasOffer("quick-buy", customer) ? { quick: true } : {}) } : null, roundTwo, buy25: hasOffer("round-two", customer) || !!roundTwo?.back || (!!dbl && now >= dbl.startsAt) || !!firstTopup?.boost, ...(!isUnlocked && welcomeSet.size && hasOffer("more-demos", customer) ? { moreDemos: true } : {}), ...(hasOffer("pay-ship", customer) && payShipReady() ? { payShip: true } : {}), topupLock: isUnlocked ? null : { sellBackBits: sellLocked, spins: spinLockOn() }, passInvite: passInv, welcomePack: freePackCheck === "preview" || (welcomeReady && freePackCheck === "waiting") ? { ready: false, check: true, needs: { email: false, sms: false }, hidden: !!customer.welcomeHiddenAt } : welcomeReady && !freePackCheck ? { ready: true, needs: welcomeNeed, hidden: !!customer.welcomeHiddenAt } : null, welcomeBuyback: welcomeBuyback && hasOffer("keep-card", customer) ? { ...welcomeBuyback, keep: true } : welcomeBuyback, welcomeShipFee: welcomeShipFee.length ? { copyIds: welcomeShipFee } : null, topupEvent: topupEv, milestoneBoost, topupSpin: topupSpin.ready || topupSpin.offer ? topupSpin : null },
    packs: packViews,
    singles,
    lurk,
    goldRush: goldRush ? { ...goldRush, progress: Math.min(goldRush.goal, goldRushProgress(openings, { packId: goldRush.packId, startUtc: Date.parse(goldRush.startsAt), endUtc: Date.parse(goldRush.endsAt) })) } : null,
    topupBonus,
    mysteryBonus,
    giveawayBoost,
    nightDeals,
    bigRestock,
    stocking,
    surge,
    doubleDay,
    freePackChance,
    grailTickets,
    present,
    xmasEve,
    party,
    frenzy,
    holidayDeal,
    passDiscount,
    slabTierGlow,
    pullReact,
    slabLite,
    binder: owned.filter((c) => !c.openingId || !sealed.has(c.openingId)).map((c) => ({ ...copyView(c, prices), tier: null })),
    openings: openings.map((o) => {
      // A staff reversal returns the copies to stock, so they no longer belong to this opening's owner.
      const cards = o.reversedAt ? [] : openingCopies.filter((c) => c.openingId === o.id);
      return {
        id: o.id,
        packId: o.packId,
        at: o.createdAt.toISOString(),
        createdAt: o.createdAt.toISOString(),
        sealed: o.sealed,
        reversed: Boolean(o.reversedAt), // staff reversed it: Cardbits returned, cards back in stock
        cardCount: cards.length,
        cards: o.sealed ? [] : cards.map((c) => copyView(c, openingPrices)),
        welcome: welcomeSet.has(o.id),
        free: o.priceBits === 0, // a Free Pack: its results point to the next one waiting
        rewards: o.sealed ? null : welcomeSet.has(o.id) ? { xp: 0, sparks: 0, welcome: true } : guaranteeOf.get(o.id) ? { xp: 0, sparks: 0, ...(earned.get(o.id) ?? {}), guarantee: guaranteeOf.get(o.id) } : earned.get(o.id) ?? null,
      };
    }),
    wants: wants.map((w) => w.cardKey),
    shipments: shipments.map((s) => {
      const to = s.toAddress as { city?: string; state?: string } | null;
      return {
        id: s.id,
        at: s.createdAt.toISOString(),
        status: s.status.toLowerCase(),
        destination: [to?.city, to?.state].filter(Boolean).join(", "),
        rateCents: s.feeCents,
        feeBits: s.feeBits,
        feeKind: s.feeKind,
        copyIds: s.items.map((i) => i.copyId),
        tracking: s.trackingNumber ? { number: s.trackingNumber, url: s.trackingUrl, carrier: s.carrier } : null,
        hold: (() => { const h = holdView(s); return h ? { kind: h.kind, until: h.until ? h.until.toISOString() : null } : null; })(),
      };
    }),
    history: ledger.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), label: l.note || l.kind, delta: l.delta, kind: l.kind, ref: l.ref })), // ref = copy id on BUYBACK rows (My Account sold-back total)
    orders: ledger
      .filter((l) => l.kind === "PACK" || l.kind === "SINGLE")
      .map((l) => ({ id: l.ref || l.id, at: l.createdAt.toISOString(), label: l.note || l.kind, status: "Paid", amount: -l.delta })),
  };
}

export type StoreAction = {
  action: string;
  requestId: string;
  id?: string;
  amount?: number;
  openLater?: boolean;
  copyIds?: string[];
  quantity?: number;
  /** F8 exchange: the Card Shop price the collector confirmed for the single they get. */
  price?: number;
  /** Free Welcome Pack: the spin window's browser id (one per browser, Dec 6 2026). */
  browser?: string;
};

type Result = Record<string, unknown>;

function fingerprintOf(a: StoreAction) {
  return createHash("sha256")
    .update(JSON.stringify([a.action, a.id ?? null, a.amount ?? null, a.openLater === true, a.copyIds ? [...a.copyIds].sort() : null, ...(a.quantity !== undefined ? [a.quantity] : []), ...(a.price !== undefined ? [a.price] : [])]))
    .digest("hex");
}

/** Uniform draw without replacement. */
export function drawCopies<T>(pool: T[], count: number, rand: (n: number) => number = randomInt): T[] {
  const left = pool.slice();
  const out: T[] = [];
  for (let i = 0; i < count; i++) out.push(left.splice(rand(left.length), 1)[0]);
  return out;
}

async function playGuard(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof PlayPaused || e instanceof LimitReached) throw new StoreError(e.code, e.message, 403);
    throw e;
  }
}

export async function lockKey(tx: Tx, key: string) {
  try {
    await advisoryLock(tx, key);
  } catch (e) {
    // Bounded wait (Dec 22 2026): a busy pack or account answers in seconds instead of holding a connection.
    if (e instanceof LockBusy) throw new StoreError("busy", "Lots of collectors are opening right now. Try again in a moment.", 409);
    throw e;
  }
}

export async function storeAction(db: PrismaClient, customer: SiteCustomer, a: StoreAction): Promise<Result> {
  if (!a || typeof a.action !== "string" || typeof a.requestId !== "string" || !UUID.test(a.requestId))
    throw new StoreError("invalid", "Review this action again.", 400);
  if (a.id !== undefined && (typeof a.id !== "string" || a.id.length > 300)) throw new StoreError("invalid", "Review this action again.", 400);
  const paid = ["open", "open-many", "welcome-open", "topup-spin-open", "buy", "buyback", "buyback-many", "exchange"].includes(a.action);
  if (paid && (customer.frozenAt || customer.closedAt))
    throw new StoreError("account_frozen", "This account is on hold. Contact Support@cardbit.com.", 403);
  // 18+ only: buying packs or singles needs a recorded age confirmation (sign-up checkbox or prompt).
  if ((a.action === "open" || a.action === "open-many" || a.action === "welcome-open" || a.action === "topup-spin-open" || a.action === "buy" || a.action === "exchange") && !(await ageConfirmed(db, SITE_SHOP_KEY, customer.id)))
    throw new StoreError(AGE_REQUIRED.code, AGE_REQUIRED.error, 403);
  const reqId = `${customer.id}:${a.requestId}`;
  const fingerprint = fingerprintOf(a);
  const key = `req:${reqId}`;
  // Free pack check (Dec 28 2026): the hold is written before the transaction, which the refusal rolls back.
  if (a.action === "welcome-open" && (await welcomeBlock(db, customer.id, process.env, cleanBrowserId(a.browser))) === null) await checkFreePack(db, customer);

  return storeTx(db, customer, a, reqId, fingerprint, key).catch((e) => {
    // Klaviyo R02 "Not Enough Cardbits" reminder (no-op unless Klaviyo is configured).
    if (e instanceof StoreError && e.code === "insufficient_bits")
      void noteShortfall(db, customer, a).catch((err) => console.error("[site-klaviyo] shortfall", (err as Error).message));
    throw e;
  });
}

/** Current sell-back offer for one vaulted copy this customer owns (same rules as the vault). Throws when there is none. */
export async function quoteSellBack(tx: Tx, customerId: string, id: string, bonus: number, promo: SellBackPromo | null = null) {
  const c = await tx.siteCopy.findFirst({ where: { id, ownerId: customerId } });
  if (!c) throw new StoreError("not_found", "This card could not be found in your vault.", 404);
  if (c.status !== "VAULTED") throw new StoreError("unavailable", "This copy has already been sold back or requested for shipping.");
  if (c.openingId) {
    const o = await tx.siteOpening.findUnique({ where: { id: c.openingId } });
    if (o?.sealed) throw new StoreError("not_found", "Open this pack first.", 404);
  }
  const price = (await pricesFor(tx, [pk(c)])).get(pk(c));
  const base = price?.buybackBits ?? null;
  if (!base || base <= 0) throw new StoreError("no_offer", "No current buyback offer for this copy.");
  // Sanity: an offer above the selling price is a pricing error (it would let buy + sell back mint Cardbits).
  const retailNow = c.retailBits ?? price?.retailBits ?? null;
  if (retailNow != null && base > retailNow) {
    console.error("[site] buyback offer above retail, refused", pk(c), base, retailNow);
    throw new StoreError("no_offer", "No current buyback offer for this copy.");
  }
  // Pack Pass Ultimate: +3% Cardbits on the offer (same rule the vault view shows).
  // Cap the bonus at the higher of the stored and current price (an outdated stored price must not cancel it; Dec 1 2026).
  const capAt = Math.max(c.retailBits ?? 0, price?.retailBits ?? 0) || null;
  // Sale pulls (Dec 13 2026): a copy from a pack bought at a Pack Sale price gets the normal offer only.
  const salePull = (bonus > 0 || promo) && (await saleCopyIds(tx, [c], true)).has(c.id);
  const offer = memberBuyback(base, salePull ? 0 : bonus, capAt)!;
  // Sell Back Bonus (Dec 6 2026): same rule as the vault view; credited as its own BONUS row by sellBackCopy.
  const fresh = (await freshSinceStart(tx, promo, [c.id])).has(c.id);
  const promoBits = salePull ? 0 : promoExtra(offer, retailNow, promo, c.kind, { card: c, fresh });
  return { copy: c, offer: offer + promoBits, promoBits };
}

/** lock = Locked Cardbits apply (no top-up yet, Dec 6 2026): part of the offer waits in SiteLockedBits. Returns the split. */
export async function sellBackCopy(tx: Tx, customerId: string, q: { copy: SiteCopy; offer: number; promoBits?: number }, ledgerKey: string, lock = false) {
  const c = q.copy;
  // Conditional move: a shipment request that locked this copy a moment ago wins, and nothing is credited.
  const moved = await tx.siteCopy.updateMany({
    where: { id: c.id, ownerId: customerId, status: "VAULTED" },
    // Trevor, Nov 30 2026: the card waits hidden in Draft (same slot), marked for the hourly automatic restock. That
    // run pools it where it's needed; if no pool takes it, the run lists it in the market.
    data: { status: "DRAFT", ownerId: null, orderId: null, autoRestock: true },
  });
  if (moved.count !== 1) throw new StoreError("unavailable", "This copy has already been sold back or requested for shipping.");
  const split = lock ? splitOffer(q.offer) : { now: q.offer, locked: 0 };
  // Sell Back Bonus: its extra is a separate BONUS row (promotional credit stays identifiable). The locked half is
  // taken from the whole offer as before, and the bonus (at most a third of the offer at 120%) fits in the part paid now.
  const promo = Math.max(0, Math.min(q.promoBits ?? 0, split.now));
  await applyLedger(tx, { customerId, delta: split.now - promo, kind: "BUYBACK", idempotencyKey: ledgerKey, ref: c.id, note: `Sold back ${c.title}` + (split.locked ? ` (${split.locked} Locked Until First Top-Up)` : "") });
  if (promo) await applyLedger(tx, { customerId, delta: promo, kind: "BONUS", idempotencyKey: `${ledgerKey}:sbb`, ref: c.id, note: `Sell Back Bonus: ${c.title}` });
  if (split.locked) await tx.siteLockedBits.create({ data: { customerId, bits: split.locked, source: "buyback", ref: c.id, idempotencyKey: ledgerKey } });
  await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "VAULTED", toStatus: "DRAFT", actor: `customer:${customerId}`, reason: `buyback ${q.offer} Cardbits` + (promo ? ` (incl. ${promo} Sell Back Bonus)` : "") + (split.locked ? ` (${split.locked} locked)` : "") } });
  return split;
}

/** Most packs one confirmation can buy (Trevor, Nov 30 2026: 3x / 5x / 10x buttons plus a quantity stepper).
 *  20 Booster packs = 100 cards, which is also the Sell All cap on the combined summary. */
export const MAX_PACKS_PER_ORDER = 20;

type PackRow = { id: string; title: string; priceBits: number; cardsPerPack: number; maxJapanese?: number | null; minBoxBits?: number | null; list?: boolean };

/** One paid pack: opening row, ledger debit, fair draw, copies to the vault with frozen tiers, XP and Sparks.
 *  Runs inside the caller's transaction (which holds the customer and pack locks). */
export async function openOnePack(
  tx: Tx,
  customerId: string,
  pack: PackRow,
  pool: SiteCopy[],
  openLater: boolean,
  debit: (bits: number, ref: string, note: string) => Promise<void>,
  /** Gift Packs (Dec 12 2026): the friend didn't pay, so the opener's First Pack Guarantee and holiday Cardbits Back
   *  don't apply (XP and Sparks still do). */
  opts: { gift?: boolean; at?: Date | null } = {},
) {
  const opening = await tx.siteOpening.create({
    data: { customerId, packId: pack.id, priceBits: pack.priceBits, sealed: openLater, revealedAt: openLater ? null : new Date() },
  });
  await debit(pack.priceBits, opening.id, `${pack.title}`);
  const prices = await txPrices(tx, pool.map(pk));
  const value = (c: SiteCopy) => c.retailBits ?? prices.get(pk(c))?.retailBits ?? 0;
  // The published pool version this draw comes from (records the starting pool on first use).
  const poolVersion = await currentPoolVersion(tx, pack.id);
  // List pack (Dec 23 2026): the draw comes from its published list version (plus its own pool's, for a timed event card).
  const listVersion = pack.list ? (await readList(tx, pack.id))?.version : null;
  // Shared-pool pack (Dec 14 2026): the union spans several pools, so record each one's published version too.
  const fromPacks = listVersion ? [] : [...new Set(pool.map((c) => c.packId).filter((id): id is string => !!id && id !== pack.id))].sort();
  const poolVersions = listVersion ? [{ packId: listVersionId(pack.id), version: listVersion }, { packId: pack.id, version: poolVersion }] : fromPacks.length ? [{ packId: pack.id, version: poolVersion }, ...(await Promise.all(fromPacks.map(async (id) => ({ packId: id, version: await currentPoolVersion(tx, id) }))))] : null;
  let picks: SiteCopy[];
  try {
    picks = await drawForOpening(tx, customerId, opening.id, pool, pack.cardsPerPack, poolVersions ? null : poolVersion, pack.maxJapanese != null ? { counts: countsJapanese, max: pack.maxJapanese } : null, poolVersions, pack.minBoxBits ? { value, min: pack.minBoxBits } : null);
  } catch (e) {
    if (e instanceof NoDistinctPack) throw new StoreError("sold_out", "This pack has sold out.");
    throw e;
  }
  const drawn = picks.sort((x, y) => value(x) - value(y));
  // Freeze each pull's tier now: auto tiers re-rank at restocks and daily, a pull's tier never changes.
  // The list price, not a sale price: a Pack Sale never moves a ladder pack's cutoffs.
  const packNow = await tx.sitePack.findUnique({ where: { id: pack.id }, select: { tierRules: true, priceBits: true } });
  const rulesNow = pack.list ? listTierRules(listRule(pack.id, packNow?.priceBits ?? pack.priceBits)) : tierRules(packNow?.tierRules);
  const tierOf = (c: SiteCopy) => tierFor(c.retailBits ?? prices.get(pk(c))?.retailBits ?? prices.get(pk(c))?.buybackBits ?? null, rulesNow);
  for (const [i, c] of drawn.entries()) {
    const n = await tx.siteCopy.updateMany({
      // A shared-pool pack draws copies that stay in their own pack's pool until this claim (all those locks are held).
      where: { id: c.id, status: "POOLED", packId: c.packId ?? pack.id },
      data: { status: "VAULTED", ownerId: customerId, packId: null, restockId: null, openingId: opening.id, position: i + 1, orderId: opening.id, pulledTier: tierOf(c) },
    });
    if (n.count !== 1) throw new StoreError("retry", "Packs are busy. Try again.");
    await tx.siteCopyEvent.create({ data: { copyId: c.id, fromStatus: "POOLED", toStatus: "VAULTED", actor: `customer:${customerId}`, reason: `pack opening ${opening.id}` } });
  }
  // Permanent pull record for Pulls missions (a copy's openingId moves if it's sold back and pulled again).
  await recordPulls(tx, customerId, opening.id, drawn.map((c) => ({ ...c, tier: tierOf(c) })));
  // F3 Pokédex: register the species pulled (entries are permanent; a staff reversal doesn't remove them here,
  // but syncDex never re-adds species from reversed openings).
  await registerCopies(tx, customerId, drawn.filter((c) => !c.demo));
  // XP + Sparks for a paid pack, in this transaction, keyed by opening id (demo openings never come through here).
  const pulledBuyback = drawn.reduce((sum, c) => sum + (prices.get(pk(c))?.buybackBits ?? 0), 0);
  // Power Surge (Dec 30 2026): this pack's own 2x to 10x, rolled before its XP and Sparks are paid (no-op otherwise).
  const surge = opts.gift ? null : await surgeForOpening(tx, customerId, opening.id, pack, opts.at ?? new Date());
  const rewards = await siteRewardsForOpening(tx, customerId, opening.id, pack.priceBits, pulledBuyback, pack.id, surge?.x);
  // Cardbit Club: +XP% and +Sparks% on top (no-op unless SITE_SUBSCRIPTIONS=on and the plan is paid up).
  const club = await subscriberBonusForOpening(tx, SITE_REWARDS_SHOP_KEY, customerId, opening.id, rewards, { xp: (i) => awardXp(tx, i) });
  // 12 Days of Cardbit: Bonus Cardbits Back and Mega Giveaway entries while a deal is live (no-op otherwise).
  const holiday = opts.gift ? { bitsBack: 0, megaEntries: 0 } : await holidayForOpening(tx, customerId, opening.id, pack);
  // First Pack Guarantee (Dec 5 2026): the first pack after a first purchase gets the gap back as Bonus Cardbits.
  const guarantee = opts.gift ? null : await firstPackForOpening(tx, customerId, { id: opening.id, priceBits: pack.priceBits, title: pack.title }, pulledBuyback);
  // Stocking Stuffers (Dec 21 2026): one surprise bonus per paid opening while a pack_bonus event runs (no-op otherwise).
  const stocking = opts.gift ? null : await stockingForOpening(tx, customerId, opening.id, pack, opts.at ?? new Date());
  // Free Pack Chance (Dec 26 2026): this pack may come with a Free Pack while the event runs (no-op otherwise).
  const freePack = opts.gift ? false : await freePackForOpening(tx, customerId, opening.id, pack, opts.at ?? new Date());
  // Grail Tickets (Jan 2 2027): this pack may hide a free Grail Pack, 10 in all (no-op otherwise).
  const grailTicket = opts.gift ? false : await grailTicketForOpening(tx, customerId, opening.id, pack, opts.at ?? new Date());
  // Pick a Present (Dec 22 2026): three hidden presents per paid opening; paid when the member picks one.
  const present = opts.gift || stocking ? null : await presentsForOpening(tx, customerId, opening.id, pack, opts.at ?? new Date());
  // Christmas Eve Golden Ticket + Sealed Pack Drop (Dec 24 2026): price-weighted rolls, fixed supply (no-op otherwise).
  const xmas = opts.gift ? null : await xmasForOpeningFor(tx, customerId, opening.id, pack, opts.at ?? null);
  // New Year's Eve Party Poppers (Dec 31 2026): one popper with one thing inside per paid opening (no-op otherwise).
  const popper = opts.gift ? null : await popperForOpening(tx, customerId, opening.id, pack, opts.at ?? new Date());
  return { openingId: opening.id, sealed: opening.sealed, rewards: { ...(popper ? { popper } : {}), xp: rewards.xp + club.xp, sparks: rewards.sparks + club.sparks, ...(holiday.bitsBack ? { bitsBack: holiday.bitsBack } : {}), ...(holiday.megaEntries ? { megaEntries: holiday.megaEntries } : {}), ...(guarantee ? { guarantee } : {}), ...(stocking ? { stocking } : {}), ...(surge ? { surge } : {}), ...(freePack || grailTicket ? { freePack: { state: "waiting", ...(grailTicket ? { grail: true } : {}) } } : {}), ...(present ? { present } : {}), ...(xmas ? { xmas } : {}) }, copyIds: drawn.map((c) => c.id) };
}

/** Shown while a pack's EV is over its hard stop (Dec 16 2026). */
/** Staff and company test accounts roll the Christmas Eve prizes as a preview only (no real ticket or pack moves). */
async function xmasForOpeningFor(tx: Tx, customerId: string, openingId: string, pack: { priceBits: number }, at: Date | null) {
  const c = await tx.siteCustomer.findUnique({ where: { id: customerId }, select: { email: true } });
  const staff = promoIneligibleEmail(c?.email ?? null);
  const preview = !!at && at.getTime() > Date.now() + 60_000;
  return xmasForOpening(tx, { customerId, staff, preview }, openingId, pack, at ?? new Date());
}

export const RESTOCKING_MESSAGE = "This pack is restocking. Try again in a few minutes.";
/**
 * EV hard stop (Trevor, Dec 16 2026: "it should have never gotten above the normal range"): a pack whose exact EV is more
 * than SITE_EV_HARD_STOP points over its band can't be opened (paid, multi or gift) until restocks bring it back. Checked
 * inside the opening transaction under the pack lock, before anything is charged. Shared-pool packs have their own pause.
 */
export async function assertUnderHardStop(
  tx: Tx,
  pack: Parameters<typeof overHardStop>[0] & { id: string; listPriceBits?: number; list?: boolean },
  pool: SiteCopy[],
) {
  if (isBlend(pack.id) && !pack.list) return;
  const prices = await txPrices(tx, pool.map(pk));
  const hit = overHardStop({ ...pack, priceBits: pack.listPriceBits ?? pack.priceBits }, pool, pool.map((c) => c.retailBits ?? prices.get(pk(c))?.retailBits ?? 0));
  if (!hit) return;
  console.warn(`[cardbit-site] ev hard stop ${pack.id}: exact EV ${hit.ev}% > ${hit.stop}%, openings paused`);
  throw new StoreError("restocking", RESTOCKING_MESSAGE, 409);
}

/**
 * Lock a pack and read its pool for a paid opening. A shared-pool pack (Dec 14 2026) locks itself and every source pack
 * (sorted, the same order every multi-pack lock uses) and draws from the live union; paused (SITE_BLEND_PAUSE=on and EV outside the band) = empty.
 */
/**
 * Prices for one opening transaction, read once (Dec 21 2026). The pool's prices were read again for the shared-pool rule,
 * the EV stop, the draw and then every pack of a multi-pack order: ~2,000 printings each time, with the pack locks held.
 */
const txPriceRows = new WeakMap<object, Map<string, Price | null>>();
async function txPrices(tx: Tx, keys: string[]): Promise<Prices> {
  if ("$transaction" in tx && tx.$transaction) return pricesFor(tx, keys); // the plain client, not a transaction: never kept
  let seen = txPriceRows.get(tx);
  if (!seen) txPriceRows.set(tx, (seen = new Map()));
  const want = [...new Set(keys)], missing = want.filter((k) => !seen.has(k));
  if (missing.length) {
    const rows = await pricesFor(tx, missing);
    for (const k of missing) seen.set(k, rows.get(k) ?? null);
  }
  const out: Prices = new Map();
  for (const k of want) { const p = seen.get(k); if (p) out.set(k, p); }
  return out;
}

export async function lockedPool(tx: Tx, pack: { id: string; priceBits: number; cardsPerPack: number; active?: boolean; list?: boolean }): Promise<SiteCopy[]> {
  if (pack.list) {
    // List pack (Dec 23 2026): its lock and every listed card's home pool, sorted, so no pool changes under the draw.
    // The homes come from a first read; the list and its cards are read again under the locks.
    const homes = new Set((await listedCopies(tx, pack.id)).map((c) => c.packId!));
    for (const id of [...new Set([pack.id, ...homes])].sort()) await lockKey(tx, `site-pack:${id}`);
    return (await listedCopies(tx, pack.id)).filter((c) => c.packId === pack.id || homes.has(c.packId!));
  }
  if (!isBlend(pack.id)) {
    await lockKey(tx, `site-pack:${pack.id}`);
    return pooledIn(tx, [pack.id]);
  }
  const ids = blendLockIds(pack.id);
  for (const id of ids) await lockKey(tx, `site-pack:${id}`);
  const [rows, sources] = await Promise.all([
    pooledIn(tx, ids),
    tx.sitePack.findMany({ where: { id: { in: ids.filter((id) => id !== pack.id) } } }),
  ]);
  const prices = await txPrices(tx, rows.map(pk));
  // Price list price, not the sale price: the band is about the pool, a Pack Sale is a separate decision.
  const listPrice = (await tx.sitePack.findUnique({ where: { id: pack.id }, select: { priceBits: true } }))?.priceBits ?? pack.priceBits;
  const st = blendState({ ...pack, priceBits: listPrice }, sources, rows, (c) => c.retailBits ?? prices.get(pk(c))?.retailBits ?? 0, packsLeft);
  return st.paused ? [] : st.pool;
}

/**
 * Pool for a free Welcome Pack / Free Pack Spin: singles only (never a slab) and never a Grail Escape / Box Hunt item.
 * A shared-pool pack (Crown, Sapphire, Pixel; Dec 18 2026) draws from its live union like a paid opening (every pack's
 * lock, its English-only / Japanese cap rules); any other pack locks itself and reads its own pool.
 */
async function freePool(tx: Tx, p: { id: string; priceBits: number; cardsPerPack: number; active?: boolean; list?: boolean }): Promise<SiteCopy[]> {
  if (p.list || isBlend(p.id)) {
    const escaped = (c: SiteCopy) => !!c.restockId && c.restockId.startsWith(ESCAPE_LOCK);
    return (await lockedPool(tx, p)).filter((c) => c.kind === "card" && !escaped(c));
  }
  await lockKey(tx, `site-pack:${p.id}`);
  return tx.siteCopy.findMany({ where: { packId: p.id, status: "POOLED", kind: "card", ...notEscapeLocked() }, orderBy: { id: "asc" } });
}

function storeTx(db: PrismaClient, customer: SiteCustomer, a: StoreAction, reqId: string, fingerprint: string, key: string): Promise<Result> {
  return db.$transaction(
    async (tx) => {
      await lockKey(tx, `site-customer:${customer.id}`);
      const prior = await tx.siteRequest.findUnique({ where: { id: reqId } });
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new StoreError("conflict", "This confirmation belongs to a different action.");
        return prior.result as Result;
      }
      let result: Result = {};
      // Responsible play: no pack or single purchases during a cool-off or self-exclusion.
      if (a.action === "open" || a.action === "open-many" || a.action === "welcome-open" || a.action === "topup-spin-open" || a.action === "buy" || a.action === "exchange") await playGuard(() => assertNotPaused(tx, customer.id));
      const debit = async (bits: number, kind: "PACK" | "SINGLE", ref: string, note: string, ledgerKey = key) => {
        try {
          await applyLedger(tx, { customerId: customer.id, delta: -bits, kind, idempotencyKey: ledgerKey, ref, note });
        } catch (e) {
          if (e instanceof InsufficientCardbits) throw new StoreError("insufficient_bits", "Add Cardbits before confirming this purchase.");
          throw e;
        }
      };

      // Card Shop single: claim one Active copy, then charge its price (shared by Buy and the F8 Exchange).
      const buySingle = async (singleId: string | undefined, expected: number | undefined, ledgerKey: string, note?: string) => {
        // Pools pull from Active listings too (Trevor, Nov 30 2026), so a copy staged for a restock is not for sale.
        // The id is a hash of the printing and condition, so find its copies on a light read, then load only those.
        const onSale = onSaleWhere;
        const ids = (await tx.siteCopy.findMany({ where: onSale, select: { id: true, kind: true, printingKey: true, condition: true } })).filter((c) => saleKey(c) === singleId).map((c) => c.id);
        const group = ids.length ? await tx.siteCopy.findMany({ where: { ...onSale, id: { in: ids } }, orderBy: [{ slot: "asc" }, { pocket: "asc" }] }) : [];
        if (!group.length) throw new StoreError("sold_out", "This single is no longer available.");
        // Claim one copy before charging. The claim is conditional (still Active, unstaged, unowned), so a pool
        // restock, another buyer or a shipment swap that took a copy a moment ago makes us move to the next one.
        let pick: (typeof group)[number] | null = null;
        for (const c of group) {
          const n = await tx.siteCopy.updateMany({ where: { id: c.id, status: "FOR_SALE", restockId: null, ownerId: null }, data: { status: "VAULTED", ownerId: customer.id, orderId: ledgerKey.slice(0, 190) } });
          if (n.count === 1) {
            pick = c;
            break;
          }
        }
        if (!pick) throw new StoreError("sold_out", "This single is no longer available.");
        if (!pick.demo) await registerCopies(tx, customer.id, [pick]);
        const price = pick.retailBits ?? (await pricesFor(tx, [pk(pick)])).get(pk(pick))?.retailBits ?? null;
        if (!price || price <= 0) throw new StoreError("unpriced", "Price Unavailable.");
        if (typeof expected === "number" && expected !== price) throw new StoreError("catalog_changed", "The price changed. Review it again.");
        await playGuard(() => assertWithinLimits(tx, customer.id, "spend", price));
        // Any throw from here on rolls the whole transaction back, claim included.
        await debit(price, "SINGLE", pick.id, note ?? `Purchased ${pick.title}`, ledgerKey);
        await tx.siteCopyEvent.create({ data: { copyId: pick.id, fromStatus: "FOR_SALE", toStatus: "VAULTED", actor: `customer:${customer.id}`, reason: `bought for ${price} Cardbits` } });
        return { copyId: pick.id, price };
      };
      if (a.action === "open") {
        const pack = await openablePack(tx, a.id, customer.email);
        if (!pack) throw new StoreError("not_found", "This edition is unavailable.", 404);
        if (packEnded(pack)) throw new StoreError("pack_ended", "This limited pack has ended.", 410);
        // The price the buyer saw (sent since Dec 13 2026): a Pack Sale that just started or ended asks them to review.
        if (typeof a.amount === "number" && a.amount !== pack.priceBits) throw new StoreError("catalog_changed", "The pack price changed. Review it again.");
        await playGuard(() => assertWithinLimits(tx, customer.id, "spend", pack.priceBits));
        const pool = await lockedPool(tx, pack);
        // Rule 2: every card in a pack is a different printing. A pool without enough different cards is sold out.
        if (!anyPack(pool, pack)) throw new StoreError("sold_out", "This pack has sold out.");
        await assertUnderHardStop(tx, pack, pool);
        const one = await openOnePack(tx, customer.id, pack, pool, a.openLater === true, (bits, ref, note) => debit(bits, "PACK", ref, note, key), { at: staffPreviewAt(customer.email) });
        result = { openingId: one.openingId, sealed: one.sealed, rewards: one.rewards };
      } else if (a.action === "open-many") {
        // Multi-pack buying (Trevor, Nov 30 2026): 2 to MAX_PACKS_PER_ORDER packs of one edition in one confirmation.
        // All or nothing: every pack is drawn, debited and recorded in this transaction, or none is. Each pack is its own
        // opening (one durable entitlement per paid unit) with its own ledger row, fair draw record, XP and Sparks.
        // amount = the total the collector confirmed; a changed price asks them to review again.
        const qty = a.quantity;
        if (!Number.isSafeInteger(qty) || qty! < 2 || qty! > MAX_PACKS_PER_ORDER) throw new StoreError("invalid", "Choose between 2 and " + MAX_PACKS_PER_ORDER + " packs.", 400);
        const pack = await openablePack(tx, a.id, customer.email);
        if (!pack) throw new StoreError("not_found", "This edition is unavailable.", 404);
        if (packEnded(pack)) throw new StoreError("pack_ended", "This limited pack has ended.", 410);
        const total = pack.priceBits * qty!;
        if (a.amount !== total) throw new StoreError("catalog_changed", "The pack price changed. Review the total again.");
        await playGuard(() => assertWithinLimits(tx, customer.id, "spend", total));
        let pool = await lockedPool(tx, pack);
        // Each copy's value as the draw reads it: most copies carry no price of their own, so the price list fills in.
        const prices = await txPrices(tx, pool.map(pk));
        const left = packsLeft(pool, pack, (c) => c.retailBits ?? prices.get(pk(c))?.retailBits ?? 0);
        if (left < qty!)
          throw new StoreError(left ? "short_stock" : "sold_out", left ? `Only ${left} ${left === 1 ? "pack is" : "packs are"} left. Choose ${left} or fewer.` : "This pack has sold out.", 409, { available: left });
        if (pack.priceBits > 0 && (await balanceOf(tx, customer.id)) < total) throw new StoreError("insufficient_bits", "Add Cardbits before confirming this purchase.");
        await assertUnderHardStop(tx, pack, pool);
        const openings: { openingId: string; sealed: boolean; rewards: { xp: number; sparks: number } }[] = [];
        for (let i = 0; i < qty!; i++) {
          const one = await openOnePack(tx, customer.id, pack, pool, a.openLater === true, (bits, ref, note) => debit(bits, "PACK", ref, `${note} (${i + 1} of ${qty})`, `${key}:${i + 1}`), { at: staffPreviewAt(customer.email) });
          openings.push(one);
          const taken = new Set(one.copyIds);
          pool = pool.filter((c) => !taken.has(c.id));
        }
        result = { openingIds: openings.map((o) => o.openingId), sealed: a.openLater === true, total, openings };
      } else if (a.action === "welcome-open") {
        // Free Welcome Pack (Dec 5 2026, preview): one per person, a real draw from the named pack's live pool, price 0.
        const browserId = cleanBrowserId(a.browser);
        const block = await welcomeBlock(tx, customer.id, process.env, browserId);
        if (block === "off") throw new StoreError("not_found", "This offer is unavailable.", 404);
        if (block === "signup") throw new StoreError("welcome_signup", "Join Cardbit Email News and Text Alerts to Spin for Your Free Pack.", 403);
        if (block === "used") throw new StoreError("welcome_used", "You already opened your Welcome Pack.", 409);
        if (block === "browser") throw new StoreError("welcome_used", "A Welcome Pack was already opened on this browser with another account. It’s one per person.", 409);
        if (block === "check") throw new StoreError("welcome_check", "Your Free Pack Is Getting a Quick Check. We’ll Send a Notification to Your Account When It’s Ready.", 409);
        if (block === "declined") throw new StoreError("welcome_declined", "We Couldn’t Approve a Free Pack for This Account. Questions? Email Support@cardbit.com.", 409);
        // Trevor, Dec 5 2026: a random pack from the whole lineup, averaging about $8 of card value since Dec 6
        // (pickWelcomePack). Only packs that can really be opened are candidates; if one sells out between the pick
        // and the lock, it's left out and the pick is made again over the rest (still weighted to the target).
        const skip = new Set<string>();
        let pack: (Awaited<ReturnType<typeof tx.sitePack.findFirstOrThrow>> & { list?: boolean }) | null = null;
        let pool: SiteCopy[] = [];
        for (let tries = 0; tries < 4 && !pack; tries++) {
          const picked = await pickWelcomePack(tx, process.env, undefined, skip);
          if (!picked) break;
          const row = await tx.sitePack.findFirst({ where: { id: picked, active: true } });
          if (!row) { skip.add(picked); continue; }
          const p = { ...row, list: drawsFromList(row.id, false) };
          // The free Welcome Pack never draws tonight's Grail Escape card (paid openings only, Dec 11 2026).
          const rows = await freePool(tx, p); // singles only: a free pack never draws a slab (Slab Invasion, Dec 17 2026)
          if (packEnded(p) || !anyPack(rows, p)) { skip.add(picked); continue; }
          pack = p; pool = rows;
        }
        if (!pack) throw new StoreError("sold_out", "Welcome Packs are out of stock right now. Check back soon.");
        const one = await openOnePack(tx, customer.id, { ...pack, priceBits: 0, title: "Welcome Pack: " + pack.title }, pool, false, async () => {});
        if (browserId) await tx.siteOpening.update({ where: { id: one.openingId }, data: { welcomeBrowser: browserId } });
        await startFirstHour(tx, customer); // Double Cardbits for the next hour, for the accounts that have it (Dec 30 2026)
        result = { openingId: one.openingId, sealed: false, packId: pack.id, rewards: { xp: 0, sparks: 0, welcome: true } };
      } else if (a.action === "topup-spin-open") {
        // Free Pack Spin on a $20+ top-up (Trevor, Dec 16 2026, $5 average): one per account per topup_spin event, the
        // Welcome Pack's pick and draw at the event's average, price 0, marked promo "topup-spin:<event id>".
        await lockKey(tx, `topup-spin:${customer.id}`);
        const pv = staffPreviewAt(customer.email); // staff preview (Dec 16 2026)
        const spin = await topupSpinToUse(tx, customer.id, pv ?? new Date(), pv ? previewFrom() : undefined);
        if (!spin) throw new StoreError("topup_spin_none", "No Free Pack Is Waiting on Your Account.", 409);
        const skip = new Set<string>();
        let pack: (Awaited<ReturnType<typeof tx.sitePack.findFirstOrThrow>> & { list?: boolean }) | null = null;
        let pool: SiteCopy[] = [];
        for (let tries = 0; tries < 4 && !pack; tries++) {
          // A Grail Ticket always opens its own pack; if that is out of stock the ticket waits.
          const picked = spin.packId ? (skip.has(spin.packId) ? null : spin.packId) : await pickWelcomePack(tx, process.env, undefined, skip, spin.target);
          if (!picked) break;
          const row = await tx.sitePack.findFirst({ where: { id: picked, active: true } });
          if (!row) { skip.add(picked); continue; }
          const p = { ...row, list: drawsFromList(row.id, false) };
          const rows = await freePool(tx, p); // singles only: a free pack never draws a slab (Slab Invasion, Dec 17 2026)
          if (packEnded(p) || !anyPack(rows, p)) { skip.add(picked); continue; }
          pack = p; pool = rows;
        }
        if (!pack) throw new StoreError("sold_out", spin.packId ? "Grail Packs are out of stock right now. Your Grail Ticket will wait for you. Check back soon." : "Free Packs are out of stock right now. Your free pack will wait for you. Check back soon.");
        const one = await openOnePack(tx, customer.id, { ...pack, priceBits: 0, title: "Free Pack: " + pack.title }, pool, false, async () => {});
        await tx.siteOpening.update({ where: { id: one.openingId }, data: { promo: spinPromo(spin.eventId) } });
        result = { openingId: one.openingId, sealed: false, packId: pack.id, rewards: { xp: 0, sparks: 0, topupSpin: true } };
      } else if (a.action === "reveal") {
        const o = await tx.siteOpening.findFirst({ where: { id: a.id || "", customerId: customer.id } });
        if (!o) throw new StoreError("not_found", "This pack is unavailable.", 404);
        if (o.sealed) await tx.siteOpening.update({ where: { id: o.id }, data: { sealed: false, revealedAt: new Date() } });
        // Demo packs (staff test accounts only) earn XP and Sparks at the pack's list price when revealed, so the
        // full reveal can be tested. Wipe Demo takes them back. Paid packs already earned theirs at purchase.
        if (o.demo) {
          const pack = await tx.sitePack.findUnique({ where: { id: o.packId }, select: { priceBits: true } });
          const cards = await tx.siteCopy.findMany({ where: { openingId: o.id } });
          const prices = await pricesFor(tx, cards.map(pk));
          const pulled = cards.reduce((sum, c) => sum + (prices.get(pk(c))?.buybackBits ?? 0), 0);
          if (pack) await siteRewardsForOpening(tx, customer.id, o.id, pack.priceBits, pulled, o.packId);
        }
        const guarantee = (await firstPackByOpening(tx, customer.id)).get(o.id);
        result = { openingId: o.id, rewards: { ...((await openingRewards(tx, customer.id, [o.id])).get(o.id) ?? { xp: 0, sparks: 0 }), ...(guarantee ? { guarantee } : {}) } };
      } else if (a.action === "golden-pick") {
        // Christmas Eve Golden Ticket (Dec 24 2026): a.id = the vault slab picked. One ticket per pick; first pick wins.
        try {
          result = { golden: await useTicket(tx, customer.id, a.id || "") };
        } catch (e) {
          if (e instanceof TicketError) throw new StoreError(e.code, e.message, e.code === "taken" ? 409 : 400);
          throw e;
        }
      } else if (a.action === "present-pick") {
        // Pick a Present (Dec 22 2026): amount = which present (0-2). The first pick stands; the result opens all three.
        try {
          // copyIds = the openings of a pick for several packs at once (Skip All, Presents Waiting).
          const index = typeof a.amount === "number" ? a.amount : -1;
          result = Array.isArray(a.copyIds)
            ? { presents: await pickPresents(tx, customer.id, a.copyIds, index) }
            : { openingId: a.id, present: await pickPresent(tx, customer.id, a.id || "", index) };
        } catch (e) {
          if (e instanceof PresentError) throw new StoreError(e.code, e.message, e.code === "not_found" ? 404 : 400);
          throw e;
        }
      } else if (a.action === "buy") {
        result = { copyId: (await buySingle(a.id, a.amount, key)).copyId };
      } else if (a.action === "buyback") {
        // Vault Sell Back and the per-card Sell Back on the opening results screen.
        const bonus = await buybackBonusFor(tx, customer.id);
        const q = await quoteSellBack(tx, customer.id, a.id || "", bonus, await sellBackPromo(tx, new Date(), true));
        if (a.amount !== q.offer) throw new StoreError("catalog_changed", "The Cardbits offer changed. Review the current price.");
        const split = await sellBackCopy(tx, customer.id, q, key, !(await unlocked(tx, customer)));
        result = { copyId: q.copy.id, credited: split.now, ...(split.locked ? { locked: split.locked } : {}) };
      } else if (a.action === "buyback-many") {
        // Sell All on the opening results screen and Sell Selected / Sell All in My Vault (Trevor, Nov 30): every listed copy at its own offer, all or nothing.
        // amount = the total the collector confirmed; any change in any offer asks them to review again.
        const ids = Array.isArray(a.copyIds) ? a.copyIds : [];
        if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length || ids.some((id) => typeof id !== "string" || id.length > 300))
          throw new StoreError("invalid", "Review this action again.", 400);
        const bonus = await buybackBonusFor(tx, customer.id);
        const promo = await sellBackPromo(tx, new Date(), true);
        const quotes = [];
        for (const id of ids) quotes.push(await quoteSellBack(tx, customer.id, id, bonus, promo));
        const total = quotes.reduce((sum, q) => sum + q.offer, 0);
        if (a.amount !== total) throw new StoreError("catalog_changed", "The Cardbits offer changed. Review the current price.");
        // One BUYBACK ledger row per copy (ref = copy id), so staff reversals and reports see each card.
        const lock = !(await unlocked(tx, customer));
        let lockedSum = 0;
        for (const q of quotes) lockedSum += (await sellBackCopy(tx, customer.id, q, `${key}:${q.copy.id}`, lock)).locked;
        result = { copyIds: ids, credited: total - lockedSum, ...(lockedSum ? { locked: lockedSum } : {}) };
      } else if (a.action === "exchange") {
        // F8 One-step Exchange (Trevor, Nov 30 2026): sell back vault cards and buy one Card Shop single in a single
        // confirmation, all or nothing, at the normal rates. amount = the sell-back total, price = the single's
        // price, both as the collector saw them; any change asks them to review again.
        const ids = Array.isArray(a.copyIds) ? a.copyIds : [];
        if (!ids.length || ids.length > 50 || new Set(ids).size !== ids.length || ids.some((id) => typeof id !== "string" || id.length > 300) || !a.id)
          throw new StoreError("invalid", "Review this exchange again.", 400);
        const bonus = await buybackBonusFor(tx, customer.id);
        const promo = await sellBackPromo(tx, new Date(), true);
        const quotes = [];
        for (const id of ids) quotes.push(await quoteSellBack(tx, customer.id, id, bonus, promo));
        const total = quotes.reduce((sum, q) => sum + q.offer, 0);
        if (a.amount !== total) throw new StoreError("catalog_changed", "The Cardbits offer changed. Review the current price.");
        // Locked Cardbits (Dec 6 2026): an exchange is a card-for-card swap, so the sell-back pays for the single in full;
        // only half of any Cardbits LEFT OVER after the single waits for the first top-up (it used to lock half of every
        // sale first, which made the single fail "Add Cardbits" for members with no top-up yet).
        const lockX = !(await unlocked(tx, customer));
        for (const q of quotes) await sellBackCopy(tx, customer.id, q, `${key}:sell:${q.copy.id}`, false);
        const bought = await buySingle(a.id, a.price, `${key}:buy`, "Exchange: purchased single");
        const net = total - bought.price;
        const lockedX = lockX && net > 0 ? splitOffer(net).locked : 0;
        if (lockedX) {
          await applyLedger(tx, { customerId: customer.id, delta: -lockedX, kind: "BUYBACK", idempotencyKey: `${key}:lock`, ref: bought.copyId, note: `Exchange: ${lockedX} Locked Until First Top-Up` });
          await tx.siteLockedBits.create({ data: { customerId: customer.id, bits: lockedX, source: "buyback", ref: bought.copyId, idempotencyKey: `${key}:lock` } });
        }
        result = { copyIds: ids, credited: total - lockedX, copyId: bought.copyId, charged: bought.price, net: net - lockedX, ...(lockedX ? { locked: lockedX } : {}) };
      } else if (a.action === "want-add" || a.action === "want-remove") {
        if (!a.id) throw new StoreError("invalid", "Choose a printing.", 400);
        if (a.action === "want-add")
          await tx.siteWant.upsert({ where: { customerId_cardKey: { customerId: customer.id, cardKey: a.id } }, create: { customerId: customer.id, cardKey: a.id }, update: {} });
        else await tx.siteWant.deleteMany({ where: { customerId: customer.id, cardKey: a.id } });
      } else if (a.action === "ship" || a.action === "ship-group") {
        throw new StoreError("shipping_address", "Enter a delivery address on the shipping page.", 400);
      } else {
        throw new StoreError("invalid", "This action is unavailable.", 400);
      }
      await tx.siteRequest.create({ data: { id: reqId, fingerprint, result: result as Prisma.InputJsonValue } });
      return result;
    },
    { timeout: 15_000 },
  );
}

/** Mythic announcement (Trevor, Dec 11 2026: "create a small announcement for everyone on the website when a mythic is
 *  hit"): the newest Mythic pull from a revealed, paid, non-demo, non-reversed opening in the last `minutes` minutes, or
 *  null. Same rules as Latest Hit, so the site only announces real pulls; card fields and the pack title only. */
export async function latestMythic(db: PrismaClient, minutes = 30) {
  const since = new Date(Date.now() - minutes * 60_000);
  const testIds = await testCustomerIds(db);
  const openings = await db.siteOpening.findMany({
    where: { sealed: false, demo: false, revealedAt: { gte: since }, reversedAt: null, ...(testIds.length ? { customerId: { notIn: testIds } } : {}) },
    orderBy: { revealedAt: "desc" },
    take: 500,
    select: { id: true, packId: true, revealedAt: true },
  });
  if (!openings.length) return null;
  // A pulled Grail Escape card gets its own FOUND banner (cardbit-site-drop.js), not the Mythic alert as well.
  const escapes = await recentEscapeCopyIds(db);
  const hits = await db.siteCopy.findMany({ where: { openingId: { in: openings.map((o) => o.id) }, demo: false, pulledTier: "Mythic", ...(escapes.length ? { id: { notIn: escapes } } : {}) } });
  if (!hits.length) return null;
  const order = new Map(openings.map((o, i) => [o.id, i]));
  hits.sort((a, b) => order.get(a.openingId!)! - order.get(b.openingId!)!);
  const c = hits[0], o = openings[order.get(c.openingId!)!];
  const pack = await db.sitePack.findUnique({ where: { id: o.packId }, select: { title: true, tierRules: true } });
  const prices = await pricesFor(db, [pk(c)]);
  const v = cardView(c, prices.get(pk(c)), c.id, pack ? tierRules(pack.tierRules) : DEFAULT_TIERS);
  return { id: c.id, name: v.name, set: v.set, number: v.number, image: v.image, tier: "Mythic", packId: o.packId, packName: pack?.title ?? null, at: o.revealedAt!.toISOString() };
}

/** Home page "Latest Hit" (Trevor, Dec 1 2026): the most recent Epic or Legendary pull from a revealed, paid,
 *  non-demo, non-reversed opening. Uses the tier the card had when it was pulled. Card fields only. */
export async function latestHit(db: PrismaClient) {
  const testIds = await testCustomerIds(db);
  const openings = await db.siteOpening.findMany({
    where: { sealed: false, demo: false, revealedAt: { not: null }, reversedAt: null, ...(testIds.length ? { customerId: { notIn: testIds } } : {}) },
    orderBy: { revealedAt: "desc" },
    take: 300,
    select: { id: true, packId: true, revealedAt: true },
  });
  if (!openings.length) return null;
  const hits = await db.siteCopy.findMany({
    where: { openingId: { in: openings.map((o) => o.id) }, demo: false, pulledTier: { in: ["Epic", "Legendary", "Mythic"] } },
    orderBy: { position: "asc" },
  });
  if (!hits.length) return null;
  const order = new Map(openings.map((o, i) => [o.id, i]));
  const rank = (t: string | null) => (t === "Mythic" ? 2 : t === "Legendary" ? 1 : 0);
  // Newest opening first; inside one opening the Legendary wins over an Epic.
  hits.sort((a, b) => order.get(a.openingId!)! - order.get(b.openingId!)! || rank(b.pulledTier) - rank(a.pulledTier));
  const c = hits[0], o = openings[order.get(c.openingId!)!];
  const pack = await db.sitePack.findUnique({ where: { id: o.packId }, select: { tierRules: true } });
  const prices = await pricesFor(db, [pk(c)]);
  const v = cardView(c, prices.get(pk(c)), c.id, pack ? tierRules(pack.tierRules) : DEFAULT_TIERS);
  return { id: c.id, name: v.name, set: v.set, number: v.number, condition: v.condition, image: v.image, tier: c.pulledTier, packId: o.packId, at: o.revealedAt!.toISOString() };
}

/** Home page "Biggest Hits Today" (Trevor, Dec 11 2026: "a Biggest Hits Today above the live feed"): today's most
 *  valuable pulls, best first, from revealed, paid, non-demo, non-reversed openings since midnight Central. Test and
 *  staff accounts never count (same rule as Live Pulls). Ranked by the card's Card Shop price in Cardbits (the amount
 *  Live Pulls already shows), ties go to the newer pull. Commons and Uncommons are skipped up front so the read stays
 *  small on busy days. Card fields, the pack, the anonymous collector badge (public profiles only) and the time only;
 *  never emails, real names or retail dollars. Empty list = nothing pulled yet today (the strip hides). */
/**
 * Pulls kept off Biggest Hits Today (Trevor, Dec 16 2026: one collector's booster boxes from the stripped Booster Mystery
 * Box filled the strip; keep the Destined Rivals box and the Fossil pack, hide the Pitch Black and Delta Reign boxes).
 * Display only: ownership, Live Pulls, vaults and shipments are untouched. SITE_HIDDEN_HITS = comma list of copy ids
 * (replaces the default; "off" = none).
 */
const DEFAULT_HIDDEN_HITS = "cmxp61ycp005fmd3q11p0cyci,cmxp61ye9005jmd3qy88k8u90,cmxp61xuo004zpv3rwtq09atx,cmxp61xuc004xpv3r1gdx7chg";
export function hiddenHits(env: NodeJS.ProcessEnv = process.env) {
  const raw = (env.SITE_HIDDEN_HITS ?? DEFAULT_HIDDEN_HITS).trim();
  if (raw.toLowerCase() === "off") return new Set<string>();
  return new Set(raw.split(",").map((x) => x.trim()).filter(Boolean));
}
export async function biggestHitsToday(db: PrismaClient, limit = 8, now = new Date()) {
  const take = Math.min(Math.max(Math.floor(limit) || 8, 1), 12);
  const since = centralMidnight(now);
  const testIds = await testCustomerIds(db);
  const openings = await db.siteOpening.findMany({
    where: { sealed: false, demo: false, revealedAt: { gte: since }, reversedAt: null, ...(testIds.length ? { customerId: { notIn: testIds } } : {}) },
    select: { id: true, packId: true, revealedAt: true, customerId: true },
  });
  if (!openings.length) return [];
  const byId = new Map(openings.map((o) => [o.id, o]));
  const ids = openings.map((o) => o.id);
  const copies: SiteCopy[] = [];
  // Chunked so a record day never builds one huge IN list.
  for (let i = 0; i < ids.length; i += 1000) {
    copies.push(...(await db.siteCopy.findMany({
      where: { openingId: { in: ids.slice(i, i + 1000) }, demo: false, OR: [{ pulledTier: null }, { pulledTier: { notIn: ["Common", "Uncommon"] } }] },
    })));
  }
  const hidden = hiddenHits();
  if (hidden.size) for (let i = copies.length - 1; i >= 0; i--) if (hidden.has(copies[i].id)) copies.splice(i, 1);
  if (!copies.length) return [];
  const [prices, packs] = await Promise.all([
    pricesFor(db, copies.map(pk)),
    db.sitePack.findMany({ where: { id: { in: [...new Set(openings.map((o) => o.packId))] } }, select: { id: true, title: true, tierRules: true } }),
  ]);
  const packById = new Map(packs.map((p) => [p.id, p]));
  const ranked = copies.map((c) => {
    const o = byId.get(c.openingId!)!;
    const p = packById.get(o.packId);
    const v = cardView(c, prices.get(pk(c)), c.id, p ? tierRules(p.tierRules) : DEFAULT_TIERS);
    return { c, o, v, value: v.priceBits ?? v.cardbitValue ?? 0 };
  }).filter((r) => r.value > 0 && r.v.image);
  ranked.sort((a, b) => b.value - a.value || b.o.revealedAt!.getTime() - a.o.revealedAt!.getTime());
  const top = ranked.slice(0, take);
  const [collectors, reacts] = await Promise.all([
    pullCollectors(db, top.map((r) => r.o.customerId)).catch(() => new Map<string, PullCollector>()),
    feedReactions(db, top.map((r) => ({ id: r.c.id, since: r.o.revealedAt! }))),
  ]);
  return top.map(({ c, o, v, value }) => ({
    id: c.id, name: v.name, set: v.set, number: v.number, condition: v.condition, image: v.image, kind: v.kind, tier: v.tier, value,
    packId: o.packId, packName: packById.get(o.packId)?.title ?? null, at: o.revealedAt!.toISOString(), collector: collectors.get(o.customerId) ?? null,
    reactions: reacts.get(c.id) ?? null,
  }));
}

/**
 * Staff-only layout test for a pack page's Recent Pulls (Trevor, Dec 1 2026). Builds pretend pulls from cards that
 * are in this pack's pool right now (any stock if the pool is empty), with made-up times. Writes nothing, owns
 * nothing, and every row carries demo: true so the page labels it "Demo — no purchase". Never call this for a
 * customer: api.recent only does after the staff gate.
 */
export async function demoPackPulls(db: PrismaClient, packId: string, count = 12) {
  const take = Math.min(Math.max(Math.floor(count) || 12, 1), 12);
  const pack = await db.sitePack.findUnique({ where: { id: packId }, select: { id: true, tierRules: true } });
  if (!pack) return [];
  const rules = tierRules(pack.tierRules);
  let copies = await db.siteCopy.findMany({ where: { packId, status: "POOLED", image: { not: null } }, take: 80 });
  if (!copies.length) copies = await db.siteCopy.findMany({ where: { image: { not: null }, kind: "card" }, orderBy: { updatedAt: "desc" }, take: 80 });
  if (!copies.length) return [];
  const prices = await pricesFor(db, copies.map(pk));
  const views = copies.map((c) => cardView(c, prices.get(pk(c)), c.id, rules));
  // One of each printing, spread across tiers (best first) so every tier color shows up in the layout.
  const seen = new Set<string>();
  const uniq = views.filter((v) => { const k = `${v.name}|${v.set}|${v.number}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const byTier = new Map<string, typeof uniq>();
  for (const v of uniq) { const t = v.tier || "Common"; byTier.set(t, [...(byTier.get(t) ?? []), v]); }
  const order = [...rules].sort((a, b) => b.min - a.min).map((r) => r.name);
  const picks: typeof uniq = [];
  while (picks.length < take && [...byTier.values()].some((l) => l.length)) {
    for (const t of order) { const l = byTier.get(t); if (l?.length && picks.length < take) picks.push(l.shift()!); }
    for (const [t, l] of byTier) if (!order.includes(t) && l.length && picks.length < take) picks.push(l.shift()!);
  }
  const mins = [1, 4, 9, 17, 26, 38, 55, 80, 125, 190, 300, 460];
  const now = Date.now();
  return picks.map((v, i) => ({ id: `demo-${i}`, name: v.name, set: v.set, number: v.number, condition: v.condition, image: v.image, tier: v.tier, packId, at: new Date(now - mins[i] * 60_000).toISOString(), collector: null, reactions: null, demo: true as const }));
}

/** Live Pulls feed: recent revealed, paid, non-demo pack pulls. Card fields only, no customer data. */
export async function recentPulls(db: PrismaClient, limit = 12, packId?: string, hitsOnly = false) {
  const take = Math.min(Math.max(Math.floor(limit) || 12, 1), 24);
  // hitsOnly (pack page "Recent Hits", Trevor Dec 5 2026): Rare, Epic and Legendary pulls only, from the latest 300 openings.
  const testIds = await testCustomerIds(db); // test accounts never show in Live Pulls (Dec 5 2026)
  const openings = await db.siteOpening.findMany({
    where: { sealed: false, demo: false, revealedAt: { not: null }, reversedAt: null, ...(packId ? { packId } : {}), ...(testIds.length ? { customerId: { notIn: testIds } } : {}) },
    orderBy: { revealedAt: "desc" },
    take: hitsOnly ? 300 : take,
    select: { id: true, packId: true, revealedAt: true, customerId: true },
  });
  if (!openings.length) return [];
  // Who pulled it (public profiles only; null = private, shown as an anonymous badge). Never blocks the feed.
  const collectors = await pullCollectors(db, openings.map((o) => o.customerId)).catch(() => new Map<string, PullCollector>());
  const [copies, packs] = await Promise.all([
    db.siteCopy.findMany({ where: { openingId: { in: openings.map((o) => o.id) }, demo: false }, orderBy: { position: "asc" } }),
    db.sitePack.findMany({ where: { id: { in: [...new Set(openings.map((o) => o.packId))] } }, select: { id: true, tierRules: true } }),
  ]);
  const prices = await pricesFor(db, copies.map(pk));
  const rules = new Map(packs.map((p) => [p.id, tierRules(p.tierRules)]));
  const pulls = [];
  for (const o of openings) {
    for (const c of copies.filter((x) => x.openingId === o.id)) {
      const v = cardView(c, prices.get(pk(c)), c.id, rules.get(o.packId) ?? DEFAULT_TIERS);
      if (hitsOnly && !HIT_TIERS.has(v.tier ?? "")) continue;
      // value: the card's Card Shop price in Cardbits (Dec 5 2026; was the Sell Back offer), shown on each Live Pulls row.
      pulls.push({ id: c.id, name: v.name, set: v.set, number: v.number, condition: v.condition, image: v.image, tier: v.tier, value: v.priceBits ?? v.cardbitValue, packId: o.packId, at: o.revealedAt!.toISOString(), collector: collectors.get(o.customerId) ?? null });
    }
  }
  const shown = pulls.slice(0, take);
  const reacts = await feedReactions(db, shown.map((p) => ({ id: p.id, since: new Date(p.at) })));
  return shown.map((p) => ({ ...p, reactions: reacts.get(p.id) ?? null }));
}

/** How long a big pull stays in chat, and how many of them show at once (newest first). */
const CHAT_PULLS = { mythicMinutes: 60, mythicMax: 5, bigMinutes: 10, bigMax: 6 };

/** Big pulls for the Everyone chat room (Dec 26 2026). Chat used to pick them out of the newest 24 cards of any tier, so
 *  on a busy day a Mythic left the room about two minutes after it was pulled and nobody had time to react to it. Now:
 *  Mythics from the last hour, Epics and Legendaries from the last 10 minutes. Same rules and row shape as Live Pulls
 *  (revealed, paid, non-demo, non-reversed, never test accounts), without the collector badge: chat never says who. */
export async function chatPulls(db: PrismaClient, now = new Date()) {
  const testIds = await testCustomerIds(db);
  const openings = await db.siteOpening.findMany({
    where: { sealed: false, demo: false, revealedAt: { gte: new Date(now.getTime() - CHAT_PULLS.mythicMinutes * 60_000) }, reversedAt: null, ...(testIds.length ? { customerId: { notIn: testIds } } : {}) },
    orderBy: { revealedAt: "desc" },
    take: 5000,
    select: { id: true, packId: true, revealedAt: true },
  });
  const bigSince = now.getTime() - CHAT_PULLS.bigMinutes * 60_000;
  const byId = new Map(openings.map((o) => [o.id, o]));
  // SitePull (one row per card per opening) is keyed by opening, so a busy hour stays a cheap read.
  const rows: { openingId: string; copyId: string; tier: string | null }[] = [];
  for (let i = 0; i < openings.length; i += 1000) {
    const part = openings.slice(i, i + 1000);
    const recent = part.filter((o) => o.revealedAt!.getTime() >= bigSince).map((o) => o.id);
    rows.push(...(await db.sitePull.findMany({
      where: { OR: [{ openingId: { in: part.map((o) => o.id) }, tier: "Mythic" }, ...(recent.length ? [{ openingId: { in: recent }, tier: { in: ["Epic", "Legendary"] } }] : [])] },
      select: { openingId: true, copyId: true, tier: true },
    })));
  }
  const at = (r: { openingId: string }) => byId.get(r.openingId)!.revealedAt!.getTime();
  rows.sort((a, b) => at(b) - at(a));
  // Read a few spares: a card sold back and pulled again belongs to its newest opening only.
  const mythic = rows.filter((r) => r.tier === "Mythic").slice(0, CHAT_PULLS.mythicMax * 2);
  const big = rows.filter((r) => r.tier !== "Mythic").slice(0, CHAT_PULLS.bigMax * 2);
  const picked = [...mythic, ...big];
  if (!picked.length) return [];
  const [copies, packs] = await Promise.all([
    db.siteCopy.findMany({ where: { id: { in: [...new Set(picked.map((r) => r.copyId))] }, demo: false } }),
    db.sitePack.findMany({ where: { id: { in: [...new Set(picked.map((r) => byId.get(r.openingId)!.packId))] } }, select: { id: true, tierRules: true } }),
  ]);
  const prices = await pricesFor(db, copies.map(pk));
  const rules = new Map(packs.map((p) => [p.id, tierRules(p.tierRules)]));
  const copyById = new Map(copies.map((c) => [c.id, c]));
  const show = (list: typeof picked, max: number) => list.flatMap((r) => {
    const c = copyById.get(r.copyId), o = byId.get(r.openingId)!;
    if (!c || c.openingId !== r.openingId) return [];
    const v = cardView(c, prices.get(pk(c)), c.id, rules.get(o.packId) ?? DEFAULT_TIERS);
    return [{ id: c.id, name: v.name, set: v.set, number: v.number, condition: v.condition, image: v.image, tier: v.tier, packId: o.packId, at: o.revealedAt!.toISOString() }];
  }).slice(0, max);
  const shown = [...show(mythic, CHAT_PULLS.mythicMax), ...show(big, CHAT_PULLS.bigMax)].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const reacts = await feedReactions(db, shown.map((p) => ({ id: p.id, since: new Date(p.at) })));
  return shown.map((p) => ({ ...p, reactions: reacts.get(p.id) ?? null }));
}

/** Emote reactions for feed rows (Dec 1 2026; Biggest Hits Today too since Dec 21 2026): the collector's own reaction
 *  from their results screen, plus everyone's reactions as counts. Never who reacted. A failed read shows none.
 *  `since` = when this pull was revealed: a card sold back and pulled again keeps its copy id, and the last pull's
 *  reactions must not show on the new one (Dec 26 2026). */
async function feedReactions(db: PrismaClient, pulls: { id: string; since: Date }[]) {
  const ids = pulls.map((p) => p.id), since = new Map(pulls.map((p) => [p.id, p.since]));
  const all = ids.length ? await db.sitePullReaction.findMany({ where: { copyId: { in: ids } }, select: { copyId: true, customerId: true, emote: true, art: true, owner: true, createdAt: true } }).catch(() => []) : [];
  const rows = all.filter((r) => r.createdAt >= since.get(r.copyId)!);
  const byCopy = new Map<string, typeof rows>();
  for (const r of rows) byCopy.set(r.copyId, [...(byCopy.get(r.copyId) ?? []), r]);
  return new Map([...byCopy].map(([id, list]) => {
    const own = list.find((r) => r.owner);
    return [id, { owner: own ? { emote: own.emote, art: own.art, url: emoteUrl(own.art), still: emoteStillUrl(own.art) } : null, pills: groupReactions(list.filter((r) => !r.owner)), total: list.length }] as const;
  }));
}

/** One pulled card for the Pulled Card sheet (Trevor, Dec 13 2026: tap a Live Pulls / Biggest Hits card). Only real,
 *  revealed, paid pulls (never demo, sealed, reversed or test accounts). Same shape as a Live Pulls row plus the
 *  copy's raw status/owner for the caller; never retail, never the owner's identity. */
export async function pulledCopy(db: PrismaClient, copyId: string) {
  if (!/^[a-z0-9_-]{6,60}$/i.test(copyId)) return null;
  const c = await db.siteCopy.findUnique({ where: { id: copyId } });
  if (!c || c.demo || !c.openingId) return null;
  const o = await db.siteOpening.findUnique({ where: { id: c.openingId }, select: { id: true, packId: true, revealedAt: true, customerId: true, sealed: true, demo: true, reversedAt: true } });
  if (!o || o.sealed || o.demo || o.reversedAt || !o.revealedAt) return null;
  const testIds = await testCustomerIds(db);
  if (testIds.includes(o.customerId)) return null;
  const [prices, pack, collectors] = await Promise.all([
    pricesFor(db, [pk(c)]),
    db.sitePack.findUnique({ where: { id: o.packId }, select: { title: true, tierRules: true } }),
    pullCollectors(db, [o.customerId]).catch(() => new Map()),
  ]);
  const v = cardView(c, prices.get(pk(c)), c.id, pack ? tierRules(pack.tierRules) : DEFAULT_TIERS);
  return {
    card: { id: c.id, name: v.name, set: v.set, number: v.number, condition: v.condition, image: v.image, tier: v.tier, value: v.priceBits ?? v.cardbitValue, packId: o.packId, packName: pack?.title ?? null, at: o.revealedAt.toISOString(), collector: collectors.get(o.customerId) ?? null },
    copy: c,
    pullerId: o.customerId,
  };
}
