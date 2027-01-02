// Green RGB Mew Giveaway engine (Trevor, Dec 23 2026: "Hold it for the giveaway"; Dec 21: the giveaway has to generate
// sales because the card is expensive). One card, one drawing, on the same engine as the Daily and Mega Giveaways
// (committed seed, stored snapshot, staff never win) under its own shop key, so it stays a separate promotion with one
// prize (Official Rules G). Switch, dates and rates: mew-mode.ts. The card itself is held by prize-hold.server.ts.
//
// Entries: purchased Cardbits (never bonus Cardbits, gift cards or sold-back credit), one free tap a day with a bonus on
// every 7th, a friend's first top-up, text alerts, a linked Discord account, the optional Whatnot step, and postcards. The free tap is stored in
// SiteAdventClaim under its own event id (door = days since the start), which already keeps one claim per collector per day
// and the connection key for the household limit.
//
// The drawing picks a winner and MEW_BACKUPS backups. Nothing is awarded by itself: staff confirm the winner's identity and
// tax form first, then awardMew moves the held card into that Vault (ships free), or nextMewWinner moves on to a backup.
import type { Prisma, PrismaClient, SiteCustomer } from "@prisma/client";
import { advisoryLock } from "../core/lock-wait.server";
import { onceAcrossCopies } from "../core/lease.server";
import { isTestEmail } from "../core/test-accounts.server";
import { assertNotExcluded } from "../play/limits.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { cardbitDay } from "../../lib/cardbit-levels";
import { spinIpKey } from "../../lib/cardbit-spinner.server";
import { lockDesk, post, sha, whatnotNameFor } from "../../giveaway/entries.server";
import { drawWinners, newSeed, snapshotHash } from "../../giveaway/draw";
import { giveawayRegionOk, paidEntries } from "../../giveaway/rules";
import { SITE_GIVEAWAY_SHOP } from "../../giveaway/site-rates.server";
import { addNotice } from "../engage/notices.server";
import { referralCode, referralsOn } from "../engage/referrals.server";
import { copyValues } from "../rewards/spin-pools.server";
import { tierFor, tierRules } from "../store/tiers";
import { giveawayTwin, noteTwin } from "./giveaway-twins.server";
import { MEGA_SHOP } from "./holiday.server";
import { MEW_PRIZE_COPY } from "./prize-hold.server";
import { smsJoined } from "./sms-consent";
import { openedInvite } from "./whatnot-step.server";
import { MEW_BACKUPS, MEW_BAR_ENDS_UTC, MEW_CLOSES_UTC, MEW_DAILY, MEW_DAY, MEW_DRAW_UTC, MEW_FIRST_DAY, MEW_FRIEND, MEW_FRIEND_MAX, MEW_FRIEND_MIN, MEW_LAST_DAY, MEW_MAIL_IN, MEW_ONCE, MEW_OPENS_UTC, MEW_PER_100, MEW_WEEK_BONUS, MEW_WEEK_DAYS, MEW_WHATNOT, MEW_DOUBLE_HOURS, doubleAll, doubleNote, freeBoost, mailFreeBoost, mewBoost, mewBoostEnds, mewLive, mewMailBoost, mewMode, mewPhase, mewPreviewCookie, mewPublic, mewPushMode, mewWhatnotMode, mewWhatnotOn } from "./mew-mode";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const MEW_SHOP = "cardbit-site-mew";
export const MEW_EVENT = "mew-2027";
export const MEW_ACCOUNTS_PER_IP = 3;
const TWIN = "Only one account per person can enter. This account is linked to another Cardbit account, so please enter from that one. Think this is a mistake? Email Support@cardbit.com.";
const ROUND = { shop_day: { shop: MEW_SHOP, day: MEW_DAY } };
const personKey = (customerId: string) => ({ shop_customerId: { shop: MEW_SHOP, customerId } });

export class MewError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "MewError";
  }
}

/** A problem with the Whatnot username, shown next to its box. */
export class MewWhatnotNameError extends MewError {}

const dayIndex = (day: string) => Math.round((Date.parse(day) - Date.parse(MEW_FIRST_DAY)) / 86_400_000);

async function mewRound(tx: Tx) {
  const seed = newSeed();
  return tx.cardbitGiveawayRound.upsert({
    where: ROUND,
    update: {},
    create: { shop: MEW_SHOP, day: MEW_DAY, opensAt: new Date(MEW_OPENS_UTC), closesAt: new Date(MEW_CLOSES_UTC), seed, commitment: sha(seed), prizeKind: "card", prizeCopyId: MEW_PRIZE_COPY },
  });
}

/** The Mew entrant row. Someone who already gave their state and age to the Daily or Mega Giveaway doesn't answer again. */
async function ensurePerson(tx: Tx, customerId: string) {
  const mine = await tx.cardbitGiveawayPerson.findUnique({ where: personKey(customerId) });
  if (mine) return mine;
  const known = (await tx.cardbitGiveawayPerson.findMany({ where: { customerId, shop: { in: [SITE_GIVEAWAY_SHOP, MEGA_SHOP] } } })).find((p) => giveawayRegionOk(p.region));
  if (!known) return null;
  return tx.cardbitGiveawayPerson.create({ data: { shop: MEW_SHOP, customerId, region: known.region, ageConfirmedAt: known.ageConfirmedAt, held: known.held } });
}

