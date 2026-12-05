// Targeted shipping hold (Trevor, Dec 1 2026), on top of the risk review in payments/risk.server.ts:
//  - New money: a shipment requested within 72 hours of the account's latest paid top-up or plan payment waits
//    until 72 hours after that payment. Most stolen-card fraud surfaces in that window (Radar early fraud
//    warnings, quick disputes). Accounts 30+ days old with a clean payment history skip it. A redeemed gift card
//    counts as new money for the account that redeemed it (from the moment it was redeemed); buying a gift card
//    doesn't put the buyer's own shipments on hold.
//  - Big shipments: over $250 of cards (25,000 Cardbits at Cardbit price) from an account under 30 days old
//    need a staff OK before a label can be bought.
// Staff ("trusted" risk status or SITE_STAFF_EMAILS) skip both. Staff can release any hold from the shipping desk.
import type { PrismaClient } from "@prisma/client";

export const NEW_MONEY_HOLD_HOURS = 72;
export const TRUSTED_ACCOUNT_DAYS = 30;
/** Shipments worth more than this (Cardbits; 100 = $1) from newer accounts need a staff OK. */
export const BIG_SHIPMENT_BITS = 25_000;

const BAD_TOPUP = ["REFUNDED", "CHARGEBACK", "CHARGEBACK_LOST"];
const BAD_PLAN = ["REFUNDED", "CHARGEBACK"];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type ShipHold = { holdUntil: Date | null; approvalNeeded: boolean; reasons: string[] };
export const NO_HOLD: ShipHold = { holdUntil: null, approvalNeeded: false, reasons: [] };

type Db = Pick<PrismaClient, "siteCustomer" | "siteTopup" | "siteSubscriptionPayment" | "siteGiftCard">;

export async function shipHoldFor(
  db: Db,
  input: { customerId: string; valueBits: number; staff?: boolean },
  now = new Date(),
): Promise<ShipHold> {
  if (input.staff) return NO_HOLD;
  const c = await db.siteCustomer.findUnique({ where: { id: input.customerId }, select: { createdAt: true, riskStatus: true } });
  if (!c || c.riskStatus === "trusted") return NO_HOLD;
  const [lastTopup, lastPlan, badTopups, badPlans, lastGift] = await Promise.all([
    db.siteTopup.findFirst({ where: { customerId: input.customerId, kind: "CARDBITS", status: { in: ["CREDITED", "CHARGEBACK_WON"] } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.siteSubscriptionPayment.findFirst({ where: { customerId: input.customerId, status: "CREDITED" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.siteTopup.count({ where: { customerId: input.customerId, status: { in: BAD_TOPUP } } }),
    db.siteSubscriptionPayment.count({ where: { customerId: input.customerId, status: { in: BAD_PLAN } } }),
    db.siteGiftCard.findFirst({ where: { redeemedBy: input.customerId }, orderBy: { redeemedAt: "desc" }, select: { redeemedAt: true } }),
  ]);
  const newer = now.getTime() - c.createdAt.getTime() < TRUSTED_ACCOUNT_DAYS * DAY;
  const clean = !newer && badTopups + badPlans === 0;
  const reasons: string[] = [];
  let holdUntil: Date | null = null;
  if (!clean) {
    const last = [lastTopup?.createdAt, lastPlan?.createdAt, lastGift?.redeemedAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0];
    if (last && last.getTime() + NEW_MONEY_HOLD_HOURS * HOUR > now.getTime()) {
      holdUntil = new Date(last.getTime() + NEW_MONEY_HOLD_HOURS * HOUR);
      reasons.push("new_money");
    }
  }
  const approvalNeeded = newer && input.valueBits > BIG_SHIPMENT_BITS;
  if (approvalNeeded) reasons.push("big_shipment");
  return { holdUntil, approvalNeeded, reasons };
}

/** Why a label can't be bought yet, or null when the shipment may go out. */
export function holdBlocker(s: { holdUntil: Date | null; approvalNeeded: boolean; approvedAt: Date | null }, now = new Date()) {
  if (s.approvedAt) return null;
  if (s.approvalNeeded) return "This shipment needs a staff OK (over $250 from an account under 30 days old). Release it first.";
  if (s.holdUntil && s.holdUntil > now) return `This shipment is on a new-payment hold until ${s.holdUntil.toISOString()}. Release it to ship now.`;
  return null;
}
