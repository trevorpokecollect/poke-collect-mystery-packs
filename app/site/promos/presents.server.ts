// Pick a Present (Trevor, Dec 21 2026 10:13 AM CT, for Tue Dec 22: "pick a present. It will work similarly to the
// stocking stuffer, just gives the player a choice (which is still random)").
//
// SiteEvent kind pack_present: while it runs, every PAID pack opening (Buy, multi-buy; not gifts, free packs, Welcome
// Packs or demos) gets three wrapped presents. The server fills all three when the pack is bought, inside the opening's
// transaction, each one drawn on its own from the Stocking Stuffers table (multiplier 1 standard, 2 richer; capBits =
// the Free Pack's average value). The presents stay hidden: the client only learns how many there are until the member
// picks one. The pick ("present-pick" store action, customer lock held) pays that present once and only then shows what
// the other two held. Because the member can't see inside, each present pays exactly the Stocking Stuffers odds, so the
// cost is the same as a stocking.
// Stored once per opening (AppValue "present:<customer>:<opening>"); a retry, refresh or replay never refills, and a
// second pick returns the first one. An unpicked present waits on the pack's results for CLAIM_DAYS. Payment reuses the
// stocking keys (ledger "stocking:<opening>", ref promo:present:<event id>), so a staff pack reversal takes it back and
// cancels an unpicked present. Pack odds, prices and Target EV don't change.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { levelsEnabled } from "../../lib/cardbit-levels.server";
import { SITE_REWARDS_SHOP, featureOn } from "../../lib/cardbit-flags.server";
import { liveEvent, longEvent } from "../engage/events.server";
import { amountFor, oddsFor, payBonus, pickKind, type StockingKind } from "./stocking.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const PRESENTS = 3;
const CLAIM_DAYS = 7;
const SHOP = SITE_REWARDS_SHOP;
const key = (customerId: string, openingId: string) => `present:${customerId}:${openingId}`;

type Gift = { kind: StockingKind; amount: number };
type Stored = { eventId: string; title: string; capBits: number | null; gifts: Gift[]; picked: number | null; pickedAt?: string; at: string; paid?: number };
/** What the client sees: nothing about the gifts until one is picked. */
export type PresentView = { eventId: string; title: string; count: number; picked: number | null; gifts?: Gift[]; expiresAt: string };

export class PresentError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

function parse(v: string | undefined | null): Stored | null {
  if (!v) return null;
  try { return JSON.parse(v) as Stored; } catch { return null; }
}

export function viewOf(s: Stored): PresentView {
  const expiresAt = new Date(Date.parse(s.at) + CLAIM_DAYS * 86_400_000).toISOString();
  const base = { eventId: s.eventId, title: s.title, count: s.gifts.length, picked: s.picked, expiresAt };
  if (s.picked == null) return base;
  // After the pick: every present opens, the picked one with what was actually paid.
  return { ...base, gifts: s.gifts.map((g, i) => (i === s.picked && s.paid != null ? { ...g, amount: s.paid } : g)) };
}

function oneGift(multiplier: number, priceBits: number, customerId: string): Gift {
  let kind = pickKind(multiplier, randomInt(0, 10_000));
  // A switched-off reward becomes Bonus Cardbits (5%), like a stocking.
  if (kind === "xp" && !levelsEnabled(SHOP, customerId)) kind = "bits";
  if (kind === "sparks" && !featureOn("CARDBIT_SPARKS", SHOP, null, process.env)) kind = "bits";
  return { kind, amount: amountFor(kind, priceBits) };
}

/**
 * Fill this paid opening's three presents (nothing is paid yet). Call inside the opening's transaction. Returns the
 * hidden view, or null when no Pick a Present event runs. `now` = staff preview time for staff accounts.
 */
