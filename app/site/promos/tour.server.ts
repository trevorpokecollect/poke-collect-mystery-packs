// New-collector tour (Trevor, Dec 23 2026: "Maybe we should have a tutorial like in a game for new people. It should walk someone
// through opening packs, demo openings, shipping, the features of the website like the missions, spins, bitbots etc, and how
// their rewards will all unlock on their first top up. It should explain how much they get once they top up including all
// bonuses"). Drawn by public/site/js/cardbit-site-tour.js, which loads only when someone opens the tour.
//
// Who gets it by itself: SITE_TOUR accounts (buyer-offers.ts) that opened their free Welcome Pack and never paid. It opens once.
// Skip, close or finish means it never opens by itself again, on any device. Leaving halfway leaves a small "Continue Tour" button.
// Skipping it before the reward is earned leaves "Earn 500 Cardbits" in that place and a notice in the bell (Trevor, Dec 23 2026:
// "If they skip the tour, there should be a notification somewhere to earn 500 cardbits to take you back to the tour"). The
// button's × takes the button away for good; the notice stays until the reward is earned.
// Anyone with the offer can reopen it from /?tour=1.
//
// Reaching the last step earns the Tour Reward once (Trevor, Dec 23 2026: "We could do a reward, but it only unlocks on a top
// up"): tourReward() Bonus Cardbits that wait in SiteLockedBits (source "tour") and join the balance with the first top-up
// or Pack Pass month (unlock.server.ts releaseLocked). SITE_TOUR_REWARD changes the amount; 0 turns it off.
//
// The last step adds up a first top-up. quoteFirstTopup uses the same rules that credit the payment (coinflow.server.ts), and
// tour.integration.test.ts pays each amount for real and compares.
import type { Prisma, PrismaClient } from "@prisma/client";
import { DEX_SIZE, speciesOf } from "../engage/dex.server";
import { MISSIONS } from "../engage/missions.server";
import { trustpilotConfig } from "../engage/review-ask.server";
import { ratingFor } from "../engage/tp-rating.server";
import { badgeArt } from "../engage/badge-art";
import { REFERRAL_TERMS, linkedAccounts, referralFriendAmount, referralsOn } from "../engage/referrals.server";
import { topupBonusFor } from "../core/ledger.server";
import { isTestEmail } from "../core/test-accounts.server";
import { addNotice } from "../engage/notices.server";
import { FREE_SHIPPING_CARDS } from "../shipping/policy";
import { cardView, shopCatalog } from "../store/store.server";
import { chaseName, chasePicture, topChases } from "../store/top-chases";
import { packSlug } from "../seo-content.server";
import { PACK_THUMB_IDS, assetUrl } from "../shell.server";
import { fastUrl } from "../fast-assets";
import { hasOffer, LOOP, PREVIEW_SOLD_BITS, tourReward, twoPackBits } from "./buyer-offers";
import { SHIPPED_HITS } from "./hits";
import { FIRST_HOUR, HOUR_OFFER, startHour } from "./hour-offer.server";
import { firstPackCap, firstPackOn, firstPackStatus } from "./first-pack.server";
import { FIRST_SHIP_SPEND_CENTS, firstShipOn } from "./first-ship.server";

import { firstTopupConfig, firstTopupOffer, firstTopupPart, type FirstTopupOffer } from "./first-topup.server";
import { topupEventView } from "./topup-event.server";
import { promoButtonBits, topupSpinFor } from "./topup-spin.server";
import { communityAccess, unlocked } from "./unlock.server";
import { dbHitImage, liveMailDayHits } from "./mailday-auto.server";
import { heldView } from "./unlocked-window.server";
import { welcomeBuybackFor } from "./welcome-buyback.server";
import { welcomeOpeningIds, welcomePackOn } from "./welcome-pack.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;
type Customer = { id: string; email: string };

export const TOUR_STEPS = 6; // the opening screen (the 500 Cardbits) and five steps
export const TOUR_AMOUNTS = [1000, 2500, 5000] as const; // cents, and the Cardbits they buy

// ---- Progress: AppValue "site-tour:<customer id>" ----
export type TourState = { step: number; startedAt?: string; skippedAt?: string; hiddenAt?: string; doneAt?: string; buyAt?: string; laterAt?: string };
const keyOf = (customerId: string) => `site-tour:${customerId}`;
export async function tourState(db: Db, customerId: string): Promise<TourState> {
  const row = await db.appValue.findUnique({ where: { key: keyOf(customerId) } });
  try {
    const s = row ? (JSON.parse(row.value) as TourState) : null;
    return s && Number.isInteger(s.step) ? s : { step: 0 };
  } catch {
    return { step: 0 };
  }
}

