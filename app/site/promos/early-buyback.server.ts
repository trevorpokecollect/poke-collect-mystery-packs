// Early Buyback (Trevor, Dec 11 2026: "We may have to buy back low end cards early, we just don't have time to keep up
// with these until the buybacks happen ... do it as a promotion and buyback at 100% for accounts that are still locked so
// that they can use those credits ... see which accounts have been the least active and are still locked, and then only
// notify them via notification on the website so next time they log in they have more Cardbits." Scope picked on the
// decision card: free Welcome Pack cards under $4).
//
// One pass, run once per run id (SITE_EARLY_BUYBACK=<run id>, e.g. "dec11"):
//   - Accounts that never paid (same test as the Welcome Pack buyback: no credited Cardbits top-up, no paid Pack Pass
//     month, not staff), not closed or frozen, and inactive for EARLY_BUYBACK_INACTIVE_DAYS (3): no visit, sign-in or
//     pack opening since then.
//   - Their held (VAULTED) free Welcome Pack cards priced under EARLY_BUYBACK_UNDER (400 Cardbits = $4). Singles only.
//     Cards requested for shipping are never touched.
//   - Sold back for 100% of the card's Cardbit price (rounded per copy). The normal Sell Back offer is a BUYBACK ledger
//     row; the extra up to 100% is its own BONUS row (promotional credit stays identifiable). All of it goes to the
//     wallet now: Locked Cardbits do not apply to this promotion, so they can spend it right away.
//   - One bell notice per account (no email, no text), written in the same transaction as that account's sell backs, so
//     nobody is paid without a bell (Dec 11 2026 fix). Each run first sends a bell to anyone an earlier, interrupted
//     pass bought back without one (owedBells).
// The run id is recorded in SiteSharedValue "early-buyback:<id>" with the counts, so redeploys never run it again.
// Ledger keys "early-buyback:<copy id>" make every copy pay at most once even if two processes raced.
import type { PrismaClient } from "@prisma/client";
import { StoreError, lockKey, quoteSellBack, sellBackCopy } from "../store/store.server";
import { addNotice } from "../engage/notices.server";
import { priceKey } from "../core/stock.server";
import { keepsWelcomeCards } from "./welcome-buyback.server";
import { onceAcrossCopies } from "../core/lease.server";

export const EARLY_BUYBACK_INACTIVE_DAYS = 3;
export const EARLY_BUYBACK_UNDER = 400;
const DAY = 864e5;
/** Free openings that are not the Welcome Pack. */
const NOT_WELCOME = (packId: string) => packId.startsWith("spin-") || packId === "sparks-shop" || packId === "holiday-advent";

export type EarlyTarget = { customerId: string; email: string; lastActive: Date; copies: { id: string; title: string; retail: number }[] };

/** Latest visit, sign-in or pack opening (or the account's creation). */
export async function lastActiveAt(db: PrismaClient, c: { id: string; createdAt: Date }) {
  const [v, s, o] = await Promise.all([
    db.siteVisit.aggregate({ where: { customerId: c.id }, _max: { lastSeenAt: true } }),
    db.siteSession.aggregate({ where: { customerId: c.id }, _max: { createdAt: true } }),
    db.siteOpening.aggregate({ where: { customerId: c.id }, _max: { createdAt: true } }),
  ]);
  return new Date(Math.max(c.createdAt.getTime(), ...[v._max.lastSeenAt, s._max.createdAt, o._max.createdAt].map((d) => d?.getTime() ?? 0)));
}

