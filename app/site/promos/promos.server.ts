// Welcome Rewards and the Daily Giveaway for the standalone site.
//
// Welcome Rewards (Trevor, Nov 24): 200 Cardbits for email news, 300 for text alerts, one reward per
// channel per account, kept if the person unsubscribes. Email is credited at signup (the account email
// is already verified by sign-in). Text alerts: Trevor, Dec 3 2026 (launch eve), the 300 is credited as soon
// as the customer consents with a US mobile number, because texting isn't live yet; numbers are verified
// once Klaviyo texting is approved. The request still shows "pending" until the provider confirms it.
//
// Daily Giveaway: the same entry engine as Shopify (app/giveaway/entries.server.ts) under the site's
// own shop key, so the site runs its own daily drawing. Entering keeps the Shopify requirements:
// signed in, subscribed to Cardbit email, and one Whatnot visit. Entries stay closed until staff
// enable the site's CardbitGiveawayConfig row.
import { smsJoined } from "./sms-consent";
import { siteRates } from "../../giveaway/site-rates.server";
import { paidBoost } from "./giveaway-boost.server";
import type { Prisma, PrismaClient, SiteCustomer } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { settleFounding } from "../waitlist/waitlist.server";
import { promoIneligibleEmail } from "../shipping/staff.server";
import { activeRound, lockDesk, post, sha } from "../../giveaway/entries.server";
import { drawWinners, snapshotHash } from "../../giveaway/draw";
import { drawWindow, giveawayRegionOk, giveawayTotals, paidEntries, rulesLink, STATES } from "../../giveaway/rules";
import { assignRoundPrize, awardRoundPrize, recentWinners } from "./giveaway-prizes.server";

export const SITE_GIVEAWAY_SHOP = "cardbit-site";
export const WELCOME = { email: 200, sms: 300 } as const;
export const WELCOME_TERMS = "welcome-2026-11-25";
export type Channel = keyof typeof WELCOME;
type Tx = Prisma.TransactionClient;

export const welcomeOn = (env: NodeJS.ProcessEnv = process.env) => env.CARDBIT_SITE_WELCOME === "on";

// Signup Lock (Trevor, Dec 6 2026): "lock the 500 signup Cardbits until first top-up and let it stack with +20%".
// Joining email news (200) or text alerts (300) still records the consent right away, but the Cardbits are paid by
// settleWelcome inside the transaction that credits the account's first Cardbits top-up (gift card purchases don't
// count). Accounts that already topped up are paid on consent as before. Founding Collectors get their whole 1,000
// at the first top-up (settleFounding), so their starter waits too. SITE_SIGNUP_LOCK=off turns the lock off.
export const signupLockOn = (env: NodeJS.ProcessEnv = process.env) => (env.SITE_SIGNUP_LOCK ?? "on").trim().toLowerCase() !== "off";

/** True once the account has a credited (processor-confirmed) Cardbits top-up. */
export async function hasCreditedTopup(db: PrismaClient | Tx, customerId: string) {
  return !!(await db.siteTopup.findFirst({ where: { customerId, status: "CREDITED", kind: { not: "GIFT" } }, select: { id: true } }));
}

/**
 * First purchase for the Top-Up Lock and Signup Lock (Trevor, Dec 6 2026: "the pack pass also unlocks everything ...
 * It should act as a top up"): a credited Cardbits top-up (not a gift card) or a paid Pack Pass month that wasn't
 * refunded or charged back. `exceptRef` leaves out one purchase (a top-up id or a Pack Pass payment row id).
 */
export async function hasFirstPurchase(db: PrismaClient | Tx, customerId: string, exceptRef?: string) {
  const [t, p] = await Promise.all([
    db.siteTopup.findFirst({ where: { customerId, status: "CREDITED", kind: { not: "GIFT" }, ...(exceptRef ? { id: { not: exceptRef } } : {}) }, select: { id: true } }),
    db.siteSubscriptionPayment.findFirst({ where: { customerId, status: "CREDITED", ...(exceptRef ? { id: { not: exceptRef } } : {}) }, select: { id: true } }),
  ]);
  return !!(t || p);
}

/** Welcome Rewards wait for the first top-up while the lock is on. */
async function welcomeLocked(db: PrismaClient | Tx, customerId: string) {
  return signupLockOn() && !(await hasFirstPurchase(db, customerId));
}