export const TOUR_ACTIONS = ["start", "step", "skip", "hide", "done", "later", "buy"] as const;
export type TourAction = (typeof TOUR_ACTIONS)[number];
/** Saves where the collector is. After skip, hide, done or later ("Not Now" on the last step) the tour never opens by itself again;
 *  hide also takes its button away. */
export async function recordTour(db: Db, customerId: string, action: TourAction, step: unknown, now = new Date()) {
  const s = await tourState(db, customerId), at = now.toISOString();
  const n = Number(step);
  if (Number.isInteger(n) && n >= 0 && n < TOUR_STEPS) s.step = n;
  s.startedAt ??= at;
  if (action === "skip" || action === "hide") s.skippedAt ??= at;
  if (action === "hide") s.hiddenAt ??= at;
  if (action === "done" || action === "later") s.doneAt ??= at;
  if (action === "later") s.laterAt ??= at; // after buyAt: they closed the Buy window without paying
  if (action === "buy") { s.buyAt ??= at; s.doneAt ??= at; }
  const value = JSON.stringify(s);
  await db.appValue.upsert({ where: { key: keyOf(customerId) }, create: { key: keyOf(customerId), value }, update: { value } });
  return s;
}

/** The Tour Reward: only for an account that opened its free Welcome Pack and never paid, once ever, locked until the first top-up. */
export async function grantTourReward(db: PrismaClient, customer: Customer, env: Env = process.env) {
  const bits = tourReward(env), idempotencyKey = `tour:${customer.id}`;
  if (!bits || (await unlocked(db, customer)) || !(await welcomeOpeningIds(db, customer.id)).length) return 0;
  const { count } = await db.siteLockedBits.createMany({ data: [{ customerId: customer.id, bits, source: "tour", idempotencyKey }], skipDuplicates: true });
  if (count) await db.siteNotice.deleteMany({ where: { customerId: customer.id, dedupeKey: `${customer.id}:${REMINDER}` } }); // earned: the reminder is done
  return count ? bits : 0;
}

/** The Tour Reward this account can still earn, else 0. */
export async function tourRewardLeft(db: PrismaClient, customer: Customer, env: Env = process.env) {
  const bits = tourReward(env);
  if (!bits || (await db.siteLockedBits.findUnique({ where: { idempotencyKey: `tour:${customer.id}` }, select: { id: true } }))) return 0;
  return (await unlocked(db, customer)) || !(await welcomeOpeningIds(db, customer.id)).length ? 0 : bits;
}

/** "Not Now" on the last step, or the Buy window it opened closed without paying: what there is to come back to. The limited-time bonus this account already has (Double Cardbits, or
 *  its hour still running, the free pack's own included), else the One-Hour Bonus starts now, once ever. Null when there is nothing. */
export async function notNow(db: PrismaClient, customer: Customer, opts: { env?: Env; now?: Date } = {}) {
  const env = opts.env ?? process.env, now = opts.now ?? new Date();
  if ((await unlocked(db, customer)) || !(await welcomeOpeningIds(db, customer.id)).length) return null;
  const offer = await firstTopupOffer(db, customer.id, { env, now });
  if (!offer || offer.boost) return offer;
  // Never for someone who has ever set a limit, a cool-off or a self-exclusion for themselves.
  if (!hasOffer("hour", customer, env) || (await db.sitePlayControl.count({ where: { customerId: customer.id } })) || !(await startHour(db, customer.id, now))) return null;
  return firstTopupOffer(db, customer.id, { env, now });
}

const REMINDER = "tour-reward-left";
/** Skipped with the reward unearned: one notice in the bell, once ever, that leads back to the tour. */
export async function remindTour(db: PrismaClient, customer: Customer, env: Env = process.env) {
  const bits = await tourRewardLeft(db, customer, env), n = bits.toLocaleString("en-US");
  if (!bits) return null;
  return addNotice(db, customer.id, { kind: "tour", title: `Earn ${n} Cardbits: Finish the Tour`, body: `Finish the short tour before your first top-up and we’ll add ${n} Bonus Cardbits to it.`, href: "/?tour=1", dedupeKey: REMINDER });
}

/** What a page does by itself for an account that never paid: open the tour, show "Continue Tour" or "Earn 500 Cardbits", or nothing. */
export async function tourPrompt(db: PrismaClient, customer: Customer, env: Env = process.env): Promise<"open" | "resume" | "earn" | null> {
  if (!hasOffer("tour", customer, env) || !welcomePackOn(env)) return null;
  const s = await tourState(db, customer.id);
  if (s.doneAt || s.hiddenAt) return null;
  if (s.skippedAt) return (await tourRewardLeft(db, customer, env)) ? "earn" : null;
  if (s.startedAt) return "resume";
  return (await welcomeOpeningIds(db, customer.id)).length ? "open" : null;
}

