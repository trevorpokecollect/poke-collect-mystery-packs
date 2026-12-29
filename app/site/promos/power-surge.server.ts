// Power Surge (Trevor picked it Dec 29 2026 for Wed Dec 30, on top of Double XP and Double Sparks).
//
// SiteEvent kind power_surge: while it runs, every PAID pack opening (Buy, multi-buy; not gifts, free packs, Welcome
// Packs or demos) rolls one multiplier on the server, inside the opening's transaction: 2x, 3x, 5x or 10x. The pack's XP
// and Sparks are paid at that multiplier. It takes the place of Double XP / Double Sparks for that pack and never adds
// to or multiplies them (the higher one counts), so 2x stays the least anyone gets while both run. Pack Pass bonuses
// come on top, like on a Double day.
// It is the pack's normal XP / Sparks award (same event keys), so replays never pay twice and staff reversals take it
// back. The roll is stored once per opening (AppValue "surge:<customer>:<opening>"), so a refresh or replay shows the
// same one. No Cardbits are given; pack odds, prices and Target EV don't change.
//   multiplier 1 = standard odds, 2 = richer.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export type Surge = { eventId: string; x: number };

/** Chances in basis points (out of 10,000), in roll order. */
export const SURGE_ODDS: Record<"standard" | "richer", [number, number][]> = {
  standard: [[2, 6000], [3, 2500], [5, 1000], [10, 500]],
  richer: [[2, 4500], [3, 3000], [5, 1500], [10, 1000]],
};
export const surgeOdds = (multiplier: number) => (multiplier >= 2 ? SURGE_ODDS.richer : SURGE_ODDS.standard);
const key = (customerId: string, openingId: string) => `surge:${customerId}:${openingId}`;

/** One roll: a number 0..9999 against the table (exported for tests). */
export function pickSurge(multiplier: number, r: number) {
  let acc = 0;
  for (const [x, w] of surgeOdds(multiplier)) {
    acc += w;
    if (r < acc) return x;
  }
  return 2;
}

const parse = (v?: string | null): Surge | null => {
  try { const s = v ? (JSON.parse(v) as Surge) : null; return s && s.x >= 2 ? s : null; } catch { return null; }
};

/**
 * Roll this paid opening's surge. Call inside the opening's transaction (customer lock held), before its XP and Sparks
 * are awarded. Null when no Power Surge runs. `now` = staff preview time for staff accounts.
 */
export async function surgeForOpening(tx: Tx, customerId: string, openingId: string, pack: { priceBits: number }, now = new Date(), roll = () => randomInt(0, 10_000)): Promise<Surge | null> {
  if (!Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return null;
  const k = key(customerId, openingId);
  const done = parse((await tx.appValue.findUnique({ where: { key: k } }))?.value);
  if (done) return done;
  const ev = await liveEvent(tx, "power_surge", now, { fresh: true });
  if (!ev) return null;
  const out: Surge = { eventId: ev.id, x: pickSurge(ev.multiplier, roll()) };
  await tx.appValue.create({ data: { key: k, value: JSON.stringify(out) } });
  return out;
}

/** Surges already rolled for these openings (read-only, for results and replays). */
export async function surgesFor(db: Db, customerId: string, openingIds: string[]) {
  const out = new Map<string, Surge>();
  if (!openingIds.length) return out;
  const rows = await db.appValue.findMany({ where: { key: { in: openingIds.map((id) => key(customerId, id)) } } });
  for (const r of rows) {
    const s = parse(r.value);
    if (s) out.set(r.key.slice(r.key.lastIndexOf(":") + 1), s);
  }
  return out;
}

/** The live Power Surge for the bar above the packs (30 s cache), or null. */
export async function surgeView(db: Db, now = new Date()) {
  const ev = await liveEvent(db, "power_surge", now);
  if (!ev) return null;
  return { id: ev.id, title: ev.title, odds: surgeOdds(ev.multiplier).map(([x, w]) => ({ x, pct: w / 100 })), startsAt: ev.startsAt.toISOString(), endsAt: ev.endsAt.toISOString() };
}
