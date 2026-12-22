// Free First Shipment (Trevor, Dec 6 2026): once an account has spent $25 of real money on Cardbit, one shipment
// ships free. "Spent" = processor-confirmed Cardbits top-ups (CREDITED or CHARGEBACK_WON, pre-tax `cents`) plus
// credited Pack Pass payments. Refunded or charged-back payments don't count. Gift card purchases don't count
// (they pay for someone else's Cardbits), same as the first top-up rules. Spend from before Dec 6 counts.
//
// One per account. It is used on the first shipment that would otherwise cost the $6 / 600 Cardbits fee, so it is
// never wasted on a shipment that already ships free (30+ cards, 10,000+ Cardbits value, Free Shipping Day). Pack Pass
// monthly free shipments are kept for later. Canceling the shipment that used it gives it back.
// Use is recorded as a SitePlayEvent "first_ship_free" with the shipment id. SITE_FIRST_SHIP_FREE=off turns it off.
import type { Prisma, PrismaClient } from "@prisma/client";
import { advisoryLock } from "../core/lock-wait.server";

type Db = PrismaClient | Prisma.TransactionClient;
export const FIRST_SHIP_EVENT = "first_ship_free";
export const FIRST_SHIP_SPEND_CENTS = 2_500;
const PAID = ["CREDITED", "CHARGEBACK_WON"];

export type FirstShip =
  | { status: "ready"; spentCents: number; needCents: number }
  | { status: "progress"; spentCents: number; needCents: number }
  | null;

export function firstShipOn(env: NodeJS.ProcessEnv = process.env) {
  return (env.SITE_FIRST_SHIP_FREE ?? "on").trim().toLowerCase() !== "off";
}

/** Real money this account has spent on Cardbit, in cents (pre-tax). */
export async function spentCents(db: Db, customerId: string) {
  const [topups, pass] = await Promise.all([
    db.siteTopup.aggregate({ where: { customerId, kind: "CARDBITS", status: { in: PAID } }, _sum: { cents: true } }),
    db.siteSubscriptionPayment.aggregate({ where: { customerId, status: "CREDITED" }, _sum: { cents: true } }),
  ]);
  return (topups._sum.cents ?? 0) + (pass._sum.cents ?? 0);
}

/** Whether a shipment (other than `exceptShipmentId`) that is still active used the free first shipment. */
async function used(db: Db, customerId: string, exceptShipmentId?: string) {
  const events = await db.sitePlayEvent.findMany({ where: { customerId, kind: FIRST_SHIP_EVENT }, select: { detail: true } });
  const ids = events
    .map((e) => (e.detail && typeof e.detail === "object" ? (e.detail as { shipmentId?: unknown }).shipmentId : null))
    .filter((id): id is string => typeof id === "string" && id !== exceptShipmentId);
  if (!ids.length) return false;
  return (await db.siteShipment.count({ where: { id: { in: ids }, customerId, status: { not: "CANCELED" } } })) > 0;
}

/** The account's free first shipment: ready, still unlocking (with progress), or null (used, or switched off). */
export async function firstShipFree(db: Db, customerId: string, env: NodeJS.ProcessEnv = process.env): Promise<FirstShip> {
  if (!firstShipOn(env)) return null;
  const [spent, isUsed] = await Promise.all([spentCents(db, customerId), used(db, customerId)]);
  if (isUsed) return null;
  return { status: spent >= FIRST_SHIP_SPEND_CENTS ? "ready" : "progress", spentCents: spent, needCents: Math.max(0, FIRST_SHIP_SPEND_CENTS - spent) };
}

/**
 * Claim the free first shipment for a shipment inside its transaction. Serialized per customer, so two shipments
 * sent at once can't both use it. Returns false when it's already used or the spend no longer qualifies
 * (for example a refund landed in between).
 */
export async function claimFirstShip(tx: Prisma.TransactionClient, customerId: string, shipmentId: string, now = new Date()) {
  await advisoryLock(tx, "first-ship-free:" + customerId);
  if (await used(tx, customerId, shipmentId)) return false;
  const spent = await spentCents(tx, customerId);
  if (spent < FIRST_SHIP_SPEND_CENTS) return false;
  await tx.sitePlayEvent.create({ data: { customerId, kind: FIRST_SHIP_EVENT, detail: { shipmentId, spentCents: spent }, createdAt: now } });
  return true;
}