export async function presentsForOpening(tx: Tx, customerId: string, openingId: string, pack: { id: string; priceBits: number }, now = new Date()): Promise<PresentView | null> {
  if (!Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return null;
  const k = key(customerId, openingId);
  const done = parse((await tx.appValue.findUnique({ where: { key: k } }))?.value);
  if (done) return viewOf(done);
  const ev = await liveEvent(tx, "pack_present", now, { fresh: true });
  if (!ev) return null;
  const gifts = Array.from({ length: PRESENTS }, () => oneGift(ev.multiplier, pack.priceBits, customerId));
  const s: Stored = { eventId: ev.id, title: ev.title, capBits: ev.capBits, gifts, picked: null, at: now.toISOString() };
  await tx.appValue.create({ data: { key: k, value: JSON.stringify(s) } });
  return viewOf(s);
}

/** Presents already filled for these openings (read-only, hidden until picked), for results and replays. */
export async function presentsFor(db: Db, customerId: string, openingIds: string[]) {
  const out = new Map<string, PresentView>();
  if (!openingIds.length) return out;
  const rows = await db.appValue.findMany({ where: { key: { in: openingIds.map((id) => key(customerId, id)) } } });
  for (const r of rows) {
    const s = parse(r.value);
    if (s) out.set(r.key.slice(r.key.lastIndexOf(":") + 1), viewOf(s));
  }
  return out;
}

/**
 * The member picks present `index` (0-2) of a paid opening. Call inside the store transaction with the customer lock
 * held. Pays that present once; a second pick (another tab, a retry, a double tap) returns the first pick unchanged.
 */
export async function pickPresent(tx: Tx, customerId: string, openingId: string, index: number, now = new Date()): Promise<PresentView> {
  const k = key(customerId, openingId);
  const row = await tx.appValue.findUnique({ where: { key: k } });
  const s = parse(row?.value);
  if (!s) throw new PresentError("not_found", "This pack has no prize to pick.");
  if (s.picked != null) return viewOf(s);
  if (!Number.isInteger(index) || index < 0 || index >= s.gifts.length) throw new PresentError("invalid", "Pick one of the boxes.");
  const o = await tx.siteOpening.findFirst({ where: { id: openingId, customerId }, select: { reversedAt: true, sealed: true, demo: true } });
  if (!o || o.demo) throw new PresentError("not_found", "This pack has no prize to pick.");
  if (o.reversedAt) throw new PresentError("reversed", "This pack was reversed, so its prize is gone.");
  if (o.sealed) throw new PresentError("sealed", "Open this pack first.");
  if (Date.parse(s.at) + CLAIM_DAYS * 86_400_000 < now.getTime()) throw new PresentError("expired", "This prize has expired.");
  const g = s.gifts[index];
  const paid = await payBonus(tx, customerId, openingId, { id: s.eventId, title: s.title, capBits: s.capBits }, g.kind, g.amount, now, "present");
  const next: Stored = { ...s, picked: index, pickedAt: now.toISOString(), paid };
  await tx.appValue.update({ where: { key: k }, data: { value: JSON.stringify(next) } });
  return viewOf(next);
}

/** Most packs one pick can cover: a full multi-buy plus the Free Packs found on the way (MAX * 2 in cardbit-site-multi.js). */
export const PICK_MANY_MAX = 40;

/**
 * One pick for several packs (Skip All, the Presents Waiting banner): present `index` opens in each, in one transaction
 * with the customer lock held. Each pack still pays once and an earlier pick stands. A pack whose present is gone
 * (expired, reversed, still sealed) is left out; if none can be picked, the last reason is thrown.
 */
export async function pickPresents(tx: Tx, customerId: string, openingIds: string[], index: number, now = new Date()): Promise<Record<string, PresentView>> {
  const ids = [...new Set(openingIds)];
  if (!ids.length || ids.length > PICK_MANY_MAX || ids.some((id) => typeof id !== "string" || !id || id.length > 300)) throw new PresentError("invalid", "Review these prizes again.");
  const out: Record<string, PresentView> = {};
  let last: PresentError | null = null;
  for (const id of ids) {
    try {
      out[id] = await pickPresent(tx, customerId, id, index, now);
    } catch (e) {
      if (!(e instanceof PresentError)) throw e;
      last = e;
    }
  }
  if (last && !Object.keys(out).length) throw last;
  return out;
}

/** The live Pick a Present event for the bar above the packs (30 s cache), or null. */
export async function presentView(db: Db, now = new Date()) {
  const ev = await liveEvent(db, "pack_present", now);
  if (!ev) return null;
  const odds = oddsFor(ev.multiplier).map(([k, w]) => ({ kind: k, pct: w / 100 }));
  return { id: ev.id, title: ev.title, richer: ev.multiplier >= 2, odds, allDay: longEvent(ev), endsAt: ev.endsAt.toISOString() };
}