// ---- The first top-up, added up ----
export type QuoteLine = { key: "topup" | "bonus" | "first" | "event" | "twopack" | "friend" | "welcome" | "founding" | "tour" | "locked"; label: string; bits: number };
export type QuoteRules = {
  offer: FirstTopupOffer | null;
  event: { pct: number; capBits: number | null; minDollars: number | null } | null;
  twoPack: number;
  friend: { friendPct: number; friendCapBits: number; minTopupBits: number } | null;
  held: { key: string; label: string; bits: number }[];
};
export function quoteFirstTopup(bits: number, r: QuoteRules, env: Env = process.env) {
  const e = r.event, dbl = !!r.offer?.boost && !r.offer.stacks; // Double Cardbits already counts the event, so both are one line
  let event = e && bits >= (e.minDollars ?? 0) * 100 ? Math.floor((bits * e.pct) / 100) : 0;
  if (e?.capBits) event = Math.min(event, e.capBits);
  const first = r.offer ? firstTopupPart(bits, event, r.offer, firstTopupConfig(env)) : 0;
  const lines = ([
    { key: "topup", label: "Your Top-Up", bits },
    { key: "bonus", label: "Top-Up Bonus", bits: topupBonusFor(bits) },
    { key: "first", label: dbl ? "Double Cardbits" : `First Top-Up Bonus${r.offer ? ` +${r.offer.pct}%` : ""}`, bits: dbl ? first + event : first },
    { key: "event", label: `Today’s Top-Up Bonus${e && !e.capBits ? ` +${e.pct}%` : ""}`, bits: dbl ? 0 : event },
    { key: "twopack", label: "New Collector Bonus", bits: r.offer && !r.offer.boost ? r.twoPack : 0 },
    { key: "friend", label: "Invited Friend Bonus", bits: r.friend ? referralFriendAmount(bits, r.friend) : 0 },
    ...r.held,
  ] as QuoteLine[]).filter((l) => l.bits > 0);
  return { cents: bits, bits, lines, total: lines.reduce((n, l) => n + l.bits, 0) };
}

async function friendTerms(db: PrismaClient, customerId: string) {
  if (!referralsOn()) return null;
  const r = await db.siteReferral.findUnique({ where: { refereeId: customerId } });
  if (!r || r.status !== "PENDING" || r.terms === 1) return null;
  return (await linkedAccounts(db, r.referrerId, customerId)) ? null : REFERRAL_TERMS[2];
}

/** The missions the Pokédex step shows, with what each one pays today (missions.server.ts). The first is earned with the first
 *  card that names a Pokémon, so most people have it already. */
export const TOUR_MISSIONS = ["dex-1", "dex-10", "streak-7", "first-pack"] as const;
const tourMissions = (dexCount: number) => TOUR_MISSIONS.map((id) => MISSIONS.find((m) => m.id === id)).filter((m) => !!m).map((m) => ({
  id: m.id, title: m.title, detail: m.detail.replace(/^Reach a (?=\d+-day)| in your Pokédex\.$|\.$/g, ""), xp: m.xp, sparks: m.sparks, art: badgeArt(m.id) ?? null, done: m.metric === "dex" && dexCount >= m.goal,
}));

/** Photos on the shipping picture (Trevor, Dec 23 2026): three that collectors sent in, checked by eye for names, addresses and
 *  slips. They come from Mail Day Hits, so a photo staff hide there leaves the tour too. */
export const TOUR_PHOTOS = ["cmxt6neo5005wqn3s48kbt637", "cmxxhokqo1k0uqi3rvtplqc18", "cmy0ow09e0000mw3sxzloquis"] as const;
async function tourPhotos(db: PrismaClient) {
  const live = await liveMailDayHits(db);
  return TOUR_PHOTOS.map((id) => live.find((h) => h.id === id)).filter((h) => !!h).map((h) => dbHitImage(h, 360));
}

/** SITE_TOUR_PHOTOS: big hits lead that picture instead (Trevor, Dec 26 2026: "The two with the big hits are good, do we have
 *  another one like that?"). Each file is the card cut out of a collector's Mail Day photo, without the frame and what lay around
 *  it, so it stays sharp at this size. `hit` or `shipment` is its photo on /hits: once it leaves that page it leaves the tour. */
