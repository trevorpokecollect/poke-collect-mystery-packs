// Mystery Bonus (Trevor, Dec 31 2026, for Sun Jan 3: picked "mystery bonus" = every $25+ top-up reveals a random bonus
// from 10% to 50%).
//
// SiteEvent kind topup_mystery: multiplier = smallest top-up in dollars. The size is rolled on the server while the payment
// is being credited, never at checkout, so nothing the browser can see gives it away and abandoning a checkout to try for
// a better one does nothing. Judged by when the checkout was started (SiteTopup.createdAt), like the Top-Up Bonus event.
//
// The bonus is saved in SiteTopup.bonusBits/eventBits/eventId, so the receipt, refunds and chargebacks handle it like any
// other event bonus; its ledger row is topup:<id>:event, note "Mystery Bonus (+N%)". The caller holds the top-up's lock and
// has just moved it from PENDING to CREDITED, so it rolls once.
//
// It adds to the other bonuses (First Top-Up Bonus +20%, One-Hour Bonus, Round Two, promo codes). Not with Double Cardbits or
// First-Hour Double Cardbits (+100%, which already take the place of an event), nor on top of a Top-Up Bonus event.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteTopup } from "@prisma/client";
import { liveEvent, longEvent } from "../engage/events.server";
import { loadStaffPreviewStarts, staffPreviewAt } from "../engage/staff-preview.server";
import { firstTopupOffer } from "./first-topup.server";

type Db = PrismaClient | Prisma.TransactionClient;

/** [bonus %, chance %]: 14.6% on average. Shown to customers as they are. */
export const MYSTERY_ODDS = [[10, 60], [15, 18], [20, 13], [30, 6], [50, 3]] as const;
export const MYSTERY_NOTE = "Mystery Bonus (+";

/** roll = 0 to 99. */
export function mysteryPct(roll: number) {
  let at = 0;
  for (const [pct, chance] of MYSTERY_ODDS) if (roll < (at += chance)) return pct;
  return MYSTERY_ODDS[0][0];
}

/** Inside the crediting transaction, before its ledger rows: rolls the bonus and saves it on the top-up (and on `t`). Null = none. */
export async function rollMysteryBonus(tx: Prisma.TransactionClient, t: SiteTopup, roll: () => number = () => randomInt(100)) {
  if (t.kind !== "CARDBITS" || t.eventBits > 0) return null;
  let ev: Awaited<ReturnType<typeof liveEvent>> | null = await liveEvent(tx, "topup_mystery", t.createdAt, { fresh: true });
  if (!ev) {
    const c = await tx.siteCustomer.findUnique({ where: { id: t.customerId }, select: { email: true } });
    await loadStaffPreviewStarts(tx);
    const early = staffPreviewAt(c?.email, t.createdAt);
    ev = early ? await liveEvent(tx, "topup_mystery", early, { fresh: true }) : null;
  }
  if (!ev || t.baseBits < Math.round(ev.multiplier) * 100) return null;
  const first = await firstTopupOffer(tx, t.customerId, { excludeTopupId: t.id, now: t.createdAt });
  if (first?.boost && !first.stacks) return null;
  const pct = mysteryPct(roll()), bits = Math.floor((t.baseBits * pct) / 100);
  const data = { bonusBits: t.bonusBits + bits, eventBits: bits, eventId: ev.id };
  await tx.siteTopup.update({ where: { id: t.id }, data });
  Object.assign(t, data);
  return { pct, bits };
}

/** For the bar and the Buy Cardbits window (30 s cache), or null. */
export async function mysteryBonusView(db: Db, now = new Date()) {
  const ev = await liveEvent(db, "topup_mystery", now);
  return ev ? { id: ev.id, title: ev.title, minDollars: Math.round(ev.multiplier), odds: MYSTERY_ODDS.map(([pct, chance]) => ({ pct, chance })), allDay: longEvent(ev), endsAt: ev.endsAt.toISOString() } : null;
}