/**
 * Pays the Welcome Rewards an account consented to but hasn't been paid (Signup Lock). Call inside the transaction
 * that credits a top-up, after settleFounding. Same ledger keys as joinEmail/requestSms, so it never pays twice, and
 * a Founding Collector whose founding bonus for that channel is paid gets nothing more (1,000 total).
 */
/**
 * Text signup reward timing (Trevor, Dec 10 2026): paid once the number is confirmed (Klaviyo shows it on the text
 * list; the list is single opt-in since Dec 13 2026, so no reply is needed). SITE_SMS_PAY_ON=consent restores the Dec 3 rule (paid when the number is entered).
 */
export const smsPaysOnConfirm = (env: NodeJS.ProcessEnv = process.env) => env.SITE_SMS_PAY_ON !== "consent";
/** Klaviyo is read every 5 minutes, so a number entered in the last 10 counts toward the first top-up already, shown and paid
 *  alike (Dec 24 2026: right after the free pack, "Your First $10" was 300 short). After that it counts once confirmed. */
const SMS_FRESH_MS = 10 * 60_000;
export const smsEarned = (m: { smsPhone: string | null; smsRequestedAt: Date | null; smsConfirmedAt: Date | null; smsOptOutAt: Date | null } | null, now = Date.now()) =>
  !!(m?.smsPhone && m.smsRequestedAt && (!smsPaysOnConfirm() || m.smsConfirmedAt || (now - m.smsRequestedAt.getTime() < SMS_FRESH_MS && !(m.smsOptOutAt && m.smsOptOutAt >= m.smsRequestedAt))));

export async function settleWelcome(tx: Tx, customerId: string, ref: string) {
  if (!welcomeOn()) return { credited: 0 };
  const customer = await tx.siteCustomer.findUnique({ where: { id: customerId }, select: { closedAt: true, frozenAt: true, signupMethod: true } });
  if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") return { credited: 0 };
  const m = await tx.siteMarketing.findUnique({ where: { customerId } });
  if (!m) return { credited: 0 };
  let credited = 0;
  for (const channel of ["email", "sms"] as const) {
    const consented = channel === "email" ? !!m.emailOptInAt : smsEarned(m);
    if (!consented) continue;
    const founding = await tx.siteLedger.findFirst({ where: { customerId, idempotencyKey: { startsWith: channel === "email" ? "founding:email:" : "founding:sms-phone:" } } });
    if (founding) continue;
    const { replay } = await applyLedger(tx, {
      customerId, delta: WELCOME[channel], kind: "BONUS", idempotencyKey: `welcome:${channel}:${customerId}`, ref,
      note: channel === "email" ? "Welcome Rewards: Email Signup (Unlocked by First Top-Up)" : "Welcome Rewards: Text Signup (Unlocked by First Top-Up)",
    });
    if (!replay) credited += WELCOME[channel];
  }
  return { credited };
}

export class PromoError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