/** 10 entries per 100 purchased Cardbits (base top-up only). Runs inside the payment's own transaction. */
export async function mewFundEntries(tx: Tx, customerId: string, topupId: string, paidBits: number, now = new Date()) {
  const base = paidEntries(paidBits) * MEW_PER_100;
  if (!base || !mewLive(now.getTime())) return;
  await lockDesk(tx, MEW_SHOP);
  await mewRound(tx);
  await ensurePerson(tx, customerId);
  const x = mewBoost(cardbitDay(now), now.getTime());
  await post(tx, { day: MEW_DAY, customerId, key: "fund:" + topupId, kind: "purchase", entries: base * x, ...(x > 1 ? { note: `Double Entry Day x${x}` } : {}) }, MEW_SHOP);
}

/**
 * The inviter's entries for a friend's first top-up. Call right after awardReferralFriend, only when it paid: that already
 * checked the first purchase and that the two accounts don't share a connection, device or card.
 * The Official Rules need a first top-up of $20 or more, above the invite bonus's own $10 minimum.
 */
export async function mewFriendEntries(tx: Tx, topup: { id: string; customerId: string; baseBits: number }, now = new Date()) {
  if (!mewLive(now.getTime()) || topup.baseBits < MEW_FRIEND_MIN) return;
  const referral = await tx.siteReferral.findUnique({ where: { refereeId: topup.customerId }, select: { referrerId: true } });
  if (!referral) return;
  const customerId = referral.referrerId;
  await lockDesk(tx, MEW_SHOP);
  await mewRound(tx);
  if ((await tx.cardbitGiveawayEvent.count({ where: { shop: MEW_SHOP, customerId, kind: "friend", voided: false } })) >= MEW_FRIEND_MAX) return;
  await ensurePerson(tx, customerId);
  const x = freeBoost(now.getTime()), entries = MEW_FRIEND * x;
  await post(tx, { day: MEW_DAY, customerId, key: "friend:" + topup.id, kind: "friend", entries, ...doubleNote(x, `Friend ${topup.customerId}`) }, MEW_SHOP);
  await addNotice(tx, customerId, { kind: "giveaway", title: `+${entries.toLocaleString("en-US")} Mew Giveaway Entries`, body: "A friend you invited made their first top-up.", href: "/mew", dedupeKey: `mew-2027-friend-${topup.id}` });
}

/** A refunded or charged-back top-up loses its entries, and so does the friend who invited that collector. After the drawing
 *  the stored snapshot stays as drawn, and staff see the change in the audit list before the card is released. */
export async function voidMewFundEntries(tx: Tx, topupId: string) {
  const events = await tx.cardbitGiveawayEvent.findMany({ where: { shop: MEW_SHOP, key: { in: ["fund:" + topupId, "friend:" + topupId] }, voided: false } });
  if (!events.length) return;
  await lockDesk(tx, MEW_SHOP);
  await tx.cardbitGiveawayEvent.updateMany({ where: { id: { in: events.map((e) => e.id) } }, data: { voided: true } });
  if ((await tx.cardbitGiveawayRound.findUnique({ where: ROUND }))?.closedAt)
    await tx.cardbitGiveawayAudit.createMany({ data: events.map((e) => ({ shop: MEW_SHOP, actor: "payment-review", action: "closed-draw-funding-review", detail: `${e.customerId} ${e.key}` })) });
}

/** Top-ups credited inside the double hours by a copy of the site that didn't know them yet (they started before the update
 *  finished) get their second half here. The note marks a doubled row, so running this again changes nothing. */
export async function mewDoubleCatchUp(db: PrismaClient, now = new Date()) {
  let fixed = 0;
  for (const w of MEW_DOUBLE_HOURS) {
    if (w.all || now.getTime() < w.from || now.getTime() > w.to + 3_600_000) continue; // all: doubleAllCatchUp
    fixed += await db.$transaction(async (tx) => {
      await lockDesk(tx, MEW_SHOP);
      const { count } = await tx.cardbitGiveawayEvent.updateMany({
        where: { shop: MEW_SHOP, kind: "purchase", key: { startsWith: "fund:" }, note: null, postedAt: { gte: new Date(w.from), lt: new Date(w.to) } },
        data: { entries: { multiply: 2 }, note: "Double Entry Day x2" },
      });
      return count;
    });
  }
  return fixed;
}

/** The same for the hours when every action counts twice, in both giveaways. Closed drawings are left alone. */
export async function doubleAllCatchUp(db: PrismaClient, now = new Date()) {
  let fixed = 0;
  for (const w of MEW_DOUBLE_HOURS) {
    if (!w.all || now.getTime() < w.from || now.getTime() > w.to + 3_600_000) continue;
    for (const shop of [MEW_SHOP, SITE_GIVEAWAY_SHOP])
      fixed += await db.$transaction(async (tx) => {
        await lockDesk(tx, shop);
        const open = (await tx.cardbitGiveawayRound.findMany({ where: { shop, closedAt: null, closesAt: { gt: new Date(w.from) } }, select: { day: true } })).map((x) => x.day);
        const rows = await tx.cardbitGiveawayEvent.findMany({
          where: { shop, day: { in: open }, kind: { in: ["purchase", "daily", "week", "friend", "texts", "whatnot", "facebook", "instagram", "discord", "share"] }, actor: null, postedAt: { gte: new Date(w.from), lt: new Date(w.to) }, OR: [{ note: null }, { NOT: { note: { contains: "Double " } } }] },
          select: { id: true, entries: true, note: true },
        });
        for (const e of rows) await tx.cardbitGiveawayEvent.update({ where: { id: e.id }, data: { entries: e.entries * 2, ...doubleNote(2, e.note ?? undefined) } });
        return rows.length;
      }, { timeout: 30_000 });
  }
  return fixed;
}

