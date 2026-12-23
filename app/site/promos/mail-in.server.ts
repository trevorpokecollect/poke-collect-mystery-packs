// Mail-in (no purchase necessary) postcards for the cardbit.com promotions (Official Rules A5, B3, C2, D2).
// Staff log every postcard they open in Card Broker → Giveaways → Mail-In, accepted or rejected; the
// server looks up the Cardbit account from the email written on the card, never from the browser.
//
// - Daily Giveaway: one postcard per person per Entry Period, worth DAILY_MAIL_IN_ENTRIES (250, Trevor Dec 6 2026:
//   more than the most a person can earn free online in one period). From the Dec 9 2026 drawing: 100, same as a 1,000 Cardbits top-up.
//   Mail-in entries need no email subscription and no Whatnot visit.
// - Weekly Leaderboard: 1,000 points per postcard, up to 7 per person per Week.
// - Daily Spinner: one spin on each unlocked tier not yet spun that day (or the next day if all are used),
//   run by the same engine as an online spin.
// - Christmas Eve Mega Giveaway (Official Rules F): MEGA_MAIL_IN_ENTRIES per postcard, one per person per day received,
//   received by Dec 22, 2026. The postcard also joins the person to the drawing (state + 18+ from the card).
// - Holiday Advent Calendar card (Official Rules E): one postcard per person, received by Dec 23, 2026, qualifies for the
//   Dec 25 card without opening ADVENT_CARD_MIN_DOORS doors (the person still opens Door 25 online on Dec 25).
// - Green RGB Mew Giveaway (Official Rules G): MEW_MAIL_IN entries per postcard (twice that when received on a Double
//   Entry Day, like purchases), one per person per day received, received Dec 26, 2026 to Jan 28, 2027. Joins the person too.
import type { PrismaClient } from "@prisma/client";
import { cardbitDay, levelProgress, SPINNER_TIERS } from "../../lib/cardbit-levels";
import { leaderboardEnabled, weekWindow } from "../../lib/cardbit-leaderboard.server";
import { dailySpin, SpinError, spinnerEnabled } from "../../lib/cardbit-spinner.server";
import { SITE_REWARDS_SHOP } from "../../lib/cardbit-flags.server";
import { activeRound, lockDesk, post } from "../../giveaway/entries.server";
import { drawWindow, giveawayRegionOk } from "../../giveaway/rules";
import { siteRates } from "../../giveaway/site-rates.server";
import { periodBoost } from "./giveaway-boost.server";
import { MEGA_DAY, MEGA_MAIL_IN_ENTRIES, MEGA_MAIL_IN_LAST_RECEIVED, MEGA_SHOP, holidaySettings, megaPost } from "./holiday.server";
import { MEW_DAY, mewMode } from "./mew-mode";
import { mewMailIn, mewMailInWindow } from "./mew.server";
import { advisoryLock } from "../core/lock-wait.server";
/** Official Rules B3 (Trevor, Dec 6 2026). Shown in the rules only, never on the giveaway window. */
export const DAILY_MAIL_IN_ENTRIES = 250;
/** From the Dec 9 2026 drawing a postcard is worth 100 entries (Trevor, Dec 8 2026); see siteRates. */


const ADVENT_MAIL_IN_LAST_RECEIVED = "2026-12-23";

/** Rows for every promotion live under the site's giveaway shop key ("cardbit-site"). */
export const MAIL_IN_SHOP = SITE_REWARDS_SHOP;
export const MAIL_IN = {
  leaderboardPoints: 1000,
  leaderboardWeeklyLimit: 7,
  /** Official Rules A5: postmarked by June 25, 2027 and received by June 27, 2027. */
  lastPostmark: "2027-06-25",
  lastReceived: "2027-06-27",
} as const;
export type MailInPromo = "giveaway" | "leaderboard" | "spin" | "mega" | "advent" | "mew";
const PROMOS: MailInPromo[] = ["giveaway", "leaderboard", "spin", "mega", "advent", "mew"];
/** Same list as Card Broker's Mail-In tab. */
export const REJECT_REASONS = [
  "Missing required information",
  "Not handwritten or mechanically reproduced",
  "More than one request in the envelope",
  "Over the limit for this period",
  "Resident of an excluded state or outside the US",
  "Under 18 or age not confirmed",
  "No matching Cardbit account",
  "Received after the promotion ended",
  "Illegible",
] as const;
const HELD = "Account on hold, frozen or closed";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REF = /^MI-\d{8}-\d{3,4}$/;

