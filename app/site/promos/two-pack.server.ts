// Two-Pack Offer (Trevor, Dec 23 2026): "Your First $10 Opens Two Packs". An account's first Cardbits purchase adds
// twoPackBits() (300) Bonus Cardbits on top of the First Top-Up Bonus: $10 = 1,000 + 200 + 500 sign-up Cardbits + 300 =
// 2,000, two Mystery or two Japanese Packs. A flat amount on any first purchase, once per person.
//
// Paid inside the transaction that credits the top-up, before the First Top-Up Bonus (whose row ends the offer), under the
// same rules: never bought before, not frozen or closed, and no other account with that payment card or checkout device got
// a first-purchase bonus. Unlike that bonus it is still paid in full during a 20%+ Top-Up Bonus event, or $10 would stop
// short of two packs. Taken back on a refund or chargeback.
// Ledger: kind BONUS, idempotency two-pack:<customer id>, ref = top-up id. Switch: SITE_TWO_PACK_OFFER (buyer-offers.ts).
import type { Prisma, SiteTopup } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { hasOffer, twoPackBits } from "./buyer-offers";
import { FIRST_TOPUP_KEY, clawTopupBonus, firstTopupOffer, sameBuyerGot } from "./first-topup.server";

export const TWO_PACK_KEY = "two-pack:";

/** Call inside the transaction that credits a top-up, before awardFirstTopup. Idempotent. Returns bits paid. */
export async function awardTwoPack(tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId" | "createdAt">, env: Record<string, string | undefined> = process.env) {
  const customer = await tx.siteCustomer.findUnique({ where: { id: t.customerId }, select: { id: true, email: true } });
  if (!hasOffer("two-pack", customer, env)) return 0;
  const offer = await firstTopupOffer(tx, t.customerId, { env, excludeTopupId: t.id, now: t.createdAt });
  if (!offer || offer.boost) return 0; // Double Cardbits takes its place
  if (await sameBuyerGot(tx, t, [FIRST_TOPUP_KEY, TWO_PACK_KEY])) return 0;
  const bits = twoPackBits(env);
  const { replay } = await applyLedger(tx, { customerId: t.customerId, delta: bits, kind: "BONUS", idempotencyKey: TWO_PACK_KEY + t.customerId, ref: t.id, note: "New Collector Bonus" });
  return replay ? 0 : bits;
}

export const clawTwoPack = (tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId">, kind: "REFUND" | "CHARGEBACK") => clawTopupBonus(tx, t, kind, TWO_PACK_KEY, "New Collector Bonus");
