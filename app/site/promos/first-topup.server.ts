// First Top-Up Bonus (Trevor, Dec 5 2026 night, decision card "+20% first top-up, 24 hours"; Dec 6 2026 10:42 AM CT:
// keep it for anyone's first purchase with no cap, so the defaults are now no deadline and no cap).
//
// Most new collectors open packs on free and Sell Back Cardbits and never buy. Collectors who have never bought
// Cardbits get a one-time offer: their first Cardbits purchase started within 24 hours earns +20% Bonus Cardbits,
// up to 1,000. The 24 hours start at their first real pack opening (that is when the Buy nudge first shows on the
// results screen), or at SITE_FIRST_TOPUP_FROM when that is later, so collectors who opened before launch of this
// offer get a full 24 hours too.
//
// Paid inside the transaction that credits the top-up, once per person, keyed by customer, so a webhook retry or
// replay never pays twice. The window is checked against when the checkout was started (SiteTopup.createdAt), so a
// purchase started before the countdown ends still earns it. Not paid when another account sharing that payment's
// card or checkout device already received it. Taken back on refund or chargeback (clawFirstTopup).
// Ledger: kind BONUS, idempotency first-topup:<customer id>, ref = top-up id (promotional, separate from paid).
//
// Switches: SITE_FIRST_TOPUP_BONUS=on (default off), SITE_FIRST_TOPUP_PCT (20), SITE_FIRST_TOPUP_CAP (0 = no cap; else
// 100–100,000), SITE_FIRST_TOPUP_HOURS (0 = no deadline and no opening needed; else 1–168 hours from the first opening),
// SITE_FIRST_TOPUP_FROM (ISO time; optional, only used with a deadline).
import type { Prisma, PrismaClient, SiteTopup } from "@prisma/client";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { doubleBits, doubleFor, doubleOffer, doubleRunning } from "./first-double.server";
import { asFirstCode, codeRunning, firstCodeOffer, firstCodes, saveFirstCode } from "./first-code.server";
import { hourOffer } from "./hour-offer.server";
import { PromoCodeError } from "./promo-codes.server";

type Db = PrismaClient | Prisma.TransactionClient;
type Env = Record<string, string | undefined>;

export const FIRST_TOPUP_KEY = "first-topup:";
/** A Top-Up Bonus event of this % or more doesn't stack with the First Top-Up Bonus (Dec 22 2026). */
export const NO_STACK_EVENT_PCT = 20;

const int = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : def;
};

export function firstTopupConfig(env: Env = process.env) {
  const from = env.SITE_FIRST_TOPUP_FROM ? new Date(env.SITE_FIRST_TOPUP_FROM) : null;
  return {
    on: (env.SITE_FIRST_TOPUP_BONUS ?? "off").trim().toLowerCase() === "on",
    pct: int(env.SITE_FIRST_TOPUP_PCT, 20, 1, 50),
    capBits: env.SITE_FIRST_TOPUP_CAP?.trim() === "0" ? 0 : int(env.SITE_FIRST_TOPUP_CAP, 0, 100, 100_000),
    hours: env.SITE_FIRST_TOPUP_HOURS?.trim() === "0" ? 0 : int(env.SITE_FIRST_TOPUP_HOURS, 0, 1, 168),
    from: from && !Number.isNaN(from.getTime()) ? from : null,
  };
}

/** Bonus for a first purchase of `baseBits` paid Cardbits: pct of it, rounded down, capped when capBits > 0. */
export function firstTopupAmount(baseBits: number, cfg = firstTopupConfig()) {
  if (!Number.isSafeInteger(baseBits) || baseBits <= 0) return 0;
  const bonus = Math.floor((baseBits * cfg.pct) / 100);
  return cfg.capBits > 0 ? Math.min(cfg.capBits, bonus) : bonus;
}

/** `boost` = a limited-time size in place of the normal bonus; `stacks` = a Top-Up Bonus event adds to it, whatever its size. */
export type FirstTopupOffer = { pct: number; capBits: number | null; endsAt: string | null; boost?: true; stacks?: true; basePct?: number };

/** What the First Top-Up Bonus pays on a purchase that also got `eventBits` from a Top-Up Bonus event. The crediting and the tour's
 *  last step both use it (the Buy window: firstTopupBonus in cardbit-site-auth.js).
 *  Normal: added to an event under 20%; with a bigger one the buyer gets the larger of the two (Trevor, Dec 22 2026, for
 *  Christmas Day's 20%), so this pays only what it adds above the event (nothing at 20% vs 20%).
 *  One-Hour Bonus and an email's code: always added to the event (Trevor, Dec 24 2026: "It should add to the bonus not replace it").
 *  Double Cardbits (its own days, or an account's first hour): the event counts toward it, and the usual bonus plus the event is paid when that is more (from about $167 with a
 *  10% event, Dec 26 2026). */