export const TOUR_HITS: { file: string; hit?: string; shipment?: string }[] = [
  { file: "hit-charizard", shipment: "cmxbulpybeh78li3qnjl9b4qh" },
  { file: "hit-umbreon-darkrai", hit: "cmy2jbvoo003dmo3r36nm7rck" },
  { file: "hit-moltres-zapdos-articuno", hit: "cmxte5d0t00fwp73q9qc67yy7" },
];
async function tourHits(db: PrismaClient) {
  const live = await liveMailDayHits(db);
  return TOUR_HITS.filter((t) => (t.hit ? live.some((h) => h.id === t.hit) : SHIPPED_HITS.some((h) => h.shipmentId === t.shipment))).map((t) => `/site/img/tour/${t.file}.webp`);
}

/** The pack's live wrapper (the 480 px copy the home page already loaded), or null for a new pack without one. */
function packArt(id: string) {
  const slug = packSlug(id);
  try {
    return (PACK_THUMB_IDS as readonly string[]).includes(slug) ? fastUrl(`pack-${slug}.webp`) : assetUrl(`cardbit-latch-pack-${slug}.webp`);
  } catch {
    return null;
  }
}

/** Today's top chases: the biggest card still in each pack, the one its tile leads with (sealed boxes aside), biggest first. The
 *  picture says the card's own Cardbits price, the same number as everywhere else on the site, and which pack it is in (Trevor, Dec 25 2026:
 *  "show the cardbit prices of the cards not the pack"). `bits`, the pack's price, stays for pages opened before that. Fewer than three:
 *  the step shows plain packs instead. */
export const TOUR_CHASES = 6;
type PackView = Awaited<ReturnType<typeof shopCatalog>>["packViews"][number];
export function tourChases(packs: readonly PackView[]) {
  const top = topChases(packs.filter((p) => !p.staffTest).map((p) => ({ ...p, cards: p.cards.filter((c) => c.kind !== "sealed") })), 1);
  return packs.filter((p) => !p.staffTest && p.style !== "box").flatMap((p) => {
    const c = top.get(p.id)?.[0], art = packArt(p.id);
    return c?.image && art ? [{ name: chaseName(c.name), price: c.priceBits, image: chasePicture(c.image), slab: c.kind === "slab", pack: p.title, bits: p.priceBits, art }] : [];
  }).sort((a, b) => (b.price ?? 0) - (a.price ?? 0)).slice(0, TOUR_CHASES);
}

