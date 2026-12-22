// 12 Days of Cardbit "Free Shipping Day" (SiteEvent kind free_shipping, Dec 14 2026). Trevor, Dec 10 2026: free accounts
// (Welcome Pack / free pack accounts that never bought Cardbits) must not use it to get around the shipping fee, and it is
// "limited to 1 ship request per customer".
//
// - Only accounts that have bought Cardbits ship free: a credited Cardbits top-up (gift card purchases don't count) or a
//   paid Pack Pass month (hasFirstPurchase), an active Pack Pass, or staff. Same test that keeps Welcome Pack cards.
//   Everyone else pays the normal fee that day.
// - One free ship request per customer per Free Shipping Day event. Use is recorded as a SitePlayEvent
//   "holiday_free_ship" {eventId, shipmentId}; canceling that shipment gives it back (same as the Free First Shipment).
// - Shipments that already ship free (30+ cards, 10,000+ Cardbits value, Daily Giveaway prize) don't use it.
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";
import { keepsWelcomeCards } from "./welcome-buyback.server";
import { advisoryLock } from "../core/lock-wait.server";

type Db = PrismaClient | Prisma.TransactionClient;
export const HOLIDAY_SHIP_EVENT = "holiday_free_ship";

export type HolidayShip =
  | { state: "ready"; eventId: string; endsAt: Date }
  | { state: "locked"; eventId: string; endsAt: Date } // no Cardbits purchase yet
  | { state: "used"; eventId: string; endsAt: Date } // this event's free ship request is used
  | null; // no Free Shipping Day running

/** Whether a shipment (other than `exceptShipmentId`) that is still active used this event's free ship request. */
async function used(db: Db, customerId: string, eventId: string, exceptShipmentId?: string) {
  const rows = await db.sitePlayEvent.findMany({ where: { customerId, kind: HOLIDAY_SHIP_EVENT }, select: { detail: true } });
  const ids = rows
    .map((r) => (r.detail && typeof r.detail === "object" ? (r.detail as { eventId?: unknown; shipmentId?: unknown }) : {}))
    .filter((d) => d.eventId === eventId && typeof d.shipmentId === "string" && d.shipmentId !== exceptShipmentId)
    .map((d) => d.shipmentId as string);
  if (!ids.length) return false;
  return (await db.siteShipment.count({ where: { id: { in: ids }, customerId, status: { not: "CANCELED" } } })) > 0;
}

/** This customer's Free Shipping Day status right now. */
export async function holidayShipFor(db: Db, customer: { id: string; email: string }, now = new Date(), opts: { fresh?: boolean } = {}): Promise<HolidayShip> {
  const ev = await liveEvent(db, "free_shipping", now, { fresh: opts.fresh });
  if (!ev) return null;
  const base = { eventId: ev.id, endsAt: ev.endsAt };
  if (!(await keepsWelcomeCards(db, customer))) return { state: "locked", ...base };
  if (await used(db, customer.id, ev.id)) return { state: "used", ...base };
  return { state: "ready", ...base };
}

/**
 * Claim this event's free ship request for a shipment inside its transaction. Serialized per customer, so two ship
 * requests sent at once can't both ship free. False when it's already used or the account no longer qualifies.
 */
export async function claimHolidayShip(tx: Prisma.TransactionClient, customer: { id: string; email: string }, eventId: string, shipmentId: string, now = new Date()) {
  await advisoryLock(tx, "holiday-free-ship:" + customer.id);
  if (await used(tx, customer.id, eventId, shipmentId)) return false;
  if (!(await keepsWelcomeCards(tx, customer))) return false;
  await tx.sitePlayEvent.create({ data: { customerId: customer.id, kind: HOLIDAY_SHIP_EVENT, detail: { eventId, shipmentId }, createdAt: now } });
  return true;
}
