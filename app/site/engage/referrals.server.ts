// F6 Referrals (Trevor approved Nov 30 2026: "All that sounds good").
//
// - Each customer has a share code (cardbit.com/?ref=CODE). A new account claims it once, within 7 days of
//   signing up and before its first top-up. Nobody can refer themselves, and an account is referred only once.
// - When the friend's first paid top-up of $10 (1,000 Cardbits) or more is past the hold (REFERRAL_HOLD_DAYS,
//   default 14), both get 500 bonus Cardbits (ledger kind BONUS, ref "referral:<id>").
// - A chargeback on the friend's account, or a frozen or closed account, voids it before payout. A chargeback
//   after payout takes both bonuses back (only as far as each balance allows).
// - At most REFERRAL_MONTHLY_CAP (default 25) paid referrals per referrer per calendar month (Central).
// - Bonus Cardbits are promotional: kept apart from paid funds in the ledger.
// - Dec 4 2026 (Trevor: resist multi-account abuse): no bonus when the friend and the inviter share a connection
//   (sign-in or top-up IP), a checkout device or a payment card, and a refund on the friend's account cancels it
//   like a chargeback (and takes both bonuses back after payout).
// - Dec 7 2026 (Trevor, decision card "+40% total (extra 20%, max 1,000)"): pay for buyers, and make it feel big.
//   Referrals claimed from now on (terms 2) need a first top-up of $20 (2,000 paid Cardbits) or more. The friend
//   gets an extra +20% of that first top-up (up to 1,000 Bonus Cardbits) right away, inside the transaction that
//   credits it, on top of the +20% First Top-Up Bonus everyone gets, so "+40% on your first top-up". The inviter
//   gets a flat 500 Bonus Cardbits after the hold. A refund or chargeback takes the friend's extra back with the top-up
//   (clawReferralFriend) and voids or reverses the inviter's bonus. Referrals claimed before keep terms 1.
// - Jan 2 2027 (Trevor: "Honestly it's not that expensive to lower it to $10"): terms 2 start at a $10 first top-up, the
//   smallest one sold, same amounts. Invites still waiting for a first top-up get it too. The Mew Giveaway's friend
//   entries keep their own $20 minimum (Official Rules G2; MEW_FRIEND_MIN).
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient, SiteTopup } from "@prisma/client";
import { applyLedger, balanceOf } from "../core/ledger.server";
import { addNotice } from "./notices.server";
import { sendEmail, type EmailDeps } from "../email/outbox.server";
import { firstTopupConfig } from "../promos/first-topup.server";
import { onceAcrossCopies } from "../core/lease.server";

type Db = PrismaClient | Prisma.TransactionClient;

/** Terms 1 (Nov 30 2026): 500 each after a $10+ first top-up. Terms 2 (Dec 7 2026): see the header (inviter a flat 500,
 *  Trevor 7:44 PM CT: "just flat cardbits per referral like 500"). */
export const REFERRAL_TERMS = {
  1: { inviterBits: 500, friendBits: 500, friendPct: 0, friendCapBits: 0, minTopupBits: 1000 },
  2: { inviterBits: 500, friendBits: 0, friendPct: 20, friendCapBits: 1000, minTopupBits: 1000 },
} as const;
export const CURRENT_TERMS = 2 as const;
const termsOf = (r: { terms?: number | null }) => REFERRAL_TERMS[r.terms === 1 ? 1 : 2];
export const REFERRAL_BITS = REFERRAL_TERMS[CURRENT_TERMS].inviterBits;
export const REFERRAL_MIN_TOPUP = REFERRAL_TERMS[CURRENT_TERMS].minTopupBits;
export const REFERRAL_FRIEND_KEY = "referral-friend:";
const usd = (bits: number) => `$${bits / 100}`;

