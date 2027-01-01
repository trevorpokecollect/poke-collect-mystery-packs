// "Everything Unlocked" window (Trevor, Dec 6 2026): "Do new customers get a window after their first purchase showing
// them what all unlocks? ... Tell them what features they get, and all the held rewards that are now unlocked like
// sparks, XP, cardbits etc".
// GET /api/missions?first=1 -> what the window shows (public/site/js/cardbit-site-unlocked.js), read-only:
//   - Cardbits that the first credited top-up added: the top-up itself, its bonus, the First Top-Up Bonus, signup
//     Welcome Rewards and Founding Collector Cardbits that waited for it, and Locked Cardbits from Sell Back it released.
//     All of those are ledger rows the credit transaction already wrote (coinflow.server.ts handleCoinflowEvent).
//   - Mission and badge rewards that are finished but unclaimed (XP, Sparks, badges, emotes). Claiming still uses the
//     normal POST /api/missions claim, which pays once on the server.
//   - The features the Top-Up Lock held (app/site/promos/unlock.server.ts).
// Shown once per browser per account, only for a first top-up credited after the locks went live and within 7 days.
import type { PrismaClient } from "@prisma/client";
import { MYSTERY_NOTE } from "./mystery-bonus.server";
import { balanceOf } from "../core/ledger.server";
import { unlocksView } from "../engage/unlocks.server";
import { FIRST_TOPUP_KEY, firstTopupConfig, firstTopupOffer, isDoubleRow } from "./first-topup.server";
import { REFERRAL_FRIEND_KEY } from "../engage/referrals.server";
import { signupLockedBits } from "./signup-lock.server";
import { TWO_PACK_KEY } from "./two-pack.server";
import { foundingView } from "../waitlist/waitlist.server";
import { topupLockOn, unlocked } from "./unlock.server";

/** Top-up locks went live at 11:58 AM CT Dec 6 2026; earlier first purchases never saw anything locked. */
export const UNLOCKED_WINDOW_FROM = new Date("2026-12-06T17:58:00Z");
export const UNLOCKED_WINDOW_DAYS = 7;

/** What the first top-up opens. Keep in step with unlock.server.ts and Policies #first-topup-unlocks. */
export const UNLOCKED_FEATURES = [
  { key: "chat", title: "Live Chat", text: "Send Messages, Emotes and Reactions", href: null },
  { key: "friends", title: "Friend Messages", text: "Message Your Cardbit Friends", href: "/friends" },
  { key: "trades", title: "Card Trades", text: "Trade Cards With Friends", href: "/friends" },
  { key: "sparks", title: "Spark Shop", text: "Spend Sparks on Cards", href: "/sparks" },
  { key: "codes", title: "Bonus Codes", text: "Redeem Promo Codes", href: "/redeem" },
  { key: "rewards", title: "Mission & Badge Rewards", text: "Claim Everything You've Earned", href: "/rewards" },
] as const;

type Customer = { id: string; email: string };

/** Locked Cardbits as lines: what waits from Sell Back, and the new-collector tour's reward (tour.server.ts). */
const lockedLines = (rows: { source: string; _sum: { bits: number | null } }[]) => {
  const sum = (tour: boolean) => rows.reduce((n, r) => n + ((r.source === "tour") === tour ? r._sum.bits ?? 0 : 0), 0);
  return [{ key: "tour", label: "Tour Reward", bits: sum(true) }, { key: "locked", label: "Locked Cardbits From Sell Back", bits: sum(false) }];
};