/** Who and what the pass would buy back right now. Read-only. */
export async function earlyBuybackTargets(db: PrismaClient, now = new Date()): Promise<EarlyTarget[]> {
  const openings = await db.siteOpening.findMany({ where: { priceBits: 0, demo: false, promo: null, reversedAt: null }, select: { id: true, customerId: true, packId: true } });
  const welcome = openings.filter((o) => !NOT_WELCOME(o.packId));
  const byCustomer = new Map<string, string[]>();
  for (const o of welcome) byCustomer.set(o.customerId, [...(byCustomer.get(o.customerId) ?? []), o.id]);
  const cutoff = now.getTime() - EARLY_BUYBACK_INACTIVE_DAYS * DAY;
  const out: EarlyTarget[] = [];
  for (const [customerId, openingIds] of byCustomer) {
    const held = await db.siteCopy.findMany({
      where: { openingId: { in: openingIds }, ownerId: customerId, status: "VAULTED", demo: false, kind: "card" },
      select: { id: true, title: true, printingKey: true, condition: true, retailBits: true },
    });
    if (!held.length) continue;
    const customer = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { id: true, email: true, createdAt: true, closedAt: true, frozenAt: true, signupMethod: true } });
    if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") continue;
    const last = await lastActiveAt(db, customer);
    if (last.getTime() > cutoff) continue;
    if (await keepsWelcomeCards(db, customer)) continue;
    const prices = new Map((await db.sitePrice.findMany({ where: { printingKey: { in: held.map((c) => priceKey(c.printingKey, c.condition)) } }, select: { printingKey: true, retailBits: true } })).map((p) => [p.printingKey, p.retailBits]));
    const copies = held
      .map((c) => ({ id: c.id, title: c.title, retail: c.retailBits ?? prices.get(priceKey(c.printingKey, c.condition)) ?? 0 }))
      .filter((c) => c.retail > 0 && c.retail < EARLY_BUYBACK_UNDER);
    if (copies.length) out.push({ customerId, email: customer.email, lastActive: last, copies });
  }
  return out;
}

export type EarlyResult = { accounts: number; cards: number; paid: number; bonus: number; skipped: number };

/** Runs the pass. dryRun = count only. */
export async function runEarlyBuyback(db: PrismaClient, runId: string, now = new Date(), dryRun = false): Promise<EarlyResult> {
  const targets = await earlyBuybackTargets(db, now);
  const res: EarlyResult = { accounts: 0, cards: 0, paid: 0, bonus: 0, skipped: 0 };
  if (dryRun) {
    for (const t of targets) { res.accounts++; res.cards += t.copies.length; res.paid += t.copies.reduce((s, c) => s + c.retail, 0); }
    return res;
  }
  for (const t of targets) {
    const done = await db.$transaction(async (tx) => {
      await lockKey(tx, `site-customer:${t.customerId}`);
      if (await keepsWelcomeCards(tx, { id: t.customerId, email: t.email })) return []; // paid a moment ago: keeps them
      const out: { title: string; bits: number; bonus: number }[] = [];
      for (const c of t.copies) {
        try {
          const q = await quoteSellBack(tx, t.customerId, c.id, 0);
          const target = Math.max(q.offer, c.retail); // 100% of the Cardbit price, never less than the normal offer
          const extra = target - q.offer;
          const key = `early-buyback:${c.id}`;
          await sellBackCopy(tx, t.customerId, { copy: q.copy, offer: target, promoBits: extra }, key, false);
          if (extra) await tx.siteLedger.updateMany({ where: { idempotencyKey: `${key}:sbb` }, data: { note: `Early Buyback Bonus (100%): ${q.copy.title}` } });
          await tx.siteLedger.updateMany({ where: { idempotencyKey: key }, data: { note: `Early Buyback at 100% of Welcome Pack card: ${q.copy.title}` } });
          out.push({ title: q.copy.title, bits: target, bonus: extra });
        } catch (e) {
          if (!(e instanceof StoreError)) throw e; // moved, shipped or no offer: leave it
          res.skipped++;
        }
      }
      if (out.length && !(await tx.siteNotice.findUnique({ where: { dedupeKey: noticeKey(t.customerId, runId) }, select: { id: true } })))
        await addNotice(tx, t.customerId, bell(out.map((x) => x.title), out.reduce((s, x) => s + x.bits, 0), runId));
      return out;
    }, { timeout: 20_000 });
    if (!done.length) continue;
    const total = done.reduce((s, x) => s + x.bits, 0);
    res.accounts++; res.cards += done.length; res.paid += total; res.bonus += done.reduce((s, x) => s + x.bonus, 0);
  }
  return res;
}