/** Entries one credited top-up added, for the "Cardbits Added" screen (0 when the giveaway isn't running). */
export async function mewTopupEntries(db: Db, topupId: string) {
  if (!mewPublic()) return 0;
  const event = await db.cardbitGiveawayEvent.findUnique({ where: { shop_key: { shop: MEW_SHOP, key: "fund:" + topupId } }, select: { entries: true, voided: true } });
  return event && !event.voided ? event.entries : 0;
}

type Entrant = Pick<SiteCustomer, "id" | "frozenAt" | "closedAt">;

/** The checks every free way to earn entries shares. */
async function checkEntrant(db: PrismaClient, customer: Entrant, now: Date) {
  if (!mewLive(now.getTime())) throw new MewError(mewPhase(now.getTime()) === "soon" ? "The Mew Giveaway isn't open yet." : "Entries for the Mew Giveaway are closed.");
  if (customer.frozenAt || customer.closedAt) throw new MewError("This account can't enter right now. Email Support@cardbit.com.", 403);
  await assertNotExcluded(db, customer.id, now); // a cool-off keeps free entries; self-exclusion pauses them
  const twin = await giveawayTwin(db, customer.id, process.env, now);
  if (twin) {
    await noteTwin(db, customer.id, twin, now);
    throw new MewError(TWIN, 403);
  }
}
const HELD = "Your entries are under review. Email Support@cardbit.com.";

/**
 * Today's free entries, plus the bonus on every 7th claim. The first tap also joins the drawing: it asks for the US state and 18+ unless the Daily or Mega
 * Giveaway already has them. A second tap (refresh, double tap, another tab) returns the stored claim and adds nothing.
 */