/** The invited friend's extra on a first top-up of `baseBits` paid Cardbits (terms 2): 20%, rounded down, max 1,000. */
export function referralFriendAmount(baseBits: number, terms: { friendPct: number; friendCapBits: number; minTopupBits: number } = REFERRAL_TERMS[CURRENT_TERMS]) {
  if (!Number.isSafeInteger(baseBits) || baseBits < terms.minTopupBits || terms.friendPct <= 0) return 0;
  return Math.min(terms.friendCapBits, Math.floor((baseBits * terms.friendPct) / 100));
}
const CLAIM_DAYS = 7;
const holdDays = (env = process.env) => Math.max(0, Number(env.REFERRAL_HOLD_DAYS ?? 14) || 14);
const monthlyCap = (env = process.env) => Math.max(1, Number(env.REFERRAL_MONTHLY_CAP ?? 25) || 25);
export const referralsOn = (env = process.env) => env.SITE_REFERRALS !== "off";
const DAY = 86_400_000;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L

export class ReferralError extends Error {
  constructor(public code: string, message: string, public status = 409) { super(message); }
}

export async function referralCode(db: PrismaClient, customerId: string) {
  const have = await db.siteReferralCode.findUnique({ where: { customerId } });
  if (have) return have.code;
  for (let i = 0; i < 6; i++) {
    const code = Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    try {
      return (await db.siteReferralCode.create({ data: { customerId, code } })).code;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err;
      const again = await db.siteReferralCode.findUnique({ where: { customerId } });
      if (again) return again.code;
    }
  }
  throw new Error("Could not create a referral code.");
}

/** A newly signed-up customer claims a friend's code (from the ?ref= link). Idempotent. `dryRun` runs every check
 *  without saving (checkout uses it to refuse a too-small first top-up before the code is attached). */
export async function claimReferral(db: PrismaClient, customer: { id: string; createdAt: Date }, rawCode: string, now = new Date(), opts: { dryRun?: boolean } = {}) {
  if (!referralsOn()) throw new ReferralError("off", "Referrals aren't open yet.", 404);
  const code = String(rawCode || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{5,10}$/.test(code)) throw new ReferralError("invalid", "That invite code isn't valid.", 400);
  const existing = await db.siteReferral.findUnique({ where: { refereeId: customer.id } });
  if (existing) return { already: true, status: existing.status };
  const owner = await db.siteReferralCode.findUnique({ where: { code } });
  if (!owner) throw new ReferralError("invalid", "That invite code isn't valid.", 400);
  if (owner.customerId === customer.id) throw new ReferralError("self", "You can't use your own invite link.");
  if (now.getTime() - customer.createdAt.getTime() > CLAIM_DAYS * DAY) throw new ReferralError("too_late", "Invite links work for new accounts only.");
  if (await db.siteLedger.count({ where: { customerId: customer.id, kind: "TOPUP" } })) throw new ReferralError("too_late", "Invite links work before your first purchase only.");
  const referrer = await db.siteCustomer.findUnique({ where: { id: owner.customerId }, select: { closedAt: true, frozenAt: true } });
  if (!referrer || referrer.closedAt || referrer.frozenAt) throw new ReferralError("invalid", "That invite code isn't valid.", 400);
  if (opts.dryRun) return { already: false, status: "PENDING", referrerId: owner.customerId };
  try {
    await db.siteReferral.create({ data: { referrerId: owner.customerId, refereeId: customer.id } });
  } catch (err) {
    if ((err as { code?: string }).code !== "P2002") throw err;
  }
  return { already: false, status: "PENDING", referrerId: owner.customerId };
}

/**
 * Dec 11 2026 (support case: a friend typed an invite code into the checkout Promo Code box and was told "That promo
 * code isn't valid"; Trevor: "Let's do the fix"). Share text says "Use code XXXX", so the Promo Code box now takes
 * invite codes too. Returns true when `raw` is an invite code that is now (or already) attached to this account, so
 * the caller drops it from the promo check; false when it isn't an invite code (a real promo code wins on a clash);
 * throws `CheckoutCodeError` with a clear reason otherwise. The friend's +20% extra is then paid with this top-up as
 * usual (awardReferralFriend), only when it is the first top-up and at least the minimum.
 */