/** US mobile numbers only, stored as E.164. */
export function usPhone(input: unknown): string | null {
  const digits = String(input ?? "").replace(/[^\d]/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return "+1" + ten;
}

const emailOn = (m: { emailOptInAt: Date | null; emailOptOutAt: Date | null } | null) =>
  !!m?.emailOptInAt && (!m.emailOptOutAt || m.emailOptOutAt < m.emailOptInAt);

export async function subscribedToEmail(db: PrismaClient | Tx, customerId: string) {
  return emailOn(await db.siteMarketing.findUnique({ where: { customerId } }));
}

/**
 * Daily Giveaway online entry (Trevor, Dec 6 2026): Cardbit email news AND text alerts. Texting isn't live yet, so a
 * saved number with consent counts (same rule as the Welcome Pack sign-up lock). Mail-In needs neither.
 */
export async function giveawaySignedUp(db: PrismaClient | Tx, customerId: string) {
  const m = await db.siteMarketing.findUnique({ where: { customerId } });
  return emailOn(m) && smsJoined(m);
}

export async function welcomeView(db: PrismaClient, customer: SiteCustomer | null) {
  if (!welcomeOn()) return { enabled: false };
  if (!customer) return { enabled: true, signedIn: false, amounts: WELCOME, lock: signupLockOn() ? { pending: 0 } : null };
  const [m, awards] = await Promise.all([
    db.siteMarketing.findUnique({ where: { customerId: customer.id } }),
    db.siteLedger.findMany({
      where: { customerId: customer.id, idempotencyKey: { in: ["welcome:email:" + customer.id, "welcome:sms:" + customer.id] } },
      select: { idempotencyKey: true, createdAt: true },
    }),
  ]);
  const awarded = (c: Channel) => awards.find((a) => a.idempotencyKey === `welcome:${c}:${customer.id}`)?.createdAt.toISOString() ?? null;
  const smsOn = !!m?.smsConfirmedAt && (!m.smsOptOutAt || m.smsOptOutAt < m.smsConfirmedAt);
  const smsPending = !!m?.smsRequestedAt && !smsOn && (!m.smsOptOutAt || m.smsOptOutAt < m.smsRequestedAt);
  const locked = await welcomeLocked(db, customer.id);
  // What the first top-up will add: consented channels not paid yet (Signup Lock, Dec 6 2026).
  const pending = locked ? (m?.emailOptInAt && !awarded("email") ? WELCOME.email : 0) + (smsEarned(m) && !awarded("sms") ? WELCOME.sms : 0) : 0;
  return {
    enabled: true,
    signedIn: true,
    amounts: WELCOME,
    lock: locked ? { pending } : null,
    email: {
      status: emailOn(m) ? "subscribed" : m?.emailOptOutAt ? "unsubscribed" : null,
      address: customer.email,
      awardedAt: awarded("email"),
    },
    sms: {
      status: smsOn ? "subscribed" : smsPending ? "pending" : m?.smsOptOutAt ? "unsubscribed" : null,
      last4: m?.smsPhone ? m.smsPhone.slice(-4) : null,
      awardedAt: awarded("sms"),
      // The 300 waits for Klaviyo to show the number on the text list (Dec 10 2026; single opt-in since Dec 13 2026, no reply needed).
      confirmToEarn: smsPaysOnConfirm() && !m?.smsConfirmedAt && !awarded("sms"),
    },
  };
}

type Ctx = { ip?: string | null; now?: Date; source?: string };

/** Opt in to email news. Credits 200 Cardbits the first time only. */
export async function joinEmail(db: PrismaClient, customer: SiteCustomer, consent: unknown, ctx: Ctx = {}) {
  if (consent !== true) throw new PromoError("Check the Box to Agree to Cardbit Emails.", 400);
  const now = ctx.now ?? new Date();
  return db.$transaction(async (tx) => {
    await tx.siteMarketing.upsert({
      where: { customerId: customer.id },
      create: { customerId: customer.id, emailOptInAt: now, emailSource: ctx.source ?? "welcome-rewards", termsVersion: WELCOME_TERMS, ip: ctx.ip ?? null },
      update: { emailOptInAt: now, emailSource: ctx.source ?? "welcome-rewards", termsVersion: WELCOME_TERMS, ip: ctx.ip ?? null, syncedAt: null },
    });
    // A Founding Collector whose 400 email bonus is already paid gets no extra 200 (1,000 total, not 1,200).
    if (await tx.siteLedger.findFirst({ where: { customerId: customer.id, idempotencyKey: { startsWith: "founding:email:" } } })) return { credited: 0 };
    if (await welcomeLocked(tx, customer.id)) return { credited: 0, locked: WELCOME.email };
    const { replay } = await applyLedger(tx, {
      customerId: customer.id, delta: WELCOME.email, kind: "BONUS",
      idempotencyKey: "welcome:email:" + customer.id, ref: "welcome", note: "Welcome Rewards: Email Signup",
    });
    return { credited: replay ? 0 : WELCOME.email };
  });
}

/** Request text alerts. Saves the number; the 300 is paid when it is confirmed (Dec 10 2026), or on consent with SITE_SMS_PAY_ON=consent. */
export async function requestSms(db: PrismaClient, customer: SiteCustomer, phone: unknown, consent: unknown, ctx: Ctx = {}) {
  if (consent !== true) throw new PromoError("Check the Box to Agree to Cardbit Text Alerts.", 400);
  const number = usPhone(phone);
  if (!number) throw new PromoError("Enter a 10-Digit US Mobile Number.", 400);
  const now = ctx.now ?? new Date();
  const owner = await db.siteMarketing.findUnique({ where: { smsPhone: number } });
  if (owner && owner.customerId !== customer.id) throw new PromoError("That Number Is Already Linked to Another Cardbit Account.");
  const mine = await db.siteMarketing.findUnique({ where: { customerId: customer.id } });
  // A number that earned the reward stays on the account, so it can't be moved to earn again.
  const rewarded = !!(await db.siteLedger.findUnique({ where: { idempotencyKey: "welcome:sms:" + customer.id } }));
  if (mine?.smsPhone && mine.smsPhone !== number && (mine.smsConfirmedAt || rewarded))
    throw new PromoError("Your Account Already Has a Text Alerts Number. Contact Support@cardbit.com to Change It.");
  try {
    return await db.$transaction(async (tx) => {
      await tx.siteMarketing.upsert({
        where: { customerId: customer.id },
        create: { customerId: customer.id, smsPhone: number, smsRequestedAt: now, smsSource: ctx.source ?? "welcome-rewards", termsVersion: WELCOME_TERMS, ip: ctx.ip ?? null },
        update: { smsPhone: number, smsRequestedAt: now, smsSource: ctx.source ?? "welcome-rewards", termsVersion: WELCOME_TERMS, ip: ctx.ip ?? null, syncedAt: null },
      });
      // A Founding Collector whose 600 text bonus is already paid gets no extra 300 (1,000 total, not 1,300).
      if (await tx.siteLedger.findFirst({ where: { customerId: customer.id, idempotencyKey: { startsWith: "founding:sms-phone:" } } }))
        return { pending: true, credited: 0 };
      // Paid by confirmSms once Klaviyo shows the number on the text list (single opt-in since Dec 13 2026: within a
      // sync pass, about 5 minutes; no reply needed), unless SITE_SMS_PAY_ON=consent.
      if (smsPaysOnConfirm())
        return { pending: true, credited: 0, confirmToEarn: WELCOME.sms, ...((await welcomeLocked(tx, customer.id)) ? { locked: WELCOME.sms } : {}) };
      if (await welcomeLocked(tx, customer.id)) return { pending: true, credited: 0, locked: WELCOME.sms };
      const { replay } = await applyLedger(tx, {
        customerId: customer.id, delta: WELCOME.sms, kind: "BONUS",
        idempotencyKey: "welcome:sms:" + customer.id, ref: "welcome", note: "Welcome Rewards: Text Signup",
      });
      return { pending: true, credited: replay ? 0 : WELCOME.sms };
    });
  } catch (e) {
    const err = e as { code?: string; meta?: { target?: unknown } };
    if (err.code === "P2002") {
      // Two taps at once: the reward's ledger key already exists, so nothing more is owed.
      if (String(err.meta?.target ?? "").includes("idempotencyKey")) return { pending: true, credited: 0 };
      throw new PromoError("That Number Is Already Linked to Another Cardbit Account.");
    }
    throw e;
  }
}

/** Called once the texting provider reports the number confirmed. Credits 300 the first time only. */
export async function confirmSms(db: PrismaClient, customerId: string, phone: string, now = new Date()) {
  return db.$transaction(async (tx) => {
    const m = await tx.siteMarketing.findUnique({ where: { customerId } });
    if (!m?.smsPhone || m.smsPhone !== phone || !m.smsRequestedAt) return { credited: 0 };
    await tx.siteMarketing.update({ where: { customerId }, data: { smsConfirmedAt: now, syncedAt: null } });
    // A Founding Collector whose 600 text bonus is already paid (waitlist phones earn it without confirming,
    // Dec 3 2026) gets no extra 300 (1,000 total, not 1,300).
    if (await tx.siteLedger.findFirst({ where: { customerId, idempotencyKey: { startsWith: "founding:sms-phone:" } } })) return { credited: 0 };
    if (await welcomeLocked(tx, customerId)) return { credited: 0, locked: WELCOME.sms };
    const { replay } = await applyLedger(tx, {
      customerId, delta: WELCOME.sms, kind: "BONUS",
      idempotencyKey: "welcome:sms:" + customerId, ref: "welcome", note: "Welcome Rewards: Text Signup",
    });
    // Founding Collectors who already topped up get the rest of their text bonus (600 total) now.
    const founding = await settleFounding(tx, customerId, { now });
    return { credited: (replay ? 0 : WELCOME.sms) + founding.credited };
  });
}

/** Unsubscribe. source: "account" (the customer), "staff" (Card Broker, on the customer's request) or "klaviyo". */
export async function leave(db: PrismaClient, customer: Pick<SiteCustomer, "id">, channel: unknown, now = new Date(), source = "account") {
  if (channel !== "email" && channel !== "sms") throw new PromoError("Choose Email or Texts.", 400);
  const data = channel === "email" ? { emailOptOutAt: now, emailSource: source, syncedAt: null } : { smsOptOutAt: now, smsSource: source, syncedAt: null };
  await db.siteMarketing.upsert({ where: { customerId: customer.id }, create: { customerId: customer.id, ...data }, update: data });
}

// ---------- Daily Giveaway ----------

/** Same shape as the Shopify proxy view, plus the site's email consent and frozen-account hold. */
export async function giveawayHeld(db: PrismaClient | Tx, customer: SiteCustomer) {
  return Boolean(customer.frozenAt || customer.closedAt);
}

/**
 * Close every elapsed site round: snapshot eligible entrants (online: email-subscribed + Whatnot visited;
 * Mail-In: neither; everyone: not held, account open, not in an excluded state), draw with the committed seed, and credit the winner's site wallet
 * in the same transaction. Runs lazily from the giveaway API; does nothing while entries are off.
 */
export async function settleDueSiteRounds(db: PrismaClient, clock = () => new Date()) {
  const shop = SITE_GIVEAWAY_SHOP;
  const cfg = await db.cardbitGiveawayConfig.findUnique({ where: { shop } });
  if (!cfg?.enabled) return 0;
  const due = await db.cardbitGiveawayRound.findMany({
    where: { shop, closedAt: null, closesAt: { lte: clock() } },
    orderBy: { closesAt: "asc" },
    take: 5,
  });
  let closed = 0;
  for (const round of due) {
    const done = await db.$transaction(
      async (tx) => {
        await lockDesk(tx, shop);
        const row = await tx.cardbitGiveawayRound.findUniqueOrThrow({ where: { shop_day: { shop, day: round.day } } });
        if (row.closedAt || row.closesAt > clock()) return false;
        // Rotating prizes (Dec 8 2026): a round nobody opened the window for still gets its prize frozen before the draw.
        await assignRoundPrize(tx, round.day);
        // Official Rules B: one Daily Giveaway win per 30 days.
        const cooldown = await recentWinners(tx, round.day);
        const events = await tx.cardbitGiveawayEvent.findMany({ where: { shop, day: round.day } });
        const ids = [...new Set(events.filter((e) => !e.voided && (e.kind === "daily" || e.kind === "mail-in")).map((e) => e.customerId))];
        const [people, marketing, customers] = await Promise.all([
          tx.cardbitGiveawayPerson.findMany({ where: { shop, customerId: { in: ids }, held: false } }),
          tx.siteMarketing.findMany({ where: { customerId: { in: ids } } }),
          tx.siteCustomer.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, frozenAt: true, closedAt: true } }),
        ]);
        const subscribed = new Set(marketing.filter(emailOn).map((m) => m.customerId));
        // Staff can enter to test, but Official Rules A3 makes them ineligible: never drawn (Trevor, Dec 4 2026).
        const active = new Set(customers.filter((c) => !c.frozenAt && !c.closedAt && !promoIneligibleEmail(c.email)).map((c) => c.id));
        // Official Rules A3 + B2/B3: everyone must be active, not held and outside the excluded states. Online
        // entries also need the Whatnot visit and email news at the drawing; Mail-In entries need neither.
        const allowed = people.filter((p) => active.has(p.customerId) && giveawayRegionOk(p.region) && !cooldown.has(p.customerId));
        const online = new Set(allowed.filter((p) => p.whatnotAt && subscribed.has(p.customerId)).map((p) => p.customerId));
        const byId = new Map(allowed.map((p) => [p.customerId, p.code]));
        const merged = new Map<string, number>();
        for (const t of giveawayTotals(events.filter((e) => e.kind !== "mail-in"), online)) merged.set(t.entrantId, t.entries);
        for (const e of events)
          if (e.kind === "mail-in" && !e.voided && byId.has(e.customerId)) merged.set(e.customerId, (merged.get(e.customerId) ?? 0) + e.entries);
        const eligible = allowed.filter((p) => merged.has(p.customerId));
        const tickets = [...merged]
          .map(([customerId, entries]) => ({ entrantId: byId.get(customerId)!, entries }))
          .sort((a, b) => a.entrantId.localeCompare(b.entrantId));
        const total = tickets.reduce((n, x) => n + x.entries, 0);
        if (!Number.isSafeInteger(total) || total > 2147483647) throw Error("Entry count requires review.");
        const code = drawWinners(tickets, 1, row.seed)[0];
        const winnerId = eligible.find((p) => p.code === code)?.customerId ?? null;
        // Cardbits prizes credit the wallet (same ledger key as before); a card moves into the winner's Vault.
        await awardRoundPrize(tx, round.day, winnerId, sha(round.day + "|" + code).slice(0, 12));
        await tx.cardbitGiveawayRound.update({
          where: { shop_day: { shop, day: round.day } },
          data: {
            closedAt: clock(), winnerId, totalEntries: total, participantCount: tickets.length,
            snapshot: tickets, snapshotHash: snapshotHash(tickets),
          },
        });
        return true;
      },
      { timeout: 30000 },
    );
    if (done) closed++;
  }
  return closed;
}