export async function claimMew(db: PrismaClient, customer: Entrant, input: { region?: unknown; adult?: unknown } = {}, opts: { ip?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date(), customerId = customer.id;
  await checkEntrant(db, customer, now);
  const day = cardbitDay(now), door = dayIndex(day), ipKey = spinIpKey(opts.ip);
  const region = String(input.region ?? "").trim().toUpperCase().slice(0, 2);
  const adult = input.adult === true || input.adult === "on" || input.adult === "true";
  return db.$transaction(
    async (tx) => {
      await lockDesk(tx, MEW_SHOP);
      await mewRound(tx);
      let person = await ensurePerson(tx, customerId);
      if (!person) {
        if (!giveawayRegionOk(region)) throw new MewError("Choose the US state where you live.", 400);
        if (!adult) throw new MewError("Confirm you're 18 or older.", 400);
        person = await tx.cardbitGiveawayPerson.create({ data: { shop: MEW_SHOP, customerId, region, ageConfirmedAt: now } });
      }
      if (person.held) throw new MewError(HELD, 403);
      const again = await tx.siteAdventClaim.findUnique({ where: { event_customerId_door: { event: MEW_EVENT, customerId, door } } });
      if (again) return { entries: again.entries, replay: true };
      if (ipKey) {
        await advisoryLock(tx, `site-mew-ip:${door}:${ipKey}`);
        const others = await tx.siteAdventClaim.count({ where: { event: MEW_EVENT, day, ipKey, customerId: { not: customerId } } });
        if (others >= MEW_ACCOUNTS_PER_IP)
          throw new MewError(`Today's Free Entries Are Used Up on This Internet Connection (${MEW_ACCOUNTS_PER_IP} Accounts per Connection). Try From Another Connection Today.`, 429);
      }
      const x = freeBoost(now.getTime());
      await tx.siteAdventClaim.create({ data: { event: MEW_EVENT, customerId, door, day, ipKey, entries: MEW_DAILY * x } });
      await post(tx, { day: MEW_DAY, customerId, key: `daily:${day}:${customerId}`, kind: "daily", entries: MEW_DAILY * x, ...doubleNote(x) }, MEW_SHOP);
      const claims = await tx.siteAdventClaim.count({ where: { event: MEW_EVENT, customerId } });
      if (claims % MEW_WEEK_DAYS) return { entries: MEW_DAILY * x, replay: false };
      await post(tx, { day: MEW_DAY, customerId, key: `week:${claims / MEW_WEEK_DAYS}:${customerId}`, kind: "week", entries: MEW_WEEK_BONUS * x, ...doubleNote(x) }, MEW_SHOP);
      return { entries: (MEW_DAILY + MEW_WEEK_BONUS) * x, replay: false };
    },
    { timeout: 20_000 },
  );
}

export type MewOnce = "texts" | "discord";
export const isMewOnce = (v: unknown): v is MewOnce => v === "texts" || v === "discord";
/** One-time entries for Cardbit text alerts or a linked Discord account. One phone number or Discord account counts for one
 *  Cardbit account only, even if it is moved to another one later. */
export async function claimMewOnce(db: PrismaClient, customer: Entrant, what: MewOnce, now = new Date()) {
  const customerId = customer.id;
  await checkEntrant(db, customer, now);
  return db.$transaction(
    async (tx) => {
      await lockDesk(tx, MEW_SHOP);
      await mewRound(tx);
      const person = await ensurePerson(tx, customerId);
      if (!person) throw new MewError("Claim your free daily entries first, then come back for this one.");
      if (person.held) throw new MewError(HELD, 403);
      if (await tx.cardbitGiveawayEvent.findFirst({ where: { shop: MEW_SHOP, customerId, kind: what } })) return { entries: MEW_ONCE, replay: true };
      let proof: string | null | undefined;
      if (what === "texts") {
        const m = await tx.siteMarketing.findUnique({ where: { customerId } });
        proof = smsJoined(m) ? m!.smsPhone : null;
      } else proof = (await tx.siteDiscordLink.findUnique({ where: { customerId }, select: { discordUserId: true } }))?.discordUserId;
      if (!proof) throw new MewError(what === "texts" ? "Join Cardbit text alerts first, then claim your entries." : "Link your Discord account first, then claim your entries.");
      const x = freeBoost(now.getTime());
      const event = await post(tx, { day: MEW_DAY, customerId, key: `${what}:${sha(proof)}`, kind: what, entries: MEW_ONCE * x, ...doubleNote(x) }, MEW_SHOP);
      if (event.customerId !== customerId) throw new MewError(`That ${what === "texts" ? "phone number" : "Discord account"} already earned entries on another Cardbit account.`);
      return { entries: MEW_ONCE * x, replay: false };
    },
    { timeout: 20_000 },
  );
}

/** Who has the Whatnot step: everyone once it's on, staff accounts before that. */
const whatnotFor = (customer: { email: string } | null, now: Date) => mewWhatnotOn(now.getTime()) || (mewPublic(now.getTime()) && mewWhatnotMode() === "staff" && isTestEmail(customer?.email));
/** Invite taps are stored since Dec 21 2026, 8:25 PM CT. A username given before that can't be checked for one. */
const TAPS_SINCE = new Date("2026-12-22T02:25:00Z");
/** The Whatnot username this collector already gave Cardbit: here, in the Daily Giveaway or for the Whatnot Welcome Bonus. */
async function whatnotOnFile(db: Db, customerId: string) {
  const people = await db.cardbitGiveawayPerson.findMany({ where: { customerId, shop: { in: [MEW_SHOP, SITE_GIVEAWAY_SHOP] }, whatnotUsername: { not: null } }, select: { whatnotUsername: true, whatnotAt: true } });
  if (people[0]) return { name: people[0].whatnotUsername!, at: people[0].whatnotAt };
  const claim = await db.siteWhatnotClaim.findUnique({ where: { customerId }, select: { username: true, status: true, createdAt: true } });
  return claim && claim.status !== "DENIED" ? { name: claim.username, at: claim.createdAt } : null;
}

export type MewWhatnot = { state: "join" | "name" | "ready" | "claimed"; name: string | null };
/**
 * The Whatnot step on /mew, or null for people who don't have it. The invite comes first and the username after, like the
 * Daily Giveaway's step (whatnot-step.server.ts). join: invite not tapped yet. name: tapped, no username yet. ready: a
 * username is on file, one tap claims.
 */
export async function mewWhatnot(db: PrismaClient, customer: Pick<SiteCustomer, "id" | "email"> | null, request?: Request, now = new Date()): Promise<MewWhatnot | null> {
  if (!whatnotFor(customer, now)) return null;
  if (!customer) return { state: "join", name: null };
  const [done, file, tapped] = await Promise.all([
    db.cardbitGiveawayEvent.count({ where: { shop: MEW_SHOP, customerId: customer.id, kind: "whatnot" } }),
    whatnotOnFile(db, customer.id),
    openedInvite(db, customer.id, request, now.getTime()),
  ]);
  const name = file?.name ?? null;
  if (done) return { state: "claimed", name };
  if (!tapped && !(file?.at && file.at < TAPS_SINCE)) return { state: "join", name };
  return { state: name ? "ready" : "name", name };
}

/** The one-time Whatnot entries. Optional: nothing else asks for it. One Whatnot username counts for one Cardbit account. A
 *  username is never looked up on Whatnot, and a missing tap doesn't refuse it (a blocked script must not lock anyone out). */
export async function claimMewWhatnot(db: PrismaClient, customer: Entrant & { email: string }, typed: unknown, now = new Date()) {
  const customerId = customer.id;
  if (!whatnotFor(customer, now)) throw new MewError("These entries aren't available right now.");
  await checkEntrant(db, customer, now);
  return db.$transaction(
    async (tx) => {
      await lockDesk(tx, MEW_SHOP);
      await mewRound(tx);
      const person = await ensurePerson(tx, customerId);
      if (!person) throw new MewError("Claim your free daily entries first, then come back for this one.");
      if (person.held) throw new MewError(HELD, 403);
      if (await tx.cardbitGiveawayEvent.findFirst({ where: { shop: MEW_SHOP, customerId, kind: "whatnot" } })) return { entries: MEW_WHATNOT, replay: true };
      const named = whatnotNameFor(String(typed ?? "").trim() || (await whatnotOnFile(tx, customerId))?.name);
      if (!named) throw new MewWhatnotNameError("Type your Whatnot username. It's on your Whatnot profile.");
      const other = { customerId: { not: customerId } };
      const taken =
        (await tx.cardbitGiveawayPerson.count({ where: { ...other, shop: { in: [MEW_SHOP, SITE_GIVEAWAY_SHOP] }, whatnotUsernameKey: named.key } })) ||
        (await tx.siteWhatnotClaim.count({ where: { ...other, usernameKey: named.key } }));
      const x = freeBoost(now.getTime());
      const event = taken ? null : await post(tx, { day: MEW_DAY, customerId, key: `whatnot:${sha(named.key)}`, kind: "whatnot", entries: MEW_WHATNOT * x, ...doubleNote(x) }, MEW_SHOP);
      if (event?.customerId !== customerId) throw new MewWhatnotNameError("That Whatnot username is already linked to another Cardbit account.");
      await tx.cardbitGiveawayPerson.update({ where: personKey(customerId), data: { whatnotAt: now, whatnotUsername: named.name, whatnotUsernameKey: named.key } });
      return { entries: MEW_WHATNOT * x, replay: false };
    },
    { timeout: 20_000 },
  );
}

/** One accepted postcard (mail-in.server.ts checks the card, the account and the one-a-day limit first). */
export async function mewMailIn(tx: Tx, e: { customerId: string; ref: string; receivedOn: string; region: string; actor: string; now: Date }) {
  await lockDesk(tx, MEW_SHOP);
  const round = await mewRound(tx);
  if (round.closedAt) return { reason: "Received after the promotion ended" as const };
  const person = (await ensurePerson(tx, e.customerId)) ?? (await tx.cardbitGiveawayPerson.create({ data: { shop: MEW_SHOP, customerId: e.customerId, region: e.region, ageConfirmedAt: e.now } }));
  if (person.held) return { reason: "Account on hold, frozen or closed" as const };
  let entries = MEW_MAIL_IN * mewMailBoost(e.receivedOn);
  await post(tx, { day: MEW_DAY, customerId: e.customerId, key: "mail:" + e.ref, kind: "mail-in", entries, actor: e.actor, note: `Postcard ${e.ref} received ${e.receivedOn}` }, MEW_SHOP);
  // The Whatnot entries without Whatnot: once per person, by postcard or on /mew, never both (Official Rules G2).
  if (mewWhatnotOn(e.now.getTime()) && !(await tx.cardbitGiveawayEvent.findFirst({ where: { shop: MEW_SHOP, customerId: e.customerId, kind: "whatnot" } }))) {
    const x = mailFreeBoost(e.receivedOn);
    await post(tx, { day: MEW_DAY, customerId: e.customerId, key: "whatnot-mail:" + e.customerId, kind: "whatnot", entries: MEW_WHATNOT * x, actor: e.actor, ...doubleNote(x, `With postcard ${e.ref}, no Whatnot needed`) }, MEW_SHOP);
    entries += MEW_WHATNOT * x;
  }
  return { entries };
}
export const mewMailInWindow = (receivedOn: string) => receivedOn >= MEW_FIRST_DAY && receivedOn <= MEW_LAST_DAY;

type Pick6 = { customerId: string; code: string; place: number; state?: "passed" | "awarded"; reason?: string };
const picksOf = (round: { winnerIds: Prisma.JsonValue } | null) => (Array.isArray(round?.winnerIds) ? (round!.winnerIds as unknown as Pick6[]) : []);

/** Collector's own numbers for the home bar and the Buy window (two small indexed reads). */
export async function mewMine(db: Db, customerId: string, now = new Date()) {
  const [byKind, claim] = await Promise.all([
    db.cardbitGiveawayEvent.groupBy({ by: ["kind"], where: { shop: MEW_SHOP, day: MEW_DAY, customerId, voided: false }, _sum: { entries: true }, _count: { _all: true } }),
    db.siteAdventClaim.findUnique({ where: { event_customerId_door: { event: MEW_EVENT, customerId, door: dayIndex(cardbitDay(now)) } }, select: { id: true } }),
  ]);
  const kinds = Object.fromEntries(byKind.map((k) => [k.kind, k._sum.entries ?? 0]));
  const times = (kind: string) => byKind.find((k) => k.kind === kind)?._count._all ?? 0;
  return { entries: Object.values(kinds).reduce((a, b) => a + b, 0), byKind: kinds, claimed: !!claim, claims: times("daily"), friends: times("friend") };
}

/** state.mew for the home bar and the Buy window's entries line: null until the giveaway is public, or for a staff device
 *  that opened the /mew preview (sample numbers). The bar goes away two days after the drawing. */
export async function mewBar(db: Db, customer: Pick<SiteCustomer, "id" | "email"> | null, cookie: string | null, now = new Date()) {
  const push = mewPushMode() === "on" || (mewPushMode() === "staff" && isTestEmail(customer?.email));
  const base = { closesAt: new Date(MEW_CLOSES_UTC).toISOString(), drawAt: new Date(MEW_DRAW_UTC).toISOString(), per100: MEW_PER_100, daily: MEW_DAILY * freeBoost(now.getTime()), push };
  if (mewPublic(now.getTime())) {
    if (now.getTime() >= MEW_BAR_ENDS_UTC) return null;
    const mine = customer ? await mewMine(db, customer.id, now) : null;
    return { ...base, phase: mewPhase(now.getTime()), boost: mewBoost(cardbitDay(now), now.getTime()), all: !!doubleAll(now.getTime()), boostEndsAt: mewBoostEnds(cardbitDay(now), now.getTime()), entries: mine?.entries ?? 0, claimed: mine?.claimed ?? false };
  }
  if (mewMode() === "off" || !mewPreviewCookie(cookie) || !isTestEmail(customer?.email)) return null;
  return { ...base, phase: "open" as const, boost: 1, entries: 1550, claimed: false, preview: true };
}

/** One bell notice when the giveaway opens, then one on each Double Entry Day for collectors already in the drawing. */
export async function ensureMewNotice(db: PrismaClient, customerId: string, now = new Date()) {
  if (!mewLive(now.getTime())) return null;
  const day = cardbitDay(now), joined = (await db.cardbitGiveawayPerson.count({ where: { shop: MEW_SHOP, customerId } })) > 0;
  if (!joined) return addNotice(db, customerId, { kind: "giveaway", title: "Win an RGB Mew", body: `Claim ${MEW_DAILY} free entries every day through Jan 28. Live drawing Jan 29.`, href: "/mew", dedupeKey: "mew-2027-open" });
  // The Whatnot step was added after the giveaway opened, so everyone already in it hears about it once.
  if (mewWhatnotOn(now.getTime()) && !(await db.siteNotice.count({ where: { dedupeKey: `${customerId}:mew-2027-whatnot` } })) && !(await db.cardbitGiveawayEvent.count({ where: { shop: MEW_SHOP, customerId, kind: "whatnot" } })))
    return addNotice(db, customerId, { kind: "giveaway", title: `New: +${MEW_WHATNOT.toLocaleString("en-US")} Mew Giveaway Entries`, body: "Join Whatnot, or add the username you already have. It's free, optional and counts once.", href: "/mew#mw-whatnot", dedupeKey: "mew-2027-whatnot" });
  if (mewBoost(day, now.getTime()) < 2) return null;
  if (doubleAll(now.getTime()))
    return addNotice(db, customerId, { kind: "giveaway", title: "Double Giveaway Entries Until Midnight CT", body: `Every $1 of Cardbits adds ${MEW_PER_100 * 2} Mew and ${MEW_PER_100 * 2} Daily Giveaway entries. Free entries count twice too.`, href: "/mew", dedupeKey: `mew-2027-2x-${day}` });
  if (mewBoost(day) < 2)
    return addNotice(db, customerId, { kind: "giveaway", title: "Double Mew Giveaway Entries Tonight", body: `Every $1 of Cardbits adds ${MEW_PER_100 * 2} entries until midnight CT.`, href: "/mew", dedupeKey: `mew-2027-2x-${day}` });
  return addNotice(db, customerId, { kind: "giveaway", title: "Double Entry Day: Mew Giveaway", body: `Every $1 of Cardbits adds ${MEW_PER_100 * 2} entries today, and your ${MEW_DAILY} free entries are ready.`, href: "/mew", dedupeKey: `mew-2027-2x-${day}` });
}

/** Everything /mew shows for one collector, or for a visitor when customerId is null. Winners are never named publicly. */
export async function mewView(db: PrismaClient, customerId: string | null, now = new Date()) {
  const open = mewPhase(now.getTime()) === "open";
  const [round, mine, people, marketing, discord, invite] = await Promise.all([
    db.cardbitGiveawayRound.findUnique({ where: ROUND }),
    customerId ? mewMine(db, customerId, now) : null,
    customerId ? db.cardbitGiveawayPerson.findMany({ where: { customerId, shop: { in: [MEW_SHOP, SITE_GIVEAWAY_SHOP, MEGA_SHOP] } } }) : [],
    customerId && open ? db.siteMarketing.findUnique({ where: { customerId } }) : null,
    customerId && open ? db.siteDiscordLink.count({ where: { customerId } }) : 0,
    customerId && open && referralsOn() ? referralCode(db, customerId) : null,
  ]);
  const once = (kind: MewOnce, joined: boolean) => (mine?.byKind[kind] ? ("claimed" as const) : joined ? ("ready" as const) : ("join" as const));
  const me = people.find((p) => p.shop === MEW_SHOP);
  const won = customerId && round?.winnerId === customerId ? picksOf(round).find((w) => w.customerId === customerId) : undefined;
  return {
    phase: mewPhase(now.getTime()),
    boost: mewBoost(cardbitDay(now), now.getTime()),
    freeBoost: freeBoost(now.getTime()),
    commitment: round?.commitment ?? null,
    drawn: !!round?.closedAt,
    seed: round?.closedAt ? round.seed : null,
    snapshotHash: round?.snapshotHash ?? null,
    participants: round?.participantCount ?? 0,
    totalEntries: round?.totalEntries ?? 0,
    entries: mine?.entries ?? 0,
    byKind: mine?.byKind ?? {},
    claimed: mine?.claimed ?? false,
    claims: mine?.claims ?? 0,
    friends: mine?.friends ?? 0,
    texts: once("texts", smsJoined(marketing)),
    discord: once("discord", discord > 0),
    invite,
    needsDetails: !people.some((p) => giveawayRegionOk(p.region)),
    held: !!me?.held,
    won: won ? (won.state === "awarded" ? ("awarded" as const) : ("pending" as const)) : null,
  };
}

async function tellWinner(tx: Tx, w: Pick6) {
  // ON CONFLICT DO NOTHING: a caught unique error would abort this transaction (addNotice catches P2002).
  await tx.siteNotice.createMany({
    data: [{ customerId: w.customerId, kind: "giveaway", title: "You Were Drawn for the RGB Mew!", body: "Email Support@cardbit.com from your account's email within 7 days to confirm and claim it.", href: "/mew", dedupeKey: `${w.customerId}:mew-2027-drawn` }],
    skipDuplicates: true,
  });
}

/**
 * Run the drawing once it's due (Fri Jan 29, 8 PM CT): snapshot the eligible entrants (state and 18+ on file, not held in
 * either giveaway, account open, not staff) and pick the winner and backups with the committed seed. Safe to call often.
 */
export async function settleMew(db: PrismaClient, clock = () => new Date()) {
  if (mewMode() !== "on" || clock().getTime() < MEW_DRAW_UTC) return false;
  return db.$transaction(
    async (tx) => {
      await lockDesk(tx, MEW_SHOP);
      const row = await tx.cardbitGiveawayRound.findUnique({ where: ROUND });
      if (!row || row.closedAt) return false;
      const events = await tx.cardbitGiveawayEvent.findMany({ where: { shop: MEW_SHOP, day: MEW_DAY, voided: false } });
      const ids = [...new Set(events.map((e) => e.customerId))];
      const [people, heldDaily, customers] = await Promise.all([
        tx.cardbitGiveawayPerson.findMany({ where: { shop: MEW_SHOP, customerId: { in: ids }, held: false } }),
        tx.cardbitGiveawayPerson.findMany({ where: { shop: SITE_GIVEAWAY_SHOP, customerId: { in: ids }, held: true }, select: { customerId: true } }),
        tx.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, frozenAt: true, closedAt: true } }),
      ]);
      const blocked = new Set(heldDaily.map((p) => p.customerId));
      const active = new Set(customers.filter((c) => !c.frozenAt && !c.closedAt && !promoIneligibleEmail(c.email) && !blocked.has(c.id)).map((c) => c.id));
      const allowed = people.filter((p) => active.has(p.customerId) && giveawayRegionOk(p.region));
      const codeOf = new Map(allowed.map((p) => [p.customerId, p.code])), idOf = new Map(allowed.map((p) => [p.code, p.customerId]));
      const totals = new Map<string, number>();
      for (const e of events) { const code = codeOf.get(e.customerId); if (code) totals.set(code, (totals.get(code) ?? 0) + e.entries); }
      const tickets = [...totals].map(([entrantId, entries]) => ({ entrantId, entries })).sort((a, b) => a.entrantId.localeCompare(b.entrantId));
      const total = tickets.reduce((n, t) => n + t.entries, 0);
      if (!Number.isSafeInteger(total) || total > 2147483647) throw Error("Entry count requires review.");
      const picks: Pick6[] = drawWinners(tickets, 1 + MEW_BACKUPS, row.seed).map((code, i) => ({ customerId: idOf.get(code)!, code, place: i + 1 }));
      if (picks[0]) await tellWinner(tx, picks[0]);
      await tx.cardbitGiveawayRound.update({
        where: ROUND,
        data: { closedAt: clock(), winnerId: picks[0]?.customerId ?? null, winnerIds: picks, totalEntries: total, participantCount: tickets.length, snapshot: tickets, snapshotHash: snapshotHash(tickets) },
      });
      await tx.cardbitGiveawayAudit.create({ data: { shop: MEW_SHOP, actor: "system", action: "draw", detail: `${tickets.length} entrants, ${total} entries, ${picks.length} picked` } });
      return true;
    },
    { timeout: 60_000 },
  );
}

