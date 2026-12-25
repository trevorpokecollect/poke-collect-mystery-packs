// Free Pack Chance (Trevor, Dec 25 2026 5:13 PM CT: "And also have a chance to pull a free random pack with every pack").
//
// SiteEvent kind free_pack_chance: while it runs, every PAID pack opening (Buy, multi-buy; not gifts, free packs, Welcome
// Packs or demos) has a chance to come with a Free Pack, rolled on the server inside the opening's transaction.
//   multiplier = one Free Pack per this many thousand Cardbits of packs opened (12 = 12,000). A pack's chance is 1 in
//                round(that / its price), never better than 1 in 2, so every pack gives back about the same share.
//   capBits    = the Free Pack's average card value in Cardbits (100 to 3,000; 500 = $5). Never shown on the site.
// The Free Pack is the one Stocking Stuffers and Pick a Present give (stocking.server.ts: a random pack from the packs on
// sale, price 0, cards to the vault, no XP or Sparks, 7 days to open it) under its own id "fpk_<opening id>". Several can
// wait at once. A pack that staff reverse takes its unopened Free Pack with it. Pack odds, prices and Target EV don't change.
import { randomInt } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { liveEvent } from "../engage/events.server";
import { payBonus } from "./stocking.server";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

/** "1 in N" for a pack at this price. */
export const freePackOneIn = (thousands: number, priceBits: number) => Math.max(2, Math.round((thousands * 1000) / priceBits));

/** Roll this paid opening's Free Pack. Call once, inside the opening's transaction (customer lock held). True = won one. */
export async function freePackForOpening(tx: Tx, customerId: string, openingId: string, pack: { priceBits: number }, now = new Date(), roll = (n: number) => randomInt(0, n)): Promise<boolean> {
  if (!Number.isSafeInteger(pack.priceBits) || pack.priceBits <= 0) return false;
  const ev = await liveEvent(tx, "free_pack_chance", now, { fresh: true });
  if (!ev || roll(freePackOneIn(ev.multiplier, pack.priceBits)) !== 0) return false;
  await payBonus(tx, customerId, openingId, ev, "free_pack", 1, now, "chance");
  return true;
}

/** The live event for the bar above the packs and each pack's odds (30 s cache), or null. */
export async function freePackChanceView(db: Db, packs: readonly { id: string; priceBits: number }[], now = new Date()) {
  const ev = await liveEvent(db, "free_pack_chance", now);
  if (!ev) return null;
  return { id: ev.id, title: ev.title, startsAt: ev.startsAt.toISOString(), endsAt: ev.endsAt.toISOString(), oneIn: Object.fromEntries(packs.filter((p) => p.priceBits > 0).map((p) => [p.id, freePackOneIn(ev.multiplier, p.priceBits)])) };
}