export class MailInError extends Error {}

type Input = Record<string, unknown>;

/** Accepted mail-in leaderboard points for one week (keyed by the week's start), per customer. */
export async function mailInPoints(db: PrismaClient, start: Date) {
  const rows = await db.cardbitMailIn.groupBy({
    by: ["customerId"],
    where: { shop: MAIL_IN_SHOP, promo: "leaderboard", status: "accepted", period: start.toISOString() },
    _sum: { value: true },
  });
  return new Map(rows.filter((r) => r.customerId).map((r) => [r.customerId as string, r._sum.value ?? 0]));
}

export async function mailInLog(db: PrismaClient, take = 50) {
  return db.cardbitMailIn.findMany({
    where: { shop: MAIL_IN_SHOP },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, ref: true, customerId: true, promo: true, period: true, receivedOn: true, value: true, status: true, reason: true, createdAt: true },
  });
}

/** The account named by the email on the postcard (lowercased, exact). */
async function accountFor(db: PrismaClient, email: unknown) {
  const e = String(email ?? "").trim().toLowerCase();
  if (!e || e.length > 254 || !e.includes("@")) return null;
  return db.siteCustomer.findUnique({ where: { email: e }, select: { id: true, frozenAt: true, closedAt: true } });
}

/**
 * Log one postcard. A repeat of the same log number with the same details returns the first row
 * (safe to retry); the same number for a different card is refused.
 */