/** The drawn round and the person currently in line for the card. */
async function current(tx: Tx) {
  await lockDesk(tx, MEW_SHOP);
  const round = await tx.cardbitGiveawayRound.findUnique({ where: ROUND });
  if (!round?.closedAt) throw new MewError("The Mew drawing hasn't run yet.");
  const picks = picksOf(round), at = picks.findIndex((w) => !w.state);
  if (picks.some((w) => w.state === "awarded")) throw new MewError("The Mew has already been awarded.");
  if (at < 0) throw new MewError("Every winner and backup has been passed. The card stays held.");
  return { picks, at };
}

/** Staff, after the winner confirmed and sent the tax form: the held card goes into that Vault and ships free. */
export async function awardMew(db: PrismaClient, actor: string, customerId: unknown) {
  return db.$transaction(async (tx) => {
    const { picks, at } = await current(tx), w = picks[at];
    // The caller names who it means, so a stale screen can't give the card to the next person in line.
    if (w.customerId !== customerId) throw new MewError("That collector isn't the one in line for the Mew. Refresh and check again.");
    const owner = await tx.siteCustomer.findUniqueOrThrow({ where: { id: w.customerId }, select: { frozenAt: true, closedAt: true } });
    if (owner.frozenAt || owner.closedAt) throw new MewError("That account is frozen or closed.");
    const copy = await tx.siteCopy.findUnique({ where: { id: MEW_PRIZE_COPY } });
    if (!copy) throw new MewError("The Mew isn't on cardbit.com.", 404);
    const [value] = await copyValues(tx, [copy]);
    const moved = await tx.siteCopy.updateMany({
      where: { id: copy.id, status: "PRIZE", ownerId: null },
      data: { status: "VAULTED", ownerId: w.customerId, packId: null, restockId: null, orderId: `giveaway:${MEW_EVENT}`, pulledTier: tierFor(value, tierRules(null)) ?? "Unpriced", acquiredVia: "giveaway" },
    });
    if (!moved.count) throw new MewError("The Mew isn't being held as a prize, so it can't be awarded.");
    await tx.siteCopyEvent.create({ data: { copyId: copy.id, fromStatus: "PRIZE", toStatus: "VAULTED", actor, reason: "mew giveaway prize" } });
    picks[at] = { ...w, state: "awarded" };
    await tx.cardbitGiveawayRound.update({ where: ROUND, data: { winnerIds: picks, notifiedAt: new Date() } });
    await tx.cardbitGiveawayAudit.create({ data: { shop: MEW_SHOP, actor: actor.slice(0, 120), action: "award", detail: `${w.customerId} place ${w.place}` } });
    await addNotice(tx, w.customerId, { kind: "giveaway", title: "The RGB Mew Is in Your Vault", body: "Keep it, sell it back, or ship it free with insurance and a signature.", href: "/vault", dedupeKey: "mew-2027-award" });
    return { customerId: w.customerId, place: w.place };
  });
}