export class CheckoutCodeError extends Error {}
export async function inviteCodeAtCheckout(db: PrismaClient, customer: { id: string; createdAt: Date }, raw: unknown, baseBits: number, now = new Date()) {
  const code = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9]{5,10}$/.test(code) || !referralsOn()) return false;
  if (await db.sitePromoCode.findUnique({ where: { code }, select: { code: true } })) return false;
  const owner = await db.siteReferralCode.findUnique({ where: { code } });
  if (!owner) return false;
  const existing = await db.siteReferral.findUnique({ where: { refereeId: customer.id } });
  if (existing) {
    if (existing.referrerId === owner.customerId) return true;
    throw new CheckoutCodeError("You've already used a friend's invite code on this account. Only one can be used.");
  }
  const min = REFERRAL_TERMS[CURRENT_TERMS].minTopupBits;
  try {
    await claimReferral(db, customer, code, now, { dryRun: true });
    if (baseBits < min) throw new CheckoutCodeError(`That's a friend's invite code. Its +${REFERRAL_TERMS[CURRENT_TERMS].friendPct}% extra needs a first top-up of ${usd(min)} or more. Choose ${usd(min)} or more to use it.`);
    await claimReferral(db, customer, code, now);
  } catch (e) {
    if (!(e instanceof ReferralError)) throw e;
    if (e.code === "self") throw new CheckoutCodeError("That's your own invite code. Share it with friends who are new to Cardbit.");
    if (e.code === "too_late") throw new CheckoutCodeError("That's a friend's invite code. Invite codes only work on a new account, within 7 days of signing up and before its first top-up.");
    throw new CheckoutCodeError(e.message);
  }
  return true;
}

/** The customer's invite link and their referrals (friends shown only as counts). */
export async function referralView(db: PrismaClient, customerId: string, origin: string) {
  const code = await referralCode(db, customerId);
  const [mine, invitedBy, friendBonus, me, bought] = await Promise.all([
    db.siteReferral.findMany({ where: { referrerId: customerId }, select: { status: true, terms: true } }),
    db.siteReferral.findUnique({ where: { refereeId: customerId }, select: { status: true, terms: true } }),
    db.siteLedger.findUnique({ where: { idempotencyKey: REFERRAL_FRIEND_KEY + customerId }, select: { delta: true } }),
    db.siteCustomer.findUnique({ where: { id: customerId }, select: { createdAt: true } }),
    db.siteLedger.count({ where: { customerId, kind: "TOPUP" } }),
  ]);
  const count = (s: string[]) => mine.filter((r) => s.includes(r.status)).length;
  const now = REFERRAL_TERMS[CURRENT_TERMS];
  return {
    on: referralsOn(),
    code,
    link: `${origin.replace(/\/$/, "")}/?ref=${code}`,
    bits: now.inviterBits, // what the inviter gets per friend
    friendPct: now.friendPct, // the friend's extra on their first top-up, on top of the First Top-Up Bonus
    friendCapBits: now.friendCapBits,
    firstTopupPct: firstTopupConfig().on ? firstTopupConfig().pct : 0, // the First Top-Up Bonus everyone gets (+20%)
    minTopupBits: now.minTopupBits,
    holdDays: holdDays(),
    joined: count(["PENDING", "QUALIFIED", "PAID"]),
    holding: count(["QUALIFIED"]), // topped up, waiting out the hold
    waiting: count(["PENDING", "QUALIFIED"]),
    paid: count(["PAID"]),
    earnedBits: mine.reduce((sum, r) => sum + (r.status === "PAID" ? termsOf(r).inviterBits : 0), 0),
    invitedBy: invitedBy ? invitedBy.status : null,
    invitedTerms: invitedBy ? (invitedBy.terms === 1 ? 1 : 2) : null,
    friendBonusBits: friendBonus && friendBonus.delta > 0 ? friendBonus.delta : 0,
    // A new account (first 7 days, before its first purchase) that hasn't used a friend's code can still enter one.
    canClaim: !invitedBy && !bought && !!me && Date.now() - me.createdAt.getTime() <= CLAIM_DAYS * DAY,
  };
}

