// When free Welcome Pack cards are sold back (rules in welcome-expiry.server.ts). Kept apart from the job so the store
// state (store.server.ts) can read it without importing the job (which imports the store).
import type { Prisma, PrismaClient } from "@prisma/client";
import { hasFirstPurchase } from "./promos.server";
import { activeTier } from "../play/subscriptions.server";
import { staffEmails } from "../shipping/staff.server";

type Db = PrismaClient | Prisma.TransactionClient;
export const DAY = 864e5;
/** The sell back never happens sooner than this after the reminder (email + bell notice) went out. */
export const MIN_NOTICE = 2 * DAY;

/** Claims at or after this moment get the shorter window; earlier claims keep the legacy one. */
export const WELCOME_EXPIRY_CUTOFF = new Date("2026-12-06T17:00:00Z");

const dayEnv = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v != null && v !== "" && Number.isSafeInteger(n) && n >= 3 && n <= 365 ? n : fallback;
};

/** Days after the claim before a Welcome Pack's cards are sold back, for a claim made at `claimedAt`. */
export function welcomeExpiryDays(env: NodeJS.ProcessEnv = process.env, claimedAt: Date = new Date()) {
  const override = env.SITE_WELCOME_EXPIRY_CUTOFF ? new Date(env.SITE_WELCOME_EXPIRY_CUTOFF) : null;
  const cutoff = override && !Number.isNaN(override.getTime()) ? override : WELCOME_EXPIRY_CUTOFF;
  return claimedAt < cutoff ? dayEnv(env.SITE_WELCOME_EXPIRY_LEGACY_DAYS, 7) /* Trevor, Dec 11 2026: legacy claims 30 -> 7 days (2-day notice still applies) */ : dayEnv(env.SITE_WELCOME_EXPIRY_DAYS, 7);
}

/** Days before the sell back that the reminder goes out (7 for a 30-day window, 2 for the 7-day one). */
export function welcomeReminderLead(days: number) {
  return days >= 14 ? 7 : 2;
}

/**
 * When a claim's cards are sold back. Pure. `remindedAt` = when its reminder went out (bell notice), if it has.
 * Before the reminder: claim + days, but never sooner than MIN_NOTICE from now (the reminder goes out on the next pass).
 */
export function welcomeDeadline(claimedAt: Date, days: number, remindedAt: Date | null, now = new Date()) {
  const base = claimedAt.getTime() + days * DAY;
  const floor = remindedAt ? remindedAt.getTime() + MIN_NOTICE : now.getTime() + MIN_NOTICE;
  return new Date(Math.max(base, floor));
}

/** "Sat, Dec 13 at 11:00 AM CT" */
export function ctWhen(d: Date) {
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return `${day} at ${time} CT`;
}

/** True when the account keeps its Welcome Pack cards: it has paid (top-up or Pack Pass), or is staff. */
export async function keepsWelcomeCards(db: Db, customer: { id: string; email: string }) {
  if (staffEmails().has(customer.email.trim().toLowerCase())) return true;
  if (await hasFirstPurchase(db, customer.id)) return true;
  return !!(await activeTier(db as PrismaClient, customer.id).catch(() => null));
}

export const noticeKey = (openingId: string) => `welcome-buyback:${openingId}`;

export async function remindedAtFor(db: Db, customerId: string, openingId: string) {
  const n = await db.siteNotice.findUnique({ where: { dedupeKey: `${customerId}:${noticeKey(openingId)}`.slice(0, 190) }, select: { createdAt: true } });
  return n?.createdAt ?? null;
}

export type Customer = { id: string; email: string; closedAt?: Date | null; frozenAt?: Date | null };

/**
 * For the account state: the next Welcome Pack sell back, or null (paid account, nothing held, or switched off).
 * { at: ISO time, when: "Sat, Dec 13 at 11:00 AM CT", cards: held count }.
 */
export async function welcomeBuybackFor(db: Db, customer: Customer, now = new Date(), env: NodeJS.ProcessEnv = process.env) {
  if (env.SITE_WELCOME_EXPIRY === "off" || customer.closedAt || customer.frozenAt) return null;
  const openings = await db.siteOpening.findMany({ where: { customerId: customer.id, priceBits: 0, demo: false, promo: null, reversedAt: null }, select: { id: true, createdAt: true } });
  if (!openings.length) return null;
  let soonest: Date | null = null, cards = 0;
  for (const o of openings) {
    const held = await db.siteCopy.count({ where: { openingId: o.id, ownerId: customer.id, status: "VAULTED" } });
    if (!held) continue;
    cards += held;
    const at = welcomeDeadline(o.createdAt, welcomeExpiryDays(env, o.createdAt), await remindedAtFor(db, customer.id, o.id), now);
    if (!soonest || at < soonest) soonest = at;
  }
  if (!soonest || !cards) return null;
  if (await keepsWelcomeCards(db, customer)) return null;
  return { at: soonest.toISOString(), when: ctWhen(soonest), cards };
}


/**
 * Welcome Pack shipping rule (Trevor, Dec 11 2026): free Welcome Pack cards from an account that has never topped up
 * (no credited Cardbits top-up or paid Pack Pass month; staff exempt) never ship free. Any shipment holding one pays
 * the regular shipping fee, and no free-shipping rule or perk applies to it. Returns the ids of such cards among
 * `copyIds` (or, with none given, every such card the customer holds in the vault). Empty once the account has paid.
 * SITE_WELCOME_SHIP_FEE=off turns the rule off.
 */
export async function welcomeShipFeeCopyIds(db: Db, customer: { id: string; email: string }, copyIds?: string[], env: NodeJS.ProcessEnv = process.env) {
  if (env.SITE_WELCOME_SHIP_FEE === "off") return [];
  const openings = await db.siteOpening.findMany({ where: { customerId: customer.id, priceBits: 0, demo: false, promo: null, reversedAt: null }, select: { id: true } });
  if (!openings.length) return [];
  const copies = await db.siteCopy.findMany({
    where: { ownerId: customer.id, openingId: { in: openings.map((o) => o.id) }, ...(copyIds ? { id: { in: copyIds } } : { status: "VAULTED" }) },
    select: { id: true },
  });
  if (!copies.length) return [];
  if (await keepsWelcomeCards(db, customer)) return [];
  return copies.map((c) => c.id);
}