/** Daily Giveaway entries per 100 paid Cardbits before the Dec 9 2026 drawing (Trevor, Dec 6 2026); 10 from then (siteRates). */
export const SITE_ENTRIES_PER_100 = 5;

/** Official Rules B2: 10 entries per 100 paid Cardbits (5 before the Dec 9 2026 drawing) (base top-up only, never the bonus). Inside the credit transaction. */
export async function siteFundEntries(tx: Tx, customerId: string, topupId: string, paidBits: number) {
  if (!paidEntries(paidBits)) return;
  const shop = SITE_GIVEAWAY_SHOP;
  await lockDesk(tx, shop);
  if (!(await tx.cardbitGiveawayConfig.findUnique({ where: { shop } }))?.enabled) return;
  const { day } = await activeRound(tx, new Date(), shop);
  // Double Giveaway Entries event (Dec 17 2026): x2/x3 while it runs; the note keeps the multiplier on the entry.
  const boost = await paidBoost(tx);
  const entries = paidEntries(paidBits) * siteRates(day).paidPer100 * boost;
  await post(tx, { day, customerId, key: "fund:" + topupId, kind: "purchase", entries, ...(boost > 1 ? { note: `Double Giveaway Entries x${boost}` } : {}) }, shop);
}

/** A refund or chargeback voids that top-up's entries (a closed drawing's snapshot stays as drawn). */
export async function voidSiteFundEntries(tx: Tx, topupId: string) {
  const shop = SITE_GIVEAWAY_SHOP;
  await lockDesk(tx, shop);
  const event = await tx.cardbitGiveawayEvent.findUnique({ where: { shop_key: { shop, key: "fund:" + topupId } } });
  if (!event || event.voided) return;
  await tx.cardbitGiveawayEvent.update({ where: { id: event.id }, data: { voided: true } });
  const round = await tx.cardbitGiveawayRound.findUnique({ where: { shop_day: { shop, day: event.day } } });
  if (round?.closedAt)
    await tx.cardbitGiveawayAudit.create({ data: { shop, actor: "payment-review", action: "closed-draw-funding-review", detail: event.day + " " + event.key } });
}

/** Staff settings for the site's drawing (Card Broker desk, server-to-server). */
export async function setSiteGiveaway(db: PrismaClient, actor: string, input: { enabled?: unknown; rulesUrl?: unknown; freeInstructions?: unknown }) {
  const shop = SITE_GIVEAWAY_SHOP;
  let rulesUrl: string;
  try { rulesUrl = rulesLink(input.rulesUrl); } catch { throw new PromoError("Enter a Cardbit official rules page.", 400); }
  const freeInstructions = String(input.freeInstructions ?? "").trim().slice(0, 4000);
  const enabled = input.enabled === true;
  if (enabled && (!rulesUrl || !freeInstructions))
    throw new PromoError("Add the official rules and free bonus-entry instructions before opening entries.", 400);
  await db.$transaction(async (tx) => {
    await lockDesk(tx, shop);
    const data = { enabled, rulesUrl, freeInstructions };
    await tx.cardbitGiveawayConfig.upsert({ where: { shop }, create: { shop, ...data }, update: data });
    if (enabled) await activeRound(tx, new Date(), shop);
    await tx.cardbitGiveawayAudit.create({ data: { shop, actor, action: "settings", detail: JSON.stringify(data) } });
  });
}

export { drawWindow, STATES };