const BAD_MONEY = ["REFUND", "CHARGEBACK"];
const moneyBack = (db: PrismaClient, customerId: string) => db.siteLedger.count({ where: { customerId, kind: { in: BAD_MONEY } } });

/** Why two accounts look like one person (shared IP, checkout device or card), or null. */
export async function linkedAccounts(db: Db, a: string, b: string): Promise<string | null> {
  const [sa, sb, ta, tb] = await Promise.all([
    db.siteSession.findMany({ where: { customerId: a, ip: { not: null } }, select: { ip: true } }),
    db.siteSession.findMany({ where: { customerId: b, ip: { not: null } }, select: { ip: true } }),
    db.siteTopup.findMany({ where: { customerId: a }, select: { ip: true, deviceId: true, cardFingerprint: true } }),
    db.siteTopup.findMany({ where: { customerId: b }, select: { ip: true, deviceId: true, cardFingerprint: true } }),
  ]);
  const set = (xs: (string | null | undefined)[]) => new Set(xs.filter((x): x is string => !!x));
  const meets = (x: Set<string>, y: Set<string>) => [...x].some((v) => y.has(v));
  if (meets(set(ta.map((t) => t.cardFingerprint)), set(tb.map((t) => t.cardFingerprint)))) return "same payment card as inviter";
  if (meets(set(ta.map((t) => t.deviceId)), set(tb.map((t) => t.deviceId)))) return "same device as inviter";
  if (meets(set([...sa.map((s) => s.ip), ...ta.map((t) => t.ip)]), set([...sb.map((s) => s.ip), ...tb.map((t) => t.ip)]))) return "same internet connection as inviter";
  return null;
}

const monthStart = (at: Date) => {
  const ct = new Date(at.toLocaleString("en-US", { timeZone: "America/Chicago" }));
  const offset = at.getTime() - ct.getTime();
  return new Date(new Date(ct.getFullYear(), ct.getMonth(), 1).getTime() + offset);
};

/**
 * Move referrals along: PENDING -> QUALIFIED (first top-up of $10+), QUALIFIED -> PAID after the hold,
 * VOID on chargeback/freeze, PAID -> REVERSED on a later chargeback. Safe to run repeatedly and concurrently.
 */