/** Staff: the person in line didn't confirm in time or isn't eligible, so the next backup is up. */
export async function nextMewWinner(db: PrismaClient, actor: string, customerId: unknown, why: unknown) {
  const reason = String(why ?? "").trim().slice(0, 200);
  if (reason.length < 3) throw new MewError("Add the reason for passing this winner.", 400);
  return db.$transaction(async (tx) => {
    const { picks, at } = await current(tx), w = picks[at], next = picks[at + 1] ?? null;
    if (w.customerId !== customerId) throw new MewError("That collector isn't the one in line for the Mew. Refresh and check again.");
    picks[at] = { ...w, state: "passed", reason };
    if (next) await tellWinner(tx, next);
    await tx.cardbitGiveawayRound.update({ where: ROUND, data: { winnerIds: picks, winnerId: next?.customerId ?? null } });
    await tx.cardbitGiveawayAudit.create({ data: { shop: MEW_SHOP, actor: actor.slice(0, 120), action: "pass", detail: `${w.customerId} place ${w.place}: ${reason}` } });
    return { passed: w.customerId, next: next?.customerId ?? null };
  });
}

/** Staff hold or release one entrant, by email or customer id. */
export async function holdMewEntrant(db: PrismaClient, actor: string, who: string, held: boolean) {
  const byEmail = who.includes("@") ? await db.siteCustomer.findFirst({ where: { email: { equals: who.trim(), mode: "insensitive" } }, select: { id: true } }) : null;
  if (who.includes("@") && !byEmail) throw new MewError("No cardbit.com account has that email.", 404);
  const customerId = byEmail?.id ?? who.trim();
  return db.$transaction(async (tx) => {
    await lockDesk(tx, MEW_SHOP);
    const n = await tx.cardbitGiveawayPerson.updateMany({ where: { shop: MEW_SHOP, customerId }, data: { held } });
    if (!n.count) throw new MewError("That collector isn't in the Mew Giveaway.", 404);
    await tx.cardbitGiveawayAudit.create({ data: { shop: MEW_SHOP, actor: actor.slice(0, 120), action: held ? "hold" : "release", detail: customerId } });
    return { customerId, held };
  });
}