export async function unlockedWindowView(db: PrismaClient, customer: Customer, now = new Date()) {
  if (!topupLockOn()) return { show: false as const, done: true };
  const [topup, pass] = await Promise.all([
    db.siteTopup.findFirst({ where: { customerId: customer.id, kind: "CARDBITS", status: { in: ["CREDITED", "CHARGEBACK_WON"] } }, orderBy: { createdAt: "asc" } }),
    // A paid Pack Pass month acts as the first top-up too (Trevor, Dec 6 2026).
    db.siteSubscriptionPayment.findFirst({ where: { customerId: customer.id, status: "CREDITED" }, orderBy: { createdAt: "asc" } }),
  ]);
  // No purchase yet: "locked" lets the browser keep asking; staff are unlocked without one.
  if (!topup && !pass) return (await unlocked(db, customer)) ? { show: false as const, done: true } : { show: false as const, locked: true, held: await heldView(db, customer) };
  const base = topup ? await db.siteLedger.findUnique({ where: { idempotencyKey: `topup:${topup.id}:base` } }) : null;
  const topupAt = topup ? base?.createdAt ?? topup.createdAt : null;
  const usePass = !!pass && (!topupAt || pass.createdAt < topupAt);
  const id = usePass ? pass!.id : topup!.id;
  const at = usePass ? pass!.createdAt : topupAt!;
  if (at < UNLOCKED_WINDOW_FROM || now.getTime() - at.getTime() > UNLOCKED_WINDOW_DAYS * 864e5) return { show: false as const, done: true };
  const t = { id };

  const [bonusRow, eventRow, held, locked, view, balance] = await Promise.all([
    usePass ? Promise.resolve(null) : db.siteLedger.findUnique({ where: { idempotencyKey: `topup:${t.id}:bonus` } }),
    usePass ? Promise.resolve(null) : db.siteLedger.findUnique({ where: { idempotencyKey: `topup:${t.id}:event` } }),
    db.siteLedger.findMany({ where: { customerId: customer.id, ref: t.id, kind: "BONUS" }, select: { idempotencyKey: true, delta: true, note: true } }),
    db.siteLockedBits.groupBy({ by: ["source"], where: { customerId: customer.id, releasedRef: t.id }, _sum: { bits: true } }),
    unlocksView(db, customer.id),
    balanceOf(db, customer.id),
  ]);
  const sum = (prefix: string) => held.filter((r) => r.idempotencyKey.startsWith(prefix)).reduce((s, r) => s + Math.max(0, r.delta), 0);
  const event = Math.max(0, eventRow?.delta ?? 0), double = held.some((r) => r.delta > 0 && isDoubleRow(r)); // Double Cardbits counts the event: one line
  const lines = [
    ...(usePass
      ? [{ key: "topup", label: "Pack Pass Monthly Cardbits", bits: pass!.paidBits }, { key: "bonus", label: "Pack Pass Bonus", bits: pass!.bonusBits }]
      : [{ key: "topup", label: "Your Top-Up", bits: topup!.baseBits }, { key: "bonus", label: "Top-Up Bonus", bits: Math.max(0, bonusRow?.delta ?? 0) }, { key: "event", label: eventRow?.note?.startsWith(MYSTERY_NOTE) ? "Mystery Bonus" : "Top-Up Bonus Event", bits: double ? 0 : event }]),
    { key: "first", label: double ? "Double Cardbits Bonus" : "First Top-Up Bonus", bits: sum(FIRST_TOPUP_KEY) + (double ? event : 0) },
    { key: "twopack", label: "New Collector Bonus", bits: sum(TWO_PACK_KEY) },
    // Also paid by the credit transaction with ref = the top-up (Dec 18 2026: these were missing from the window).
    { key: "friend", label: "Invited Friend Bonus", bits: sum(REFERRAL_FRIEND_KEY) },
    { key: "boost", label: "Top-Up Boost", bits: sum("milestone-boost:") },
    { key: "welcome", label: "Sign-Up Rewards", bits: sum("welcome:") },
    { key: "founding", label: "Founding Collector Cardbits", bits: sum("founding:") },
    ...lockedLines(locked),
  ].filter((l) => l.bits > 0);

  // One-time rewards only: Daily and Weekly missions were claimable all along.
  const ready = view.ready.filter((m) => m.kind === "mission" || m.kind === "achievement");
  return {
    show: true as const,
    id: t.id,
    kind: usePass ? ("pass" as const) : ("topup" as const),
    at: at.toISOString(),
    lines,
    total: lines.reduce((s, l) => s + l.bits, 0),
    balance,
    rewards: {
      count: ready.length,
      xp: ready.reduce((s, m) => s + (m.xp || 0), 0),
      sparks: ready.reduce((s, m) => s + (m.sparks || 0), 0),
      emotes: ready.filter((m) => m.emote).length,
      ids: ready.map((m) => m.id),
      items: ready.slice(0, 6).map((m) => ({ id: m.id, title: m.title, badge: m.badge, art: m.art })),
    },
    features: UNLOCKED_FEATURES,
  };
}

/**
 * Header wallet lock chip + "Waiting For You" panel (Trevor, Dec 6 2026: "display the locked cardbits, sparks, and XP
 * somewhere" -> "Let's go with the header wallet"). What a never-topped-up account's first top-up releases: sign-up
 * (or Founding Collector) Cardbits, Locked Cardbits from Sell Back, and the Sparks/XP of one-time rewards already earned.
 */
export async function heldView(db: PrismaClient, customer: Customer) {
  const [signup, founding, sell, view, first] = await Promise.all([
    signupLockedBits(db, customer).catch(() => 0),
    foundingView(db, customer).catch(() => null),
    db.siteLockedBits.groupBy({ by: ["source"], where: { customerId: customer.id, releasedAt: null }, _sum: { bits: true } }),
    unlocksView(db, customer.id),
    firstTopupOffer(db, customer.id).catch(() => null),
  ]);
  const lines = [
    { key: founding ? "founding" : "welcome", label: founding ? "Founding Collector Cardbits" : "Sign-Up Rewards", bits: signup },
    ...lockedLines(sell),
  ].filter((l) => l.bits > 0);
  const ready = view.ready.filter((m) => m.kind === "mission" || m.kind === "achievement");
  const cfg = firstTopupConfig();
  return {
    bits: lines.reduce((s, l) => s + l.bits, 0),
    lines,
    rewards: {
      count: ready.length,
      xp: ready.reduce((s, m) => s + (m.xp || 0), 0),
      sparks: ready.reduce((s, m) => s + (m.sparks || 0), 0),
      items: ready.slice(0, 5).map((m) => ({ id: m.id, title: m.title, badge: m.badge, art: m.art })),
    },
    bonusPct: first?.boost ? first.pct : cfg.on ? cfg.pct : 0,
  };
}
