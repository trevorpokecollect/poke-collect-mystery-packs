// One-Hour Bonus (Trevor, Dec 23 2026 7:44 PM CT: "If someone clicks “not now” and doesn’t top up, we should offer them a limited
// time bonus"; 7:58 PM: "Yes I’m good with 50% for one hour").
//
// "Not Now" on the tour's last step starts it, and since Dec 25 2026 (Trevor: "fix everything else and push it now") so does closing the
// Buy window opened there without paying. Never for an account with its own limits or breaks (notNow). Once ever per account: +50% on the first Cardbits purchase, up to 2,500 Bonus
// Cardbits, for the next 60 minutes on our clock. It is the First Top-Up Bonus at another size (first-topup.server.ts): the same
// ledger key, so an account, card or device gets one of them once, and a refund takes it back. It takes the place of the +20% and adds to
// a Top-Up Bonus event of any size (Trevor, Dec 24 2026: "It should add to the bonus not replace it"; the 2,500 limit is for this
// bonus alone). It never starts while Double Cardbits (first-double.server.ts) runs for the account.
// A checkout that started before the hour ended still gets it, however long the payment takes.
//
// Its terms are saved with it, so a later change here never changes an offer somebody is looking at.
// Switch: SITE_HOUR_OFFER = off | staff | half | on. Not set = whoever has the tour. "off" also ends the ones already running.
//
// First-Hour Double Cardbits (Trevor, Dec 30 2026, card "Yes, test it in the first hour"): the account's one hour starts by itself when it
// opens its free Welcome Pack, at +100% up to 5,000. About half of first-time buyers pay within an hour of that pack; a day later few do.
// It is Double Cardbits at another time (first-double.server.ts): a Top-Up Bonus event counts toward it instead of adding (stacks: false).
// It is the same saved hour, so nobody gets both: after it, Not Now has nothing more to give, and a first top-up gets the usual +20%.
// Switch: SITE_FIRST_HOUR = off | staff | half | on (buyer-offers.ts), on its own; "off" also ends the ones already running.
import type { Prisma, PrismaClient } from "@prisma/client";
import { firstHourOff, hasOffer, hourOfferOff } from "./buyer-offers";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;

export const HOUR_OFFER = { pct: 50, capBits: 2500, minutes: 60 } as const;
export const FIRST_HOUR = { pct: 100, capBits: 5000, minutes: 60, stacks: false } as const;
const keyOf = (customerId: string) => `hour-offer:${customerId}`;

/** The account's one-hour bonus while it runs, else null. `now` is when the checkout started on the money path. */
export async function hourOffer(db: Db, customerId: string, now = new Date(), env: Env = process.env) {
  const row = await db.appValue.findUnique({ where: { key: keyOf(customerId) } });
  if (!row) return null;
  try {
    const v = JSON.parse(row.value) as { pct?: unknown; capBits?: unknown; endsAt?: unknown; first?: unknown; stacks?: unknown }, endsAt = new Date(String(v.endsAt));
    if (v.first === true ? firstHourOff(env) : hourOfferOff(env)) return null;
    const pct = Number(v.pct), capBits = Number(v.capBits);
    if (!(endsAt > now) || !Number.isInteger(pct) || pct < 1 || pct > 100 || !Number.isInteger(capBits) || capBits < 1) return null;
    return { pct, capBits, endsAt: endsAt.toISOString(), stacks: v.stacks !== false };
  } catch {
    return null;
  }
}

/** Starts it. False when this account already had its hour. */
export async function startHour(db: PrismaClient, customerId: string, now = new Date()) {
  const { pct, capBits, minutes } = HOUR_OFFER;
  const value = JSON.stringify({ pct, capBits, startsAt: now.toISOString(), endsAt: new Date(now.getTime() + minutes * 60_000).toISOString() });
  const { count } = await db.appValue.createMany({ data: [{ key: keyOf(customerId), value }], skipDuplicates: true });
  return count === 1;
}

/** The free Welcome Pack was just opened: starts First-Hour Double Cardbits for an account that has it and never bought Cardbits. Runs in
 *  the pack's own transaction, so the page that shows the card already counts it. Like the One-Hour Bonus, never for someone who has ever
 *  set a limit, a cool-off or a self-exclusion for themselves. True when it started. */
export async function startFirstHour(tx: Db, customer: { id: string; email: string }, now = new Date(), env: Env = process.env) {
  if (!hasOffer("first-hour", customer, env)) return false;
  if (await tx.siteTopup.count({ where: { customerId: customer.id, kind: { not: "GIFT" }, status: { not: "PENDING" } } })) return false;
  if (await tx.sitePlayControl.count({ where: { customerId: customer.id } })) return false;
  const { pct, capBits, minutes, stacks } = FIRST_HOUR;
  const value = JSON.stringify({ first: true, pct, capBits, stacks, startsAt: now.toISOString(), endsAt: new Date(now.getTime() + minutes * 60_000).toISOString() });
  const { count } = await tx.appValue.createMany({ data: [{ key: keyOf(customer.id), value }], skipDuplicates: true });
  return count === 1;
}
