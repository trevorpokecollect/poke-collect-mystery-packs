// First Pack Guarantee (Trevor, Dec 5 2026, from the rival-sites research: protected first pack, like Packz/Pickem).
//
// The first pack a collector opens after their first Cardbits purchase is protected: if the Sell Back offers for the
// cards they pulled add up to less than the pack price, the difference is added back as Bonus Cardbits, up to the cap
// (default 1,200 = $12). Paid inside the opening's transaction, once per person, keyed by customer, so a retry,
// replay, refresh or second pack never pays again. Demo and free openings never come through here.
//
// Eligible when, at the moment of the opening:
//   - the switch is on (SITE_FIRST_PACK_GUARANTEE, default on; "off" stops new awards),
//   - the customer has a credited Cardbits purchase (ledger TOPUP) and no refund or chargeback on any purchase,
//   - no pack opened since that first purchase (their first pack after paying), and no guarantee paid before,
//   - no other account sharing that purchase's card or checkout device already got one (one per person).
// The amount compares the pack price with the pulled cards' current Sell Back offers (without the Pack Pass bonus),
// the same offers the results screen shows. Ledger: kind BONUS, ref first-pack:<opening id> (promotional, separate
// from paid Cardbits).
import type { Prisma, PrismaClient } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";

type Db = PrismaClient | Prisma.TransactionClient;

export const FIRST_PACK_REF = "first-pack:";
export const FIRST_PACK_DEFAULT_CAP = 1200;

export function firstPackOn(env: Record<string, string | undefined> = process.env) {
  return (env.SITE_FIRST_PACK_GUARANTEE ?? "on").trim().toLowerCase() !== "off";
}

export function firstPackCap(env: Record<string, string | undefined> = process.env) {
  const n = Number(env.SITE_FIRST_PACK_CAP);
  return Number.isSafeInteger(n) && n >= 100 && n <= 10_000 ? n : FIRST_PACK_DEFAULT_CAP;
}

/** Bonus Cardbits due for a pack: the gap between price and Sell Back value, capped. 0 when the pull covers the price. */
export function guaranteeAmount(priceBits: number, pulledBuybackBits: number, cap = firstPackCap()) {
  if (!Number.isSafeInteger(priceBits) || priceBits <= 0) return 0;
  const gap = priceBits - Math.max(0, Math.floor(pulledBuybackBits || 0));
  return Math.max(0, Math.min(cap, gap));
}

const topupIdOf = (key: string) => /^topup:(.+):base$/.exec(key)?.[1] ?? null;

async function alreadyPaid(db: Db, customerIds: string[]) {
  if (!customerIds.length) return false;
  return (await db.siteLedger.count({ where: { customerId: { in: customerIds }, kind: "BONUS", ref: { startsWith: FIRST_PACK_REF } } })) > 0;
}

/**
 * State of the guarantee for one customer, before a purchase:
 *   "ready"   = their next pack is protected (they have paid, and not opened a pack since),
 *   "on_buy"  = not purchased yet: the first pack after their first purchase will be protected,
 *   "used"    = already paid, or they opened a pack after their first purchase, or the offer doesn't apply.
 * `excludeOpeningId` lets the opening transaction ignore the opening it just created.
 */
export async function firstPackStatus(db: Db, customerId: string, opts: { excludeOpeningId?: string; env?: Record<string, string | undefined> } = {}): Promise<"ready" | "on_buy" | "used"> {
  if (!firstPackOn(opts.env)) return "used";
  if (await alreadyPaid(db, [customerId])) return "used";
  const first = await db.siteLedger.findFirst({ where: { customerId, kind: "TOPUP", delta: { gt: 0 } }, orderBy: { createdAt: "asc" } });
  if (!first) return "on_buy";
  const reversed = await db.siteTopup.count({ where: { customerId, status: { in: ["REFUNDED", "CHARGEBACK", "CHARGEBACK_LOST"] } } });
  if (reversed) return "used";
  const since = await db.siteOpening.count({
    where: { customerId, demo: false, priceBits: { gt: 0 }, createdAt: { gte: first.createdAt }, ...(opts.excludeOpeningId ? { id: { not: opts.excludeOpeningId } } : {}) },
  });
  if (since) return "used";
  // One per person: another account that paid with the same card or from the same checkout device already got one.
  const topupId = topupIdOf(first.idempotencyKey);
  const t = topupId ? await db.siteTopup.findUnique({ where: { id: topupId }, select: { cardFingerprint: true, deviceId: true } }) : null;
  const match = [
    ...(t?.cardFingerprint ? [{ cardFingerprint: t.cardFingerprint }] : []),
    ...(t?.deviceId ? [{ deviceId: t.deviceId }] : []),
  ];
  if (match.length) {
    const others = await db.siteTopup.findMany({ where: { customerId: { not: customerId }, OR: match }, select: { customerId: true }, distinct: ["customerId"], take: 50 });
    if (await alreadyPaid(db, others.map((o) => o.customerId))) return "used";
  }
  return "ready";
}

/**
 * Inside a paid opening's transaction (the store holds the customer lock): pay the guarantee if this is the
 * customer's protected pack and the pull came in under the price. Returns the Bonus Cardbits added (0 if none).
 */
export async function firstPackForOpening(
  tx: Prisma.TransactionClient,
  customerId: string,
  opening: { id: string; priceBits: number; title: string },
  pulledBuybackBits: number,
  env: Record<string, string | undefined> = process.env,
) {
  if (!Number.isSafeInteger(opening.priceBits) || opening.priceBits <= 0) return 0;
  if ((await firstPackStatus(tx, customerId, { excludeOpeningId: opening.id, env })) !== "ready") return 0;
  const amount = guaranteeAmount(opening.priceBits, pulledBuybackBits, firstPackCap(env));
  if (amount <= 0) {
    // The protected pack covered its price: the offer is used up all the same (it covers one pack).
    return 0;
  }
  const { replay } = await applyLedger(tx, {
    customerId,
    delta: amount,
    kind: "BONUS",
    idempotencyKey: `first-pack:${customerId}`,
    ref: FIRST_PACK_REF + opening.id,
    note: `First Pack Guarantee: ${opening.title}`,
  });
  return replay ? 0 : amount;
}

/** Guarantee Bonus Cardbits per opening id, for the results screen. */
export async function firstPackByOpening(db: Db, customerId: string) {
  const rows = await db.siteLedger.findMany({ where: { customerId, kind: "BONUS", ref: { startsWith: FIRST_PACK_REF } }, select: { ref: true, delta: true } });
  return new Map(rows.map((r) => [String(r.ref).slice(FIRST_PACK_REF.length), r.delta]));
}

/** Staff pack reversal: take the guarantee bonus back (as far as the balance allows), like the 12 Days bonus. */
export async function reverseFirstPackForOpening(tx: Prisma.TransactionClient, openingId: string, reason: string) {
  const rows = await tx.siteLedger.findMany({ where: { kind: "BONUS", ref: FIRST_PACK_REF + openingId } });
  for (const r of rows) {
    const bal = (await tx.siteWallet.findUnique({ where: { customerId: r.customerId } }))?.balance ?? 0;
    const take = Math.min(r.delta, Math.max(0, bal));
    if (take > 0) await applyLedger(tx, { customerId: r.customerId, delta: -take, kind: "ADJUST", idempotencyKey: `${r.idempotencyKey}:reverse`, ref: r.ref, note: `First Pack Guarantee reversed: ${reason}`.slice(0, 190) });
  }
}