/** Everything the tour shows for this account. `preview` = a staff device drawing it as a new collector would see it. */
export async function tourData(db: PrismaClient, customer: Customer, opts: { preview?: boolean; later?: boolean; firstHourEnds?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date(), preview = !!opts.preview && isTestEmail(customer.email);
  const [open, state, held, offer, event, spin, friend, community, opened, copy, shelfNow, keep, entries, protectedPack, photos, hits] = await Promise.all([
    preview ? Promise.resolve(false) : unlocked(db, customer),
    tourState(db, customer.id),
    preview ? Promise.resolve(PREVIEW_HELD) : heldView(db, customer),
    preview ? Promise.resolve(previewOffer(opts.later ? now : null, opts.firstHourEnds)) : firstTopupOffer(db, customer.id, { now }),
    topupEventView(db, now).catch(() => null),
    topupSpinFor(db, customer.id, now).catch(() => null),
    preview ? Promise.resolve(null) : friendTerms(db, customer.id).catch(() => null),
    preview ? Promise.resolve("free" as const) : communityAccess(db, customer),
    preview ? Promise.resolve(["preview"]) : welcomeOpeningIds(db, customer.id),
    // The card from the free pack, else the newest card in the Vault.
    db.siteCopy.findFirst({ where: { ownerId: customer.id, status: "VAULTED", kind: "card" }, orderBy: { updatedAt: "desc" } }),
    shopCatalog(db).then((c) => c.packViews).catch(() => []),
    // The free pack card is bought back on a set day unless they top up (welcome-expiry.server.ts).
    preview ? Promise.resolve(true) : welcomeBuybackFor(db, customer).then(Boolean).catch(() => false),
    db.siteDexEntry.count({ where: { customerId: customer.id } }),
    preview ? Promise.resolve(firstPackOn()) : firstPackStatus(db, customer.id).then((s) => s === "on_buy"),
    tourPhotos(db),
    hasOffer("tour-photos", customer) ? tourHits(db) : Promise.resolve(null),
  ]);
  const card = copy ? cardView(copy, undefined, copy.id) : null;
  const rating = ratingFor(customer.email)?.businessUnitId;
  // The free pack's card registers when it is opened; count it here too, so the step never says 0 beside a Pokémon card.
  const species = copy ? speciesOf(copy.name)[0] ?? null : null, dexCount = Math.max(entries, species ? 1 : 0);
  const byPrice = shelfNow.filter((p) => !p.staffTest && p.remaining > 0 && p.style !== "box").sort((a, b) => a.priceBits - b.priceBits);
  const shelf = byPrice.map((p) => ({ id: p.id, slug: packSlug(p.id), title: p.title, bits: p.priceBits, art: packArt(p.id) })).filter((p) => p.art);
  // The quotes sit on the last step, and reaching it earns the reward, so it counts before it is saved too.
  const tour = held.lines.find((l) => l.key === "tour"), reward = open || !(preview || opened.length) ? 0 : tour?.bits ?? tourReward();
  const waiting = reward && !tour ? [...held.lines, { key: "tour", label: "Tour Reward", bits: reward }] : held.lines;
  const second = open ? null : promoButtonBits(spin?.offer?.minDollars); // a $35 Free Pack event's button stands in for $25, like in the Buy window
  const rules: QuoteRules = { offer, event, twoPack: hasOffer("two-pack", customer) && !preview ? twoPackBits() : 0, friend, held: waiting };
  return {
    step: state.step,
    ended: !!state.doneAt || (!!state.skippedAt && !!tour), // skipped with the reward unearned: it goes on where they left
    ...(preview ? { preview: true } : {}),
    unlocked: open,
    openedFree: opened.length > 0,
    card: card?.image ? { name: card.name, image: card.image, tier: card.tier } : null,
    keepCard: keep,
    packs: shelf,
    chases: tourChases(shelfNow),
    rewardBits: reward || null,
    ...(tour ? { earned: true } : {}), // the Tour Reward is already waiting: nothing offers it again
    loop: LOOP,
    guaranteeBits: protectedPack ? firstPackCap() : null,
    chat: community !== "locked",
    ship: { freeCards: FREE_SHIPPING_CARDS, freeAfterCents: firstShipOn() ? FIRST_SHIP_SPEND_CENTS : null, photos, ...(hits ? { hits, reviewsUrl: trustpilotConfig().profileUrl, ...(rating ? { rating } : {}) } : {}) },
    dex: { card: species, count: dexCount, size: DEX_SIZE, missions: tourMissions(dexCount) },
    rewards: held.rewards,
    offer: offer ? { pct: offer.pct, boost: !!offer.boost, capBits: offer.capBits, endsAt: offer.endsAt, ...(offer.boost ? { basePct: offer.basePct } : {}), ...(offer.stacks ? { stacks: true } : {}) } : null,
    freePack: spin?.offer ? { minDollars: spin.offer.minDollars, endsAt: spin.offer.endsAt } : null,
    quotes: open ? [] : TOUR_AMOUNTS.map((b) => quoteFirstTopup(b === 2500 && second ? second : b, rules)),
    ...(!open && hasOffer("tour-ten", customer) ? { startCents: TOUR_AMOUNTS[0] } : second ? { startCents: second } : {}), // the amount the last step opens on (else $25)
  };
}
export type TourData = Awaited<ReturnType<typeof tourData>>;

// Staff preview: a new account right after its free pack, the same one buyer-offers.ts previewOffers draws in the Buy window.
const previewOffer = (hourFrom: Date | null, firstHourEnds?: string | null): FirstTopupOffer =>
  firstHourEnds
    ? { pct: FIRST_HOUR.pct, capBits: FIRST_HOUR.capBits, endsAt: firstHourEnds, boost: true, basePct: firstTopupConfig().pct }
    : hourFrom
    ? { pct: HOUR_OFFER.pct, capBits: HOUR_OFFER.capBits, endsAt: new Date(hourFrom.getTime() + HOUR_OFFER.minutes * 60_000).toISOString(), boost: true, stacks: true, basePct: firstTopupConfig().pct }
    : { pct: firstTopupConfig().pct, capBits: null, endsAt: null };
const PREVIEW_HELD = {
  lines: [{ key: "welcome", label: "Sign-Up Rewards", bits: 500 }, { key: "locked", label: "Locked Cardbits From Sell Back", bits: PREVIEW_SOLD_BITS }],
  rewards: {
    count: 3, xp: 25, sparks: 50,
    items: [["want-1", "Wishful"], ["username", "Name Tag"], ["icon", "New Look"]].map(([id, title]) => ({ id, title, badge: title, art: `/site/img/badges/${id}.webp` })),
  },
};