const NOTICE_PREFIX = "early-buyback:";
const noticeKey = (customerId: string, runId: string) => `${customerId}:${NOTICE_PREFIX}${runId}`.slice(0, 190);
function bell(titles: string[], total: number, runId: string) {
  return {
    kind: "sellback",
    title: `We Bought Back Your ${titles.length === 1 ? "Card" : "Cards"} at 100%`,
    body: `${titles.join(", ")} sold back for ${total.toLocaleString("en-US")} Cardbits, the full card price. They're in your balance now. Open a pack with them.`,
    href: "/packs",
    dedupeKey: NOTICE_PREFIX + runId,
  };
}

/**
 * Bells owed from an interrupted pass: accounts with Early Buyback ledger rows (keys "early-buyback:<copy id>", plus
 * "...:sbb" for the bonus) in the last 14 days and no Early Buyback bell at all. Sends one bell each, under this run id
 * (addNotice dedupes on it, so a repeat sends nothing). Pays nothing.
 */
export async function owedBells(db: PrismaClient, runId: string, now = new Date()) {
  const rows = await db.siteLedger.findMany({
    where: { idempotencyKey: { startsWith: "early-buyback:" }, createdAt: { gte: new Date(now.getTime() - 14 * DAY) } },
    select: { customerId: true, idempotencyKey: true, delta: true, note: true },
  });
  const by = new Map<string, { titles: string[]; total: number }>();
  for (const r of rows) {
    const b = by.get(r.customerId) ?? { titles: [], total: 0 };
    b.total += r.delta;
    if (!r.idempotencyKey.endsWith(":sbb")) b.titles.push((r.note ?? "").replace(/^Early Buyback at 100% of Welcome Pack card: /, "") || "Welcome Pack card");
    by.set(r.customerId, b);
  }
  let sent = 0;
  for (const [customerId, b] of by) {
    if (!b.titles.length || b.total <= 0) continue;
    const has = await db.siteNotice.findFirst({ where: { customerId, dedupeKey: { startsWith: `${customerId}:${NOTICE_PREFIX}` } }, select: { id: true } });
    if (has) continue;
    if (await addNotice(db, customerId, bell(b.titles, b.total, runId)).catch(() => null)) sent++;
  }
  return sent;
}

const runKey = (id: string) => `early-buyback:${id}`;

/** Boot hook: runs once per SITE_EARLY_BUYBACK run id, about 2 minutes after start, on one process only. */
export function startEarlyBuyback(db: PrismaClient, env: NodeJS.ProcessEnv = process.env) {
  const runId = (env.SITE_EARLY_BUYBACK ?? "").trim();
  if (!runId || runId === "off" || env.CARDBIT_SITE !== "on" || env.NODE_ENV !== "production") return;
  setTimeout(() => {
    void onceAcrossCopies(db, runKey(runId), 30 * 60_000, async () => {
      if (await db.siteSharedValue.findUnique({ where: { key: runKey(runId) } })) return; // already ran
      const startedAt = new Date();
      const bells = await owedBells(db, runId, startedAt);
      if (bells) console.log("[early-buyback] " + JSON.stringify({ runId, owedBells: bells }));
      const r = await runEarlyBuyback(db, runId, startedAt);
      await db.siteSharedValue.create({ data: { key: runKey(runId), value: r, at: startedAt } });
      console.log("[early-buyback] " + JSON.stringify({ runId, ...r }));
    }).catch((e) => console.error("[early-buyback] failed", (e as Error).message));
  }, 120_000).unref();
}
