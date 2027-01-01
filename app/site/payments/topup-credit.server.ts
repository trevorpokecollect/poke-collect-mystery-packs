// What a credited Cardbits top-up really added (Dec 18 2026). Some bonuses are paid by the credit transaction as their
// own ledger rows (ref = the top-up id) and never sit in SiteTopup.bonusBits: the First Top-Up Bonus, the Two-Pack and
// Round Two Bonuses, the Invited Friend Bonus and the Collector Milestones Top-Up Boost. The "Cardbits Added" screen, the receipt email and the
// Everything Unlocked window used to show only baseBits + bonusBits, so a collector whose boost was paid saw no sign
// of it and reported it as "not applying". Everything that shows a top-up's total reads it from here.
import type { Prisma, PrismaClient } from "@prisma/client";
import { REFERRAL_FRIEND_KEY } from "../engage/referrals.server";
import { FIRST_TOPUP_KEY, isDoubleRow } from "../promos/first-topup.server";
import { MYSTERY_NOTE } from "../promos/mystery-bonus.server";
import { ROUND_TWO_KEY } from "../promos/round-two.server";
import { TWO_PACK_KEY } from "../promos/two-pack.server";

type Db = PrismaClient | Prisma.TransactionClient;

export type TopupExtra = { key: "first" | "twopack" | "roundtwo" | "friend" | "boost" | "mystery"; label: string; bits: number };

const KINDS: { key: TopupExtra["key"]; label: string; prefix: (customerId: string) => string }[] = [
  { key: "first", label: "First Top-Up Bonus", prefix: (c) => FIRST_TOPUP_KEY + c },
  { key: "twopack", label: "New Collector Bonus", prefix: (c) => TWO_PACK_KEY + c },
  { key: "roundtwo", label: "Round Two Bonus", prefix: (c) => ROUND_TWO_KEY + c },
  { key: "friend", label: "Invited Friend Bonus", prefix: (c) => REFERRAL_FRIEND_KEY + c },
  { key: "boost", label: "Top-Up Boost", prefix: (c) => `milestone-boost:${c}:` },
];

type Credited = { id: string; customerId: string; bonusBits: number; eventBits?: number };

/** The bonuses as the buyer reads them: `extras` = Bonus Cardbits paid alongside this top-up in their own rows, one line per
 *  kind (only kinds paid), and `bonusBits` = the rest of its bonus. Double Cardbits takes the event's part into its line. */
export async function topupBonuses(db: Db, t: Credited): Promise<{ bonusBits: number; extras: TopupExtra[] }> {
  const rows = await db.siteLedger.findMany({ where: { customerId: t.customerId, ref: t.id, kind: "BONUS", delta: { gt: 0 } }, select: { idempotencyKey: true, delta: true, note: true } });
  const double = rows.some(isDoubleRow), event = double ? Math.max(0, Math.min(t.eventBits ?? 0, t.bonusBits)) : 0;
  const extras = KINDS.map((k) => ({
    key: k.key, label: double && k.key === "first" ? "Double Cardbits Bonus" : k.label,
    bits: rows.filter((r) => r.idempotencyKey.startsWith(k.prefix(t.customerId))).reduce((s, r) => s + r.delta, 0) + (k.key === "first" ? event : 0),
  })).filter((x) => x.bits > 0);
  // Mystery Bonus (Jan 3 2027): its own line, and the window that reveals it reads it from here.
  const m = t.eventBits ? await db.siteLedger.findUnique({ where: { idempotencyKey: `topup:${t.id}:event` }, select: { delta: true, note: true } }) : null;
  const mystery = m?.note?.startsWith(MYSTERY_NOTE) ? m.delta : 0;
  if (mystery) extras.push({ key: "mystery", label: "Mystery Bonus", bits: mystery });
  return { bonusBits: t.bonusBits - event - mystery, extras };
}

/** Everything the top-up added: its Cardbits, its bonus, and the extras above. */
export async function topupCreditedBits(db: Db, t: Credited & { baseBits: number }) {
  const { bonusBits, extras } = await topupBonuses(db, t);
  return { bits: t.baseBits + bonusBits + extras.reduce((s, x) => s + x.bits, 0), extras };
}