export async function logMailIn(db: PrismaClient, actor: string, input: Input, now = new Date()) {
  const shop = MAIL_IN_SHOP;
  const promo = String(input.promo) as MailInPromo;
  const ref = String(input.ref ?? "").trim().toUpperCase();
  const receivedOn = String(input.receivedOn ?? "");
  const postmarkedOn = input.postmarkedOn ? String(input.postmarkedOn) : null;
  const region = String(input.region ?? "").trim().toUpperCase().slice(0, 2);
  const rejected = input.reject ? String(input.reject) : "";
  if (!PROMOS.includes(promo)) throw new MailInError("Choose the promotion on the postcard.");
  if (!REF.test(ref)) throw new MailInError("Write the log number as MI-YYYYMMDD-NNN (the day you opened it).");
  if (!DAY.test(receivedOn) || receivedOn > cardbitDay(now)) throw new MailInError("Enter the date the postcard arrived.");
  if (postmarkedOn && (!DAY.test(postmarkedOn) || postmarkedOn > receivedOn))
    throw new MailInError("The postmark date must be on or before the received date.");
  if (rejected && !(REJECT_REASONS as readonly string[]).includes(rejected))
    throw new MailInError("Choose a rejection reason from the list.");

  const account = await accountFor(db, input.account);
  const customerId = account?.id ?? null;

  const prior = await db.cardbitMailIn.findUnique({ where: { shop_ref: { shop, ref } } });
  if (prior) {
    if (prior.promo !== promo || prior.customerId !== customerId)
      throw new MailInError("This log number is already used for another postcard.");
    return prior;
  }

  const late = receivedOn > MAIL_IN.lastReceived || (postmarkedOn !== null && postmarkedOn > MAIL_IN.lastPostmark);
  const reason =
    rejected ||
    (!account
      ? "No matching Cardbit account"
      : account.frozenAt || account.closedAt
        ? HELD
        : !giveawayRegionOk(region)
          ? "Resident of an excluded state or outside the US"
          : input.adult !== true
            ? "Under 18 or age not confirmed"
            : late
              ? "Received after the promotion ended"
              : "");
  const base = { shop, ref, customerId, promo, receivedOn, postmarkedOn, region: region || null, actor, createdAt: now };
  const periodFor = () =>
    promo === "mega" ? MEGA_DAY : promo === "mew" ? MEW_DAY : promo === "advent" ? "advent-2026" : promo === "giveaway" ? drawWindow(now).day : promo === "leaderboard" ? weekWindow(now).start.toISOString() : cardbitDay(now);

  if (reason) return db.cardbitMailIn.create({ data: { ...base, period: periodFor(), status: "rejected", reason } });
  const id = customerId as string;

  if (promo === "giveaway") {
    return db.$transaction(async (tx) => {
      await lockDesk(tx, shop);
      const again = await tx.cardbitMailIn.findUnique({ where: { shop_ref: { shop, ref } } });
      if (again) return again;
      const cfg = await tx.cardbitGiveawayConfig.findUnique({ where: { shop } });
      if (!cfg?.enabled) throw new MailInError("The Daily Giveaway is paused. Hold the postcard until it opens.");
      const { day } = await activeRound(tx, now, shop);
      const used = await tx.cardbitMailIn.count({ where: { shop, promo, period: day, customerId: id, status: "accepted" } });
      if (used >= 1)
        return tx.cardbitMailIn.create({ data: { ...base, period: day, status: "rejected", reason: "Over the limit for this period" } });
      const person = await tx.cardbitGiveawayPerson.findUnique({ where: { shop_customerId: { shop, customerId: id } } });
      if (person?.held)
        return tx.cardbitMailIn.create({ data: { ...base, period: day, status: "rejected", reason: HELD } });
      // A mail-in entrant needs no Whatnot visit: whatnotAt stays empty, so online entry still asks for it.
      if (!person) await tx.cardbitGiveawayPerson.create({ data: { shop, customerId: id, region, ageConfirmedAt: now } });
      // Double Giveaway Entries (Dec 17 2026): a postcard in an Entry Period the event touches gets the same multiplier as
      // paid entries, so it stays equal to a 1,000 Cardbits purchase (Official Rules B3).
      const entries = siteRates(day).mailIn * (await periodBoost(tx, day));
      await post(tx, { day, customerId: id, key: "mail:" + ref, kind: "mail-in", entries, actor, note: "Postcard " + ref + " received " + receivedOn }, shop);
      const row = await tx.cardbitMailIn.create({ data: { ...base, period: day, status: "accepted", value: entries } });
      await tx.cardbitGiveawayAudit.create({ data: { shop, actor, action: "mail-in", detail: ref + " " + id + " " + entries } });
      return row;
    });
  }

  if (promo === "mega") {
    if (!(await holidaySettings(db, true)).mega) throw new MailInError("The Mega Giveaway isn't open. Hold the postcard.");
    if (receivedOn > MEGA_MAIL_IN_LAST_RECEIVED || receivedOn < "2026-12-07")
      return db.cardbitMailIn.create({ data: { ...base, period: MEGA_DAY, status: "rejected", reason: "Received after the promotion ended" } });
    return db.$transaction(async (tx) => {
      await advisoryLock(tx, shop + "/mail-in-mega/" + id);
      const again = await tx.cardbitMailIn.findUnique({ where: { shop_ref: { shop, ref } } });
      if (again) return again;
      const used = await tx.cardbitMailIn.count({ where: { shop, promo, customerId: id, receivedOn, status: "accepted" } });
      if (used >= 1) return tx.cardbitMailIn.create({ data: { ...base, period: MEGA_DAY, status: "rejected", reason: "Over the limit for this period" } });
      const person = await tx.cardbitGiveawayPerson.findUnique({ where: { shop_customerId: { shop: MEGA_SHOP, customerId: id } } });
      if (person?.held) return tx.cardbitMailIn.create({ data: { ...base, period: MEGA_DAY, status: "rejected", reason: HELD } });
      if (!person) await tx.cardbitGiveawayPerson.create({ data: { shop: MEGA_SHOP, customerId: id, region, ageConfirmedAt: now } });
      await megaPost(tx, { customerId: id, key: "mail:" + ref, kind: "mail-in", entries: MEGA_MAIL_IN_ENTRIES, actor, note: "Postcard " + ref + " received " + receivedOn });
      return tx.cardbitMailIn.create({ data: { ...base, period: MEGA_DAY, status: "accepted", value: MEGA_MAIL_IN_ENTRIES } });
    });
  }

  if (promo === "mew") {
    if (mewMode() !== "on") throw new MailInError("The Mew Giveaway isn't open. Hold the postcard.");
    const reject = (reason: string) => ({ ...base, period: MEW_DAY, status: "rejected", reason });
    if (!mewMailInWindow(receivedOn)) return db.cardbitMailIn.create({ data: reject("Received after the promotion ended") });
    return db.$transaction(async (tx) => {
      await advisoryLock(tx, shop + "/mail-in-mew/" + id);
      const again = await tx.cardbitMailIn.findUnique({ where: { shop_ref: { shop, ref } } });
      if (again) return again;
      const used = await tx.cardbitMailIn.count({ where: { shop, promo, customerId: id, receivedOn, status: "accepted" } });
      if (used >= 1) return tx.cardbitMailIn.create({ data: reject("Over the limit for this period") });
      const r = await mewMailIn(tx, { customerId: id, ref, receivedOn, region, actor, now });
      return tx.cardbitMailIn.create({ data: r.reason ? reject(r.reason) : { ...base, period: MEW_DAY, status: "accepted", value: r.entries } });
    });
  }

  if (promo === "advent") {
    const late = receivedOn > ADVENT_MAIL_IN_LAST_RECEIVED;
    const used = await db.cardbitMailIn.count({ where: { shop, promo, customerId: id, status: "accepted" } });
    const why = late ? "Received after the promotion ended" : used ? "Over the limit for this period" : null;
    return db.cardbitMailIn.create({ data: { ...base, period: "advent-2026", status: why ? "rejected" : "accepted", reason: why, value: why ? 0 : 1 } });
  }

  if (promo === "leaderboard") {
    if (!leaderboardEnabled(shop)) throw new MailInError("The Weekly Leaderboard is not open. Hold the postcard until it opens.");
    const period = weekWindow(now).start.toISOString();
    return db.$transaction(async (tx) => {
      await advisoryLock(tx, shop + "/mail-in/" + id);
      const again = await tx.cardbitMailIn.findUnique({ where: { shop_ref: { shop, ref } } });
      if (again) return again;
      const used = await tx.cardbitMailIn.count({ where: { shop, promo, period, customerId: id, status: "accepted" } });
      const over = used >= MAIL_IN.leaderboardWeeklyLimit;
      return tx.cardbitMailIn.create({
        data: { ...base, period, status: over ? "rejected" : "accepted", reason: over ? "Over the limit for this period" : null, value: over ? 0 : MAIL_IN.leaderboardPoints },
      });
    });
  }

  // Daily Spinner: one postcard per person per day; each unlocked tier not yet spun that day gets one spin.
  if (!spinnerEnabled(shop, id)) throw new MailInError("The Daily Spinner is not open. Hold the postcard until it opens.");
  const today = cardbitDay(now);
  const postcardToday = await db.cardbitMailIn.count({ where: { shop, promo, customerId: id, status: "accepted", createdAt: { gte: dayStart(now) } } });
  if (postcardToday >= 1)
    return db.cardbitMailIn.create({ data: { ...base, period: today, status: "rejected", reason: "Over the limit for this period" } });
  const profile = await db.cardbitProfile.findUnique({ where: { shop_customerId: { shop, customerId: id } }, select: { xp: true } });
  const level = levelProgress(profile?.xp ?? 0).level;
  const unlocked = SPINNER_TIERS.filter((t) => level >= t.minLevel);
  // Rules C2: today if any unlocked tier is unspun, otherwise the next day the person hasn't spun.
  let at = now;
  let open = await unspun(db, id, unlocked, today);
  if (!open.length) {
    at = new Date(now.getTime() + 24 * 3600 * 1000);
    open = await unspun(db, id, unlocked, cardbitDay(at));
  }
  if (!open.length) throw new MailInError("This collector has already used today's and tomorrow's spins. Log the postcard again tomorrow.");
  const spins: string[] = [];
  for (const tier of open) {
    try {
      const spin = await dailySpin(db, shop, id, tier, at);
      if (!spin.replay) spins.push(spin.id);
    } catch (e) {
      if (!(e instanceof SpinError)) throw e;
    }
  }
  if (!spins.length) throw new MailInError("No spin could be run for this account. Check the account's level and try again.");
  return db.cardbitMailIn.create({ data: { ...base, period: cardbitDay(at), status: "accepted", value: spins.length, spinId: spins.join(",") } });
}

async function unspun(db: PrismaClient, customerId: string, tiers: typeof SPINNER_TIERS, day: string) {
  const done = await db.cardbitSpin.findMany({ where: { shop: MAIL_IN_SHOP, customerId, day }, select: { tier: true } });
  const used = new Set(done.map((d) => d.tier));
  return tiers.map((t) => t.id).filter((t) => !used.has(t));
}

/** Start of the current Cardbit (Central) day, for the one-postcard-per-day Spinner limit. */
function dayStart(now: Date) {
  const day = cardbitDay(now);
  for (let h = 0; h <= 30; h++) {
    const probe = new Date(Date.parse(day + "T00:00:00Z") + h * 3600 * 1000);
    if (cardbitDay(probe) === day) return probe;
  }
  return new Date(Date.parse(day + "T06:00:00Z"));
}