/** Staff overview: switch, entrants, entries by source, the card's state and, after the drawing, who is in line. */
export async function mewStats(db: PrismaClient) {
  const [round, byKind, entrants, copy] = await Promise.all([
    db.cardbitGiveawayRound.findUnique({ where: ROUND }),
    db.cardbitGiveawayEvent.groupBy({ by: ["kind"], where: { shop: MEW_SHOP, voided: false }, _sum: { entries: true }, _count: { _all: true } }),
    db.cardbitGiveawayEvent.findMany({ where: { shop: MEW_SHOP, voided: false }, distinct: ["customerId"], select: { customerId: true } }),
    db.siteCopy.findUnique({ where: { id: MEW_PRIZE_COPY }, select: { status: true, ownerId: true, slot: true } }),
  ]);
  const picks = picksOf(round);
  const emails = new Map((picks.length ? await db.siteCustomer.findMany({ where: { id: { in: picks.map((w) => w.customerId) } }, select: { id: true, email: true, name: true } }) : []).map((c) => [c.id, c]));
  return {
    mode: mewMode(), phase: mewPhase(), commitment: round?.commitment ?? null, drawn: !!round?.closedAt,
    seed: round?.closedAt ? round.seed : null, snapshotHash: round?.snapshotHash ?? null,
    entrants: entrants.length,
    entries: Object.fromEntries(byKind.map((k) => [k.kind, { entries: k._sum.entries ?? 0, count: k._count._all }])),
    card: copy,
    inLine: picks.some((w) => w.state === "awarded") ? null : picks.find((w) => !w.state)?.customerId ?? null,
    picks: picks.map((w) => ({ ...w, email: emails.get(w.customerId)?.email ?? null, name: emails.get(w.customerId)?.name ?? null })),
  };
}

/** Runs the drawing within a minute of 8 PM CT, one copy of the site at a time. Nothing runs before that. */
let timer: ReturnType<typeof setInterval> | null = null;
export function startMewClock(db: PrismaClient) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production") return;
  timer = setInterval(() => {
    const now = Date.now();
    if (mewLive(now) && MEW_DOUBLE_HOURS.some((w) => now >= w.from && now <= w.to + 3_600_000))
      void onceAcrossCopies(db, "mew-double-catch-up", 60_000, async () => {
        const n = (await mewDoubleCatchUp(db)) + (await doubleAllCatchUp(db));
        if (n) console.log(`[mew] doubled ${n} earlier top-ups`);
      }).catch((err) => console.error("[mew] double catch-up failed", (err as Error).message));
    if (now < MEW_DRAW_UTC || now > MEW_DRAW_UTC + 7 * 86_400_000 || mewMode() !== "on") return;
    void onceAcrossCopies(db, "mew-draw", 60_000, () => settleMew(db)).catch((err) => console.error("[mew] draw failed", (err as Error).message));
  }, 60_000);
  timer.unref?.();
}
