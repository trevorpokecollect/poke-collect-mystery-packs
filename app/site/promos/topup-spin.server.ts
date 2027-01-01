// Free Pack Spin on a $20+ top-up (Trevor, Dec 16 2026: "how expensive would it be to do a free pack spin on your
// first $20 top up for the night?", then picked "Yes, $5 average spin").
//
// SiteEvent kind topup_spin: multiplier = smallest top-up in dollars (20), capBits = the spin's average card value in
// Cardbits (500 = $5). A Cardbits top-up (kind CARDBITS, not a gift card) of at least that much whose checkout STARTED
// while the event runs (SiteTopup.createdAt, like the Top-Up Bonus) and is CREDITED earns one spin per account per
// event. A refunded or charged-back top-up doesn't count. A spin earned but not used can still be spun after the
// event ends (for SPIN_CLAIM_DAYS).
//
// The spin is the Welcome Pack spinner and draw (pickWelcomePack with the event's average): a random pack from the
// packs on sale, then a normal fair draw, price 0, cards to the vault. The opening carries promo "topup-spin:<event id>"
// so it never counts as the Welcome Pack (one per person, 7-day auto Sell Back) and earns no XP, Sparks or mission
// progress (paid openings only). One per account per event is enforced under a per-account lock in the store action.
import type { Prisma, PrismaClient } from "@prisma/client";
import { longEvent } from "../engage/events.server";
import { stockingFreeReady } from "./stocking.server";

type Db = PrismaClient | Prisma.TransactionClient;

/** How long after an event ends an earned spin can still be used. */
export const SPIN_CLAIM_DAYS = 7;
export const spinPromo = (eventId: string) => `topup-spin:${eventId}`;

type Ev = { id: string; title: string; multiplier: number; capBits: number | null; startsAt: Date; endsAt: Date };
const minCents = (e: Ev) => Math.max(500, Math.round(e.multiplier * 100));
const targetOf = (e: Ev) => (e.capBits && e.capBits >= 100 ? e.capBits : 500);
/**
 * Unlimited Free Packs (Trevor, Dec 21 2026: "the $50 top up bonus for the free pack but make it unlimited"): a topup_spin
 * event whose title says "Every" ("Free Pack for Every $50 Topped Up") gives one free pack per full minimum amount
 * topped up during it ($50 = 1, $120 = 2, $500 = 10), counted over every credited top-up started while it runs.
 * Each pack's opening carries promo "topup-spin:<event id>#<n>". Other events stay one per account.
 */
export const unlimitedSpin = (e: { title: string }) => /\bevery\b/i.test(e.title);

/**
 * Trevor, Dec 27 2026 ("replace the $25 with the $35 button for the promo"): the button, in Cardbits, that a Free Pack event on
 * an amount between $25 and $50 puts in the $25 button's place while it runs, else null. The Buy window has the same rule
 * (promoBits in cardbit-site-auth.js); the tour and the Mew page use this one.
 */
export function promoButtonBits(minDollars: number | null | undefined) {
  const b = Math.round(Number(minDollars) * 100);
  return b > 2500 && b < 5000 && b % 100 === 0 ? b : null;
}

/** Spin events live now or ended within SPIN_CLAIM_DAYS (fresh read: it decides a free pack). */
async function spinEvents(db: Db, now: Date): Promise<Ev[]> {
  return db.siteEvent.findMany({
    where: { kind: "topup_spin", startsAt: { lte: now }, endsAt: { gt: new Date(now.getTime() - SPIN_CLAIM_DAYS * 86_400_000) } },
    select: { id: true, title: true, multiplier: true, capBits: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
}

/**
 * This account's Free Pack Spin state: `ready` = an earned, unused spin (oldest first), `offer` = a live event the
 * account hasn't earned yet (for the Buy window line). Both null when nothing applies.
 */
export async function topupSpinFor(db: Db, customerId: string, now = new Date(), earliest?: Date) {
  const evs = await spinEvents(db, now);
  // Stocking Stuffers Free Pack (Dec 21 2026): the same Free Pack window and draw, earned from a paid pack's stocking.
  const stocking = () => stockingFreeReady(db, customerId, now).catch(() => null);
  if (!evs.length) return { ready: await stocking(), offer: null };
  const used = new Set(
    (await db.siteOpening.findMany({ where: { customerId, promo: { in: evs.map((e) => spinPromo(e.id)) } }, select: { promo: true } })).map((o) => o.promo),
  );
  let ready: { eventId: string; title: string; target: number; minDollars: number; endsAt: string; source?: "stocking"; left?: number; packId?: string } | null = null;
  let offer: { eventId: string; minDollars: number; target: number; endsAt: string; allDay: boolean; every?: boolean } | null = null;
  for (const e of evs) {
    if (unlimitedSpin(e)) {
      const from = earliest && earliest < e.startsAt ? earliest : e.startsAt;
      const tops = await db.siteTopup.findMany({ where: { customerId, kind: "CARDBITS", status: "CREDITED", cents: { gte: minCents(e) }, createdAt: { gte: from, lt: e.endsAt } }, select: { cents: true } });
      const earnedN = tops.reduce((n, t) => n + Math.floor(t.cents / minCents(e)), 0);
      const usedN = await db.siteOpening.count({ where: { customerId, promo: { startsWith: spinPromo(e.id) + "#" } } });
      if (earnedN > usedN && !ready) ready = { eventId: `${e.id}#${usedN + 1}`, title: e.title, target: targetOf(e), minDollars: minCents(e) / 100, endsAt: e.endsAt.toISOString(), left: earnedN - usedN };
      if (!offer && e.endsAt > now) offer = { eventId: e.id, minDollars: minCents(e) / 100, target: targetOf(e), endsAt: e.endsAt.toISOString(), allDay: longEvent(e), every: true };
      continue;
    }
    if (used.has(spinPromo(e.id))) continue;
    const earned = await db.siteTopup.findFirst({
      where: { customerId, kind: "CARDBITS", status: "CREDITED", cents: { gte: minCents(e) }, createdAt: { gte: earliest && earliest < e.startsAt ? earliest : e.startsAt, lt: e.endsAt } }, // earliest: staff preview (staff-preview.server.ts)
      select: { id: true },
    });
    if (earned && !ready) ready = { eventId: e.id, title: e.title, target: targetOf(e), minDollars: minCents(e) / 100, endsAt: e.endsAt.toISOString() };
    if (!earned && !offer && e.endsAt > now) offer = { eventId: e.id, minDollars: minCents(e) / 100, target: targetOf(e), endsAt: e.endsAt.toISOString(), allDay: longEvent(e) };
  }
  return { ready: ready ?? (await stocking()), offer };
}

/** The earned spin to use now, or null. Call inside the store transaction after lockKey(`topup-spin:<customer>`). */
export async function topupSpinToUse(db: Db, customerId: string, now = new Date(), earliest?: Date) {
  const { ready } = await topupSpinFor(db, customerId, now, earliest);
  return ready;
}