export async function runReferrals(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  const out = { qualified: 0, paid: 0, voided: 0, reversed: 0 };
  if (!referralsOn(deps.env)) return out;

  for (const r of await db.siteReferral.findMany({ where: { status: "PENDING" }, take: 500 })) {
    const first = await db.siteLedger.findFirst({ where: { customerId: r.refereeId, kind: "TOPUP" }, orderBy: { createdAt: "asc" } });
    if (!first) continue;
    const min = termsOf(r).minTopupBits;
    if (first.delta < min) {
      await db.siteReferral.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: "VOID", voidReason: `first top-up under ${usd(min)}` } });
      out.voided++;
      continue;
    }
    const n = await db.siteReferral.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: "QUALIFIED", topupId: first.id, qualifiedAt: first.createdAt } });
    out.qualified += n.count;
  }

  const due = new Date(now.getTime() - holdDays(deps.env) * DAY);
  for (const r of await db.siteReferral.findMany({ where: { status: "QUALIFIED" }, take: 500 })) {
    const [referee, referrer, reversals] = await Promise.all([
      db.siteCustomer.findUnique({ where: { id: r.refereeId }, select: { frozenAt: true, closedAt: true } }),
      db.siteCustomer.findUnique({ where: { id: r.referrerId }, select: { frozenAt: true, closedAt: true, email: true } }),
      moneyBack(db, r.refereeId),
    ]);
    const bad = !referee || referee.closedAt || referee.frozenAt ? "friend's account on hold or closed" : reversals ? "refund or chargeback on friend's account" : !referrer || referrer.closedAt ? "inviter's account closed" : await linkedAccounts(db, r.referrerId, r.refereeId);
    if (bad) {
      const n = await db.siteReferral.updateMany({ where: { id: r.id, status: "QUALIFIED" }, data: { status: "VOID", voidReason: bad } });
      out.voided += n.count;
      continue;
    }
    if (!r.qualifiedAt || r.qualifiedAt > due || referrer?.frozenAt) continue; // still in the hold (or inviter on hold: wait)
    const paidThisMonth = await db.siteReferral.count({ where: { referrerId: r.referrerId, status: "PAID", paidAt: { gte: monthStart(now) } } });
    if (paidThisMonth >= monthlyCap(deps.env)) continue; // pays next month

    const terms = termsOf(r);
    // Terms 2: only the inviter is paid here; the friend's extra came with their first top-up.
    const payees = ([[r.referrerId, "referrer", terms.inviterBits], [r.refereeId, "referee", terms.friendBits]] as const).filter(([, , bits]) => bits > 0);
    const paid = await db.$transaction(async (tx) => {
      const n = await tx.siteReferral.updateMany({ where: { id: r.id, status: "QUALIFIED" }, data: { status: "PAID", paidAt: now } });
      if (!n.count) return false;
      for (const [who, role, bits] of payees) {
        await applyLedger(tx, { customerId: who, delta: bits, kind: "BONUS", idempotencyKey: `referral:${r.id}:${role}`, ref: `referral:${r.id}`, note: role === "referrer" ? "Referral bonus: a friend you invited joined" : "Referral bonus: joined through a friend" });
        await addNotice(tx, who, { kind: "referral", title: `Referral Bonus: ${bits.toLocaleString("en-US")} Cardbits`, body: role === "referrer" ? "A friend you invited made their first purchase." : "Thanks for joining through a friend.", href: "/rewards#invite", dedupeKey: `referral:${r.id}` });
      }
      return true;
    });
    if (!paid) continue;
    out.paid++;
    for (const [who, role, bits] of payees) {
      const friend = role === "referee";
      const c = await db.siteCustomer.findUnique({ where: { id: who }, select: { email: true } });
      if (c?.email) await sendEmail(deps, "referral_paid", c.email, { bits, friend, balanceBits: await balanceOf(db, who) }, `referral:${r.id}:${role}`).catch((e) => console.error("[referrals] email failed", e));
    }
  }

  // A refund or chargeback after payout takes both bonuses back, as far as each balance allows.
  for (const r of await db.siteReferral.findMany({ where: { status: "PAID", paidAt: { gte: new Date(now.getTime() - 180 * DAY) } }, take: 1000 })) {
    if (!(await moneyBack(db, r.refereeId))) continue;
    await db.$transaction(async (tx) => {
      const n = await tx.siteReferral.updateMany({ where: { id: r.id, status: "PAID" }, data: { status: "REVERSED", voidReason: "refund or chargeback after payout" } });
      if (!n.count) return;
      const terms = termsOf(r);
      for (const [who, role, bits] of [[r.referrerId, "referrer", terms.inviterBits], [r.refereeId, "referee", terms.friendBits]] as const) {
        if (bits <= 0) continue; // terms 2: the friend's extra is taken back with the refunded top-up (clawReferralFriend)
        const take = Math.min(bits, await balanceOf(tx, who));
        if (take > 0) await applyLedger(tx, { customerId: who, delta: -take, kind: "ADJUST", idempotencyKey: `referral:${r.id}:${role}:reverse`, ref: `referral:${r.id}`, note: "Referral bonus reversed: refund or chargeback" });
      }
    });
    out.reversed++;
  }
  return out;
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Hourly in production. SITE_REFERRALS=off turns referrals off entirely. */
export function startReferralClock(depsFn: () => EmailDeps) {
  if (timer || process.env.NODE_ENV !== "production" || !referralsOn()) return;
  const tick = () => { const d = depsFn(); return onceAcrossCopies(d.db, "referrals", 60 * 60_000, () => runReferrals(d)).catch((e) => console.error("[referrals] run failed", e)); };
  setTimeout(tick, 60_000);
  timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref?.();
}

