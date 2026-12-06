// Top-Up Lock (Trevor, Dec 6 2026): "lock trades, chat, daily spins, and any rewards earned anywhere else until
// they top up" plus Locked Cardbits ("half of Sell Back waits until any top-up"; never phrased as a rate).
//
// An account is unlocked once it has a credited (processor-confirmed) Cardbits top-up (gift card purchases don't
// count), an active Pack Pass, or is staff. Until then:
//   - Mission and badge claims, the share reward, Spark Shop cards, bonus codes, trades, chat messages/emotes/reactions
//     and friend messages refuse with code "topup_required". Missions, badges and the Pokédex still count progress.
//   - Daily Spins, Daily Check-In (its streak boosts spin odds) and Advent doors are prize features under the Official
//     Rules ("no purchase necessary"), so they stay open unless SITE_LOCK_SPINS=on (asked Trevor, Dec 6 2026).
//   - Sell Back credits part of each offer now and keeps the rest in SiteLockedBits until the first top-up.
// Always open (no purchase necessary): the Daily Giveaway free entry and mail-in entry, the free Welcome Pack,
// opening packs, Sell Back itself, shipping, and reading chat.
// SITE_TOPUP_LOCK=off turns all of it off (accounts behave as before; locked rows still release at a top-up).
import type { Prisma, PrismaClient } from "@prisma/client";
import { applyLedger } from "../core/ledger.server";
import { activeTier } from "../play/subscriptions.server";
import { staffEmails } from "../shipping/staff.server";
import { hasCreditedTopup } from "./promos.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const topupLockOn = (env: NodeJS.ProcessEnv = process.env) => (env.SITE_TOPUP_LOCK ?? "on").trim().toLowerCase() !== "off";

export const TOPUP_REQUIRED = "topup_required";

/** Daily Spins, Check-In and Advent doors: locked only when SITE_LOCK_SPINS=on (prize features; see above). */
export const spinLockOn = (env: NodeJS.ProcessEnv = process.env) => topupLockOn(env) && (env.SITE_LOCK_SPINS ?? "off").trim().toLowerCase() === "on";

/** True when the Top-Up Lock doesn't apply to this account. */
export async function unlocked(db: Db, customer: { id: string; email: string }) {
  if (!topupLockOn()) return true;
  if (staffEmails().has(customer.email.trim().toLowerCase())) return true;
  if (await hasCreditedTopup(db, customer.id)) return true;
  return !!(await activeTier(db as PrismaClient, customer.id).catch(() => null));
}

/** JSON body + status for a locked action, or null when the account is unlocked. */
export async function lockedResponse(db: Db, customer: { id: string; email: string }, feature: string) {
  if (await unlocked(db, customer)) return null;
  return { body: { error: feature + " Unlock With Your First Top-Up.", code: TOPUP_REQUIRED }, status: 403 } as const;
}

/** Sell Back split while locked: what the wallet gets now and what waits. Locked part rounds down. */
export function splitOffer(offer: number) {
  const locked = Math.floor(offer / 2);
  return { now: offer - locked, locked };
}

export async function lockedBits(db: Db, customerId: string) {
  const r = await db.siteLockedBits.aggregate({ where: { customerId, releasedAt: null }, _sum: { bits: true } });
  return r._sum.bits ?? 0;
}

/** Moves every waiting Locked Cardbits row to the wallet. Call inside the transaction that credits a top-up. */
export async function releaseLocked(tx: Tx, customerId: string, topupId: string, now = new Date()) {
  const rows = await tx.siteLockedBits.findMany({ where: { customerId, releasedAt: null }, orderBy: { createdAt: "asc" } });
  let credited = 0;
  for (const r of rows) {
    if (r.bits > 0) {
      const { replay } = await applyLedger(tx, {
        customerId, delta: r.bits, kind: "BUYBACK", idempotencyKey: `locked:${r.id}`, ref: r.ref ?? topupId,
        note: "Locked Cardbits Unlocked by First Top-Up",
      });
      if (!replay) credited += r.bits;
    }
    await tx.siteLockedBits.update({ where: { id: r.id }, data: { releasedAt: now, releasedRef: topupId } });
  }
  return { credited };
}
