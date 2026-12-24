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
import { applyLedger, balanceOf } from "../core/ledger.server";
import { activeTier } from "../play/subscriptions.server";
import { staffEmails } from "../shipping/staff.server";
import { hasOffer } from "./buyer-offers";
import { hasFirstPurchase } from "./promos.server";
import { welcomeOpeningIds } from "./welcome-pack.server";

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
  if (await hasFirstPurchase(db, customer.id)) return true; // a paid Pack Pass month counts as a first top-up
  return !!(await activeTier(db as PrismaClient, customer.id).catch(() => null));
}

/** JSON body + status for a locked action, or null when the account is unlocked. */
export async function lockedResponse(db: Db, customer: { id: string; email: string }, feature: string) {
  if (await unlocked(db, customer)) return null;
  return { body: { error: feature + " Unlock With Your First Top-Up.", code: TOPUP_REQUIRED }, status: 403 } as const;
}

/**
 * Chat messages, reactions and the Pull of the Week vote (Trevor, Dec 23 2026: "The more people can interact on the website,
 * maybe they'd be more comfortable paying"). With SITE_FREE_CHAT these open once the free Welcome Pack is opened (which needs
 * a confirmed email and phone), because none of them pays anything out:
 *   full    = first top-up, Pack Pass or staff: no change.
 *   free    = never paid, free pack opened: allowed, with FREE_CHAT_GAP_MS between messages.
 *   locked  = waits for the first top-up, as before.
 * Claims, bonus codes, trades, gifts, friend messages and the Spark Shop never use this.
 */
export type CommunityAccess = "full" | "free" | "locked";
export const FREE_CHAT_GAP_MS = 30_000;
export async function communityAccess(db: Db, customer: { id: string; email: string }): Promise<CommunityAccess> {
  if (await unlocked(db, customer)) return "full";
  if (!hasOffer("free-chat", customer)) return "locked";
  return (await welcomeOpeningIds(db, customer.id)).length ? "free" : "locked";
}

/** lockedResponse for the community features. `gapMs` is set for accounts that never paid. */
export async function communityLock(db: Db, customer: { id: string; email: string }, feature: string) {
  const access = await communityAccess(db, customer);
  if (access !== "locked") return { lock: null, gapMs: access === "free" ? FREE_CHAT_GAP_MS : undefined };
  const free = hasOffer("free-chat", customer);
  return { lock: { body: { error: feature + (free ? " Open Once You Open Your Free Pack." : " Unlock With Your First Top-Up."), code: free ? "free_pack_required" : TOPUP_REQUIRED }, status: 403 } as const, gapMs: undefined };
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
      const tour = r.source === "tour"; // the new-collector tour's reward is a bonus, not a Sell Back (tour.server.ts)
      const { replay } = await applyLedger(tx, {
        customerId, delta: r.bits, kind: tour ? "BONUS" : "BUYBACK", idempotencyKey: `locked:${r.id}`, ref: r.ref ?? topupId,
        note: tour ? "Tour Reward Unlocked by First Top-Up" : "Locked Cardbits Unlocked by First Top-Up",
      });
      if (!replay) credited += r.bits;
    }
    await tx.siteLockedBits.update({ where: { id: r.id }, data: { releasedAt: now, releasedRef: topupId } });
  }
  return { credited };
}

/**
 * Refund or chargeback of the top-up that unlocked the account (bug test, Dec 6 2026): take back what that top-up
 * released, as much as the balance allows, unless another credited top-up would have unlocked it anyway.
 *   - Sign-up Welcome Rewards it added (ledger "welcome:*", ref = the top-up) are removed.
 *   - Locked Cardbits it released go back to Locked (a new SiteLockedBits row for the part taken back), so a later
 *     first top-up releases them again. They are the collector's Sell Back value, not a bonus.
 * Call inside the refund/chargeback transaction, after the top-up's own Cardbits are clawed back.
 */
export async function clawUnlocks(tx: Tx, t: { id: string; customerId: string }, kind: "REFUND" | "CHARGEBACK") {
  // t.id is a top-up id or a Pack Pass payment row id (both are the ledger ref of what that purchase released).
  if (await hasFirstPurchase(tx, t.customerId, t.id)) return { welcome: 0, relocked: 0 };
  let welcome = 0, relocked = 0;
  const paid = await tx.siteLedger.findMany({ where: { customerId: t.customerId, ref: t.id, kind: "BONUS", OR: [{ idempotencyKey: { startsWith: "welcome:" } }, { idempotencyKey: { startsWith: "founding:" } }] } });
  for (const p of paid) {
    const key = p.idempotencyKey.startsWith("founding:") ? `founding-claw:${p.id}` : `welcome-claw:${p.id}`;
    if (p.delta <= 0 || (await tx.siteLedger.findUnique({ where: { idempotencyKey: key } }))) continue;
    const take = Math.min(p.delta, await balanceOf(tx, t.customerId));
    if (take <= 0) continue;
    await applyLedger(tx, { customerId: t.customerId, delta: -take, kind, idempotencyKey: key, ref: t.id, note: "Sign-Up Rewards Removed (First Top-Up Reversed)" });
    welcome += take;
  }
  const rows = await tx.siteLockedBits.findMany({ where: { customerId: t.customerId, releasedRef: t.id }, orderBy: { createdAt: "asc" } });
  for (const r of rows) {
    const key = `locked-claw:${r.id}`;
    if (r.bits <= 0 || (await tx.siteLedger.findUnique({ where: { idempotencyKey: key } }))) continue;
    const take = Math.min(r.bits, await balanceOf(tx, t.customerId));
    if (take <= 0) continue;
    await applyLedger(tx, { customerId: t.customerId, delta: -take, kind, idempotencyKey: key, ref: r.ref ?? t.id, note: "Locked Cardbits Locked Again (First Top-Up Reversed)" });
    await tx.siteLockedBits.create({ data: { customerId: t.customerId, bits: take, source: r.source, ref: r.ref, idempotencyKey: key } });
    relocked += take;
  }
  return { welcome, relocked };
}

/**
 * A first purchase that is a Pack Pass month (Trevor, Dec 6 2026: "It should act as a top up"): release what a first
 * top-up releases. Sign-up Welcome Rewards, Founding Collector Cardbits and Locked Cardbits from Sell Back, with the
 * Pack Pass payment row id as the ledger ref (clawUnlocks takes them back on its refund/chargeback). The +20% First
 * Top-Up Bonus stays a Cardbits top-up bonus. Call inside the transaction that credits the payment.
 */
export async function settlePassUnlocks(tx: Tx, customerId: string, paymentRowId: string) {
  if (await hasFirstPurchase(tx, customerId, paymentRowId)) return { welcome: 0, founding: 0, locked: 0 };
  const { settleWelcome } = await import("./promos.server");
  const { settleFounding } = await import("../waitlist/waitlist.server");
  const founding = await settleFounding(tx, customerId, { purchaseRef: paymentRowId });
  const welcome = await settleWelcome(tx, customerId, paymentRowId);
  const locked = await releaseLocked(tx, customerId, paymentRowId);
  return { welcome: welcome.credited, founding: founding.credited, locked: locked.credited };
}