/**
 * Terms 2: the invited friend's extra +20% (up to 1,000) on their first paid top-up of $10+. Call inside the
 * transaction that credits the top-up, after the TOPUP ledger row. Idempotent (keyed by customer), so a webhook
 * retry or replay never pays twice. Not paid when the friend and inviter share a connection, device or card (the
 * hourly run then voids the referral), or to a held or closed account. Returns bits paid.
 */
export async function awardReferralFriend(tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId" | "baseBits" | "kind">, env: Record<string, string | undefined> = process.env) {
  if (!referralsOn(env) || t.kind === "GIFT") return 0;
  const r = await tx.siteReferral.findUnique({ where: { refereeId: t.customerId } });
  if (!r || r.status !== "PENDING" || r.terms === 1) return 0;
  const amount = referralFriendAmount(t.baseBits, termsOf(r));
  if (amount <= 0) return 0;
  // First purchase only: no other credited, refunded or charged-back top-up, and this is the only TOPUP ledger row.
  const before = await tx.siteTopup.count({ where: { customerId: t.customerId, id: { not: t.id }, kind: { not: "GIFT" }, status: { not: "PENDING" } } });
  if (before) return 0;
  if ((await tx.siteLedger.count({ where: { customerId: t.customerId, kind: "TOPUP", delta: { gt: 0 } } })) > 1) return 0;
  const [friend, inviter] = await Promise.all([
    tx.siteCustomer.findUnique({ where: { id: t.customerId }, select: { frozenAt: true, closedAt: true } }),
    tx.siteCustomer.findUnique({ where: { id: r.referrerId }, select: { closedAt: true } }),
  ]);
  if (!friend || friend.frozenAt || friend.closedAt || !inviter || inviter.closedAt) return 0;
  if (await linkedAccounts(tx, r.referrerId, t.customerId)) return 0;
  const { replay } = await applyLedger(tx, {
    customerId: t.customerId, delta: amount, kind: "BONUS", idempotencyKey: REFERRAL_FRIEND_KEY + t.customerId, ref: t.id,
    note: `Invited Friend Bonus (+${termsOf(r).friendPct}%)`,
  });
  if (replay) return 0;
  await addNotice(tx, t.customerId, { kind: "referral", title: `Invited Friend Bonus: ${amount.toLocaleString("en-US")} Cardbits`, body: "Thanks for joining through a friend. Your extra +20% was added with your first top-up.", href: "/rewards#invite", dedupeKey: `referral-friend:${r.id}` });
  return amount;
}

/** Refund or chargeback of the top-up that earned the friend's extra: take it back (as far as the balance allows). */
export async function clawReferralFriend(tx: Prisma.TransactionClient, t: Pick<SiteTopup, "id" | "customerId">, kind: "REFUND" | "CHARGEBACK") {
  const paid = await tx.siteLedger.findUnique({ where: { idempotencyKey: REFERRAL_FRIEND_KEY + t.customerId } });
  if (!paid || paid.ref !== t.id || paid.delta <= 0) return 0;
  const key = `referral-friend-claw:${paid.id}`;
  if (await tx.siteLedger.findUnique({ where: { idempotencyKey: key } })) return 0;
  const take = Math.min(paid.delta, await balanceOf(tx, t.customerId));
  if (take <= 0) return 0;
  await applyLedger(tx, { customerId: t.customerId, delta: -take, kind, idempotencyKey: key, ref: t.id, note: "Invited Friend Bonus Removed (Payment Reversed)" });
  return take;
}