export function firstTopupPart(baseBits: number, eventBits: number, offer: Pick<FirstTopupOffer, "pct" | "capBits" | "boost" | "stacks">, cfg = firstTopupConfig()) {
  const normal = firstTopupAmount(baseBits, cfg), boost = { pct: offer.pct, capBits: offer.capBits ?? 0 };
  const beside = eventBits > 0 && eventBits * 100 >= NO_STACK_EVENT_PCT * baseBits - 100 ? Math.max(0, normal - eventBits) : normal;
  if (!offer.boost) return beside;
  return offer.stacks ? doubleBits(baseBits, boost, beside) : Math.max(0, doubleBits(baseBits, boost, beside + eventBits) - eventBits);
}

/**
 * The offer as the collector sees it, or null. `boost` = Double Cardbits (first-double.server.ts), the One-Hour Bonus or First-Hour
 * Double Cardbits (hour-offer.server.ts) or an email's code (first-code.server.ts) in place of the normal bonus: one of them, never two. `excludeTopupId` lets the crediting transaction ignore the top-up it
 * is crediting right now. Any earlier credited, refunded or charged-back purchase ends the offer.
 */
export async function firstTopupOffer(db: Db, customerId: string, opts: { env?: Env; excludeTopupId?: string; now?: Date } = {}): Promise<FirstTopupOffer | null> {
  const cfg = firstTopupConfig(opts.env);
  if (!cfg.on) return null;
  const customer = await db.siteCustomer.findUnique({ where: { id: customerId }, select: { closedAt: true, frozenAt: true, signupMethod: true } });
  if (!customer || customer.closedAt || customer.frozenAt || customer.signupMethod === "demo") return null;
  const bought = await db.siteTopup.count({
    where: { customerId, kind: { not: "GIFT" }, status: { not: "PENDING" }, ...(opts.excludeTopupId ? { id: { not: opts.excludeTopupId } } : {}) },
  });
  if (bought) return null;
  if (await db.siteLedger.count({ where: { customerId, kind: "TOPUP", delta: { gt: 0 } } }) > (opts.excludeTopupId ? 1 : 0)) return null;
  if (await db.siteLedger.findUnique({ where: { idempotencyKey: FIRST_TOPUP_KEY + customerId } })) return null;
  const now = opts.now ?? new Date();
  const dbl = await doubleOffer(db, { fresh: !!opts.excludeTopupId, at: now });
  if (doubleRunning(dbl, now) && (await doubleFor(db, customerId, dbl)))
    return { pct: dbl.pct, capBits: dbl.capBits, endsAt: dbl.endsAt.toISOString(), boost: true, basePct: cfg.pct };
  const [hour, code] = await Promise.all([hourOffer(db, customerId, now, opts.env), firstCodeOffer(db, customerId, now, { fresh: !!opts.excludeTopupId })]);
  const timed = hour && code ? (code.pct > hour.pct || (code.pct === hour.pct && code.endsAt > hour.endsAt) ? code : hour) : (hour ?? code);
  if (timed) {
    const { stacks = true, ...size } = timed as typeof timed & { stacks?: boolean };
    return { ...size, boost: true, ...(stacks ? { stacks } : {}), basePct: cfg.pct };
  }
  if (cfg.hours === 0) return { pct: cfg.pct, capBits: cfg.capBits || null, endsAt: null as string | null };
  const first = await db.siteOpening.findFirst({ where: { customerId, demo: false }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  if (!first) return null; // the nudge (and the countdown) starts after their first real opening
  const start = cfg.from && cfg.from > first.createdAt ? cfg.from : first.createdAt;
  const endsAt = new Date(start.getTime() + cfg.hours * 3600_000);
  if (now >= endsAt) return null;
  return { pct: cfg.pct, capBits: cfg.capBits || null, endsAt: endsAt.toISOString() as string | null };
}

/** An email's first top-up code, from its link or the Promo Code box: saves it on an account that never bought Cardbits and returns the
 *  offer the account has now (Double Cardbits while that runs). Null when it isn't one of those codes, PromoCodeError when it can't be used. */
export async function claimFirstCode(db: PrismaClient, customerId: string, raw: unknown, opts: { now?: Date; env?: Env } = {}) {
  const code = asFirstCode(raw), now = opts.now ?? new Date();
  if (!code) return null;
  const c = (await firstCodes(db, { fresh: true })).find((x) => x.code === code);
  if (!c) throw new PromoCodeError("That promo code isn't valid.");
  if (now < c.startsAt) throw new PromoCodeError("That promo code isn't active yet.");
  if (!codeRunning(c, now)) throw new PromoCodeError("That promo code has expired.");
  if (!(await firstTopupOffer(db, customerId, { now, env: opts.env }))) throw new PromoCodeError("That promo code is for your first top-up only.");
  await saveFirstCode(db, customerId, code);
  return firstTopupOffer(db, customerId, { now, env: opts.env });
}

const NOTE = "First Top-Up Bonus (+";
/** Double Cardbits' ledger row (first-double.server.ts). An event counts toward it, so where a top-up is shown the row and the
 *  event's part are one line: the size that was promised. */
export const isDoubleRow = (r: { idempotencyKey: string; note: string | null }) => r.idempotencyKey.startsWith(FIRST_TOPUP_KEY) && r.note === `${NOTE}100%)`;

/** Call inside the transaction that credits a top-up, after the TOPUP ledger row. Idempotent. Returns bits paid. */
export async function awardFirstTopup(tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId" | "baseBits" | "createdAt">, env: Env = process.env) {
  const offer = await firstTopupOffer(tx, t.customerId, { env, excludeTopupId: t.id, now: t.createdAt });
  if (!offer) return 0;
  if (await sameBuyerGot(tx, t, [FIRST_TOPUP_KEY])) return 0;
  const ev = await tx.siteTopup.findUnique({ where: { id: t.id }, select: { eventBits: true, eventId: true } }).catch(() => null);
  // A Mystery Bonus always adds to this one, whatever size it rolled (Jan 3 2027).
  const mystery = !!ev?.eventId && (await tx.siteEvent.count({ where: { id: ev.eventId, kind: "topup_mystery" } })) > 0;
  const amount = firstTopupPart(t.baseBits, mystery ? 0 : ev?.eventBits ?? 0, offer, firstTopupConfig(env));
  if (amount <= 0) return 0;
  const { replay } = await applyLedger(tx, {
    customerId: t.customerId, delta: amount, kind: "BONUS", idempotencyKey: FIRST_TOPUP_KEY + t.customerId, ref: t.id,
    note: `${NOTE}${offer.pct}%)`,
  });
  return replay ? 0 : amount;
}

/** One per person: whether another account that paid with this top-up's card, or from its checkout device, already earned a
 *  bonus with one of these ledger keys. */
export async function sameBuyerGot(db: Db, t: Pick<SiteTopup, "id" | "customerId">, keys: string[]) {
  const row = await db.siteTopup.findUnique({ where: { id: t.id }, select: { cardFingerprint: true, deviceId: true } });
  const match = [...(row?.cardFingerprint ? [{ cardFingerprint: row.cardFingerprint }] : []), ...(row?.deviceId ? [{ deviceId: row.deviceId }] : [])];
  if (!match.length) return false;
  const others = await db.siteTopup.findMany({ where: { customerId: { not: t.customerId }, OR: match }, select: { customerId: true }, distinct: ["customerId"], take: 50 });
  return others.length > 0 && (await db.siteLedger.count({ where: { idempotencyKey: { in: others.flatMap((o) => keys.map((k) => k + o.customerId)) } } })) > 0;
}

/** Refund or chargeback of the purchase that earned a one-time bonus: take it back (as much as the balance allows). */
export async function clawTopupBonus(tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId">, kind: "REFUND" | "CHARGEBACK", keyPrefix: string, label: string) {
  const paid = await tx.siteLedger.findUnique({ where: { idempotencyKey: keyPrefix + t.customerId } });
  if (!paid || paid.ref !== t.id || paid.delta <= 0) return 0;
  const key = `${keyPrefix.slice(0, -1)}-claw:${paid.id}`;
  if (await tx.siteLedger.findUnique({ where: { idempotencyKey: key } })) return 0;
  const take = Math.min(paid.delta, await balanceOf(tx, t.customerId));
  if (take <= 0) return 0;
  await applyLedger(tx, { customerId: t.customerId, delta: -take, kind, idempotencyKey: key, ref: t.id, note: `${label} Removed (Payment Reversed)` });
  return take;
}
export const clawFirstTopup = (tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId">, kind: "REFUND" | "CHARGEBACK") => clawTopupBonus(tx, t, kind, FIRST_TOPUP_KEY, "First Top-Up Bonus");
