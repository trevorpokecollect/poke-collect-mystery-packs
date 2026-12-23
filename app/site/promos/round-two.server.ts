// Round Two Bonus (Trevor, Dec 23 2026): +1,000 Bonus Cardbits on the next top-up of $25 or more started within 72 hours of
// an account's first Cardbits purchase. Buyers who top up twice come back far more often than buyers who top up once, so the
// offer shows where the first $10 runs out: the pack results, the bar at the top of the site and the Buy window.
//
// Once per person. A smaller top-up in between doesn't use it up. Gift cards don't count, and an account with a refunded or
// charged-back payment doesn't get it, nor one whose payment card or checkout device already earned it on another account.
// It adds to Top-Up Bonus events, but not to a promo code (such as the ROUND2 email code): the buyer gets the bigger of the
// two, so this pays only what it adds above the code. Taken back on a refund or chargeback of that top-up.
// Ledger: kind BONUS, idempotency round-two:<customer id>, ref = top-up id. Switch: SITE_ROUND_TWO (buyer-offers.ts).
import type { Prisma, PrismaClient, SiteTopup } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { ROUND_TWO, hasOffer } from "./buyer-offers";
import { clawTopupBonus, sameBuyerGot } from "./first-topup.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;

export const ROUND_TWO_KEY = "round-two:";
const PAID = ["CREDITED", "CHARGEBACK_WON"];

/** The offer as the collector sees it, or null. `excludeTopupId`: the top-up being credited right now. */
export async function roundTwoOffer(db: Db, customer: { id: string; email: string; frozenAt?: Date | null; closedAt?: Date | null }, opts: { env?: Env; excludeTopupId?: string; now?: Date } = {}) {
  if (!hasOffer("round-two", customer, opts.env) || customer.frozenAt || customer.closedAt) return null;
  const topups = { customerId: customer.id, kind: { not: "GIFT" }, ...(opts.excludeTopupId ? { id: { not: opts.excludeTopupId } } : {}) };
  const first = await db.siteTopup.findFirst({ where: { ...topups, status: { in: PAID } }, orderBy: { createdAt: "asc" }, select: { id: true, customerId: true, createdAt: true } });
  if (!first) return null;
  const endsAt = new Date(first.createdAt.getTime() + ROUND_TWO.hours * 3600_000);
  if ((opts.now ?? new Date()) >= endsAt) return null;
  if (await db.siteLedger.findUnique({ where: { idempotencyKey: ROUND_TWO_KEY + customer.id }, select: { id: true } })) return null;
  if (await db.siteTopup.count({ where: { ...topups, status: { notIn: ["PENDING", ...PAID] } } })) return null;
  if (await sameBuyerGot(db, first, [ROUND_TWO_KEY])) return null;
  return { bits: ROUND_TWO.bits, minDollars: ROUND_TWO.minDollars, endsAt: endsAt.toISOString() };
}

/** Call inside the transaction that credits a top-up. Idempotent. Returns bits paid. */
export async function awardRoundTwo(tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId" | "baseBits" | "promoBits" | "createdAt">, env: Env = process.env) {
  if (t.baseBits < ROUND_TWO.minDollars * 100) return 0;
  const customer = await tx.siteCustomer.findUnique({ where: { id: t.customerId }, select: { id: true, email: true, frozenAt: true, closedAt: true } });
  const offer = customer && (await roundTwoOffer(tx, customer, { env, excludeTopupId: t.id, now: t.createdAt }));
  if (!offer || (await sameBuyerGot(tx, t, [ROUND_TWO_KEY]))) return 0;
  const amount = Math.max(0, offer.bits - Math.max(0, t.promoBits));
  if (!amount) return 0;
  const { replay } = await applyLedger(tx, { customerId: t.customerId, delta: amount, kind: "BONUS", idempotencyKey: ROUND_TWO_KEY + t.customerId, ref: t.id, note: "Round Two Bonus" });
  return replay ? 0 : amount;
}

export const clawRoundTwo = (tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId">, kind: "REFUND" | "CHARGEBACK") => clawTopupBonus(tx, t, kind, ROUND_TWO_KEY, "Round Two Bonus");
